const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { selectChatThumbPrewarmIds } = require('./telegramWorker');

function photo(id, date) {
  return {
    id: String(id),
    kind: 'photo',
    hasMedia: true,
    date,
  };
}

describe('selectChatThumbPrewarmIds', () => {
  const oldestFirst = Array.from({ length: 14 }, (_, index) => {
    const day = index + 1;
    return photo(day, new Date(Date.UTC(2024, 0, day)).toISOString());
  });

  it('prewarms the newest 12 visual messages first', () => {
    assert.deepEqual(selectChatThumbPrewarmIds(oldestFirst), [
      '14',
      '13',
      '12',
      '11',
      '10',
      '9',
      '8',
      '7',
      '6',
      '5',
      '4',
      '3',
    ]);
  });

  it('skips cached thumbs, voice notes, and self-destruct media', () => {
    const messages = [
      ...oldestFirst,
      {
        id: '50',
        kind: 'voice',
        hasMedia: true,
        date: '2024-06-01T00:00:00.000Z',
      },
      {
        id: '51',
        kind: 'photo',
        hasMedia: true,
        selfDestruct: true,
        date: '2024-06-02T00:00:00.000Z',
      },
      {
        id: '40',
        kind: 'sticker',
        hasMedia: true,
        date: '2023-01-01T00:00:00.000Z',
      },
      {
        id: '30',
        kind: 'gif',
        hasMedia: true,
        date: '2024-01-20T00:00:00.000Z',
      },
    ];
    const ids = selectChatThumbPrewarmIds(messages, {
      hasThumb: (msg) => msg.id === '14' || msg.id === '30',
    });
    assert.equal(ids.includes('14'), false);
    assert.equal(ids.includes('30'), false);
    assert.equal(ids.includes('50'), false);
    assert.equal(ids.includes('51'), false);
    assert.equal(ids.includes('40'), false);
    assert.equal(ids[0], '13');
    assert.equal(ids.length, 12);
    assert.deepEqual(ids, [
      '13',
      '12',
      '11',
      '10',
      '9',
      '8',
      '7',
      '6',
      '5',
      '4',
      '3',
      '2',
    ]);
  });
});
