import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import {
  isWhatsAppSocketConnected,
  sendRealWhatsAppDirectMessage,
  sendRealWhatsAppMessage,
  syncRealWhatsAppGroups,
} from './baileys.ts';
import { getStorageStatus } from './paths.ts';
import { store, type ServerWhatsAppConfig } from './store.ts';
import type {
  WhatsAppAdminPayload,
  WhatsAppBotConfig,
  WhatsAppEventType,
  WhatsAppMessageLog,
  WhatsAppToggleKey,
} from '../src/types/tournament.ts';

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIpAddress(mapped);
    }
    return false;
  }

  return true;
}

export async function validateExternalBotUrl(rawUrl: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid Bot Backend URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Bot Backend URL must use http:// or https://.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in Bot Backend URL are not allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Localhost and internal hostnames are blocked for security.' };
  }

  if (net.isIP(hostname)) {
    if (isPrivateIpAddress(hostname)) {
      return { ok: false, error: 'Private or loopback IP addresses are blocked.' };
    }
  } else {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (!records.length || records.some((rec) => isPrivateIpAddress(rec.address))) {
        return { ok: false, error: 'Bot Backend hostname resolves to a restricted network address.' };
      }
    } catch {
      return { ok: false, error: 'Could not resolve Bot Backend hostname.' };
    }
  }

  // Strip trailing slash for clean endpoint construction
  const normalized = parsed.toString().replace(/\/+$/, '');
  return { ok: true, url: normalized };
}

export function getEffectiveBotApiUrl(cfg: ServerWhatsAppConfig): string {
  return (
    cfg.botApiUrl.trim().replace(/\/+$/, '') ||
    process.env.WHATSAPP_BOT_API_URL?.trim().replace(/\/+$/, '') ||
    ''
  );
}

export function getEffectiveBotApiKey(cfg: ServerWhatsAppConfig): string {
  return cfg.botApiKey.trim() || process.env.WHATSAPP_BOT_API_KEY?.trim() || '';
}

export function sanitizeWhatsAppConfig(cfg: ServerWhatsAppConfig): WhatsAppBotConfig {
  const effectiveKey = getEffectiveBotApiKey(cfg);
  const envConfigured = Boolean(
    process.env.WHATSAPP_BOT_API_URL?.trim() || process.env.WHATSAPP_BOT_API_KEY?.trim()
  );
  const preview =
    effectiveKey.length >= 4
      ? `••••${effectiveKey.slice(-4)}`
      : effectiveKey.length > 0
        ? '••••'
        : '';

  // Expire stale 8-digit pairing code cleanly
  if (
    cfg.pairingStatus === 'awaiting_code' &&
    cfg.pairingExpiresAt &&
    new Date(cfg.pairingExpiresAt).getTime() <= Date.now()
  ) {
    cfg.pairingStatus = cfg.botConnected ? 'linked' : 'idle';
    cfg.pairingCode = undefined;
    cfg.pairingExpiresAt = undefined;
  }

  const derivedPairingStatus: 'idle' | 'awaiting_code' | 'linked' =
    cfg.pairingStatus || (cfg.botConnected ? 'linked' : 'idle');

  return {
    botConnected: cfg.botConnected,
    connectionMode: cfg.connectionMode,
    pairingStatus: derivedPairingStatus,
    pairingCode: derivedPairingStatus === 'awaiting_code' ? cfg.pairingCode : undefined,
    pairingPhoneNumber: cfg.pairingPhoneNumber,
    pairingExpiresAt: derivedPairingStatus === 'awaiting_code' ? cfg.pairingExpiresAt : undefined,
    linkedDeviceName: cfg.linkedDeviceName,
    linkedAt: cfg.linkedAt,
    botName: cfg.botName,
    botPhoneNumber: cfg.botPhoneNumber,
    adminAlertPhone: cfg.adminAlertPhone || store.getState().settings.adminWhatsappNumber || '',
    botApiUrl: getEffectiveBotApiUrl(cfg),
    hasApiKey: Boolean(effectiveKey),
    apiKeyPreview: preview,
    envConfigured,
    selectedGroupId: cfg.selectedGroupId,
    selectedGroupName: cfg.selectedGroupName,
    groupAuthorized: cfg.groupAuthorized,
    canSendToGroup: cfg.canSendToGroup,
    notificationsEnabled: cfg.notificationsEnabled,
    simulateSendFailure: cfg.simulateSendFailure,
    events: { ...cfg.events },
    templates: { ...cfg.templates },
    availableGroups: cfg.availableGroups.map((g) => ({ ...g })),
    lastHeartbeatAt: cfg.lastHeartbeatAt,
    lastDisconnectReason: cfg.lastDisconnectReason,
    lastError: cfg.lastError,
  };
}

