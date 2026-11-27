import { Shield } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminAuthGate } from './components/admin/AdminAuthGate';
import { AdminDashboard, type AdminSection } from './components/admin/AdminDashboard';
import { BrandLogo } from './components/ui/BrandLogo';
import { ToastContainer, type ToastItem } from './components/ui/Toast';
import { api } from './lib/api';
import { translations, type Lang } from './lib/i18n';

const SERVER_URL_STORAGE_KEY = 'tarena_admin_server_url';

function getInitialLang(): Lang {
  try {
    const saved = window.localStorage.getItem('carromx_lang');
    if (saved === 'bn' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'bn';
}

function getSafeStoredServerUrl(): string {
  const envUrl = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_API_BASE_URL?.trim();
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin + parsed.pathname.replace(/\/+$/, '');
      }
    } catch {
      // Ignore invalid env URL
    }
  }
  try {
    const stored = window.localStorage.getItem(SERVER_URL_STORAGE_KEY)?.trim();
    if (stored) {
      const parsed = new URL(stored);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin + parsed.pathname.replace(/\/+$/, '');
      }
    }
  } catch {
    // Ignore storage or URL parse errors
  }
  return '';
}

function getInitialSectionFromQuery(): AdminSection {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const adminSectionParam = urlParams.get('admin') || urlParams.get('section');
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
    if (adminSectionParam && validSections.includes(adminSectionParam as AdminSection)) {
      return adminSectionParam as AdminSection;
    }
  } catch {
    // Ignore malformed query strings
  }
  return 'overview';
}

export default function AdminApp() {
  const [lang, setLang] = useState<Lang>(getInitialLang);
  const [serverUrl, setServerUrl] = useState<string>(() => {
    const initial = getSafeStoredServerUrl();
    if (initial) {
      api.setBaseUrl(initial);
    }
    return initial;
  });
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [initialAdminSection] = useState<AdminSection>(getInitialSectionFromQuery);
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

  const handleChangeServerUrl = (nextUrl: string) => {
    const cleaned = nextUrl.trim();
    api.setBaseUrl(cleaned || null);
    const normalized = api.getBaseUrl();
    setServerUrl(normalized);
    try {
      if (normalized) {
        window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
    onSuccess(
      lang === 'bn' ? 'সার্ভার লিংক আপডেট হয়েছে' : 'Server URL updated',
      normalized || (lang === 'bn' ? 'ডিফল্ট একই সার্ভার' : 'Same-origin server')
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F6F4] text-[#111827]">
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />

      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto h-full px-3.5 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo lang={lang} />
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#087443] bg-[#E6F5ED] px-2.5 py-1 rounded-lg whitespace-nowrap">
              <Shield className="w-3.5 h-3.5" />
              {t.adminStandaloneTitle}
            </span>
          </div>

          <div
            role="group"
            aria-label="Language Switcher"
            className="h-8 p-0.5 bg-white border border-slate-200 rounded-full inline-flex items-center shadow-xs shrink-0"
          >
            <button
              type="button"
              onClick={() => handleSelectLang('en')}
              aria-pressed={lang === 'en'}
              className={`h-7 px-2.5 text-[10.5px] font-bold rounded-full transition-colors whitespace-nowrap ${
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
              className={`h-7 px-2.5 text-[10.5px] font-bold rounded-full transition-colors whitespace-nowrap ${
                lang === 'bn'
                  ? 'bg-[#15965B] text-white'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              {t.langBn}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-12">
        {adminAuthenticated ? (
          <AdminDashboard
            lang={lang}
            standalone
            initialSection={initialAdminSection}
            onExit={() => {}}
            onLogout={() => {
              api.setAdminToken(null);
              setAdminAuthenticated(false);
              onSuccess(lang === 'bn' ? 'অ্যাডমিন সেশন লক করা হয়েছে' : 'Admin session locked');
            }}
            onSuccess={onSuccess}
            onError={onError}
            onPublicDataChanged={async () => {}}
          />
        ) : (
          <AdminAuthGate
            lang={lang}
            standalone
            serverUrl={serverUrl}
            onChangeServerUrl={handleChangeServerUrl}
            onAuthenticated={(token) => {
              api.setAdminToken(token);
              setAdminAuthenticated(true);
            }}
            onExit={() => {}}
            onError={onError}
            onSuccess={onSuccess}
          />
        )}
      </main>
    </div>
  );
}
