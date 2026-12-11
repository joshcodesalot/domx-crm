const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  stickerSourceType,
  sniffStickerBytes,
  stickerSniffMatchesMime,
} = require('./telegramStickers');

describe('stickerSourceType', () => {
  it('treats isVideo as a video sticker even when the mime looks like a still', () => {
    assert.equal(
      stickerSourceType({ type: 'sticker', isVideo: true, mimeType: 'image/webp' }),
      'video'
    );
  });

  it('treats isAnimated as an animated sticker', () => {
    assert.equal(stickerSourceType({ type: 'sticker', isAnimated: true }), 'animated');
  });

  it('treats a TGS mime as animated', () => {
    assert.equal(
      stickerSourceType({ type: 'sticker', mimeType: 'application/x-tgsticker' }),
      'animated'
    );
  });

  it('treats a WebP sticker as static', () => {
    assert.equal(
      stickerSourceType({ type: 'sticker', mimeType: 'image/webp' }),
      'static'
    );
  });
});

describe('sticker byte sniff', () => {
  it('does not accept gzip bytes labeled as WebP', () => {
    const gzip = Buffer.from([0x1f, 0x8b, 0x08, 0x00]);
    assert.equal(sniffStickerBytes(gzip), 'tgs');
    assert.equal(stickerSniffMatchesMime('tgs', 'image/webp'), false);
  });

  it('accepts a real WebP header as WebP', () => {
    const webp = Buffer.alloc(12);
    webp.write('RIFF', 0, 'ascii');
    webp.write('WEBP', 8, 'ascii');
    assert.equal(sniffStickerBytes(webp), 'webp');
    assert.equal(stickerSniffMatchesMime('webp', 'image/webp'), true);
  });
});