export function getWhatsAppAdminPayload(): WhatsAppAdminPayload {
  const state = store.getState();
  const messages = [...state.whatsappMessages].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  return {
    config: sanitizeWhatsAppConfig(state.whatsappConfig),
    messages: messages.slice(0, 100),
    stats: {
      sentCount: state.whatsappMessages.filter((m) => m.status === 'Sent').length,
      failedCount: state.whatsappMessages.filter((m) => m.status === 'Failed').length,
      queuedCount: state.whatsappMessages.filter((m) => m.status === 'Queued').length,
    },
    storage: getStorageStatus(),
  };
}

let detectedPublicOrigin = '';

export function setDetectedPublicOrigin(origin: string): void {
  const clean = origin.trim().replace(/\/+$/, '');
  if (!clean || clean.includes('localhost') || clean.includes('127.0.0.1')) return;
  detectedPublicOrigin = clean;
}

export function getAppBaseUrl(): string {
  const custom = store.getState().settings.publicAppUrl?.trim();
  if (custom) {
    return custom.replace(/\/+$/, '');
  }
  const raw = process.env.APP_URL?.trim();
  if (raw && !raw.includes('MY_APP_URL')) {
    return raw.replace(/\/+$/, '');
  }
  if (process.env.RENDER_EXTERNAL_URL?.trim()) {
    return process.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, '');
  }
  if (process.env.RAILWAY_PUBLIC_DOMAIN?.trim()) {
    return `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }
  if (process.env.FLY_APP_NAME?.trim()) {
    return `https://${process.env.FLY_APP_NAME.trim()}.fly.dev`;
  }
  if (detectedPublicOrigin) {
    return detectedPublicOrigin;
  }
  return 'http://localhost:3000';
}

export function getAdminPanelBaseUrl(): string {
  const customAdmin = store.getState().settings.adminPanelUrl?.trim();
  if (customAdmin) {
    return customAdmin.replace(/\/+$/, '');
  }
  const envAdmin = process.env.ADMIN_ORIGIN?.trim();
  if (envAdmin) {
    return envAdmin.replace(/\/+$/, '');
  }
  return getAppBaseUrl();
}

export function renderTemplate(template: string, variables: Record<string, string | number>): string {
  let output = template;
  for (const [key, value] of Object.entries(variables)) {
    const token = `{{${key}}}`;
    output = output.split(token).join(String(value));
  }
  return output;
}

export function resolveAdminWhatsAppPhone(): string {
  const state = store.getState();
  const cfg = state.whatsappConfig;
  const candidates = [
    cfg.adminAlertPhone,
    state.settings.adminWhatsappNumber,
    cfg.pairingPhoneNumber,
    cfg.botPhoneNumber,
  ];
  for (const raw of candidates) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const digits = clean.replace(/\D/g, '');
    if (digits === '8801700000000' || digits === '01700000000') continue;
    if (digits.length >= 10) return clean;
  }
  return '';
}

function isPersonalDmEvent(eventType: WhatsAppEventType): boolean {
  return eventType === 'player_approved_dm' || eventType === 'payment_pending_admin_dm';
}

