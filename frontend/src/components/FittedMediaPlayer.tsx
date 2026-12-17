import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Hls from 'hls.js';
import { Loader2, Maximize2, Play, Volume2, VolumeX } from 'lucide-react';

const MEDIA_RETRY_MS = 1500;
const MEDIA_RETRY_MAX = 2;

export function isHlsUrl(value: string): boolean {
  const path = value.split('?')[0].toLowerCase();
  if (path.endsWith('.m3u8')) return true;
  try {
    const inner = new URL(value, 'http://localhost').searchParams.get('url') || '';
    return inner.split('?')[0].toLowerCase().endsWith('.m3u8');
  } catch {
    return false;
  }
}

/** Bunny embed player: preload on play and leave sound under the player chrome. */
export function withBunnyEmbedParams(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('mediadelivery.net')) return url;
    parsed.searchParams.set('autoplay', 'true');
    parsed.searchParams.set('preload', 'true');
    parsed.searchParams.delete('muted');
    return parsed.toString();
  } catch {
    return url;
  }
}

function withCacheBust(url: string, attempt: number): string {
  if (attempt <= 0) return url;
  const join = url.includes('?') ? '&' : '?';
  return `${url}${join}retry=${attempt}`;
}

export type FittedMediaKind = 'picture' | 'video' | 'embed';

export type FittedMediaPlayerProps = {
  url: string;
  kind: FittedMediaKind;
  poster?: string | null;
  fallbackUrl?: string | null;
  width?: number | null;
  height?: number | null;
  /** Chat column cap, or the larger preview frame. */
  layout?: 'inline' | 'lightbox';
  /** GIFs and video stickers start muted and looping, with an unmute control. */
  loopMuted?: boolean;
  autoPlay?: boolean;
  /** Retry a couple of times when Telegram media is not ready yet. */
  retry?: boolean;
  className?: string;
  onExpand?: () => void;
  fallback?: ReactNode;
};

