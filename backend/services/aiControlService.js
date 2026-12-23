const planService = require('./planService');
const settingsRepository = require('../repositories/settingsRepository');
const whatsappWebRepository = require('../repositories/whatsappWebRepository');
const { ValidationError } = require('../errors/AppError');

/**
 * The switches over AI that runs on its own: Autopilot replies and lead
 * auto-fill. AI buttons a person presses (draft, itinerary, PDF) are not
 * governed here - pressing one is the decision to spend.
 *
 * `autopilot` / `autofill` are what the agency chose; `autopilotActive` /
 * `autofillActive` are whether that AI may run right now, which is what every
 * caller that spends credits must check. They differ when the plan has no AI,
 * and when a new paying agency has not yet answered "keep AI on?" - until it
 * does, nothing spends its credits in the background.
 */
async function getControl(tenantId, knownLimits = null) {
  const [limits, row] = await Promise.all([
    knownLimits || planService.getTenantPlanLimits(tenantId),
    settingsRepository.getAiControl(tenantId),
  ]);
  const autopilot = row ? row.ai_autopilot_enabled !== false : true;
  const autofill = row ? row.ai_autofill_enabled !== false : true;
  const aiAvailable = limits.canUseAi === true;
  const needsChoice = aiAvailable && !limits.isTrial && !row?.ai_choice_at;
  const canRun = aiAvailable && !needsChoice;

  return {
    autopilot,
    autofill,
    autopilotActive: canRun && autopilot,
    autofillActive: canRun && autofill,
    needsChoice,
    // The notice explains credits being used, so it waits while AI is off.
    showNotice: aiAvailable && !needsChoice && row?.ai_notice_pending === true,
  };
}

/** Saves either switch or both. On a paid plan this is also the answer to "keep AI on?". */
async function updateControl(tenantId, { autopilot, autofill } = {}) {
  for (const value of [autopilot, autofill]) {
    if (value !== undefined && typeof value !== 'boolean') {
      throw new ValidationError('Choose on or off for each AI switch.');
    }
  }
  if (autopilot === undefined && autofill === undefined) {
    throw new ValidationError('Choose which AI switch to change.');
  }

  const limits = await planService.getTenantPlanLimits(tenantId);
  const before = await getControl(tenantId, limits);
  // While unanswered, both are off in practice. Turning one on must not turn
  // the other on with it, so the one not mentioned is saved as off.
  const fallback = before.needsChoice ? false : undefined;
  await settingsRepository.updateAiControl(tenantId, {
    autopilot: autopilot ?? fallback,
    autofill: autofill ?? fallback,
    // A trial switch is not the answer: the question is asked at purchase.
    markChosen: limits.canUseAi === true && !limits.isTrial,
  });
  const after = await getControl(tenantId, limits);
  // Switching replies on has to mean somebody gets one, so new customers are
  // included. Chats that already exist are only ever handed over by a person.
  if (after.autopilotActive && !before.autopilotActive) {
    await whatsappWebRepository.setAutopilotDefault(tenantId, true);
  }
  return after;
}

async function dismissNotice(tenantId) {
  await settingsRepository.clearAiNotice(tenantId);
  return getControl(tenantId);
}

module.exports = { getControl, updateControl, dismissNotice };
