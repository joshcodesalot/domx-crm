const { parseModelPayload } = require('./schema');
const { checkInformalPronouns } = require('./pronouns');
const { compareCommercial } = require('./commercial');
const { compareCommitments } = require('./commitments');
const { buildRisk } = require('./risk');
const { applyPromptOverrides, buildUserPayload } = require('./prompt');
const { PROMPT_VERSION, DEFAULT_TOP_P } = require('./constants');

function correctionHint({ schemaError, pronoun, commercial, commitment }) {
  const lines = ['The previous output failed validation. Return only the JSON object.'];
  if (schemaError) lines.push(schemaError);
  if (pronoun?.status === 'FAIL') {
    lines.push(
      `Formal address detected (${pronoun.matches.join(', ')}). Rewrite with informal du, dich, dir, or dein in the right case. Do not change a real third-person sie or ihr.`
    );
  }
  if (commercial && (commercial.numerical === 'FAIL' || commercial.currency === 'FAIL')) {
    lines.push(
      `Numerical or currency mismatch: ${commercial.details.join('; ')}. Keep every number and currency. German decimal commas are allowed when the value stays the same.`
    );
  }
  if (commitment?.status === 'FAIL') {
    lines.push(`Commitment was strengthened (${commitment.reason}). Do not make the statement more certain than the proposed message, and do not add a new promise.`);
  }
  return lines.join('\n');
}

function applyDeterministic(parsed, proposed) {
  const pronoun = checkInformalPronouns(parsed.translation);
  const commercial = compareCommercial(proposed, parsed.translation);
  const commitment = compareCommitments(proposed, parsed.translation);
  const validation = {
    ...parsed.validation,
    informalPronouns: pronoun.status,
    numericalAccuracy: commercial.numerical,
    currencyAccuracy: commercial.currency,
    unsupportedPromises: commitment.status,
  };
  const failed = pronoun.status === 'FAIL'
    || commercial.numerical === 'FAIL'
    || commercial.currency === 'FAIL'
    || commitment.status === 'FAIL';
  return { pronoun, commercial, commitment, validation, failed };
}

async function runTranslation({
  basePrompt,
  proposed,
  history,
  mode,
  contextWindow,
  profile,
  terms,
  fanContext,
  temperature,
  topP,
  timeoutMs,
  model,
  complete,
}) {
  if (typeof complete !== 'function') {
    throw new Error('Translation failed');
  }

  const system = applyPromptOverrides(basePrompt, {
    mode,
    contextWindow,
    profile,
    terms,
    fanContext,
  });
  const user = buildUserPayload({ history, proposed, fanContext, mode });
  let hint = '';
  let parsed = null;
  let usage = { promptTokens: 0, completionTokens: 0 };
  let formalPronounDetected = false;
  let commercialIssueDetected = false;
  let unsupportedPromiseDetected = false;
  let lastChecks = null;
  let usedModel = model || '';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const content = hint ? `${user}\n\n${hint}` : user;
    let response;
    try {
      response = await complete({
        input: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        temperature,
        top_p: typeof topP === 'number' ? topP : DEFAULT_TOP_P,
        timeoutMs,
        model,
      });
    } catch (error) {
      const failure = new Error('Translation failed');
      failure.cause = error;
      throw failure;
    }
    usage.promptTokens += Number(response?.usage?.prompt_tokens) || 0;
    usage.completionTokens += Number(response?.usage?.completion_tokens) || 0;
    if (response?.model) usedModel = response.model;
    const payload = parseModelPayload(response?.outputText);
    if (!payload.ok) {
      hint = correctionHint({ schemaError: payload.error });
      parsed = null;
      continue;
    }
    parsed = payload.value;
    lastChecks = applyDeterministic(parsed, proposed);
    if (lastChecks.pronoun.status === 'FAIL') formalPronounDetected = true;
    if (lastChecks.commercial.numerical === 'FAIL' || lastChecks.commercial.currency === 'FAIL') {
      commercialIssueDetected = true;
    }
    if (lastChecks.commitment.status === 'FAIL') unsupportedPromiseDetected = true;
    if (!lastChecks.failed || attempt === 1) break;
    hint = correctionHint({
      pronoun: lastChecks.pronoun,
      commercial: lastChecks.commercial,
      commitment: lastChecks.commitment,
    });
  }

  if (!parsed || !lastChecks) {
    throw new Error('Translation failed');
  }

  const risk = buildRisk({
    validation: lastChecks.validation,
    classification: parsed.classification,
    intentChanged: parsed.intentChanged,
    flags: parsed.flags,
    mode,
  });
  const requiresReview = risk.requiresReview || lastChecks.failed;
  return {
    translatedText: parsed.translation,
    usage,
    model: usedModel,
    meta: {
      translation: parsed.translation,
      mode,
      classification: parsed.classification,
      intentChanged: parsed.intentChanged,
      correctionSeverity: parsed.correctionSeverity,
      correctionReason: parsed.correctionReason,
      confidence: parsed.confidence,
      validation: lastChecks.validation,
      riskLevel: risk.riskLevel,
      requiresReview,
      flags: parsed.flags,
      validationPassed: !lastChecks.failed,
      promptVersion: PROMPT_VERSION,
      formalPronounDetected,
      commercialIssueDetected,
      unsupportedPromiseDetected,
      significant: risk.significant || requiresReview,
    },
  };
}

module.exports = {
  runTranslation,
  correctionHint,
};
