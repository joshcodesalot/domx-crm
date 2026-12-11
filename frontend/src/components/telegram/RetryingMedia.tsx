import { useEffect, useState, type ReactNode } from 'react';

const MEDIA_RETRY_MS = 1500;
const MEDIA_RETRY_MAX = 2;

function withCacheBust(url: string, attempt: number): string {
  if (attempt <= 0) return url;
  const join = url.includes('?') ? '&' : '?';
  return `${url}${join}retry=${attempt}`;
}

function useMediaRetry(src: string) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setAttempt(0);
    setFailed(false);
    setLoaded(false);
  }, [src]);

  useEffect(() => {
    if (!failed || attempt >= MEDIA_RETRY_MAX) return undefined;
    const timer = window.setTimeout(() => {
      setAttempt((current) => current + 1);
      setFailed(false);
      setLoaded(false);
    }, MEDIA_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [failed, attempt]);

  return {
    attempt,
    loaded,
    exhausted: failed && attempt >= MEDIA_RETRY_MAX,
    onLoad: () => setLoaded(true),
    onError: () => setFailed(true),
  };
}

export function RetryingImage({
  src,
  className,
  wrapperClassName = 'relative inline-block max-w-full',
  fallback,
}: {
  src: string;
  className?: string;
  wrapperClassName?: string;
  fallback: ReactNode;
}) {
  const media = useMediaRetry(src);
  if (media.exhausted) return <>{fallback}</>;
  return (
    <span className={wrapperClassName}>
      {!media.loaded ? (
        <span className="absolute inset-0 min-h-[72px] min-w-[72px] animate-pulse rounded-lg bg-black/10 dark:bg-white/10" />
      ) : null}
      <img
        src={withCacheBust(src, media.attempt)}
        alt=""
        loading="lazy"
        decoding="async"
        onLoad={media.onLoad}
        onError={media.onError}
        className={`${className || ''} ${media.loaded ? '' : 'opacity-0'}`}
      />
    </span>
  );
}

export function RetryingVideo({
  src,
  poster,
  className,
  fallback,
}: {
  src: string;
  poster?: string;
  className?: string;
  fallback: ReactNode;
}) {
  const media = useMediaRetry(src);
  if (media.exhausted) return <>{fallback}</>;
  return (
    <video
      className={className}
      src={withCacheBust(src, media.attempt)}
      poster={poster}
      muted
      loop
      autoPlay
      playsInline
      onLoadedData={media.onLoad}
      onError={media.onError}
    />
  );
}
