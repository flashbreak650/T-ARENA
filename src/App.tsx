import {
  AlertTriangle,
  BarChart3,
  Bell,
  Home,
  Shield,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminAuthGate } from './components/admin/AdminAuthGate';
import { AdminDashboard, type AdminSection } from './components/admin/AdminDashboard';
import { HomeView } from './components/player/HomeView';
import { LeaderboardView } from './components/player/LeaderboardView';
import { MyMatchesView } from './components/player/MyMatchesView';
import { PlayerAuthModal } from './components/player/PlayerAuthModal';
import { TournamentDetailView } from './components/player/TournamentDetailView';
import { TournamentsView } from './components/player/TournamentsView';
import { BrandLogo } from './components/ui/BrandLogo';
import { ToastContainer, type ToastItem } from './components/ui/Toast';
import { api, formatDateTime, type BootstrapPayload } from './lib/api';
import { formatNum, localizeNotification, translations, type Lang } from './lib/i18n';
import type { UserProfile } from './types/tournament';

type NavTab = 'home' | 'tournaments' | 'matches' | 'leaderboard';

function getInitialLang(): Lang {
  try {
    const saved = window.localStorage.getItem('carromx_lang');
    if (saved === 'bn' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

export default function App() {
  const [lang, setLang] = useState<Lang>(getInitialLang);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null);
  const [focusJoinOnOpen, setFocusJoinOnOpen] = useState(false);

  const [adminMode, setAdminMode] = useState(false);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [initialAdminSection, setInitialAdminSection] = useState<AdminSection>('overview');
  const [playerOnlyMode, setPlayerOnlyMode] = useState<boolean>(
    () =>
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_APP_MODE ===
      'player'
  );

  const [backendConnected, setBackendConnected] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const t = translations[lang];

  const pushToast = useCallback(
    (type: ToastItem['type'], title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    []
  );

  const onSuccess = useCallback(
    (title: string, message?: string) => pushToast('success', title, message),
    [pushToast]
  );
  const onError = useCallback(
    (title: string, message?: string) => pushToast('error', title, message),
    [pushToast]
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem('carromx_lang', lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang]);

  const handleSelectLang = (nextLang: Lang) => {
    if (nextLang === lang) return;
    setLang(nextLang);
    onSuccess(nextLang === 'bn' ? 'ভাষা বাংলা করা হয়েছে' : 'Language set to English');
  };

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await api.getBootstrap();
      setBootstrap(data);
      setBackendConnected(true);
    } catch {
      setBackendConnected(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      try {
        const health = await api.checkHealth();
        const isPlayerOnly =
          health.appMode === 'player' ||
          (import.meta as unknown as { env?: Record<string, string | undefined> }).env
            ?.VITE_APP_MODE === 'player';
        if (active && isPlayerOnly) {
          setPlayerOnlyMode(true);
        }
        if (!api.getPlayerToken()) {
          try {
            const demo = await api.demoLogin('usr-rafi');
            api.setPlayerToken(demo.token);
          } catch {
            // Continue unauthenticated if demo account unavailable
          }
        }
        const data = await api.getBootstrap();
        if (!active) return;
        setBootstrap(data);
        setBackendConnected(true);
        try {
          const urlParams = new URLSearchParams(window.location.search);
          const linkedTournament = urlParams.get('tournament');
          const adminSectionParam = urlParams.get('admin');
          if (adminSectionParam && !isPlayerOnly) {
            const validSections: AdminSection[] = [
              'overview',
              'create',
              'tournaments',
              'players',
              'payments',
              'lottery',
              'matches',
              'results',
              'prizes',
              'whatsapp',
              'backup',
              'settings',
            ];
            const targetSection = validSections.includes(adminSectionParam as AdminSection)
              ? (adminSectionParam as AdminSection)
              : 'payments';
            setInitialAdminSection(targetSection);
            setAdminMode(true);
            setSelectedTournamentId(null);
          } else if (
            linkedTournament &&
            data.tournaments.some((item) => item.id === linkedTournament)
          ) {
            setSelectedTournamentId(linkedTournament);
          }
        } catch {
          // Ignore malformed query strings
        }
      } catch {
        if (!active) return;
        setBackendConnected(false);
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const handleOpenTournament = (id: string, focusJoin = false) => {
    setSelectedTournamentId(id);
    setFocusJoinOnOpen(focusJoin);
    setAdminMode(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateTab = (tab: NavTab) => {
    setSelectedTournamentId(null);
    setAdminMode(false);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePlayerAuthenticated = async (token: string, user: UserProfile) => {
    api.setPlayerToken(token);
    onSuccess(
      lang === 'bn' ? `${user.username} হিসেবে সাইন ইন হয়েছে` : `Signed in as ${user.username}`
    );
    await refreshBootstrap();
  };

  const handlePlayerLogout = async () => {
    api.setPlayerToken(null);
    onSuccess(lang === 'bn' ? 'সাইন আউট হয়েছে' : 'Signed out');
    await refreshBootstrap();
  };

  const handleOpenNotifications = async () => {
    setNotifDrawerOpen(true);
    if (bootstrap?.currentUser && bootstrap.notifications.some((n) => !n.read)) {
      try {
        await api.markNotificationsRead();
        await refreshBootstrap();
      } catch {
        // Non-critical
      }
    }
  };

  const unreadCount = bootstrap?.notifications.filter((n) => !n.read).length || 0;
  const currencySymbol = bootstrap?.paymentConfig.currencySymbol || 'BDT';

  const navTabs: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: t.navHome, icon: Home },
    { id: 'tournaments', label: t.navTournaments, icon: Trophy },
    { id: 'matches', label: t.navMatches, icon: Swords },
    { id: 'leaderboard', label: t.navLeaderboard, icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F6F4] text-[#111827]">
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />

      {/* Compact Top Bar with Language Toggle (EN / বাংলা), Notifications & Admin */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto h-full px-3.5 sm:px-6 flex items-center justify-between gap-3 md:gap-8">
          <button
            type="button"
            onClick={() => handleNavigateTab('home')}
            className="focus-visible:outline-2 focus-visible:outline-[#15965B] rounded-lg"
            aria-label={t.brandName}
          >
            <BrandLogo lang={lang} />
          </button>

          {/* Desktop Navigation Links (4 concise tabs, no Profile tab) */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            {navTabs.map((tab) => {
              const isActive = !adminMode && !selectedTournamentId && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigateTab(tab.id)}
                  className={`py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    isActive
                      ? 'text-[#15965B] border-[#15965B]'
                      : 'text-slate-600 border-transparent hover:text-[#111827]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Right Action Controls: Segmented EN / বাংলা Toggle + Notifications + Admin */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              role="group"
              aria-label="Language Switcher"
              className="h-8 p-0.5 bg-white rounded-full inline-flex items-center shadow-xs shrink-0"
            >
              <button
                type="button"
                onClick={() => handleSelectLang('en')}
                aria-pressed={lang === 'en'}
                className={`h-7 px-2 text-[10.5px] font-bold rounded-full transition-colors whitespace-nowrap ${
                  lang === 'en'
                    ? 'bg-[#15965B] text-white'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                {t.langEn}
              </button>
              <button
                type="button"
                onClick={() => handleSelectLang('bn')}
                aria-pressed={lang === 'bn'}
                className={`h-7 px-2 text-[10.5px] font-bold rounded-full transition-colors whitespace-nowrap ${
                  lang === 'bn'
                    ? 'bg-[#15965B] text-white'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                {t.langBn}
              </button>
            </div>

            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label={t.notifications}
              className="relative icon-circle-btn w-8 h-8 flex items-center justify-center text-slate-700 hover:text-[#15965B] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#15965B] text-white text-[9px] font-bold font-mono-nums flex items-center justify-center">
                  {formatNum(unreadCount, lang)}
                </span>
              )}
            </button>

            {!playerOnlyMode && (
              <button
                type="button"
                onClick={() => {
                  setAdminMode((prev) => !prev);
                  setSelectedTournamentId(null);
                }}
                aria-label={adminMode ? t.navPlayer : t.navAdmin}
                className={`h-8 px-2.5 sm:px-3 text-[11px] font-semibold rounded-full inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-all shadow-xs ${
                  adminMode
                    ? 'bg-[#087443] text-white'
                    : 'bg-white text-[#087443] hover:bg-[#E6F5ED]'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>{adminMode ? t.navPlayer : t.navAdmin}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Disconnected Backend Warning Banner */}
      {!backendConnected && !loading && (
        <div className="bg-amber-50 border-b border-amber-200 px-3.5 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs font-medium text-amber-900">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              {t.backendUnreachable}
            </span>
            <button
              type="button"
              onClick={refreshBootstrap}
              className="px-2.5 py-1 bg-white border border-amber-300 rounded-lg font-semibold shrink-0"
            >
              {t.retry}
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-4 pb-20 md:pb-10">
        {loading && !bootstrap ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-44 bg-white rounded-2xl" />
            <div className="h-36 bg-white rounded-2xl" />
            <div className="h-36 bg-white rounded-2xl" />
          </div>
        ) : adminMode ? (
          adminAuthenticated ? (
            <AdminDashboard
              lang={lang}
              initialSection={initialAdminSection}
              onExit={() => setAdminMode(false)}
              onLogout={() => {
                api.setAdminToken(null);
                setAdminAuthenticated(false);
                setAdminMode(false);
                onSuccess(lang === 'bn' ? 'অ্যাডমিন সেশন লক করা হয়েছে' : 'Admin session locked');
              }}
              onSuccess={onSuccess}
              onError={onError}
              onPublicDataChanged={refreshBootstrap}
            />
          ) : (
            <AdminAuthGate
              lang={lang}
              onAuthenticated={(token) => {
                api.setAdminToken(token);
                setAdminAuthenticated(true);
              }}
              onExit={() => setAdminMode(false)}
              onError={onError}
              onSuccess={onSuccess}
            />
          )
        ) : selectedTournamentId && bootstrap ? (
          <TournamentDetailView
            tournamentId={selectedTournamentId}
            initialFocusJoin={focusJoinOnOpen}
            currentUser={bootstrap.currentUser}
            paymentConfig={bootstrap.paymentConfig}
            myRegistrations={bootstrap.myRegistrations}
            myPayments={bootstrap.myPayments}
            lang={lang}
            onBack={() => setSelectedTournamentId(null)}
            onSuccess={onSuccess}
            onError={onError}
            onRefreshBootstrap={refreshBootstrap}
          />
        ) : bootstrap ? (
          <>
            {activeTab === 'home' && (
              <HomeView
                currentUser={bootstrap.currentUser}
                tournaments={bootstrap.tournaments}
                winners={bootstrap.winners}
                myRegistrations={bootstrap.myRegistrations}
                currencySymbol={currencySymbol}
                lang={lang}
                onNavigateTab={handleNavigateTab}
                onOpenTournament={handleOpenTournament}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {activeTab === 'tournaments' && (
              <TournamentsView
                tournaments={bootstrap.tournaments}
                myRegistrations={bootstrap.myRegistrations}
                currencySymbol={currencySymbol}
                lang={lang}
                onOpenTournament={handleOpenTournament}
              />
            )}

            {activeTab === 'matches' && (
              <MyMatchesView
                currentUser={bootstrap.currentUser}
                myMatches={bootstrap.myMatches}
                myPayments={bootstrap.myPayments}
                currencySymbol={currencySymbol}
                lang={lang}
                onOpenAuth={() => setAuthModalOpen(true)}
                onLogout={handlePlayerLogout}
                onOpenTournament={(id) => handleOpenTournament(id, false)}
                onSuccess={onSuccess}
                onError={onError}
                onRefresh={refreshBootstrap}
              />
            )}

            {activeTab === 'leaderboard' && (
              <LeaderboardView
                entries={bootstrap.leaderboard}
                winners={bootstrap.winners}
                matches={bootstrap.matches}
                currentCarromId={bootstrap.currentUser?.carromPoolId}
                lang={lang}
              />
            )}
          </>
        ) : (
          <div className="card-elevated p-6 text-center max-w-md mx-auto">
            <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
            <h2 className="font-display text-base font-bold text-[#111827] mt-2">
              {t.backendRequired}
            </h2>
            <button
              type="button"
              onClick={refreshBootstrap}
              className="mt-3 min-h-[38px] px-4 py-1.5 text-xs font-bold text-white bg-[#15965B] rounded-xl"
            >
              {t.reconnect}
            </button>
          </div>
        )}
      </main>

      {/* Mobile Floating Rounded-Full Bottom Navigation Dock (4 Clean Tabs, No Profile) */}
      {!adminMode && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-2.5 left-5 right-5 max-w-xs mx-auto z-40 rounded-full bg-white/95 backdrop-blur-md shadow-[0_8px_24px_rgba(15,35,24,0.12)] p-1"
        >
          <div className="grid grid-cols-4 items-center gap-0.5">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = !selectedTournamentId && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigateTab(tab.id)}
                  className={`min-h-[40px] rounded-full flex flex-col items-center justify-center gap-0.5 px-1 transition-all ${
                    isActive
                      ? 'bg-[#E6F5ED] text-[#15965B]'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4" strokeWidth={isActive ? 2.4 : 1.9} />
                  <span className="text-[9.5px] font-semibold tracking-tight whitespace-nowrap">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Notifications Drawer */}
      {notifDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white h-full shadow-2xl flex flex-col">
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#111827]">
                {t.notifications}
              </h2>
              <button
                type="button"
                onClick={() => setNotifDrawerOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {!bootstrap?.currentUser ? (
                <div className="p-6 text-center text-xs text-slate-500">{t.signInToViewDesc}</div>
              ) : bootstrap.notifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">{t.noNotifications}</div>
              ) : (
                bootstrap.notifications.map((n) => {
                  const localized = localizeNotification(n, lang);
                  return (
                    <div key={n.id} className="p-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[#111827]">{localized.title}</p>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {formatDateTime(n.createdAt, lang)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {localized.message}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Player Auth Modal */}
      <PlayerAuthModal
        open={authModalOpen}
        lang={lang}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handlePlayerAuthenticated}
        onError={onError}
      />
    </div>
  );
}
