export const SHARING_TYPE_OPTIONS = [
  { value: 'Single', label: 'Single Sharing' },
  { value: 'Double', label: 'Double Sharing' },
  { value: 'Triple', label: 'Triple Sharing' },
  { value: 'Quad', label: 'Quad Sharing' },
  { value: 'Other', label: 'Other' },
];

export const INVOICE_TEMPLATE_PLACEHOLDERS = [
  { key: 'customer_name', label: 'Customer Name', sample: 'Aarav Sharma' },
  { key: 'company_name', label: 'Company Name', sample: 'Himalaya Holidays' },
  { key: 'invoice_number', label: 'Invoice No', sample: 'INV-BK-2041' },
  { key: 'trip', label: 'Trip', sample: 'Manali Volvo 3N/4D' },
  { key: 'departure', label: 'Departure', sample: '15 May 2026' },
  { key: 'pickup', label: 'Pickup', sample: 'Delhi ISBT' },
  { key: 'members', label: 'Travelers', sample: '4' },
  { key: 'sharing_type', label: 'Sharing Type', sample: 'Double Sharing' },
  { key: 'total_amount', label: 'Total Amount', sample: '₹24,000' },
  { key: 'paid', label: 'Paid', sample: '₹10,000' },
  { key: 'remaining', label: 'Remaining', sample: '₹14,000' },
];

// Exact default templates matching what EzzySync sends when custom fields are left blank
export const DEFAULT_INVOICE_EMAIL_SUBJECT = 'Your Invoice for {{trip}}';

export const DEFAULT_INVOICE_EMAIL_BODY = [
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

export const DEFAULT_INVOICE_WHATSAPP_MESSAGE = [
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

export function renderSampleInvoiceTemplate(template, companyName) {
  const map = Object.fromEntries(
    INVOICE_TEMPLATE_PLACEHOLDERS.map((p) => [
      p.key,
      p.key === 'company_name' ? (companyName || p.sample) : p.sample,
    ])
  );
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, rawKey) => {
    const key = rawKey.toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : match;
  });
}
