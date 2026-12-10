const VIEW_ONCE_TTL_SECONDS = 2147483647;

function ttlSecondsOf(value) {
  const ttl = Number(value);
  if (!Number.isFinite(ttl) || ttl <= 0) return null;
  return Math.trunc(ttl);
}

function visualKindFromMedia(media) {
  if (!media || typeof media !== 'object') return null;
  const type = String(media.type || '').toLowerCase();
  if (type === 'photo') return 'photo';
  if (type === 'video' || type === 'video_note' || type === 'round') return 'video';
  return null;
}

function rawSelfDestruct(msg) {
  const raw = msg && msg.raw && msg.raw.media;
  if (!raw || typeof raw !== 'object') return null;
  const ttlSeconds = ttlSecondsOf(raw.ttlSeconds);
  if (ttlSeconds == null) return null;
  if (raw._ === 'messageMediaPhoto') return { ttlSeconds, kind: 'photo' };
  if (raw._ === 'messageMediaDocument') return { ttlSeconds, kind: 'video' };
  return null;
}

function describeSelfDestruct(msg) {
  const mediaKind = visualKindFromMedia(msg && msg.media);
  const mediaTtl = ttlSecondsOf(msg && msg.media && msg.media.ttlSeconds);
  const raw = rawSelfDestruct(msg);
  const ttlSeconds = mediaTtl != null ? mediaTtl : raw && raw.ttlSeconds;
  if (ttlSeconds == null) return null;
  const kind = mediaKind || (raw && raw.kind) || 'photo';
  const expired = mediaKind == null;
  const viewOnce = ttlSeconds >= VIEW_ONCE_TTL_SECONDS;
  const noun = kind === 'video' ? 'video' : 'photo';
  const label = kind === 'video' ? 'Video' : 'Photo';
  const placeholder = expired
    ? `${label} self-destructed`
    : viewOnce
      ? `View once ${noun}`
      : `Self-destructing ${noun}`;
  return {
    selfDestruct: true,
    expired,
    ttlSeconds,
    kind,
    placeholder,
  };
}

module.exports = {
  VIEW_ONCE_TTL_SECONDS,
  describeSelfDestruct,
};
