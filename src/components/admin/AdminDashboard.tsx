import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  CreditCard,
  Dices,
  Edit3,
  Gavel,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  Settings,
  ShieldAlert,
  Swords,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  api,
  formatCurrency,
  formatDateTime,
  formatTournamentPrizeSummary,
  formatWinnerPrize,
} from '../../lib/api';
import {
  formatNum,
  translateMatchStatus,
  translatePaymentMethod,
  translatePaymentStatus,
  translatePayoutStatus,
  translateRoundLabel,
  translateTournamentStatus,
  translateTournamentTitleById,
  translations,
  type Lang,
} from '../../lib/i18n';
import type {
  AdminDashboardData,
  MatchRecord,
  PaymentRecord,
  PrizeMode,
  Tournament,
  TournamentPrizeTier,
} from '../../types/tournament';
import { MatchStatusLabel } from '../player/BracketView';
import { TournamentStatusText } from '../player/TournamentCard';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { BackupRestoreCard } from './BackupRestoreCard';
import { LotteryControlPanel } from './LotteryControlPanel';
import { WhatsAppBotPanel } from './WhatsAppBotPanel';

export type AdminSection =
  | 'overview'
  | 'create'
  | 'tournaments'
  | 'players'
  | 'payments'
  | 'lottery'
  | 'matches'
  | 'results'
  | 'prizes'
  | 'whatsapp'
  | 'backup'
  | 'settings';

interface AdminDashboardProps {
  lang?: Lang;
  standalone?: boolean;
  initialSection?: AdminSection;
  onExit: () => void;
  onLogout: () => void;
  onSuccess: (title: string, message?: string) => void;
  onError: (title: string, message?: string) => void;
  onPublicDataChanged: () => Promise<void>;
}

const DEFAULT_BANNER_URL = '/src/assets/images/tournament_banner_championship_1795698746532.jpg';

const PRIZE_ITEM_PRESETS = [
  'NORMAL PAS STIK',
  'NORMAL PAS trails',
  'NORMAL PAS',
  'CARROM PASS',
  'LEGENDARY STRIKER',
  'VIP PASS + COINS',
];

function createDefaultPrizeTiers(count: 2 | 3 = 3): TournamentPrizeTier[] {
  const base: TournamentPrizeTier[] = [
    { rank: 1, rewardText: 'NORMAL PAS STIK', cashAmount: 0 },
    { rank: 2, rewardText: 'NORMAL PAS trails', cashAmount: 0 },
    { rank: 3, rewardText: 'NORMAL PAS', cashAmount: 0 },
  ];
  return base.slice(0, count);
}

function normalizeEditorTiers(
  existing: TournamentPrizeTier[] | undefined,
  winnerCount: 2 | 3
): TournamentPrizeTier[] {
  const defaults = createDefaultPrizeTiers(3);
  const list: TournamentPrizeTier[] = [];
  for (let i = 0; i < winnerCount; i++) {
    const rank = (i + 1) as 1 | 2 | 3;
    const found = existing?.find((tier) => tier.rank === rank);
    list.push({
      rank,
      rewardText: found?.rewardText ?? defaults[i].rewardText,
      cashAmount: typeof found?.cashAmount === 'number' ? found.cashAmount : 0,
    });
  }
  return list;
}

function toLocalDateTimeInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 24 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminDashboard({
  lang = 'en',
  standalone = false,
  initialSection = 'overview',
  onExit,
  onLogout,
  onSuccess,
  onError,
  onPublicDataChanged,
}: AdminDashboardProps) {
  const t = translations[lang];
  const [section, setSection] = useState<AdminSection>(initialSection);
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  // Create Tournament state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [bannerUrl, setBannerUrl] = useState(DEFAULT_BANNER_URL);
  const [entryFee, setEntryFee] = useState(200);
  const [prizePool, setPrizePool] = useState(3000);
  const [prizeMode, setPrizeMode] = useState<PrizeMode>('cash');
  const [winnerCount, setWinnerCount] = useState<2 | 3>(2);
  const [prizeTiers, setPrizeTiers] = useState<TournamentPrizeTier[]>(createDefaultPrizeTiers(3));
  const [capacityPreset, setCapacityPreset] = useState<string>('16');
  const [customCapacity, setCustomCapacity] = useState(24);
  const [regStart, setRegStart] = useState(toLocalDateTimeInput(new Date().toISOString()));
  const [regDeadline, setRegDeadline] = useState(
    toLocalDateTimeInput(new Date(Date.now() + 48 * 3600 * 1000).toISOString())
  );
  const [tournamentDate, setTournamentDate] = useState(
    toLocalDateTimeInput(new Date(Date.now() + 54 * 3600 * 1000).toISOString())
  );
  const [matchFormat, setMatchFormat] = useState('Best of 3 Boards · Classic Carrom Pool');
  const [rulesText, setRulesText] = useState(
    'Official Carrom Pool Classic Mode.\nScreenshot verification required after each match.\nOnly Admin-approved payments enter the lottery.'
  );
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [featured, setFeatured] = useState(false);
  const [publishNow, setPublishNow] = useState(true);
  const [creating, setCreating] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingEditBanner, setUploadingEditBanner] = useState(false);

  // Edit Tournament Modal
  const [editingTournament, setEditingTournament] = useState<Tournament | null>(null);

  // Confirm Dialogs
  const [deleteTarget, setDeleteTarget] = useState<Tournament | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Tournament | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PaymentRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('Transaction ID not found in statement.');

  // Filters
  const [paymentFilter, setPaymentFilter] = useState<'Pending' | 'Approved' | 'Rejected' | 'All'>('Pending');
  const [matchTournamentFilter, setMatchTournamentFilter] = useState<string>('all');
  const [matchStatusFilter, setMatchStatusFilter] = useState<string>('all');

  // Verify Match Modal
  const [verifyingMatch, setVerifyingMatch] = useState<MatchRecord | null>(null);
  const [verifyP1Score, setVerifyP1Score] = useState(0);
  const [verifyP2Score, setVerifyP2Score] = useState(0);
  const [verifyWinnerId, setVerifyWinnerId] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyingSaving, setVerifyingSaving] = useState(false);

  // Settings form (Full App Control Center)
  const [settingsTab, setSettingsTab] = useState<'general' | 'bot' | 'security' | 'backup'>('general');
  const [bkashNumber, setBkashNumber] = useState('');
  const [nagadNumber, setNagadNumber] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('BDT');
  const [publicAppUrl, setPublicAppUrl] = useState('');
  const [adminPanelUrl, setAdminPanelUrl] = useState('');
  const [adminWhatsappNumber, setAdminWhatsappNumber] = useState('');
  const [defaultPayInstr, setDefaultPayInstr] = useState('');
  const [rulesNote, setRulesNote] = useState('');
  const [settingsBotMode, setSettingsBotMode] = useState<'external_api' | 'relay_sandbox'>('relay_sandbox');
  const [settingsBotApiUrl, setSettingsBotApiUrl] = useState('');
  const [settingsBotApiKeyInput, setSettingsBotApiKeyInput] = useState('');
  const [clearBotApiKey, setClearBotApiKey] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Admin Passcode Change state
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [updatingPasscode, setUpdatingPasscode] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await api.getAdminDashboard();
      setData(res);
      setBkashNumber(res.settings.bkashNumber);
      setNagadNumber(res.settings.nagadNumber);
      setCurrencySymbol(res.settings.currencySymbol || 'BDT');
      setPublicAppUrl(res.settings.publicAppUrl || '');
      setAdminPanelUrl(res.settings.adminPanelUrl || '');
      setAdminWhatsappNumber(
        res.settings.adminWhatsappNumber || res.whatsapp?.config.adminAlertPhone || ''
      );
      setDefaultPayInstr(res.settings.defaultPaymentInstructions);
      setRulesNote(res.settings.tournamentRulesNote);
      if (res.whatsapp) {
        setSettingsBotMode(res.whatsapp.config.connectionMode);
        setSettingsBotApiUrl(res.whatsapp.config.botApiUrl || '');
      }
      if (!paymentInstructions) {
        setPaymentInstructions(res.settings.defaultPaymentInstructions);
      }
    } catch (err) {
      onError(
        lang === 'bn' ? 'অ্যাডমিন ড্যাশবোর্ড লোড ব্যর্থ' : 'Failed to load Admin Dashboard',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const refreshAll = async () => {
    await Promise.all([loadDashboard(), onPublicDataChanged()]);
  };

  const handleCreateTournament = async (e: FormEvent) => {
    e.preventDefault();
    const finalCapacity =
      capacityPreset === 'custom' ? Number(customCapacity) : Number(capacityPreset);

    if (!Number.isInteger(finalCapacity) || finalCapacity < 2) {
      onError(
        lang === 'bn' ? 'সঠিক সংখ্যা দিন' : 'Invalid Capacity',
        lang === 'bn' ? 'খেলোয়াড় সংখ্যা কমপক্ষে ২ হতে হবে।' : 'Player capacity must be at least 2.'
      );
      return;
    }

    const activeTiers = prizeTiers.slice(0, winnerCount).map((tier, idx) => ({
      rank: (idx + 1) as 1 | 2 | 3,
      rewardText: tier.rewardText.trim(),
      cashAmount: prizeMode === 'hybrid' ? Math.max(0, Number(tier.cashAmount) || 0) : 0,
    }));

    if (
      (prizeMode === 'item' || prizeMode === 'hybrid') &&
      activeTiers.some((tier) => !tier.rewardText && !(prizeMode === 'hybrid' && tier.cashAmount > 0))
    ) {
      onError(
        lang === 'bn' ? 'পুরস্কারের তথ্য অসম্পূর্ণ' : 'Incomplete Prize Tiers',
        lang === 'bn'
          ? 'প্রতিটি বিজয়ী পদের জন্য পুরস্কার সিলেক্ট করুন বা লিখুন।'
          : 'Please select or enter a reward for each winner rank.'
      );
      return;
    }

    const computedHybridCash = activeTiers.reduce((sum, tier) => sum + (tier.cashAmount || 0), 0);
    const effectivePrizePool =
      prizeMode === 'item'
        ? 0
        : prizeMode === 'hybrid' && computedHybridCash > 0
          ? computedHybridCash
          : Number(prizePool);

    setCreating(true);
    try {
      await api.createTournament({
        title: title.trim(),
        description: description.trim(),
        bannerUrl: bannerUrl.trim(),
        entryFee: Number(entryFee),
        prizePool: effectivePrizePool,
        prizeMode,
        winnerCount,
        prizeTiers: prizeMode === 'cash' ? [] : activeTiers,
        maxCapacity: finalCapacity,
        registrationStart: new Date(regStart).toISOString(),
        registrationDeadline: new Date(regDeadline).toISOString(),
        tournamentDate: new Date(tournamentDate).toISOString(),
        matchFormat: matchFormat.trim(),
        rules: rulesText.split('\n').map((s) => s.trim()).filter(Boolean),
        paymentInstructions: paymentInstructions.trim(),
        featured,
        publishImmediately: publishNow,
      });
      onSuccess(
        lang === 'bn' ? 'টুর্নামেন্ট তৈরি হয়েছে' : 'Tournament Created',
        publishNow
          ? lang === 'bn'
            ? 'প্রকাশিত হয়েছে এবং রেজিস্ট্রেশনের জন্য খোলা।'
            : 'Published and open for player registration.'
          : lang === 'bn'
            ? 'খসড়া হিসেবে সংরক্ষিত।'
            : 'Saved as Draft.'
      );
      setTitle('');
      setDescription('');
      setSection('tournaments');
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'তৈরি করা যায়নি' : 'Creation failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setCreating(false);
    }
  };

  const handleBannerFileChange = async (
    e: ChangeEvent<HTMLInputElement>,
    mode: 'create' | 'edit'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      onError(
        lang === 'bn' ? 'অবৈধ ফাইল ফরম্যাট' : 'Invalid file format',
        lang === 'bn'
          ? 'শুধুমাত্র PNG, JPG বা WebP ছবি আপলোড করা যাবে।'
          : 'Only PNG, JPG, or WebP images are supported.'
      );
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      onError(
        lang === 'bn' ? 'ছবি অনেক বড়' : 'Image too large',
        lang === 'bn'
          ? 'ব্যানার ছবি সর্বোচ্চ ২ মেগাবাইটের মধ্যে হতে হবে (প্রস্তাবিত: ১২০০×৬৭৫ px)।'
          : 'Banner image must be 2 MB or less (recommended: 1200×675 px).'
      );
      return;
    }

    if (mode === 'create') setUploadingBanner(true);
    else setUploadingEditBanner(true);

    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      const res = await api.uploadTournamentBanner(dataBase64);
      if (mode === 'create') {
        setBannerUrl(res.url);
      } else {
        setEditingTournament((prev) => (prev ? { ...prev, bannerUrl: res.url } : prev));
      }
      onSuccess(
        lang === 'bn' ? 'ব্যানার ছবি আপলোড হয়েছে' : 'Banner Uploaded',
        lang === 'bn' ? 'প্রিভিউতে ব্যানারটি আপডেট হয়েছে।' : 'Banner preview updated.'
      );
    } catch (err) {
      onError(
        lang === 'bn' ? 'আপলোড ব্যর্থ' : 'Upload failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      if (mode === 'create') setUploadingBanner(false);
      else setUploadingEditBanner(false);
    }
  };

  const handleSaveEditTournament = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTournament) return;
    const editMode: PrizeMode = editingTournament.prizeMode || 'cash';
    const editWinnerCount: 2 | 3 = editingTournament.winnerCount === 3 ? 3 : 2;
    const editTiers = normalizeEditorTiers(editingTournament.prizeTiers, editWinnerCount).map(
      (tier, idx) => ({
        rank: (idx + 1) as 1 | 2 | 3,
        rewardText: tier.rewardText.trim(),
        cashAmount: editMode === 'hybrid' ? Math.max(0, Number(tier.cashAmount) || 0) : 0,
      })
    );

    if (
      (editMode === 'item' || editMode === 'hybrid') &&
      editTiers.some((tier) => !tier.rewardText && !(editMode === 'hybrid' && tier.cashAmount > 0))
    ) {
      onError(
        lang === 'bn' ? 'পুরস্কারের তথ্য অসম্পূর্ণ' : 'Incomplete Prize Tiers',
        lang === 'bn'
          ? 'প্রতিটি বিজয়ী পদের জন্য পুরস্কার সিলেক্ট করুন বা লিখুন।'
          : 'Please select or enter a reward for each winner rank.'
      );
      return;
    }

    const computedHybridCash = editTiers.reduce((sum, tier) => sum + (tier.cashAmount || 0), 0);
    const effectivePool =
      editMode === 'item'
        ? 0
        : editMode === 'hybrid' && computedHybridCash > 0
          ? computedHybridCash
          : Number(editingTournament.prizePool);

    try {
      await api.updateTournament(editingTournament.id, {
        title: editingTournament.title,
        description: editingTournament.description,
        bannerUrl: editingTournament.bannerUrl,
        entryFee: Number(editingTournament.entryFee),
        prizePool: effectivePool,
        prizeMode: editMode,
        winnerCount: editWinnerCount,
        prizeTiers: editMode === 'cash' ? [] : editTiers,
        maxCapacity: Number(editingTournament.maxCapacity),
        matchFormat: editingTournament.matchFormat,
        paymentInstructions: editingTournament.paymentInstructions,
      });
      onSuccess(lang === 'bn' ? 'টুর্নামেন্ট আপডেট হয়েছে' : 'Tournament Updated');
      setEditingTournament(null);
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'আপডেট ব্যর্থ' : 'Update failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleSeedPlayers = async (tournamentId: string) => {
    try {
      const res = await api.seedTournamentPlayers(tournamentId);
      onSuccess(
        lang === 'bn' ? 'ডেমো প্লেয়ার যোগ হয়েছে' : 'Demo Players Added',
        lang === 'bn'
          ? `মোট ${formatNum(res.seededCount, lang)} জন নতুন প্লেয়ার যুক্ত হয়েছে।`
          : `${res.seededCount} demo player(s) seeded.`
      );
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'প্লেয়ার যোগ ব্যর্থ' : 'Failed to seed players',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleStatusChange = async (id: string, status: Tournament['status']) => {
    try {
      await api.updateTournament(id, { status });
      onSuccess(
        lang === 'bn'
          ? `টুর্নামেন্ট স্ট্যাটাস: ${translateTournamentStatus(status, lang)}`
          : `Tournament marked ${status}`
      );
      setCancelTarget(null);
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'স্ট্যাটাস আপডেট ব্যর্থ' : 'Status update failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleDeleteTournament = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteTournament(deleteTarget.id);
      onSuccess(lang === 'bn' ? 'টুর্নামেন্ট মুছে ফেলা হয়েছে' : 'Tournament Deleted');
      setDeleteTarget(null);
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'মুছে ফেলা যায়নি' : 'Delete failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleApprovePayment = async (payment: PaymentRecord) => {
    try {
      const res = await api.decidePayment(payment.id, 'Approved');
      onSuccess(
        lang === 'bn' ? 'পেমেন্ট অনুমোদিত' : 'Payment Approved',
        lang === 'bn'
          ? `${payment.carromUsername} (${payment.carromPlayerId}) নিশ্চিত তালিকায় যুক্ত হয়েছে${res.dmStatus === 'Sent' ? ' এবং তার হোয়াটসঅ্যাপ ইনবক্সে কনফার্মেশন মেসেজ পাঠানো হয়েছে।' : '।'}`
          : `${payment.carromUsername} (${payment.carromPlayerId}) added to confirmed roster${res.dmStatus === 'Sent' ? ' and personal WhatsApp DM sent.' : '.'}`
      );
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'অনুমোদন ব্যর্থ' : 'Approval failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleRejectPayment = async () => {
    if (!rejectTarget) return;
    try {
      await api.decidePayment(rejectTarget.id, 'Rejected', rejectReason);
      onSuccess(
        lang === 'bn' ? 'পেমেন্ট বাতিল হয়েছে' : 'Payment Rejected',
        lang === 'bn'
          ? `${rejectTarget.carromUsername}-কে জানানো হয়েছে।`
          : `${rejectTarget.carromUsername} notified.`
      );
      setRejectTarget(null);
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'বাতিল ব্যর্থ' : 'Rejection failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const openVerifyMatch = (m: MatchRecord) => {
    setVerifyingMatch(m);
    setVerifyP1Score(m.player1Score);
    setVerifyP2Score(m.player2Score);
    setVerifyWinnerId(
      m.player1Score >= m.player2Score
        ? m.player1RegistrationId
        : m.player2RegistrationId || m.player1RegistrationId
    );
    setVerifyNote('');
  };

  const handleVerifyMatchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!verifyingMatch) return;
    setVerifyingSaving(true);
    try {
      const res = await api.verifyMatchResult(verifyingMatch.id, {
        player1Score: verifyP1Score,
        player2Score: verifyP2Score,
        winnerRegistrationId: verifyWinnerId,
        note: verifyNote.trim(),
      });
      if (res.championCrowned) {
        onSuccess(
          lang === 'bn' ? 'চ্যাম্পিয়ন নির্ধারিত!' : 'Champion Crowned!',
          lang === 'bn'
            ? 'গ্র্যান্ড ফাইনাল যাচাই ও টুর্নামেন্ট সম্পন্ন হয়েছে।'
            : 'Grand Final verified and tournament completed.'
        );
      } else if (res.roundCompleted) {
        const nextLbl = translateRoundLabel(
          res.nextRoundLabel || `Round ${res.nextRound}`,
          lang
        );
        onSuccess(
          lang === 'bn' ? 'রাউন্ড সম্পন্ন' : 'Round Completed',
          lang === 'bn'
            ? `সব ম্যাচ যাচাই হয়েছে। লটারি কন্ট্রোলে ${nextLbl} আনলক হয়েছে।`
            : `All matches verified. ${res.nextRoundLabel || `Round ${res.nextRound}`} is now unlocked in Lottery Control.`
        );
      } else {
        onSuccess(
          lang === 'bn' ? 'ম্যাচের ফলাফল যাচাইকৃত' : 'Match Result Verified',
          lang === 'bn'
            ? 'বিজয়ী পরবর্তী রাউন্ডে গেছেন।'
            : 'Winner advanced and loser eliminated.'
        );
      }
      setVerifyingMatch(null);
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'যাচাই ব্যর্থ' : 'Verification failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setVerifyingSaving(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await api.updateAdminSettings({
        bkashNumber: bkashNumber.trim(),
        nagadNumber: nagadNumber.trim(),
        currencySymbol: currencySymbol.trim() || 'BDT',
        publicAppUrl: publicAppUrl.trim(),
        adminPanelUrl: adminPanelUrl.trim(),
        adminWhatsappNumber: adminWhatsappNumber.trim(),
        defaultPaymentInstructions: defaultPayInstr.trim(),
        tournamentRulesNote: rulesNote.trim(),
        botConnectionMode: settingsBotMode,
        botApiUrl: settingsBotApiUrl.trim(),
        botApiKey: settingsBotApiKeyInput.trim() || undefined,
        clearBotApiKey: clearBotApiKey || undefined,
      });
      setSettingsBotApiKeyInput('');
      setClearBotApiKey(false);
      onSuccess(lang === 'bn' ? 'অ্যাপ সেটিংস সংরক্ষিত' : 'App Settings Saved');
      await refreshAll();
    } catch (err) {
      onError(
        lang === 'bn' ? 'সেটিংস আপডেট ব্যর্থ' : 'Settings update failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdatePasscode = async (e: FormEvent) => {
    e.preventDefault();
    setUpdatingPasscode(true);
    try {
      await api.updateAdminPasscode({
        currentPasscode,
        newPasscode,
      });
      setCurrentPasscode('');
      setNewPasscode('');
      onSuccess(
        lang === 'bn' ? 'অ্যাডমিন পাসকোড আপডেট হয়েছে' : 'Admin Passcode Updated'
      );
    } catch (err) {
      onError(
        lang === 'bn' ? 'পাসকোড আপডেট ব্যর্থ' : 'Passcode update failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setUpdatingPasscode(false);
    }
  };

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: t.adminNavOverview, icon: LayoutDashboard },
    { id: 'create', label: t.adminNavCreate, icon: PlusCircle },
    { id: 'tournaments', label: t.adminNavTournaments, icon: Trophy },
    { id: 'players', label: t.adminNavPlayers, icon: Users },
    {
      id: 'payments',
      label: t.adminNavPayments,
      icon: CreditCard,
      badge: data?.stats.pendingPayments || 0,
    },
    { id: 'lottery', label: t.adminNavLottery, icon: Dices },
    { id: 'matches', label: t.adminNavMatches, icon: Swords },
    { id: 'results', label: t.adminNavResults, icon: BarChart3 },
    { id: 'prizes', label: t.adminNavPrizes, icon: Award },
    {
      id: 'whatsapp',
      label: t.adminNavWhatsapp,
      icon: MessageSquare,
      badge: data?.whatsapp?.stats.failedCount || 0,
    },
    { id: 'backup', label: t.adminNavBackup, icon: Lock },
    { id: 'settings', label: t.adminNavSettings, icon: Settings },
  ];

  const openFeaturePage = (next: AdminSection) => {
    setSection(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const featureCards: Array<{
    id: Exclude<AdminSection, 'overview'>;
    title: string;
    description: string;
    icon: typeof LayoutDashboard;
    meta?: string;
    highlight?: boolean;
  }> = [
    {
      id: 'create',
      title: t.adminNavCreate,
      description: t.featDescCreate,
      icon: PlusCircle,
    },
    {
      id: 'payments',
      title: t.adminNavPayments,
      description: t.featDescPayments,
      icon: CreditCard,
      meta:
        data && data.stats.pendingPayments > 0
          ? `${formatNum(data.stats.pendingPayments, lang)} ${t.pending}`
          : undefined,
      highlight: Boolean(data && data.stats.pendingPayments > 0),
    },
    {
      id: 'lottery',
      title: t.adminNavLottery,
      description: t.featDescLottery,
      icon: Dices,
    },
    {
      id: 'tournaments',
      title: t.adminNavTournaments,
      description: t.featDescTournaments,
      icon: Trophy,
      meta: data ? `${formatNum(data.stats.totalTournaments, lang)}` : undefined,
    },
    {
      id: 'matches',
      title: t.adminNavMatches,
      description: t.featDescMatches,
      icon: Swords,
      meta: data ? `${formatNum(data.matches.length, lang)}` : undefined,
    },
    {
      id: 'results',
      title: t.adminNavResults,
      description: t.featDescResults,
      icon: BarChart3,
      meta: data ? `${formatNum(data.matchResults.length, lang)}` : undefined,
    },
    {
      id: 'players',
      title: t.adminNavPlayers,
      description: t.featDescPlayers,
      icon: Users,
      meta: data ? `${formatNum(data.stats.totalPlayers, lang)}` : undefined,
    },
    {
      id: 'prizes',
      title: t.adminNavPrizes,
      description: t.featDescPrizes,
      icon: Award,
      meta: data ? `${formatNum(data.winners.length, lang)}` : undefined,
    },
    {
      id: 'whatsapp',
      title: t.adminNavWhatsapp,
      description: t.featDescWhatsapp,
      icon: MessageSquare,
      meta: data?.whatsapp
        ? data.whatsapp.config.botConnected
          ? t.waStatusConnected
          : t.waStatusDisconnected
        : undefined,
      highlight: Boolean(data?.whatsapp && !data.whatsapp.config.botConnected),
    },
    {
      id: 'backup',
      title: t.adminNavBackup,
      description: t.featDescBackup,
      icon: Lock,
    },
    {
      id: 'settings',
      title: t.adminNavSettings,
      description: t.featDescSettings,
      icon: Settings,
    },
  ];

  const activeNavItem = navItems.find((item) => item.id === section);

  const currency = data?.settings.currencySymbol || 'BDT';

  const filteredPayments =
    data?.payments.filter((p) => (paymentFilter === 'All' ? true : p.status === paymentFilter)) ||
    [];

  const filteredMatches =
    data?.matches.filter((m) => {
      if (matchTournamentFilter !== 'all' && m.tournamentId !== matchTournamentFilter) return false;
      if (matchStatusFilter !== 'all' && m.status !== matchStatusFilter) return false;
      return true;
    }) || [];

  const renderPrizeConfigEditor = (opts: {
    mode: PrizeMode;
    wCount: 2 | 3;
    pool: number;
    tiers: TournamentPrizeTier[];
    onChangeMode: (next: PrizeMode) => void;
    onChangeWinnerCount: (next: 2 | 3) => void;
    onChangePool: (next: number) => void;
    onChangeTiers: (next: TournamentPrizeTier[]) => void;
  }) => {
    const normalizedTiers = normalizeEditorTiers(opts.tiers, opts.wCount);

    const updateTier = (rank: 1 | 2 | 3, patch: Partial<TournamentPrizeTier>) => {
      const full = normalizeEditorTiers(opts.tiers, 3).map((tier) =>
        tier.rank === rank ? { ...tier, ...patch } : tier
      );
      opts.onChangeTiers(full);
      if (opts.mode === 'hybrid') {
        const sumCash = full
          .slice(0, opts.wCount)
          .reduce((sum, tier) => sum + (Number(tier.cashAmount) || 0), 0);
        opts.onChangePool(sumCash);
      }
    };

    return (
      <div className="rounded-xl border border-slate-200/90 bg-[#F6FBF8]/70 p-3 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              {t.prizeSystemLabel}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'cash', label: t.prizeModeCash },
                  { id: 'item', label: t.prizeModeItem },
                  { id: 'hybrid', label: t.prizeModeHybrid },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => opts.onChangeMode(item.id)}
                  className={`h-9 px-2 text-[11px] sm:text-xs font-bold rounded-lg border transition-colors text-center ${
                    opts.mode === item.id
                      ? 'bg-[#15965B] text-white border-[#15965B]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-[#15965B]/40'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              {t.winnerCountLabel}
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {([2, 3] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => opts.onChangeWinnerCount(cnt)}
                  className={`h-9 px-2 text-[11px] sm:text-xs font-bold rounded-lg border transition-colors ${
                    opts.wCount === cnt
                      ? 'bg-[#087443] text-white border-[#087443]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-[#15965B]/40'
                  }`}
                >
                  {cnt === 2 ? t.twoWinnersOption : t.threeWinnersOption}
                </button>
              ))}
            </div>
          </div>
        </div>

        {opts.mode === 'cash' ? (
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              {t.prizePoolLabel} *
            </label>
            <input
              type="number"
              min={0}
              required
              value={opts.pool}
              onChange={(e) => opts.onChangePool(Number(e.target.value))}
              className="w-full sm:max-w-xs h-9 px-3 text-xs sm:text-sm font-mono-nums bg-white border border-slate-200 rounded-lg"
            />
          </div>
        ) : (
          <div className="space-y-2">
            {normalizedTiers.map((tier) => {
              const rankLabel =
                tier.rank === 1
                  ? `🥇 ${t.firstPrizeLabel}`
                  : tier.rank === 2
                    ? `🥈 ${t.secondPrizeLabel}`
                    : `🥉 ${t.thirdPrizeLabel}`;
              const isPreset = PRIZE_ITEM_PRESETS.includes(tier.rewardText);
              const selectValue = isPreset ? tier.rewardText : '__custom__';

              return (
                <div
                  key={tier.rank}
                  className="bg-white rounded-lg border border-slate-200/90 p-2.5 space-y-1.5"
                >
                  <p className="text-[11px] font-bold text-[#111827]">{rankLabel}</p>
                  <div
                    className={`grid grid-cols-1 gap-2 ${
                      opts.mode === 'hybrid' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                    }`}
                  >
                    <select
                      value={selectValue}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          if (isPreset) updateTier(tier.rank, { rewardText: '' });
                        } else {
                          updateTier(tier.rank, { rewardText: val });
                        }
                      }}
                      className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-medium text-slate-800"
                    >
                      {PRIZE_ITEM_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                      <option value="__custom__">{t.customItemOption}</option>
                    </select>

                    <input
                      type="text"
                      value={tier.rewardText}
                      onChange={(e) => updateTier(tier.rank, { rewardText: e.target.value })}
                      placeholder={t.customItemPlaceholder}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
                    />

                    {opts.mode === 'hybrid' && (
                      <input
                        type="number"
                        min={0}
                        value={tier.cashAmount ?? 0}
                        onChange={(e) =>
                          updateTier(tier.rank, { cashAmount: Math.max(0, Number(e.target.value) || 0) })
                        }
                        placeholder={t.cashAmountOptionalPlaceholder}
                        className="w-full h-9 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Admin Top Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <p className="text-xs font-semibold text-[#15965B]">{t.adminConsole}</p>
          <h1 className="font-display text-xl font-extrabold text-[#111827]">
            {section === 'overview' ? t.adminDashboard : activeNavItem?.label || t.adminDashboard}
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          {section !== 'overview' && (
            <button
              type="button"
              onClick={() => openFeaturePage('overview')}
              className="min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              {t.backToAdminHub}
            </button>
          )}
          {!standalone ? (
            <button
              type="button"
              onClick={onExit}
              className="min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl whitespace-nowrap"
            >
              {t.playerView}
            </button>
          ) : (
            data?.settings.publicAppUrl &&
            /^https?:\/\//i.test(data.settings.publicAppUrl) && (
              <a
                href={data.settings.publicAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl inline-flex items-center whitespace-nowrap"
              >
                {t.playerView}
              </a>
            )
          )}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            {t.lockAdmin}
          </button>
        </div>
      </div>

      {/* Persistent WhatsApp Bot Disconnect / Permission Alert */}
      {data?.whatsapp &&
        (!data.whatsapp.config.botConnected ||
          !data.whatsapp.config.groupAuthorized ||
          !data.whatsapp.config.canSendToGroup) && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-rose-900">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">{t.waDisconnectAlertTitle}</p>
                <p className="text-rose-800">
                  {!data.whatsapp.config.botConnected
                    ? t.waDisconnectedBanner
                    : t.waUnauthorizedBanner}
                </p>
              </div>
            </div>
            {section !== 'whatsapp' && (
              <button
                type="button"
                onClick={() => openFeaturePage('whatsapp')}
                className="min-h-[34px] px-3 py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shrink-0"
              >
                {t.waGoToSetup}
              </button>
            )}
          </div>
        )}

      {/* Dedicated Page Breadcrumb Bar when inside a Feature Page */}
      {section !== 'overview' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => openFeaturePage('overview')}
              className="font-semibold text-[#15965B] hover:underline inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t.backToAdminHub}
            </button>
            <span className="text-slate-300">/</span>
            <span className="font-bold text-[#111827]">{activeNavItem?.label}</span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="admin-page-switcher" className="text-[11px] font-medium text-slate-500">
              {t.switchFeatureLabel}:
            </label>
            <select
              id="admin-page-switcher"
              value={section}
              onChange={(e) => openFeaturePage(e.target.value as AdminSection)}
              className="min-h-[34px] px-2.5 py-1 text-xs font-semibold bg-[#F6FBF8] border border-slate-200 rounded-xl text-[#087443]"
            >
              {navItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Main Admin Content Viewport */}
      <div className="min-w-0">
        {loading && !data ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 animate-pulse space-y-4">
            <div className="h-8 w-48 bg-slate-200 rounded-lg" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="h-24 bg-slate-200 rounded-xl" />
              <div className="h-24 bg-slate-200 rounded-xl" />
              <div className="h-24 bg-slate-200 rounded-xl" />
              <div className="h-24 bg-slate-200 rounded-xl" />
            </div>
          </div>
        ) : !data ? null : (
          <>
            {/* 1. ADMIN FEATURE HUB (OVERVIEW) */}
            {section === 'overview' && (
              <div className="space-y-5">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4">
                    <p className="text-[11px] sm:text-xs font-medium text-slate-500">
                      {t.statTotalPlayers}
                    </p>
                    <p className="text-xl sm:text-2xl font-extrabold text-[#111827] font-mono-nums tabular-nums mt-1">
                      {formatNum(data.stats.totalPlayers, lang)}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4">
                    <p className="text-[11px] sm:text-xs font-medium text-slate-500">
                      {t.statActiveTournaments}
                    </p>
                    <p className="text-xl sm:text-2xl font-extrabold text-[#15965B] font-mono-nums tabular-nums mt-1">
                      {formatNum(data.stats.activeTournaments, lang)}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4">
                    <p className="text-[11px] sm:text-xs font-medium text-slate-500">
                      {t.statPendingPayments}
                    </p>
                    <p className="text-xl sm:text-2xl font-extrabold text-amber-700 font-mono-nums tabular-nums mt-1">
                      {formatNum(data.stats.pendingPayments, lang)}
                    </p>
                  </div>
                  <div className="bg-[#F6FBF8] rounded-2xl border border-[#15965B]/25 p-3.5 sm:p-4">
                    <p className="text-[11px] sm:text-xs font-medium text-[#087443]">
                      {t.statEntryCollections}
                    </p>
                    <p className="text-xl sm:text-2xl font-extrabold text-[#087443] font-mono-nums tabular-nums mt-1">
                      {formatCurrency(data.stats.totalEntryCollections, currency, lang)}
                    </p>
                  </div>
                </div>

                {/* Clickable Function Buttons Grid — 2–3 per row, opens dedicated pages */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base sm:text-lg font-extrabold text-[#111827]">
                        {t.adminHubTitle}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">{t.adminHubSubtitle}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                    {featureCards.map((feat) => {
                      const Icon = feat.icon;
                      return (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => openFeaturePage(feat.id)}
                          className={`group text-left rounded-2xl border p-3.5 sm:p-4 flex flex-col justify-between min-h-[92px] sm:min-h-[104px] transition-colors ${
                            feat.highlight
                              ? 'bg-[#F6FBF8] border-[#15965B]/45 hover:border-[#15965B]'
                              : 'bg-white border-slate-200/80 hover:border-[#15965B] hover:bg-[#FAFCFB]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <span className="w-8 h-8 rounded-xl bg-[#E6F5ED] text-[#15965B] inline-flex items-center justify-center shrink-0">
                              <Icon className="w-4 h-4" />
                            </span>
                            <div className="flex items-center gap-1.5 min-w-0">
                              {feat.meta && (
                                <span
                                  className={`text-[11px] font-bold font-mono-nums tabular-nums truncate ${
                                    feat.highlight ? 'text-amber-700' : 'text-slate-500'
                                  }`}
                                >
                                  {feat.meta}
                                </span>
                              )}
                              <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#15965B] transition-transform group-hover:translate-x-0.5 shrink-0" />
                            </div>
                          </div>

                          <div className="mt-2.5">
                            <h3 className="font-display text-xs sm:text-sm font-bold text-[#111827] group-hover:text-[#087443] leading-snug truncate">
                              {feat.title}
                            </h3>
                            <p className="hidden sm:block text-[11px] text-slate-500 truncate mt-0.5">
                              {feat.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Urgent Pending Payment Queue */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-[#111827]">
                      {t.pendingQueue}
                    </h3>
                    <button
                      type="button"
                      onClick={() => openFeaturePage('payments')}
                      className="text-xs font-semibold text-[#15965B] hover:underline"
                    >
                      {t.reviewAll}
                    </button>
                  </div>
                  {data.payments.filter((p) => p.status === 'Pending').length === 0 ? (
                    <p className="text-xs text-slate-500 py-3">{t.noPendingPayments}</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.payments
                        .filter((p) => p.status === 'Pending')
                        .slice(0, 4)
                        .map((p) => (
                          <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#111827] truncate">
                                {p.carromUsername}
                              </p>
                              <p className="text-xs text-slate-500 font-mono-nums truncate">
                                {translatePaymentMethod(p.method, lang)} · {p.transactionId}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleApprovePayment(p)}
                              className="min-h-[36px] px-3 py-1 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg shrink-0"
                            >
                              {t.approve}
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}

              {/* 2. CREATE TOURNAMENT */}
              {section === 'create' && (
                <form
                  onSubmit={handleCreateTournament}
                  className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4"
                >
                  <div className="pb-3 border-b border-slate-100">
                    <h2 className="font-display text-base sm:text-lg font-extrabold text-[#111827]">
                      {t.adminNavCreate}
                    </h2>
                    <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                      {t.adminCreateSubtitle}
                    </p>
                  </div>

                  {/* Basic Info & Banner */}
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {t.tournamentNameLabel}
                        </label>
                        <input
                          type="text"
                          required
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder={t.tournamentNamePlaceholder}
                          className="w-full h-9 px-3 text-xs sm:text-sm border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {t.matchFormatRequiredLabel}
                        </label>
                        <input
                          type="text"
                          required
                          value={matchFormat}
                          onChange={(e) => setMatchFormat(e.target.value)}
                          className="w-full h-9 px-3 text-xs sm:text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.descriptionLabel}
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={t.descriptionPlaceholder}
                        className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.bannerImageUrlLabel}
                      </label>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 flex items-center gap-3">
                        <div className="w-28 sm:w-36 aspect-video rounded-lg overflow-hidden bg-slate-200 border border-slate-200 shrink-0">
                          <img
                            src={api.resolveAssetUrl(bannerUrl)}
                            alt="Tournament Banner Preview"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <label className="h-9 px-3.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingBanner
                              ? t.uploadingBanner
                              : bannerUrl.startsWith('/uploads/')
                                ? t.changeBannerBtn
                                : t.uploadBannerBtn}
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={uploadingBanner}
                            onChange={(e) => void handleBannerFileChange(e, 'create')}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Entry Fee & Player Capacity */}
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.entryFeeLabel} *
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={entryFee}
                        onChange={(e) => setEntryFee(Number(e.target.value))}
                        className="w-full h-9 px-3 text-xs sm:text-sm font-mono-nums border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div className="sm:col-span-8">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.maxPlayerCapacityLabel}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {['8', '16', '32', '64', '128', 'custom'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setCapacityPreset(preset)}
                            className={`h-9 px-2.5 text-xs font-semibold rounded-lg border transition-colors ${
                              capacityPreset === preset
                                ? 'bg-[#15965B] text-white border-[#15965B]'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-[#15965B]/40'
                            }`}
                          >
                            {preset === 'custom'
                              ? t.customBtn
                              : `${formatNum(preset, lang)} ${t.players}`}
                          </button>
                        ))}
                      </div>
                      {capacityPreset === 'custom' && (
                        <input
                          type="number"
                          min={2}
                          max={512}
                          required
                          value={customCapacity}
                          onChange={(e) => setCustomCapacity(Number(e.target.value))}
                          placeholder={t.customCapacityPlaceholder}
                          className="mt-2 w-full sm:w-56 h-9 px-3 text-xs sm:text-sm font-mono-nums border border-slate-200 rounded-lg"
                        />
                      )}
                    </div>
                  </div>

                  {/* Prize Configuration */}
                  <div>
                    {renderPrizeConfigEditor({
                      mode: prizeMode,
                      wCount: winnerCount,
                      pool: prizePool,
                      tiers: prizeTiers,
                      onChangeMode: setPrizeMode,
                      onChangeWinnerCount: setWinnerCount,
                      onChangePool: setPrizePool,
                      onChangeTiers: setPrizeTiers,
                    })}
                  </div>

                  {/* Schedule */}
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.regStartRequiredLabel}
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={regStart}
                        onChange={(e) => setRegStart(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.regDeadlineRequiredLabel}
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={regDeadline}
                        onChange={(e) => setRegDeadline(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.tournamentDateRequiredLabel}
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={tournamentDate}
                        onChange={(e) => setTournamentDate(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Rules & Payment Instructions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.rulesPerLineLabel}
                      </label>
                      <textarea
                        rows={3}
                        value={rulesText}
                        onChange={(e) => setRulesText(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t.paymentInstructionsLabel}
                      </label>
                      <textarea
                        rows={3}
                        value={paymentInstructions}
                        onChange={(e) => setPaymentInstructions(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Publish Options & Submit */}
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-4">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={publishNow}
                          onChange={(e) => setPublishNow(e.target.checked)}
                          className="w-4 h-4 accent-[#15965B]"
                        />
                        {t.publishImmediatelyLabel}
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={featured}
                          onChange={(e) => setFeatured(e.target.checked)}
                          className="w-4 h-4 accent-[#15965B]"
                        />
                        {t.setFeaturedLabel}
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={creating}
                      className="h-10 px-5 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors disabled:opacity-50 shrink-0"
                    >
                      {creating
                        ? t.creatingBtn
                        : publishNow
                          ? t.createPublishBtn
                          : t.saveDraftBtn}
                    </button>
                  </div>
                </form>
              )}

              {/* 3. MANAGE TOURNAMENTS */}
              {section === 'tournaments' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-extrabold text-[#111827]">
                      {t.adminNavTournaments} ({formatNum(data.tournaments.length, lang)})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('create')}
                      className="min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center gap-1.5"
                    >
                      <PlusCircle className="w-4 h-4" />
                      {t.newBtn}
                    </button>
                  </div>

                  <div className="space-y-3">
                    {data.tournaments.map((trn) => (
                      <div
                        key={trn.id}
                        className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-3">
                            <TournamentStatusText status={trn.status} lang={lang} />
                            <span className="text-xs text-slate-500 font-mono-nums">
                              {formatNum(trn.registeredCount ?? 0, lang)}/
                              {formatNum(trn.maxCapacity, lang)} {t.confirmed} ·{' '}
                              {translateRoundLabel(`Round ${trn.currentRound}`, lang)}
                            </span>
                          </div>
                          <h3 className="font-display text-lg font-bold text-[#111827] mt-1">
                            {translateTournamentTitleById(trn.id, trn.title, lang)}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5 font-mono-nums">
                            {t.entryFee} {formatCurrency(trn.entryFee, currency, lang)} · {t.prizePool}{' '}
                            {formatTournamentPrizeSummary(trn, currency, lang)} ·{' '}
                            {formatDateTime(trn.tournamentDate, lang)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {(trn.status === 'Draft' || trn.status === 'Paused') && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(trn.id, 'Open')}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center gap-1.5"
                            >
                              <PlayCircle className="w-4 h-4" />
                              {t.publish}
                            </button>
                          )}
                          {trn.status === 'Open' && (
                            <button
                              type="button"
                              onClick={() => handleSeedPlayers(trn.id)}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-bold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl inline-flex items-center gap-1.5"
                            >
                              <Users className="w-4 h-4" />
                              {t.seedPlayersBtn}
                            </button>
                          )}
                          {trn.status === 'Open' && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(trn.id, 'Paused')}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-xl inline-flex items-center gap-1.5"
                            >
                              <PauseCircle className="w-4 h-4" />
                              {t.pause}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditingTournament({
                                ...trn,
                                prizeMode: trn.prizeMode || 'cash',
                                winnerCount: trn.winnerCount || 2,
                                prizeTiers: normalizeEditorTiers(
                                  trn.prizeTiers,
                                  trn.winnerCount || 2
                                ),
                              })
                            }
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5"
                          >
                            <Edit3 className="w-4 h-4" />
                            {t.edit}
                          </button>
                          {trn.status !== 'Cancelled' && trn.status !== 'Completed' && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(trn)}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl inline-flex items-center gap-1.5"
                            >
                              <XCircle className="w-4 h-4" />
                              {t.cancel}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(trn)}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-xl inline-flex items-center gap-1.5"
                          >
                            <Trash2 className="w-4 h-4" />
                            {t.deleteBtn}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. PLAYER MANAGEMENT */}
              {section === 'players' && (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                  <div className="p-5 border-b border-slate-100">
                    <h2 className="font-display text-lg font-bold text-[#111827]">
                      {t.registeredPlayersTitle} ({formatNum(data.users.length, lang)})
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F6FBF8] border-b border-slate-100 text-xs font-semibold text-slate-500">
                          <th className="py-3 px-4">{t.player}</th>
                          <th className="py-3 px-4">{t.carromIdHeader}</th>
                          <th className="py-3 px-4">{t.wlHeader}</th>
                          <th className="py-3 px-4">{t.statusHeader}</th>
                          <th className="py-3 px-4 text-right">{t.actionHeader}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {data.users.map((u) => (
                          <tr key={u.id}>
                            <td className="py-3 px-4 font-bold text-[#111827]">
                              {u.username}
                              <span className="block text-xs font-normal text-slate-500">
                                {u.contactNumber}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono-nums text-xs text-slate-600">
                              {u.carromPoolId}
                            </td>
                            <td className="py-3 px-4 font-mono-nums">
                              {formatNum(u.wins, lang)} {t.winShort} - {formatNum(u.losses, lang)}{' '}
                              {t.lossShort}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`text-xs font-semibold ${
                                  u.status === 'active' ? 'text-[#15965B]' : 'text-rose-600'
                                }`}
                              >
                                {u.status === 'active' ? t.activeStatus : t.suspendedStatus}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.togglePlayerStatus(u.id);
                                  onSuccess(
                                    lang === 'bn'
                                      ? 'খেলোয়াড়ের অবস্থা আপডেট হয়েছে'
                                      : 'Player Status Updated'
                                  );
                                  await refreshAll();
                                }}
                                className="min-h-[36px] px-3 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                              >
                                {u.status === 'active' ? t.suspendBtn : t.activateBtn}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 5. PAYMENT VERIFICATION */}
              {section === 'payments' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-xl font-extrabold text-[#111827]">
                        {t.adminNavPayments}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t.confirmedRosterSubtitle}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                      {(['Pending', 'Approved', 'Rejected', 'All'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setPaymentFilter(tab)}
                          className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg ${
                            paymentFilter === tab
                              ? 'bg-white text-[#087443] shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          {tab === 'All'
                            ? t.statusAll
                            : tab === 'Pending'
                              ? t.pending
                              : translatePaymentStatus(tab, lang)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredPayments.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                      {t.noPendingPayments}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredPayments.map((pay) => (
                        <div
                          key={pay.id}
                          className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#111827]">
                                {pay.carromUsername}
                              </span>
                              <span className="text-xs font-mono-nums text-slate-500">
                                ({pay.carromPlayerId})
                              </span>
                              <span
                                className={`text-xs font-bold ${
                                  pay.status === 'Approved'
                                    ? 'text-[#15965B]'
                                    : pay.status === 'Rejected'
                                      ? 'text-rose-600'
                                      : 'text-amber-700'
                                }`}
                              >
                                · {translatePaymentStatus(pay.status, lang)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600">
                              {translateTournamentTitleById(pay.tournamentId, pay.tournamentTitle, lang)}
                            </p>
                            <p className="text-xs font-mono-nums text-slate-700">
                              {translatePaymentMethod(pay.method, lang)} ·{' '}
                              {formatCurrency(pay.amount, currency, lang)} · {t.trxIdLabel}{' '}
                              <span className="font-bold">{pay.transactionId}</span> · {pay.senderNumber}
                            </p>
                            {pay.proofNote && (
                              <p className="text-xs text-slate-500">{pay.proofNote}</p>
                            )}
                          </div>

                          {pay.status === 'Pending' && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleApprovePayment(pay)}
                                className="min-h-[38px] px-4 py-1.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center gap-1.5"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                {t.approve}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectTarget(pay);
                                  setRejectReason(
                                    lang === 'bn'
                                      ? 'স্টেটমেন্টে ট্রানজেকশন আইডি পাওয়া যায়নি।'
                                      : 'Transaction ID not found in statement.'
                                  );
                                }}
                                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl inline-flex items-center gap-1.5"
                              >
                                <XCircle className="w-4 h-4" />
                                {t.reject}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 6. LOTTERY CONTROL */}
              {section === 'lottery' && (
                <LotteryControlPanel
                  lang={lang}
                  tournaments={data.tournaments}
                  registrations={data.registrations}
                  lotteryDraws={data.lotteryDraws}
                  matches={data.matches}
                  onRefresh={refreshAll}
                  onSuccess={onSuccess}
                  onError={onError}
                />
              )}

              {/* 7. MATCH MANAGEMENT */}
              {section === 'matches' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                      <h2 className="font-display text-xl font-extrabold text-[#111827]">
                        {t.matchMgmtTitle}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">{t.matchMgmtSubtitle}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={matchTournamentFilter}
                        onChange={(e) => setMatchTournamentFilter(e.target.value)}
                        className="min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-xl"
                      >
                        <option value="all">{t.allTournamentsOption}</option>
                        {data.tournaments.map((trn) => (
                          <option key={trn.id} value={trn.id}>
                            {translateTournamentTitleById(trn.id, trn.title, lang)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={matchStatusFilter}
                        onChange={(e) => setMatchStatusFilter(e.target.value)}
                        className="min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-xl"
                      >
                        <option value="all">{t.allStatusesOption}</option>
                        <option value="Upcoming">{translateMatchStatus('Upcoming', lang)}</option>
                        <option value="In Progress">
                          {translateMatchStatus('In Progress', lang)}
                        </option>
                        <option value="Awaiting Result">
                          {translateMatchStatus('Awaiting Result', lang)}
                        </option>
                        <option value="Disputed">{translateMatchStatus('Disputed', lang)}</option>
                        <option value="Completed">{translateMatchStatus('Completed', lang)}</option>
                      </select>
                    </div>
                  </div>

                  {filteredMatches.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                      {t.noMatchesFilter}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredMatches.map((m) => (
                        <div
                          key={m.id}
                          className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-[#087443]">
                                {translateTournamentTitleById(m.tournamentId, m.tournamentTitle, lang)}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono-nums text-slate-600">
                                {translateRoundLabel(m.roundLabel, lang)} {t.matchLabel} #
                                {formatNum(m.matchNumber, lang)}
                              </span>
                              <span className="text-slate-400">·</span>
                              <MatchStatusLabel status={m.status} lang={lang} />
                            </div>

                            <p className="text-sm font-bold text-[#111827]">
                              {m.player1Username} ({formatNum(m.player1Score, lang)}) {t.vsLabel}{' '}
                              {m.isBye
                                ? t.byeShort
                                : `${m.player2Username} (${formatNum(m.player2Score, lang)})`}
                            </p>
                            <p className="text-xs text-slate-500">
                              {formatDateTime(m.scheduledTime, lang)}
                              {m.winnerUsername ? ` · ${t.winnerLabel} ${m.winnerUsername}` : ''}
                            </p>
                            {m.disputeNote && (
                              <p className="text-xs font-medium text-rose-600 inline-flex items-center gap-1">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                {m.disputeNote}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {m.status === 'Upcoming' && !m.isBye && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.updateMatchMeta(m.id, { status: 'In Progress' });
                                  onSuccess(lang === 'bn' ? 'ম্যাচ শুরু হয়েছে' : 'Match Started');
                                  await refreshAll();
                                }}
                                className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#087443] bg-[#E6F5ED] rounded-xl"
                              >
                                {t.markInProgress}
                              </button>
                            )}
                            {m.status !== 'Completed' && !m.isBye && (
                              <button
                                type="button"
                                onClick={() => openVerifyMatch(m)}
                                className="min-h-[40px] px-4 py-1.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center gap-1.5"
                              >
                                <Gavel className="w-4 h-4" />
                                {m.status === 'Disputed' ? t.resolveAndVerify : t.verifyWinner}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 8. RESULTS AUDIT */}
              {section === 'results' && (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                  <div className="p-5 border-b border-slate-100">
                    <h2 className="font-display text-lg font-bold text-[#111827]">
                      {t.resultsAuditTitle}
                    </h2>
                  </div>
                  {data.matchResults.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">{t.noResultsYet}</div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.matchResults.map((log) => (
                        <div key={log.id} className="p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-bold text-[#111827]">
                              {t.scoreLabel} {formatNum(log.player1Score, lang)} -{' '}
                              {formatNum(log.player2Score, lang)} · {t.byLabel}{' '}
                              {log.submittedByUsername}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {log.evidenceNote || t.noNote} · {formatDateTime(log.createdAt, lang)}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-bold ${
                              log.verifiedByAdmin
                                ? 'text-[#15965B]'
                                : log.isDispute
                                  ? 'text-rose-600'
                                  : 'text-amber-700'
                            }`}
                          >
                            {log.verifiedByAdmin
                              ? t.adminVerified
                              : log.isDispute
                                ? t.disputeFlagged
                                : t.playerSubmitted}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 9. PRIZE MANAGEMENT */}
              {section === 'prizes' && (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                  <div className="p-5 border-b border-slate-100">
                    <h2 className="font-display text-lg font-bold text-[#111827]">
                      {t.prizeMgmtTitle}
                    </h2>
                  </div>
                  {data.winners.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      {t.noWinnersRecorded}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.winners.map((w) => (
                        <div
                          key={w.id}
                          className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div>
                            <p className="text-sm font-bold text-[#111827]">
                              {w.username}{' '}
                              <span className="font-mono-nums text-xs font-normal text-slate-500">
                                ({w.carromPlayerId})
                              </span>
                            </p>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {w.placement === 'Champion'
                                ? t.champion
                                : w.placement === 'ThirdPlace'
                                  ? t.thirdPlace
                                  : t.runnerUp}{' '}
                              · {translateTournamentTitleById(w.tournamentId, w.tournamentTitle, lang)} ·{' '}
                              <span className="font-bold text-[#15965B] font-mono-nums">
                                {formatWinnerPrize(w, currency, lang)}
                              </span>
                            </p>
                            {w.payoutReference && (
                              <p className="text-xs font-mono-nums text-slate-500 mt-0.5">
                                {w.payoutReference}
                              </p>
                            )}
                          </div>
                          {w.payoutStatus === 'Distributed' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15965B]">
                              <CheckCircle2 className="w-4 h-4" />
                              {translatePayoutStatus(w.payoutStatus, lang)}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.markWinnerPayout(w.id);
                                onSuccess(
                                  lang === 'bn'
                                    ? 'প্রাইজ পরিশোধিত হিসেবে চিহ্নিত'
                                    : 'Prize Marked Distributed'
                                );
                                await refreshAll();
                              }}
                              className="min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl"
                            >
                              {t.markDistributed}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 10. APP SETTINGS (ORGANIZED CONTROL CENTER) */}
              {section === 'settings' && (
                <div className="max-w-4xl mx-auto space-y-4">
                  {/* Settings Header & Segmented Category Switcher */}
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
                    <div>
                      <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#111827]">
                        {t.settingsTitle}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">{t.settingsSubtitle}</p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-xl">
                      {(
                        [
                          { id: 'general', label: t.settingsTabGeneral },
                          { id: 'bot', label: t.settingsTabBot },
                          { id: 'security', label: t.settingsTabSecurity },
                          { id: 'backup', label: t.settingsTabBackup },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSettingsTab(tab.id)}
                          className={`min-h-[40px] px-3 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap truncate ${
                            settingsTab === tab.id
                              ? 'bg-white text-[#087443] shadow-xs'
                              : 'text-slate-600 hover:text-[#111827]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Tab 1: Payments & App Rules */}
                  {settingsTab === 'general' && (
                    <form
                      onSubmit={handleSaveSettings}
                      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-6"
                    >
                      <div className="space-y-4">
                        <h3 className="font-display text-sm font-bold text-[#111827]">
                          {t.settingsWalletSection}
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.bkashNumberLabel}
                            </label>
                            <input
                              type="text"
                              required
                              value={bkashNumber}
                              onChange={(e) => setBkashNumber(e.target.value)}
                              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.nagadNumberLabel}
                            </label>
                            <input
                              type="text"
                              required
                              value={nagadNumber}
                              onChange={(e) => setNagadNumber(e.target.value)}
                              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.currencySymbolLabel}
                            </label>
                            <input
                              type="text"
                              required
                              value={currencySymbol}
                              onChange={(e) => setCurrencySymbol(e.target.value)}
                              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="pt-5 border-t border-slate-100 space-y-4">
                        <h3 className="font-display text-sm font-bold text-[#111827]">
                          {t.settingsRulesSection}
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.publicAppUrlLabel}
                            </label>
                            <input
                              type="url"
                              value={publicAppUrl}
                              onChange={(e) => setPublicAppUrl(e.target.value)}
                              placeholder={t.publicAppUrlPlaceholder}
                              className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.adminPanelUrlLabel}
                            </label>
                            <input
                              type="url"
                              value={adminPanelUrl}
                              onChange={(e) => setAdminPanelUrl(e.target.value)}
                              placeholder={t.adminPanelUrlPlaceholder}
                              className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                            />
                            <p className="text-[11px] text-slate-500 mt-1">{t.adminPanelUrlDesc}</p>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.defaultPayInstrLabel}
                          </label>
                          <textarea
                            rows={3}
                            value={defaultPayInstr}
                            onChange={(e) => setDefaultPayInstr(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.fairPlayNoticeLabel}
                          </label>
                          <textarea
                            rows={2}
                            value={rulesNote}
                            onChange={(e) => setRulesNote(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-end">
                        <button
                          type="submit"
                          disabled={savingSettings}
                          className="min-h-[44px] px-6 py-2 text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {savingSettings ? t.saving : t.saveSettings}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Tab 2: WhatsApp Bot & Admin Inbox Alerts */}
                  {settingsTab === 'bot' && (
                    <form
                      onSubmit={handleSaveSettings}
                      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-6"
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm font-bold text-[#111827]">
                              {t.waAdminAlertPhoneLabel}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">{t.waAdminAlertPhoneDesc}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openFeaturePage('whatsapp')}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold text-[#087443] bg-[#E6F5ED] hover:bg-[#d5efe1] rounded-xl whitespace-nowrap shrink-0"
                          >
                            {t.adminNavWhatsapp}
                          </button>
                        </div>

                        <input
                          type="text"
                          value={adminWhatsappNumber}
                          onChange={(e) => setAdminWhatsappNumber(e.target.value)}
                          placeholder={t.waAdminAlertPhonePlaceholder}
                          className="w-full sm:max-w-md min-h-[44px] px-3.5 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                        />
                      </div>

                      <div className="pt-5 border-t border-slate-100 space-y-4">
                        <div>
                          <h3 className="font-display text-sm font-bold text-[#111827]">
                            {t.botIntegrationSettingsTitle}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {t.botIntegrationSettingsDesc}
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.waModeLabel}
                            </label>
                            <select
                              value={settingsBotMode}
                              onChange={(e) =>
                                setSettingsBotMode(
                                  e.target.value === 'external_api' ? 'external_api' : 'relay_sandbox'
                                )
                              }
                              className="w-full min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
                            >
                              <option value="relay_sandbox">{t.waModeRelay}</option>
                              <option value="external_api">{t.waModeExternal}</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {t.waApiUrlLabel}
                            </label>
                            <input
                              type="url"
                              value={settingsBotApiUrl}
                              onChange={(e) => setSettingsBotApiUrl(e.target.value)}
                              placeholder={t.waApiUrlPlaceholder}
                              className="w-full min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-xs font-semibold text-slate-700">
                              {t.waApiKeyLabel}
                            </label>
                            {data.whatsapp?.config.hasApiKey && (
                              <button
                                type="button"
                                onClick={() => {
                                  setClearBotApiKey((prev) => !prev);
                                  setSettingsBotApiKeyInput('');
                                }}
                                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg ${
                                  clearBotApiKey
                                    ? 'bg-rose-600 text-white'
                                    : 'text-rose-700 bg-rose-50 hover:bg-rose-100'
                                }`}
                              >
                                {t.clearSavedKeyBtn}
                              </button>
                            )}
                          </div>
                          <input
                            type="password"
                            value={settingsBotApiKeyInput}
                            onChange={(e) => {
                              setSettingsBotApiKeyInput(e.target.value);
                              if (e.target.value) setClearBotApiKey(false);
                            }}
                            placeholder={
                              data.whatsapp?.config.hasApiKey && !clearBotApiKey
                                ? `${t.waApiKeySaved} (${data.whatsapp.config.apiKeyPreview})`
                                : t.waApiKeyPlaceholder
                            }
                            autoComplete="new-password"
                            className="w-full min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-end">
                        <button
                          type="submit"
                          disabled={savingSettings}
                          className="min-h-[44px] px-6 py-2 text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {savingSettings ? t.saving : t.saveSettings}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Tab 3: Admin Passcode Security */}
                  {settingsTab === 'security' && (
                    <form
                      onSubmit={handleUpdatePasscode}
                      className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-5"
                    >
                      <div>
                        <h3 className="font-display text-base font-extrabold text-[#111827]">
                          {t.adminSecurityTitle}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">{t.adminSecurityDesc}</p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.currentPasscodeLabel}
                          </label>
                          <input
                            type="password"
                            required
                            value={currentPasscode}
                            onChange={(e) => setCurrentPasscode(e.target.value)}
                            autoComplete="current-password"
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.newPasscodeLabel}
                          </label>
                          <input
                            type="password"
                            required
                            minLength={8}
                            value={newPasscode}
                            onChange={(e) => setNewPasscode(e.target.value)}
                            autoComplete="new-password"
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-end">
                        <button
                          type="submit"
                          disabled={updatingPasscode}
                          className="min-h-[44px] px-5 py-2 text-xs sm:text-sm font-bold text-white bg-[#087443] hover:bg-[#15965B] rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {updatingPasscode ? t.updatingPasscode : t.updatePasscodeBtn}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Tab 4: Full Encrypted Backup & Restore */}
                  {settingsTab === 'backup' && (
                    <BackupRestoreCard
                      lang={lang}
                      storage={data.whatsapp?.storage}
                      onRestored={async () => {
                        await refreshAll();
                      }}
                      onSuccess={onSuccess}
                      onError={onError}
                    />
                  )}
                </div>
              )}

              {/* 11. WHATSAPP BOT */}
              {section === 'whatsapp' && (
                <WhatsAppBotPanel
                  lang={lang}
                  initialData={data.whatsapp}
                  onRefresh={refreshAll}
                  onSuccess={onSuccess}
                  onError={onError}
                />
              )}

              {/* 12. FULL BACKUP & RESTORE */}
              {section === 'backup' && (
                <BackupRestoreCard
                  lang={lang}
                  storage={data.whatsapp?.storage}
                  onRestored={async () => {
                    await refreshAll();
                  }}
                  onSuccess={onSuccess}
                  onError={onError}
                />
              )}
            </>
          )}
      </div>

      {/* Edit Tournament Modal */}
      {editingTournament && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-[#111827]">
                {t.editTournamentTitle}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTournament(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditTournament} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.titleFieldLabel}
                </label>
                <input
                  type="text"
                  required
                  value={editingTournament.title}
                  onChange={(e) =>
                    setEditingTournament({ ...editingTournament, title: e.target.value })
                  }
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t.entryFeeLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingTournament.entryFee}
                    onChange={(e) =>
                      setEditingTournament({
                        ...editingTournament,
                        entryFee: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t.capacityFieldLabel}
                  </label>
                  <input
                    type="number"
                    min={2}
                    value={editingTournament.maxCapacity}
                    onChange={(e) =>
                      setEditingTournament({
                        ...editingTournament,
                        maxCapacity: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              {renderPrizeConfigEditor({
                mode: editingTournament.prizeMode || 'cash',
                wCount: editingTournament.winnerCount || 2,
                pool: editingTournament.prizePool,
                tiers: editingTournament.prizeTiers || createDefaultPrizeTiers(3),
                onChangeMode: (nextMode) =>
                  setEditingTournament((prev) =>
                    prev ? { ...prev, prizeMode: nextMode } : prev
                  ),
                onChangeWinnerCount: (nextCount) =>
                  setEditingTournament((prev) =>
                    prev ? { ...prev, winnerCount: nextCount } : prev
                  ),
                onChangePool: (nextPool) =>
                  setEditingTournament((prev) =>
                    prev ? { ...prev, prizePool: nextPool } : prev
                  ),
                onChangeTiers: (nextTiers) =>
                  setEditingTournament((prev) =>
                    prev ? { ...prev, prizeTiers: nextTiers } : prev
                  ),
              })}
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {t.bannerImageUrlLabel}
                </label>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex items-center gap-3">
                  <div className="w-28 aspect-video rounded-lg overflow-hidden bg-slate-200 border border-slate-200 shrink-0">
                    <img
                      src={api.resolveAssetUrl(editingTournament.bannerUrl)}
                      alt={editingTournament.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <label className="h-9 px-3.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingEditBanner ? t.uploadingBanner : t.changeBannerBtn}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingEditBanner}
                      onChange={(e) => void handleBannerFileChange(e, 'edit')}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.descriptionLabel}
                </label>
                <textarea
                  rows={3}
                  value={editingTournament.description}
                  onChange={(e) =>
                    setEditingTournament({ ...editingTournament, description: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTournament(null)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-xl"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 text-sm font-bold text-white bg-[#15965B] rounded-xl"
                >
                  {t.saveChangesBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Verify Match Result Modal */}
      {verifyingMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-[#111827]">
                {t.verifyMatchTitle} #{formatNum(verifyingMatch.matchNumber, lang)}
              </h3>
              <button
                type="button"
                onClick={() => setVerifyingMatch(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleVerifyMatchSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                    {verifyingMatch.player1Username} ({t.scoreLabel})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={verifyP1Score}
                    onChange={(e) => setVerifyP1Score(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                    {verifyingMatch.player2Username} ({t.scoreLabel})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={verifyP2Score}
                    onChange={(e) => setVerifyP2Score(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {t.officialWinnerLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVerifyWinnerId(verifyingMatch.player1RegistrationId)}
                    className={`min-h-[44px] px-3 py-2 text-xs font-bold rounded-xl border truncate ${
                      verifyWinnerId === verifyingMatch.player1RegistrationId
                        ? 'bg-[#15965B] text-white border-[#15965B]'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {verifyingMatch.player1Username}
                  </button>
                  {verifyingMatch.player2RegistrationId && (
                    <button
                      type="button"
                      onClick={() =>
                        setVerifyWinnerId(verifyingMatch.player2RegistrationId || '')
                      }
                      className={`min-h-[44px] px-3 py-2 text-xs font-bold rounded-xl border truncate ${
                        verifyWinnerId === verifyingMatch.player2RegistrationId
                          ? 'bg-[#15965B] text-white border-[#15965B]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {verifyingMatch.player2Username}
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.refereeNoteLabel}
                </label>
                <input
                  type="text"
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder={t.refereeNotePlaceholder}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyingMatch(null)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-xl"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={verifyingSaving}
                  className="min-h-[44px] px-5 py-2 text-sm font-bold text-white bg-[#15965B] rounded-xl disabled:opacity-50"
                >
                  {verifyingSaving ? t.finalizingBtn : t.confirmOfficialResult}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Payment Reason Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-[#111827]">
              {t.rejectPaymentTitle} ({rejectTarget.transactionId})
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t.rejectionReasonLabel}
              </label>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-xl"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={handleRejectPayment}
                className="min-h-[44px] px-5 py-2 text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl"
              >
                {t.confirmRejectBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        lang={lang}
        destructive
        title={`${t.deleteBtn} "${deleteTarget ? translateTournamentTitleById(deleteTarget.id, deleteTarget.title, lang) : ''}"?`}
        description={t.deleteTournamentDesc}
        confirmLabel={t.deleteBtn}
        onConfirm={handleDeleteTournament}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        lang={lang}
        destructive
        title={`${t.cancel} "${cancelTarget ? translateTournamentTitleById(cancelTarget.id, cancelTarget.title, lang) : ''}"?`}
        description={t.cancelTournamentDesc}
        confirmLabel={t.cancel}
        onConfirm={() => cancelTarget && handleStatusChange(cancelTarget.id, 'Cancelled')}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
