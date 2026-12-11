const fs = require('fs');

function mediaMime(media) {
  if (!media || typeof media !== 'object') return '';
  return String(media.mimeType || media.mime || media.fileMime || '').toLowerCase();
}

function stickerSourceType(media) {
  if (!media || typeof media !== 'object') return null;
  const raw = String(media.sourceType || '').toLowerCase();
  if (raw === 'static' || raw === 'animated' || raw === 'video') return raw;
  if (media.isVideo === true) return 'video';
  if (media.isAnimated === true) return 'animated';
  const mime = mediaMime(media);
  if (mime === 'application/x-tgsticker') return 'animated';
  if (mime === 'video/webm' || mime.startsWith('video/')) return 'video';
  if (mime === 'image/webp' || String(media.type || '').toLowerCase() === 'sticker') {
    return 'static';
  }
  return null;
}

function isStickerMedia(media) {
  if (!media || typeof media !== 'object') return false;
  const type = String(media.type || '').toLowerCase();
  if (type === 'sticker') return true;
  const mime = mediaMime(media);
  if (mime === 'application/x-tgsticker') return true;
  if (media.isVideo !== true && media.isAnimated !== true) return false;
  return (
    type === 'document' ||
    mime === 'image/webp' ||
    mime === 'video/webm' ||
    mime === 'application/x-tgsticker'
  );
}

function sniffStickerBytes(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x1f && buf[1] === 0x8b) return 'tgs';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function sniffStickerFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const n = fs.readSync(fd, buf, 0, 16, 0);
    return sniffStickerBytes(buf.subarray(0, n));
  } catch {
    return null;
  } finally {
    if (fd != null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

function stickerMimeForSniff(sniff) {
  if (sniff === 'webp') return 'image/webp';
  if (sniff === 'webm') return 'video/webm';
  if (sniff === 'tgs') return 'application/x-tgsticker';
  if (sniff === 'jpeg') return 'image/jpeg';
  if (sniff === 'png') return 'image/png';
  return null;
}

function stickerSniffMatchesMime(sniff, mimeType) {
  if (!sniff) return true;
  const claimed = String(mimeType || '').toLowerCase();
  if (claimed === 'image/webp') return sniff === 'webp';
  if (claimed === 'video/webm' || claimed.startsWith('video/')) return sniff === 'webm';
  if (claimed === 'application/x-tgsticker') return sniff === 'tgs';
  if (claimed === 'image/jpeg') return sniff === 'jpeg';
  if (claimed === 'image/png') return sniff === 'png';
  return true;
}

function stickerCacheMatchesMime(filePath, mimeType) {
  return stickerSniffMatchesMime(sniffStickerFile(filePath), mimeType);
}

module.exports = {
  isStickerMedia,
  stickerSourceType,
  sniffStickerBytes,
  sniffStickerFile,
  stickerMimeForSniff,
  stickerSniffMatchesMime,
  stickerCacheMatchesMime,
};
