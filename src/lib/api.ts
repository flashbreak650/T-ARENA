import type {
  AdminDashboardData,
  AdminSettings,
  AppNotification,
  LeaderboardEntry,
  LotteryDraw,
  MatchRecord,
  PaymentMethod,
  PaymentRecord,
  PublicPlayerSummary,
  PublicTournamentRosterEntry,
  Tournament,
  TournamentRegistration,
  UserProfile,
  WhatsAppAdminPayload,
  WhatsAppToggleKey,
  WinnerRecord,
} from '../types/tournament';

export interface BootstrapPayload {
  tournaments: Tournament[];
  leaderboard: LeaderboardEntry[];
  winners: WinnerRecord[];
  matches: MatchRecord[];
  paymentConfig: AdminSettings;
  currentUser: UserProfile | null;
  notifications: AppNotification[];
  myRegistrations: TournamentRegistration[];
  myPayments: PaymentRecord[];
  myMatches: MatchRecord[];
}

export interface TournamentDetailPayload {
  tournament: Tournament;
  confirmedPlayers: TournamentRegistration[];
  draws: LotteryDraw[];
  matches: MatchRecord[];
}

function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

class ApiClient {
  private playerToken: string | null = null;
  private adminToken: string | null = null;
  private baseUrl: string = normalizeBaseUrl(
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL
  );