function eventToToggleKey(eventType: WhatsAppEventType): WhatsAppToggleKey | null {
  switch (eventType) {
    case 'tournament_created':
      return 'tournamentCreated';
    case 'player_approved':
    case 'player_approved_dm':
      return 'playerApproved';
    case 'payment_pending_admin_dm':
      return 'paymentPendingAdminDm';
    case 'lottery_published':
      return 'lotteryPublished';
    case 'match_started':
      return 'matchLiveUpdates';
    case 'match_completed':
    case 'round_winners':
      return 'winnerLoserList';
    case 'champion_announced':
      return 'championAnnouncement';
    case 'test_message':
      return null;
  }
}

export function verifyEventBeforeSend(eventType: WhatsAppEventType, verifiedEntityId?: string): boolean {
  const state = store.getState();
  if (eventType === 'test_message') return true;
  if (!verifiedEntityId) return false;

  switch (eventType) {
    case 'tournament_created': {
      const t = state.tournaments.find((item) => item.id === verifiedEntityId);
      return Boolean(t && (t.status === 'Open' || t.status === 'Live'));
    }
    case 'player_approved':
    case 'player_approved_dm': {
      const payment = state.payments.find((p) => p.id === verifiedEntityId);
      if (!payment || payment.status !== 'Approved') return false;
      const reg = state.registrations.find((r) => r.id === payment.registrationId);
      return Boolean(
        reg && (reg.status === 'Confirmed' || reg.status === 'Eliminated' || reg.status === 'Champion')
      );
    }
    case 'payment_pending_admin_dm': {
      const payment = state.payments.find((p) => p.id === verifiedEntityId);
      return Boolean(payment && payment.status === 'Pending');
    }
    case 'lottery_published': {
      const draw = state.lotteryDraws.find((d) => d.id === verifiedEntityId);
      if (!draw || !draw.published) return false;
      return state.matches.some((m) => m.lotteryDrawId === draw.id);
    }
    case 'match_started': {
      const match = state.matches.find((m) => m.id === verifiedEntityId);
      return Boolean(match && !match.isBye && match.status === 'In Progress');
    }
    case 'match_completed': {
      const match = state.matches.find((m) => m.id === verifiedEntityId);
      return Boolean(match && !match.isBye && match.status === 'Completed' && match.winnerUsername);
    }
    case 'round_winners': {
      // verifiedEntityId formatted as `${tournamentId}:r${roundNumber}`
      const [tournamentId, roundPart] = verifiedEntityId.split(':r');
      const roundNumber = Number(roundPart);
      if (!tournamentId || !Number.isInteger(roundNumber)) return false;
      const roundMatches = state.matches.filter(
        (m) => m.tournamentId === tournamentId && m.roundNumber === roundNumber
      );
      return roundMatches.length > 0 && roundMatches.every((m) => m.status === 'Completed');
    }
    case 'champion_announced': {
      const tournament = state.tournaments.find((t) => t.id === verifiedEntityId);
      if (!tournament || tournament.status !== 'Completed') return false;
      return state.winners.some(
        (w) => w.tournamentId === tournament.id && w.placement === 'Champion'
      );
    }
  }
}