export default function FittedMediaPlayer({
  url,
  kind,
  poster,
  fallbackUrl,
  width,
  height,
  layout = 'inline',
  loopMuted = false,
  autoPlay = false,
  retry = false,
  className = '',
  onExpand,
  fallback,
}: FittedMediaPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const volumeRef = useRef(1);
  const playOnStartRef = useRef(false);
  const [trackedUrl, setTrackedUrl] = useState(url);
  const [useFallback, setUseFallback] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const [muted, setMuted] = useState(loopMuted);
  const [volume, setVolume] = useState(1);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [started, setStarted] = useState(autoPlay || loopMuted);
  volumeRef.current = volume;

  if (url !== trackedUrl) {
    setTrackedUrl(url);
    setUseFallback(false);
    setReady(false);
    setAttempt(0);
    setExhausted(false);
    setNeedsGesture(false);
    setMuted(loopMuted);
    setStarted(autoPlay || loopMuted);
  }

  const playbackUrl =
    useFallback && fallbackUrl && fallbackUrl !== url ? fallbackUrl : url;
  const src = withCacheBust(playbackUrl, attempt);
  const hlsPlayback = isHlsUrl(playbackUrl);
  const embedPlayback = kind === 'embed' && !hlsPlayback;
  const picturePlayback = kind === 'picture' && !hlsPlayback;
  const knownSize = Boolean(width && height && width > 0 && height > 0);
  const aspectRatio = knownSize
    ? `${width} / ${height}`
    : picturePlayback
      ? undefined
      : '16 / 9';

  useEffect(() => {
    const video = videoRef.current;
    if (!started || !hlsPlayback || !video) return undefined;
    let hls: Hls | null = null;
    let fellBack = false;
    const failOver = () => {
      if (!fellBack && fallbackUrl && fallbackUrl !== playbackUrl) {
        fellBack = true;
        setReady(false);
        setUseFallback(true);
        return;
      }
      if (retry && attempt < MEDIA_RETRY_MAX) {
        window.setTimeout(() => {
          setReady(false);
          setAttempt((current) => current + 1);
        }, MEDIA_RETRY_MS);
        return;
      }
      if (retry) setExhausted(true);
      setReady(true);
    };
    const playFromGesture = () => {
      if (loopMuted) {
        video.muted = true;
      } else {
        video.muted = false;
        video.volume = volumeRef.current || 1;
      }
      void video.play().catch(() => setNeedsGesture(true));
    };
    const onVideoError = () => failOver();
    if (Hls.isSupported()) {
      hls = new Hls({
        capLevelToPlayerSize: true,
        startLevel: 0,
        maxBufferLength: 12,
        startFragPrefetch: true,
        xhrSetup: (xhr) => {
          xhr.withCredentials = false;
        },
      });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        playFromGesture();
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) failOver();
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.addEventListener('error', onVideoError);
      playFromGesture();
    }
    return () => {
      video.removeEventListener('error', onVideoError);
      hls?.destroy();
    };
  }, [started, hlsPlayback, src, playbackUrl, fallbackUrl, loopMuted, retry, attempt]);

  useLayoutEffect(() => {
    if (!playOnStartRef.current) return;
    playOnStartRef.current = false;
    const video = videoRef.current;
    if (!video || hlsPlayback || picturePlayback || embedPlayback) return;
    if (loopMuted) video.muted = true;
    else {
      video.muted = false;
      video.volume = volumeRef.current || 1;
    }
    void video.play().catch(() => setNeedsGesture(true));
  }, [started, hlsPlayback, picturePlayback, embedPlayback, loopMuted, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || hlsPlayback || picturePlayback || embedPlayback) return undefined;
    if (!(autoPlay || loopMuted)) return undefined;
    if (loopMuted) video.muted = true;
    else {
      video.muted = false;
      video.volume = volumeRef.current || 1;
    }
    void video.play().catch(() => setNeedsGesture(true));
    return undefined;
  }, [autoPlay, embedPlayback, hlsPlayback, loopMuted, picturePlayback, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    video.volume = muted ? 0 : volume;
  }, [muted, volume, src]);

  function beginPlayback() {
    const video = videoRef.current;
    const nextVolume = volume > 0 ? volume : 1;
    playOnStartRef.current = true;
    setStarted(true);
    setNeedsGesture(false);
    if (loopMuted) {
      setMuted(true);
    } else {
      setMuted(false);
      setVolume(nextVolume);
    }
    if (!video || picturePlayback || embedPlayback || hlsPlayback) return;
    video.src = src;
    if (loopMuted) {
      video.muted = true;
    } else {
      video.muted = false;
      video.volume = nextVolume;
    }
    void video.play().catch(() => {});
  }

  function resumePlayback() {
    const video = videoRef.current;
    setNeedsGesture(false);
    if (!video) return;
    if (loopMuted && muted) {
      video.muted = true;
    } else {
      const nextVolume = volume > 0 ? volume : 1;
      setMuted(false);
      setVolume(nextVolume);
      video.muted = false;
      video.volume = nextVolume;
    }
    void video.play().catch(() => setNeedsGesture(true));
  }

  function toggleMute() {
    const video = videoRef.current;
    const next = !muted;
    setMuted(next);
    if (!next && volume === 0) setVolume(1);
    if (!video) return;
    video.muted = next;
    video.volume = next ? 0 : volume || 1;
    if (!next) void video.play().catch(() => setNeedsGesture(true));
  }

  if (exhausted && fallback) return <>{fallback}</>;

  const frameCap =
    layout === 'lightbox'
      ? 'max-h-[calc(100dvh-6rem)] max-w-[min(56rem,calc(100dvw-6rem))]'
      : 'max-h-72 max-w-full';
  const showSpinner = started && !picturePlayback && !ready;
  const posterSrc = poster && poster !== url ? poster : null;

  return (
    <div
      className={`relative overflow-hidden rounded-lg bg-black ${frameCap} ${
        aspectRatio ? 'w-full min-w-[12rem]' : 'inline-flex'
      } ${className}`}
      style={aspectRatio ? { aspectRatio } : undefined}
    >
      {posterSrc && !ready && !picturePlayback ? (
        <img
          src={posterSrc}
          alt=""
          className="absolute inset-0 h-full w-full object-contain"
        />
      ) : null}
      {showSpinner ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 pointer-events-none">
          <Loader2 className="w-8 h-8 animate-spin text-white" />
        </div>
      ) : null}
      {embedPlayback ? (
        started ? (
        <iframe
          src={withBunnyEmbedParams(src)}
          title="Video"
          className="h-full w-full bg-black"
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          onLoad={() => setReady(true)}
        />
        ) : (
          posterSrc ? (
            <img src={posterSrc} alt="" className="h-full w-full object-contain" />
          ) : null
        )
      ) : picturePlayback ? (
        <img
          src={src}
          alt=""
          onLoad={() => setReady(true)}
          onError={() => {
            if (!useFallback && fallbackUrl && fallbackUrl !== url) {
              setUseFallback(true);
              setReady(false);
              return;
            }
            if (retry && attempt < MEDIA_RETRY_MAX) {
              window.setTimeout(() => setAttempt((current) => current + 1), MEDIA_RETRY_MS);
              return;
            }
            if (retry) setExhausted(true);
            setReady(true);
          }}
          className={
            aspectRatio
              ? 'h-full w-full object-contain'
              : 'max-h-[inherit] max-w-full object-contain'
          }
        />
      ) : (
        <video
          ref={videoRef}
          src={started && !hlsPlayback ? src : undefined}
          poster={posterSrc || undefined}
          controls={started && !loopMuted}
          autoPlay={started && (autoPlay || loopMuted)}
          loop={loopMuted}
          muted={muted}
          playsInline
          preload="auto"
          onLoadedData={() => setReady(true)}
          onPlaying={() => {
            setReady(true);
            setNeedsGesture(false);
          }}
          onVolumeChange={(event) => {
            const video = event.currentTarget;
            setMuted(video.muted || video.volume === 0);
            if (!video.muted) setVolume(video.volume);
          }}
          onError={() => {
            if (!started || hlsPlayback) return;
            if (!useFallback && fallbackUrl && fallbackUrl !== playbackUrl) {
              setReady(false);
              setUseFallback(true);
              return;
            }
            if (retry && attempt < MEDIA_RETRY_MAX) {
              playOnStartRef.current = true;
              window.setTimeout(() => {
                setReady(false);
                setAttempt((current) => current + 1);
              }, MEDIA_RETRY_MS);
              return;
            }
            if (retry) setExhausted(true);
            setReady(true);
          }}
          className="h-full w-full object-contain bg-black"
        >
          <track kind="captions" />
        </video>
      )}
      {(!started || needsGesture) && !picturePlayback ? (
        <button
          type="button"
          className="absolute inset-0 z-20 flex items-center justify-center"
          aria-label={started ? (loopMuted && muted ? 'Play' : 'Play with sound') : 'Play'}
          onClick={started ? resumePlayback : beginPlayback}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white">
            <Play className="w-5 h-5 ml-0.5" />
          </span>
        </button>
      ) : null}
      {started && !embedPlayback && !picturePlayback ? (
        <div className="absolute top-2 left-2 z-20 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-1 text-white">
          <button
            type="button"
            aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
            className="flex items-center justify-center"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label="Volume"
            onChange={(event) => {
              const next = Number(event.target.value);
              setVolume(next);
              setMuted(next === 0);
              const video = videoRef.current;
              if (!video) return;
              video.volume = next;
              video.muted = next === 0;
              if (next > 0) void video.play().catch(() => setNeedsGesture(true));
            }}
            className="h-1 w-16 accent-white"
          />
        </div>
      ) : null}
      {onExpand ? (
        <button
          type="button"
          onClick={onExpand}
          className="absolute top-2 right-2 z-20 rounded-full bg-black/60 p-1.5 text-white"
          aria-label="Open larger preview"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
