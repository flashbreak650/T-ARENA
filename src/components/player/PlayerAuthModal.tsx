import { ShieldCheck, Sparkles, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { translations, type Lang } from '../../lib/i18n';
import type { UserProfile } from '../../types/tournament';

interface PlayerAuthModalProps {
  open: boolean;
  lang?: Lang;
  onClose: () => void;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onError: (title: string, message?: string) => void;
}

export function PlayerAuthModal({
  open,
  lang = 'en',
  onClose,
  onAuthenticated,
  onError,
}: PlayerAuthModalProps) {
  const t = translations[lang];
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [carromPoolId, setCarromPoolId] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.playerLogin({ identifier: identifier.trim(), password });
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      onError(
        lang === 'bn' ? 'সাইন ইন ব্যর্থ হয়েছে' : 'Sign in failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.playerRegister({
        username: username.trim(),
        carromPoolId: carromPoolId.trim().toUpperCase(),
        contactNumber: contactNumber.trim(),
        email: email.trim(),
        password,
      });
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      onError(
        lang === 'bn' ? 'অ্যাকাউন্ট তৈরি ব্যর্থ হয়েছে' : 'Registration failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDemoQuickLogin = async (demoUserId: string) => {
    setLoading(true);
    try {
      const res = await api.demoLogin(demoUserId);
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      onError(
        lang === 'bn' ? 'ডেমো লগইন ব্যর্থ হয়েছে' : 'Demo login failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#15965B]" />
            <h2 className="font-display text-base font-bold text-[#111827]">
              {t.playerAccountTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Demo Mode Switcher */}
        <div className="mb-4 p-3 rounded-xl bg-[#F6FBF8] border border-[#15965B]/20">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#087443] mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            {t.demoAccountsTitle}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemoQuickLogin('usr-rafi')}
              className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-[#087443] bg-white border border-[#15965B]/30 hover:bg-[#E6F5ED] rounded-xl transition-colors"
            >
              RafiStriker ({t.demo})
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemoQuickLogin('usr-tanvir')}
              className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-[#087443] bg-white border border-[#15965B]/30 hover:bg-[#E6F5ED] rounded-xl transition-colors"
            >
              TanvirAce ({t.demo})
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-3.5">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`min-h-[34px] text-xs font-semibold rounded-lg transition-colors ${
              mode === 'login' ? 'bg-white text-[#087443] shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.signIn}
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`min-h-[34px] text-xs font-semibold rounded-lg transition-colors ${
              mode === 'register' ? 'bg-white text-[#087443] shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.createAccountTab}
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {t.idOrEmailLabel}
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="CP-8841209"
                className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {t.passwordLabel}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#15965B]/25 focus:border-[#15965B]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[42px] px-4 py-2 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors disabled:opacity-50"
            >
              {loading ? t.signingIn : t.signIn}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {t.carromUsernameLabel}
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t.placeholderUsername}
                className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {t.carromIdLabel}
                </label>
                <input
                  type="text"
                  required
                  value={carromPoolId}
                  onChange={(e) => setCarromPoolId(e.target.value)}
                  placeholder={t.placeholderPlayerId}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {t.phoneLabel}
                </label>
                <input
                  type="tel"
                  required
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  placeholder={t.placeholderPhone}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-mono-nums border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {t.emailOptionalLabel}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="player@example.com"
                className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {t.passwordMinLabel}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[42px] px-4 py-2 text-xs sm:text-sm font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl transition-colors disabled:opacity-50"
            >
              {loading ? t.creatingAccount : t.createPlayerAccount}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
