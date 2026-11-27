import { Award, CheckCircle2, Crown, Flame, History, Search, ShieldAlert, Swords, Trophy, UserCheck, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatNum, translations, type Lang } from '../../lib/i18n';
import type { LeaderboardEntry, MatchRecord, WinnerRecord } from '../../types/tournament';

interface LeaderboardViewProps {
  entries: LeaderboardEntry[];
  winners: WinnerRecord[];
  matches: MatchRecord[];
  currentCarromId?: string;
  lang: Lang;
}

type TabMode = 'players' | 'results';
type FilterMode = 'all' | 'winners' | 'lost';

export function LeaderboardView({ entries, winners, matches, currentCarromId, lang }: LeaderboardViewProps) {
  const t = translations[lang];
  const [tab, setTab] = useState<TabMode>('players');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');

  // Map winner and match outcomes for players
  const playerOutcomes = useMemo(() => {
    const map = new Map<string, { status: 'Champion' | 'Winner' | 'Eliminated' | 'Active'; subtitle: string }>();
    
    // Check champions & winners from winners table
    for (const w of winners) {
      const key = w.carromPlayerId.toUpperCase();
      if (w.placement === 'Champion') {
        map.set(key, { status: 'Champion', subtitle: `${w.tournamentTitle} - চ্যাম্পিয়ন 👑` });
      } else if (!map.has(key)) {
        map.set(key, { status: 'Winner', subtitle: `${w.tournamentTitle} - বিজয়ী ✨` });
      }
    }

    // Check matches for recent outcomes
    for (const m of matches) {
      if (m.status === 'Completed' && m.winnerRegistrationId) {
        const winnerCarromId =
          m.winnerRegistrationId === m.player1RegistrationId
            ? m.player1CarromId
            : m.player2CarromId;
        if (winnerCarromId) {
          const winKey = winnerCarromId.toUpperCase();
          const loseKey =
            m.winnerRegistrationId === m.player1RegistrationId
              ? m.player2CarromId?.toUpperCase()
              : m.player1CarromId?.toUpperCase();
          if (!map.has(winKey)) {
            map.set(winKey, { status: 'Winner', subtitle: `${m.tournamentTitle || 'টুর্নামেন্ট'} - জয়ী` });
          }
          if (loseKey && !map.has(loseKey)) {
            map.set(loseKey, { status: 'Eliminated', subtitle: `${m.tournamentTitle || 'টুর্নামেন্ট'} - হেরে বাদ পড়েছে ❌` });
          }
        }
      }
    }

    return map;
  }, [winners, matches]);

  const enhancedEntries = useMemo(() => {
    return entries.map((entry) => {
      const outcome = playerOutcomes.get(entry.carromPoolId.toUpperCase());
      const status = outcome?.status || (entry.wins > 0 ? 'Winner' : entry.losses > 0 ? 'Eliminated' : 'Active');
      return {
        ...entry,
        outcomeStatus: status,
        outcomeText: outcome?.subtitle || (status === 'Champion' ? 'চ্যাম্পিয়ন 👑' : status === 'Winner' ? 'ম্যাচ বিজয়ী' : status === 'Eliminated' ? 'পরাজিত / বাদ' : 'সক্রিয় খেলোয়াড়'),
      };
    });
  }, [entries, playerOutcomes]);

  const filteredPlayers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enhancedEntries.filter((e) => {
      if (filter === 'winners' && e.outcomeStatus !== 'Champion' && e.outcomeStatus !== 'Winner') return false;
      if (filter === 'lost' && e.outcomeStatus !== 'Eliminated') return false;
      if (!q) return true;
      return e.username.toLowerCase().includes(q) || e.carromPoolId.toLowerCase().includes(q);
    });
  }, [enhancedEntries, filter, query]);

  const completedMatches = useMemo(() => {
    return matches.filter((m) => m.status === 'Completed').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [matches]);

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#111827]">
            {t.leaderboardTitle}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">{t.leaderboardSubtitle}</p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlayers}
              aria-label={t.searchPlayers}
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
            />
          </div>
        </div>
      </div>

      {/* Mode Tabs: All Players vs Match Results */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('players')}
          className={`min-h-[38px] px-4 py-1.5 text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5 ${
            tab === 'players'
              ? 'bg-[#15965B] text-white shadow-xs'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          {t.tabAllPlayers} ({enhancedEntries.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('results')}
          className={`min-h-[38px] px-4 py-1.5 text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5 ${
            tab === 'results'
              ? 'bg-[#15965B] text-white shadow-xs'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Swords className="w-4 h-4" />
          {t.tabMatchResults} ({completedMatches.length})
        </button>
      </div>

      {tab === 'players' && (
        <>
          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: t.tabAllPlayers, icon: Trophy },
              { id: 'winners', label: t.winnersStat, icon: Crown },
              { id: 'lost', label: t.eliminatedStat, icon: XCircle },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id as FilterMode)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg border transition-colors inline-flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-[#E6F5ED] text-[#087443] border-[#15965B]/30 font-bold'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#15965B]" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Players List Table */}
          <div className="card-elevated overflow-hidden">
            {filteredPlayers.length === 0 ? (
              <div className="p-8 text-center">
                <Trophy className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-700 mt-2">{t.noPlayersFound}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-[#F6FBF8] text-[10.5px] font-semibold text-slate-500">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">{t.player}</th>
                      <th className="py-2.5 px-3">{t.statusColumn}</th>
                      <th className="py-2.5 px-3 text-right">{t.wins}</th>
                      <th className="py-2.5 px-3 text-right">{t.losses}</th>
                      <th className="py-2.5 px-3 text-right">{t.titles}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredPlayers.map((entry, idx) => {
                      const isMe = entry.carromPoolId === currentCarromId;
                      const isChampion = entry.outcomeStatus === 'Champion';
                      const isWinner = entry.outcomeStatus === 'Winner';
                      const isLost = entry.outcomeStatus === 'Eliminated';

                      return (
                        <tr
                          key={entry.id}
                          className={isMe ? 'bg-[#E6F5ED]/60' : 'hover:bg-[#F6FBF8]/70'}
                        >
                          <td className="py-3 px-3 font-mono-nums font-bold text-slate-500">
                            {formatNum(idx + 1, lang)}
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 text-xs font-bold text-[#087443]">
                                {entry.avatarUrl ? (
                                  <img
                                    src={entry.avatarUrl}
                                    alt={entry.username}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  entry.username.slice(0, 2).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-[#111827] truncate flex items-center gap-1.5">
                                  {entry.username}
                                  {isMe && <span className="text-[#15965B] text-[10px]">{t.youTag}</span>}
                                </p>
                                <p className="text-[10px] text-slate-500 font-mono-nums">
                                  {entry.carromPoolId}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-bold ${
                                isChampion
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                  : isWinner
                                    ? 'bg-[#E6F5ED] text-[#087443] border border-[#15965B]/30'
                                    : isLost
                                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                      : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {isChampion ? <Crown className="w-3 h-3 text-amber-600" /> : null}
                              {isWinner ? <CheckCircle2 className="w-3 h-3 text-[#15965B]" /> : null}
                              {isLost ? <XCircle className="w-3 h-3 text-rose-600" /> : null}
                              <span>{entry.outcomeText}</span>
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono-nums font-bold text-[#15965B]">
                            {formatNum(entry.wins, lang)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-nums text-slate-600">
                            {formatNum(entry.losses, lang)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-nums font-bold text-[#111827]">
                            {formatNum(entry.championships, lang)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'results' && (
        <div className="card-elevated overflow-hidden">
          {completedMatches.length === 0 ? (
            <div className="p-8 text-center">
              <Swords className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-700 mt-2">{t.noMatchResultsYet}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {completedMatches.map((match) => {
                const p1Won = match.winnerRegistrationId === match.player1RegistrationId;
                const p2Won = match.winnerRegistrationId === match.player2RegistrationId;

                return (
                  <div key={match.id} className="p-4 space-y-2 hover:bg-[#F6FBF8]/60 transition-colors">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-medium">
                      <span className="font-bold text-[#15965B]">
                        {match.tournamentTitle || 'টুর্নামেন্ট'} · {match.roundLabel}
                      </span>
                      <span className="font-mono-nums">
                        ম্যাচ #{formatNum(match.matchNumber, lang)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-[#F2F6F4]/70 p-3 rounded-xl border border-slate-200/60">
                      {/* Player 1 */}
                      <div className={`flex items-center justify-between gap-2 p-2 rounded-lg ${p1Won ? 'bg-[#E6F5ED] border border-[#15965B]/30' : 'bg-white'}`}>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#111827] truncate flex items-center gap-1.5">
                            {match.player1Username}
                            {p1Won && <Crown className="w-3.5 h-3.5 text-[#15965B] shrink-0" />}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono-nums">{match.player1CarromId}</p>
                        </div>
                        <span className={`text-sm font-mono-nums font-extrabold px-2.5 py-0.5 rounded-md ${p1Won ? 'bg-[#15965B] text-white' : 'bg-slate-100 text-slate-700'}`}>
                          {formatNum(match.player1Score, lang)}
                        </span>
                      </div>

                      {/* Player 2 */}
                      <div className={`flex items-center justify-between gap-2 p-2 rounded-lg ${p2Won ? 'bg-[#E6F5ED] border border-[#15965B]/30' : 'bg-white'}`}>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#111827] truncate flex items-center gap-1.5">
                            {match.player2Username || 'বাই (Bye)'}
                            {p2Won && <Crown className="w-3.5 h-3.5 text-[#15965B] shrink-0" />}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono-nums">{match.player2CarromId || '—'}</p>
                        </div>
                        {match.player2CarromId ? (
                          <span className={`text-sm font-mono-nums font-extrabold px-2.5 py-0.5 rounded-md ${p2Won ? 'bg-[#15965B] text-white' : 'bg-slate-100 text-slate-700'}`}>
                            {formatNum(match.player2Score, lang)}
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-semibold text-[#15965B]">বাই</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
