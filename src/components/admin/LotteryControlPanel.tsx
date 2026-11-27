import {
  AlertTriangle,
  CheckCircle2,
  Dices,
  Send,
  ShieldCheck,
  Shuffle,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import {
  formatNum,
  translateRoundLabel,
  translateTournamentStatus,
  translateTournamentTitleById,
  translations,
  type Lang,
} from '../../lib/i18n';
import type {
  LotteryDraw,
  MatchRecord,
  Tournament,
  TournamentRegistration,
} from '../../types/tournament';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface LotteryControlPanelProps {
  lang?: Lang;
  tournaments: Tournament[];
  registrations: TournamentRegistration[];
  lotteryDraws: LotteryDraw[];
  matches: MatchRecord[];
  onRefresh: () => Promise<void>;
  onSuccess: (title: string, message?: string) => void;
  onError: (title: string, message?: string) => void;
}

export function LotteryControlPanel({
  lang = 'en',
  tournaments,
  registrations,
  lotteryDraws,
  matches,
  onRefresh,
  onSuccess,
  onError,
}: LotteryControlPanelProps) {
  const tr = translations[lang];
  const eligibleTournaments = useMemo(
    () => tournaments.filter((t) => t.status !== 'Cancelled' && t.status !== 'Completed'),
    [tournaments]
  );

  const [selectedTournamentId, setSelectedTournamentId] = useState<string>(
    eligibleTournaments[0]?.id || tournaments[0]?.id || ''
  );
  const [allowByes, setAllowByes] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [spinHighlightIdx, setSpinHighlightIdx] = useState<number>(-1);
  const [revealedCount, setRevealedCount] = useState<number>(0);
  const [activeDraw, setActiveDraw] = useState<LotteryDraw | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);

  const tournament = tournaments.find((t) => t.id === selectedTournamentId) || null;

  // Only Confirmed (approved & paid, non-eliminated) players enter the draw
  const confirmedPlayers = useMemo(
    () =>
      registrations.filter(
        (r) => r.tournamentId === selectedTournamentId && r.status === 'Confirmed'
      ),
    [registrations, selectedTournamentId]
  );

  const currentRound = tournament?.currentRound || 1;
  const currentRoundMatches = useMemo(
    () =>
      matches.filter(
        (m) => m.tournamentId === selectedTournamentId && m.roundNumber === currentRound
      ),
    [matches, selectedTournamentId, currentRound]
  );

  const savedUnpublishedDraw = useMemo(
    () =>
      lotteryDraws.find(
        (d) =>
          d.tournamentId === selectedTournamentId &&
          d.roundNumber === currentRound &&
          !d.published
      ) || null,
    [lotteryDraws, selectedTournamentId, currentRound]
  );

  useEffect(() => {
    setActiveDraw(savedUnpublishedDraw);
    setRevealedCount(savedUnpublishedDraw ? savedUnpublishedDraw.pairs.length : 0);
    setSpinning(false);
    setSpinHighlightIdx(-1);
  }, [selectedTournamentId, savedUnpublishedDraw?.id]);

  // Visual-only spin animation AFTER receiving real server-side draw pairs
  useEffect(() => {
    if (!spinning || !activeDraw) return;

    let tick = 0;
    const playerLen = Math.max(1, confirmedPlayers.length);
    const spinTimer = window.setInterval(() => {
      tick++;
      setSpinHighlightIdx(tick % playerLen);
      if (tick >= 16) {
        window.clearInterval(spinTimer);
        setSpinHighlightIdx(-1);
        setSpinning(false);
        setRevealedCount(activeDraw.pairs.length);
      }
    }, 95);

    return () => window.clearInterval(spinTimer);
  }, [spinning, activeDraw, confirmedPlayers.length]);

  const isRound1 = currentRound === 1;
  const isCapacityIncomplete =
    Boolean(tournament) && isRound1 && confirmedPlayers.length < (tournament?.maxCapacity || 0);
  const hasOddPlayers = confirmedPlayers.length % 2 === 1;
  const roundAlreadyHasMatches = currentRoundMatches.length > 0;

  const handleStartLottery = async () => {
    if (!tournament) return;
    setDrawing(true);
    try {
      const res = await api.runServerLottery(tournament.id, allowByes || !isRound1);
      setActiveDraw(res.draw);
      setRevealedCount(0);
      setSpinning(true);
      onSuccess(
        lang === 'bn' ? 'সার্ভার লটারি সম্পন্ন' : 'Server Lottery Generated',
        lang === 'bn'
          ? `সিড ${res.draw.drawSeedHash} দ্বারা ${formatNum(res.draw.participantCount, lang)} জন যাচাইকৃত খেলোয়াড় পেয়ার করা হয়েছে।`
          : `CSPRNG Seed ${res.draw.drawSeedHash} shuffled ${res.draw.participantCount} verified players.`
      );
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'লটারি ব্লক করা হয়েছে' : 'Lottery Blocked',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDrawing(false);
    }
  };

  const handlePublishDraw = async () => {
    if (!tournament || !activeDraw) return;
    setPublishing(true);
    try {
      await api.publishLotteryDraw(tournament.id, activeDraw.id);
      setConfirmPublishOpen(false);
      const rLabel = translateRoundLabel(activeDraw.roundLabel, lang);
      onSuccess(
        lang === 'bn' ? `${rLabel} প্রকাশিত` : `${activeDraw.roundLabel} Published`,
        lang === 'bn'
          ? `${formatNum(activeDraw.pairs.length, lang)}টি অফিশিয়াল ম্যাচ এখন ব্র্যাকেটে লাইভ।`
          : `${activeDraw.pairs.length} official matches are now live in the tournament bracket.`
      );
      setActiveDraw(null);
      await onRefresh();
    } catch (err) {
      onError(
        lang === 'bn' ? 'প্রকাশ ব্যর্থ হয়েছে' : 'Publish failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-extrabold text-[#111827]">
            {tr.lotteryTitle}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {tr.lotterySubtitle}
          </p>
        </div>

        <div className="w-full sm:w-80">
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr.selectTournament}
          </label>
          <select
            value={selectedTournamentId}
            onChange={(e) => setSelectedTournamentId(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 text-sm font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
          >
            {tournaments.map((item) => (
              <option key={item.id} value={item.id}>
                {translateTournamentTitleById(item.id, item.title, lang)} (
                {translateTournamentStatus(item.status, lang)} ·{' '}
                {translateRoundLabel(`Round ${item.currentRound}`, lang)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {!tournament ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          {tr.noTournamentsLottery}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Verified Player Pool & Eligibility Check */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111827]">
                  {tr.eligiblePool} · {translateRoundLabel(`Round ${currentRound}`, lang)}
                </h3>
                <p className="text-xs text-slate-500">{tr.approvedNonElim}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#15965B] font-mono-nums">
                <Users className="w-4 h-4" />
                {formatNum(confirmedPlayers.length, lang)}
                {isRound1
                  ? `/${formatNum(tournament.maxCapacity, lang)}`
                  : ` ${tr.advancingLabel}`}
              </span>
            </div>

            {isCapacityIncomplete && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="text-xs font-semibold leading-relaxed">
                    {lang === 'bn'
                      ? `খেলোয়াড় সংখ্যা পূর্ণ নয় (${formatNum(tournament.maxCapacity, lang)}টির মধ্যে ${formatNum(confirmedPlayers.length, lang)}টি স্লট নিশ্চিত)। পেন্ডিং পেমেন্ট অনুমোদন করুন অথবা নিচে আংশিক/বাই ড্র নিশ্চিত করুন।`
                      : `Player capacity is incomplete (${confirmedPlayers.length} of ${tournament.maxCapacity} slots confirmed). Approve pending payments or allow a Bye/Partial draw below.`}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowByes}
                    onChange={(e) => setAllowByes(e.target.checked)}
                    className="w-4 h-4 accent-[#15965B]"
                  />
                  {tr.confirmPartialRoster}
                </label>
              </div>
            )}

            {hasOddPlayers && !isCapacityIncomplete && (
              <div className="rounded-xl bg-[#F6FBF8] border border-slate-200 p-3 text-xs text-slate-700">
                {lang === 'bn'
                  ? `বিজোড় খেলোয়াড় সংখ্যা (${formatNum(confirmedPlayers.length, lang)})। সার্ভার লটারি ১টি স্বয়ংক্রিয় বাই স্লট নির্ধারণ করবে।`
                  : `Odd player count (${confirmedPlayers.length}). Server lottery will assign 1 automatic Bye slot.`}
              </div>
            )}

            {roundAlreadyHasMatches && (
              <div className="rounded-xl bg-[#E6F5ED] border border-[#15965B]/25 p-3.5 text-xs font-semibold text-[#087443] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {lang === 'bn'
                  ? `${translateRoundLabel(`Round ${currentRound}`, lang)}-এর ম্যাচ ইতিমধ্যে প্রকাশিত। পরবর্তী রাউন্ড আনলক করতে ম্যাচ পরিচালনায় ফলাফল যাচাই করুন।`
                  : `Round ${currentRound} matches are already published. Verify match results in Match Management to unlock the next round lottery.`}
              </div>
            )}

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
              {confirmedPlayers.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">{tr.noConfirmedReady}</p>
              ) : (
                confirmedPlayers.map((p, idx) => {
                  const isHighlighted = spinning && spinHighlightIdx === idx;
                  return (
                    <div
                      key={p.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                        isHighlighted ? 'bg-[#15965B] text-white' : 'bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold truncate ${
                            isHighlighted ? 'text-white' : 'text-[#111827]'
                          }`}
                        >
                          {p.carromUsername}
                        </p>
                        <p
                          className={`text-[11px] font-mono-nums ${
                            isHighlighted ? 'text-emerald-100' : 'text-slate-500'
                          }`}
                        >
                          {p.carromPlayerId}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono-nums ${
                          isHighlighted ? 'text-white font-bold' : 'text-slate-400'
                        }`}
                      >
                        #{formatNum(idx + 1, lang)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              disabled={
                drawing ||
                spinning ||
                roundAlreadyHasMatches ||
                confirmedPlayers.length < 2 ||
                (isCapacityIncomplete && !allowByes)
              }
              onClick={handleStartLottery}
              className="w-full min-h-[48px] px-5 py-3 text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Dices className="w-5 h-5" />
              {drawing
                ? tr.processing
                : spinning
                  ? tr.verifying
                  : activeDraw
                    ? `${tr.rerunLotteryBtn} (${translateRoundLabel(`Round ${currentRound}`, lang)})`
                    : `${tr.startLotteryBtn} (${translateRoundLabel(`Round ${currentRound}`, lang)})`}
            </button>
          </div>

          {/* Right: Animated Lottery Arena & Match Reveal */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-bold text-[#111827]">
                  {activeDraw
                    ? `${translateRoundLabel(activeDraw.roundLabel, lang)} · ${tr.serverDrawResults}`
                    : tr.serverDrawStage}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeDraw
                    ? `${tr.auditHashLabel}: ${activeDraw.drawSeedHash} · ${formatNum(activeDraw.participantCount, lang)} ${tr.players}`
                    : tr.clickStartLottery}
                </p>
              </div>
              {activeDraw && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087443]">
                  <ShieldCheck className="w-4 h-4" />
                  {tr.savedOnServer}
                </span>
              )}
            </div>

            {spinning ? (
              <div className="py-12 px-4 text-center space-y-4 bg-[#F6FBF8] rounded-2xl border border-[#15965B]/20">
                <div className="w-16 h-16 rounded-2xl bg-[#15965B] text-white flex items-center justify-center mx-auto animate-spin">
                  <Shuffle className="w-8 h-8" />
                </div>
                <div>
                  <p className="font-display text-lg font-extrabold text-[#111827]">
                    {tr.drawingOfficialPairs}
                  </p>
                  <p className="text-sm text-[#15965B] font-semibold mt-1">
                    {confirmedPlayers[spinHighlightIdx]?.carromUsername || tr.shufflingRoster}
                  </p>
                </div>
              </div>
            ) : activeDraw ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeDraw.pairs.slice(0, revealedCount).map((pair) => (
                    <div
                      key={pair.matchNumber}
                      className="rounded-xl border border-slate-200 bg-[#F6FBF8] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500 font-mono-nums">
                        <span className="font-bold text-[#087443]">
                          {tr.matchLabel} #{formatNum(pair.matchNumber, lang)}
                        </span>
                        <span>{translateRoundLabel(activeDraw.roundLabel, lang)}</span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="bg-white rounded-lg px-3 py-2 flex items-center justify-between border border-slate-100">
                          <span className="text-sm font-bold text-[#111827] truncate">
                            {pair.player1Username}
                          </span>
                          <span className="text-[11px] font-mono-nums text-slate-500">
                            {pair.player1CarromId}
                          </span>
                        </div>
                        <div className="bg-white rounded-lg px-3 py-2 flex items-center justify-between border border-slate-100">
                          {pair.isBye ? (
                            <span className="text-xs font-semibold text-[#15965B]">
                              {tr.byeAdvancesAuto}
                            </span>
                          ) : (
                            <>
                              <span className="text-sm font-bold text-[#111827] truncate">
                                {pair.player2Username}
                              </span>
                              <span className="text-[11px] font-mono-nums text-slate-500">
                                {pair.player2CarromId}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {!activeDraw.published && (
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-slate-600">{tr.reviewPairsNotice}</p>
                    <button
                      type="button"
                      onClick={() => setConfirmPublishOpen(true)}
                      className="min-h-[46px] px-5 py-2.5 text-sm font-bold text-white bg-[#087443] hover:bg-[#15965B] rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                    >
                      <Send className="w-4 h-4" />
                      {tr.publishMatchesBtn}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-12 px-4 text-center bg-[#F6FBF8] rounded-2xl border border-dashed border-slate-200">
                <Dices className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 mt-3">
                  {tr.lotteryTitle}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  {tr.lotterySubtitle}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmPublishOpen}
        lang={lang}
        title={
          lang === 'bn'
            ? `${translateRoundLabel(activeDraw?.roundLabel || 'Round 1', lang)} ম্যাচ প্রকাশ করবেন?`
            : `Publish ${activeDraw?.roundLabel || 'Round'} Matches?`
        }
        description={
          lang === 'bn'
            ? 'প্রকাশ করলে লটারি ড্র লক হবে, ব্র্যাকেট ম্যাচ তৈরি হবে এবং খেলোয়াড়রা নোটিফিকেশন পাবেন।'
            : 'Publishing locks this lottery draw, creates official bracket matches, and notifies every matched player.'
        }
        confirmLabel={tr.publishMatchesBtn}
        loading={publishing}
        onConfirm={handlePublishDraw}
        onCancel={() => setConfirmPublishOpen(false)}
      />
    </div>
  );
}
