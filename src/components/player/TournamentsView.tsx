import { Search, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { localizeTournament, translations, type Lang } from '../../lib/i18n';
import type { Tournament, TournamentRegistration } from '../../types/tournament';
import { TournamentCard } from './TournamentCard';

interface TournamentsViewProps {
  tournaments: Tournament[];
  myRegistrations: TournamentRegistration[];
  currencySymbol: string;
  lang: Lang;
  onOpenTournament: (id: string, focusJoin?: boolean) => void;
}

type FilterStatus = 'All' | 'Open' | 'Live' | 'Completed';

export function TournamentsView({
  tournaments,
  myRegistrations,
  currencySymbol,
  lang,
  onOpenTournament,
}: TournamentsViewProps) {
  const t = translations[lang];
  const [filter, setFilter] = useState<FilterStatus>('All');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tournaments.filter((trn) => {
      if (filter !== 'All' && trn.status !== filter) return false;
      const loc = localizeTournament(trn, lang);
      if (
        q &&
        !trn.title.toLowerCase().includes(q) &&
        !loc.title.toLowerCase().includes(q) &&
        !trn.matchFormat.toLowerCase().includes(q) &&
        !loc.matchFormat.toLowerCase().includes(q) &&
        !trn.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tournaments, filter, search, lang]);

  const getJoinedStatus = (tournamentId: string) => {
    const reg = myRegistrations.find(
      (r) => r.tournamentId === tournamentId && r.status !== 'Rejected'
    );
    return reg?.status;
  };

  const tabs: Array<{ id: FilterStatus; label: string }> = [
    { id: 'All', label: t.statusAll },
    { id: 'Open', label: t.statusOpen },
    { id: 'Live', label: t.statusLive },
    { id: 'Completed', label: t.statusCompleted },
  ];

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#111827]">
            {t.tournamentsTitle}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">{t.tournamentsSubtitle}</p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchTournaments}
            aria-label={t.searchTournaments}
            className="w-full min-h-[36px] pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
          />
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-white rounded-full shadow-xs overflow-x-auto max-w-full">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
              filter === tab.id
                ? 'bg-[#E6F5ED] text-[#087443]'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="card-elevated p-8 text-center">
          <Trophy className="w-8 h-8 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-[#111827] mt-2">{t.noMatchingTournaments}</h3>
          {(filter !== 'All' || search) && (
            <button
              type="button"
              onClick={() => {
                setFilter('All');
                setSearch('');
              }}
              className="mt-3 min-h-[36px] px-4 py-1.5 text-xs font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl transition-colors"
            >
              {t.resetFilters}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((trn) => (
            <TournamentCard
              key={trn.id}
              tournament={trn}
              currencySymbol={currencySymbol}
              alreadyJoinedStatus={getJoinedStatus(trn.id)}
              lang={lang}
              onViewDetails={(id) => onOpenTournament(id, false)}
              onJoinClick={(id) => onOpenTournament(id, true)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
