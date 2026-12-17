const fs = require('fs');
const path = require('path');
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { dataPath } = require('./dataDir');
const { getCachedMessageMedia } = require('./telegramWorker');

const creatorId = 'thumb-speed-test';
const peerId = '42';
const messageId = '7';
const dest = path.join(
  dataPath('telegram-vault'),
  creatorId,
  peerId,
  `${messageId}_thumb.jpg`
);

describe('getCachedMessageMedia cached thumbs', () => {
  after(() => {
    fs.rmSync(path.join(dataPath('telegram-vault'), creatorId), {
      recursive: true,
      force: true,
    });
  });

  it('returns an existing jpeg thumb without calling Telegram', async () => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const result = await getCachedMessageMedia(creatorId, peerId, messageId, 'thumb');
    assert.equal(result.filePath, dest);
    assert.equal(result.mimeType, 'image/jpeg');
    assert.equal(result.kind, 'photo');
  });
});
