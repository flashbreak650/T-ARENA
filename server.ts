import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createEncryptedBackup, restoreEncryptedBackup } from './server/backup.ts';
import { DATA_DIR, SESSION_SECRET_FILE, UPLOADS_DIR } from './server/paths.ts';
import {
  computeRoundLabel,
  DEFAULT_WHATSAPP_TEMPLATES,
  hashSecret,
  sanitizeUser,
  store,
  verifySecret,
} from './server/store.ts';
import {
  cancelPendingRealPairing,
  hasRegisteredWhatsAppCreds,
  initRealWhatsAppOnBoot,
  isWhatsAppSocketConnected,
  registerOnWhatsAppOpenCallback,
  requestRealWhatsAppPairingCode,
  syncRealWhatsAppGroups,
  toWhatsAppMention,
  unlinkRealWhatsAppSession,
} from './server/baileys.ts';
import {
  dispatchWhatsAppEvent,
  getAdminPanelBaseUrl,
  getAppBaseUrl,
  getEffectiveBotApiKey,
  getWhatsAppAdminPayload,
  processScheduledWhatsAppRetries,
  renderTemplate,
  resolveAdminWhatsAppPhone,
  retryAllFailedWhatsAppMessages,
  retryWhatsAppMessage,
  setDetectedPublicOrigin,
  validateExternalBotUrl,
} from './server/whatsapp.ts';
import type {
  LeaderboardEntry,
  MatchRecord,
  MatchResultLog,
  PaymentMethod,
  PaymentRecord,
  PrizeMode,
  Tournament,
  TournamentPrizeTier,
  TournamentRegistration,
  TournamentStatus,
  UserProfile,
  WhatsAppToggleKey,
} from './src/types/tournament.ts';

const PORT = Number(process.env.PORT || 3000);

type ServerAppMode = 'all' | 'player' | 'admin';

function resolveAppMode(): ServerAppMode {
  const raw = process.env.APP_MODE?.trim().toLowerCase();
  if (raw === 'admin') return 'admin';
  if (raw === 'player') return 'player';
  return 'all';
}

const APP_MODE = resolveAppMode();

function resolveMainApiUrl(): string {
  const raw = process.env.MAIN_API_URL?.trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.username || parsed.password) return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const MAIN_API_URL = APP_MODE === 'admin' ? resolveMainApiUrl() : '';

function normalizeOrigin(raw?: string | null): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function getAllowedAdminOrigins(): Set<string> {
  const allowed = new Set<string>();
  const add = (val?: string | null) => {
    const origin = normalizeOrigin(val);
    if (origin) allowed.add(origin);
  };
  add(process.env.ADMIN_ORIGIN);
  if (process.env.ADMIN_CORS_ORIGINS) {
    for (const entry of process.env.ADMIN_CORS_ORIGINS.split(',')) {
      add(entry);
    }
  }
  add(store.getState().settings.adminPanelUrl);
  return allowed;
}

function resolveSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && !fromEnv.startsWith('MY_')) {
    return fromEnv;
  }
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

interface SessionPayload {
  sub: string;
  role: 'player' | 'admin';
  carromPoolId?: string;
  exp: number;
}

function signToken(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req: Request): SessionPayload | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return verifyToken(auth.slice(7).trim());
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const session = extractBearer(req);
  if (!session || session.role !== 'admin') {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  next();
}

function enrichTournaments(tournaments: Tournament[]): Tournament[] {
  const state = store.getState();
  return tournaments.map((t) => {
    const regs = state.registrations.filter((r) => r.tournamentId === t.id);
    const registeredCount = regs.filter(
      (r) => r.status === 'Confirmed' || r.status === 'Eliminated' || r.status === 'Champion'
    ).length;
    const pendingCount = regs.filter((r) => r.status === 'Pending').length;
    return {
      ...t,
      registeredCount,
      pendingCount,
    };
  });
}

function buildLeaderboard(): LeaderboardEntry[] {
  const state = store.getState();
  const sorted = [...state.users]
    .filter((u) => u.role === 'player')
    .sort((a, b) => {
      if (b.championships !== a.championships) return b.championships - a.championships;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.losses - b.losses;
    });

  return sorted.map((u, idx) => {
    const total = u.wins + u.losses;
    return {
      rank: idx + 1,
      id: u.id,
      username: u.username,
      carromPoolId: u.carromPoolId,
      avatarUrl: u.avatarUrl,
      wins: u.wins,
      losses: u.losses,
      tournamentsPlayed: u.tournamentsPlayed,
      championships: u.championships,
      winRate: total > 0 ? Math.round((u.wins / total) * 100) : 0,
      isDemo: u.isDemo,
    };
  });
}

function pushNotification(
  carromPlayerId: string,
  title: string,
  message: string,
  category: 'payment' | 'lottery' | 'match' | 'system'
) {
  const state = store.getState();
  state.notifications.unshift({
    id: `not-${crypto.randomUUID().slice(0, 8)}`,
    carromPlayerId,
    title,
    message,
    category,
    read: false,
    createdAt: new Date().toISOString(),
  });
  if (state.notifications.length > 200) {
    state.notifications = state.notifications.slice(0, 200);
  }
}

const BN_DIGITS_MAP = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS_MAP[Number(d)] ?? d);
}

function translateWaRoundLabel(label: string): string {
  if (label === 'Grand Final') return 'গ্র্যান্ড ফাইনাল';
  if (label === 'Semifinal') return 'সেমিফাইনাল';
  if (label === 'Quarterfinal') return 'কোয়ার্টার ফাইনাল';
  const match = /^Round\s+(\d+)$/i.exec(label.trim());
  if (match) return `রাউন্ড ${toBnDigits(match[1])}`;
  return label;
}

function resolvePlayerPhone(carromPlayerId?: string | null, registrationId?: string | null): string {
  const state = store.getState();
  if (registrationId) {
    const reg = state.registrations.find((r) => r.id === registrationId);
    if (reg?.contactNumber) return reg.contactNumber;
  }
  if (carromPlayerId) {
    const upper = carromPlayerId.toUpperCase();
    const user = state.users.find((u) => u.carromPoolId.toUpperCase() === upper);
    if (user?.contactNumber) return user.contactNumber;
    const pay = state.payments.find((p) => p.carromPlayerId.toUpperCase() === upper);
    if (pay?.contactNumber) return pay.contactNumber;
  }
  return '';
}

function buildMentionedPlayer(
  name: string,
  carromId?: string | null,
  registrationId?: string | null,
  mentionSet?: Set<string>
): string {
  const phone = resolvePlayerPhone(carromId, registrationId);
  const mention = toWhatsAppMention(phone);
  if (mention.jid) {
    mentionSet?.add(mention.jid);
    return `${mention.tag} (*${name}*)`;
  }
  return `*${name}*`;
}