  public setBaseUrl(url: string | null) {
    this.baseUrl = normalizeBaseUrl(url);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public resolveAssetUrl(assetPath: string): string {
    if (!assetPath) return assetPath;
    if (assetPath.startsWith('http://') || assetPath.startsWith('https://') || assetPath.startsWith('data:')) {
      return assetPath;
    }
    if (this.baseUrl && assetPath.startsWith('/uploads/')) {
      return `${this.baseUrl}${assetPath}`;
    }
    return assetPath;
  }

  public setPlayerToken(token: string | null) {
    this.playerToken = token;
  }

  public getPlayerToken(): string | null {
    return this.playerToken;
  }

  public setAdminToken(token: string | null) {
    this.adminToken = token;
  }

  public getAdminToken(): string | null {
    return this.adminToken;
  }

  private async request<T>(
    path: string,
    options: RequestInit = {},
    authType: 'none' | 'player' | 'admin' = 'player'
  ): Promise<T> {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json');
    }

    const token =
      authType === 'admin' ? this.adminToken : authType === 'player' ? this.playerToken : null;
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
    });

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const body = isJson ? await response.json() : null;

    if (!response.ok) {
      const message =
        (body && typeof body.error === 'string' && body.error) ||
        `Request failed with status ${response.status}`;
      throw new Error(message);
    }

    return body as T;
  }

  public checkHealth() {
    return this.request<{ ok: boolean; mode: string; appMode?: string; serverTime: string }>(
      '/api/health',
      { method: 'GET' },
      'none'
    );
  }

  public getBootstrap() {
    return this.request<BootstrapPayload>('/api/bootstrap', { method: 'GET' }, 'player');
  }

  public demoLogin(userId = 'usr-rafi') {
    return this.request<{ token: string; user: UserProfile }>(
      '/api/auth/player/demo-login',
      { method: 'POST', body: JSON.stringify({ userId }) },
      'none'
    );
  }

  public playerRegister(payload: {
    username: string;
    carromPoolId: string;
    contactNumber: string;
    email: string;
    password: string;
  }) {
    return this.request<{ token: string; user: UserProfile }>(
      '/api/auth/player/register',
      { method: 'POST', body: JSON.stringify(payload) },
      'none'
    );
  }

  public playerLogin(payload: { identifier: string; password: string }) {
    return this.request<{ token: string; user: UserProfile }>(
      '/api/auth/player/login',
      { method: 'POST', body: JSON.stringify(payload) },
      'none'
    );
  }

  public updatePlayerProfile(payload: {
    username: string;
    contactNumber: string;
    avatarUrl: string;
  }) {
    return this.request<{ user: UserProfile }>(
      '/api/player/profile',
      { method: 'PATCH', body: JSON.stringify(payload) },
      'player'
    );
  }

  public markNotificationsRead() {
    return this.request<{ ok: boolean }>(
      '/api/player/notifications/read',
      { method: 'POST' },
      'player'
    );
  }

  public getTournamentDetail(id: string) {
    return this.request<TournamentDetailPayload>(
      `/api/tournaments/${encodeURIComponent(id)}`,
      { method: 'GET' },
      'none'
    );
  }

  public joinTournament(
    tournamentId: string,
    payload: {
      carromUsername: string;
      carromPlayerId: string;
      contactNumber: string;
      method: PaymentMethod;
      transactionId: string;
      senderNumber: string;
      proofNote?: string;
    }
  ) {
    return this.request<{ registration: TournamentRegistration; payment: PaymentRecord }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/join`,
      { method: 'POST', body: JSON.stringify(payload) },
      'player'
    );
  }

  public reportMatchResult(
    matchId: string,
    payload: {
      player1Score: number;
      player2Score: number;
      isDispute: boolean;
      evidenceNote: string;
    }
  ) {
    return this.request<{ match: MatchRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/report`,
      { method: 'POST', body: JSON.stringify(payload) },
      'player'
    );
  }

  // Admin endpoints
  public getAdminAuthStatus() {
    return this.request<{ configuredViaEnv: boolean; needsSetup: boolean }>(
      '/api/admin/auth-status',
      { method: 'GET' },
      'none'
    );
  }

  public claimAdminPasscode(passcode: string) {
    return this.request<{ token: string }>(
      '/api/admin/claim',
      { method: 'POST', body: JSON.stringify({ passcode }) },
      'none'
    );
  }

  public adminLogin(passcode: string) {
    return this.request<{ token: string }>(
      '/api/admin/login',
      { method: 'POST', body: JSON.stringify({ passcode }) },
      'none'
    );
  }

  public getAdminDashboard() {
    return this.request<AdminDashboardData>('/api/admin/dashboard', { method: 'GET' }, 'admin');
  }

  public uploadTournamentBanner(dataBase64: string) {
    return this.request<{ url: string; sizeBytes: number }>(
      '/api/admin/upload-banner',
      { method: 'POST', body: JSON.stringify({ dataBase64 }) },
      'admin'
    );
  }

  public createTournament(payload: Record<string, unknown>) {
    return this.request<{ tournament: Tournament }>(
      '/api/admin/tournaments',
      { method: 'POST', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public updateTournament(id: string, payload: Record<string, unknown>) {
    return this.request<{ tournament: Tournament }>(
      `/api/admin/tournaments/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public deleteTournament(id: string) {
    return this.request<{ ok: boolean }>(
      `/api/admin/tournaments/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      'admin'
    );
  }

  public seedTournamentPlayers(tournamentId: string) {
    return this.request<{ seededCount: number; registrations: TournamentRegistration[]; payments: PaymentRecord[] }>(
      `/api/admin/tournaments/${encodeURIComponent(tournamentId)}/seed-players`,
      { method: 'POST' },
      'admin'
    );
  }

  public decidePayment(id: string, decision: 'Approved' | 'Rejected', reason?: string) {
    return this.request<{ payment: PaymentRecord; registration?: TournamentRegistration; dmStatus?: string }>(
      `/api/admin/payments/${encodeURIComponent(id)}/decision`,
      { method: 'POST', body: JSON.stringify({ decision, reason }) },
      'admin'
    );
  }

  public runServerLottery(tournamentId: string, allowByes: boolean) {
    return this.request<{ draw: LotteryDraw }>(
      `/api/admin/tournaments/${encodeURIComponent(tournamentId)}/lottery/draw`,
      { method: 'POST', body: JSON.stringify({ allowByes }) },
      'admin'
    );
  }

  public publishLotteryDraw(tournamentId: string, drawId: string) {
    return this.request<{ draw: LotteryDraw; matches: MatchRecord[] }>(
      `/api/admin/tournaments/${encodeURIComponent(tournamentId)}/lottery/${encodeURIComponent(drawId)}/publish`,
      { method: 'POST' },
      'admin'
    );
  }

  public verifyMatchResult(
    matchId: string,
    payload: { player1Score: number; player2Score: number; winnerRegistrationId: string; note?: string }
  ) {
    return this.request<{
      match: MatchRecord;
      roundCompleted: boolean;
      championCrowned: boolean;
      nextRound?: number;
      nextRoundLabel?: string;
    }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/result`,
      { method: 'POST', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public updateMatchMeta(
    matchId: string,
    payload: { scheduledTime?: string; status?: 'Upcoming' | 'In Progress' | 'Disputed' }
  ) {
    return this.request<{ match: MatchRecord }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public togglePlayerStatus(userId: string) {
    return this.request<{ user: UserProfile }>(
      `/api/admin/users/${encodeURIComponent(userId)}/toggle-status`,
      { method: 'POST' },
      'admin'
    );
  }

  public updateAdminSettings(
    payload: Partial<AdminSettings> & {
      botApiUrl?: string;
      botApiKey?: string;
      clearBotApiKey?: boolean;
      botConnectionMode?: 'external_api' | 'relay_sandbox';
    }
  ) {
    return this.request<{ settings: AdminSettings; whatsapp?: WhatsAppAdminPayload }>(
      '/api/admin/settings',
      { method: 'PATCH', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public updateAdminPasscode(payload: { currentPasscode: string; newPasscode: string }) {
    return this.request<{ ok: boolean }>(
      '/api/admin/passcode',
      { method: 'POST', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public markWinnerPayout(winnerId: string, payoutReference?: string) {
    return this.request<{ winner: WinnerRecord }>(
      `/api/admin/winners/${encodeURIComponent(winnerId)}/payout`,
      { method: 'POST', body: JSON.stringify({ payoutReference }) },
      'admin'
    );
  }

  // WhatsApp Bot Controls
  public getWhatsAppStatus() {
    return this.request<WhatsAppAdminPayload>('/api/admin/whatsapp', { method: 'GET' }, 'admin');
  }

  public connectWhatsAppBot(payload: {
    connectionMode: 'external_api' | 'relay_sandbox';
    botName?: string;
    botPhoneNumber?: string;
    botApiUrl?: string;
    botApiKey?: string;
  }) {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/connect',
      { method: 'POST', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public requestWhatsAppPairCode(payload: {
    phoneNumber: string;
    botName?: string;
    connectionMode?: 'external_api' | 'relay_sandbox';
    botApiUrl?: string;
    botApiKey?: string;
  }) {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/pair/request',
      { method: 'POST', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public verifyWhatsAppPairCode(enteredCode?: string) {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/pair/verify',
      { method: 'POST', body: JSON.stringify({ enteredCode }) },
      'admin'
    );
  }

  public cancelWhatsAppPair() {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/pair/cancel',
      { method: 'POST' },
      'admin'
    );
  }

  public disconnectWhatsAppBot(reason?: string) {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/disconnect',
      { method: 'POST', body: JSON.stringify({ reason }) },
      'admin'
    );
  }

  public selectWhatsAppGroup(payload: {
    groupId: string;
    groupName?: string;
    confirmPermission?: boolean;
  }) {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/group',
      { method: 'POST', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public syncWhatsAppGroups() {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/groups/sync',
      { method: 'POST' },
      'admin'
    );
  }

  public updateWhatsAppSettings(payload: {
    notificationsEnabled?: boolean;
    simulateSendFailure?: boolean;
    adminAlertPhone?: string;
    events?: Partial<Record<WhatsAppToggleKey, boolean>>;
    templates?: Partial<Record<WhatsAppToggleKey, string>>;
    resetTemplates?: boolean;
  }) {
    return this.request<WhatsAppAdminPayload>(
      '/api/admin/whatsapp/settings',
      { method: 'PATCH', body: JSON.stringify(payload) },
      'admin'
    );
  }

  public sendWhatsAppTest(message?: string) {
    return this.request<WhatsAppAdminPayload & { result: { sent: boolean; error?: string } }>(
      '/api/admin/whatsapp/test',
      { method: 'POST', body: JSON.stringify({ message }) },
      'admin'
    );
  }

  public retryWhatsAppMessage(id: string) {
    return this.request<WhatsAppAdminPayload & { ok: boolean; error?: string }>(
      `/api/admin/whatsapp/messages/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
      'admin'
    );
  }

  public retryAllWhatsAppMessages() {
    return this.request<
      WhatsAppAdminPayload & { summary: { retried: number; succeeded: number; failed: number } }
    >('/api/admin/whatsapp/messages/retry-all', { method: 'POST' }, 'admin');
  }

  public exportEncryptedBackup(password: string) {
    return this.request<{
      backupText: string;
      filename: string;
      createdAt: string;
      includesWaSession: boolean;
    }>(
      '/api/admin/backup/export',
      { method: 'POST', body: JSON.stringify({ password }) },
      'admin'
    );
  }

  public restoreEncryptedBackup(password: string, backupData: string) {
    return this.request<{
      ok: boolean;
      includesWaSession: boolean;
      waReconnectAttempted: boolean;
      whatsapp: WhatsAppAdminPayload;
    }>(
      '/api/admin/backup/restore',
      { method: 'POST', body: JSON.stringify({ password, backupData }) },
      'admin'
    );
  }
}

export const api = new ApiClient();

export function formatCurrency(amount: number, symbol = 'BDT', lang: 'en' | 'bn' = 'en'): string {
  const locale = lang === 'bn' ? 'bn-BD' : 'en-US';
  const unit = lang === 'bn' && symbol === 'BDT' ? '৳' : symbol;
  if (lang === 'bn' && symbol === 'BDT') {
    return `৳${amount.toLocaleString(locale)}`;
  }
  return `${amount.toLocaleString(locale)} ${unit}`;
}

export function formatTournamentPrizeSummary(
  trn: Pick<Tournament, 'prizePool' | 'prizeMode' | 'winnerCount' | 'prizeTiers'>,
  symbol = 'BDT',
  lang: 'en' | 'bn' = 'en'
): string {
  const mode = trn.prizeMode || 'cash';
  const tiers = trn.prizeTiers || [];
  const firstReward = tiers[0]?.rewardText?.trim();

  if (mode === 'item' && firstReward) {
    if (tiers.length > 1) {
      return lang === 'bn'
        ? `${firstReward} (+${(tiers.length - 1).toLocaleString('bn-BD')}টি)`
        : `${firstReward} (+${tiers.length - 1})`;
    }
    return firstReward;
  }

  if (mode === 'hybrid') {
    const cashText = trn.prizePool > 0 ? formatCurrency(trn.prizePool, symbol, lang) : '';
    if (cashText && firstReward) return `${cashText} + ${firstReward}`;
    if (firstReward) return firstReward;
  }

  return formatCurrency(trn.prizePool, symbol, lang);
}

export function formatWinnerPrize(
  w: Pick<WinnerRecord, 'prizeAmount' | 'rewardText'>,
  symbol = 'BDT',
  lang: 'en' | 'bn' = 'en'
): string {
  const cash = w.prizeAmount > 0 ? formatCurrency(w.prizeAmount, symbol, lang) : '';
  const item = w.rewardText?.trim() || '';
  if (cash && item) return `${cash} + ${item}`;
  if (item) return item;
  return formatCurrency(w.prizeAmount, symbol, lang);
}

export function formatDateTime(iso: string, lang: 'en' | 'bn' = 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateShort(iso: string, lang: 'en' | 'bn' = 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
