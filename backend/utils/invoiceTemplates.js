const INVOICE_TEMPLATE_PLACEHOLDERS = [
  { key: 'customer_name', label: 'Customer Name' },
  { key: 'company_name', label: 'Company Name' },
  { key: 'invoice_number', label: 'Invoice No' },
  { key: 'trip', label: 'Trip' },
  { key: 'departure', label: 'Departure' },
  { key: 'pickup', label: 'Pickup' },
  { key: 'members', label: 'Travelers' },
  { key: 'sharing_type', label: 'Sharing Type' },
  { key: 'total_amount', label: 'Total Amount' },
  { key: 'paid', label: 'Paid' },
  { key: 'remaining', label: 'Remaining' },
];

// Exact default templates matching what EzzySync sends when nothing custom is configured
const DEFAULT_INVOICE_EMAIL_SUBJECT = 'Your Invoice for {{trip}}';

const DEFAULT_INVOICE_EMAIL_BODY = [
  'Hello {{customer_name}},',
  '',
  'Thank you for booking with us.',
  '',
  '• Trip: {{trip}}',
  '• Departure: {{departure}}',
  '• Members: {{members}}',
  '• Total Amount: {{total_amount}}',
  '• Remaining Amount: {{remaining}}',
  '',
  'Please find your invoice attached.',
].join('\n');

const DEFAULT_INVOICE_WHATSAPP_MESSAGE = [
  'Hello {{customer_name}},',
  '',
  'Thank you for booking with {{company_name}}.',
  '',
  'Trip: {{trip}}',
  'Departure: {{departure}}',
  'Pickup: {{pickup}}',
  'Members: {{members}}',
  'Total Amount: {{total_amount}}',
  'Remaining Amount: {{remaining}}',
  '',
  'Your invoice is attached.',
  '',
  'Thank you.',
].join('\n');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrencyInr(value) {
  const num = Number(value || 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  return `₹${safeNum.toLocaleString('en-IN')}`;
}

function formatSharingType(value) {
  const val = String(value || 'Double').trim();
  if (!val) return 'Double Sharing';
  if (/^(single|double|triple|quad)$/i.test(val)) {
    return `${val.charAt(0).toUpperCase()}${val.slice(1).toLowerCase()} Sharing`;
  }
  return val;
}

function buildTemplateVariables(booking = {}, settings = {}, opts = {}) {
  const invoiceNumber = opts.invoiceNumber || (booking?.bookingId ? `INV-${booking.bookingId}` : 'INV');
  return {
    customer_name: String(booking?.customerName || 'Traveler').trim(),
    company_name: String(settings?.companyName || 'EzzySync').trim(),
    invoice_number: invoiceNumber,
    trip: String(booking?.trip || 'Your Trip').trim(),
    departure: String(booking?.departure || '-').trim(),
    pickup: String(booking?.pickup || '-').trim(),
    members: String(booking?.members ?? 1),
    sharing_type: formatSharingType(booking?.sharingType),
    total_amount: formatCurrencyInr(booking?.totalAmount),
    paid: formatCurrencyInr(booking?.paid),
    remaining: formatCurrencyInr(booking?.remaining),
  };
}

/**
 * Replaces {{placeholder}} tokens using whitelisted customer/booking variables.
 * Uses own-property lookup to avoid prototype-chain substitution.
 */
function renderInvoiceTemplate(template, booking = {}, settings = {}, opts = {}) {
  const vars = buildTemplateVariables(booking, settings, opts);
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, rawKey) => {
    const key = rawKey.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      return vars[key];
    }
    return match;
  });
}

function buildDefaultInvoiceEmailHtml(booking = {}, settings = {}, opts = {}) {
  const vars = buildTemplateVariables(booking, settings, opts);
  return `
      <p>Hello ${escapeHtml(vars.customer_name)},</p>
      <p>Thank you for booking with us.</p>
      <ul>
        <li>Trip: ${escapeHtml(vars.trip)}</li>
        <li>Departure: ${escapeHtml(vars.departure)}</li>
        <li>Members: ${escapeHtml(vars.members)}</li>
        <li>Total Amount: ${escapeHtml(vars.total_amount)}</li>
        <li>Remaining Amount: ${escapeHtml(vars.remaining)}</li>
      </ul>
      <p>Please find your invoice attached.</p>
    `;
}

function buildInvoiceEmailContent(booking = {}, settings = {}, opts = {}) {
  const customSubject = String(settings?.invoiceEmailSubject || '').trim();
  const customBody = String(settings?.invoiceEmailBody || '').trim();

  const subject = renderInvoiceTemplate(
    customSubject || DEFAULT_INVOICE_EMAIL_SUBJECT,
    booking,
    settings,
    opts
  )
    .replace(/[\r\n]+/g, ' ')
    .trim();

  if (!customBody) {
    const text = renderInvoiceTemplate(DEFAULT_INVOICE_EMAIL_BODY, booking, settings, opts);
    return {
      subject,
      html: buildDefaultInvoiceEmailHtml(booking, settings, opts),
      text,
      isDefaultBody: true,
    };
  }

  const text = renderInvoiceTemplate(customBody, booking, settings, opts);
  const htmlLines = escapeHtml(text).replace(/\r\n|\r|\n/g, '<br />\n');
  const html = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; font-size: 14px; line-height: 1.6;">${htmlLines}</div>`;

  return { subject, html, text, isDefaultBody: false };
}

function buildInvoiceWhatsappMessage(booking = {}, settings = {}, opts = {}) {
  const rawMsg = String(settings?.invoiceWhatsappMessage || '').trim() || DEFAULT_INVOICE_WHATSAPP_MESSAGE;
  return renderInvoiceTemplate(rawMsg, booking, settings, opts).trim();
}

module.exports = {
  INVOICE_TEMPLATE_PLACEHOLDERS,
  DEFAULT_INVOICE_EMAIL_SUBJECT,
  DEFAULT_INVOICE_EMAIL_BODY,
  DEFAULT_INVOICE_WHATSAPP_MESSAGE,
  renderInvoiceTemplate,
  buildInvoiceEmailContent,
  buildInvoiceWhatsappMessage,
};