function detectImageExtension(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function isValidUrlOrLocalAsset(value: string): boolean {
  if (value.startsWith('/src/assets/') && !value.includes('..')) return true;
  if (value.startsWith('/uploads/') && !value.includes('..')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function parsePrizeConfig(body: Record<string, unknown>, fallbackPool = 0): {
  prizeMode: PrizeMode;
  winnerCount: 2 | 3;
  prizeTiers: TournamentPrizeTier[];
  prizePool: number;
} {
  const prizeMode: PrizeMode =
    body?.prizeMode === 'item' || body?.prizeMode === 'hybrid' ? body.prizeMode : 'cash';
  const winnerCount: 2 | 3 = body?.winnerCount === 3 || Number(body?.winnerCount) === 3 ? 3 : 2;

  const rawTiers = Array.isArray(body?.prizeTiers) ? body.prizeTiers : [];
  const prizeTiers: TournamentPrizeTier[] = [];

  for (let i = 0; i < winnerCount; i++) {
    const rank = (i + 1) as 1 | 2 | 3;
    const found = rawTiers.find((t: Record<string, unknown>) => Number(t?.rank) === rank) || rawTiers[i];
    const rewardText =
      found && typeof (found as Record<string, unknown>).rewardText === 'string'
        ? String((found as Record<string, unknown>).rewardText).trim().slice(0, 80)
        : '';
    const rawCash = found ? Number((found as Record<string, unknown>).cashAmount) : NaN;
    const cashAmount = Number.isFinite(rawCash) && rawCash >= 0 ? Math.floor(rawCash) : undefined;
    if (rewardText || (cashAmount !== undefined && cashAmount > 0)) {
      prizeTiers.push({
        rank,
        rewardText: rewardText || `${cashAmount ?? 0} টাকা`,
        ...(cashAmount !== undefined ? { cashAmount } : {}),
      });
    }
  }

  let prizePool = Number.isFinite(Number(body?.prizePool)) && Number(body?.prizePool) >= 0
    ? Number(body.prizePool)
    : fallbackPool;

  if (prizeMode === 'item') {
    prizePool = 0;
  } else if (prizeTiers.some((t) => (t.cashAmount ?? 0) > 0) && (!Number.isFinite(Number(body?.prizePool)) || Number(body?.prizePool) === 0)) {
    prizePool = prizeTiers.reduce((sum, t) => sum + (t.cashAmount ?? 0), 0);
  }

  return { prizeMode, winnerCount, prizeTiers, prizePool };
}

function formatWaSinglePrize(amount: number, rewardText?: string): string {
  const item = rewardText?.trim() || '';
  if (amount > 0 && item && item !== `${amount} টাকা`) {
    return `${toBnDigits(amount)} টাকা + ${item}`;
  }
  if (item) return item;
  return `${toBnDigits(amount)} টাকা`;
}

function formatWaTournamentPrize(tournament: Tournament): string {
  const mode = tournament.prizeMode || 'cash';
  const tiers = tournament.prizeTiers || [];
  const medals = ['🥇 ১ম', '🥈 ২য়', '🥉 ৩য়'];

  if ((mode === 'item' || mode === 'hybrid') && tiers.length > 0) {
    const tierLines = tiers
      .map((t, idx) => {
        const label = medals[t.rank - 1] || `${toBnDigits(idx + 1)}ম`;
        const val = formatWaSinglePrize(t.cashAmount ?? 0, t.rewardText);
        return `${label}: ${val}`;
      })
      .join('\n');
    if (mode === 'hybrid' && tournament.prizePool > 0) {
      return `${toBnDigits(tournament.prizePool)} টাকা + গেম আইটেম (${toBnDigits(tournament.winnerCount || tiers.length)} জন বিজয়ী)\n${tierLines}`;
    }
    return `মোট ${toBnDigits(tournament.winnerCount || tiers.length)} জন বিজয়ী\n${tierLines}`;
  }

  return `${toBnDigits(tournament.prizePool)} টাকা`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((req, _res, next) => {
    const forwardedHost = req.headers['x-forwarded-host'];
    const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get('host');
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto =
      (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() ||
      req.protocol ||
      'https';
    if (host) {
      setDetectedPublicOrigin(`${proto}://${host}`);
    }
    next();
  });

  // Explicit allowlisted CORS for separate Admin Panel hosting (never wildcard '*')
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
      next();
      return;
    }
    const reqOrigin = normalizeOrigin(
      typeof req.headers.origin === 'string' ? req.headers.origin : ''
    );
    const forwardedHost = req.headers['x-forwarded-host'];
    const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get('host');
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto =
      (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() ||
      req.protocol ||
      'https';
    const sameOrigin = host ? normalizeOrigin(`${proto}://${host}`) : '';

    if (reqOrigin) {
      const allowedOrigins = getAllowedAdminOrigins();
      if (reqOrigin === sameOrigin || allowedOrigins.has(reqOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // When running as a separate Node Admin Server with MAIN_API_URL, proxy /api and /uploads server-to-server
  if (MAIN_API_URL) {
    app.get('/api/health', (_req, res) => {
      res.json({
        ok: true,
        mode: 'proxy',
        appMode: APP_MODE,
        serverTime: new Date().toISOString(),
      });
    });

    app.use(['/api', '/uploads'], express.raw({ type: '*/*', limit: '16mb' }), async (req, res) => {
      try {
        const targetUrl = `${MAIN_API_URL}${req.originalUrl}`;
        const forwardHeaders = new Headers();
        if (typeof req.headers.authorization === 'string') {
          forwardHeaders.set('Authorization', req.headers.authorization);
        }
        if (typeof req.headers['content-type'] === 'string') {
          forwardHeaders.set('Content-Type', req.headers['content-type']);
        }
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0;
        const upstream = await fetch(targetUrl, {
          method: req.method,
          headers: forwardHeaders,
          body: hasBody ? new Uint8Array(req.body) : undefined,
        });
        res.status(upstream.status);
        const contentType = upstream.headers.get('content-type');
        if (contentType) res.setHeader('Content-Type', contentType);
        const cacheControl = upstream.headers.get('cache-control');
        if (cacheControl) res.setHeader('Cache-Control', cacheControl);
        const arrayBuf = await upstream.arrayBuffer();
        res.send(Buffer.from(arrayBuf));
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? `Upstream server unreachable: ${err.message}` : 'Upstream server unreachable.',
        });
      }
    });
  }

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      fallthrough: true,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'public, max-age=604800');
      },
    })
  );

  // Banner upload route supports up to 2MB image (~2.8MB base64 JSON payload)
  app.post('/api/admin/upload-banner', express.json({ limit: '4mb' }), requireAdmin, (req, res) => {
    const rawData = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64.trim() : '';
    if (!rawData) {
      res.status(400).json({ error: 'ছবির ফাইল পাওয়া যায়নি।' });
      return;
    }

    const base64Payload = rawData.includes(',') ? rawData.slice(rawData.indexOf(',') + 1) : rawData;
    const buffer = Buffer.from(base64Payload, 'base64');

    if (buffer.length === 0) {
      res.status(400).json({ error: 'অবৈধ ছবির ফাইল।' });
      return;
    }
    if (buffer.length > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'ব্যানার ছবি সর্বোচ্চ ২ মেগাবাইটের মধ্যে হতে হবে।' });
      return;
    }

    const ext = detectImageExtension(buffer);
    if (!ext) {
      res.status(400).json({ error: 'শুধুমাত্র PNG, JPG বা WebP ছবি আপলোড করা যাবে।' });
      return;
    }

    const filename = `banner-${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    res.status(201).json({ url: `/uploads/${filename}`, sizeBytes: buffer.length });
  });

  app.use(express.json({ limit: '1mb' }));

  if (!MAIN_API_URL) {
    registerOnWhatsAppOpenCallback(() => processScheduledWhatsAppRetries());
    void initRealWhatsAppOnBoot().catch((err) => {
      console.warn('WhatsApp boot restore warning:', err instanceof Error ? err.message : err);
    });
  }

  // 1. Health Check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'connected',
      appMode: APP_MODE,
      serverTime: new Date().toISOString(),
    });
  });

  // 2. Public Bootstrap
  app.get('/api/bootstrap', (req, res) => {
    const state = store.getState();
    const session = extractBearer(req);
    let currentUser: UserProfile | null = null;

    if (session && session.role === 'player') {
      const found = state.users.find((u) => u.id === session.sub);
      if (found && found.status === 'active') {
        currentUser = sanitizeUser(found);
      }
    }

    const visibleTournaments = enrichTournaments(
      state.tournaments.filter((t) => t.status !== 'Draft' && t.status !== 'Cancelled')
    );

    const playerNotifications = currentUser
      ? state.notifications.filter((n) => n.carromPlayerId === currentUser?.carromPoolId)
      : [];

    const playerRegistrations = currentUser
      ? state.registrations.filter(
          (r) => r.userId === currentUser?.id || r.carromPlayerId === currentUser?.carromPoolId
        )
      : [];

    const playerPayments = currentUser
      ? state.payments.filter(
          (p) => p.userId === currentUser?.id || p.carromPlayerId === currentUser?.carromPoolId
        )
      : [];

    const playerMatches = currentUser
      ? state.matches.filter(
          (m) =>
            m.player1CarromId === currentUser?.carromPoolId ||
            m.player2CarromId === currentUser?.carromPoolId
        )
      : [];

    res.json({
      tournaments: visibleTournaments,
      leaderboard: buildLeaderboard(),
      winners: state.winners,
      matches: state.matches,
      paymentConfig: {
        bkashNumber: state.settings.bkashNumber,
        nagadNumber: state.settings.nagadNumber,
        defaultPaymentInstructions: state.settings.defaultPaymentInstructions,
        currencySymbol: state.settings.currencySymbol,
        tournamentRulesNote: state.settings.tournamentRulesNote,
      },
      currentUser,
      notifications: playerNotifications,
      myRegistrations: playerRegistrations,
      myPayments: playerPayments,
      myMatches: playerMatches,
    });
  });

  // 3. Player Auth & Profile
  app.post('/api/auth/player/demo-login', (req, res) => {
    const state = store.getState();
    const requestedId = typeof req.body?.userId === 'string' ? req.body.userId : 'usr-rafi';
    const user = state.users.find((u) => u.id === requestedId && u.role === 'player' && u.isDemo);
    if (!user) {
      res.status(404).json({ error: 'Demo player account not found.' });
      return;
    }
    const token = signToken({
      sub: user.id,
      role: 'player',
      carromPoolId: user.carromPoolId,
      exp: Date.now() + 7 * 24 * 3600 * 1000,
    });
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/player/register', (req, res) => {
    const state = store.getState();
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const carromPoolId = typeof req.body?.carromPoolId === 'string' ? req.body.carromPoolId.trim().toUpperCase() : '';
    const contactNumber = typeof req.body?.contactNumber === 'string' ? req.body.contactNumber.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (username.length < 3 || username.length > 40) {
      res.status(400).json({ error: 'Username must be between 3 and 40 characters.' });
      return;
    }
    if (carromPoolId.length < 4 || carromPoolId.length > 30) {
      res.status(400).json({ error: 'Valid Carrom Pool ID is required.' });
      return;
    }
    if (contactNumber.length < 7) {
      res.status(400).json({ error: 'Valid contact number is required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const duplicate = state.users.find(
      (u) =>
        u.carromPoolId.toUpperCase() === carromPoolId ||
        (email && u.email.toLowerCase() === email)
    );
    if (duplicate) {
      res.status(409).json({ error: 'An account with this Carrom Pool ID or email already exists.' });
      return;
    }

    const newUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      username,
      carromPoolId,
      email: email || `${username.toLowerCase().replace(/[^a-z0-9]/g, '')}@player.carromx`,
      contactNumber,
      avatarUrl: '',
      role: 'player' as const,
      status: 'active' as const,
      wins: 0,
      losses: 0,
      tournamentsPlayed: 0,
      championships: 0,
      achievements: ['T ARENA Verified Member'],
      isDemo: false,
      createdAt: new Date().toISOString(),
      passwordHash: hashSecret(password),
    };

    state.users.push(newUser);
    pushNotification(
      newUser.carromPoolId,
      'T ARENA-তে স্বাগতম',
      'আপনার খেলোয়াড় প্রোফাইল সক্রিয় হয়েছে। যেকোনো উন্মুক্ত টুর্নামেন্টে জয়েন করুন।',
      'system'
    );
    store.persist();

    const token = signToken({
      sub: newUser.id,
      role: 'player',
      carromPoolId: newUser.carromPoolId,
      exp: Date.now() + 7 * 24 * 3600 * 1000,
    });
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  app.post('/api/auth/player/login', (req, res) => {
    const state = store.getState();
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Carrom Pool ID / Email and password are required.' });
      return;
    }

    const user = state.users.find(
      (u) =>
        u.role === 'player' &&
        (u.carromPoolId.toLowerCase() === identifier.toLowerCase() ||
          u.email.toLowerCase() === identifier.toLowerCase())
    );

    if (!user || !verifySecret(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (user.status === 'suspended') {
      res.status(403).json({ error: 'Account is suspended. Contact tournament administration.' });
      return;
    }

    const token = signToken({
      sub: user.id,
      role: 'player',
      carromPoolId: user.carromPoolId,
      exp: Date.now() + 7 * 24 * 3600 * 1000,
    });
    res.json({ token, user: sanitizeUser(user) });
  });

  app.patch('/api/player/profile', (req, res) => {
    const session = extractBearer(req);
    if (!session || session.role !== 'player') {
      res.status(401).json({ error: 'Player sign-in required.' });
      return;
    }
    const state = store.getState();
    const user = state.users.find((u) => u.id === session.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : user.username;
    const contactNumber =
      typeof req.body?.contactNumber === 'string' ? req.body.contactNumber.trim() : user.contactNumber;
    const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : user.avatarUrl;

    if (username.length < 3 || username.length > 40) {
      res.status(400).json({ error: 'Username must be between 3 and 40 characters.' });
      return;
    }
    if (avatarUrl && !isValidUrlOrLocalAsset(avatarUrl)) {
      res.status(400).json({ error: 'Invalid avatar URL.' });
      return;
    }

    user.username = username;
    user.contactNumber = contactNumber;
    user.avatarUrl = avatarUrl;
    store.persist();

    res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/player/notifications/read', (req, res) => {
    const session = extractBearer(req);
    if (!session || session.role !== 'player' || !session.carromPoolId) {
      res.status(401).json({ error: 'Player sign-in required.' });
      return;
    }
    const state = store.getState();
    for (const n of state.notifications) {
      if (n.carromPlayerId === session.carromPoolId) {
        n.read = true;
      }
    }
    store.persist();
    res.json({ ok: true });
  });

  // 4. Admin Auth Status, First-Run Claim & Login
  app.get('/api/admin/auth-status', (_req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const state = store.getState();
    const configuredViaEnv = Boolean(envPasscode);
    const hasClaimedHash = Boolean(state.adminCredentialHash);

    res.json({
      configuredViaEnv,
      needsSetup: !configuredViaEnv && !hasClaimedHash,
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const state = store.getState();
    if (envPasscode) {
      res.status(403).json({ error: 'Admin passcode is already managed via server environment.' });
      return;
    }
    if (state.adminCredentialHash) {
      res.status(409).json({ error: 'Admin passcode has already been claimed.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (passcode.length < 8) {
      res.status(400).json({ error: 'Admin passcode must be at least 8 characters.' });
      return;
    }

    state.adminCredentialHash = hashSecret(passcode);
    store.persist();

    const token = signToken({
      sub: 'admin',
      role: 'admin',
      exp: Date.now() + 12 * 3600 * 1000,
    });
    res.status(201).json({ token });
  });

  app.post('/api/admin/login', (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!passcode) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const state = store.getState();

    let valid = false;
    if (state.adminCredentialHash) {
      valid = verifySecret(passcode, state.adminCredentialHash);
    } else if (envPasscode) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPasscode);
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      res.status(400).json({ error: 'Admin passcode has not been initialized yet.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Incorrect admin passcode.' });
      return;
    }

    const token = signToken({
      sub: 'admin',
      role: 'admin',
      exp: Date.now() + 12 * 3600 * 1000,
    });
    res.json({ token });
  });

  // 5. Tournament Details & Join Flow
  app.get('/api/tournaments', (_req, res) => {
    const state = store.getState();
    const visible = enrichTournaments(
      state.tournaments.filter((t) => t.status !== 'Draft' && t.status !== 'Cancelled')
    );
    res.json({ tournaments: visible });
  });

  app.get('/api/tournaments/:id', (req, res) => {
    const state = store.getState();
    const tournament = state.tournaments.find((t) => t.id === req.params.id);
    if (!tournament) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }

    const [enriched] = enrichTournaments([tournament]);
    const confirmedPlayers = state.registrations.filter(
      (r) =>
        r.tournamentId === tournament.id &&
        (r.status === 'Confirmed' || r.status === 'Eliminated' || r.status === 'Champion')
    );
    const publishedDraws = state.lotteryDraws.filter(
      (d) => d.tournamentId === tournament.id && d.published
    );
    const matches = state.matches
      .filter((m) => m.tournamentId === tournament.id)
      .sort((a, b) => a.roundNumber - b.roundNumber || a.matchNumber - b.matchNumber);

    res.json({
      tournament: enriched,
      confirmedPlayers,
      draws: publishedDraws,
      matches,
    });
  });

  app.post('/api/tournaments/:id/join', async (req, res) => {
    const state = store.getState();
    const session = extractBearer(req);
    const tournament = state.tournaments.find((t) => t.id === req.params.id);

    if (!tournament) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }
    if (tournament.status !== 'Open') {
      res.status(400).json({ error: `Registration is currently closed (${tournament.status}).` });
      return;
    }

    const carromUsername =
      typeof req.body?.carromUsername === 'string' ? req.body.carromUsername.trim() : '';
    const carromPlayerId =
      typeof req.body?.carromPlayerId === 'string'
        ? req.body.carromPlayerId.trim().toUpperCase()
        : '';
    const contactNumber =
      typeof req.body?.contactNumber === 'string' ? req.body.contactNumber.trim() : '';
    const method: PaymentMethod = req.body?.method === 'Nagad' ? 'Nagad' : 'bKash';
    const transactionId =
      typeof req.body?.transactionId === 'string' ? req.body.transactionId.trim().toUpperCase() : '';
    const senderNumber =
      typeof req.body?.senderNumber === 'string' ? req.body.senderNumber.trim() : '';
    const proofNote = typeof req.body?.proofNote === 'string' ? req.body.proofNote.trim() : '';

    if (carromUsername.length < 2 || carromUsername.length > 50) {
      res.status(400).json({ error: 'Valid Carrom Pool username is required.' });
      return;
    }
    if (carromPlayerId.length < 4 || carromPlayerId.length > 35) {
      res.status(400).json({ error: 'Valid Carrom Pool Player ID is required.' });
      return;
    }
    if (contactNumber.length < 7) {
      res.status(400).json({ error: 'Valid contact phone number is required.' });
      return;
    }
    if (transactionId.length < 5 || transactionId.length > 40) {
      res.status(400).json({ error: 'Valid payment Transaction ID is required.' });
      return;
    }
    if (senderNumber.length < 7) {
      res.status(400).json({ error: 'Valid payment sender number is required.' });
      return;
    }

    const confirmedCount = state.registrations.filter(
      (r) => r.tournamentId === tournament.id && r.status === 'Confirmed'
    ).length;
    if (confirmedCount >= tournament.maxCapacity) {
      res.status(409).json({ error: 'Tournament has already reached full confirmed capacity.' });
      return;
    }

    const duplicatePlayer = state.registrations.find(
      (r) =>
        r.tournamentId === tournament.id &&
        r.status !== 'Rejected' &&
        (r.carromPlayerId.toUpperCase() === carromPlayerId ||
          (session?.role === 'player' && r.userId && r.userId === session.sub))
    );
    if (duplicatePlayer) {
      res.status(409).json({
        error: `This player (${carromPlayerId}) already has a ${duplicatePlayer.status} registration in this tournament.`,
      });
      return;
    }

    const duplicateTrx = state.payments.find(
      (p) =>
        p.tournamentId === tournament.id &&
        p.method === method &&
        p.transactionId.toUpperCase() === transactionId &&
        p.status !== 'Rejected'
    );
    if (duplicateTrx) {
      res.status(409).json({ error: 'This Transaction ID has already been submitted for this tournament.' });
      return;
    }

    const linkedUser =
      session?.role === 'player'
        ? state.users.find((u) => u.id === session.sub)
        : state.users.find((u) => u.carromPoolId.toUpperCase() === carromPlayerId);

    const registration: TournamentRegistration = {
      id: `reg-${crypto.randomUUID().slice(0, 8)}`,
      tournamentId: tournament.id,
      userId: linkedUser?.id,
      carromUsername,
      carromPlayerId,
      contactNumber,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };

    const payment: PaymentRecord = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      registrationId: registration.id,
      tournamentId: tournament.id,
      tournamentTitle: tournament.title,
      userId: linkedUser?.id,
      carromUsername,
      carromPlayerId,
      contactNumber,
      method,
      amount: tournament.entryFee,
      transactionId,
      senderNumber,
      proofNote,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };

    state.registrations.push(registration);
    state.payments.push(payment);
    pushNotification(
      carromPlayerId,
      `পেমেন্ট জমা হয়েছে — ${tournament.title}`,
      `ট্রানজেকশন আইডি ${transactionId} (${method === 'bKash' ? 'বিকাশ' : 'নগদ'}) অ্যাডমিন যাচাইয়ের অপেক্ষায় আছে। অনুমোদিত হলেই নিশ্চিত তালিকায় যুক্ত হবেন।`,
      'payment'
    );
    store.persist();

    // Notify Admin's personal WhatsApp inbox immediately so Admin can review & accept the registration
    let adminAlertStatus: string | undefined;
    const adminPhone = resolveAdminWhatsAppPhone();
    if (adminPhone) {
      const adminMsgBody = renderTemplate(state.whatsappConfig.templates.paymentPendingAdminDm, {
        tournamentName: tournament.title,
        playerName: carromUsername,
        playerId: carromPlayerId,
        contactNumber,
        method: method === 'bKash' ? 'বিকাশ' : 'নগদ',
        amount: toBnDigits(tournament.entryFee),
        senderNumber,
        transactionId,
        proofNote: proofNote || 'নেই',
        adminLink: `${getAdminPanelBaseUrl()}/?admin=payments`,
      });
      const alertRes = await dispatchWhatsAppEvent({
        eventType: 'payment_pending_admin_dm',
        idempotencyKey: `payment_pending_admin_dm:${payment.id}`,
        verifiedEntityId: payment.id,
        messageBody: adminMsgBody,
        directTargetPhone: adminPhone,
        directTargetLabel: `অ্যাডমিন ইনবক্স (${adminPhone})`,
      });
      adminAlertStatus = alertRes.status;
    }

    res.status(201).json({ registration, payment, adminAlertStatus });
  });

  // 6. Player Match Score Report / Dispute
  app.post('/api/matches/:id/report', (req, res) => {
    const session = extractBearer(req);
    if (!session || session.role !== 'player') {
      res.status(401).json({ error: 'Player sign-in required to report match results.' });
      return;
    }
    const state = store.getState();
    const match = state.matches.find((m) => m.id === req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    if (match.status === 'Completed') {
      res.status(400).json({ error: 'Match has already been verified and completed.' });
      return;
    }

    const player = state.users.find((u) => u.id === session.sub);
    if (
      !player ||
      (match.player1CarromId !== player.carromPoolId &&
        match.player2CarromId !== player.carromPoolId)
    ) {
      res.status(403).json({ error: 'Only competitors in this match can submit a report.' });
      return;
    }

    const p1Score = Number(req.body?.player1Score);
    const p2Score = Number(req.body?.player2Score);
    const isDispute = Boolean(req.body?.isDispute);
    const evidenceNote = typeof req.body?.evidenceNote === 'string' ? req.body.evidenceNote.trim() : '';

    if (!Number.isInteger(p1Score) || p1Score < 0 || !Number.isInteger(p2Score) || p2Score < 0) {
      res.status(400).json({ error: 'Scores must be valid non-negative integers.' });
      return;
    }

    let claimedWinnerId: string | undefined;
    if (p1Score > p2Score) claimedWinnerId = match.player1RegistrationId;
    else if (p2Score > p1Score && match.player2RegistrationId) claimedWinnerId = match.player2RegistrationId;

    const log: MatchResultLog = {
      id: `res-${crypto.randomUUID().slice(0, 8)}`,
      matchId: match.id,
      tournamentId: match.tournamentId,
      submittedByUsername: player.username,
      player1Score: p1Score,
      player2Score: p2Score,
      claimedWinnerRegistrationId: claimedWinnerId,
      evidenceNote,
      isDispute,
      verifiedByAdmin: false,
      createdAt: new Date().toISOString(),
    };

    state.matchResults.unshift(log);
    match.player1Score = p1Score;
    match.player2Score = p2Score;
    match.status = isDispute ? 'Disputed' : 'Awaiting Result';
    if (isDispute) {
      match.disputeNote = evidenceNote || `Dispute raised by ${player.username}`;
    }
    match.updatedAt = new Date().toISOString();
    store.persist();

    res.status(201).json({ match, report: log });
  });

  // 7. Admin Protected Routes
  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const state = store.getState();
    const tournaments = enrichTournaments(state.tournaments);
    const approvedPayments = state.payments.filter((p) => p.status === 'Approved');
    const totalEntryCollections = approvedPayments.reduce((sum, p) => sum + p.amount, 0);

    res.json({
      stats: {
        totalPlayers: state.users.filter((u) => u.role === 'player').length,
        totalTournaments: tournaments.length,
        pendingPayments: state.payments.filter((p) => p.status === 'Pending').length,
        activeTournaments: tournaments.filter((t) => t.status === 'Open' || t.status === 'Live').length,
        completedTournaments: tournaments.filter((t) => t.status === 'Completed').length,
        totalEntryCollections,
      },
      users: state.users.filter((u) => u.role === 'player').map(sanitizeUser),
      tournaments,
      registrations: state.registrations,
      payments: [...state.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      lotteryDraws: [...state.lotteryDraws].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      matches: [...state.matches].sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.matchNumber - b.matchNumber
      ),
      matchResults: state.matchResults,
      winners: state.winners,
      settings: state.settings,
      whatsapp: getWhatsAppAdminPayload(),
    });
  });

  app.post('/api/admin/tournaments', requireAdmin, async (req, res) => {
    const state = store.getState();
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const bannerUrl =
      typeof req.body?.bannerUrl === 'string' && req.body.bannerUrl.trim()
        ? req.body.bannerUrl.trim()
        : '/src/assets/images/tournament_banner_championship_1795698746532.jpg';
    const entryFee = Number(req.body?.entryFee);
    const parsedPrize = parsePrizeConfig((req.body || {}) as Record<string, unknown>, 0);
    const prizePool = parsedPrize.prizePool;
    const maxCapacity = Number(req.body?.maxCapacity);
    const registrationStart = String(req.body?.registrationStart || new Date().toISOString());
    const registrationDeadline = String(req.body?.registrationDeadline || '');
    const tournamentDate = String(req.body?.tournamentDate || '');
    const matchFormat = typeof req.body?.matchFormat === 'string' ? req.body.matchFormat.trim() : '';
    const rulesRaw = Array.isArray(req.body?.rules) ? req.body.rules : [];
    const rules = rulesRaw
      .map((r: unknown) => String(r).trim())
      .filter((r: string) => r.length > 0);
    const paymentInstructions =
      typeof req.body?.paymentInstructions === 'string'
        ? req.body.paymentInstructions.trim()
        : state.settings.defaultPaymentInstructions;
    const publishImmediately = Boolean(req.body?.publishImmediately ?? true);
    const featured = Boolean(req.body?.featured ?? false);

    if (title.length < 3) {
      res.status(400).json({ error: 'Tournament name must be at least 3 characters.' });
      return;
    }
    if (!Number.isFinite(entryFee) || entryFee < 0) {
      res.status(400).json({ error: 'Entry fee must be 0 or greater.' });
      return;
    }
    if (!Number.isFinite(prizePool) || prizePool < 0) {
      res.status(400).json({ error: 'Prize pool must be 0 or greater.' });
      return;
    }
    if (
      (parsedPrize.prizeMode === 'item' || parsedPrize.prizeMode === 'hybrid') &&
      parsedPrize.prizeTiers.length === 0
    ) {
      res.status(400).json({ error: 'অনুগ্রহ করে কমপক্ষে ১ম ও ২য় পুরস্কার সিলেক্ট করুন বা লিখুন।' });
      return;
    }
    if (!Number.isInteger(maxCapacity) || maxCapacity < 2 || maxCapacity > 512) {
      res.status(400).json({ error: 'Player capacity must be an integer between 2 and 512.' });
      return;
    }
    if (!registrationDeadline || !tournamentDate) {
      res.status(400).json({ error: 'Registration deadline and tournament date are required.' });
      return;
    }
    if (!isValidUrlOrLocalAsset(bannerUrl)) {
      res.status(400).json({ error: 'Invalid banner image URL.' });
      return;
    }

    if (featured) {
      for (const t of state.tournaments) t.featured = false;
    }

    const tournament: Tournament = {
      id: `trn-${crypto.randomUUID().slice(0, 8)}`,
      title,
      description: description || 'Official T ARENA Competitive Tournament.',
      bannerUrl,
      entryFee,
      prizePool,
      prizeMode: parsedPrize.prizeMode,
      winnerCount: parsedPrize.winnerCount,
      prizeTiers: parsedPrize.prizeTiers.length > 0 ? parsedPrize.prizeTiers : undefined,
      maxCapacity,
      registrationStart,
      registrationDeadline,
      tournamentDate,
      matchFormat: matchFormat || 'Best of 3 Boards · Classic Carrom Pool',
      rules: rules.length > 0 ? rules : ['Official T ARENA Tournament Rules apply.'],
      paymentInstructions,
      status: publishImmediately ? 'Open' : 'Draft',
      currentRound: 1,
      featured,
      isDemo: false,
      createdAt: new Date().toISOString(),
    };

    state.tournaments.unshift(tournament);
    store.persist();

    if (tournament.status === 'Open') {
      const msgBody = renderTemplate(state.whatsappConfig.templates.tournamentCreated, {
        tournamentName: tournament.title,
        entryFee: toBnDigits(tournament.entryFee),
        prizePool: formatWaTournamentPrize(tournament),
        maxCapacity: toBnDigits(tournament.maxCapacity),
        startTime: new Date(tournament.tournamentDate).toLocaleString('bn-BD', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
        liveLink: `${getAppBaseUrl()}/?tournament=${encodeURIComponent(tournament.id)}`,
      });
      await dispatchWhatsAppEvent({
        eventType: 'tournament_created',
        idempotencyKey: `tournament_created:${tournament.id}`,
        verifiedEntityId: tournament.id,
        messageBody: msgBody,
      });
    }

    res.status(201).json({ tournament: enrichTournaments([tournament])[0] });
  });

  app.patch('/api/admin/tournaments/:id', requireAdmin, async (req, res) => {
    const state = store.getState();
    const tournament = state.tournaments.find((t) => t.id === req.params.id);
    if (!tournament) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }

    const allowedStatuses: TournamentStatus[] = [
      'Draft',
      'Open',
      'Paused',
      'Live',
      'Completed',
      'Cancelled',
    ];
    const wasDraft = tournament.status === 'Draft';
    if (typeof req.body?.status === 'string') {
      if (!allowedStatuses.includes(req.body.status as TournamentStatus)) {
        res.status(400).json({ error: 'Invalid tournament status.' });
        return;
      }
      tournament.status = req.body.status as TournamentStatus;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 3) {
      tournament.title = req.body.title.trim();
    }
    if (typeof req.body?.description === 'string') {
      tournament.description = req.body.description.trim();
    }
    if (typeof req.body?.entryFee === 'number' && req.body.entryFee >= 0) {
      tournament.entryFee = req.body.entryFee;
    }
    if (
      req.body?.prizeMode !== undefined ||
      req.body?.winnerCount !== undefined ||
      req.body?.prizeTiers !== undefined
    ) {
      const parsedPrize = parsePrizeConfig((req.body || {}) as Record<string, unknown>, tournament.prizePool);
      tournament.prizeMode = parsedPrize.prizeMode;
      tournament.winnerCount = parsedPrize.winnerCount;
      tournament.prizeTiers = parsedPrize.prizeTiers.length > 0 ? parsedPrize.prizeTiers : undefined;
      tournament.prizePool = parsedPrize.prizePool;
    } else if (typeof req.body?.prizePool === 'number' && req.body.prizePool >= 0) {
      tournament.prizePool = req.body.prizePool;
    }
    if (typeof req.body?.maxCapacity === 'number' && req.body.maxCapacity >= 2) {
      tournament.maxCapacity = Math.floor(req.body.maxCapacity);
    }
    if (typeof req.body?.matchFormat === 'string' && req.body.matchFormat.trim()) {
      tournament.matchFormat = req.body.matchFormat.trim();
    }
    if (typeof req.body?.paymentInstructions === 'string') {
      tournament.paymentInstructions = req.body.paymentInstructions.trim();
    }
    if (typeof req.body?.tournamentDate === 'string' && req.body.tournamentDate) {
      tournament.tournamentDate = req.body.tournamentDate;
    }
    if (typeof req.body?.registrationDeadline === 'string' && req.body.registrationDeadline) {
      tournament.registrationDeadline = req.body.registrationDeadline;
    }
    if (typeof req.body?.bannerUrl === 'string' && req.body.bannerUrl.trim()) {
      const nextBanner = req.body.bannerUrl.trim();
      if (!isValidUrlOrLocalAsset(nextBanner)) {
        res.status(400).json({ error: 'Invalid banner image URL.' });
        return;
      }
      tournament.bannerUrl = nextBanner;
    }
    if (typeof req.body?.featured === 'boolean') {
      if (req.body.featured) {
        for (const t of state.tournaments) t.featured = false;
      }
      tournament.featured = req.body.featured;
    }

    store.persist();

    if (wasDraft && tournament.status === 'Open') {
      const msgBody = renderTemplate(state.whatsappConfig.templates.tournamentCreated, {
        tournamentName: tournament.title,
        entryFee: toBnDigits(tournament.entryFee),
        prizePool: formatWaTournamentPrize(tournament),
        maxCapacity: toBnDigits(tournament.maxCapacity),
        startTime: new Date(tournament.tournamentDate).toLocaleString('bn-BD', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
        liveLink: `${getAppBaseUrl()}/?tournament=${encodeURIComponent(tournament.id)}`,
      });
      await dispatchWhatsAppEvent({
        eventType: 'tournament_created',
        idempotencyKey: `tournament_created:${tournament.id}`,
        verifiedEntityId: tournament.id,
        messageBody: msgBody,
      });
    }

    res.json({ tournament: enrichTournaments([tournament])[0] });
  });

  app.delete('/api/admin/tournaments/:id', requireAdmin, (req, res) => {
    const state = store.getState();
    const exists = state.tournaments.some((t) => t.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }
    state.tournaments = state.tournaments.filter((t) => t.id !== req.params.id);
    state.registrations = state.registrations.filter((r) => r.tournamentId !== req.params.id);
    state.payments = state.payments.filter((p) => p.tournamentId !== req.params.id);
    state.lotteryDraws = state.lotteryDraws.filter((d) => d.tournamentId !== req.params.id);
    state.matches = state.matches.filter((m) => m.tournamentId !== req.params.id);
    state.matchResults = state.matchResults.filter((r) => r.tournamentId !== req.params.id);
    store.persist();
    res.json({ ok: true });
  });

  app.post('/api/admin/tournaments/:id/seed-players', requireAdmin, (req, res) => {
    const state = store.getState();
    const tournament = state.tournaments.find((t) => t.id === req.params.id);
    if (!tournament) {
      res.status(404).json({ error: 'Tournament not found.' });
      return;
    }

    const currentRegs = state.registrations.filter((r) => r.tournamentId === tournament.id);
    const registeredUserIds = new Set(currentRegs.map((r) => r.userId));
    const availableDemoUsers = state.users.filter(
      (u) => u.role === 'player' && !registeredUserIds.has(u.id)
    );

    const needed = Math.max(0, tournament.maxCapacity - currentRegs.length);
    const toSeed = availableDemoUsers.slice(0, needed);

    if (toSeed.length === 0) {
      res.status(409).json({ error: 'Tournament is already at full capacity or no demo players available.' });
      return;
    }

    const seededRegistrations: TournamentRegistration[] = [];
    const seededPayments: PaymentRecord[] = [];

    toSeed.forEach((p, idx) => {
      const regId = `reg-seed-${crypto.randomUUID().slice(0, 6)}`;
      const payId = `pay-seed-${crypto.randomUUID().slice(0, 6)}`;
      const nowIso = new Date().toISOString();

      const reg: TournamentRegistration = {
        id: regId,
        tournamentId: tournament.id,
        userId: p.id,
        carromUsername: p.username,
        carromPlayerId: p.carromPoolId,
        contactNumber: p.contactNumber,
        status: 'Pending',
        createdAt: nowIso,
      };

      const pay: PaymentRecord = {
        id: payId,
        registrationId: regId,
        tournamentId: tournament.id,
        tournamentTitle: tournament.title,
        userId: p.id,
        carromUsername: p.username,
        carromPlayerId: p.carromPoolId,
        contactNumber: p.contactNumber,
        method: idx % 2 === 0 ? 'bKash' : 'Nagad',
        amount: tournament.entryFee,
        transactionId: `SEED${crypto.randomInt(10000, 99999)}`,
        senderNumber: p.contactNumber,
        status: 'Pending',
        createdAt: nowIso,
      };

      seededRegistrations.push(reg);
      seededPayments.push(pay);
    });

    state.registrations.push(...seededRegistrations);
    state.payments.push(...seededPayments);
    store.persist();

    res.json({
      seededCount: seededRegistrations.length,
      registrations: seededRegistrations,
      payments: seededPayments,
    });
  });

  app.post('/api/admin/payments/:id/decision', requireAdmin, async (req, res) => {
    const state = store.getState();
    const payment = state.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    const decision = req.body?.decision;
    if (decision !== 'Approved' && decision !== 'Rejected') {
      res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
      return;
    }

    const registration = state.registrations.find((r) => r.id === payment.registrationId);
    const tournament = state.tournaments.find((t) => t.id === payment.tournamentId);

    if (decision === 'Approved' && tournament) {
      const currentConfirmed = state.registrations.filter(
        (r) => r.tournamentId === tournament.id && r.status === 'Confirmed'
      ).length;
      if (currentConfirmed >= tournament.maxCapacity && registration?.status !== 'Confirmed') {
        res.status(409).json({
          error: `Tournament capacity (${tournament.maxCapacity}) is already full.`,
        });
        return;
      }
      payment.status = 'Approved';
      payment.rejectionReason = undefined;
      payment.reviewedAt = new Date().toISOString();

      if (registration) {
        registration.status = 'Confirmed';
        registration.seedNumber = currentConfirmed + 1;
      }
      if (registration?.userId) {
        const user = state.users.find((u) => u.id === registration.userId);
        if (user) user.tournamentsPlayed += 1;
      }

      pushNotification(
        payment.carromPlayerId,
        `পেমেন্ট অনুমোদিত — ${tournament.title}`,
        `আপনার ${payment.method === 'bKash' ? 'বিকাশ' : 'নগদ'} পেমেন্ট (${payment.transactionId}) যাচাই হয়েছে। আপনি অফিশিয়াল টুর্নামেন্ট তালিকায় নিশ্চিত হয়েছেন।`,
        'payment'
      );

      store.persist();

      const totalConfirmed = state.registrations.filter(
        (r) =>
          r.tournamentId === tournament.id &&
          (r.status === 'Confirmed' || r.status === 'Eliminated' || r.status === 'Champion')
      ).length;

      const playerPhone =
        payment.contactNumber ||
        registration?.contactNumber ||
        resolvePlayerPhone(payment.carromPlayerId, payment.registrationId);
      const playerMention = toWhatsAppMention(playerPhone);

      const msgBody = renderTemplate(state.whatsappConfig.templates.playerApproved, {
        playerMention: playerMention.tag || payment.carromUsername,
        playerName: payment.carromUsername,
        playerId: payment.carromPlayerId,
        tournamentName: tournament.title,
        registeredCount: `${toBnDigits(totalConfirmed)}/${toBnDigits(tournament.maxCapacity)}`,
      });
      await dispatchWhatsAppEvent({
        eventType: 'player_approved',
        idempotencyKey: `player_approved:${tournament.id}:${payment.registrationId}`,
        verifiedEntityId: payment.id,
        messageBody: msgBody,
        mentions: playerMention.jid ? [playerMention.jid] : undefined,
      });

      // Automatically send registration success confirmation directly to player's personal WhatsApp inbox
      let dmStatus: string | undefined;
      if (playerPhone) {
        const startFormatted = new Date(tournament.tournamentDate).toLocaleString('bn-BD', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        });
        const dmText =
          `✅ *রেজিস্ট্রেশন সফল হয়েছে — T ARENA*\n\n` +
          `অভিনন্দন *${payment.carromUsername}*! 🎉\n` +
          `আপনার পেমেন্ট যাচাই সম্পন্ন হয়েছে এবং টুর্নামেন্টে আপনার রেজিস্ট্রেশন সফলভাবে নিশ্চিত করা হয়েছে।\n\n` +
          `🏆 টুর্নামেন্ট: *${tournament.title}*\n` +
          `🆔 ক্যারম পুল আইডি: \`${payment.carromPlayerId}\`\n` +
          `🎟️ সিড নম্বর: #${toBnDigits(registration?.seedNumber || totalConfirmed)}\n` +
          `💳 পেমেন্ট (${payment.method === 'bKash' ? 'বিকাশ' : 'নগদ'}): \`${payment.transactionId}\`\n` +
          `📅 শুরুর সময়: ${startFormatted}\n\n` +
          `📌 পরবর্তী ম্যাচ তালিকা ও আপডেট পেতে T ARENA হোয়াটসঅ্যাপ গ্রুপে চোখ রাখুন। শুভকামনা! 🏆`;

        const dmRes = await dispatchWhatsAppEvent({
          eventType: 'player_approved_dm',
          idempotencyKey: `player_approved_dm:${tournament.id}:${payment.registrationId}`,
          verifiedEntityId: payment.id,
          messageBody: dmText,
          directTargetPhone: playerPhone,
          directTargetLabel: `ব্যক্তিগত ইনবক্স (${payment.carromUsername})`,
        });
        dmStatus = dmRes.status;
      }

      res.json({ payment, registration, dmStatus });
      return;
    } else {
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : 'ট্রানজেকশন আইডি যাচাই করা যায়নি।';
      payment.status = 'Rejected';
      payment.rejectionReason = reason;
      payment.reviewedAt = new Date().toISOString();
      if (registration) {
        registration.status = 'Rejected';
      }
      pushNotification(
        payment.carromPlayerId,
        `পেমেন্ট বাতিল হয়েছে — ${payment.tournamentTitle || 'টুর্নামেন্ট'}`,
        `কারণ: ${reason}`,
        'payment'
      );
    }

    store.persist();
    res.json({ payment, registration });
  });

  // Server-Side Lottery Draw & Publish
  app.post('/api/admin/tournaments/:id/lottery/draw', requireAdmin, (req, res) => {
    const allowByes = Boolean(req.body?.allowByes);
    const result = store.generateServerLottery(req.params.id, allowByes);
    if (result.error || !result.draw) {
      res.status(result.code || 400).json({ error: result.error || 'Unable to generate lottery.' });
      return;
    }
    res.status(201).json({ draw: result.draw });
  });

  app.post('/api/admin/tournaments/:id/lottery/:drawId/publish', requireAdmin, async (req, res) => {
    const state = store.getState();
    const tournament = state.tournaments.find((t) => t.id === req.params.id);
    const draw = state.lotteryDraws.find(
      (d) => d.id === req.params.drawId && d.tournamentId === req.params.id
    );
    if (!tournament || !draw) {
      res.status(404).json({ error: 'Lottery draw not found.' });
      return;
    }
    if (draw.published) {
      res.status(409).json({ error: 'This lottery draw has already been published.' });
      return;
    }

    const baseTime = Date.now() + 30 * 60 * 1000;
    const createdMatches: MatchRecord[] = draw.pairs.map((pair, idx) => {
      const scheduledTime = new Date(baseTime + idx * 15 * 60 * 1000).toISOString();
      const match: MatchRecord = {
        id: `m-${crypto.randomUUID().slice(0, 8)}`,
        tournamentId: tournament.id,
        tournamentTitle: tournament.title,
        lotteryDrawId: draw.id,
        roundNumber: draw.roundNumber,
        roundLabel: draw.roundLabel,
        matchNumber: pair.matchNumber,
        player1RegistrationId: pair.player1RegistrationId,
        player1Username: pair.player1Username,
        player1CarromId: pair.player1CarromId,
        player2RegistrationId: pair.player2RegistrationId,
        player2Username: pair.player2Username,
        player2CarromId: pair.player2CarromId,
        isBye: pair.isBye,
        scheduledTime,
        status: pair.isBye ? 'Completed' : 'Upcoming',
        player1Score: pair.isBye ? 1 : 0,
        player2Score: 0,
        winnerRegistrationId: pair.isBye ? pair.player1RegistrationId : undefined,
        winnerUsername: pair.isBye ? pair.player1Username : undefined,
        updatedAt: new Date().toISOString(),
      };
      return match;
    });

    draw.published = true;
    draw.publishedAt = new Date().toISOString();
    tournament.status = 'Live';
    state.matches.push(...createdMatches);

    const bnRound = translateWaRoundLabel(draw.roundLabel);
    for (const pair of draw.pairs) {
      const bnMatchNum = toBnDigits(pair.matchNumber);
      if (pair.isBye) {
        pushNotification(
          pair.player1CarromId,
          `${tournament.title} — ${bnRound} বাই`,
          `ম্যাচ #${bnMatchNum}-এ আপনি বাই পেয়েছেন এবং স্বয়ংক্রিয়ভাবে পরবর্তী রাউন্ডে উত্তীর্ণ হয়েছেন।`,
          'lottery'
        );
      } else {
        pushNotification(
          pair.player1CarromId,
          `${tournament.title} — ${bnRound} ম্যাচ #${bnMatchNum}`,
          `সার্ভার লটারিতে আপনার প্রতিপক্ষ: ${pair.player2Username} (${pair.player2CarromId})।`,
          'lottery'
        );
        if (pair.player2CarromId) {
          pushNotification(
            pair.player2CarromId,
            `${tournament.title} — ${bnRound} ম্যাচ #${bnMatchNum}`,
            `সার্ভার লটারিতে আপনার প্রতিপক্ষ: ${pair.player1Username} (${pair.player1CarromId})।`,
            'lottery'
          );
        }
      }
    }

    store.persist();

    const lotteryMentions = new Set<string>();
    const matchListLines = draw.pairs.map((pair) => {
      const num = toBnDigits(String(pair.matchNumber).padStart(2, '0'));
      const p1Label = buildMentionedPlayer(
        pair.player1Username,
        pair.player1CarromId,
        pair.player1RegistrationId,
        lotteryMentions
      );
      if (pair.isBye) {
        return (
          `🔹 *ম্যাচ ${num}*\n` +
          `👤 ${p1Label}\n` +
          `✨ _বাই (BYE) — স্বয়ংক্রিয়ভাবে পরবর্তী রাউন্ডে_`
        );
      }
      const p2Label = pair.player2Username
        ? buildMentionedPlayer(
            pair.player2Username,
            pair.player2CarromId,
            pair.player2RegistrationId,
            lotteryMentions
          )
        : 'নির্ধারিত নয়';
      return (
        `🔹 *ম্যাচ ${num}*\n` +
        `👤 ${p1Label}\n` +
        `    ⚔️ বনাম\n` +
        `👤 ${p2Label}`
      );
    });

    const lotteryBody = renderTemplate(state.whatsappConfig.templates.lotteryPublished, {
      tournamentName: tournament.title,
      roundLabel: bnRound,
      matchList: matchListLines.join('\n\n\n'),
    });
    await dispatchWhatsAppEvent({
      eventType: 'lottery_published',
      idempotencyKey: `lottery_published:${draw.id}`,
      verifiedEntityId: draw.id,
      messageBody: lotteryBody,
      mentions: Array.from(lotteryMentions),
    });

    res.json({ draw, matches: createdMatches });
  });

  // Admin Match Result Verification & Bracket Progression
  app.post('/api/admin/matches/:id/result', requireAdmin, async (req, res) => {
    const state = store.getState();
    const match = state.matches.find((m) => m.id === req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    if (match.isBye) {
      res.status(400).json({ error: 'Bye matches are already auto-advanced.' });
      return;
    }

    const p1Score = Number(req.body?.player1Score);
    const p2Score = Number(req.body?.player2Score);
    const winnerRegistrationId = String(req.body?.winnerRegistrationId || '');

    if (!Number.isInteger(p1Score) || p1Score < 0 || !Number.isInteger(p2Score) || p2Score < 0) {
      res.status(400).json({ error: 'Scores must be valid non-negative integers.' });
      return;
    }

    const validWinners = [match.player1RegistrationId, match.player2RegistrationId].filter(Boolean);
    if (!validWinners.includes(winnerRegistrationId)) {
      res.status(400).json({ error: 'Selected winner must be one of the two match players.' });
      return;
    }

    const wasAlreadyCompleted = match.status === 'Completed';
    if (wasAlreadyCompleted) {
      res.status(409).json({ error: 'This match result has already been finalized.' });
      return;
    }

    const isP1Winner = winnerRegistrationId === match.player1RegistrationId;
    const loserRegistrationId = isP1Winner
      ? match.player2RegistrationId
      : match.player1RegistrationId;

    match.player1Score = p1Score;
    match.player2Score = p2Score;
    match.winnerRegistrationId = winnerRegistrationId;
    match.winnerUsername = isP1Winner ? match.player1Username : match.player2Username || undefined;
    match.status = 'Completed';
    match.disputeNote = undefined;
    match.updatedAt = new Date().toISOString();

    const winnerReg = state.registrations.find((r) => r.id === winnerRegistrationId);
    const loserReg = loserRegistrationId
      ? state.registrations.find((r) => r.id === loserRegistrationId)
      : undefined;

    if (loserReg) {
      loserReg.status = 'Eliminated';
      loserReg.eliminatedInRound = match.roundNumber;
    }

    // Update player W/L records
    if (winnerReg?.userId) {
      const winnerUser = state.users.find((u) => u.id === winnerReg.userId);
      if (winnerUser) winnerUser.wins += 1;
    }
    if (loserReg?.userId) {
      const loserUser = state.users.find((u) => u.id === loserReg.userId);
      if (loserUser) loserUser.losses += 1;
    }

    state.matchResults.unshift({
      id: `res-${crypto.randomUUID().slice(0, 8)}`,
      matchId: match.id,
      tournamentId: match.tournamentId,
      submittedByUsername: 'Admin Referee',
      player1Score: p1Score,
      player2Score: p2Score,
      claimedWinnerRegistrationId: winnerRegistrationId,
      evidenceNote: typeof req.body?.note === 'string' ? req.body.note.trim() : 'Verified by Admin',
      isDispute: false,
      verifiedByAdmin: true,
      verifiedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    });

    const bnMatchRound = translateWaRoundLabel(match.roundLabel);
    if (winnerReg) {
      pushNotification(
        winnerReg.carromPlayerId,
        `বিজয় যাচাইকৃত — ${bnMatchRound}`,
        `ম্যাচ #${toBnDigits(match.matchNumber)}-এ আপনার জয় (${toBnDigits(p1Score)}-${toBnDigits(p2Score)}) নিশ্চিত হয়েছে। আপনি পরবর্তী রাউন্ডে উত্তীর্ণ!`,
        'match'
      );
    }
    if (loserReg) {
      pushNotification(
        loserReg.carromPlayerId,
        `ম্যাচের ফলাফল — ${bnMatchRound}`,
        `ম্যাচ #${toBnDigits(match.matchNumber)} সম্পন্ন হয়েছে (${toBnDigits(p1Score)}-${toBnDigits(p2Score)})। T ARENA-তে খেলার জন্য ধন্যবাদ।`,
        'match'
      );
    }

    // Check round completion & tournament progression
    const tournament = state.tournaments.find((t) => t.id === match.tournamentId);
    let roundCompleted = false;
    let championCrowned = false;

    if (tournament) {
      const roundMatches = state.matches.filter(
        (m) => m.tournamentId === tournament.id && m.roundNumber === match.roundNumber
      );
      roundCompleted = roundMatches.length > 0 && roundMatches.every((m) => m.status === 'Completed');

      if (roundCompleted) {
        const remainingConfirmed = state.registrations.filter(
          (r) => r.tournamentId === tournament.id && r.status === 'Confirmed'
        );

        if (remainingConfirmed.length <= 1) {
          // Grand Final finished -> Crown Champion!
          championCrowned = true;
          const champion = remainingConfirmed[0] || winnerReg;
          if (champion) {
            champion.status = 'Champion';
            const champUser = champion.userId
              ? state.users.find((u) => u.id === champion.userId)
              : undefined;
            if (champUser) {
              champUser.championships += 1;
              if (!champUser.achievements.includes(`${tournament.title} Champion`)) {
                champUser.achievements.unshift(`${tournament.title} Champion`);
              }
            }

            const prizeMode = tournament.prizeMode || 'cash';
            const tier1 = tournament.prizeTiers?.find((t) => t.rank === 1);
            const tier2 = tournament.prizeTiers?.find((t) => t.rank === 2);
            const tier3 = tournament.prizeTiers?.find((t) => t.rank === 3);

            const champPrize =
              tier1?.cashAmount !== undefined
                ? tier1.cashAmount
                : prizeMode === 'item'
                  ? 0
                  : tournament.winnerCount === 3
                    ? Math.round(tournament.prizePool * 0.55)
                    : Math.round(tournament.prizePool * 0.7);
            const runnerPrize =
              tier2?.cashAmount !== undefined
                ? tier2.cashAmount
                : prizeMode === 'item'
                  ? 0
                  : tournament.winnerCount === 3
                    ? Math.round(tournament.prizePool * 0.3)
                    : Math.max(0, tournament.prizePool - champPrize);
            const thirdPrize =
              tier3?.cashAmount !== undefined
                ? tier3.cashAmount
                : prizeMode === 'item'
                  ? 0
                  : Math.max(0, tournament.prizePool - champPrize - runnerPrize);

            state.winners.unshift({
              id: `win-${crypto.randomUUID().slice(0, 8)}`,
              tournamentId: tournament.id,
              tournamentTitle: tournament.title,
              registrationId: champion.id,
              userId: champion.userId,
              username: champion.carromUsername,
              carromPlayerId: champion.carromPlayerId,
              avatarUrl: champUser?.avatarUrl,
              placement: 'Champion',
              prizeAmount: champPrize,
              rewardText: tier1?.rewardText,
              payoutStatus: 'Pending',
              awardedAt: new Date().toISOString(),
            });

            if (loserReg) {
              const runnerUser = loserReg.userId
                ? state.users.find((u) => u.id === loserReg.userId)
                : undefined;
              state.winners.unshift({
                id: `win-${crypto.randomUUID().slice(0, 8)}`,
                tournamentId: tournament.id,
                tournamentTitle: tournament.title,
                registrationId: loserReg.id,
                userId: loserReg.userId,
                username: loserReg.carromUsername,
                carromPlayerId: loserReg.carromPlayerId,
                avatarUrl: runnerUser?.avatarUrl,
                placement: 'Runner-Up',
                prizeAmount: runnerPrize,
                rewardText: tier2?.rewardText,
                payoutStatus: 'Pending',
                awardedAt: new Date().toISOString(),
              });
            }

            if ((tournament.winnerCount === 3 || tier3) && match.roundNumber > 1) {
              const prevRound = match.roundNumber - 1;
              const prevLosers = state.registrations.filter(
                (r) =>
                  r.tournamentId === tournament.id &&
                  r.status === 'Eliminated' &&
                  r.eliminatedInRound === prevRound &&
                  r.id !== loserReg?.id &&
                  r.id !== champion.id
              );
              if (prevLosers.length > 0) {
                const scored = prevLosers
                  .map((r) => {
                    const mPrev = state.matches.find(
                      (mItem) =>
                        mItem.tournamentId === tournament.id &&
                        mItem.roundNumber === prevRound &&
                        (mItem.player1RegistrationId === r.id || mItem.player2RegistrationId === r.id)
                    );
                    const score = mPrev
                      ? mPrev.player1RegistrationId === r.id
                        ? mPrev.player1Score
                        : mPrev.player2Score
                      : 0;
                    return { reg: r, score };
                  })
                  .sort((a, b) => b.score - a.score || (a.reg.seedNumber ?? 999) - (b.reg.seedNumber ?? 999));
                const thirdReg = scored[0]?.reg;
                if (thirdReg) {
                  const thirdUser = thirdReg.userId
                    ? state.users.find((u) => u.id === thirdReg.userId)
                    : undefined;
                  state.winners.unshift({
                    id: `win-${crypto.randomUUID().slice(0, 8)}`,
                    tournamentId: tournament.id,
                    tournamentTitle: tournament.title,
                    registrationId: thirdReg.id,
                    userId: thirdReg.userId,
                    username: thirdReg.carromUsername,
                    carromPlayerId: thirdReg.carromPlayerId,
                    avatarUrl: thirdUser?.avatarUrl,
                    placement: 'ThirdPlace',
                    prizeAmount: thirdPrize,
                    rewardText: tier3?.rewardText,
                    payoutStatus: 'Pending',
                    awardedAt: new Date().toISOString(),
                  });
                }
              }
            }
          }
          tournament.status = 'Completed';
        } else {
          tournament.currentRound = match.roundNumber + 1;
        }
      }
    }

    store.persist();

    // Dispatch verified WhatsApp notifications in Bengali with player @mentions
    if (tournament) {
      const resultMentions = new Set<string>();
      const winnerLabel = winnerReg
        ? `• ${buildMentionedPlayer(winnerReg.carromUsername, winnerReg.carromPlayerId, winnerReg.id, resultMentions)} (${winnerReg.carromPlayerId})`
        : `• ${match.winnerUsername || 'বিজয়ী'}`;
      const eliminatedLabel = loserReg
        ? `• ${buildMentionedPlayer(loserReg.carromUsername, loserReg.carromPlayerId, loserReg.id, resultMentions)} (${loserReg.carromPlayerId})`
        : '• কেউ নয়';
      const bnMatchRound = translateWaRoundLabel(match.roundLabel);

      if (!championCrowned) {
        const matchResultBody = renderTemplate(state.whatsappConfig.templates.winnerLoserList, {
          tournamentName: tournament.title,
          roundLabel: bnMatchRound,
          scoreLine: `ম্যাচ #${toBnDigits(match.matchNumber)}: ${match.player1Username} (${toBnDigits(p1Score)}) - (${toBnDigits(p2Score)}) ${match.player2Username || 'বাই'}`,
          winnerList: winnerLabel,
          eliminatedList: eliminatedLabel,
        });
        await dispatchWhatsAppEvent({
          eventType: 'match_completed',
          idempotencyKey: `match_completed:${match.id}`,
          verifiedEntityId: match.id,
          messageBody: matchResultBody,
          mentions: Array.from(resultMentions),
        });

        if (roundCompleted) {
          const roundMatches = state.matches.filter(
            (m) => m.tournamentId === tournament.id && m.roundNumber === match.roundNumber
          );
          const advancingRegs = state.registrations.filter(
            (r) => r.tournamentId === tournament.id && r.status === 'Confirmed'
          );
          const eliminatedRegs = state.registrations.filter(
            (r) =>
              r.tournamentId === tournament.id &&
              r.status === 'Eliminated' &&
              r.eliminatedInRound === match.roundNumber
          );
          const roundMentions = new Set<string>();
          const roundSummaryBody = renderTemplate(state.whatsappConfig.templates.winnerLoserList, {
            tournamentName: tournament.title,
            roundLabel: `${bnMatchRound} সম্পন্ন (${toBnDigits(roundMatches.length)} ম্যাচ)`,
            scoreLine: 'রাউন্ডের সব ম্যাচ যাচাই সম্পন্ন হয়েছে',
            winnerList:
              advancingRegs.length > 0
                ? advancingRegs
                    .map(
                      (r) =>
                        `• ${buildMentionedPlayer(r.carromUsername, r.carromPlayerId, r.id, roundMentions)} (${r.carromPlayerId})`
                    )
                    .join('\n')
                : winnerLabel,
            eliminatedList:
              eliminatedRegs.length > 0
                ? eliminatedRegs
                    .map(
                      (r) =>
                        `• ${buildMentionedPlayer(r.carromUsername, r.carromPlayerId, r.id, roundMentions)} (${r.carromPlayerId})`
                    )
                    .join('\n')
                : eliminatedLabel,
          });
          await dispatchWhatsAppEvent({
            eventType: 'round_winners',
            idempotencyKey: `round_winners:${tournament.id}:r${match.roundNumber}`,
            verifiedEntityId: `${tournament.id}:r${match.roundNumber}`,
            messageBody: roundSummaryBody,
            mentions: Array.from(roundMentions),
          });
        }
      } else {
        const champWinner = state.winners.find(
          (w) => w.tournamentId === tournament.id && w.placement === 'Champion'
        );
        const runnerWinner = state.winners.find(
          (w) => w.tournamentId === tournament.id && w.placement === 'Runner-Up'
        );
        const thirdWinner = state.winners.find(
          (w) => w.tournamentId === tournament.id && w.placement === 'ThirdPlace'
        );
        const champMentions = new Set<string>();
        const champPhone = resolvePlayerPhone(
          champWinner?.carromPlayerId || winnerReg?.carromPlayerId,
          champWinner?.registrationId || winnerReg?.id
        );
        const runnerPhone = resolvePlayerPhone(
          runnerWinner?.carromPlayerId || loserReg?.carromPlayerId,
          runnerWinner?.registrationId || loserReg?.id
        );
        const thirdPhone = thirdWinner
          ? resolvePlayerPhone(thirdWinner.carromPlayerId, thirdWinner.registrationId)
          : '';
        const champTag = toWhatsAppMention(champPhone);
        const runnerTag = toWhatsAppMention(runnerPhone);
        const thirdTag = toWhatsAppMention(thirdPhone);
        if (champTag.jid) champMentions.add(champTag.jid);
        if (runnerTag.jid) champMentions.add(runnerTag.jid);
        if (thirdTag.jid) champMentions.add(thirdTag.jid);

        const champPrizeLabel = formatWaSinglePrize(
          champWinner?.prizeAmount ?? Math.round(tournament.prizePool * 0.7),
          champWinner?.rewardText
        );
        const runnerPrizeLabel = formatWaSinglePrize(
          runnerWinner?.prizeAmount ??
            Math.max(0, tournament.prizePool - Math.round(tournament.prizePool * 0.7)),
          runnerWinner?.rewardText
        );

        let champBody = renderTemplate(state.whatsappConfig.templates.championAnnouncement, {
          tournamentName: tournament.title,
          championMention: champTag.tag || champWinner?.username || match.winnerUsername || 'চ্যাম্পিয়ন',
          championName: champWinner?.username || match.winnerUsername || 'চ্যাম্পিয়ন',
          championId: champWinner?.carromPlayerId || winnerReg?.carromPlayerId || '',
          championPrize: champPrizeLabel,
          runnerUpMention: runnerTag.tag || runnerWinner?.username || loserReg?.carromUsername || 'নেই',
          runnerUpName: runnerWinner?.username || loserReg?.carromUsername || 'নেই',
          runnerUpPrize: runnerPrizeLabel,
        });
        if (thirdWinner) {
          const thirdPrizeLabel = formatWaSinglePrize(thirdWinner.prizeAmount, thirdWinner.rewardText);
          champBody += `\n🥉 ৩য় স্থান: ${thirdTag.tag || thirdWinner.username} (*${thirdWinner.username}* · ${thirdPrizeLabel})`;
        }
        await dispatchWhatsAppEvent({
          eventType: 'champion_announced',
          idempotencyKey: `champion_announced:${tournament.id}`,
          verifiedEntityId: tournament.id,
          messageBody: champBody,
          mentions: Array.from(champMentions),
        });
      }
    }

    res.json({
      match,
      roundCompleted,
      championCrowned,
      nextRound: tournament?.currentRound,
      nextRoundLabel: tournament
        ? computeRoundLabel(
            state.registrations.filter(
              (r) => r.tournamentId === tournament.id && r.status === 'Confirmed'
            ).length,
            tournament.currentRound
          )
        : undefined,
    });
  });

  app.patch('/api/admin/matches/:id', requireAdmin, async (req, res) => {
    const state = store.getState();
    const match = state.matches.find((m) => m.id === req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const previousStatus = match.status;
    if (typeof req.body?.scheduledTime === 'string' && req.body.scheduledTime) {
      match.scheduledTime = req.body.scheduledTime;
    }
    if (
      req.body?.status === 'Upcoming' ||
      req.body?.status === 'In Progress' ||
      req.body?.status === 'Disputed'
    ) {
      match.status = req.body.status;
    }
    match.updatedAt = new Date().toISOString();
    store.persist();

    if (previousStatus !== 'In Progress' && match.status === 'In Progress' && !match.isBye) {
      const liveMentions = new Set<string>();
      const p1Label = buildMentionedPlayer(
        match.player1Username,
        match.player1CarromId,
        match.player1RegistrationId,
        liveMentions
      );
      const p2Label = match.player2Username
        ? buildMentionedPlayer(
            match.player2Username,
            match.player2CarromId,
            match.player2RegistrationId,
            liveMentions
          )
        : 'নির্ধারিত নয়';
      const num = toBnDigits(String(match.matchNumber).padStart(2, '0'));
      const liveBody = renderTemplate(state.whatsappConfig.templates.matchLiveUpdates, {
        tournamentName: match.tournamentTitle || 'T ARENA টুর্নামেন্ট',
        roundLabel: translateWaRoundLabel(match.roundLabel),
        matchTitle: `ম্যাচ ${num}: ${p1Label} বনাম ${p2Label}`,
        matchStatus: 'এখনই লাইভ শুরু হয়েছে',
        liveLink: `${getAppBaseUrl()}/?tournament=${encodeURIComponent(match.tournamentId)}&match=${encodeURIComponent(match.id)}`,
      });
      await dispatchWhatsAppEvent({
        eventType: 'match_started',
        idempotencyKey: `match_started:${match.id}`,
        verifiedEntityId: match.id,
        messageBody: liveBody,
        mentions: Array.from(liveMentions),
      });
    }

    res.json({ match });
  });

  app.post('/api/admin/users/:id/toggle-status', requireAdmin, (req, res) => {
    const state = store.getState();
    const user = state.users.find((u) => u.id === req.params.id && u.role === 'player');
    if (!user) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    user.status = user.status === 'active' ? 'suspended' : 'active';
    store.persist();
    res.json({ user: sanitizeUser(user) });
  });

  app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
    const state = store.getState();
    const bkashNumber =
      typeof req.body?.bkashNumber === 'string' ? req.body.bkashNumber.trim() : state.settings.bkashNumber;
    const nagadNumber =
      typeof req.body?.nagadNumber === 'string' ? req.body.nagadNumber.trim() : state.settings.nagadNumber;
    const defaultPaymentInstructions =
      typeof req.body?.defaultPaymentInstructions === 'string'
        ? req.body.defaultPaymentInstructions.trim()
        : state.settings.defaultPaymentInstructions;
    const tournamentRulesNote =
      typeof req.body?.tournamentRulesNote === 'string'
        ? req.body.tournamentRulesNote.trim()
        : state.settings.tournamentRulesNote;
    const currencySymbol =
      typeof req.body?.currencySymbol === 'string' && req.body.currencySymbol.trim()
        ? req.body.currencySymbol.trim().slice(0, 10)
        : state.settings.currencySymbol;

    if (bkashNumber.length < 7 || nagadNumber.length < 7) {
      res.status(400).json({ error: 'Valid bKash and Nagad numbers are required.' });
      return;
    }

    if (typeof req.body?.publicAppUrl === 'string') {
      const trimmedAppUrl = req.body.publicAppUrl.trim();
      if (trimmedAppUrl) {
        try {
          const parsed = new URL(trimmedAppUrl);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            res.status(400).json({ error: 'Public App URL must use http:// or https://.' });
            return;
          }
          state.settings.publicAppUrl = trimmedAppUrl.replace(/\/+$/, '');
        } catch {
          res.status(400).json({ error: 'Invalid Public App URL format.' });
          return;
        }
      } else {
        state.settings.publicAppUrl = '';
      }
    }

    if (typeof req.body?.adminPanelUrl === 'string') {
      const trimmedAdminUrl = req.body.adminPanelUrl.trim();
      if (trimmedAdminUrl) {
        try {
          const parsed = new URL(trimmedAdminUrl);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            res.status(400).json({ error: 'Admin Panel URL must use http:// or https://.' });
            return;
          }
          state.settings.adminPanelUrl = parsed.origin + parsed.pathname.replace(/\/+$/, '');
        } catch {
          res.status(400).json({ error: 'Invalid Admin Panel URL format.' });
          return;
        }
      } else {
        state.settings.adminPanelUrl = '';
      }
    }

    // Optional WhatsApp Bot API URL / Secret Key updates managed directly inside Admin Settings
    if (typeof req.body?.botApiUrl === 'string') {
      const trimmedBotUrl = req.body.botApiUrl.trim();
      if (trimmedBotUrl) {
        const check = await validateExternalBotUrl(trimmedBotUrl);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        state.whatsappConfig.botApiUrl = check.url;
      } else {
        state.whatsappConfig.botApiUrl = '';
      }
    }
    if (typeof req.body?.botApiKey === 'string' && req.body.botApiKey.trim()) {
      state.whatsappConfig.botApiKey = req.body.botApiKey.trim();
    }
    if (req.body?.clearBotApiKey === true) {
      state.whatsappConfig.botApiKey = '';
    }
    if (req.body?.botConnectionMode === 'external_api' || req.body?.botConnectionMode === 'relay_sandbox') {
      state.whatsappConfig.connectionMode = req.body.botConnectionMode;
    }

    if (typeof req.body?.adminWhatsappNumber === 'string') {
      const cleanAdminWa = req.body.adminWhatsappNumber.trim().slice(0, 30);
      state.settings.adminWhatsappNumber = cleanAdminWa;
      state.whatsappConfig.adminAlertPhone = cleanAdminWa;
    }

    state.settings.bkashNumber = bkashNumber;
    state.settings.nagadNumber = nagadNumber;
    state.settings.defaultPaymentInstructions = defaultPaymentInstructions;
    state.settings.tournamentRulesNote = tournamentRulesNote;
    state.settings.currencySymbol = currencySymbol;
    store.persist();

    res.json({ settings: state.settings, whatsapp: getWhatsAppAdminPayload() });
  });

  app.post('/api/admin/passcode', requireAdmin, (req, res) => {
    const state = store.getState();
    const currentPasscode = typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode : '';
    const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode : '';

    if (!currentPasscode || !newPasscode) {
      res.status(400).json({ error: 'Current passcode and new passcode are required.' });
      return;
    }
    if (newPasscode.length < 8) {
      res.status(400).json({ error: 'New admin passcode must be at least 8 characters.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    let validCurrent = false;
    if (state.adminCredentialHash) {
      validCurrent = verifySecret(currentPasscode, state.adminCredentialHash);
    } else if (envPasscode) {
      const a = Buffer.from(currentPasscode);
      const b = Buffer.from(envPasscode);
      validCurrent = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!validCurrent) {
      res.status(401).json({ error: 'Current admin passcode is incorrect.' });
      return;
    }

    state.adminCredentialHash = hashSecret(newPasscode);
    store.persist();
    res.json({ ok: true });
  });

  app.post('/api/admin/winners/:id/payout', requireAdmin, (req, res) => {
    const state = store.getState();
    const winner = state.winners.find((w) => w.id === req.params.id);
    if (!winner) {
      res.status(404).json({ error: 'Winner record not found.' });
      return;
    }
    const payoutReference =
      typeof req.body?.payoutReference === 'string' && req.body.payoutReference.trim()
        ? req.body.payoutReference.trim().toUpperCase()
        : `CX-PAY-${crypto.randomInt(10000, 99999)}`;

    winner.payoutStatus = 'Distributed';
    winner.payoutReference = payoutReference;

    const placementLabel =
      winner.placement === 'Champion'
        ? 'চ্যাম্পিয়ন'
        : winner.placement === 'ThirdPlace'
          ? '৩য় স্থান'
          : 'রানার-আপ';
    const prizeLabel = formatWaSinglePrize(winner.prizeAmount, winner.rewardText);
    pushNotification(
      winner.carromPlayerId,
      `পুরস্কার পাঠানো হয়েছে — ${winner.tournamentTitle}`,
      `${prizeLabel} (${placementLabel}) পাঠানো হয়েছে। রেফারেন্স: ${payoutReference}।`,
      'payment'
    );

    store.persist();
    res.json({ winner });
  });

  // 8. Admin WhatsApp Bot Controls & Queue Management
  app.get('/api/admin/whatsapp', requireAdmin, (_req, res) => {
    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/connect', requireAdmin, async (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    const mode = req.body?.connectionMode === 'external_api' ? 'external_api' : 'relay_sandbox';
    const botName =
      typeof req.body?.botName === 'string' && req.body.botName.trim()
        ? req.body.botName.trim().slice(0, 60)
        : cfg.botName;
    const botPhoneNumber =
      typeof req.body?.botPhoneNumber === 'string' && req.body.botPhoneNumber.trim()
        ? req.body.botPhoneNumber.trim().slice(0, 30)
        : cfg.botPhoneNumber;

    if (mode === 'external_api') {
      const rawUrl =
        typeof req.body?.botApiUrl === 'string' && req.body.botApiUrl.trim()
          ? req.body.botApiUrl.trim()
          : process.env.WHATSAPP_BOT_API_URL?.trim() || cfg.botApiUrl;

      if (!rawUrl) {
        res.status(400).json({ error: 'Bot Backend API URL is required for External Bot API mode.' });
        return;
      }
      const check = await validateExternalBotUrl(rawUrl);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      cfg.botApiUrl = check.url;

      // Write-only API key update if Admin provides a new key
      if (typeof req.body?.botApiKey === 'string' && req.body.botApiKey.trim()) {
        cfg.botApiKey = req.body.botApiKey.trim();
      }

      // Probe Bot Backend /status endpoint to verify connectivity
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const apiKey = getEffectiveBotApiKey(cfg);
        const probeRes = await fetch(`${cfg.botApiUrl}/status`, {
          method: 'GET',
          headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
          signal: controller.signal,
        });
        if (!probeRes.ok) {
          cfg.botConnected = false;
          cfg.lastDisconnectReason = `Bot Backend /status returned HTTP ${probeRes.status}`;
          cfg.lastError = cfg.lastDisconnectReason;
          store.persist();
          res.status(502).json({ error: cfg.lastDisconnectReason });
          return;
        }
        const probeBody = (await probeRes.json().catch(() => null)) as {
          groups?: Array<{
            id: string;
            name: string;
            participantCount?: number;
            botJoined?: boolean;
            canSendMessages?: boolean;
          }>;
        } | null;
        if (probeBody && Array.isArray(probeBody.groups) && probeBody.groups.length > 0) {
          cfg.availableGroups = probeBody.groups.map((g) => ({
            id: String(g.id),
            name: String(g.name || g.id),
            participantCount: Number(g.participantCount || 0),
            botJoined: Boolean(g.botJoined ?? true),
            canSendMessages: Boolean(g.canSendMessages ?? true),
            authorizedByAdmin:
              cfg.availableGroups.find((existing) => existing.id === g.id)?.authorizedByAdmin ?? false,
          }));
        }
      } catch (err) {
        cfg.botConnected = false;
        cfg.lastDisconnectReason =
          err instanceof Error ? err.message : 'Unable to reach external Bot Backend';
        cfg.lastError = cfg.lastDisconnectReason;
        store.persist();
        res.status(502).json({ error: cfg.lastDisconnectReason });
        return;
      } finally {
        clearTimeout(timer);
      }
    }

    if (mode !== 'external_api') {
      if (!hasRegisteredWhatsAppCreds()) {
        res.status(409).json({
          error: 'No WhatsApp session linked yet. Request an 8-digit pairing code and link from your phone first.',
        });
        return;
      }
      await initRealWhatsAppOnBoot();
      cfg.connectionMode = 'relay_sandbox';
      cfg.botName = botName;
      cfg.botPhoneNumber = botPhoneNumber;
      store.persist();
      res.json(getWhatsAppAdminPayload());
      return;
    }

    cfg.connectionMode = mode;
    cfg.botName = botName;
    cfg.botPhoneNumber = botPhoneNumber;
    cfg.botConnected = true;
    cfg.pairingStatus = 'linked';
    cfg.pairingCode = undefined;
    cfg.pairingExpiresAt = undefined;
    cfg.linkedDeviceName = `WhatsApp Linked (${botPhoneNumber})`;
    cfg.linkedAt = new Date().toISOString();
    cfg.lastHeartbeatAt = cfg.linkedAt;
    cfg.lastDisconnectReason = undefined;
    cfg.lastError = undefined;
    store.persist();

    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/pair/request', requireAdmin, async (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    const mode = req.body?.connectionMode === 'external_api' ? 'external_api' : 'relay_sandbox';
    const rawPhone = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';
    let digitsOnly = rawPhone.replace(/\D/g, '');
    if (digitsOnly.startsWith('00')) {
      digitsOnly = digitsOnly.slice(2);
    }
    if (digitsOnly.length === 11 && digitsOnly.startsWith('01')) {
      digitsOnly = `88${digitsOnly}`;
    } else if (digitsOnly.length === 10 && digitsOnly.startsWith('1')) {
      digitsOnly = `880${digitsOnly}`;
    }

    if (digitsOnly.length < 10 || digitsOnly.length > 15 || digitsOnly.startsWith('0')) {
      res.status(400).json({
        error:
          'কান্ট্রি কোডসহ সঠিক হোয়াটসঅ্যাপ নম্বর দিন (যেমন: +88017XXXXXXXX অথবা 017XXXXXXXX)।',
      });
      return;
    }

    const botName =
      typeof req.body?.botName === 'string' && req.body.botName.trim()
        ? req.body.botName.trim().slice(0, 60)
        : cfg.botName;

    let generatedCode = '';

    if (mode === 'external_api') {
      const rawUrl =
        typeof req.body?.botApiUrl === 'string' && req.body.botApiUrl.trim()
          ? req.body.botApiUrl.trim()
          : cfg.botApiUrl;
      if (!rawUrl) {
        res.status(400).json({ error: 'Bot Backend API URL is required for External Bot API mode.' });
        return;
      }
      const check = await validateExternalBotUrl(rawUrl);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      cfg.botApiUrl = check.url;
      if (typeof req.body?.botApiKey === 'string' && req.body.botApiKey.trim()) {
        cfg.botApiKey = req.body.botApiKey.trim();
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const apiKey = getEffectiveBotApiKey(cfg);
        const pairRes = await fetch(`${cfg.botApiUrl}/pair-code`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({ phoneNumber: digitsOnly }),
          signal: controller.signal,
        });
        if (!pairRes.ok) {
          res.status(502).json({ error: `Bot Backend /pair-code returned HTTP ${pairRes.status}` });
          return;
        }
        const pairBody = (await pairRes.json().catch(() => null)) as {
          pairingCode?: string;
          code?: string;
        } | null;
        const rawCode = String(pairBody?.pairingCode || pairBody?.code || '')
          .replace(/[^0-9A-Za-z]/g, '')
          .toUpperCase();
        if (rawCode.length !== 8) {
          res.status(502).json({ error: 'Bot Backend did not return a valid 8-digit pairing code.' });
          return;
        }
        generatedCode = `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}`;
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to request pairing code from Bot Backend.',
        });
        return;
      } finally {
        clearTimeout(timer);
      }
    } else {
      try {
        const realPair = await requestRealWhatsAppPairingCode(digitsOnly, rawPhone);
        generatedCode = realPair.code;
      } catch (err) {
        cfg.botConnected = false;
        cfg.pairingStatus = 'idle';
        cfg.pairingCode = undefined;
        cfg.pairingExpiresAt = undefined;
        cfg.lastDisconnectReason =
          err instanceof Error ? err.message : 'Unable to request pairing code from WhatsApp.';
        store.persist();
        res.status(502).json({ error: cfg.lastDisconnectReason });
        return;
      }
    }

    cfg.connectionMode = mode;
    cfg.botName = botName;
    cfg.botPhoneNumber = rawPhone;
    cfg.botConnected = false;
    cfg.simulateSendFailure = false;
    cfg.pairingStatus = 'awaiting_code';
    cfg.pairingCode = generatedCode;
    cfg.pairingPhoneNumber = rawPhone;
    cfg.pairingExpiresAt = new Date(Date.now() + 180 * 1000).toISOString();
    cfg.lastDisconnectReason = undefined;
    cfg.lastError = undefined;
    store.persist();

    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/pair/verify', requireAdmin, async (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;

    // If the real WhatsApp Web socket already completed linking asynchronously, sync groups and return
    if (cfg.connectionMode !== 'external_api' && isWhatsAppSocketConnected()) {
      await syncRealWhatsAppGroups().catch(() => {});
      res.json(getWhatsAppAdminPayload());
      return;
    }

    if (cfg.pairingStatus !== 'awaiting_code' || !cfg.pairingCode) {
      res.status(400).json({ error: 'No active 8-digit pairing request. Generate a new code first.' });
      return;
    }

    if (cfg.pairingExpiresAt && new Date(cfg.pairingExpiresAt).getTime() <= Date.now()) {
      cfg.pairingStatus = cfg.botConnected ? 'linked' : 'idle';
      cfg.pairingCode = undefined;
      cfg.pairingExpiresAt = undefined;
      store.persist();
      res.status(410).json({ error: '8-digit pairing code has expired. Please generate a new code.' });
      return;
    }

    const enteredRaw = typeof req.body?.enteredCode === 'string' ? req.body.enteredCode.trim() : '';
    if (enteredRaw) {
      const normalizedEntered = enteredRaw.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      const normalizedExpected = cfg.pairingCode.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      const a = Buffer.from(normalizedEntered);
      const b = Buffer.from(normalizedExpected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(400).json({ error: '8-digit code does not match the active pairing code.' });
        return;
      }
    }

    if (cfg.connectionMode === 'external_api') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const apiKey = getEffectiveBotApiKey(cfg);
        const statusRes = await fetch(`${cfg.botApiUrl}/status`, {
          method: 'GET',
          headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
          signal: controller.signal,
        });
        if (!statusRes.ok) {
          res.status(502).json({ error: `Bot Backend /status returned HTTP ${statusRes.status}` });
          return;
        }
        const statusBody = (await statusRes.json().catch(() => null)) as {
          connected?: boolean;
          linked?: boolean;
          groups?: Array<{
            id: string;
            name: string;
            participantCount?: number;
            botJoined?: boolean;
            canSendMessages?: boolean;
          }>;
        } | null;
        if (statusBody && statusBody.connected === false && statusBody.linked !== true) {
          res.status(409).json({
            error: 'Device not linked on WhatsApp phone yet. Enter the 8-digit code on your phone first.',
          });
          return;
        }
        if (statusBody && Array.isArray(statusBody.groups) && statusBody.groups.length > 0) {
          cfg.availableGroups = statusBody.groups.map((g) => ({
            id: String(g.id),
            name: String(g.name || g.id),
            participantCount: Number(g.participantCount || 0),
            botJoined: Boolean(g.botJoined ?? true),
            canSendMessages: Boolean(g.canSendMessages ?? true),
            authorizedByAdmin:
              cfg.availableGroups.find((existing) => existing.id === g.id)?.authorizedByAdmin ?? false,
          }));
        }
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to verify device link with Bot Backend.',
        });
        return;
      } finally {
        clearTimeout(timer);
      }

      const nowIso = new Date().toISOString();
      cfg.botConnected = true;
      cfg.pairingStatus = 'linked';
      cfg.linkedDeviceName = `WhatsApp Linked (${cfg.pairingPhoneNumber || cfg.botPhoneNumber})`;
      cfg.linkedAt = nowIso;
      cfg.lastHeartbeatAt = nowIso;
      cfg.pairingCode = undefined;
      cfg.pairingExpiresAt = undefined;
      cfg.lastDisconnectReason = undefined;
      cfg.lastError = undefined;
      store.persist();
      res.json(getWhatsAppAdminPayload());
      return;
    }

    // Built-in Real WhatsApp Web mode: require genuine phone handshake completion
    if (!hasRegisteredWhatsAppCreds() && !isWhatsAppSocketConnected()) {
      res.status(409).json({
        error:
          'Waiting for phone confirmation. Enter the 8-digit code in WhatsApp → Linked Devices on your phone first.',
      });
      return;
    }

    if (!isWhatsAppSocketConnected() && hasRegisteredWhatsAppCreds()) {
      await initRealWhatsAppOnBoot().catch(() => {});
    }
    await syncRealWhatsAppGroups().catch(() => {});

    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/pair/cancel', requireAdmin, async (_req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    if (cfg.connectionMode !== 'external_api') {
      await cancelPendingRealPairing();
    }
    cfg.pairingStatus = cfg.botConnected ? 'linked' : 'idle';
    cfg.pairingCode = undefined;
    cfg.pairingExpiresAt = undefined;
    store.persist();
    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/disconnect', requireAdmin, async (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'Device unlinked manually by Admin';
    if (cfg.connectionMode !== 'external_api') {
      await unlinkRealWhatsAppSession();
      cfg.availableGroups = [];
      cfg.selectedGroupId = '';
      cfg.selectedGroupName = '';
      cfg.groupAuthorized = false;
      cfg.canSendToGroup = false;
    }
    cfg.botConnected = false;
    cfg.pairingStatus = 'idle';
    cfg.pairingCode = undefined;
    cfg.pairingExpiresAt = undefined;
    cfg.linkedDeviceName = undefined;
    cfg.linkedAt = undefined;
    cfg.lastDisconnectReason = reason;
    store.persist();
    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/groups/sync', requireAdmin, async (_req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    if (cfg.connectionMode !== 'external_api') {
      if (!isWhatsAppSocketConnected()) {
        res.status(409).json({ error: 'Link your WhatsApp device first before syncing groups.' });
        return;
      }
      try {
        await syncRealWhatsAppGroups();
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Failed to fetch WhatsApp groups.',
        });
        return;
      }
    }
    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/group', requireAdmin, (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    const groupId = typeof req.body?.groupId === 'string' ? req.body.groupId.trim() : '';
    const customName = typeof req.body?.groupName === 'string' ? req.body.groupName.trim() : '';
    const confirmPermission = Boolean(req.body?.confirmPermission);

    if (!groupId || groupId.length < 5) {
      res.status(400).json({ error: 'Valid WhatsApp Group ID is required (e.g. 120363...@g.us).' });
      return;
    }

    let target = cfg.availableGroups.find((g) => g.id === groupId);
    if (!target) {
      // Custom Group ID added by Admin: cannot connect without explicit bot membership & send permission confirmation
      if (!confirmPermission) {
        res.status(403).json({
          error:
            'Permission required: Confirm that the bot has been added to this group and has permission to send messages.',
        });
        return;
      }
      target = {
        id: groupId,
        name: customName || `WhatsApp Group (${groupId.slice(0, 12)})`,
        participantCount: 0,
        botJoined: true,
        canSendMessages: true,
        authorizedByAdmin: true,
      };
      cfg.availableGroups.push(target);
    } else {
      if (!target.botJoined || !target.canSendMessages) {
        res.status(403).json({
          error:
            'Bot does not have message-sending permission in this group. Grant send permissions in WhatsApp first.',
        });
        return;
      }
      if (!target.authorizedByAdmin && !confirmPermission) {
        res.status(403).json({
          error:
            'Explicit Admin authorization is required before linking the bot to this group.',
        });
        return;
      }
      target.authorizedByAdmin = true;
    }

    cfg.selectedGroupId = target.id;
    cfg.selectedGroupName = target.name;
    cfg.groupAuthorized = true;
    cfg.canSendToGroup = true;
    store.persist();

    res.json(getWhatsAppAdminPayload());
  });

  app.patch('/api/admin/whatsapp/settings', requireAdmin, (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;

    if (typeof req.body?.notificationsEnabled === 'boolean') {
      cfg.notificationsEnabled = req.body.notificationsEnabled;
    }
    if (typeof req.body?.simulateSendFailure === 'boolean') {
      cfg.simulateSendFailure = req.body.simulateSendFailure;
    }

    if (typeof req.body?.adminAlertPhone === 'string') {
      const cleanAdminWa = req.body.adminAlertPhone.trim().slice(0, 30);
      cfg.adminAlertPhone = cleanAdminWa;
      state.settings.adminWhatsappNumber = cleanAdminWa;
    }

    const eventKeys: WhatsAppToggleKey[] = [
      'tournamentCreated',
      'playerApproved',
      'paymentPendingAdminDm',
      'lotteryPublished',
      'matchLiveUpdates',
      'winnerLoserList',
      'championAnnouncement',
    ];

    if (req.body?.events && typeof req.body.events === 'object') {
      for (const k of eventKeys) {
        if (typeof req.body.events[k] === 'boolean') {
          cfg.events[k] = req.body.events[k];
        }
      }
    }

    if (req.body?.resetTemplates === true) {
      cfg.templates = { ...DEFAULT_WHATSAPP_TEMPLATES };
    } else if (req.body?.templates && typeof req.body.templates === 'object') {
      for (const k of eventKeys) {
        if (typeof req.body.templates[k] === 'string' && req.body.templates[k].trim()) {
          cfg.templates[k] = req.body.templates[k].slice(0, 2000);
        }
      }
    }

    store.persist();
    res.json(getWhatsAppAdminPayload());
  });

  app.post('/api/admin/whatsapp/test', requireAdmin, async (req, res) => {
    const state = store.getState();
    const cfg = state.whatsappConfig;
    const customMessage =
      typeof req.body?.message === 'string' && req.body.message.trim()
        ? req.body.message.trim().slice(0, 1000)
        : `✅ *T ARENA বট সংযোগ পরীক্ষা*\n\nগ্রুপ: ${cfg.selectedGroupName || cfg.selectedGroupId}\nসময়: ${new Date().toLocaleTimeString('bn-BD')}\nবটটি সক্রিয় আছে এবং বাংলায় টুর্নামেন্ট আপডেট পাঠাতে প্রস্তুত!`;

    const result = await dispatchWhatsAppEvent({
      eventType: 'test_message',
      idempotencyKey: `test:${Date.now()}:${crypto.randomUUID().slice(0, 6)}`,
      messageBody: customMessage,
    });

    res.json({
      result,
      ...getWhatsAppAdminPayload(),
    });
  });

  app.post('/api/admin/whatsapp/messages/:id/retry', requireAdmin, async (req, res) => {
    const retryRes = await retryWhatsAppMessage(req.params.id);
    if (!retryRes.ok && !retryRes.message) {
      res.status(404).json({ error: retryRes.error || 'Message not found.' });
      return;
    }
    res.json({
      ok: retryRes.ok,
      error: retryRes.error,
      ...getWhatsAppAdminPayload(),
    });
  });

  app.post('/api/admin/whatsapp/messages/retry-all', requireAdmin, async (_req, res) => {
    const summary = await retryAllFailedWhatsAppMessages();
    res.json({
      summary,
      ...getWhatsAppAdminPayload(),
    });
  });

  // 8b. Encrypted Full Backup & Restore (WhatsApp Session + Settings + DB)
  app.post('/api/admin/backup/export', requireAdmin, (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    try {
      const backup = createEncryptedBackup(password);
      res.json(backup);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ব্যাকআপ তৈরি করা যায়নি।',
      });
    }
  });

  app.post(
    '/api/admin/backup/restore',
    express.json({ limit: '16mb' }),
    requireAdmin,
    async (req, res) => {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const backupData = typeof req.body?.backupData === 'string' ? req.body.backupData : '';
      try {
        const result = await restoreEncryptedBackup(password, backupData);
        res.json({
          ok: true,
          ...result,
          whatsapp: getWhatsAppAdminPayload(),
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'ব্যাকআপ রিস্টোর ব্যর্থ হয়েছে।',
        });
      }
    }
  );

  // Inbound Webhook for External WhatsApp Bot Backend (Heartbeat / Disconnect Alerts / Group Sync)
  app.post('/api/bot/webhook', (req, res) => {
    const state = store.getState();
    const expectedKey = getEffectiveBotApiKey(state.whatsappConfig);
    const authHeader = req.headers.authorization || '';
    const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!expectedKey || !provided) {
      res.status(401).json({ error: 'Bot API credentials required.' });
      return;
    }
    const a = Buffer.from(provided);
    const b = Buffer.from(expectedKey);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid Bot API credentials.' });
      return;
    }

    const cfg = state.whatsappConfig;
    const status = req.body?.status;
    if (status === 'disconnected') {
      cfg.botConnected = false;
      cfg.pairingStatus = 'idle';
      cfg.linkedDeviceName = undefined;
      cfg.lastDisconnectReason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : 'WhatsApp Bot session disconnected.';
    } else if (status === 'connected') {
      cfg.botConnected = true;
      cfg.pairingStatus = 'linked';
      cfg.pairingCode = undefined;
      cfg.pairingExpiresAt = undefined;
      cfg.linkedAt = new Date().toISOString();
      cfg.linkedDeviceName =
        typeof req.body?.deviceName === 'string' && req.body.deviceName.trim()
          ? req.body.deviceName.trim()
          : cfg.linkedDeviceName || `WhatsApp Linked (${cfg.botPhoneNumber})`;
      cfg.lastDisconnectReason = undefined;
      cfg.lastError = undefined;
    }
    cfg.lastHeartbeatAt = new Date().toISOString();

    if (Array.isArray(req.body?.groups)) {
      cfg.availableGroups = req.body.groups.map((g: Record<string, unknown>) => ({
        id: String(g.id || ''),
        name: String(g.name || g.id || ''),
        participantCount: Number(g.participantCount || 0),
        botJoined: Boolean(g.botJoined),
        canSendMessages: Boolean(g.canSendMessages),
        authorizedByAdmin:
          cfg.availableGroups.find((old) => old.id === String(g.id || ''))?.authorizedByAdmin ?? false,
      }));
    }

    store.persist();
    res.json({ ok: true });
  });

  // Periodic background retry for queued/failed WhatsApp messages
  if (!MAIN_API_URL) {
    const retryInterval = setInterval(() => {
      void processScheduledWhatsAppRetries();
    }, 30_000);
    retryInterval.unref();
  }

  // Frontend Hosting (Vite dev middleware vs static dist / dist-admin)
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const distAdminEntry = path.join(distDir, 'admin.html');
  const distAdminStandaloneDir = path.resolve(process.cwd(), 'dist-admin');
  const distAdminStandaloneIndex = path.join(distAdminStandaloneDir, 'index.html');
  let viteMounted = false;

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });

      app.use((req, _res, next) => {
        if (APP_MODE === 'admin' && req.path === '/') {
          const queryIdx = req.originalUrl.indexOf('?');
          req.url = `/admin.html${queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : ''}`;
        } else if (APP_MODE !== 'player' && (req.path === '/admin' || req.path === '/admin/')) {
          const queryIdx = req.originalUrl.indexOf('?');
          req.url = `/admin.html${queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : ''}`;
        }
        next();
      });

      app.use(vite.middlewares);
      viteMounted = true;
    } catch (err) {
      if (fs.existsSync(distIndex) || fs.existsSync(distAdminStandaloneIndex)) {
        console.warn('Vite dev middleware unavailable, serving static build:', err);
      } else {
        throw err;
      }
    }
  }

  if (!viteMounted) {
    if (APP_MODE === 'admin' && fs.existsSync(distAdminStandaloneIndex)) {
      app.use(express.static(distAdminStandaloneDir));
      app.get('*', (_req, res) => {
        res.sendFile(distAdminStandaloneIndex);
      });
    } else {
      app.use(express.static(distDir));
      if (APP_MODE !== 'player') {
        app.get(['/admin', '/admin/*'], (_req, res) => {
          if (fs.existsSync(distAdminEntry)) {
            res.sendFile(distAdminEntry);
          } else if (fs.existsSync(distAdminStandaloneIndex)) {
            res.sendFile(distAdminStandaloneIndex);
          } else if (fs.existsSync(distIndex)) {
            res.sendFile(distIndex);
          } else {
            res.status(404).send('Admin build output not found. Run npm run build or npm run build:admin first.');
          }
        });
      }
      app.get('*', (_req, res) => {
        if (APP_MODE === 'admin') {
          if (fs.existsSync(distAdminEntry)) {
            res.sendFile(distAdminEntry);
            return;
          }
          if (fs.existsSync(distAdminStandaloneIndex)) {
            res.sendFile(distAdminStandaloneIndex);
            return;
          }
        }
        if (fs.existsSync(distIndex)) {
          res.sendFile(distIndex);
        } else {
          res.status(404).send('Build output not found. Run npm run build first.');
        }
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`T ARENA server (${APP_MODE}) listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
