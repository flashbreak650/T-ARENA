import { useState } from 'react';
import { Trophy } from 'lucide-react';

interface BannerImageProps {
  src: string;
  alt: string;
  className?: string;
}

export function BannerImage({ src, alt, className = '' }: BannerImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-[#087443] via-[#15965B] to-[#1FA968] flex items-center justify-center ${className}`}
      >
        <div className="flex flex-col items-center gap-2 text-white/90 px-4 text-center">
          <Trophy className="w-8 h-8" />
          <span className="text-xs font-semibold tracking-wide">{alt}</span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
