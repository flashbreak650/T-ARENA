import { AlertTriangle } from 'lucide-react';
import { translations, type Lang } from '../../lib/i18n';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  lang?: Lang;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  loading = false,
  lang = 'en',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  const t = translations[lang];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              destructive ? 'bg-rose-50 text-rose-600' : 'bg-[#E6F5ED] text-[#15965B]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 id="confirm-dialog-title" className="text-base font-bold text-[#111827]">
              {title}
            </h3>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{description}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {cancelLabel || t.cancel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`min-h-[40px] px-5 py-2 text-xs sm:text-sm font-semibold text-white rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              destructive
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-[#15965B] hover:bg-[#087443]'
            }`}
          >
            {loading ? t.processing : confirmLabel || t.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
