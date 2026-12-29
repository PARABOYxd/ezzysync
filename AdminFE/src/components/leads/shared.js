export const STATUSES = [
  ['new', 'New', 'muted'],
  ['talking', 'Talking', 'warn'],
  ['demo', 'Demo', 'warn'],
  ['customer', 'Customer', 'good'],
  ['closed', 'Closed', 'muted'],
  ['ignored', 'Not a lead', 'muted'],
];
export const statusOf = (id) => STATUSES.find(([s]) => s === id) || STATUSES[0];

export const leadTitle = (lead) => lead.name || lead.agencyName || formatPhone(lead.phone) || lead.email || 'Unknown number';

export function formatPhone(phone) {
  if (!phone) return '';
  return /^91\d{10}$/.test(phone) ? `+91 ${phone.slice(2, 7)} ${phone.slice(7)}` : `+${phone}`;
}

/** Time for today, else the day. */
export function shortTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export const errorText = (err) => err.response?.data?.error || 'Could not reach the admin server. Try again.';
