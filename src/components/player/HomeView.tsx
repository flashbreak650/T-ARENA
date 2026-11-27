import { ArrowRight, Calendar, Users } from 'lucide-react';
import { formatCurrency, formatDateTime, formatTournamentPrizeSummary } from '../../lib/api';
import { formatNum, localizeTournament, translations, type Lang } from '../../lib/i18n';
import type {
  Tournament,
  TournamentRegistration,
  UserProfile,
  WinnerRecord,
} from '../../types/tournament';
import { BannerImage } from '../ui/BannerImage';
import { BrandLogo } from '../ui/BrandLogo';
import { TournamentCard, TournamentStatusText } from './TournamentCard';

interface HomeViewProps {
  currentUser: UserProfile | null;
  tournaments: Tournament[];
  winners: WinnerRecord[];
  myRegistrations: TournamentRegistration[];
  currencySymbol: string;
  lang: Lang;
  onNavigateTab: (tab: 'tournaments' | 'matches' | 'leaderboard') => void;
  onOpenTournament: (id: string, focusJoin?: boolean) => void;
  onOpenAuth: () => void;
}

export function HomeView({
  currentUser,
  tournaments,
  myRegistrations,
  currencySymbol,
  lang,
  onNavigateTab,
  onOpenTournament,
  onOpenAuth,
}: HomeViewProps) {
  const t = translations[lang];

  const rawFeatured =
    tournaments.find((trn) => trn.featured && trn.status !== 'Completed') ||
    tournaments.find((trn) => trn.status === 'Open') ||
    tournaments[0];

  const featured = rawFeatured ? localizeTournament(rawFeatured, lang) : undefined;

  const showcaseTournaments = tournaments
    .filter((trn) => trn.status === 'Live' || trn.status === 'Open')
    .sort((a, b) => {
      if (a.status === 'Live' && b.status !== 'Live') return -1;
      if (a.status !== 'Live' && b.status === 'Live') return 1;
      return 0;
    })
    .slice(0, 3);

  const getJoinedStatus = (tournamentId: string) => {
    const reg = myRegistrations.find(
      (r) => r.tournamentId === tournamentId && r.status !== 'Rejected'
    );
    return reg?.status;
  };

  const featuredConfirmed = featured?.registeredCount ?? 0;
  const featuredCapacity = featured?.maxCapacity ?? 16;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 1. Featured Cup & Quick Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Welcome & Primary Actions */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-semibold tracking-wide text-[#087443]">
                {t.heroKicker}
              </p>
              {currentUser ? (
                <span className="text-[11px] font-medium text-slate-500 truncate">
                  {t.welcomeUser} {currentUser.username}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="text-[11px] font-bold text-[#15965B] hover:text-[#087443] whitespace-nowrap shrink-0"
                >
                  {t.signIn}
                </button>
              )}
            </div>

            <h1 className="font-display text-xl sm:text-2xl lg:text-[1.85rem] font-extrabold text-[#111827] leading-tight tracking-tight mt-2.5">
              {t.heroTitle}
            </h1>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigateTab('tournaments')}
                className="min-h-[42px] px-5 py-2 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                {t.heroPrimaryCta}
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('matches')}
                className="min-h-[42px] px-4 py-2 text-xs sm:text-sm font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                {t.myMatches}
              </button>
            </div>
          </div>
        </div>

        {/* Right: Featured Tournament Spotlight */}
        {featured && (
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col justify-between shadow-xs">
            <div
              onClick={() => onOpenTournament(featured.id, false)}
              className="relative h-36 sm:h-40 lg:flex-1 lg:min-h-[160px] cursor-pointer bg-slate-100 overflow-hidden"
            >
              <BannerImage
                src={featured.bannerUrl}
                alt={featured.title}
                className="w-full h-full lg:absolute lg:inset-0"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
              <div className="absolute bottom-3 left-4 right-4 text-white">
                <p className="text-[10px] font-semibold text-emerald-200">{t.featuredCup}</p>
                <h2 className="font-display text-base sm:text-lg font-extrabold leading-snug mt-0.5 line-clamp-1">
                  {featured.title}
                </h2>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <TournamentStatusText status={featured.status} lang={lang} />
                <span className="text-xs text-slate-500 font-mono-nums">
                  {formatNum(featuredConfirmed, lang)}/{formatNum(featuredCapacity, lang)} {t.slots}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 text-xs border-y border-slate-100 py-2.5">
                <div className="min-w-0">
                  <span className="text-slate-500 block text-[11px]">{t.prizePool}</span>
                  <span className="font-extrabold text-[#15965B] font-mono-nums text-sm block truncate">
                    {formatTournamentPrizeSummary(featured, currencySymbol, lang)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 block text-[11px]">{t.entryFee}</span>
                  <span className="font-bold text-[#111827] font-mono-nums text-sm">
                    {featured.entryFee === 0
                      ? t.free
                      : formatCurrency(featured.entryFee, currencySymbol, lang)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  {formatDateTime(featured.tournamentDate, lang)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  {formatNum(featured.pendingCount ?? 0, lang)} {t.pending}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onOpenTournament(featured.id, true)}
                  className="flex-1 min-h-[40px] px-3.5 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5"
                >
                  {getJoinedStatus(featured.id) ? t.checkStatus : t.joinTournament}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTournament(featured.id, false)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#087443] bg-[#E6F5ED] hover:bg-[#D5EFE1] rounded-xl transition-colors whitespace-nowrap"
                >
                  {t.details}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. Active & Open Tournaments Grid */}
      {showcaseTournaments.length > 0 && (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#111827]">
                {t.activeOpenTournaments}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('tournaments')}
              className="text-xs font-bold text-[#15965B] hover:text-[#087443] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              {t.browseAll}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {showcaseTournaments.map((trn) => (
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
        </section>
      )}

      {/* 3. Quiet Website Footer */}
      <footer className="border-t border-slate-200/80 pt-5 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <BrandLogo lang={lang} />
          <span aria-hidden="true">·</span>
          <span>{t.footerTagline}</span>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-medium">
          <button
            type="button"
            onClick={() => onNavigateTab('tournaments')}
            className="hover:text-[#15965B] transition-colors whitespace-nowrap"
          >
            {t.navTournaments}
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('matches')}
            className="hover:text-[#15965B] transition-colors whitespace-nowrap"
          >
            {t.navMatches}
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('leaderboard')}
            className="hover:text-[#15965B] transition-colors whitespace-nowrap"
          >
            {t.navLeaderboard}
          </button>
        </div>
      </footer>
    </div>
  );
}
