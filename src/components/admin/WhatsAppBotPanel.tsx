import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, formatDateTime } from '../../lib/api';
import { formatNum, translations, type Lang } from '../../lib/i18n';
import type {
  WhatsAppAdminPayload,
  WhatsAppEventType,
  WhatsAppGroupInfo,
  WhatsAppToggleKey,
} from '../../types/tournament';
import { BackupRestoreCard } from './BackupRestoreCard';

interface WhatsAppBotPanelProps {
  lang: Lang;
  initialData?: WhatsAppAdminPayload;
  onRefresh: () => Promise<void>;
  onSuccess: (title: string, message?: string) => void;
  onError: (title: string, message?: string) => void;
}

const TEMPLATE_VARIABLES: Record<WhatsAppToggleKey, string[]> = {
  tournamentCreated: [
    '{{tournamentName}}',
    '{{entryFee}}',
    '{{prizePool}}',
    '{{maxCapacity}}',
    '{{startTime}}',
    '{{liveLink}}',
  ],
  playerApproved: [
    '{{playerMention}}',
    '{{playerName}}',
    '{{playerId}}',
    '{{tournamentName}}',
    '{{registeredCount}}',
  ],
  lotteryPublished: ['{{tournamentName}}', '{{roundLabel}}', '{{matchList}}'],
  matchLiveUpdates: ['{{tournamentName}}', '{{roundLabel}}', '{{matchTitle}}', '{{matchStatus}}', '{{liveLink}}'],
  winnerLoserList: ['{{tournamentName}}', '{{roundLabel}}', '{{scoreLine}}', '{{winnerList}}', '{{eliminatedList}}'],
  championAnnouncement: [
    '{{tournamentName}}',
    '{{championMention}}',
    '{{championName}}',
    '{{championId}}',
    '{{championPrize}}',
    '{{runnerUpMention}}',
    '{{runnerUpName}}',
    '{{runnerUpPrize}}',
  ],
  paymentPendingAdminDm: [
    '{{tournamentName}}',
    '{{playerName}}',
    '{{playerId}}',
    '{{contactNumber}}',
    '{{method}}',
    '{{amount}}',
    '{{senderNumber}}',
    '{{transactionId}}',
    '{{proofNote}}',
    '{{adminLink}}',
  ],
};

