import { ArrowRight, Calendar, CheckCircle2, Clock, PauseCircle, Radio, Trophy, Users } from 'lucide-react';
import { formatCurrency, formatDateTime, formatTournamentPrizeSummary } from '../../lib/api';
import {
  formatNum,
  localizeTournament,
  translateTournamentStatus,
  translations,
  type Lang,
} from '../../lib/i18n';
import type { Tournament } from '../../types/tournament';
import { BannerImage } from '../ui/BannerImage';

interface TournamentCardProps {
  tournament: Tournament;
  currencySymbol?: string;
  alreadyJoinedStatus?: string;
  lang?: Lang;
  onViewDetails: (id: string) => void;
  onJoinClick: (id: string) => void;
}

export function TournamentStatusText({
  status,
  lang = 'en',
}: {
  status: Tournament['status'];
  lang?: Lang;
}) {
  const label = translateTournamentStatus(status, lang);
  if (status === 'Live') {
    return (
      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#15965B] whitespace-nowrap">
        <Radio className="w-3 h-3" />
        {label}
      </span>
    );
  }
  if (status === 'Open') {
    return (
      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#087443] whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" />
        {label}
      </span>
    );
  }
  if (status === 'Completed') {
    return (
      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600 whitespace-nowrap">
        <Trophy className="w-3 h-3" />
        {label}
      </span>
    );
  }
  if (status === 'Paused') {
    return (
      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-amber-700 whitespace-nowrap">
        <PauseCircle className="w-3 h-3" />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-500 whitespace-nowrap">
      <Clock className="w-3 h-3" />
      {label}
    </span>
  );
}

export function TournamentCard({
  tournament,
  currencySymbol = 'BDT',
  alreadyJoinedStatus,
  lang = 'en',
  onViewDetails,
  onJoinClick,
}: TournamentCardProps) {
  const t = translations[lang];
  const localized = localizeTournament(tournament, lang);
  const confirmed = tournament.registeredCount ?? 0;
  const capacity = tournament.maxCapacity;
  const fillPct = Math.min(100, Math.round((confirmed / Math.max(1, capacity)) * 100));
  const isFull = confirmed >= capacity;
  const canJoin = tournament.status === 'Open' && !isFull && !alreadyJoinedStatus;

  return (
    <article className="card-elevated-hover overflow-hidden flex flex-col">
      <div
        onClick={() => onViewDetails(tournament.id)}
        className="relative h-24 sm:h-28 w-full cursor-pointer overflow-hidden bg-slate-100"
      >
        <BannerImage
          src={tournament.bannerUrl}
          alt={localized.title}
          className="w-full h-full transition-transform duration-300 hover:scale-[1.02]"
        />
        <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
        <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between gap-2 text-white">
          <span className="text-[10px] font-medium text-white/95 truncate">
            {localized.matchFormat}
          </span>
          {tournament.isDemo && (
            <span className="text-[9.5px] font-medium text-emerald-200 whitespace-nowrap shrink-0">
              {t.demo}
            </span>
          )}
        </div>
      </div>

      <div className="p-3 flex-1 flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <TournamentStatusText status={tournament.status} lang={lang} />
          <span className="text-[10.5px] text-slate-500 font-mono-nums whitespace-nowrap">
            {formatNum(confirmed, lang)}/{formatNum(capacity, lang)} {t.players}
          </span>
        </div>

        <h3
          onClick={() => onViewDetails(tournament.id)}
          className="font-display text-sm sm:text-base font-bold text-[#111827] leading-snug cursor-pointer hover:text-[#15965B] transition-colors line-clamp-1"
        >
          {localized.title}
        </h3>

        <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 mt-0.5">
          <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
          <span className="truncate">{formatDateTime(tournament.tournamentDate, lang)}</span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <div className="bg-[#F2F6F4] rounded-xl px-2.5 py-1.5">
            <p className="text-[9.5px] text-slate-500">{t.entryFee}</p>
            <p className="text-xs font-bold text-[#111827] font-mono-nums">
              {tournament.entryFee === 0 ? t.free : formatCurrency(tournament.entryFee, currencySymbol, lang)}
            </p>
          </div>
          <div className="bg-[#E6F5ED] rounded-xl px-2.5 py-1.5 min-w-0">
            <p className="text-[9.5px] text-[#087443] font-medium">{t.prizePool}</p>
            <p className="text-xs font-bold text-[#15965B] font-mono-nums truncate">
              {formatTournamentPrizeSummary(tournament, currencySymbol, lang)}
            </p>
          </div>
        </div>

        <div className="mt-2.5">
          <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
            <span className="inline-flex items-center gap-1">
              <Users className="w-2.5 h-2.5" />
              {t.confirmed}
            </span>
            <span className="font-mono-nums font-semibold text-slate-700">
              {formatNum(fillPct, lang)}%
            </span>
          </div>
          <div className="h-1 w-full rounded-full bg-[#EDF2EF] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#15965B] to-[#22B573] transition-all duration-300"
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onViewDetails(tournament.id)}
            className="flex-1 min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl transition-colors whitespace-nowrap shrink-0 flex items-center justify-center"
          >
            {t.details}
          </button>

          {alreadyJoinedStatus ? (
            <button
              type="button"
              onClick={() => onViewDetails(tournament.id)}
              className="flex-1 min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-[#F2F6F4] hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 flex items-center justify-center"
            >
              {alreadyJoinedStatus === 'Pending' ? t.pending : t.joined}
            </button>
          ) : canJoin ? (
            <button
              type="button"
              onClick={() => onJoinClick(tournament.id)}
              className="flex-1 min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-white bg-gradient-to-r from-[#15965B] to-[#087443] hover:opacity-95 rounded-xl transition-opacity whitespace-nowrap shrink-0 flex items-center justify-center gap-1"
            >
              {t.joinNow}
              <ArrowRight className="w-3 h-3" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onViewDetails(tournament.id)}
              className="flex-1 min-h-[34px] px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-[#F2F6F4] hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              {tournament.status === 'Live'
                ? t.bracket
                : isFull
                  ? t.full
                  : t.results}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