async function deliverMessageToBot(msg: WhatsAppMessageLog): Promise<{ ok: true } | { ok: false; error: string }> {
  const state = store.getState();
  const cfg = state.whatsappConfig;
  const isPersonalDm = isPersonalDmEvent(msg.eventType);

  if (cfg.connectionMode !== 'external_api' && isWhatsAppSocketConnected() && !isPersonalDm) {
    await syncRealWhatsAppGroups().catch(() => {});
  }

  if (!cfg.botConnected) {
    return { ok: false, error: 'হোয়াটসঅ্যাপ বট বর্তমানে ডিসকানেক্টেড আছে।' };
  }
  if (!isPersonalDm && (!cfg.selectedGroupId || !cfg.groupAuthorized)) {
    return { ok: false, error: 'নির্বাচিত হোয়াটসঅ্যাপ গ্রুপটি অ্যাডমিন কর্তৃক অনুমোদিত নয়।' };
  }

  if (cfg.simulateSendFailure) {
    return { ok: false, error: 'ব্যর্থতা পরীক্ষা মোড চালু থাকায় মেসেজ কিউ-তে রাখা হয়েছে।' };
  }

  if (cfg.connectionMode === 'external_api') {
    const baseUrl = getEffectiveBotApiUrl(cfg);
    if (!baseUrl) {
      return { ok: false, error: 'External Bot Backend URL is not configured.' };
    }
    const urlCheck = await validateExternalBotUrl(baseUrl);
    if (!urlCheck.ok) {
      return { ok: false, error: urlCheck.error };
    }

    const endpoint = isPersonalDm
      ? `${urlCheck.url}/send-direct-message`
      : `${urlCheck.url}/send-group-message`;
    const apiKey = getEffectiveBotApiKey(cfg);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': msg.idempotencyKey,
        'X-CarromX-Event': msg.eventType,
      };
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          groupId: msg.groupId,
          targetJid: msg.groupId,
          message: msg.messageBody,
          mentions: msg.mentions,
          eventType: msg.eventType,
          idempotencyKey: msg.idempotencyKey,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return {
          ok: false,
          error: `Bot API responded HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`,
        };
      }
      cfg.lastHeartbeatAt = new Date().toISOString();
      cfg.lastError = undefined;
      return { ok: true };
    } catch (err) {
      const reason =
        err instanceof Error && err.name === 'AbortError'
          ? 'Bot API request timed out (8s)'
          : err instanceof Error
            ? err.message
            : 'Bot API connection failed';
      cfg.lastError = reason;
      return { ok: false, error: reason };
    } finally {
      clearTimeout(timeout);
    }
  }

  if (isPersonalDm) {
    const dmRes = await sendRealWhatsAppDirectMessage(msg.groupId, msg.messageBody);
    if (!dmRes.ok) return { ok: false, error: dmRes.error };
    msg.groupId = dmRes.jid;
    return { ok: true };
  }

  // Built-in Real WhatsApp Web Multi-Device client
  return await sendRealWhatsAppMessage(msg.groupId, msg.messageBody, msg.mentions);
}

export interface DispatchWhatsAppInput {
  eventType: WhatsAppEventType;
  idempotencyKey: string;
  verifiedEntityId?: string;
  messageBody: string;
  mentions?: string[];
  directTargetPhone?: string;
  directTargetLabel?: string;
}

