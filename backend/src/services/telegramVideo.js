const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const THUMB_MAX_BYTES = 200 * 1024;
const THUMB_MAX_EDGE = 320;

class TelegramVideoError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'TelegramVideoError';
    this.status = status;
  }
}

function ffmpegBinary() {
  const bin = require('ffmpeg-static');
  if (!bin || !fs.existsSync(bin)) {
    throw new TelegramVideoError('ffmpeg is not available', 500);
  }
  return bin;
}

function ffprobeBinary() {
  const bin = require('ffprobe-static').path;
  if (!bin || !fs.existsSync(bin)) {
    throw new TelegramVideoError('ffprobe is not available', 500);
  }
  return bin;
}

function runBin(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 20000) stderr = stderr.slice(-20000);
    });
    child.on('error', (err) => {
      reject(new TelegramVideoError(err.message || 'ffmpeg failed', 500));
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const tail = stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300);
      if (tail) console.warn('[telegram] ffmpeg failed:', tail);
      reject(new TelegramVideoError('Video could not be prepared', 400));
    });
  });
}

function telegramMp4Name(name) {
  const base = path.basename(String(name || 'video').replace(/[\r\n"]/g, ''));
  const stem = base.replace(/\.[^.]+$/, '').trim() || 'video';
  return `${stem}.mp4`;
}

function telegramDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Math.max(1, Math.round(value));
}

function evenDimension(value) {
  const size = Math.round(Number(value) || 0);
  if (size < 2) return 0;
  return size % 2 === 0 ? size : size - 1;
}

function mp4FastStart(filePath) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const size = fs.statSync(filePath).size;
    let pos = 0;
    const header = Buffer.alloc(16);
    const limit = Math.min(size, 64 * 1024 * 1024);
    while (pos + 8 <= size && pos < limit) {
      fs.readSync(fd, header, 0, 8, pos);
      let atomSize = header.readUInt32BE(0);
      const type = header.toString('ascii', 4, 8);
      if (atomSize === 1) {
        if (pos + 16 > size) break;
        fs.readSync(fd, header, 0, 8, pos + 8);
        atomSize = Number(header.readBigUInt64BE(0));
      } else if (atomSize === 0) {
        atomSize = size - pos;
      }
      if (type === 'moov') return true;
      if (type === 'mdat') return false;
      if (!Number.isFinite(atomSize) || atomSize < 8) break;
      pos += atomSize;
    }
    return false;
  } catch {
    return false;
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

function fileLooksLikeJpeg(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(3);
    fs.readSync(fd, buf, 0, 3, 0);
    fs.closeSync(fd);
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  } catch {
    return false;
  }
}

/**
 * Decide whether a probed video can be sent as-is.
 * `keep` is already a streamable H.264/AAC MP4.
 * `remux` has the right codecs but the wrong container or atom order.
 * `transcode` needs a new H.264/AAC encode.
 */
function telegramVideoAction(info) {
  const videoCodec = String(info?.videoCodec || '').toLowerCase();
  const audioCodec =
    info?.audioCodec == null || info.audioCodec === ''
      ? ''
      : String(info.audioCodec).toLowerCase();
  const pixFmt = String(info?.pixFmt || '').toLowerCase();
  const width = Number(info?.width) || 0;
  const height = Number(info?.height) || 0;
  const even = width > 0 && height > 0 && width % 2 === 0 && height % 2 === 0;
  const codecsOk =
    videoCodec === 'h264' &&
    (!audioCodec || audioCodec === 'aac') &&
    pixFmt === 'yuv420p' &&
    even;
  if (!codecsOk) return 'transcode';
  const ext = String(info?.ext || '').toLowerCase();
  const brand = String(info?.majorBrand || '').trim().toLowerCase();
  const containerOk = ext === '.mp4' && brand !== 'qt';
  if (!containerOk || !info?.faststart) return 'remux';
  return 'keep';
}

async function probeVideo(filePath) {
  const { stdout } = await runBin(ffprobeBinary(), [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_streams',
    '-show_format',
    filePath,
  ]);
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new TelegramVideoError('Video could not be read', 400);
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const video = streams.find(
    (stream) =>
      stream &&
      stream.codec_type === 'video' &&
      stream.disposition?.attached_pic !== 1
  );
  if (!video) throw new TelegramVideoError('Video could not be read', 400);
  const audio = streams.find((stream) => stream && stream.codec_type === 'audio');
  const format = parsed.format || {};
  const duration = Number(format.duration || video.duration);
  return {
    videoCodec: video.codec_name || '',
    audioCodec: audio ? audio.codec_name || '' : '',
    pixFmt: video.pix_fmt || '',
    width: Number(video.width) || 0,
    height: Number(video.height) || 0,
    duration: Number.isFinite(duration) ? duration : 0,
    majorBrand: format.tags?.major_brand || '',
    hasAudio: Boolean(audio),
  };
}

async function extractThumb(filePath, dest) {
  const attempts = [
    { edge: THUMB_MAX_EDGE, quality: 5 },
    { edge: THUMB_MAX_EDGE, quality: 12 },
    { edge: 160, quality: 16 },
    { edge: 120, quality: 24 },
  ];
  for (const attempt of attempts) {
    await runBin(ffmpegBinary(), [
      '-y',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-vf',
      `scale=${attempt.edge}:${attempt.edge}:force_original_aspect_ratio=decrease`,
      '-q:v',
      String(attempt.quality),
      dest,
    ]);
    if (
      fs.existsSync(dest) &&
      fs.statSync(dest).size > 0 &&
      fs.statSync(dest).size <= THUMB_MAX_BYTES &&
      fileLooksLikeJpeg(dest)
    ) {
      return dest;
    }
  }
  throw new TelegramVideoError('Video thumbnail could not be created', 400);
}

async function rewriteVideo(filePath, dest, { transcode, hasAudio }) {
  const args = ['-y', '-i', filePath];
  if (transcode) {
    args.push(
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-profile:v',
      'high',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2'
    );
    if (hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '128k');
    } else {
      args.push('-an');
    }
  } else {
    args.push('-c', 'copy');
  }
  args.push('-movflags', '+faststart', dest);
  await runBin(ffmpegBinary(), args);
  if (!fs.existsSync(dest) || !fs.statSync(dest).size) {
    throw new TelegramVideoError('Video could not be prepared', 400);
  }
  return dest;
}

