const { parsePhoneNumberFromString } = require('libphonenumber-js');

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

function countryFromPhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return null;
  const compact = raw.replace(/[^\d+]/g, '');
  if (!compact) return null;
  const normalized = compact.startsWith('+') ? compact : `+${compact.replace(/\+/g, '')}`;
  let parsed;
  try {
    parsed = parsePhoneNumberFromString(normalized);
  } catch {
    return null;
  }
  if (!parsed || !parsed.isValid() || !parsed.country) return null;
  const countryCode = parsed.country;
  let countryName = countryCode;
  try {
    const name = regionNames.of(countryCode);
    if (name) countryName = name;
  } catch {
    // Keep the ISO code when the runtime cannot name the region.
  }
  return { countryCode, countryName };
}

module.exports = {
  countryFromPhone,
};
