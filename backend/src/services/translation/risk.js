const SIGNIFICANT = new Set([
  'MINOR_MISUNDERSTANDING',
  'MAJOR_MISUNDERSTANDING',
  'UNRELATED_RESPONSE',
  'AMBIGUOUS_CONTEXT',
  'REPEATED_QUESTION',
  'INCORRECT_REFERENCE',
  'INCORRECT_TONE',
  'INSUFFICIENT_CONTEXT',
]);

function buildRisk({
  validation,
  classification,
  intentChanged,
  flags = [],
  mode,
}) {
  const flagText = flags.map((flag) => String(flag).toLowerCase());
  const compliance = flagText.some((flag) =>
    flag.includes('deceptive') || flag.includes('compliance') || flag.includes('illegal')
  );
  if (compliance) {
    return { riskLevel: 'CRITICAL', requiresReview: true, significant: true };
  }

  const commercialFail = validation.numericalAccuracy === 'FAIL'
    || validation.currencyAccuracy === 'FAIL';
  const promiseFail = validation.unsupportedPromises === 'FAIL';
  const pronounFail = validation.informalPronouns === 'FAIL';
  if (commercialFail || promiseFail || pronounFail) {
    return { riskLevel: 'HIGH', requiresReview: true, significant: true };
  }

  const protectedReview = mode === 'protected' && flagText.some((flag) =>
    flag.includes('commercial_risk') || flag.includes('unsupported_commitment')
  );
  if (protectedReview) {
    return { riskLevel: 'HIGH', requiresReview: true, significant: true };
  }

  if (intentChanged || SIGNIFICANT.has(classification)) {
    return { riskLevel: 'MEDIUM', requiresReview: false, significant: true };
  }

  return { riskLevel: 'LOW', requiresReview: false, significant: false };
}

module.exports = {
  buildRisk,
};
