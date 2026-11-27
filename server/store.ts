import crypto from 'node:crypto';
import fs from 'node:fs';
import { DATA_DIR, DB_FILE } from './paths.ts';
import type {
  AdminSettings,
  AppNotification,
  LotteryDraw,
  LotteryPair,
  MatchRecord,
  MatchResultLog,
  Tournament,
  TournamentRegistration,
  PaymentRecord,
  UserProfile,
  WinnerRecord,
  WhatsAppGroupInfo,
  WhatsAppMessageLog,
  WhatsAppToggleKey,
} from '../src/types/tournament.ts';

interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface ServerWhatsAppConfig {
  botConnected: boolean;
  connectionMode: 'external_api' | 'relay_sandbox';
  pairingStatus?: 'idle' | 'awaiting_code' | 'linked';
  pairingCode?: string;
  pairingPhoneNumber?: string;
  pairingExpiresAt?: string;
  linkedDeviceName?: string;
  linkedAt?: string;
  botName: string;
  botPhoneNumber: string;
  adminAlertPhone?: string;
  botApiUrl: string;
  /** Stored strictly on server; NEVER returned to frontend */
  botApiKey: string;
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

export const DEFAULT_WHATSAPP_TEMPLATES: Record<WhatsAppToggleKey, string> = {
  tournamentCreated:
    '🏆 *নতুন টুর্নামেন্ট শুরু — T ARENA*\n\n📌 *{{tournamentName}}*\n💰 এন্ট্রি ফি: {{entryFee}} টাকা\n🎁 পুরস্কার / প্রাইজ পুল: {{prizePool}}\n👥 সর্বোচ্চ খেলোয়াড়: {{maxCapacity}} জন\n📅 শুরুর সময়: {{startTime}}\n\n👉 এখনই T ARENA-তে জয়েন করুন!\n{{liveLink}}',
  playerApproved:
    '✅ *খেলোয়াড় নিশ্চিত হয়েছে — T ARENA*\n\n👤 খেলোয়াড়: {{playerMention}} (*{{playerName}}*)\n🆔 ক্যারম পুল আইডি: `{{playerId}}`\n🏆 টুর্নামেন্ট: *{{tournamentName}}*\n📊 নিশ্চিত খেলোয়াড়: *{{registeredCount}}*',
  paymentPendingAdminDm:
    '💳 *নতুন পেমেন্ট ও রেজিস্ট্রেশন রিকোয়েস্ট — T ARENA*\n\n🏆 টুর্নামেন্ট: *{{tournamentName}}*\n👤 খেলোয়াড়: *{{playerName}}*\n🆔 ক্যারম পুল আইডি: `{{playerId}}`\n📞 যোগাযোগ নম্বর: {{contactNumber}}\n💰 মাধ্যম ও ফি: *{{method}}* · {{amount}} টাকা\n📱 প্রেরকের নম্বর: {{senderNumber}}\n🧾 ট্রানজেকশন আইডি: `{{transactionId}}`\n📝 নোট: {{proofNote}}\n\n👉 অনুগ্রহ করে অ্যাডমিন প্যানেলে গিয়ে যাচাই করে *Accept / Approve* করুন:\n{{adminLink}}',
  lotteryPublished:
    '🎲 *অফিশিয়াল লটারি ম্যাচ তালিকা — T ARENA*\n\n🏆 *{{tournamentName}}* ({{roundLabel}})\n\n{{matchList}}\n\n⏰ নির্ধারিত ম্যাচের ১০ মিনিট আগে প্রস্তুত থাকুন!',
  matchLiveUpdates:
    '🔴 *লাইভ ম্যাচ আপডেট — T ARENA*\n\n🏆 *{{tournamentName}}* ({{roundLabel}})\n⚔️ {{matchTitle}}\n📌 অবস্থা: *{{matchStatus}}*\n🔗 লাইভ ম্যাচ লিংক: {{liveLink}}',
  winnerLoserList:
    '📢 *ম্যাচের ফলাফল যাচাইকৃত — T ARENA*\n\n🏆 *{{tournamentName}}* ({{roundLabel}})\n📊 স্কোর: {{scoreLine}}\n\n*বিজয়ী তালিকা 🏆*\n{{winnerList}}\n\n*বাদ পড়া তালিকা ❌*\n{{eliminatedList}}',
  championAnnouncement:
    '👑 *টুর্নামেন্ট চ্যাম্পিয়ন ঘোষণা — T ARENA*\n\n🏆 টুর্নামেন্ট: *{{tournamentName}}*\n🥇 চ্যাম্পিয়ন: {{championMention}} (*{{championName}}* · `{{championId}}`)\n💰 চ্যাম্পিয়ন পুরস্কার: *{{championPrize}}*\n🥈 রানার-আপ: {{runnerUpMention}} (*{{runnerUpName}}* · {{runnerUpPrize}})\n\nT ARENA ইস্পোর্টসের পক্ষ থেকে প্রাণঢালা অভিনন্দন! 🎉',
};

export function createDefaultWhatsAppConfig(_nowIso = new Date().toISOString()): ServerWhatsAppConfig {
  return {
    botConnected: false,
    connectionMode: 'relay_sandbox',
    pairingStatus: 'idle',
    botName: 'T ARENA Official Bot',
    botPhoneNumber: '+8801700000000',
    adminAlertPhone: '',
    botApiUrl: '',
    botApiKey: '',
    selectedGroupId: '',
    selectedGroupName: '',
    groupAuthorized: false,
    canSendToGroup: false,
    notificationsEnabled: true,
    simulateSendFailure: false,
    events: {
      tournamentCreated: true,
      playerApproved: true,
      paymentPendingAdminDm: true,
      lotteryPublished: true,
      matchLiveUpdates: true,
      winnerLoserList: true,
      championAnnouncement: true,
    },
    templates: { ...DEFAULT_WHATSAPP_TEMPLATES },
    availableGroups: [],
  };
}

export interface DatabaseState {
  adminCredentialHash: string | null;
  users: StoredUser[];
  tournaments: Tournament[];
  registrations: TournamentRegistration[];
  payments: PaymentRecord[];
  lotteryDraws: LotteryDraw[];
  matches: MatchRecord[];
  matchResults: MatchResultLog[];
  winners: WinnerRecord[];
  notifications: AppNotification[];
  settings: AdminSettings;
  whatsappConfig: ServerWhatsAppConfig;
  whatsappMessages: WhatsAppMessageLog[];
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(secret, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function computeRoundLabel(participantCount: number, roundNumber: number): string {
  if (participantCount <= 2) return 'Grand Final';
  if (participantCount <= 4) return 'Semifinal';
  if (participantCount <= 8 && roundNumber > 1) return 'Quarterfinal';
  return `Round ${roundNumber}`;
}

export function sanitizeUser(user: StoredUser): UserProfile {
  const { passwordHash: _ignored, ...profile } = user;
  return profile;
}

function createSeedState(): DatabaseState {
  const now = new Date();
  const isoOffset = (hours: number) => new Date(now.getTime() + hours * 3600 * 1000).toISOString();

  const demoPassHash = hashSecret('DemoPlayer2026!');

  const demoPlayers: StoredUser[] = [
    {
      id: 'usr-rafi',
      username: 'RafiStriker',
      carromPoolId: 'CP-8841209',
      email: 'rafi@carromx.demo',
      contactNumber: '+8801711223344',
      avatarUrl: '/src/assets/images/avatar_player_pro_1795698746480.jpg',
      role: 'player',
      status: 'active',
      wins: 28,
      losses: 6,
      tournamentsPlayed: 9,
      championships: 2,
      achievements: ['Queen Hunter', '10-Match Win Streak', 'Autumn Grand Prix Finalist'],
      isDemo: true,
      createdAt: isoOffset(-720),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-tanvir',
      username: 'TanvirAce',
      carromPoolId: 'CP-5519042',
      email: 'tanvir@carromx.demo',
      contactNumber: '+8801712345601',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 34,
      losses: 5,
      tournamentsPlayed: 11,
      championships: 3,
      achievements: ['Autumn Grand Prix Champion', 'Break Master', 'Zero-Foul Series'],
      isDemo: true,
      createdAt: isoOffset(-960),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-nadia',
      username: 'NadiaQueen',
      carromPoolId: 'CP-6620194',
      email: 'nadia@carromx.demo',
      contactNumber: '+8801812345602',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 24,
      losses: 7,
      tournamentsPlayed: 8,
      championships: 1,
      achievements: ['Precision Finisher', 'Dhaka Open Qualifier'],
      isDemo: true,
      createdAt: isoOffset(-640),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-sajid',
      username: 'SajidPro99',
      carromPoolId: 'CP-7743108',
      email: 'sajid@carromx.demo',
      contactNumber: '+8801912345603',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 21,
      losses: 8,
      tournamentsPlayed: 8,
      championships: 1,
      achievements: ['Clutch Corner', 'Masters Contender'],
      isDemo: true,
      createdAt: isoOffset(-500),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-farhan',
      username: 'FarhanX',
      carromPoolId: 'CP-3398120',
      email: 'farhan@carromx.demo',
      contactNumber: '+8801612345604',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 18,
      losses: 9,
      tournamentsPlayed: 7,
      championships: 0,
      achievements: ['Fastest Break'],
      isDemo: true,
      createdAt: isoOffset(-480),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-mahmud',
      username: 'MahmudKing',
      carromPoolId: 'CP-4410293',
      email: 'mahmud@carromx.demo',
      contactNumber: '+8801712345605',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 16,
      losses: 10,
      tournamentsPlayed: 6,
      championships: 0,
      achievements: ['Semifinalist'],
      isDemo: true,
      createdAt: isoOffset(-420),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-arafat',
      username: 'ArafatSpin',
      carromPoolId: 'CP-9920145',
      email: 'arafat@carromx.demo',
      contactNumber: '+8801812345606',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 14,
      losses: 8,
      tournamentsPlayed: 5,
      championships: 0,
      achievements: ['Clean Sweep'],
      isDemo: true,
      createdAt: isoOffset(-360),
      passwordHash: demoPassHash,
    },
    {
      id: 'usr-imran',
      username: 'ImranPocket',
      carromPoolId: 'CP-1104982',
      email: 'imran@carromx.demo',
      contactNumber: '+8801912345607',
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 12,
      losses: 9,
      tournamentsPlayed: 5,
      championships: 0,
      achievements: ['Debut Qualifier'],
      isDemo: true,
      createdAt: isoOffset(-310),
      passwordHash: demoPassHash,
    },
  ];

  // Additional roster players for 16-slot open tournament
  const extraPlayers: Array<{ id: string; username: string; carromPoolId: string; phone: string }> = [
    { id: 'usr-shuvo', username: 'ShuvoBlade', carromPoolId: 'CP-2041189', phone: '+8801712345608' },
    { id: 'usr-kawsar', username: 'KawsarShot', carromPoolId: 'CP-2094412', phone: '+8801712345609' },
    { id: 'usr-mehedi', username: 'MehediFX', carromPoolId: 'CP-3120984', phone: '+8801812345610' },
    { id: 'usr-hasan', username: 'HasanStrike', carromPoolId: 'CP-4198201', phone: '+8801912345611' },
    { id: 'usr-tariq', username: 'TariqBoard', carromPoolId: 'CP-5291043', phone: '+8801612345612' },
    { id: 'usr-sohel', username: 'SohelViper', carromPoolId: 'CP-6319022', phone: '+8801712345613' },
    { id: 'usr-zihad', username: 'ZihadElite', carromPoolId: 'CP-7410298', phone: '+8801812345614' },
    { id: 'usr-nabil', username: 'NabilDisc', carromPoolId: 'CP-8519204', phone: '+8801912345615' },
  ];

  for (const ep of extraPlayers) {
    demoPlayers.push({
      id: ep.id,
      username: ep.username,
      carromPoolId: ep.carromPoolId,
      email: `${ep.username.toLowerCase()}@carromx.demo`,
      contactNumber: ep.phone,
      avatarUrl: '',
      role: 'player',
      status: 'active',
      wins: 9,
      losses: 6,
      tournamentsPlayed: 3,
      championships: 0,
      achievements: ['Verified Competitor'],
      isDemo: true,
      createdAt: isoOffset(-240),
      passwordHash: demoPassHash,
    });
  }

  const tournaments: Tournament[] = [
    {
      id: 'trn-dhaka-open',
      title: 'Dhaka Emerald Open 2026',
      description:
        'Flagship 16-player single-elimination Carrom Pool championship. Verified bKash/Nagad entry, server-side lottery bracket, and live referee verification.',
      bannerUrl: '/src/assets/images/tournament_banner_championship_1795698746532.jpg',
      entryFee: 250,
      prizePool: 3500,
      maxCapacity: 16,
      registrationStart: isoOffset(-72),
      registrationDeadline: isoOffset(18),
      tournamentDate: isoOffset(24),
      matchFormat: 'Best of 3 Boards · Classic Carrom Pool',
      rules: [
        'Official Carrom Pool Classic Mode, 29-point or 3-board format.',
        'Players must join the match room within 10 minutes of scheduled time.',
        'Screenshot of final score screen is mandatory for match verification.',
        'Only Admin-approved payments enter the verified lottery draw.',
        'Disconnections after break count as board forfeit unless mutually replayed.',
      ],
      paymentInstructions:
        'Send 250 BDT via bKash Send Money or Nagad to the official number below. Enter your exact Transaction ID and sender number.',
      status: 'Open',
      currentRound: 1,
      featured: true,
      isDemo: true,
      createdAt: isoOffset(-96),
    },
    {
      id: 'trn-masters-live',
      title: 'T ARENA Masters Series',
      description:
        '8-player invitational knockout currently in live bracket play. Round 1 has concluded and advancing winners are queued for the Semifinal lottery draw.',
      bannerUrl: '/src/assets/images/tournament_banner_masters_1795698778513.jpg',
      entryFee: 500,
      prizePool: 3600,
      maxCapacity: 8,
      registrationStart: isoOffset(-168),
      registrationDeadline: isoOffset(-12),
      tournamentDate: isoOffset(-2),
      matchFormat: 'Best of 5 Boards · Freestyle Pro',
      rules: [
        'Pro Freestyle rules — Queen + Cover mandatory.',
        'No foul tolerance exploits; referee decision is final.',
        'Advancing round pairs are drawn exclusively by Admin server lottery.',
      ],
      paymentInstructions:
        'Send 500 BDT via bKash or Nagad and submit the verified TrxID.',
      status: 'Live',
      currentRound: 2,
      featured: false,
      isDemo: true,
      createdAt: isoOffset(-180),
    },
    {
      id: 'trn-weekend-blitz',
      title: 'Weekend Blitz Cup',
      description:
        'Fast-paced 32-player weekend bracket built for rapid single-board knockouts. Open for new player entries.',
      bannerUrl: '/src/assets/images/tournament_banner_blitz_1795698749059.jpg',
      entryFee: 150,
      prizePool: 4000,
      maxCapacity: 32,
      registrationStart: isoOffset(-24),
      registrationDeadline: isoOffset(72),
      tournamentDate: isoOffset(80),
      matchFormat: 'Single Board 25 Pts · Rapid Knockout',
      rules: [
        'Single high-stakes 25-point board per round.',
        'Grand Final played as Best of 3 Boards.',
        'Duplicate Carrom Pool IDs are automatically blocked.',
      ],
      paymentInstructions:
        'Send 150 BDT via bKash or Nagad Send Money. Keep your TrxID handy.',
      status: 'Open',
      currentRound: 1,
      featured: false,
      isDemo: true,
      createdAt: isoOffset(-30),
    },
    {
      id: 'trn-autumn-prix',
      title: 'Autumn Grand Prix 2026',
      description:
        'Completed 8-player championship series showcasing full bracket verification from Round 1 through Grand Final.',
      bannerUrl: '/src/assets/images/tournament_banner_championship_1795698746532.jpg',
      entryFee: 300,
      prizePool: 2200,
      maxCapacity: 8,
      registrationStart: isoOffset(-360),
      registrationDeadline: isoOffset(-260),
      tournamentDate: isoOffset(-240),
      matchFormat: 'Best of 3 Boards · Classic Carrom Pool',
      rules: ['Standard T ARENA Championship Rules apply.'],
      paymentInstructions: 'Registration closed.',
      status: 'Completed',
      currentRound: 3,
      featured: false,
      isDemo: true,
      createdAt: isoOffset(-380),
    },
  ];

  const registrations: TournamentRegistration[] = [];
  const payments: PaymentRecord[] = [];

  // Populate Dhaka Emerald Open: 14 Confirmed + 2 Pending = 16 total (so Admin can approve the 2 pending to reach 16/16!)
  demoPlayers.slice(0, 14).forEach((p, idx) => {
    const regId = `reg-dhaka-${idx + 1}`;
    registrations.push({
      id: regId,
      tournamentId: 'trn-dhaka-open',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      status: 'Confirmed',
      seedNumber: idx + 1,
      createdAt: isoOffset(-48 + idx),
    });
    payments.push({
      id: `pay-dhaka-${idx + 1}`,
      registrationId: regId,
      tournamentId: 'trn-dhaka-open',
      tournamentTitle: 'Dhaka Emerald Open 2026',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      method: idx % 2 === 0 ? 'bKash' : 'Nagad',
      amount: 250,
      transactionId: `CX9A82${100 + idx}`,
      senderNumber: p.contactNumber,
      status: 'Approved',
      reviewedAt: isoOffset(-40 + idx),
      createdAt: isoOffset(-48 + idx),
    });
  });

  // 2 Pending payments on Dhaka Emerald Open
  demoPlayers.slice(14, 16).forEach((p, idx) => {
    const regId = `reg-dhaka-p-${idx + 1}`;
    registrations.push({
      id: regId,
      tournamentId: 'trn-dhaka-open',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      status: 'Pending',
      createdAt: isoOffset(-4 + idx),
    });
    payments.push({
      id: `pay-dhaka-p-${idx + 1}`,
      registrationId: regId,
      tournamentId: 'trn-dhaka-open',
      tournamentTitle: 'Dhaka Emerald Open 2026',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      method: idx === 0 ? 'bKash' : 'Nagad',
      amount: 250,
      transactionId: `TRX77291${idx + 4}`,
      senderNumber: p.contactNumber,
      proofNote: 'Sent from personal wallet',
      status: 'Pending',
      createdAt: isoOffset(-4 + idx),
    });
  });

  // Populate Masters Series (Live, 8 players, Round 1 complete: 4 winners, 4 eliminated)
  const mastersPlayers = demoPlayers.slice(0, 8);
  mastersPlayers.forEach((p, idx) => {
    const isWinnerR1 = idx % 2 === 0; // 0, 2, 4, 6 won Round 1
    const regId = `reg-masters-${idx + 1}`;
    registrations.push({
      id: regId,
      tournamentId: 'trn-masters-live',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      status: isWinnerR1 ? 'Confirmed' : 'Eliminated',
      eliminatedInRound: isWinnerR1 ? undefined : 1,
      seedNumber: idx + 1,
      createdAt: isoOffset(-120 + idx),
    });
    payments.push({
      id: `pay-masters-${idx + 1}`,
      registrationId: regId,
      tournamentId: 'trn-masters-live',
      tournamentTitle: 'CARROM X Masters Series',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      method: idx % 2 === 0 ? 'bKash' : 'Nagad',
      amount: 500,
      transactionId: `MS500X${200 + idx}`,
      senderNumber: p.contactNumber,
      status: 'Approved',
      reviewedAt: isoOffset(-100 + idx),
      createdAt: isoOffset(-120 + idx),
    });
  });

  const mastersDrawR1Pairs: LotteryPair[] = [
    {
      matchNumber: 1,
      player1RegistrationId: 'reg-masters-1',
      player1Username: mastersPlayers[0].username,
      player1CarromId: mastersPlayers[0].carromPoolId,
      player2RegistrationId: 'reg-masters-2',
      player2Username: mastersPlayers[1].username,
      player2CarromId: mastersPlayers[1].carromPoolId,
      isBye: false,
    },
    {
      matchNumber: 2,
      player1RegistrationId: 'reg-masters-3',
      player1Username: mastersPlayers[2].username,
      player1CarromId: mastersPlayers[2].carromPoolId,
      player2RegistrationId: 'reg-masters-4',
      player2Username: mastersPlayers[3].username,
      player2CarromId: mastersPlayers[3].carromPoolId,
      isBye: false,
    },
    {
      matchNumber: 3,
      player1RegistrationId: 'reg-masters-5',
      player1Username: mastersPlayers[4].username,
      player1CarromId: mastersPlayers[4].carromPoolId,
      player2RegistrationId: 'reg-masters-6',
      player2Username: mastersPlayers[5].username,
      player2CarromId: mastersPlayers[5].carromPoolId,
      isBye: false,
    },
    {
      matchNumber: 4,
      player1RegistrationId: 'reg-masters-7',
      player1Username: mastersPlayers[6].username,
      carromId: undefined as never,
      player1CarromId: mastersPlayers[6].carromPoolId,
      player2RegistrationId: 'reg-masters-8',
      player2Username: mastersPlayers[7].username,
      player2CarromId: mastersPlayers[7].carromPoolId,
      isBye: false,
    } as LotteryPair,
  ];

  // Clean property typo above cleanly
  delete (mastersDrawR1Pairs[3] as unknown as Record<string, unknown>).carromId;

  const lotteryDraws: LotteryDraw[] = [
    {
      id: 'draw-masters-r1',
      tournamentId: 'trn-masters-live',
      roundNumber: 1,
      roundLabel: 'Round 1',
      participantCount: 8,
      drawSeedHash: crypto.createHash('sha256').update('masters-r1-demo').digest('hex').slice(0, 16),
      pairs: mastersDrawR1Pairs,
      published: true,
      publishedAt: isoOffset(-6),
      createdAt: isoOffset(-6),
    },
  ];

  const matches: MatchRecord[] = mastersDrawR1Pairs.map((pair, idx) => ({
    id: `m-masters-r1-${idx + 1}`,
    tournamentId: 'trn-masters-live',
    tournamentTitle: 'CARROM X Masters Series',
    lotteryDrawId: 'draw-masters-r1',
    roundNumber: 1,
    roundLabel: 'Round 1',
    matchNumber: pair.matchNumber,
    player1RegistrationId: pair.player1RegistrationId,
    player1Username: pair.player1Username,
    player1CarromId: pair.player1CarromId,
    player2RegistrationId: pair.player2RegistrationId,
    player2Username: pair.player2Username,
    player2CarromId: pair.player2CarromId,
    isBye: false,
    scheduledTime: isoOffset(-4 + idx * 0.5),
    status: 'Completed',
    player1Score: 3,
    player2Score: idx % 2 === 0 ? 1 : 2,
    winnerRegistrationId: pair.player1RegistrationId,
    winnerUsername: pair.player1Username,
    updatedAt: isoOffset(-2),
  }));

  // Weekend Blitz Cup: 4 confirmed players (excluding Rafi so Rafi can join it live!)
  demoPlayers.slice(2, 6).forEach((p, idx) => {
    const regId = `reg-blitz-${idx + 1}`;
    registrations.push({
      id: regId,
      tournamentId: 'trn-weekend-blitz',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      status: 'Confirmed',
      seedNumber: idx + 1,
      createdAt: isoOffset(-10 + idx),
    });
    payments.push({
      id: `pay-blitz-${idx + 1}`,
      registrationId: regId,
      tournamentId: 'trn-weekend-blitz',
      tournamentTitle: 'Weekend Blitz Cup',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      method: 'bKash',
      amount: 150,
      transactionId: `BLZ150${idx + 11}`,
      senderNumber: p.contactNumber,
      status: 'Approved',
      reviewedAt: isoOffset(-8 + idx),
      createdAt: isoOffset(-10 + idx),
    });
  });

  // Autumn Grand Prix (Completed 8-player bracket)
  const autumnPlayers = demoPlayers.slice(0, 8);
  autumnPlayers.forEach((p, idx) => {
    const regId = `reg-autumn-${idx + 1}`;
    const isChamp = p.id === 'usr-tanvir';
    registrations.push({
      id: regId,
      tournamentId: 'trn-autumn-prix',
      userId: p.id,
      carromUsername: p.username,
      carromPlayerId: p.carromPoolId,
      contactNumber: p.contactNumber,
      status: isChamp ? 'Champion' : 'Eliminated',
      eliminatedInRound: isChamp ? undefined : p.id === 'usr-rafi' ? 3 : idx < 4 ? 2 : 1,
      seedNumber: idx + 1,
      createdAt: isoOffset(-280 + idx),
    });
  });

  // Autumn Grand Prix matches (R1 -> Semis -> Final)
  const autumnMatches: MatchRecord[] = [
    {
      id: 'm-aut-r1-1',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 1,
      roundLabel: 'Round 1',
      matchNumber: 1,
      player1RegistrationId: 'reg-autumn-1',
      player1Username: autumnPlayers[0].username,
      player1CarromId: autumnPlayers[0].carromPoolId,
      player2RegistrationId: 'reg-autumn-5',
      player2Username: autumnPlayers[4].username,
      player2CarromId: autumnPlayers[4].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-240),
      status: 'Completed',
      player1Score: 2,
      player2Score: 0,
      winnerRegistrationId: 'reg-autumn-1',
      winnerUsername: autumnPlayers[0].username,
      updatedAt: isoOffset(-239),
    },
    {
      id: 'm-aut-r1-2',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 1,
      roundLabel: 'Round 1',
      matchNumber: 2,
      player1RegistrationId: 'reg-autumn-3',
      player1Username: autumnPlayers[2].username,
      player1CarromId: autumnPlayers[2].carromPoolId,
      player2RegistrationId: 'reg-autumn-6',
      player2Username: autumnPlayers[5].username,
      player2CarromId: autumnPlayers[5].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-240),
      status: 'Completed',
      player1Score: 2,
      player2Score: 1,
      winnerRegistrationId: 'reg-autumn-3',
      winnerUsername: autumnPlayers[2].username,
      updatedAt: isoOffset(-239),
    },
    {
      id: 'm-aut-r1-3',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 1,
      roundLabel: 'Round 1',
      matchNumber: 3,
      player1RegistrationId: 'reg-autumn-2',
      player1Username: autumnPlayers[1].username,
      player1CarromId: autumnPlayers[1].carromPoolId,
      player2RegistrationId: 'reg-autumn-7',
      player2Username: autumnPlayers[6].username,
      player2CarromId: autumnPlayers[6].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-240),
      status: 'Completed',
      player1Score: 2,
      player2Score: 0,
      winnerRegistrationId: 'reg-autumn-2',
      winnerUsername: autumnPlayers[1].username,
      updatedAt: isoOffset(-239),
    },
    {
      id: 'm-aut-r1-4',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 1,
      roundLabel: 'Round 1',
      matchNumber: 4,
      player1RegistrationId: 'reg-autumn-4',
      player1Username: autumnPlayers[3].username,
      player1CarromId: autumnPlayers[3].carromPoolId,
      player2RegistrationId: 'reg-autumn-8',
      player2Username: autumnPlayers[7].username,
      player2CarromId: autumnPlayers[7].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-240),
      status: 'Completed',
      player1Score: 2,
      player2Score: 1,
      winnerRegistrationId: 'reg-autumn-4',
      winnerUsername: autumnPlayers[3].username,
      updatedAt: isoOffset(-239),
    },
    {
      id: 'm-aut-r2-1',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 2,
      roundLabel: 'Semifinal',
      matchNumber: 1,
      player1RegistrationId: 'reg-autumn-1',
      player1Username: autumnPlayers[0].username,
      player1CarromId: autumnPlayers[0].carromPoolId,
      player2RegistrationId: 'reg-autumn-3',
      player2Username: autumnPlayers[2].username,
      player2CarromId: autumnPlayers[2].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-236),
      status: 'Completed',
      player1Score: 2,
      player2Score: 1,
      winnerRegistrationId: 'reg-autumn-1',
      winnerUsername: autumnPlayers[0].username,
      updatedAt: isoOffset(-235),
    },
    {
      id: 'm-aut-r2-2',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 2,
      roundLabel: 'Semifinal',
      matchNumber: 2,
      player1RegistrationId: 'reg-autumn-2',
      player1Username: autumnPlayers[1].username,
      player1CarromId: autumnPlayers[1].carromPoolId,
      player2RegistrationId: 'reg-autumn-4',
      player2Username: autumnPlayers[3].username,
      player2CarromId: autumnPlayers[3].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-236),
      status: 'Completed',
      player1Score: 2,
      player2Score: 0,
      winnerRegistrationId: 'reg-autumn-2',
      winnerUsername: autumnPlayers[1].username,
      updatedAt: isoOffset(-235),
    },
    {
      id: 'm-aut-r3-1',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      roundNumber: 3,
      roundLabel: 'Grand Final',
      matchNumber: 1,
      player1RegistrationId: 'reg-autumn-2',
      player1Username: autumnPlayers[1].username,
      player1CarromId: autumnPlayers[1].carromPoolId,
      player2RegistrationId: 'reg-autumn-1',
      player2Username: autumnPlayers[0].username,
      player2CarromId: autumnPlayers[0].carromPoolId,
      isBye: false,
      scheduledTime: isoOffset(-232),
      status: 'Completed',
      player1Score: 3,
      player2Score: 2,
      winnerRegistrationId: 'reg-autumn-2',
      winnerUsername: autumnPlayers[1].username,
      updatedAt: isoOffset(-230),
    },
  ];

  matches.push(...autumnMatches);

  const winners: WinnerRecord[] = [
    {
      id: 'win-aut-1',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      registrationId: 'reg-autumn-2',
      userId: 'usr-tanvir',
      username: 'TanvirAce',
      carromPlayerId: 'CP-5519042',
      placement: 'Champion',
      prizeAmount: 1600,
      payoutStatus: 'Distributed',
      payoutReference: 'BK-OUT-99201',
      awardedAt: isoOffset(-230),
    },
    {
      id: 'win-aut-2',
      tournamentId: 'trn-autumn-prix',
      tournamentTitle: 'Autumn Grand Prix 2026',
      registrationId: 'reg-autumn-1',
      userId: 'usr-rafi',
      username: 'RafiStriker',
      carromPlayerId: 'CP-8841209',
      avatarUrl: '/src/assets/images/avatar_player_pro_1795698746480.jpg',
      placement: 'Runner-Up',
      prizeAmount: 600,
      payoutStatus: 'Distributed',
      payoutReference: 'BK-OUT-99202',
      awardedAt: isoOffset(-230),
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'not-1',
      carromPlayerId: 'CP-8841209',
      title: 'মাস্টার্স সিরিজ: সেমিফাইনাল নিশ্চিত',
      message: 'আপনি রাউন্ড ১-এ TanvirAce-কে ৩-১ ব্যবধানে হারিয়েছেন। অ্যাডমিনের সেমিফাইনাল লটারি ড্র-এর জন্য অপেক্ষা করুন।',
      category: 'match',
      read: false,
      createdAt: isoOffset(-2),
    },
    {
      id: 'not-2',
      carromPlayerId: 'CP-8841209',
      title: 'ঢাকা এমারেল্ড ওপেন স্লট নিশ্চিত হয়েছে',
      message: 'আপনার বিকাশ পেমেন্ট CX9A82100 অ্যাডমিন কর্তৃক অনুমোদিত হয়েছে। সিড #১ বরাদ্দ করা হয়েছে।',
      category: 'payment',
      read: false,
      createdAt: isoOffset(-40),
    },
  ];

  const settings: AdminSettings = {
    bkashNumber: '01700-900112',
    nagadNumber: '01800-900112',
    defaultPaymentInstructions:
      'Send exact entry fee via bKash Send Money or Nagad Send Money. Include your Carrom Pool ID in reference and submit the exact Transaction ID.',
    currencySymbol: 'BDT',
    tournamentRulesNote:
      'Fair play strictly enforced. Match disputes require unedited end-of-game screenshots.',
    adminWhatsappNumber: '',
  };

  return {
    adminCredentialHash: null,
    users: demoPlayers,
    tournaments,
    registrations,
    payments,
    lotteryDraws,
    matches,
    matchResults: [],
    winners,
    notifications,
    settings,
    whatsappConfig: createDefaultWhatsAppConfig(now.toISOString()),
    whatsappMessages: [],
  };
}

