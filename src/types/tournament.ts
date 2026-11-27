export type UserRole = 'player' | 'admin';
export type UserStatus = 'active' | 'suspended';

export interface UserProfile {
  id: string;
  username: string;
  carromPoolId: string;
  email: string;
  contactNumber: string;
  avatarUrl: string;
  role: UserRole;
  status: UserStatus;
  wins: number;
  losses: number;
  tournamentsPlayed: number;
  championships: number;
  achievements: string[];
  isDemo: boolean;
  createdAt: string;
}

export type TournamentStatus = 'Draft' | 'Open' | 'Paused' | 'Live' | 'Completed' | 'Cancelled';
export type PrizeMode = 'cash' | 'item' | 'hybrid';

export interface TournamentPrizeTier {
  rank: 1 | 2 | 3;
  rewardText: string;
  cashAmount?: number;
}

export interface Tournament {
  id: string;
  title: string;
  description: string;
  bannerUrl: string;
  entryFee: number;
  prizePool: number;
  prizeMode?: PrizeMode;
  winnerCount?: 2 | 3;
  prizeTiers?: TournamentPrizeTier[];
  maxCapacity: number;
  registrationStart: string;
  registrationDeadline: string;
  tournamentDate: string;
  matchFormat: string;
  rules: string[];
  paymentInstructions: string;
  status: TournamentStatus;
  currentRound: number;
  featured: boolean;
  isDemo?: boolean;
  createdAt: string;
  registeredCount?: number;
  pendingCount?: number;
}

export type RegistrationStatus = 'Pending' | 'Confirmed' | 'Rejected' | 'Eliminated' | 'Champion';

export interface TournamentRegistration {
  id: string;
  tournamentId: string;
  userId?: string;
  carromUsername: string;
  carromPlayerId: string;
  contactNumber: string;
  status: RegistrationStatus;
  eliminatedInRound?: number;
  seedNumber?: number;
  createdAt: string;
}

export type PaymentMethod = 'bKash' | 'Nagad';
export type PaymentStatus = 'Pending' | 'Approved' | 'Rejected';

