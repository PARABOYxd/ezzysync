export const getLocalTodayIso = (now = new Date()) => {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(
    Number(amount || 0)
  );

export const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * Whole days from today to a due date: negative = overdue, 0 = today,
 * 1 = tomorrow. A bare 'YYYY-MM-DD' (how the API sends DATE columns) is read
 * as a local calendar day - `new Date('2026-09-28')` would be UTC midnight,
 * which is the previous day anywhere west of Greenwich.
 */
export const daysUntil = (dateStr) => {
  if (!dateStr) return null;
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr).trim());
  const d = bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3])) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day - today) / 86400000);
};

/** "Overdue 2 days" / "Today" / "Tomorrow" / "In 3 days" for a follow-up due date. */
export const dueLabel = (dateStr) => {
  const n = daysUntil(dateStr);
  if (n === null) return '-';
  if (n < 0) return `Overdue ${-n} ${n === -1 ? 'day' : 'days'}`;
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `In ${n} days`;
};

/** "Today" / "Yesterday" for the last two days, otherwise the plain formatted date. */
export const formatRelativeDate = (dateStr) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return formatDate(dateStr);
};

/** Local calendar date offset in YYYY-MM-DD (avoids UTC midnight shift in IST). */
export const localDateOffsetYmd = (days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + Number(days || 0));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/** True when dateStr falls on today + dayOffset in the browser's local timezone. */
export const isSameLocalDay = (dateStr, dayOffset = 0) => daysUntil(dateStr) === dayOffset;

/** Local start-of-day ISO timestamp (for querying today's completed logs). */
export const localStartOfDayIso = (dayOffset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + Number(dayOffset || 0));
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};

/**
 * Combines local YYYY-MM-DD and optional HH:mm into a UTC ISO string.
 * When timeHm is empty, keeps midnight UTC so date-only tasks don't show a fake clock time.
 */
export const localDateTimeToIso = (dateYmd, timeHm = '') => {
  if (!dateYmd) return '';
  if (timeHm && /^\d{2}:\d{2}$/.test(timeHm)) {
    const [y, m, d] = dateYmd.split('-').map(Number);
    const [hh, mm] = timeHm.split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
  }
  return `${dateYmd}T00:00:00.000Z`;
};

/** Returns { dateYmd, timeHm } offset by `hours` from now in local time. */
export const localHoursFromNow = (hours = 2) => {
  const d = new Date(Date.now() + Number(hours || 0) * 3600000);
  const dateYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const timeHm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return { dateYmd, timeHm };
};

/** Formats clock time for scheduled follow-ups that carry an explicit time. */
export const formatFollowUpTime = (dateStr) => {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).trim())) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  // Date-only values stored at 00:00:00Z don't carry a user-selected time.
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0) return '';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
};
