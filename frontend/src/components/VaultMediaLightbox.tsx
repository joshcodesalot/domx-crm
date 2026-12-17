import { X } from 'lucide-react';
import FittedMediaPlayer, { type FittedMediaKind } from '@/components/FittedMediaPlayer';

export type VaultMediaLightboxKind = FittedMediaKind;

export type VaultMediaLightboxProps = {
  url: string;
  kind: VaultMediaLightboxKind;
  onClose: () => void;
  poster?: string | null;
  /** Used when the primary picture or HLS URL fails to load. */
  fallbackUrl?: string | null;
  width?: number | null;
  height?: number | null;
  /** Raised when open above other modals (e.g. vault picker). */
  zClassName?: string;
};

export default function VaultMediaLightbox({
  url,
  kind,
  onClose,
  poster,
  fallbackUrl,
  width,
  height,
  zClassName = 'z-[60]',
}: VaultMediaLightboxProps) {
  return (
    <div
      className={`fixed inset-0 ${zClassName} flex min-h-0 min-w-0 items-center justify-center overflow-hidden bg-black/20 dark:bg-black/70 p-6 animate-fade-in`}
    >
      <button
        type="button"
        className="absolute inset-0"
        aria-label="Close preview"
        onClick={onClose}
      />
      <div className="relative z-10 min-h-0 min-w-0 max-w-full animate-slide-up">
        <FittedMediaPlayer
          url={url}
          kind={kind}
          poster={poster}
          fallbackUrl={fallbackUrl}
          width={width}
          height={height}
          layout="lightbox"
          autoPlay={kind !== 'picture'}
        />
      </div>
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/30 dark:bg-black/50 text-white"
        aria-label="Close"
      >
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}
