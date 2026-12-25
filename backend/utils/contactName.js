/**
 * Whether WhatsApp sent a name somebody typed.
 *
 * For a number that is not in the phone book WhatsApp now fills `name` with the
 * number itself, mostly hidden: "+91∙∙∙∙∙∙∙∙65". Taken as a saved name it was
 * shown instead of the number, hid the name entered in the CRM, and made new
 * customers look like personal contacts.
 */
const NUMBER_NOT_NAME = /^\+?[\d\s()\-∙•·●⋅․‧*…]{6,}$/;

function isRealContactName(name) {
  const text = String(name || '').trim();
  return Boolean(text) && !NUMBER_NOT_NAME.test(text);
}

module.exports = { isRealContactName };
