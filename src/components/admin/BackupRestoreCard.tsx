import { Copy, Download, FileText, HardDrive, Lock, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { api } from '../../lib/api';
import { translations, type Lang } from '../../lib/i18n';
import type { WhatsAppAdminPayload } from '../../types/tournament';

interface BackupRestoreCardProps {
  lang: Lang;
  storage?: WhatsAppAdminPayload['storage'];
  onRestored?: (whatsapp: WhatsAppAdminPayload) => Promise<void> | void;
  onSuccess: (title: string, message?: string) => void;
  onError: (title: string, message?: string) => void;
}

export function BackupRestoreCard({
  lang,
  storage,
  onRestored,
  onSuccess,
  onError,
}: BackupRestoreCardProps) {
  const t = translations[lang];
  const [backupPassword, setBackupPassword] = useState('');
  const [backupWorking, setBackupWorking] = useState(false);
  const [showPasteRestore, setShowPasteRestore] = useState(false);
  const [pastedBackupText, setPastedBackupText] = useState('');
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDownloadBackup = async () => {
    if (backupPassword.trim().length < 4) {
      onError(
        lang === 'bn' ? 'পাসওয়ার্ড দিন' : 'Password Required',
        lang === 'bn'
          ? 'কমপক্ষে ৪ অক্ষরের ব্যাকআপ পাসওয়ার্ড বা পিন লিখুন।'
          : 'Enter a backup password/PIN with at least 4 characters.'
      );
      return;
    }
    setBackupWorking(true);
    try {
      const res = await api.exportEncryptedBackup(backupPassword.trim());
      const blob = new Blob([res.backupText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onSuccess(
        lang === 'bn' ? 'ব্যাকআপ ডাউনলোড হয়েছে' : 'Backup Downloaded',
        res.includesWaSession
          ? lang === 'bn'
            ? 'WhatsApp সেশন ও সব সেটিংস এনক্রিপ্ট করে সংরক্ষণ করা হয়েছে।'
            : 'WhatsApp session and all settings encrypted & saved.'
          : undefined
      );
    } catch (err) {
      onError(
        lang === 'bn' ? 'ব্যাকআপ ডাউনলোড ব্যর্থ' : 'Backup Download Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBackupWorking(false);
    }
  };

  const handleCopyBackup = async () => {
    if (backupPassword.trim().length < 4) {
      onError(
        lang === 'bn' ? 'পাসওয়ার্ড দিন' : 'Password Required',
        lang === 'bn'
          ? 'কমপক্ষে ৪ অক্ষরের ব্যাকআপ পাসওয়ার্ড বা পিন লিখুন।'
          : 'Enter a backup password/PIN with at least 4 characters.'
      );
      return;
    }
    setBackupWorking(true);
    try {
      const res = await api.exportEncryptedBackup(backupPassword.trim());
      await navigator.clipboard.writeText(res.backupText);
      onSuccess(
        lang === 'bn' ? 'ব্যাকআপ কপি হয়েছে' : 'Backup Copied to Clipboard',
        lang === 'bn'
          ? 'নিরাপদ জায়গায় পেস্ট করে সংরক্ষণ করুন।'
          : 'Save the copied encrypted text safely.'
      );
    } catch (err) {
      onError(
        lang === 'bn' ? 'ব্যাকআপ কপি ব্যর্থ' : 'Copy Backup Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBackupWorking(false);
    }
  };

  const applyBackupRestore = async (rawBackupText: string) => {
    if (backupPassword.trim().length < 4) {
      onError(
        lang === 'bn' ? 'পাসওয়ার্ড দিন' : 'Password Required',
        lang === 'bn'
          ? 'রিস্টোর করতে ব্যাকআপ পাসওয়ার্ড বা পিন দিন।'
          : 'Enter the backup password/PIN to restore.'
      );
      return;
    }
    if (!rawBackupText.trim()) {
      onError(
        lang === 'bn' ? 'ব্যাকআপ খালি' : 'Empty Backup',
        lang === 'bn' ? 'বৈধ ব্যাকআপ ফাইল বা টেক্সট দিন।' : 'Provide valid encrypted backup data.'
      );
      return;
    }
    setBackupWorking(true);
    try {
      const res = await api.restoreEncryptedBackup(backupPassword.trim(), rawBackupText.trim());
      setShowPasteRestore(false);
      setPastedBackupText('');
      onSuccess(
        lang === 'bn' ? 'ব্যাকআপ রিস্টোর সফল হয়েছে!' : 'Backup Restored Successfully!',
        res.waReconnectAttempted
          ? lang === 'bn'
            ? 'সব সেটিংস রিস্টোর হয়েছে এবং WhatsApp পুনরায় কানেক্ট হচ্ছে।'
            : 'All settings restored and WhatsApp is reconnecting.'
          : undefined
      );
      if (onRestored) {
        await onRestored(res.whatsapp);
      }
    } catch (err) {
      onError(
        lang === 'bn' ? 'রিস্টোর ব্যর্থ' : 'Restore Failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBackupWorking(false);
    }
  };

  const handleBackupFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      await applyBackupRestore(text);
    } catch {
      onError(lang === 'bn' ? 'ফাইল পড়া যায়নি' : 'Failed to read backup file');
    }
  };

  return (
    <div
      id="wa-backup-restore-card"
      className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-[#E6F5ED] text-[#15965B] flex items-center justify-center shrink-0">
          <Lock className="w-4 h-4" />
        </div>
        <div>
          <h3 className="font-display text-base font-bold text-[#111827]">{t.waBackupTitle}</h3>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{t.waBackupDesc}</p>
        </div>
      </div>

      {storage && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
            storage.isPersistentVolume
              ? 'bg-[#F6FBF8] border-[#15965B]/30 text-[#087443]'
              : 'bg-amber-50/70 border-amber-200 text-amber-900'
          }`}
        >
          <HardDrive className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-bold">
              {storage.isPersistentVolume ? t.waVolumeActive : t.waVolumeEphemeral} (
              <span className="font-mono-nums break-all">{storage.dataDir}</span>)
            </p>
            <p className="text-[11px] opacity-90 mt-0.5">
              {storage.isPersistentVolume ? t.waVolumeActiveDesc : t.waVolumeEphemeralDesc}
            </p>
          </div>
        </div>
      )}

      <div>
        <label className="block text-xs font-bold text-[#111827] mb-1.5">
          {t.waBackupPinLabel}
        </label>
        <input
          type="password"
          value={backupPassword}
          onChange={(e) => setBackupPassword(e.target.value)}
          placeholder={t.waBackupPinPlaceholder}
          autoComplete="new-password"
          className="w-full min-h-[42px] px-3.5 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl"
        />
      </div>

      <input
        ref={backupFileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleBackupFileSelected}
        className="hidden"
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={backupWorking}
          onClick={handleDownloadBackup}
          className="min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          {t.waBackupDownloadBtn}
        </button>

        <button
          type="button"
          disabled={backupWorking}
          onClick={handleCopyBackup}
          className="min-h-[42px] px-4 py-2 text-xs font-bold text-[#087443] bg-[#E6F5ED] hover:bg-[#d5efe1] rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Copy className="w-4 h-4" />
          {t.waBackupCopyBtn}
        </button>

        <button
          type="button"
          disabled={backupWorking}
          onClick={() => backupFileInputRef.current?.click()}
          className="min-h-[42px] px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Upload className="w-4 h-4" />
          {t.waBackupRestoreFileBtn}
        </button>

        <button
          type="button"
          disabled={backupWorking}
          onClick={() => setShowPasteRestore((prev) => !prev)}
          className="min-h-[42px] px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <FileText className="w-4 h-4" />
          {t.waBackupRestorePasteBtn}
        </button>
      </div>

      {showPasteRestore && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
          <label className="block text-xs font-bold text-[#111827]">{t.waBackupPasteLabel}</label>
          <textarea
            rows={4}
            value={pastedBackupText}
            onChange={(e) => setPastedBackupText(e.target.value)}
            placeholder={t.waBackupPastePlaceholder}
            className="w-full px-3 py-2 text-xs font-mono-nums bg-white border border-slate-200 rounded-xl"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteRestore(false)}
              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={backupWorking || !pastedBackupText.trim()}
              onClick={() => applyBackupRestore(pastedBackupText)}
              className="min-h-[36px] px-4 py-1.5 text-xs font-bold text-white bg-[#15965B] hover:bg-[#087443] rounded-lg disabled:opacity-50"
            >
              {t.waBackupRestoreNowBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
