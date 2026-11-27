import fs from 'node:fs';
import type { Boom } from '@hapi/boom';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  useMultiFileAuthState,
  type GroupMetadata,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { WA_AUTH_DIR, WA_CREDS_FILE } from './paths.ts';
import { store } from './store.ts';
import type { WhatsAppGroupInfo } from '../src/types/tournament.ts';

const quietLogger = pino({ level: 'silent' });

let activeSock: WASocket | null = null;
let socketOpen = false;
let currentEpoch = 0;
let reconnectTimer: NodeJS.Timeout | null = null;
let onSocketOpenCallback: (() => Promise<void> | void) | null = null;
let cachedWaVersion: { version: [number, number, number]; fetchedAt: number } | null = null;

export function registerOnWhatsAppOpenCallback(cb: () => Promise<void> | void) {
  onSocketOpenCallback = cb;
}

export function hasRegisteredWhatsAppCreds(): boolean {
  try {
    if (!fs.existsSync(WA_CREDS_FILE)) return false;
    const raw = fs.readFileSync(WA_CREDS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as { registered?: boolean };
    return Boolean(parsed?.registered);
  } catch {
    return false;
  }
}

export function isWhatsAppSocketConnected(): boolean {
  return Boolean(activeSock && socketOpen);
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function wipeAuthDir() {
  try {
    fs.rmSync(WA_AUTH_DIR, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

function closeActiveSocket() {
  clearReconnectTimer();
  socketOpen = false;
  const sock = activeSock;
  activeSock = null;
  if (sock) {
    try {
      sock.ev.removeAllListeners('connection.update');
      sock.ev.removeAllListeners('creds.update');
      sock.ev.removeAllListeners('groups.upsert');
      sock.ev.removeAllListeners('groups.update');
      void sock.end(undefined);
    } catch {
      // Ignore socket close error
    }
  }
}

function extractPhoneFromJid(jid?: string): string {
  if (!jid) return '';
  const normalized = jidNormalizedUser(jid);
  const local = normalized.split('@')[0] || '';
  return local.replace(/\D/g, '');
}

function canSelfSendToGroup(meta: GroupMetadata, sock: WASocket): boolean {
  if (!meta.announce) return true;

  const selfJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
  const selfLid = (sock.user as { lid?: string } | undefined)?.lid
    ? jidNormalizedUser((sock.user as { lid?: string }).lid!)
    : '';
  const selfPhone = extractPhoneFromJid(selfJid);

  const me = meta.participants.find((p) => {
    const pid = p.id ? jidNormalizedUser(p.id) : '';
    const plid = (p as { lid?: string }).lid ? jidNormalizedUser((p as { lid?: string }).lid!) : '';
    const pPhone = (p as { phoneNumber?: string }).phoneNumber
      ? extractPhoneFromJid((p as { phoneNumber?: string }).phoneNumber)
      : extractPhoneFromJid(pid);

    return (
      (selfJid && pid === selfJid) ||
      (selfLid && (pid === selfLid || plid === selfLid)) ||
      (selfPhone && pPhone === selfPhone)
    );
  });

  if (!me) {
    if (meta.owner && selfJid && jidNormalizedUser(meta.owner) === selfJid) {
      return true;
    }
    return false;
  }

  const isAdmin = Boolean(me.admin === 'admin' || me.admin === 'superadmin' || me.isAdmin || me.isSuperAdmin);
  return isAdmin;
}

function mapGroupsMetadata(
  groupsMap: Record<string, GroupMetadata>,
  sock: WASocket,
  existingGroups: WhatsAppGroupInfo[]
): WhatsAppGroupInfo[] {
  return Object.values(groupsMap)
    .filter((g) => Boolean(g.id && g.id.endsWith('@g.us')))
    .map((meta) => {
      const prev = existingGroups.find((old) => old.id === meta.id);
      const canSend = canSelfSendToGroup(meta, sock) || Boolean(prev?.authorizedByAdmin);
      return {
        id: meta.id,
        name: meta.subject || meta.id,
        participantCount: Number(meta.size || meta.participants?.length || 0),
        botJoined: true,
        canSendMessages: canSend,
        authorizedByAdmin: prev?.authorizedByAdmin ?? false,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function syncRealWhatsAppGroups(): Promise<WhatsAppGroupInfo[]> {
  if (!activeSock || !socketOpen) {
    return store.getState().whatsappConfig.availableGroups;
  }
  const state = store.getState();
  const cfg = state.whatsappConfig;
  const groupsMap = await activeSock.groupFetchAllParticipating();
  const mapped = mapGroupsMetadata(groupsMap, activeSock, cfg.availableGroups);
  cfg.availableGroups = mapped;

  if (cfg.selectedGroupId) {
    const selected = mapped.find((g) => g.id === cfg.selectedGroupId);
    if (selected) {
      cfg.selectedGroupName = selected.name;
      cfg.canSendToGroup = selected.canSendMessages;
    } else {
      cfg.canSendToGroup = false;
    }
  }
  store.persist();
  return mapped;
}

async function resolveWaVersion(): Promise<[number, number, number] | undefined> {
  if (cachedWaVersion && Date.now() - cachedWaVersion.fetchedAt < 6 * 3600 * 1000) {
    return cachedWaVersion.version;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise<null>((resolve) => {
        controller.signal.addEventListener('abort', () => resolve(null), { once: true });
      }),
    ]);
    clearTimeout(timer);
    if (res && Array.isArray(res.version)) {
      cachedWaVersion = { version: res.version, fetchedAt: Date.now() };
      return res.version;
    }
  } catch {
    // Fallback to Baileys bundled WA Web version
  }
  return cachedWaVersion?.version;
}

async function openRegisteredSocket(): Promise<void> {
  if (!hasRegisteredWhatsAppCreds()) return;

  const epoch = ++currentEpoch;
  closeActiveSocket();

  if (!fs.existsSync(WA_AUTH_DIR)) {
    fs.mkdirSync(WA_AUTH_DIR, { recursive: true });
  }

  const [{ state, saveCreds }, version] = await Promise.all([
    useMultiFileAuthState(WA_AUTH_DIR),
    resolveWaVersion(),
  ]);

  if (epoch !== currentEpoch) return;

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    logger: quietLogger,
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    connectTimeoutMs: 30_000,
    defaultQueryTimeoutMs: 60_000,
    keepAliveIntervalMs: 25_000,
    retryRequestDelayMs: 500,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
  });

  activeSock = sock;

  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
    } catch {
      // Ignore transient fs save error
    }
  });

  sock.ev.on('groups.upsert', () => {
    if (epoch === currentEpoch && socketOpen) {
      void syncRealWhatsAppGroups().catch(() => {});
    }
  });

  sock.ev.on('groups.update', () => {
    if (epoch === currentEpoch && socketOpen) {
      void syncRealWhatsAppGroups().catch(() => {});
    }
  });

  sock.ev.on('connection.update', async (update) => {
    if (epoch !== currentEpoch) return;
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      socketOpen = true;
      const appState = store.getState();
      const cfg = appState.whatsappConfig;
      const phoneDigits = extractPhoneFromJid(sock.user?.id) || cfg.pairingPhoneNumber?.replace(/\D/g, '') || '';
      const formattedPhone = phoneDigits ? `+${phoneDigits}` : cfg.botPhoneNumber;
      const displayName = sock.user?.name?.trim();
      const nowIso = new Date().toISOString();

      cfg.connectionMode = 'relay_sandbox';
      cfg.botConnected = true;
      cfg.pairingStatus = 'linked';
      cfg.pairingCode = undefined;
      cfg.pairingExpiresAt = undefined;
      cfg.botPhoneNumber = formattedPhone;
      cfg.linkedDeviceName = displayName ? `${displayName} (${formattedPhone})` : `WhatsApp (${formattedPhone})`;
      cfg.linkedAt = cfg.linkedAt || nowIso;
      cfg.lastHeartbeatAt = nowIso;
      cfg.lastDisconnectReason = undefined;
      cfg.lastError = undefined;
      store.persist();

      try {
        const mapped = await syncRealWhatsAppGroups();
        if (!cfg.selectedGroupId && mapped.length > 0) {
          cfg.selectedGroupId = mapped[0].id;
          cfg.selectedGroupName = mapped[0].name;
          cfg.groupAuthorized = true;
          cfg.canSendToGroup = true;
          mapped[0].authorizedByAdmin = true;
          store.persist();
        }
      } catch {
        // Non-fatal
      }

      if (onSocketOpenCallback) {
        void Promise.resolve(onSocketOpenCallback()).catch(() => {});
      }
      return;
    }

    if (connection === 'close') {
      socketOpen = false;
      const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
      const errMsg =
        (lastDisconnect?.error as Error | undefined)?.message || 'WhatsApp connection closed.';
      const appState = store.getState();
      const cfg = appState.whatsappConfig;

      if (statusCode === DisconnectReason.loggedOut) {
        closeActiveSocket();
        wipeAuthDir();
        cfg.botConnected = false;
        cfg.pairingStatus = 'idle';
        cfg.pairingCode = undefined;
        cfg.pairingExpiresAt = undefined;
        cfg.linkedDeviceName = undefined;
        cfg.availableGroups = [];
        cfg.selectedGroupId = '';
        cfg.selectedGroupName = '';
        cfg.groupAuthorized = false;
        cfg.canSendToGroup = false;
        cfg.lastDisconnectReason = 'WhatsApp device was logged out from phone.';
        store.persist();
        return;
      }

      cfg.botConnected = false;
      cfg.lastDisconnectReason =
        statusCode === DisconnectReason.restartRequired
          ? 'Completing WhatsApp session handshake...'
          : errMsg;
      store.persist();

      const delayMs = statusCode === DisconnectReason.restartRequired ? 900 : 4000;
      clearReconnectTimer();
      reconnectTimer = setTimeout(() => {
        if (epoch === currentEpoch) {
          void openRegisteredSocket().catch(() => {});
        }
      }, delayMs);
      reconnectTimer.unref();
    }
  });
}

export async function initRealWhatsAppOnBoot(): Promise<void> {
  const state = store.getState();
  const cfg = state.whatsappConfig;

  if (cfg.connectionMode === 'external_api') {
    return;
  }

  if (hasRegisteredWhatsAppCreds()) {
    await openRegisteredSocket();
    return;
  }

  // Clear any legacy simulated state if no real WhatsApp session is registered on disk
  const hadLegacySimulatedGroups = cfg.availableGroups.some((g) =>
    g.id === '120363041928374655@g.us' || g.id === '120363098127364511@g.us'
  );
  if (cfg.botConnected || cfg.pairingStatus === 'awaiting_code' || hadLegacySimulatedGroups) {
    cfg.botConnected = false;
    cfg.pairingStatus = 'idle';
    cfg.pairingCode = undefined;
    cfg.pairingExpiresAt = undefined;
    cfg.linkedDeviceName = undefined;
    cfg.linkedAt = undefined;
    cfg.lastDisconnectReason = undefined;
    if (hadLegacySimulatedGroups) {
      cfg.availableGroups = [];
      cfg.selectedGroupId = '';
      cfg.selectedGroupName = '';
      cfg.groupAuthorized = false;
      cfg.canSendToGroup = false;
    }
    store.persist();
  }
}

async function attemptSinglePairing(
  digitsOnly: string,
  rawPhone: string,
  epoch: number
): Promise<{ code: string }> {
  closeActiveSocket();
  wipeAuthDir();
  fs.mkdirSync(WA_AUTH_DIR, { recursive: true });

  const [{ state, saveCreds }, version] = await Promise.all([
    useMultiFileAuthState(WA_AUTH_DIR),
    resolveWaVersion(),
  ]);

  if (epoch !== currentEpoch) {
    throw new Error('Pairing request superseded by a newer attempt.');
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    logger: quietLogger,
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    connectTimeoutMs: 30_000,
    defaultQueryTimeoutMs: 60_000,
    keepAliveIntervalMs: 25_000,
    retryRequestDelayMs: 500,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
  });

  activeSock = sock;

  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
    } catch {
      // Ignore transient fs save error
    }
  });

  return await new Promise<{ code: string }>((resolve, reject) => {
    let settled = false;
    let pairingIssued = false;

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        closeActiveSocket();
        wipeAuthDir();
        reject(new Error('Timed out connecting to WhatsApp servers. Please try again.'));
      }
    }, 30_000);

    sock.ev.on('groups.upsert', () => {
      if (epoch === currentEpoch && socketOpen) {
        void syncRealWhatsAppGroups().catch(() => {});
      }
    });

    sock.ev.on('groups.update', () => {
      if (epoch === currentEpoch && socketOpen) {
        void syncRealWhatsAppGroups().catch(() => {});
      }
    });

    sock.ev.on('connection.update', async (update) => {
      if (epoch !== currentEpoch) {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('Pairing request cancelled.'));
        }
        return;
      }

      const { connection, lastDisconnect, qr } = update;

      if (qr && !pairingIssued && !sock.authState.creds.registered) {
        pairingIssued = true;
        try {
          // Give cloud/hosting Noise streams enough time to settle before sending pairing IQ
          await new Promise((r) => setTimeout(r, 1100));
          if (epoch !== currentEpoch) return;
          const rawCode = await sock.requestPairingCode(digitsOnly);
          const clean = String(rawCode || '')
            .replace(/[^0-9A-Za-z]/g, '')
            .toUpperCase();
          if (clean.length !== 8) {
            throw new Error('WhatsApp returned an unexpected pairing code format.');
          }
          const formatted = `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve({ code: formatted });
          }
        } catch (err) {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            closeActiveSocket();
            wipeAuthDir();
            reject(
              err instanceof Error
                ? err
                : new Error('Failed to request pairing code from WhatsApp.')
            );
          }
        }
        return;
      }

      if (connection === 'open') {
        socketOpen = true;
        const appState = store.getState();
        const cfg = appState.whatsappConfig;
        const phoneDigits = extractPhoneFromJid(sock.user?.id) || digitsOnly;
        const formattedPhone = `+${phoneDigits}`;
        const displayName = sock.user?.name?.trim();
        const nowIso = new Date().toISOString();

        cfg.connectionMode = 'relay_sandbox';
        cfg.botConnected = true;
        cfg.pairingStatus = 'linked';
        cfg.pairingCode = undefined;
        cfg.pairingExpiresAt = undefined;
        cfg.pairingPhoneNumber = rawPhone;
        cfg.botPhoneNumber = formattedPhone;
        cfg.linkedDeviceName = displayName
          ? `${displayName} (${formattedPhone})`
          : `WhatsApp (${formattedPhone})`;
        cfg.linkedAt = nowIso;
        cfg.lastHeartbeatAt = nowIso;
        cfg.lastDisconnectReason = undefined;
        cfg.lastError = undefined;
        store.persist();

        try {
          await syncRealWhatsAppGroups();
        } catch {
          // Non-fatal
        }

        if (onSocketOpenCallback) {
          void Promise.resolve(onSocketOpenCallback()).catch(() => {});
        }
        return;
      }

      if (connection === 'close') {
        socketOpen = false;
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const errMsg =
          (lastDisconnect?.error as Error | undefined)?.message || 'WhatsApp connection closed.';

        // During pairing, after user enters the 8-digit code on their phone,
        // WhatsApp intentionally closes the initial socket with 515 (restartRequired)
        // and sets creds.registered = true so we reconnect with the paired session!
        if (
          statusCode === DisconnectReason.restartRequired ||
          sock.authState.creds.registered ||
          hasRegisteredWhatsAppCreds()
        ) {
          clearReconnectTimer();
          reconnectTimer = setTimeout(() => {
            if (epoch === currentEpoch) {
              void openRegisteredSocket().catch(() => {});
            }
          }, 900);
          reconnectTimer.unref();
          return;
        }

        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          closeActiveSocket();
          wipeAuthDir();
          reject(new Error(errMsg));
          return;
        }

        // Socket closed while awaiting phone entry (expired/rejected)
        const appState = store.getState();
        const cfg = appState.whatsappConfig;
        if (cfg.pairingStatus === 'awaiting_code' && !hasRegisteredWhatsAppCreds()) {
          cfg.botConnected = false;
          cfg.pairingStatus = 'idle';
          cfg.pairingCode = undefined;
          cfg.pairingExpiresAt = undefined;
          cfg.lastDisconnectReason = errMsg;
          store.persist();
        }
      }
    });
  });
}

export async function requestRealWhatsAppPairingCode(
  digitsOnly: string,
  rawPhone: string
): Promise<{ code: string }> {
  const epoch = ++currentEpoch;
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (epoch !== currentEpoch) {
      throw new Error('Pairing request superseded by a newer attempt.');
    }
    try {
      return await attemptSinglePairing(digitsOnly, rawPhone, epoch);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      const isCancelled = msg.includes('cancelled') || msg.includes('superseded');
      if (isCancelled || attempt >= 2) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 900));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to generate pairing code.');
}

export function shutdownSocketForBackupRestore(): void {
  ++currentEpoch;
  closeActiveSocket();
}

export async function cancelPendingRealPairing(): Promise<void> {
  ++currentEpoch;
  closeActiveSocket();
  if (!hasRegisteredWhatsAppCreds()) {
    wipeAuthDir();
  }
}

export async function unlinkRealWhatsAppSession(): Promise<void> {
  ++currentEpoch;
  clearReconnectTimer();
  const sock = activeSock;
  activeSock = null;
  socketOpen = false;
  if (sock) {
    try {
      await sock.logout('Unlinked by T ARENA Admin');
    } catch {
      try {
        await sock.end(undefined);
      } catch {
        // Ignore
      }
    }
  }
  wipeAuthDir();
}

export function formatPhoneToWaDigits(phone?: string): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('01')) {
    digits = `88${digits}`;
  } else if (digits.length === 10 && digits.startsWith('1')) {
    digits = `880${digits}`;
  }
  if (digits.length < 10 || digits.length > 15 || digits.startsWith('0')) {
    return '';
  }
  return digits;
}

export function toWhatsAppMention(phone?: string): { tag: string; jid?: string } {
  const digits = formatPhoneToWaDigits(phone);
  if (!digits) return { tag: '' };
  return {
    tag: `@${digits}`,
    jid: `${digits}@s.whatsapp.net`,
  };
}

export async function sendRealWhatsAppDirectMessage(
  phoneOrJid: string,
  messageBody: string
): Promise<{ ok: true; jid: string } | { ok: false; error: string }> {
  const trimmed = phoneOrJid.trim();
  let targetJid = '';

  if (trimmed.endsWith('@s.whatsapp.net') || trimmed.endsWith('@lid')) {
    targetJid = trimmed;
  } else {
    const digits = formatPhoneToWaDigits(trimmed);
    if (!digits) {
      return { ok: false, error: 'খেলোয়াড়ের সঠিক হোয়াটসঅ্যাপ নম্বর পাওয়া যায়নি।' };
    }
    targetJid = `${digits}@s.whatsapp.net`;
  }

  if (!activeSock || !socketOpen) {
    if (hasRegisteredWhatsAppCreds()) {
      void openRegisteredSocket().catch(() => {});
      return {
        ok: false,
        error: 'WhatsApp Web session is reconnecting. Personal message queued for retry.',
      };
    }
    return { ok: false, error: 'WhatsApp device is not linked yet.' };
  }

  try {
    const digits = targetJid.split('@')[0];
    if (digits && typeof activeSock.onWhatsApp === 'function') {
      const lookup = await activeSock.onWhatsApp(digits).catch(() => null);
      const first = Array.isArray(lookup) ? lookup[0] : undefined;
      if (first && first.exists === false) {
        return { ok: false, error: `+${digits} নম্বরটিতে হোয়াটসঅ্যাপ অ্যাকাউন্ট চালু নেই।` };
      }
      if (first?.jid) {
        targetJid = first.jid;
      }
    }

    await activeSock.sendMessage(targetJid, { text: messageBody });
    const cfg = store.getState().whatsappConfig;
    cfg.lastHeartbeatAt = new Date().toISOString();
    cfg.lastError = undefined;
    return { ok: true, jid: targetJid };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Failed to deliver WhatsApp DM.';
    const cfg = store.getState().whatsappConfig;
    cfg.lastError = reason;
    return { ok: false, error: reason };
  }
}

export async function sendRealWhatsAppMessage(
  groupId: string,
  messageBody: string,
  mentions?: string[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanJid = groupId.trim();
  if (
    !cleanJid ||
    (!cleanJid.endsWith('@g.us') && !cleanJid.endsWith('@s.whatsapp.net') && !cleanJid.endsWith('@lid'))
  ) {
    return { ok: false, error: 'Invalid WhatsApp target JID.' };
  }

  if (!activeSock || !socketOpen) {
    if (hasRegisteredWhatsAppCreds()) {
      void openRegisteredSocket().catch(() => {});
      return {
        ok: false,
        error: 'WhatsApp Web session is reconnecting. Message queued for automatic retry.',
      };
    }
    return { ok: false, error: 'WhatsApp device is not linked yet.' };
  }

  try {
    const cleanMentions = Array.from(
      new Set(
        (mentions || [])
          .map((m) => m.trim())
          .filter((m) => m.endsWith('@s.whatsapp.net') || m.endsWith('@lid'))
      )
    );
    await activeSock.sendMessage(cleanJid, {
      text: messageBody,
      ...(cleanMentions.length > 0 ? { mentions: cleanMentions } : {}),
    });
    const cfg = store.getState().whatsappConfig;
    cfg.lastHeartbeatAt = new Date().toISOString();
    cfg.lastError = undefined;
    return { ok: true };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Failed to deliver WhatsApp message.';
    const cfg = store.getState().whatsappConfig;
    cfg.lastError = reason;
    return { ok: false, error: reason };
  }
}