export function WhatsAppBotPanel({
  lang,
  initialData,
  onRefresh,
  onSuccess,
  onError,
}: WhatsAppBotPanelProps) {
  const t = translations[lang];
  const [payload, setPayload] = useState<WhatsAppAdminPayload | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);

  // Link Device (8-Digit Pairing) & Advanced External Bot state
  const [connectionMode, setConnectionMode] = useState<'external_api' | 'relay_sandbox'>(
    initialData?.config.connectionMode ?? 'relay_sandbox'
  );
  const [botName, setBotName] = useState(initialData?.config.botName ?? 'T ARENA Official Bot');
  const [botPhoneNumber, setBotPhoneNumber] = useState(
    initialData?.config.botPhoneNumber ?? '+8801700900112'
  );
  const [botApiUrl, setBotApiUrl] = useState(initialData?.config.botApiUrl ?? '');
  const [botApiKeyInput, setBotApiKeyInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [showLinkNewForm, setShowLinkNewForm] = useState(false);
  const [showAdvancedServer, setShowAdvancedServer] = useState(
    initialData?.config.connectionMode === 'external_api'
  );
  const [enteredCode, setEnteredCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Group Setup state
  const [groupInputMode, setGroupInputMode] = useState<'select' | 'custom'>('select');
  const [customGroupId, setCustomGroupId] = useState('');
  const [customGroupName, setCustomGroupName] = useState('');
  const [confirmCustomPermission, setConfirmCustomPermission] = useState(false);
  const [linkingGroup, setLinkingGroup] = useState(false);

  // Template state
  const [activeTemplateKey, setActiveTemplateKey] = useState<WhatsAppToggleKey>('tournamentCreated');
  const [templatesDraft, setTemplatesDraft] = useState<Record<WhatsAppToggleKey, string>>(
    initialData?.config.templates ?? {
      tournamentCreated: '',
      playerApproved: '',
      lotteryPublished: '',
      matchLiveUpdates: '',
      winnerLoserList: '',
      championAnnouncement: '',
      paymentPendingAdminDm: '',
    }
  );
  const [savingTemplates, setSavingTemplates] = useState(false);

  // Admin Inbox Alert Phone state
  const [adminAlertPhone, setAdminAlertPhone] = useState(
    initialData?.config.adminAlertPhone ?? ''
  );
  const [savingAdminPhone, setSavingAdminPhone] = useState(false);

  // Test Message & History state
  const [testMessageText, setTestMessageText] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [logFilter, setLogFilter] = useState<'All' | 'Sent' | 'Failed' | 'Queued'>('All');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);

  const syncFromPayload = (next: WhatsAppAdminPayload) => {
    setPayload(next);
    setConnectionMode(next.config.connectionMode);
    setBotName(next.config.botName);
    setBotPhoneNumber(next.config.pairingPhoneNumber || next.config.botPhoneNumber);
    setBotApiUrl(next.config.botApiUrl);
    if (next.config.connectionMode === 'external_api') {
      setShowAdvancedServer(true);
    }
    setTemplatesDraft({ ...next.config.templates });
    setAdminAlertPhone(next.config.adminAlertPhone || '');
  };

  useEffect(() => {
    if (initialData) {
      syncFromPayload(initialData);
      setLoading(false);
      return;
    }
    let mounted = true;
    const fetchStatus = async () => {
      try {
        const res = await api.getWhatsAppStatus();
        if (mounted) syncFromPayload(res);
      } catch (err) {
        if (mounted) {
          onError(
            lang === 'bn' ? 'হোয়াটসঅ্যাপ তথ্য লোড ব্যর্থ' : 'Failed to load WhatsApp Bot status',
            err instanceof Error ? err.message : undefined
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void fetchStatus();
    return () => {
      mounted = false;
    };
  }, [initialData]);

  // Countdown timer + live polling for real WhatsApp Linked Devices handshake
  const pairingStatus = payload?.config.pairingStatus;
  const pairingExpiresAt = payload?.config.pairingExpiresAt;

  useEffect(() => {
    if (pairingStatus !== 'awaiting_code' || !pairingExpiresAt) {
      setSecondsLeft(0);
      return;
    }
    const updateRemaining = () => {
      const diffSec = Math.max(
        0,
        Math.ceil((new Date(pairingExpiresAt).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(diffSec);
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);

    let active = true;
    const poll = window.setInterval(async () => {
      try {
        const res = await api.getWhatsAppStatus();
        if (!active) return;
        syncFromPayload(res);
        if (res.config.botConnected && res.config.pairingStatus === 'linked') {
          onSuccess(
            lang === 'bn' ? 'হোয়াটসঅ্যাপ ডিভাইস কানেক্ট হয়েছে!' : 'WhatsApp Device Linked!',
            res.config.linkedDeviceName || res.config.botPhoneNumber
          );
          await onRefresh();
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearInterval(poll);
    };
  }, [pairingStatus, pairingExpiresAt]);

  const handleReload = async () => {
    try {
      const res = await api.getWhatsAppStatus();
      syncFromPayload(res);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'রিফ্রেশ ব্যর্থ' : 'Refresh failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleRequestPairCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setConnecting(true);
    try {
      const res = await api.requestWhatsAppPairCode({
        phoneNumber: botPhoneNumber.trim(),
        botName: botName.trim() || undefined,
        connectionMode,
        botApiUrl: connectionMode === 'external_api' ? botApiUrl.trim() : undefined,
        botApiKey: botApiKeyInput.trim() ? botApiKeyInput.trim() : undefined,
      });
      setBotApiKeyInput('');
      setEnteredCode('');
      setCopiedCode(false);
      setShowLinkNewForm(false);
      syncFromPayload(res);
      onSuccess(
        lang === 'bn' ? '৮-ডিজিট লিংক কোড তৈরি হয়েছে' : '8-Digit Link Code Generated',
        res.config.pairingCode
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'কোড তৈরি করা যায়নি' : 'Failed to Generate Link Code',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleVerifyPairCode = async (e: FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    try {
      const res = await api.verifyWhatsAppPairCode(enteredCode.trim() || undefined);
      setEnteredCode('');
      setShowLinkNewForm(false);
      syncFromPayload(res);
      onSuccess(
        lang === 'bn' ? 'হোয়াটসঅ্যাপ ডিভাইস লিংক হয়েছে' : 'WhatsApp Device Linked',
        res.config.linkedDeviceName || res.config.botPhoneNumber
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'ডিভাইস লিংক যাচাই ব্যর্থ' : 'Device Linking Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleCancelPair = async () => {
    setConnecting(true);
    try {
      const res = await api.cancelWhatsAppPair();
      setEnteredCode('');
      setShowLinkNewForm(false);
      syncFromPayload(res);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'বাতিল ব্যর্থ' : 'Cancel Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleCopyPairCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code.replace('-', ''));
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onError(lang === 'bn' ? 'কপি করা যায়নি' : 'Unable to copy code');
    }
  };

  const handleSyncGroups = async () => {
    setLinkingGroup(true);
    try {
      const res = await api.syncWhatsAppGroups();
      syncFromPayload(res);
      onSuccess(
        lang === 'bn' ? 'গ্রুপ তালিকা আপডেট হয়েছে' : 'WhatsApp Groups Synced',
        lang === 'bn'
          ? `মোট ${formatNum(res.config.availableGroups.length, lang)}টি গ্রুপ পাওয়া গেছে`
          : `${res.config.availableGroups.length} group(s) found`
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'গ্রুপ রিফ্রেশ ব্যর্থ' : 'Group Sync Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLinkingGroup(false);
    }
  };

  const handleDisconnect = async () => {
    setConnecting(true);
    try {
      const res = await api.disconnectWhatsAppBot(
        lang === 'bn' ? 'অ্যাডমিন দ্বারা ডিভাইস আনলিংক করা হয়েছে' : 'Device unlinked manually by Admin'
      );
      setShowLinkNewForm(false);
      syncFromPayload(res);
      onSuccess(
        lang === 'bn' ? 'ডিভাইস আনলিংক হয়েছে' : 'Device Unlinked',
        lang === 'bn'
          ? 'নতুন মেসেজগুলো কিউ-তে জমা থাকবে।'
          : 'Outgoing updates will queue until linked again.'
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'আনলিংক ব্যর্থ' : 'Unlink Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSelectExistingGroup = async (group: WhatsAppGroupInfo) => {
    if (!group.botJoined || !group.canSendMessages) {
      onError(
        lang === 'bn' ? 'অনুমতি নেই' : 'Permission Required',
        t.waCannotLinkReadOnly
      );
      return;
    }
    setLinkingGroup(true);
    try {
      const res = await api.selectWhatsAppGroup({
        groupId: group.id,
        groupName: group.name,
        confirmPermission: true,
      });
      syncFromPayload(res);
      onSuccess(
        lang === 'bn' ? 'গ্রুপ সংযুক্ত হয়েছে' : 'Group Linked',
        `${group.name}`
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'গ্রুপ যুক্ত করা যায়নি' : 'Group Link Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLinkingGroup(false);
    }
  };

  const handleLinkCustomGroup = async (e: FormEvent) => {
    e.preventDefault();
    setLinkingGroup(true);
    try {
      const res = await api.selectWhatsAppGroup({
        groupId: customGroupId.trim(),
        groupName: customGroupName.trim() || undefined,
        confirmPermission: confirmCustomPermission,
      });
      syncFromPayload(res);
      setCustomGroupId('');
      setCustomGroupName('');
      setConfirmCustomPermission(false);
      onSuccess(
        lang === 'bn' ? 'গ্রুপ অনুমোদিত হয়েছে' : 'Group Authorized',
        res.config.selectedGroupName
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'গ্রুপ সংযোগ ব্যর্থ' : 'Group Authorization Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLinkingGroup(false);
    }
  };

  const handleToggleMaster = async () => {
    if (!payload) return;
    try {
      const res = await api.updateWhatsAppSettings({
        notificationsEnabled: !payload.config.notificationsEnabled,
      });
      syncFromPayload(res);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'সেটিংস আপডেট ব্যর্থ' : 'Settings update failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleToggleSimulateFailure = async () => {
    if (!payload) return;
    try {
      const res = await api.updateWhatsAppSettings({
        simulateSendFailure: !payload.config.simulateSendFailure,
      });
      syncFromPayload(res);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'সেটিংস আপডেট ব্যর্থ' : 'Settings update failed',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleToggleEvent = async (key: WhatsAppToggleKey) => {
    if (!payload) return;
    try {
      const res = await api.updateWhatsAppSettings({
        events: { [key]: !payload.config.events[key] },
      });
      syncFromPayload(res);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'ইভেন্ট টগল ব্যর্থ' : 'Failed to update event toggle',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleSaveAdminPhone = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAdminPhone(true);
    try {
      const res = await api.updateWhatsAppSettings({
        adminAlertPhone: adminAlertPhone.trim(),
      });
      syncFromPayload(res);
      onSuccess(
        lang === 'bn'
          ? 'অ্যাডমিন হোয়াটসঅ্যাপ নম্বর সংরক্ষিত হয়েছে'
          : 'Admin WhatsApp Number Saved'
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'নম্বর সংরক্ষণ ব্যর্থ' : 'Failed to save admin number',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingAdminPhone(false);
    }
  };

  const handleSaveTemplates = async () => {
    setSavingTemplates(true);
    try {
      const res = await api.updateWhatsAppSettings({ templates: templatesDraft });
      syncFromPayload(res);
      onSuccess(lang === 'bn' ? 'টেমপ্লেট সংরক্ষিত হয়েছে' : 'Templates Saved');
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'টেমপ্লেট সংরক্ষণ ব্যর্থ' : 'Failed to save templates',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingTemplates(false);
    }
  };

  const handleResetTemplates = async () => {
    setSavingTemplates(true);
    try {
      const res = await api.updateWhatsAppSettings({ resetTemplates: true });
      syncFromPayload(res);
      onSuccess(lang === 'bn' ? 'ডিফল্ট টেমপ্লেট ফিরিয়ে আনা হয়েছে' : 'Templates Reset to Defaults');
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'রিসেট ব্যর্থ' : 'Failed to reset templates',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingTemplates(false);
    }
  };

  const handleSendTest = async (e: FormEvent) => {
    e.preventDefault();
    setSendingTest(true);
    try {
      const res = await api.sendWhatsAppTest(testMessageText.trim() || undefined);
      syncFromPayload({ config: res.config, messages: res.messages, stats: res.stats });
      if (res.result.sent) {
        onSuccess(
          lang === 'bn' ? 'টেস্ট মেসেজ পাঠানো হয়েছে' : 'Test Message Sent',
          res.config.selectedGroupName
        );
        setTestMessageText('');
      } else {
        onError(
          lang === 'bn' ? 'টেস্ট মেসেজ কিউ-তে রাখা হয়েছে' : 'Test Message Queued / Failed',
          res.result.error
        );
      }
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'টেস্ট মেসেজ ব্যর্থ' : 'Test Message Error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSendingTest(false);
    }
  };

  const handleRetrySingle = async (id: string) => {
    setRetryingId(id);
    try {
      const res = await api.retryWhatsAppMessage(id);
      syncFromPayload({ config: res.config, messages: res.messages, stats: res.stats });
      if (res.ok) {
        onSuccess(lang === 'bn' ? 'মেসেজ সফলভাবে পাঠানো হয়েছে' : 'Message Delivered on Retry');
      } else {
        onError(lang === 'bn' ? 'পুনরায় পাঠানো ব্যর্থ' : 'Retry Failed', res.error);
      }
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'রিট্রাই ব্যর্থ' : 'Retry Error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryAll = async () => {
    setRetryingAll(true);
    try {
      const res = await api.retryAllWhatsAppMessages();
      syncFromPayload({ config: res.config, messages: res.messages, stats: res.stats });
      onSuccess(
        lang === 'bn' ? 'রিট্রাই সম্পন্ন' : 'Retry Queue Processed',
        lang === 'bn'
          ? `সফল: ${formatNum(res.summary.succeeded, lang)}, ব্যর্থ: ${formatNum(res.summary.failed, lang)}`
          : `Succeeded: ${res.summary.succeeded}, Failed: ${res.summary.failed}`
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'সব রিট্রাই ব্যর্থ' : 'Retry All Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setRetryingAll(false);
    }
  };

  if (loading || !payload) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 animate-pulse space-y-4">
        <div className="h-6 w-56 bg-slate-200 rounded-lg" />
        <div className="h-28 bg-slate-200 rounded-xl" />
        <div className="h-44 bg-slate-200 rounded-xl" />
      </div>
    );
  }

  const { config, messages, stats } = payload;
  const filteredMessages = messages.filter((m) =>
    logFilter === 'All' ? true : m.status === logFilter
  );

  const eventToggleItems: Array<{ key: WhatsAppToggleKey; title: string; desc: string }> = [
    { key: 'tournamentCreated', title: t.waEvtTournamentCreated, desc: t.waEvtTournamentCreatedDesc },
    {
      key: 'paymentPendingAdminDm',
      title: t.waEvtPaymentPendingAdminDm,
      desc: t.waEvtPaymentPendingAdminDmDesc,
    },
    { key: 'playerApproved', title: t.waEvtPlayerApproved, desc: t.waEvtPlayerApprovedDesc },
    { key: 'lotteryPublished', title: t.waEvtLotteryPublished, desc: t.waEvtLotteryPublishedDesc },
    { key: 'matchLiveUpdates', title: t.waEvtMatchLiveUpdates, desc: t.waEvtMatchLiveUpdatesDesc },
    { key: 'winnerLoserList', title: t.waEvtWinnerLoserList, desc: t.waEvtWinnerLoserListDesc },
    {
      key: 'championAnnouncement',
      title: t.waEvtChampionAnnouncement,
      desc: t.waEvtChampionAnnouncementDesc,
    },
  ];

  const getEventLabel = (eventType: WhatsAppEventType): string => {
    return t.waEventLabels[eventType] || eventType;
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary Strip */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#15965B]" />
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#111827]">
              {t.waTitle}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{t.waSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
              config.botConnected
                ? 'bg-[#E6F5ED] text-[#087443]'
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {config.botConnected ? (
              <Wifi className="w-3.5 h-3.5" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" />
            )}
            {config.botConnected ? t.waStatusConnected : t.waStatusDisconnected}
          </span>
          <button
            type="button"
            onClick={() =>
              document.getElementById('wa-backup-restore-card')?.scrollIntoView({ behavior: 'smooth' })
            }
            className="min-h-[34px] px-3 py-1.5 text-xs font-bold text-[#087443] bg-[#E6F5ED] hover:bg-[#d5efe1] rounded-xl inline-flex items-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5" />
            {lang === 'bn' ? 'সেশন ব্যাকআপ' : 'Backup & Restore'}
          </button>
          <button
            type="button"
            onClick={handleReload}
            className="min-h-[34px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {formatNum(stats.sentCount, lang)} {t.waStatusSent}
          </button>
        </div>
      </div>

      {/* Disconnect or Permission Warning Card */}
      {(!config.botConnected || !config.groupAuthorized || !config.canSendToGroup) && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs text-rose-900 space-y-1">
            <p className="font-bold text-sm">{t.waDisconnectAlertTitle}</p>
            {!config.botConnected && <p>{t.waDisconnectedBanner}</p>}
            {(!config.groupAuthorized || !config.canSendToGroup) && (
              <p>{t.waUnauthorizedBanner}</p>
            )}
            {config.lastDisconnectReason && (
              <p className="text-rose-700 font-medium">
                {t.reasonLabel} {config.lastDisconnectReason}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 1. Link WhatsApp Device (8-Digit Code System) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#15965B]" />
              <h3 className="font-display text-base font-bold text-[#111827]">
                {t.waLinkDeviceTitle}
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{t.waLinkDeviceDesc}</p>
          </div>
          {config.lastHeartbeatAt && (
            <span className="text-[11px] text-slate-500">
              {t.waLastHeartbeat}: {formatDateTime(config.lastHeartbeatAt, lang)}
            </span>
          )}
        </div>

        {config.pairingStatus === 'awaiting_code' && config.pairingCode ? (
          /* State B: Active 8-Digit Pairing Code View */
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#15965B]/30 bg-[#F6FBF8] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#087443] uppercase tracking-wider">
                  {t.waYour8DigitCode}
                </span>
                <span className="text-xs font-semibold font-mono-nums text-slate-600">
                  {t.waCodeExpiresIn}:{' '}
                  <span className={secondsLeft <= 30 ? 'text-rose-600 font-bold' : 'text-[#087443] font-bold'}>
                    {formatNum(Math.floor(secondsLeft / 60), lang).padStart(2, lang === 'bn' ? '০' : '0')}:
                    {formatNum(secondsLeft % 60, lang).padStart(2, lang === 'bn' ? '০' : '0')}
                  </span>
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <KeyRound className="w-5 h-5 text-[#15965B] shrink-0" />
                  <span className="font-mono-nums text-2xl sm:text-3xl font-extrabold tracking-[0.18em] text-[#111827] select-all">
                    {config.pairingCode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyPairCode(config.pairingCode!)}
                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 hover:bg-[#E6F5ED] hover:border-[#15965B]/40 text-slate-700 hover:text-[#087443] inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#15965B]" />
                      {t.waCodeCopied}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {t.waCopyCodeBtn}
                    </>
                  )}
                </button>
              </div>

              <div className="text-xs text-slate-600 space-y-1 pt-1">
                <p className="font-bold text-[#111827]">{t.waLinkStepsTitle}</p>
                <p>{t.waLinkStep1}</p>
                <p>{t.waLinkStep2}</p>
                <p>{t.waLinkStep3}</p>
              </div>

              <div className="flex items-center gap-2 text-xs font-medium text-[#087443] bg-white border border-[#15965B]/20 rounded-xl px-3 py-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{t.waAutoCheckingNote}</span>
              </div>
            </div>

            <form onSubmit={handleVerifyPairCode} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.waConfirmCodeLabel}
                </label>
                <input
                  type="text"
                  maxLength={12}
                  value={enteredCode}
                  onChange={(e) => setEnteredCode(e.target.value)}
                  placeholder={t.waConfirmCodePlaceholder}
                  className="w-full sm:max-w-xs min-h-[42px] px-3 py-2 text-sm font-mono-nums tracking-wider border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => handleRequestPairCode()}
                    className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {t.waNewCodeBtn}
                  </button>
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleCancelPair}
                    className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl disabled:opacity-50"
                  >
                    {t.cancel}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={connecting || secondsLeft === 0}
                  className="min-h-[40px] px-5 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {connecting ? t.waVerifyingDevice : t.waVerifyDeviceBtn}
                </button>
              </div>
            </form>
          </div>
        ) : config.botConnected && config.pairingStatus === 'linked' && !showLinkNewForm ? (
          /* State A: Linked Device Summary */
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#15965B]/25 bg-[#F6FBF8] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#087443]">{t.waLinkedDeviceLabel}</p>
                <p className="text-sm font-bold text-[#111827] mt-0.5 break-all">
                  {config.linkedDeviceName || config.botPhoneNumber}
                </p>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#087443] mt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t.waDeviceLinkedBadge}
                </span>
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500">{t.waBotNameLabel}</p>
                <p className="text-sm font-bold text-[#111827] mt-0.5">{config.botName}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {config.connectionMode === 'external_api' ? t.waModeExternal : t.waModeRelay}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500">{t.waLinkedAtLabel}</p>
                <p className="text-xs font-semibold text-[#111827] mt-0.5">
                  {config.linkedAt ? formatDateTime(config.linkedAt, lang) : '—'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={connecting}
                onClick={() => setShowLinkNewForm(true)}
                className="min-h-[40px] px-4 py-2 text-xs font-bold text-[#087443] bg-[#E6F5ED] hover:bg-[#d5efe1] rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {t.waLinkNewDeviceBtn}
              </button>
              <button
                type="button"
                disabled={connecting}
                onClick={handleDisconnect}
                className="min-h-[40px] px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl disabled:opacity-50"
              >
                {t.waDisconnectBtn}
              </button>
            </div>
          </div>
        ) : (
          /* State C: Phone Number Input & Request 8-Digit Code */
          <form onSubmit={handleRequestPairCode} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.waLinkPhoneLabel}
                </label>
                <input
                  type="text"
                  required
                  value={botPhoneNumber}
                  onChange={(e) => setBotPhoneNumber(e.target.value)}
                  placeholder={t.waLinkPhonePlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm font-mono-nums border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.waBotNameLabel}
                </label>
                <input
                  type="text"
                  value={botName}
                  onChange={(e) => setBotName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            {/* Collapsible Advanced External Bot Server Section */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setShowAdvancedServer((prev) => !prev)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#15965B]" />
                  {t.waAdvancedServerToggle}
                </span>
                {showAdvancedServer ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showAdvancedServer && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-200/70">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setConnectionMode('relay_sandbox')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        connectionMode === 'relay_sandbox'
                          ? 'bg-[#E6F5ED] border-[#15965B] text-[#087443]'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <p className="text-xs font-bold">{t.waModeRelay}</p>
                      <p className="text-[11px] opacity-80 mt-0.5">Direct WhatsApp Multi-Device</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConnectionMode('external_api')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        connectionMode === 'external_api'
                          ? 'bg-[#E6F5ED] border-[#15965B] text-[#087443]'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <p className="text-xs font-bold">{t.waModeExternal}</p>
                      <p className="text-[11px] opacity-80 mt-0.5">WhatsApp Bot REST Backend</p>
                    </button>
                  </div>

                  {connectionMode === 'external_api' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {t.waApiUrlLabel}
                        </label>
                        <input
                          type="url"
                          required={connectionMode === 'external_api'}
                          value={botApiUrl}
                          onChange={(e) => setBotApiUrl(e.target.value)}
                          placeholder={t.waApiUrlPlaceholder}
                          className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          <span className="inline-flex items-center gap-1">
                            <Lock className="w-3 h-3 text-[#15965B]" />
                            {t.waApiKeyLabel}
                          </span>
                        </label>
                        <input
                          type="password"
                          value={botApiKeyInput}
                          onChange={(e) => setBotApiKeyInput(e.target.value)}
                          placeholder={
                            config.hasApiKey
                              ? `${t.waApiKeySaved} (${config.apiKeyPreview})`
                              : t.waApiKeyPlaceholder
                          }
                          autoComplete="new-password"
                          className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
                        />
                        {config.envConfigured && (
                          <p className="text-[11px] text-[#087443] mt-1">{t.waEnvConfiguredNote}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {showLinkNewForm && (
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => setShowLinkNewForm(false)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-50"
                >
                  {t.cancel}
                </button>
              )}
              <button
                type="submit"
                disabled={connecting}
                className="min-h-[40px] px-5 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4" />
                {connecting ? t.waGeneratingCode : t.waGenerateCodeBtn}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 2. Full Encrypted Session & Settings Backup & Restore */}
      <BackupRestoreCard
        lang={lang}
        storage={payload.storage}
        onRestored={async (wa) => {
          syncFromPayload(wa);
          await onRefresh();
        }}
        onSuccess={onSuccess}
        onError={onError}
      />

      {/* 3. Group Selection & Permission Verification */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#15965B]" />
              <h3 className="font-display text-base font-bold text-[#111827]">
                {t.waGroupSectionTitle}
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{t.waGroupSectionDesc}</p>
          </div>

          {config.selectedGroupId && (
            <div className="bg-[#F6FBF8] border border-[#15965B]/25 rounded-xl px-3 py-1.5 text-right">
              <p className="text-[10px] font-semibold text-[#087443]">{t.waActiveGroupLabel}</p>
              <p className="text-xs font-bold text-[#111827]">{config.selectedGroupName}</p>
              <p className="text-[10px] font-mono-nums text-slate-500">{config.selectedGroupId}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setGroupInputMode('select')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                groupInputMode === 'select'
                  ? 'bg-[#15965B] text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {t.waSelectGroupTab}
            </button>
            <button
              type="button"
              onClick={() => setGroupInputMode('custom')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                groupInputMode === 'custom'
                  ? 'bg-[#15965B] text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {t.waCustomGroupTab}
            </button>
          </div>

          <button
            type="button"
            disabled={linkingGroup || !config.botConnected}
            onClick={handleSyncGroups}
            className="min-h-[34px] px-3 py-1.5 text-xs font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#d5efe1] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${linkingGroup ? 'animate-spin' : ''}`} />
            {t.waSyncGroupsBtn}
          </button>
        </div>

        {groupInputMode === 'select' ? (
          <div className="space-y-2">
            {config.availableGroups.length === 0 ? (
              <p className="text-xs text-slate-500 py-5 text-center border border-dashed border-slate-200 rounded-xl">
                {t.waNoGroupsSynced}
              </p>
            ) : (
              config.availableGroups.map((grp) => {
              const isSelected = config.selectedGroupId === grp.id;
              const allowed = grp.botJoined && grp.canSendMessages;
              return (
                <div
                  key={grp.id}
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    isSelected
                      ? 'bg-[#E6F5ED]/60 border-[#15965B]'
                      : allowed
                        ? 'bg-white border-slate-200'
                        : 'bg-slate-50 border-slate-200 opacity-85'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#111827] truncate">{grp.name}</p>
                      {grp.participantCount > 0 && (
                        <span className="text-[11px] text-slate-500 font-mono-nums">
                          {formatNum(grp.participantCount, lang)} {t.waMembersCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono-nums text-slate-500 truncate">{grp.id}</p>
                    <p
                      className={`text-[11px] font-semibold mt-1 inline-flex items-center gap-1 ${
                        allowed ? 'text-[#087443]' : 'text-rose-700'
                      }`}
                    >
                      {allowed ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t.waPermissionGranted}
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3.5 h-3.5" />
                          {!grp.botJoined ? t.waBotNotJoined : t.waPermissionMissing}
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={linkingGroup || !allowed || isSelected}
                    onClick={() => handleSelectExistingGroup(grp)}
                    className={`min-h-[38px] px-4 py-1.5 text-xs font-bold rounded-xl shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#087443] text-white'
                        : allowed
                          ? 'bg-[#15965B] hover:bg-[#087443] text-white'
                          : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {isSelected ? t.confirmed : t.waLinkGroupBtn}
                  </button>
                </div>
              );
            })
            )}
          </div>
        ) : (
          <form onSubmit={handleLinkCustomGroup} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.waGroupIdLabel}
                </label>
                <input
                  type="text"
                  required
                  value={customGroupId}
                  onChange={(e) => setCustomGroupId(e.target.value)}
                  placeholder={t.waGroupIdPlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm font-mono-nums border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t.waGroupNameLabel}
                </label>
                <input
                  type="text"
                  value={customGroupName}
                  onChange={(e) => setCustomGroupName(e.target.value)}
                  placeholder={t.waGroupNamePlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmCustomPermission}
                onChange={(e) => setConfirmCustomPermission(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#15965B]"
              />
              <span>{t.waConfirmPermissionLabel}</span>
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={linkingGroup || !confirmCustomPermission || customGroupId.trim().length < 5}
                className="min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl disabled:opacity-50"
              >
                {t.waLinkGroupBtn}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 3. Master & Per-Event Notification Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#15965B]" />
          <h3 className="font-display text-base font-bold text-[#111827]">{t.waControlsTitle}</h3>
        </div>

        {/* Master Switch */}
        <div className="p-3.5 rounded-xl bg-[#F6FBF8] border border-[#15965B]/20 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[#111827]">{t.waMasterToggleLabel}</p>
            <p className="text-xs text-slate-600">{t.waMasterToggleDesc}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.notificationsEnabled}
            onClick={handleToggleMaster}
            className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
              config.notificationsEnabled ? 'bg-[#15965B]' : 'bg-slate-300'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                config.notificationsEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Admin WhatsApp Inbox Number for Pending Payment Alerts */}
        <form
          onSubmit={handleSaveAdminPhone}
          className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2"
        >
          <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
            <div className="flex-1">
              <label className="block text-xs font-bold text-[#111827] mb-1">
                {t.waAdminAlertPhoneLabel}
              </label>
              <input
                type="text"
                value={adminAlertPhone}
                onChange={(e) => setAdminAlertPhone(e.target.value)}
                placeholder={t.waAdminAlertPhonePlaceholder}
                className="w-full min-h-[38px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums bg-white border border-slate-200 rounded-xl"
              />
            </div>
            <button
              type="submit"
              disabled={savingAdminPhone}
              className="min-h-[38px] px-4 py-1.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {t.waSaveAdminPhoneBtn}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">{t.waAdminAlertPhoneDesc}</p>
        </form>

        {/* Per-Event Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {eventToggleItems.map((item) => {
            const enabled = config.events[item.key];
            return (
              <div
                key={item.key}
                className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#111827]">{item.title}</p>
                  <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => handleToggleEvent(item.key)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                    enabled ? 'bg-[#15965B]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        {/* Retry Queue Failure Simulation Toggle */}
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-amber-900">{t.waSimulateFailureLabel}</p>
            <p className="text-[11px] text-amber-800">{t.waSimulateFailureDesc}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.simulateSendFailure}
            onClick={handleToggleSimulateFailure}
            className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
              config.simulateSendFailure ? 'bg-amber-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                config.simulateSendFailure ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* 4. Message Template Editor + Test Sender */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#111827]">
              {t.waTemplatesTitle}
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingTemplates}
                onClick={handleResetTemplates}
                className="min-h-[34px] px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t.waResetTemplatesBtn}
              </button>
              <button
                type="button"
                disabled={savingTemplates}
                onClick={handleSaveTemplates}
                className="min-h-[34px] px-3 py-1 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg inline-flex items-center gap-1"
              >
                <Save className="w-3.5 h-3.5" />
                {t.waSaveTemplatesBtn}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {eventToggleItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTemplateKey(item.key)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors ${
                  activeTemplateKey === item.key
                    ? 'bg-[#E6F5ED] border-[#15965B] text-[#087443]'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                {item.title}
              </button>
            ))}
          </div>

          <textarea
            rows={6}
            value={templatesDraft[activeTemplateKey] || ''}
            onChange={(e) =>
              setTemplatesDraft((prev) => ({
                ...prev,
                [activeTemplateKey]: e.target.value,
              }))
            }
            className="w-full px-3 py-2.5 text-xs font-mono-nums border border-slate-200 rounded-xl leading-relaxed"
          />

          <div className="space-y-1">
            <p className="text-[11px] text-slate-500">{t.waTemplatesDesc}</p>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_VARIABLES[activeTemplateKey].map((variable) => (
                <button
                  key={variable}
                  type="button"
                  onClick={() =>
                    setTemplatesDraft((prev) => ({
                      ...prev,
                      [activeTemplateKey]: `${prev[activeTemplateKey] || ''} ${variable}`,
                    }))
                  }
                  className="px-2 py-0.5 text-[10.5px] font-mono-nums bg-slate-100 hover:bg-[#E6F5ED] text-slate-700 hover:text-[#087443] rounded-md"
                >
                  {variable}
                </button>
              ))}
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSendTest}
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-3 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#111827]">{t.waTestTitle}</h3>
            <p className="text-xs text-slate-500">
              {t.waActiveGroupLabel}:{' '}
              <span className="font-bold text-[#111827]">
                {config.selectedGroupName || config.selectedGroupId || '—'}
              </span>
            </p>
            <textarea
              rows={5}
              value={testMessageText}
              onChange={(e) => setTestMessageText(e.target.value)}
              placeholder={t.waTestPlaceholder}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={sendingTest}
            className="w-full min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {sendingTest ? t.waSendingTest : t.waSendTestBtn}
          </button>
        </form>
      </div>

      {/* 5. Delivery Queue & Message History */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#111827]">{t.waHistoryTitle}</h3>
            <p className="text-xs text-slate-500 font-mono-nums mt-0.5">
              {t.waStatusSent}: {formatNum(stats.sentCount, lang)} · {t.waStatusFailed}:{' '}
              {formatNum(stats.failedCount, lang)} · {t.waStatusQueued}:{' '}
              {formatNum(stats.queuedCount, lang)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['All', 'Sent', 'Failed', 'Queued'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setLogFilter(status)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                  logFilter === status
                    ? 'bg-[#15965B] text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {status === 'All'
                  ? t.waFilterAll
                  : status === 'Sent'
                    ? t.waStatusSent
                    : status === 'Failed'
                      ? t.waStatusFailed
                      : t.waStatusQueued}
              </button>
            ))}
            {stats.failedCount > 0 && (
              <button
                type="button"
                disabled={retryingAll}
                onClick={handleRetryAll}
                className="min-h-[34px] px-3 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retryingAll ? 'animate-spin' : ''}`} />
                {t.waRetryAllBtn} ({formatNum(stats.failedCount, lang)})
              </button>
            )}
          </div>
        </div>

        {filteredMessages.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">{t.waNoMessagesYet}</p>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {filteredMessages.map((msg) => (
              <div
                key={msg.id}
                className="p-3 rounded-xl border border-slate-200/80 bg-[#F9FCFA] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 text-[10.5px] font-bold rounded-md ${
                        msg.status === 'Sent'
                          ? 'bg-[#E6F5ED] text-[#087443]'
                          : msg.status === 'Failed'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {msg.status === 'Sent'
                        ? t.waStatusSent
                        : msg.status === 'Failed'
                          ? t.waStatusFailed
                          : t.waStatusQueued}
                    </span>
                    <span className="text-xs font-bold text-[#111827]">
                      {getEventLabel(msg.eventType)}
                    </span>
                    <span className="text-[11px] text-slate-500">· {msg.groupName}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500 font-mono-nums">
                      {t.waAttemptsLabel}: {formatNum(msg.attempts, lang)}/
                      {formatNum(msg.maxAttempts, lang)} · {formatDateTime(msg.updatedAt, lang)}
                    </span>
                    {msg.status !== 'Sent' && (
                      <button
                        type="button"
                        disabled={retryingId === msg.id}
                        onClick={() => handleRetrySingle(msg.id)}
                        className="min-h-[28px] px-2.5 py-1 text-[11px] font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${retryingId === msg.id ? 'animate-spin' : ''}`}
                        />
                        {t.waRetryBtn}
                      </button>
                    )}
                  </div>
                </div>

                <pre className="text-[11px] text-slate-700 whitespace-pre-wrap font-sans bg-white border border-slate-200/70 rounded-lg p-2.5 leading-relaxed">
                  {msg.messageBody}
                </pre>

                {msg.lastError && (
                  <p className="text-[11px] font-medium text-rose-700">
                    {t.reasonLabel} {msg.lastError}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
