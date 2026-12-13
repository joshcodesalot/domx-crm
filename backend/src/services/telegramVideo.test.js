const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ffmpegPath = require('ffmpeg-static');
const { prepareTelegramVideo, telegramVideoAction } = require('./telegramVideo');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'domx-video-test-'));

after(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const playable = {
  videoCodec: 'h264',
  audioCodec: 'aac',
  pixFmt: 'yuv420p',
  width: 1920,
  height: 1080,
  ext: '.mp4',
  majorBrand: 'isom',
  faststart: true,
};

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split('\n').slice(-4).join('\n')));
    });
  });
}

function looksLikeJpeg(filePath) {
  const buf = Buffer.alloc(3);
  const fd = fs.openSync(filePath, 'r');
  fs.readSync(fd, buf, 0, 3, 0);
  fs.closeSync(fd);
  return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

describe('telegramVideoAction', () => {
  it('keeps a streamable H.264 AAC MP4', () => {
    assert.equal(telegramVideoAction(playable), 'keep');
    assert.equal(telegramVideoAction({ ...playable, audioCodec: '' }), 'keep');
  });

  it('remuxes when the container or atom order is wrong', () => {
    assert.equal(telegramVideoAction({ ...playable, ext: '.mov' }), 'remux');
    assert.equal(telegramVideoAction({ ...playable, faststart: false }), 'remux');
    assert.equal(telegramVideoAction({ ...playable, majorBrand: 'qt' }), 'remux');
  });

  it('transcodes when the codec, pixel format, or size is not playable', () => {
    assert.equal(telegramVideoAction({ ...playable, videoCodec: 'hevc' }), 'transcode');
    assert.equal(telegramVideoAction({ ...playable, audioCodec: 'mp3' }), 'transcode');
    assert.equal(telegramVideoAction({ ...playable, pixFmt: 'yuv444p' }), 'transcode');
    assert.equal(telegramVideoAction({ ...playable, width: 1919 }), 'transcode');
  });
});

describe('prepareTelegramVideo', () => {
  it('returns a playable mp4 with duration, even size, and a jpeg thumb', async () => {
    const src = path.join(root, 'clip.mp4');
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x240:d=1',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      src,
    ]);
    const prepared = await prepareTelegramVideo(src, path.join(root, 'keep'), {
      fileName: 'clip.mp4',
    });
    assert.equal(prepared.rewritten, false);
    assert.equal(prepared.filePath, path.resolve(src));
    assert.equal(prepared.mimeType, 'video/mp4');
    assert.equal(prepared.fileName, 'clip.mp4');
    assert.equal(prepared.width, 320);
    assert.equal(prepared.height, 240);
    assert.equal(prepared.width % 2, 0);
    assert.equal(prepared.height % 2, 0);
    assert.equal(prepared.duration >= 1, true);
    assert.equal(prepared.hasAudio, false);
    assert.equal(looksLikeJpeg(prepared.thumbPath), true);
    assert.equal(fs.statSync(prepared.thumbPath).size <= 200 * 1024, true);

    const mov = path.join(root, 'clip.mov');
    fs.copyFileSync(src, mov);
    const remuxed = await prepareTelegramVideo(mov, path.join(root, 'remux'), {
      fileName: 'clip.mov',
    });
    assert.equal(remuxed.rewritten, true);
    assert.equal(remuxed.mimeType, 'video/mp4');
    assert.equal(remuxed.fileName, 'clip.mp4');
    assert.equal(remuxed.width, 320);
    assert.equal(remuxed.height, 240);
    assert.equal(remuxed.duration >= 1, true);
    assert.equal(looksLikeJpeg(remuxed.thumbPath), true);
  });
});