async function prepareTelegramVideo(filePath, dir, { fileName } = {}) {
  const abs = path.resolve(String(filePath || ''));
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).size) {
    throw new TelegramVideoError('Upload file is missing', 400);
  }
  fs.mkdirSync(dir, { recursive: true });
  const sourceName = fileName || path.basename(abs);
  let probed;
  try {
    probed = await probeVideo(abs);
  } catch (err) {
    if (err instanceof TelegramVideoError) throw err;
    throw new TelegramVideoError('Video could not be read', 400);
  }
  const action = telegramVideoAction({
    ...probed,
    ext: path.extname(sourceName),
    faststart: mp4FastStart(abs),
  });
  let outPath = abs;
  let rewritten = false;
  if (action !== 'keep') {
    outPath = path.join(dir, `tg-${Date.now()}-${Math.random().toString(16).slice(2)}.mp4`);
    await rewriteVideo(abs, outPath, {
      transcode: action === 'transcode',
      hasAudio: probed.hasAudio,
    });
    rewritten = true;
    try {
      probed = await probeVideo(outPath);
    } catch (err) {
      if (err instanceof TelegramVideoError) throw err;
      throw new TelegramVideoError('Video could not be read', 400);
    }
  }
  const width = evenDimension(probed.width);
  const height = evenDimension(probed.height);
  if (!width || !height) {
    throw new TelegramVideoError('Video could not be read', 400);
  }
  const thumbPath = path.join(dir, `tg-thumb-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`);
  await extractThumb(outPath, thumbPath);
  return {
    filePath: outPath,
    fileName: telegramMp4Name(sourceName),
    mimeType: 'video/mp4',
    width,
    height,
    duration: telegramDuration(probed.duration),
    thumbPath,
    hasAudio: probed.hasAudio,
    rewritten,
  };
}

module.exports = {
  TelegramVideoError,
  telegramVideoAction,
  prepareTelegramVideo,
};
