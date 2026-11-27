import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ShieldCheck,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  formatCurrency,
  formatDateTime,
  formatTournamentPrizeSummary,
  type TournamentDetailPayload,
} from '../../lib/api';
import {
  formatNum,
  localizeTournament,
  translatePaymentMethod,
  translatePaymentStatus,
  translateRegStatus,
  translateTournamentStatus,
  translations,
  type Lang,
} from '../../lib/i18n';
import type {
  AdminSettings,
  PaymentMethod,
  PaymentRecord,
  TournamentRegistration,
  UserProfile,
} from '../../types/tournament';
import { BannerImage } from '../ui/BannerImage';
import { BracketView } from './BracketView';
import { TournamentStatusText } from './TournamentCard';

interface TournamentDetailViewProps {
  tournamentId: string;
  initialFocusJoin?: boolean;
  currentUser: UserProfile | null;
  paymentConfig: AdminSettings;
  myRegistrations: TournamentRegistration[];
  myPayments: PaymentRecord[];
  lang?: Lang;
  onBack: () => void;
  onSuccess: (title: string, message?: string) => void;
  onError: (title: string, message?: string) => void;
  onRefreshBootstrap: () => Promise<void>;
}

type DetailTab = 'details' | 'join' | 'players' | 'bracket';

export function TournamentDetailView({
  tournamentId,
  initialFocusJoin = false,
  currentUser,
  paymentConfig,
  myRegistrations,
  myPayments,
  lang = 'en',
  onBack,
  onSuccess,
  onError,
  onRefreshBootstrap,
}: TournamentDetailViewProps) {
  const t = translations[lang];
  const [detail, setDetail] = useState<TournamentDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<DetailTab>(initialFocusJoin ? 'join' : 'details');

  // Join form state
  const [carromUsername, setCarromUsername] = useState(currentUser?.username || '');
  const [carromPlayerId, setCarromPlayerId] = useState(currentUser?.carromPoolId || '');
  const [contactNumber, setContactNumber] = useState(currentUser?.contactNumber || '');
  const [method, setMethod] = useState<PaymentMethod>('bKash');
  const [senderNumber, setSenderNumber] = useState(currentUser?.contactNumber || '');
  const [transactionId, setTransactionId] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = async () => {
    setLoading(true);
    try {
      const res = await api.getTournamentDetail(tournamentId);
      setDetail(res);
    } catch (err) {
      onError(
        lang === 'bn' ? 'টুর্নামেন্ট লোড ব্যর্থ' : 'Unable to load tournament',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveTab(initialFocusJoin ? 'join' : 'details');
    loadDetail();
  }, [tournamentId, initialFocusJoin]);

  useEffect(() => {
    if (currentUser) {
      setCarromUsername((prev) => prev || currentUser.username);
      setCarromPlayerId((prev) => prev || currentUser.carromPoolId);
      setContactNumber((prev) => prev || currentUser.contactNumber);
      setSenderNumber((prev) => prev || currentUser.contactNumber);
    }
  }, [currentUser]);

  const existingReg = myRegistrations.find(
    (r) => r.tournamentId === tournamentId && r.status !== 'Rejected'
  );
  const existingPay = myPayments.find((p) => p.tournamentId === tournamentId);

  const handleCopyNumber = async (num: string, label: string) => {
    try {
      await navigator.clipboard.writeText(num);
      onSuccess(
        lang === 'bn' ? `${label} নম্বর কপি হয়েছে` : `${label} number copied`,
        num
      );
    } catch {
      onError(lang === 'bn' ? 'কপি করা যায়নি' : 'Copy failed', num);
    }
  };

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;

    if (carromUsername.trim().length < 2) {
      onError(
        lang === 'bn' ? 'সঠিক ইউজারনেম দিন' : 'Invalid Username',
        lang === 'bn' ? 'আপনার ক্যারম পুল ইউজারনেম লিখুন।' : 'Enter your Carrom Pool in-game username.'
      );
      return;
    }
    if (carromPlayerId.trim().length < 4) {
      onError(
        lang === 'bn' ? 'সঠিক প্লেয়ার আইডি দিন' : 'Invalid Player ID',
        lang === 'bn' ? 'আপনার ক্যারম পুল প্লেয়ার আইডি লিখুন।' : 'Enter your Carrom Pool Player ID.'
      );
      return;
    }
    if (contactNumber.trim().length < 7) {
      onError(
        lang === 'bn' ? 'সঠিক যোগাযোগ নম্বর দিন' : 'Invalid Contact Number',
        lang === 'bn' ? 'যোগাযোগযোগ্য ফোন নম্বর দিন।' : 'Enter a reachable phone number.'
      );
      return;
    }
    if (senderNumber.trim().length < 7) {
      onError(
        lang === 'bn' ? 'সঠিক প্রেরকের নম্বর দিন' : 'Invalid Sender Number',
        lang === 'bn' ? 'যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন।' : 'Enter the wallet number used to send payment.'
      );
      return;
    }
    if (transactionId.trim().length < 5) {
      onError(
        lang === 'bn' ? 'সঠিক ট্রানজেকশন আইডি দিন' : 'Invalid Transaction ID',
        lang === 'bn' ? 'সঠিক বিকাশ বা নগদ ট্রানজেকশন আইডি লিখুন।' : 'Enter the exact bKash or Nagad Transaction ID.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await api.joinTournament(tournamentId, {
        carromUsername: carromUsername.trim(),
        carromPlayerId: carromPlayerId.trim().toUpperCase(),
        contactNumber: contactNumber.trim(),
        method,
        transactionId: transactionId.trim().toUpperCase(),
        senderNumber: senderNumber.trim(),
        proofNote: proofNote.trim(),
      });
      onSuccess(
        lang === 'bn' ? 'রেজিস্ট্রেশন জমা হয়েছে (পেন্ডিং)' : 'Registration Submitted (Pending)',
        lang === 'bn'
          ? 'আপনার পেমেন্ট অ্যাডমিন যাচাইয়ের অপেক্ষায় আছে। অনুমোদনের পর নিশ্চিত তালিকায় যুক্ত হবে।'
          : 'Your manual payment is awaiting Admin verification. You will enter the confirmed player list once approved.'
      );
      setTransactionId('');
      setProofNote('');
      await Promise.all([loadDetail(), onRefreshBootstrap()]);
    } catch (err) {
      onError(
        lang === 'bn' ? 'রেজিস্ট্রেশন ব্যর্থ' : 'Registration failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-9 w-32 bg-slate-200 rounded-xl" />
        <div className="h-44 bg-slate-200 rounded-2xl" />
        <div className="h-40 bg-slate-200 rounded-2xl" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="card-elevated p-6 text-center">
        <p className="text-sm font-bold text-[#111827]">{t.tournamentUnavailable}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-3 min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#15965B] rounded-xl"
        >
          {t.back}
        </button>
      </div>
    );
  }

  const { tournament: rawTournament, confirmedPlayers, matches } = detail;
  const tournament = localizeTournament(rawTournament, lang);
  const confirmedCount = confirmedPlayers.length;
  const isFull = confirmedCount >= tournament.maxCapacity;
  const activePaymentNumber =
    method === 'bKash' ? paymentConfig.bkashNumber : paymentConfig.nagadNumber;
  const localizedMethod = translatePaymentMethod(method, lang);

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[34px] px-3 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:border-[#15965B]/40 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t.back}
        </button>

        <TournamentStatusText status={tournament.status} lang={lang} />
      </div>

      {/* Compact Hero Banner & Summary */}
      <section className="card-elevated overflow-hidden">
        <div className="relative h-28 sm:h-40 w-full bg-slate-100">
          <BannerImage src={tournament.bannerUrl} alt={tournament.title} className="w-full h-full" />
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/45 to-transparent" />
          <div className="absolute bottom-2.5 left-3.5 right-3.5 text-white">
            <p className="text-[10.5px] font-medium text-emerald-200">{tournament.matchFormat}</p>
            <h1 className="font-display text-base sm:text-xl font-extrabold mt-0.5">
              {tournament.title}
            </h1>
          </div>
        </div>

        <div className="p-3 sm:p-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5 border-b border-slate-100">
          <div>
            <p className="text-[10px] text-slate-500">{t.entryFee}</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#111827] font-mono-nums mt-0.5">
              {tournament.entryFee === 0
                ? t.free
                : formatCurrency(tournament.entryFee, paymentConfig.currencySymbol, lang)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] text-slate-500">{t.prizePool}</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#15965B] font-mono-nums mt-0.5 truncate">
              {formatTournamentPrizeSummary(tournament, paymentConfig.currencySymbol, lang)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500">{t.confirmed}</p>
            <p className="text-xs sm:text-sm font-extrabold text-[#111827] font-mono-nums mt-0.5">
              {formatNum(confirmedCount, lang)} / {formatNum(tournament.maxCapacity, lang)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500">{t.startLabel}</p>
            <p className="text-xs font-bold text-[#111827] mt-0.5">
              {formatDateTime(tournament.tournamentDate, lang)}
            </p>
          </div>
        </div>

        {/* Sub-navigation Tabs: Details | Join | Players | Bracket */}
        <div className="px-3 py-2 bg-[#F6FBF8] flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'details'
                ? 'bg-[#15965B] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:border-[#15965B]/40'
            }`}
          >
            {t.detailsTab}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('join')}
            className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'join'
                ? 'bg-[#15965B] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:border-[#15965B]/40'
            }`}
          >
            {existingReg ? t.checkStatus : t.joinTab}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('players')}
            className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'players'
                ? 'bg-[#15965B] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:border-[#15965B]/40'
            }`}
          >
            {t.confirmedPlayers} ({formatNum(confirmedCount, lang)})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bracket')}
            className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'bracket'
                ? 'bg-[#15965B] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:border-[#15965B]/40'
            }`}
          >
            {t.bracketTab} ({formatNum(matches.length, lang)})
          </button>
        </div>
      </section>

      {/* DETAILS TAB: Only Tournament Details, Info, Schedules & Rules (NO Registration Form) */}
      {activeTab === 'details' && (
        <div className="space-y-3.5">
          <div className="card-elevated p-4 space-y-3">
            <h2 className="font-display text-base font-bold text-[#111827]">
              {t.tournamentDetailsTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {tournament.description}
            </p>

            <div className="pt-2.5 border-t border-slate-100 space-y-2 text-xs text-slate-600">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">{t.matchFormatLabel}</span>
                <span className="font-semibold text-[#111827] text-right">
                  {tournament.matchFormat}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">{t.maxCapacityLabel}</span>
                <span className="font-semibold text-[#111827] font-mono-nums">
                  {formatNum(tournament.maxCapacity, lang)} {t.players}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Calendar className="w-3.5 h-3.5" />
                  {t.regStartLabel}
                </span>
                <span className="font-semibold text-[#111827]">
                  {formatDateTime(tournament.registrationStart, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Calendar className="w-3.5 h-3.5" />
                  {t.regDeadline}
                </span>
                <span className="font-semibold text-[#111827]">
                  {formatDateTime(tournament.registrationDeadline, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Users className="w-3.5 h-3.5" />
                  {t.pendingPaymentsLabel}
                </span>
                <span className="font-semibold text-[#111827] font-mono-nums">
                  {formatNum(tournament.pendingCount ?? 0, lang)} {t.awaitingReview}
                </span>
              </div>
            </div>
          </div>

          {((tournament.prizeTiers && tournament.prizeTiers.length > 0) ||
            tournament.prizeMode === 'item' ||
            tournament.prizeMode === 'hybrid' ||
            tournament.winnerCount === 3) && (
            <div className="card-elevated p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#111827] inline-flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#15965B]" />
                  {t.prizeListTitle}
                </h2>
                <span className="text-xs font-semibold text-[#087443] bg-[#E6F5ED] px-2.5 py-1 rounded-lg">
                  {formatNum(tournament.winnerCount || tournament.prizeTiers?.length || 2, lang)}{' '}
                  {t.winnersReceivePrizes}
                </span>
              </div>

              {tournament.prizeTiers && tournament.prizeTiers.length > 0 ? (
                <div
                  className={`grid grid-cols-1 gap-2.5 ${
                    tournament.prizeTiers.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                  }`}
                >
                  {tournament.prizeTiers.map((tier) => {
                    const rankLabel =
                      tier.rank === 1
                        ? t.firstPrizeLabel
                        : tier.rank === 2
                          ? t.secondPrizeLabel
                          : t.thirdPrizeLabel;
                    const medal = tier.rank === 1 ? '🥇' : tier.rank === 2 ? '🥈' : '🥉';
                    const tone =
                      tier.rank === 1
                        ? 'bg-amber-50/70 border-amber-200/80'
                        : tier.rank === 2
                          ? 'bg-slate-50 border-slate-200/80'
                          : 'bg-orange-50/60 border-orange-200/80';
                    const cashStr =
                      tier.cashAmount && tier.cashAmount > 0
                        ? formatCurrency(tier.cashAmount, paymentConfig.currencySymbol, lang)
                        : '';
                    const itemStr = tier.rewardText?.trim() || '';
                    const prizeDisplay =
                      cashStr && itemStr
                        ? `${cashStr} + ${itemStr}`
                        : itemStr || cashStr || formatCurrency(0, paymentConfig.currencySymbol, lang);

                    return (
                      <div key={tier.rank} className={`rounded-xl border p-3 ${tone}`}>
                        <p className="text-[11px] font-semibold text-slate-600">
                          {medal} {rankLabel}
                        </p>
                        <p className="text-xs sm:text-sm font-extrabold text-[#111827] mt-1 break-words">
                          {prizeDisplay}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm font-bold text-[#15965B] font-mono-nums">
                  {formatTournamentPrizeSummary(tournament, paymentConfig.currencySymbol, lang)}
                </p>
              )}
            </div>
          )}

          <div className="card-elevated p-4">
            <h2 className="font-display text-base font-bold text-[#111827] mb-2.5">
              {t.officialRules}
            </h2>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
              {tournament.rules.map((rule, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-[11px] font-bold text-[#15965B] font-mono-nums mt-0.5">
                    {formatNum(String(idx + 1).padStart(2, '0'), lang)}.
                  </span>
                  <span className="leading-relaxed">{rule}</span>
                </li>
              ))}
            </ul>
          </div>

          {tournament.status === 'Open' && !isFull && (
            <button
              type="button"
              onClick={() => setActiveTab('join')}
              className="w-full min-h-[42px] px-4 py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-[#15965B] to-[#087443] hover:opacity-95 rounded-xl transition-opacity flex items-center justify-center gap-1.5"
            >
              {existingReg ? t.checkStatus : t.joinTournament}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* JOIN TAB: Registration & Manual Payment Form Only */}
      {activeTab === 'join' && (
        <div className="card-elevated p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#111827]">
                {t.joinAndPayment}
              </h2>
              <p className="text-[11.5px] text-slate-500 mt-0.5">{t.manualPaymentNote}</p>
            </div>
            <CreditCard className="w-4 h-4 text-[#15965B] shrink-0" />
          </div>

          {existingReg ? (
            <div className="rounded-2xl bg-[#F6FBF8] border border-[#15965B]/25 p-3.5 space-y-2">
              <div className="flex items-center gap-2">
                {existingReg.status === 'Pending' ? (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#15965B] shrink-0" />
                )}
                <p className="text-xs sm:text-sm font-bold text-[#111827]">
                  {t.regStatusLabel}:{' '}
                  {translateRegStatus(existingReg.status, existingReg.eliminatedInRound, lang)}
                </p>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {existingReg.status === 'Pending'
                  ? t.pendingPaymentNotice
                  : `${t.confirmedRosterNotice} ${existingReg.carromUsername} (${existingReg.carromPlayerId}).`}
              </p>
              {existingPay && (
                <div className="pt-2 border-t border-slate-200/70 text-[11px] text-slate-600 font-mono-nums flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    {t.methodLabel}: {translatePaymentMethod(existingPay.method, lang)}
                  </span>
                  <span>
                    {t.trxIdLabel}: {existingPay.transactionId}
                  </span>
                  <span>
                    {t.paymentLabel}: {translatePaymentStatus(existingPay.status, lang)}
                  </span>
                </div>
              )}
            </div>
          ) : existingPay?.status === 'Rejected' ? (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-xs sm:text-sm">
                <XCircle className="w-4 h-4" />
                {t.prevPayRejected}
              </div>
              <p className="text-xs text-rose-700">{existingPay.rejectionReason || ''}</p>
            </div>
          ) : null}

          {!existingReg && tournament.status === 'Open' && !isFull ? (
            <form onSubmit={handleJoinSubmit} className="space-y-3.5">
              {/* Payment Instructions Box */}
              <div className="rounded-xl bg-[#F6FBF8] border border-slate-200/80 p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[#087443]">
                  {t.step1Send}{' '}
                  {tournament.entryFee === 0
                    ? t.free
                    : formatCurrency(tournament.entryFee, paymentConfig.currencySymbol, lang)}
                </p>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">
                  {tournament.paymentInstructions || paymentConfig.defaultPaymentInstructions}
                </p>

                <div className="grid grid-cols-2 gap-2">
                  {(['bKash', 'Nagad'] as PaymentMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`min-h-[38px] px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors ${
                        method === m
                          ? 'bg-[#15965B] text-white border-[#15965B]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-[#15965B]/40'
                      }`}
                    >
                      {translatePaymentMethod(m, lang)}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-3 py-2">
                  <div>
                    <p className="text-[10.5px] text-slate-500">
                      {localizedMethod} {t.officialNumber}
                    </p>
                    <p className="text-xs sm:text-sm font-bold text-[#111827] font-mono-nums">
                      {activePaymentNumber}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyNumber(activePaymentNumber, localizedMethod)}
                    className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {t.copy}
                  </button>
                </div>
              </div>

              {/* Player Info & Payment Proof */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t.carromUsernameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={carromUsername}
                    onChange={(e) => setCarromUsername(e.target.value)}
                    placeholder={t.placeholderUsername}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t.carromIdLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={carromPlayerId}
                    onChange={(e) => setCarromPlayerId(e.target.value)}
                    placeholder={t.placeholderPlayerId}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t.contactNumberLabel}
                  </label>
                  <input
                    type="tel"
                    required
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                    placeholder={t.placeholderPhone}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t.senderNumberLabel}
                  </label>
                  <input
                    type="tel"
                    required
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                    placeholder={t.placeholderPhone}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {localizedMethod} {t.trxIdInputLabel}
                </label>
                <input
                  type="text"
                  required
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  placeholder={t.placeholderTrxId}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums uppercase bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {t.proofNoteLabel}
                </label>
                <input
                  type="text"
                  value={proofNote}
                  onChange={(e) => setProofNote(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[42px] px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors disabled:opacity-50"
              >
                {submitting ? t.submitting : t.submitRegistration}
              </button>
            </form>
          ) : !existingReg ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
              {isFull
                ? t.slotsFilledMsg
                : `${t.regClosedMsg} ${translateTournamentStatus(tournament.status, lang)}`}
            </div>
          ) : null}
        </div>
      )}

      {activeTab === 'players' && (
        <section className="card-elevated overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#111827]">
                {t.confirmedRosterTitle}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">{t.confirmedRosterSubtitle}</p>
            </div>
            <span className="text-xs font-semibold text-[#15965B] inline-flex items-center gap-1 whitespace-nowrap">
              <ShieldCheck className="w-4 h-4" />
              {formatNum(confirmedCount, lang)}/{formatNum(tournament.maxCapacity, lang)}{' '}
              {t.verifiedCount}
            </span>
          </div>

          {confirmedPlayers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">{t.noConfirmedYet}</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {confirmedPlayers.map((player, idx) => (
                <div
                  key={player.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F6FBF8]/70"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[#E6F5ED] text-[#087443] text-xs font-bold font-mono-nums flex items-center justify-center shrink-0">
                      {formatNum(player.seedNumber || idx + 1, lang)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#111827] truncate">
                        {player.carromUsername}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono-nums">
                        {player.carromPlayerId}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      player.status === 'Champion'
                        ? 'text-[#15965B]'
                        : player.status === 'Eliminated'
                          ? 'text-slate-400'
                          : 'text-[#087443]'
                    }`}
                  >
                    {translateRegStatus(player.status, player.eliminatedInRound, lang)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'bracket' && (
        <BracketView
          matches={matches}
          maxCapacity={tournament.maxCapacity}
          currentRound={tournament.currentRound}
          tournamentStatus={tournament.status}
          lang={lang}
        />
      )}
    </div>
  );
}
