import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  LogOut,
  Swords,
  UserCheck,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, formatCurrency, formatDateTime } from '../../lib/api';
import {
  formatNum,
  translatePaymentMethod,
  translatePaymentStatus,
  translateRoundLabel,
  translateTournamentTitleById,
  translations,
  type Lang,
} from '../../lib/i18n';
import type { MatchRecord, PaymentRecord, UserProfile } from '../../types/tournament';
import { MatchStatusLabel } from './BracketView';

interface MyMatchesViewProps {
  currentUser: UserProfile | null;
  myMatches: MatchRecord[];
  myPayments: PaymentRecord[];
  currencySymbol: string;
  lang: Lang;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenTournament: (id: string) => void;
  onSuccess: (title: string, message?: string) => void;
  onError: (title: string, message?: string) => void;
  onRefresh: () => Promise<void>;
}

export function MyMatchesView({
  currentUser,
  myMatches,
  myPayments,
  currencySymbol,
  lang,
  onOpenAuth,
  onLogout,
  onOpenTournament,
  onSuccess,
  onError,
  onRefresh,
}: MyMatchesViewProps) {
  const t = translations[lang];
  const [reportingMatch, setReportingMatch] = useState<MatchRecord | null>(null);
  const [p1Score, setP1Score] = useState(0);
  const [p2Score, setP2Score] = useState(0);
  const [isDispute, setIsDispute] = useState(false);
  const [evidenceNote, setEvidenceNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!currentUser) {
    return (
      <div className="card-elevated p-8 text-center max-w-md mx-auto">
        <Swords className="w-9 h-9 text-[#15965B] mx-auto" />
        <h2 className="font-display text-lg font-bold text-[#111827] mt-2.5">
          {t.signInToViewMatches}
        </h2>
        <p className="text-xs text-slate-600 mt-1">{t.signInToViewDesc}</p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-4 min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors"
        >
          {t.signIn}
        </button>
      </div>
    );
  }

  const handleOpenReport = (match: MatchRecord, disputeMode: boolean) => {
    setReportingMatch(match);
    setP1Score(match.player1Score);
    setP2Score(match.player2Score);
    setIsDispute(disputeMode);
    setEvidenceNote('');
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportingMatch) return;
    setSubmitting(true);
    try {
      await api.reportMatchResult(reportingMatch.id, {
        player1Score: p1Score,
        player2Score: p2Score,
        isDispute,
        evidenceNote: evidenceNote.trim(),
      });
      onSuccess(
        isDispute
          ? lang === 'bn'
            ? 'অভিযোগ জমা হয়েছে'
            : 'Dispute Submitted'
          : lang === 'bn'
            ? 'স্কোর পাঠানো হয়েছে'
            : 'Score Report Sent',
        lang === 'bn'
          ? 'অ্যাডমিন রেফারি যাচাই করে চূড়ান্ত ফলাফল প্রকাশ করবেন।'
          : 'Admin referee will review and finalize the official bracket result.'
      );
      setReportingMatch(null);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'জমা দেওয়া যায়নি' : 'Submission failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#111827]">
            {t.matchesTitle}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">{t.matchesSubtitle}</p>
        </div>

        {/* Compact Account Strip */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[34px] px-3 py-1 text-[11px] font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl inline-flex items-center gap-1"
          >
            <UserCheck className="w-3.5 h-3.5" />
            {t.switchAccount}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-white hover:bg-slate-100 rounded-xl inline-flex items-center gap-1 shadow-xs"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t.signOut}
          </button>
        </div>
      </div>

      {/* Matches Section */}
      <section className="space-y-2.5">
        <h2 className="font-display text-sm font-bold text-[#111827]">
          {t.fixtures} ({formatNum(myMatches.length, lang)})
        </h2>

        {myMatches.length === 0 ? (
          <div className="card-elevated p-5 text-center">
            <Swords className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-xs font-semibold text-slate-700 mt-1.5">{t.noMatchesYet}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myMatches.map((match) => {
              const canReport = match.status !== 'Completed' && !match.isBye;
              const matchTitle = translateTournamentTitleById(
                match.tournamentId,
                match.tournamentTitle,
                lang
              );
              return (
                <div key={match.id} className="card-elevated p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <button
                      type="button"
                      onClick={() => onOpenTournament(match.tournamentId)}
                      className="text-[11px] font-bold text-[#15965B] hover:underline truncate text-left"
                    >
                      {matchTitle} · {translateRoundLabel(match.roundLabel, lang)} #
                      {formatNum(match.matchNumber, lang)}
                    </button>
                    <span className="text-[11px] shrink-0">
                      <MatchStatusLabel status={match.status} lang={lang} />
                    </span>
                  </div>

                  <div className="grid grid-cols-11 items-center gap-1.5 text-center bg-[#F2F6F4] rounded-xl p-2.5">
                    <div className="col-span-5 text-left min-w-0">
                      <p className="text-xs font-bold text-[#111827] truncate">
                        {match.player1Username}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono-nums">
                        {match.player1CarromId}
                      </p>
                    </div>
                    <div className="col-span-1 text-[10px] font-bold text-slate-400">
                      {t.vsLabel}
                    </div>
                    <div className="col-span-5 text-right min-w-0">
                      <p className="text-xs font-bold text-[#111827] truncate">
                        {match.isBye ? t.byeShort : match.player2Username || t.tbdShort}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono-nums">
                        {match.isBye ? t.autoAdvance : match.player2CarromId || '—'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{formatDateTime(match.scheduledTime, lang)}</span>
                    <span className="font-mono-nums font-bold text-[#111827]">
                      {formatNum(match.player1Score, lang)} - {formatNum(match.player2Score, lang)}
                    </span>
                  </div>

                  {match.winnerUsername && (
                    <p className="text-[11px] font-semibold text-[#15965B]">
                      {t.winnerLabel} {match.winnerUsername}
                    </p>
                  )}

                  {canReport && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenReport(match, false)}
                        className="flex-1 min-h-[34px] px-3 py-1 text-[11px] font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors"
                      >
                        {t.submitResult}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenReport(match, true)}
                        className="min-h-[34px] px-3 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors"
                      >
                        {t.dispute}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Registration & Payment Status */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <CreditCard className="w-4 h-4 text-[#15965B]" />
          <h2 className="font-display text-sm font-bold text-[#111827]">
            {t.paymentVerifications} ({formatNum(myPayments.length, lang)})
          </h2>
        </div>

        {myPayments.length === 0 ? (
          <div className="card-elevated p-5 text-center text-xs text-slate-500">
            {t.noPaymentsYet}
          </div>
        ) : (
          <div className="card-elevated divide-y divide-slate-100">
            {myPayments.map((pay) => (
              <div
                key={pay.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenTournament(pay.tournamentId)}
                    className="text-xs font-bold text-[#111827] hover:text-[#15965B] text-left truncate"
                  >
                    {translateTournamentTitleById(pay.tournamentId, pay.tournamentTitle, lang)}
                  </button>
                  <p className="text-[11px] text-slate-500 font-mono-nums mt-0.5">
                    {translatePaymentMethod(pay.method, lang)} · {t.trxIdLabel} {pay.transactionId} ·{' '}
                    {formatCurrency(pay.amount, currencySymbol, lang)}
                  </p>
                  {pay.rejectionReason && (
                    <p className="text-[11px] text-rose-600 mt-0.5">
                      {t.reasonLabel} {pay.rejectionReason}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold shrink-0">
                  {pay.status === 'Approved' ? (
                    <span className="inline-flex items-center gap-1 text-[#15965B]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {translatePaymentStatus(pay.status, lang)}
                    </span>
                  ) : pay.status === 'Rejected' ? (
                    <span className="inline-flex items-center gap-1 text-rose-600">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {translatePaymentStatus(pay.status, lang)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <Clock className="w-3.5 h-3.5" />
                      {translatePaymentStatus(pay.status, lang)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Score Report / Dispute Modal */}
      {reportingMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold text-[#111827]">
                {isDispute ? t.raiseDisputeTitle : t.submitResultTitle}
              </h3>
              <button
                type="button"
                onClick={() => setReportingMatch(null)}
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReportSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1 truncate">
                    {reportingMatch.player1Username} ({t.scoreLabel})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={p1Score}
                    onChange={(e) => setP1Score(Number(e.target.value))}
                    className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1 truncate">
                    {reportingMatch.player2Username || t.player} ({t.scoreLabel})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={p2Score}
                    onChange={(e) => setP2Score(Number(e.target.value))}
                    className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {isDispute ? t.disputeDetailsLabel : t.matchNoteLabel}
                </label>
                <textarea
                  rows={3}
                  required={isDispute}
                  value={evidenceNote}
                  onChange={(e) => setEvidenceNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReportingMatch(null)}
                  className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-xl"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`min-h-[36px] px-4 py-1.5 text-xs font-bold text-white rounded-xl disabled:opacity-50 ${
                    isDispute ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#15965B] hover:bg-[#087443]'
                  }`}
                >
                  {submitting ? t.sending : isDispute ? t.submitDisputeBtn : t.submitScoreBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
