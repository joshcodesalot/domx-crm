const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { countryFromPhone } = require('./telegramPhoneCountry');
const { redactDialog, redactFan } = require('./telegramFanView');

describe('countryFromPhone', () => {
  it('maps a German number to Germany', () => {
    assert.deepEqual(countryFromPhone('+49 151 23456789'), {
      countryCode: 'DE',
      countryName: 'Germany',
    });
  });

  it('maps a full +1 number to the NANP country, not every +1 number to the US', () => {
    assert.deepEqual(countryFromPhone('+14155552671'), {
      countryCode: 'US',
      countryName: 'United States',
    });
    assert.equal(countryFromPhone('+14165550123').countryCode, 'CA');
  });

  it('returns nothing for a missing or junk number', () => {
    assert.equal(countryFromPhone(''), null);
    assert.equal(countryFromPhone(null), null);
    assert.equal(countryFromPhone('not a phone'), null);
    assert.equal(countryFromPhone('+123'), null);
  });
});

describe('fan country redaction', () => {
  it('keeps country on a DM and never returns the phone number', () => {
    const fan = redactFan(
      {
        telegramUserId: '9',
        kind: 'dm',
        displayName: 'Cristina',
        countryCode: 'DE',
        countryName: 'Germany',
        phone: '+4915123456789',
        phoneNumber: '+4915123456789',
      },
      { role: 'chatter' }
    );
    assert.equal(fan.countryCode, 'DE');
    assert.equal(fan.countryName, 'Germany');
    assert.equal(fan.phone, undefined);
    assert.equal(fan.phoneNumber, undefined);

    const dialog = redactDialog(
      {
        peerId: '9',
        kind: 'dm',
        displayName: 'Cristina',
        countryCode: 'de',
        countryName: 'Germany',
        phone: '+4915123456789',
        phoneNumber: '+4915123456789',
      },
      { role: 'chatter' }
    );
    assert.equal(dialog.fan.countryCode, 'DE');
    assert.equal(dialog.fan.countryName, 'Germany');
    assert.equal(dialog.phone, undefined);
    assert.equal(dialog.phoneNumber, undefined);
  });

  it('drops country for groups', () => {
    const fan = redactFan(
      {
        telegramUserId: '3',
        kind: 'group',
        displayName: 'Room',
        countryCode: 'DE',
        countryName: 'Germany',
      },
      { role: 'owner' }
    );
    assert.equal(fan.countryCode, undefined);
    assert.equal(fan.countryName, undefined);
  });
});
