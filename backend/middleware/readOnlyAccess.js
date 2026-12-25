const planService = require('../services/planService');

/**
 * View-only mode: what an agency can still do once its plan and the grace
 * days after it are over.
 *
 * Checked in requireAuth, so every signed-in route is covered and a route
 * added later is blocked by default rather than forgotten. Reading (GET) and
 * exports always work; the paths below are the only writes that do.
 *
 * Messages customers send are not affected: they arrive by webhook or socket,
 * not through a signed-in request, and keep being saved.
 */
const ALLOWED_WRITES = [
  // Signing in, the person's own profile, and everything needed to renew.
  /^\/api\/(auth|profile|payments|plans|ai-wallet|super-admin)(\/|$)/i,
  // Viewing that happens to be a POST: marking a chat read, a download link.
  /^\/api\/whatsapp\/chats\/[^/]+\/read$/i,
  /^\/api\/quotations\/[^/]+\/download-link$/i,
  // Relinking WhatsApp keeps customers' messages coming in; unlinking an
  // account or stopping a broadcast must never be held back by a payment.
  /^\/api\/whatsapp-web\/(connect|disconnect)$/i,
  /^\/api\/settings\/whatsapp\/disconnect$/i,
  /^\/api\/google\/(gmail|sheets)\/disconnect$/i,
  /^\/api\/instagram(-direct)?\/disconnect$/i,
  /^\/api\/leads\/broadcasts\/[^/]+\/cancel$/i,
];

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isAllowedWhenReadOnly(method, originalUrl) {
  if (READ_METHODS.has(method)) return true;
  const path = String(originalUrl || '').split('?')[0].replace(/\/+$/, '');
  return ALLOWED_WRITES.some((re) => re.test(path));
}

/**
 * The 403 body for a write on an ended plan, or null when the request may go
 * ahead. Reads never cost a plan lookup.
 */
async function getReadOnlyRefusal(tenantId, method, originalUrl) {
  if (isAllowedWhenReadOnly(method, originalUrl)) return null;
  const limits = await planService.getTenantPlanLimits(tenantId);
  if (!planService.isReadOnly(limits)) return null;
  return {
    message: limits.lapsedPlanId
      ? 'Your plan has ended, so your account is view-only. Renew your plan to add, edit or send.'
      : 'Your free trial has ended, so your account is view-only. Choose a plan to add, edit or send.',
    code: limits.lapsedPlanId ? 'SUBSCRIPTION_EXPIRED' : 'TRIAL_EXPIRED',
    readOnly: true,
    expired: true,
  };
}

module.exports = { isAllowedWhenReadOnly, getReadOnlyRefusal };