class CarromStore {
  private state: DatabaseState;

  constructor() {
    this.state = this.load();
  }

  private load(): DatabaseState {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<DatabaseState>;
        if (parsed && Array.isArray(parsed.tournaments) && Array.isArray(parsed.users)) {
          if (!parsed.whatsappConfig) {
            parsed.whatsappConfig = createDefaultWhatsAppConfig();
          } else {
            const tpl = parsed.whatsappConfig.templates;
            if (!tpl || tpl.tournamentCreated?.includes('NEW TOURNAMENT LIVE — CARROM X')) {
              parsed.whatsappConfig.templates = { ...DEFAULT_WHATSAPP_TEMPLATES };
            } else {
              if (tpl.tournamentCreated?.includes('🎁 প্রাইজ পুল: {{prizePool}} টাকা')) {
                tpl.tournamentCreated = DEFAULT_WHATSAPP_TEMPLATES.tournamentCreated;
              }
              if (tpl.championAnnouncement?.includes('💰 চ্যাম্পিয়ন পুরস্কার: *{{championPrize}} টাকা*')) {
                tpl.championAnnouncement = DEFAULT_WHATSAPP_TEMPLATES.championAnnouncement;
              }
              if (tpl.lotteryPublished?.includes('OFFICIAL LOTTERY MATCH LIST — CARROM X')) {
                parsed.whatsappConfig.templates = {
                  ...DEFAULT_WHATSAPP_TEMPLATES,
                  ...tpl,
                  playerApproved: tpl.playerApproved?.includes('PLAYER CONFIRMED — CARROM X')
                    ? DEFAULT_WHATSAPP_TEMPLATES.playerApproved
                    : tpl.playerApproved,
                  lotteryPublished: DEFAULT_WHATSAPP_TEMPLATES.lotteryPublished,
                  matchLiveUpdates: tpl.matchLiveUpdates?.includes('LIVE MATCH UPDATE — CARROM X')
                    ? DEFAULT_WHATSAPP_TEMPLATES.matchLiveUpdates
                    : tpl.matchLiveUpdates,
                  winnerLoserList: tpl.winnerLoserList?.includes('MATCH RESULT VERIFIED — CARROM X')
                    ? DEFAULT_WHATSAPP_TEMPLATES.winnerLoserList
                    : tpl.winnerLoserList,
                };
              }
            }
            if (!parsed.whatsappConfig.events) {
              parsed.whatsappConfig.events = createDefaultWhatsAppConfig().events;
            } else if (typeof parsed.whatsappConfig.events.paymentPendingAdminDm !== 'boolean') {
              parsed.whatsappConfig.events.paymentPendingAdminDm = true;
            }
            if (
              parsed.whatsappConfig.templates &&
              !parsed.whatsappConfig.templates.paymentPendingAdminDm
            ) {
              parsed.whatsappConfig.templates.paymentPendingAdminDm =
                DEFAULT_WHATSAPP_TEMPLATES.paymentPendingAdminDm;
            }
            if (typeof parsed.whatsappConfig.adminAlertPhone !== 'string') {
              parsed.whatsappConfig.adminAlertPhone = parsed.settings?.adminWhatsappNumber || '';
            }
          }
          if (!Array.isArray(parsed.whatsappMessages)) {
            parsed.whatsappMessages = [];
          }
          return parsed as DatabaseState;
        }
      }
    } catch {
      // Fallback to fresh seed if corrupted
    }
    const seed = createSeedState();
    this.saveState(seed);
    return seed;
  }

  private saveState(nextState: DatabaseState) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(nextState, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  public getState(): DatabaseState {
    return this.state;
  }

  public persist() {
    this.saveState(this.state);
  }

  public replaceState(nextState: Partial<DatabaseState>) {
    const seed = createSeedState();
    const mergedWa = {
      ...createDefaultWhatsAppConfig(),
      ...(nextState.whatsappConfig || {}),
      events: {
        ...createDefaultWhatsAppConfig().events,
        ...(nextState.whatsappConfig?.events || {}),
      },
      templates: {
        ...DEFAULT_WHATSAPP_TEMPLATES,
        ...(nextState.whatsappConfig?.templates || {}),
      },
      availableGroups: Array.isArray(nextState.whatsappConfig?.availableGroups)
        ? nextState.whatsappConfig.availableGroups
        : [],
    };
    this.state = {
      adminCredentialHash:
        nextState.adminCredentialHash !== undefined
          ? nextState.adminCredentialHash
          : this.state.adminCredentialHash,
      users: Array.isArray(nextState.users) ? nextState.users : seed.users,
      tournaments: Array.isArray(nextState.tournaments) ? nextState.tournaments : seed.tournaments,
      registrations: Array.isArray(nextState.registrations)
        ? nextState.registrations
        : seed.registrations,
      payments: Array.isArray(nextState.payments) ? nextState.payments : seed.payments,
      lotteryDraws: Array.isArray(nextState.lotteryDraws)
        ? nextState.lotteryDraws
        : seed.lotteryDraws,
      matches: Array.isArray(nextState.matches) ? nextState.matches : seed.matches,
      matchResults: Array.isArray(nextState.matchResults)
        ? nextState.matchResults
        : seed.matchResults,
      winners: Array.isArray(nextState.winners) ? nextState.winners : seed.winners,
      notifications: Array.isArray(nextState.notifications)
        ? nextState.notifications
        : seed.notifications,
      settings: {
        ...seed.settings,
        ...(nextState.settings || {}),
      },
      whatsappConfig: mergedWa,
      whatsappMessages: Array.isArray(nextState.whatsappMessages)
        ? nextState.whatsappMessages
        : [],
    };
    this.saveState(this.state);
  }

  /**
   * Cryptographically secure server-side Fisher-Yates shuffle using crypto.randomInt.
   * Ensures zero duplicate players and zero browser-side predictability.
   */
  public generateServerLottery(
    tournamentId: string,
    allowIncompleteOrByes: boolean
  ): { draw?: LotteryDraw; error?: string; code?: number } {
    const tournament = this.state.tournaments.find((t) => t.id === tournamentId);
    if (!tournament) return { error: 'Tournament not found', code: 404 };

    // Prevent drawing if an unpublished or active incomplete round already exists
    const roundNumber = tournament.currentRound || 1;
    const existingRoundMatches = this.state.matches.filter(
      (m) => m.tournamentId === tournamentId && m.roundNumber === roundNumber
    );
    if (existingRoundMatches.length > 0) {
      const unfinished = existingRoundMatches.some((m) => m.status !== 'Completed');
      if (unfinished) {
        return {
          error: `Round ${roundNumber} still has unconfirmed matches. Verify all match results before starting the next lottery.`,
          code: 409,
        };
      }
      return {
        error: `Round ${roundNumber} matches already exist. Advance round or verify remaining matches.`,
        code: 409,
      };
    }

    // Eligible players: Confirmed status ONLY (never Pending, Rejected, or Eliminated)
    const eligible = this.state.registrations.filter(
      (r) => r.tournamentId === tournamentId && r.status === 'Confirmed'
    );

    if (eligible.length < 2) {
      return {
        error: `At least 2 confirmed players are required for a lottery draw (currently ${eligible.length}).`,
        code: 400,
      };
    }

    if (roundNumber === 1 && eligible.length < tournament.maxCapacity && !allowIncompleteOrByes) {
      return {
        error: `Tournament capacity is ${tournament.maxCapacity}, but only ${eligible.length} players are approved. Fill capacity or confirm a Bye/Partial draw.`,
        code: 409,
      };
    }

    // Deduplicate by registration ID & Carrom Player ID
    const seenIds = new Set<string>();
    const uniqueEligible = eligible.filter((r) => {
      if (seenIds.has(r.id) || seenIds.has(r.carromPlayerId)) return false;
      seenIds.add(r.id);
      seenIds.add(r.carromPlayerId);
      return true;
    });

    // Server-side CSPRNG Fisher-Yates shuffle
    const shuffled = [...uniqueEligible];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }

    const pairs: LotteryPair[] = [];
    let matchCounter = 1;
    for (let i = 0; i < shuffled.length; i += 2) {
      const p1 = shuffled[i];
      const p2 = shuffled[i + 1] ?? null;
      pairs.push({
        matchNumber: matchCounter++,
        player1RegistrationId: p1.id,
        player1Username: p1.carromUsername,
        player1CarromId: p1.carromPlayerId,
        player2RegistrationId: p2 ? p2.id : null,
        player2Username: p2 ? p2.carromUsername : null,
        player2CarromId: p2 ? p2.carromPlayerId : null,
        isBye: !p2,
      });
    }

    const roundLabel = computeRoundLabel(shuffled.length, roundNumber);
    const seedMaterial = `${tournamentId}:${roundNumber}:${Date.now()}:${crypto.randomBytes(16).toString('hex')}`;
    const drawSeedHash = crypto.createHash('sha256').update(seedMaterial).digest('hex').slice(0, 16);

    // Replace any unpublished draft draw for the same round
    this.state.lotteryDraws = this.state.lotteryDraws.filter(
      (d) => !(d.tournamentId === tournamentId && d.roundNumber === roundNumber && !d.published)
    );

    const draw: LotteryDraw = {
      id: `draw-${crypto.randomUUID().slice(0, 8)}`,
      tournamentId,
      roundNumber,
      roundLabel,
      participantCount: shuffled.length,
      drawSeedHash,
      pairs,
      published: false,
      createdAt: new Date().toISOString(),
    };

    this.state.lotteryDraws.push(draw);
    this.persist();
    return { draw };
  }
}

export const store = new CarromStore();