export async function dispatchWhatsAppEvent(
  input: DispatchWhatsAppInput
): Promise<{ status: 'Sent' | 'Failed' | 'Skipped' | 'Duplicate'; message?: WhatsAppMessageLog; reason?: string }> {
  const state = store.getState();
  const cfg = state.whatsappConfig;

  // 1. Strict event integrity check before dispatching
  if (!verifyEventBeforeSend(input.eventType, input.verifiedEntityId)) {
    return { status: 'Skipped', reason: 'Event entity could not be verified.' };
  }

  // 2. Strict idempotency check (never send same event/result twice)
  const existing = state.whatsappMessages.find(
    (m) => m.idempotencyKey === input.idempotencyKey && (m.status === 'Sent' || m.status === 'Queued')
  );
  if (existing) {
    return { status: 'Duplicate', message: existing, reason: 'Duplicate notification blocked.' };
  }

  // 3. Respect Admin notification toggles (except explicit test messages)
  if (input.eventType !== 'test_message') {
    if (!cfg.notificationsEnabled) {
      return { status: 'Skipped', reason: 'WhatsApp notifications are disabled.' };
    }
    const toggleKey = eventToToggleKey(input.eventType);
    if (toggleKey && !cfg.events[toggleKey]) {
      return { status: 'Skipped', reason: `Event category (${toggleKey}) is disabled.` };
    }
  }

  const nowIso = new Date().toISOString();
  const isPersonalDm = isPersonalDmEvent(input.eventType);
  const msg: WhatsAppMessageLog = {
    id: `wa-${crypto.randomUUID().slice(0, 8)}`,
    idempotencyKey: input.idempotencyKey,
    eventType: input.eventType,
    groupId: isPersonalDm ? (input.directTargetPhone || 'unassigned') : (cfg.selectedGroupId || 'unassigned'),
    groupName: isPersonalDm
      ? (input.directTargetLabel || 'ব্যক্তিগত ইনবক্স')
      : (cfg.selectedGroupName || 'গ্রুপ নির্বাচিত হয়নি'),
    messageBody: input.messageBody,
    mentions: input.mentions && input.mentions.length > 0 ? [...input.mentions] : undefined,
    status: 'Queued',
    attempts: 1,
    maxAttempts: 5,
    verifiedEntityId: input.verifiedEntityId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  state.whatsappMessages.unshift(msg);
  if (state.whatsappMessages.length > 250) {
    state.whatsappMessages = state.whatsappMessages.slice(0, 250);
  }

  const delivery = await deliverMessageToBot(msg);
  if (delivery.ok) {
    msg.status = 'Sent';
    msg.sentAt = new Date().toISOString();
    msg.lastError = undefined;
    msg.nextRetryAt = undefined;
  } else {
    msg.status = 'Failed';
    msg.lastError = delivery.error;
    msg.nextRetryAt = new Date(Date.now() + 60 * 1000).toISOString();
  }
  msg.updatedAt = new Date().toISOString();
  store.persist();

  return { status: msg.status === 'Sent' ? 'Sent' : 'Failed', message: msg };
}

export async function retryWhatsAppMessage(
  messageId: string
): Promise<{ ok: boolean; message?: WhatsAppMessageLog; error?: string }> {
  const state = store.getState();
  const msg = state.whatsappMessages.find((m) => m.id === messageId);
  if (!msg) {
    return { ok: false, error: 'Message log entry not found.' };
  }
  if (msg.status === 'Sent') {
    return { ok: true, message: msg };
  }

  if (!verifyEventBeforeSend(msg.eventType, msg.verifiedEntityId)) {
    return { ok: false, error: 'Source event is no longer valid for delivery.' };
  }

  // Refresh group target to currently authorized group if needed (for group messages only)
  const cfg = state.whatsappConfig;
  if (!isPersonalDmEvent(msg.eventType) && cfg.selectedGroupId && cfg.groupAuthorized) {
    msg.groupId = cfg.selectedGroupId;
    msg.groupName = cfg.selectedGroupName;
  }

  msg.attempts += 1;
  msg.updatedAt = new Date().toISOString();
  const delivery = await deliverMessageToBot(msg);

  if (delivery.ok) {
    msg.status = 'Sent';
    msg.sentAt = new Date().toISOString();
    msg.lastError = undefined;
    msg.nextRetryAt = undefined;
  } else {
    msg.status = 'Failed';
    msg.lastError = delivery.error;
    const backoffMs = Math.min(15 * 60 * 1000, Math.pow(2, msg.attempts) * 30 * 1000);
    msg.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
  }
  msg.updatedAt = new Date().toISOString();
  store.persist();

  return { ok: msg.status === 'Sent', message: msg, error: msg.lastError };
}

export async function retryAllFailedWhatsAppMessages(): Promise<{
  attempted: number;
  succeeded: number;
  failed: number;
}> {
  const state = store.getState();
  const failedIds = state.whatsappMessages
    .filter((m) => m.status === 'Failed')
    .map((m) => m.id);

  let succeeded = 0;
  let failed = 0;
  for (const id of failedIds) {
    const res = await retryWhatsAppMessage(id);
    if (res.ok) succeeded += 1;
    else failed += 1;
  }
  return { attempted: failedIds.length, succeeded, failed };
}

export async function processScheduledWhatsAppRetries(): Promise<void> {
  const state = store.getState();
  const cfg = state.whatsappConfig;
  if (!cfg.botConnected || cfg.simulateSendFailure) {
    return;
  }
  const groupReady = Boolean(cfg.groupAuthorized && cfg.canSendToGroup);
  const now = Date.now();
  const dueIds = state.whatsappMessages
    .filter(
      (m) =>
        m.status === 'Failed' &&
        m.attempts < m.maxAttempts &&
        (isPersonalDmEvent(m.eventType) || groupReady) &&
        (!m.nextRetryAt || new Date(m.nextRetryAt).getTime() <= now)
    )
    .slice(0, 5)
    .map((m) => m.id);

  for (const id of dueIds) {
    await retryWhatsAppMessage(id);
  }
}
