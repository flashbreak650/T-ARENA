import { ArrowLeft, Globe, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { translations, type Lang } from '../../lib/i18n';

interface AdminAuthGateProps {
  lang?: Lang;
  standalone?: boolean;
  serverUrl?: string;
  onChangeServerUrl?: (url: string) => void;
  onAuthenticated: (token: string) => void;
  onExit: () => void;
  onError: (title: string, message?: string) => void;
  onSuccess: (title: string, message?: string) => void;
}

export function AdminAuthGate({
  lang = 'en',
  standalone = false,
  serverUrl = '',
  onChangeServerUrl,
  onAuthenticated,
  onExit,
  onError,
  onSuccess,
}: AdminAuthGateProps) {
  const t = translations[lang];
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [configuredViaEnv, setConfiguredViaEnv] = useState(false);
  const [serverReachable, setServerReachable] = useState(true);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [draftServerUrl, setDraftServerUrl] = useState(serverUrl);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDraftServerUrl(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    let active = true;
    setLoadingStatus(true);
    api
      .getAdminAuthStatus()
      .then((res) => {
        if (!active) return;
        setServerReachable(true);
        setNeedsSetup(res.needsSetup);
        setConfiguredViaEnv(res.configuredViaEnv);
      })
      .catch((err) => {
        if (!active) return;
        setServerReachable(false);
        if (standalone) {
          setShowServerConfig(true);
        }
        onError(
          lang === 'bn' ? 'সার্ভার অনুপলব্ধ' : 'Server unavailable',
          err instanceof Error ? err.message : undefined
        );
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [serverUrl]);

  const handleSaveServer = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftServerUrl.trim();
    if (cleaned) {
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          onError(
            lang === 'bn' ? 'অবৈধ সার্ভার লিংক' : 'Invalid Server URL',
            lang === 'bn' ? 'http:// অথবা https:// দিয়ে লিংক দিন।' : 'Use http:// or https://'
          );
          return;
        }
      } catch {
        onError(
          lang === 'bn' ? 'অবৈধ সার্ভার লিংক' : 'Invalid Server URL',
          lang === 'bn' ? 'সঠিক ওয়েবসাইট/সার্ভার URL দিন।' : 'Enter a valid server URL.'
        );
        return;
      }
    }
    onChangeServerUrl?.(cleaned);
    setShowServerConfig(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (needsSetup) {
      if (passcode.length < 8) {
        onError(
          lang === 'bn' ? 'পাসকোড খুব ছোট' : 'Passcode too short',
          lang === 'bn'
            ? 'কমপক্ষে ৮ অক্ষরের অ্যাডমিন পাসকোড দিন।'
            : 'Choose an admin passcode of at least 8 characters.'
        );
        return;
      }
      if (passcode !== confirmPasscode) {
        onError(
          lang === 'bn' ? 'পাসকোড মিলছে না' : 'Passcodes do not match',
          lang === 'bn'
            ? 'একই অ্যাডমিন পাসকোড দুবার লিখুন।'
            : 'Confirm your admin passcode identically.'
        );
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.claimAdminPasscode(passcode);
        onSuccess(
          lang === 'bn' ? 'অ্যাডমিন অ্যাক্সেস নিশ্চিত' : 'Admin Access Claimed',
          lang === 'bn'
            ? 'আপনার অ্যাডমিন পাসকোড সার্ভারে নিরাপদে সংরক্ষিত হয়েছে।'
            : 'Your admin passcode has been securely hashed on the server.'
        );
        onAuthenticated(res.token);
      } catch (err) {
        onError(
          lang === 'bn' ? 'সেটআপ ব্যর্থ' : 'Setup failed',
          err instanceof Error ? err.message : undefined
        );
      } finally {
        setSubmitting(false);
      }
    } else {
      setSubmitting(true);
      try {
        const res = await api.adminLogin(passcode);
        onSuccess(lang === 'bn' ? 'অ্যাডমিন লগইন সম্পন্ন' : 'Admin Authenticated');
        onAuthenticated(res.token);
      } catch (err) {
        onError(
          lang === 'bn' ? 'অ্যাক্সেস বাতিল' : 'Access Denied',
          err instanceof Error ? err.message : undefined
        );
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="max-w-md mx-auto py-6">
      {!standalone && (
        <button
          type="button"
          onClick={onExit}
          className="mb-3 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t.backToPlayerApp}
        </button>
      )}

      <div className="card-elevated p-5 sm:p-6">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="w-10 h-10 rounded-xl bg-[#E6F5ED] text-[#15965B] flex items-center justify-center">
            {needsSetup ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          {standalone && onChangeServerUrl && (
            <button
              type="button"
              onClick={() => setShowServerConfig((prev) => !prev)}
              className="min-h-[32px] px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1"
            >
              <Globe className="w-3.5 h-3.5 text-[#15965B]" />
              {t.adminServerChangeBtn}
            </button>
          )}
        </div>

        <h1 className="font-display text-lg font-extrabold text-[#111827]">
          {needsSetup ? t.initAdminAccess : t.adminPortal}
        </h1>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          {loadingStatus
            ? t.verifying
            : needsSetup
              ? t.adminSetupDesc
              : configuredViaEnv
                ? t.adminEnvDesc
                : t.adminClaimedDesc}
        </p>

        {standalone && onChangeServerUrl && (showServerConfig || !serverReachable) && (
          <form
            onSubmit={handleSaveServer}
            className="mt-4 p-3.5 rounded-xl bg-[#F6FBF8] border border-[#15965B]/25 space-y-2.5"
          >
            <label className="block text-[11px] font-bold text-[#087443]">
              {t.adminServerUrlLabel}
            </label>
            <input
              type="url"
              value={draftServerUrl}
              onChange={(e) => setDraftServerUrl(e.target.value)}
              placeholder={t.adminServerUrlPlaceholder}
              className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                className="min-h-[34px] px-3.5 py-1 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg"
              >
                {t.adminServerUrlConnectBtn}
              </button>
            </div>
          </form>
        )}

        {!loadingStatus && serverReachable && (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {needsSetup ? t.createAdminPasscodeLabel : t.adminPasscodeLabel}
              </label>
              <input
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {t.confirmAdminPasscodeLabel}
                </label>
                <input
                  type="password"
                  required
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[42px] px-4 py-2 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting
                ? t.verifying
                : needsSetup
                  ? t.claimAdmin
                  : t.unlockAdmin}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
