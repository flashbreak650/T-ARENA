import { Award, CheckCircle2, Clock, GitBranch, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDateTime } from '../../lib/api';
import {
  formatNum,
  translateMatchStatus,
  translateRoundLabel,
  translations,
  type Lang,
} from '../../lib/i18n';
import type { MatchRecord } from '../../types/tournament';

interface BracketViewProps {
  matches: MatchRecord[];
  maxCapacity: number;
  currentRound: number;
  tournamentStatus: string;
  lang?: Lang;
}

export function BracketView({
  matches,
  maxCapacity,
  currentRound,
  tournamentStatus,
  lang = 'en',
}: BracketViewProps) {
  const t = translations[lang];

  const rounds = useMemo(() => {
    const map = new Map<number, { roundNumber: number; label: string; matches: MatchRecord[] }>();
    for (const m of matches) {
      const existing = map.get(m.roundNumber);
      if (existing) {
        existing.matches.push(m);
      } else {
        map.set(m.roundNumber, {
          roundNumber: m.roundNumber,
          label: m.roundLabel,
          matches: [m],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.roundNumber - b.roundNumber);
  }, [matches]);

  const [selectedRound, setSelectedRound] = useState<number>(
    rounds[rounds.length - 1]?.roundNumber || 1
  );

  const totalExpectedRounds = Math.max(1, Math.ceil(Math.log2(Math.max(2, maxCapacity))));
  const championMatch =
    tournamentStatus === 'Completed'
      ? rounds[rounds.length - 1]?.matches.find((m) => m.status === 'Completed')
      : undefined;

  if (matches.length === 0) {
    return (
      <div className="card-elevated p-6 text-center">
        <GitBranch className="w-8 h-8 text-slate-300 mx-auto" />
        <h3 className="text-sm font-bold text-[#111827] mt-2.5">{t.bracketNotDrawn}</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">{t.bracketNotDrawnDesc}</p>
      </div>
    );
  }

  const activeRoundObj = rounds.find((r) => r.roundNumber === selectedRound) || rounds[0];

  return (
    <div className="space-y-4">
      {championMatch?.winnerUsername && (
        <div className="bg-[#E6F5ED] border border-[#15965B]/25 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#15965B] text-white flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#087443]">{t.tournamentChampion}</p>
              <p className="text-base font-extrabold text-[#111827]">
                {championMatch.winnerUsername}
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[#087443] font-mono-nums">
            {t.finalScore} {formatNum(championMatch.player1Score, lang)} -{' '}
            {formatNum(championMatch.player2Score, lang)}
          </span>
        </div>
      )}

      {/* Round Progress Stepper */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {rounds.map((r) => (
          <button
            key={r.roundNumber}
            type="button"
            onClick={() => setSelectedRound(r.roundNumber)}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              activeRoundObj?.roundNumber === r.roundNumber
                ? 'bg-[#15965B] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-[#15965B]/40'
            }`}
          >
            {translateRoundLabel(r.label, lang)} ({formatNum(r.matches.length, lang)})
          </button>
        ))}
        {rounds.length < totalExpectedRounds && tournamentStatus !== 'Completed' && (
          <span className="px-2.5 py-1 text-[11px] text-slate-500 whitespace-nowrap">
            {t.nextLottery} {formatNum(currentRound, lang)} {t.lotterySuffix}
          </span>
        )}
      </div>

      {/* Selected Round Match Cards */}
      {activeRoundObj && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeRoundObj.matches.map((match) => {
            const p1Won =
              match.status === 'Completed' &&
              match.winnerRegistrationId === match.player1RegistrationId;
            const p2Won =
              match.status === 'Completed' &&
              match.winnerRegistrationId === match.player2RegistrationId;

            return (
              <div key={match.id} className="card-elevated p-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 text-[11px]">
                  <span className="font-semibold text-slate-600 font-mono-nums">
                    {translateRoundLabel(match.roundLabel, lang)} · {t.matchLabel} #
                    {formatNum(match.matchNumber, lang)}
                  </span>
                  <MatchStatusLabel status={match.status} lang={lang} />
                </div>

                <div className="mt-2.5 space-y-1.5">
                  <div
                    className={`flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl ${
                      p1Won ? 'bg-[#E6F5ED]' : 'bg-[#F6FBF8]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`text-xs truncate ${
                          p1Won ? 'font-bold text-[#087443]' : 'font-semibold text-[#111827]'
                        }`}
                      >
                        {match.player1Username}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono-nums">
                        {match.player1CarromId}
                      </p>
                    </div>
                    <span className="text-sm font-extrabold font-mono-nums text-[#111827] shrink-0">
                      {match.isBye ? t.byeShort : formatNum(match.player1Score, lang)}
                    </span>
                  </div>

                  <div
                    className={`flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl ${
                      p2Won ? 'bg-[#E6F5ED]' : 'bg-[#F6FBF8]'
                    }`}
                  >
                    {match.isBye ? (
                      <p className="text-[11px] font-medium text-slate-500 italic">{t.byeSlot}</p>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <p
                            className={`text-xs truncate ${
                              p2Won ? 'font-bold text-[#087443]' : 'font-semibold text-[#111827]'
                            }`}
                          >
                            {match.player2Username || t.tbdShort}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono-nums">
                            {match.player2CarromId || '—'}
                          </p>
                        </div>
                        <span className="text-sm font-extrabold font-mono-nums text-[#111827] shrink-0">
                          {formatNum(match.player2Score, lang)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{formatDateTime(match.scheduledTime, lang)}</span>
                  {match.winnerUsername && (
                    <span className="font-semibold text-[#15965B]">
                      {t.winnerLabel} {match.winnerUsername}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MatchStatusLabel({
  status,
  lang = 'en',
}: {
  status: MatchRecord['status'];
  lang?: Lang;
}) {
  const label = translateMatchStatus(status, lang);
  if (status === 'Completed') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-[#15965B]">
        <CheckCircle2 className="w-3.5 h-3.5" />
        {label}
      </span>
    );
  }
  if (status === 'Disputed') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-rose-600">
        <ShieldAlert className="w-3.5 h-3.5" />
        {label}
      </span>
    );
  }
  if (status === 'In Progress') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-[#087443]">
        <Clock className="w-3.5 h-3.5" />
        {label}
      </span>
    );
  }
  if (status === 'Awaiting Result') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
        <Clock className="w-3.5 h-3.5" />
        {label}
      </span>
    );
  }
  return <span className="font-medium text-slate-500">{label}</span>;
}