export interface PaymentRecord {
  id: string;
  registrationId: string;
  tournamentId: string;
  tournamentTitle?: string;
  userId?: string;
  carromUsername: string;
  carromPlayerId: string;
  contactNumber: string;
  method: PaymentMethod;
  amount: number;
  transactionId: string;
  senderNumber: string;
  proofNote?: string;
  status: PaymentStatus;
  rejectionReason?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface LotteryPair {
  matchNumber: number;
  player1RegistrationId: string;
  player1Username: string;
  player1CarromId: string;
  player2RegistrationId: string | null;
  player2Username: string | null;
  player2CarromId: string | null;
  isBye: boolean;
}

export interface LotteryDraw {
  id: string;
  tournamentId: string;
  roundNumber: number;
  roundLabel: string;
  participantCount: number;
  drawSeedHash: string;
  pairs: LotteryPair[];
  published: boolean;
  publishedAt?: string;
  createdAt: string;
}

export type MatchStatus = 'Upcoming' | 'In Progress' | 'Awaiting Result' | 'Completed' | 'Disputed';

export interface MatchRecord {
  id: string;
  tournamentId: string;
  tournamentTitle?: string;
  lotteryDrawId?: string;
  roundNumber: number;
  roundLabel: string;
  matchNumber: number;
  player1RegistrationId: string;
  player1Username: string;
  player1CarromId: string;
  player2RegistrationId: string | null;
  player2Username: string | null;
  player2CarromId: string | null;
  isBye: boolean;
  scheduledTime: string;
  status: MatchStatus;
  player1Score: number;
  player2Score: number;
  winnerRegistrationId?: string;
  winnerUsername?: string;
  disputeNote?: string;
  updatedAt: string;
}

export interface MatchResultLog {
  id: string;
  matchId: string;
  tournamentId: string;
  submittedByUsername: string;
  player1Score: number;
  player2Score: number;
  claimedWinnerRegistrationId?: string;
  evidenceNote?: string;
  isDispute: boolean;
  verifiedByAdmin: boolean;
  verifiedAt?: string;
  createdAt: string;
}

export interface WinnerRecord {
  id: string;
  tournamentId: string;
  tournamentTitle: string;
  registrationId?: string;
  userId?: string;
  username: string;
  carromPlayerId: string;
  avatarUrl?: string;
  placement: 'Champion' | 'Runner-Up' | 'ThirdPlace';
  prizeAmount: number;
  rewardText?: string;
  payoutStatus: 'Pending' | 'Distributed';
  payoutReference?: string;
  awardedAt: string;
}

export interface AdminSettings {
  bkashNumber: string;
  nagadNumber: string;
  defaultPaymentInstructions: string;
  currencySymbol: string;
  tournamentRulesNote: string;
  publicAppUrl?: string;
  adminPanelUrl?: string;
  adminWhatsappNumber?: string;
}

export interface AppNotification {
  id: string;
  carromPlayerId: string;
  title: string;
  message: string;
  category: 'payment' | 'lottery' | 'match' | 'system';
  read: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  carromPoolId: string;
  avatarUrl: string;
  wins: number;
  losses: number;
  tournamentsPlayed: number;
  championships: number;
  winRate: number;
  isDemo: boolean;
}

export type PlayerOutcomeStatus = 'Champion' | 'Winner' | 'Eliminated' | 'Active';

export interface PublicPlayerSummary {
  id: string;
  username: string;
  carromPoolId: string;
  avatarUrl: string;
  wins: number;
  losses: number;
  tournamentsPlayed: number;
  championships: number;
  latestOutcome: PlayerOutcomeStatus;
  latestTournamentId?: string;
  latestTournamentTitle?: string;
}

export interface PublicTournamentRosterEntry {
  id: string;
  tournamentId: string;
  carromUsername: string;
  carromPlayerId: string;
  status: 'Confirmed' | 'Eliminated' | 'Champion';
  eliminatedInRound?: number;
}

export type WhatsAppEventType =
  | 'tournament_created'
  | 'player_approved'
  | 'player_approved_dm'
  | 'payment_pending_admin_dm'
  | 'lottery_published'
  | 'match_started'
  | 'match_completed'
  | 'round_winners'
  | 'champion_announced'
  | 'test_message';

export type WhatsAppToggleKey =
  | 'tournamentCreated'
  | 'playerApproved'
  | 'paymentPendingAdminDm'
  | 'lotteryPublished'
  | 'matchLiveUpdates'
  | 'winnerLoserList'
  | 'championAnnouncement';

export interface WhatsAppGroupInfo {
  id: string;
  name: string;
  participantCount: number;
  botJoined: boolean;
  canSendMessages: boolean;
  authorizedByAdmin: boolean;
}

export interface WhatsAppBotConfig {
  botConnected: boolean;
  connectionMode: 'external_api' | 'relay_sandbox';
  pairingStatus: 'idle' | 'awaiting_code' | 'linked';
  pairingCode?: string;
  pairingPhoneNumber?: string;
  pairingExpiresAt?: string;
  linkedDeviceName?: string;
  linkedAt?: string;
  botName: string;
  botPhoneNumber: string;
  adminAlertPhone?: string;
  botApiUrl: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  envConfigured: boolean;
  selectedGroupId: string;
  selectedGroupName: string;
  groupAuthorized: boolean;
  canSendToGroup: boolean;
  notificationsEnabled: boolean;
  simulateSendFailure: boolean;
  events: Record<WhatsAppToggleKey, boolean>;
  templates: Record<WhatsAppToggleKey, string>;
  availableGroups: WhatsAppGroupInfo[];
  lastHeartbeatAt?: string;
  lastDisconnectReason?: string;
  lastError?: string;
}

export interface WhatsAppMessageLog {
  id: string;
  idempotencyKey: string;
  eventType: WhatsAppEventType;
  groupId: string;
  groupName: string;
  messageBody: string;
  mentions?: string[];
  status: 'Sent' | 'Queued' | 'Failed';
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  nextRetryAt?: string;
  sentAt?: string;
  createdAt: string;
  updatedAt: string;
  verifiedEntityId?: string;
}

export interface WhatsAppAdminPayload {
  config: WhatsAppBotConfig;
  messages: WhatsAppMessageLog[];
  stats: {
    sentCount: number;
    failedCount: number;
    queuedCount: number;
  };
  storage?: {
    dataDir: string;
    isPersistentVolume: boolean;
    hasWaSession: boolean;
  };
}

export interface AdminDashboardData {
  stats: {
    totalPlayers: number;
    totalTournaments: number;
    pendingPayments: number;
    activeTournaments: number;
    completedTournaments: number;
    totalEntryCollections: number;
  };
  users: UserProfile[];
  tournaments: Tournament[];
  registrations: TournamentRegistration[];
  payments: PaymentRecord[];
  lotteryDraws: LotteryDraw[];
  matches: MatchRecord[];
  matchResults: MatchResultLog[];
  winners: WinnerRecord[];
  settings: AdminSettings;
  whatsapp?: WhatsAppAdminPayload;
}
