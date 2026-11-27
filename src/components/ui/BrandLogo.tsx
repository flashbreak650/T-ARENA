import type { Lang } from '../../lib/i18n';

export function BrandLogo({ compact = false, lang = 'en' }: { compact?: boolean; lang?: Lang }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0">
      <svg
        width="28"
        height="28"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="w-7 h-7 shrink-0"
      >
        <rect width="36" height="36" rx="10" fill="#15965B" />
        <rect x="4" y="4" width="28" height="28" rx="7" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" />
        <circle cx="18" cy="18" r="8" stroke="#FFFFFF" strokeWidth="2" />
        <circle cx="18" cy="18" r="3.2" fill="#FFFFFF" />
        <circle cx="9.5" cy="9.5" r="1.5" fill="#A7F3D0" />
        <circle cx="26.5" cy="9.5" r="1.5" fill="#A7F3D0" />
        <circle cx="9.5" cy="26.5" r="1.5" fill="#A7F3D0" />
        <circle cx="26.5" cy="26.5" r="1.5" fill="#A7F3D0" />
      </svg>
      {!compact && (
        <span className="font-display text-base font-extrabold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
          T <span className="text-[#15965B]">ARENA</span>
        </span>
      )}
    </span>
  );
}
