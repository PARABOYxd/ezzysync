import {
  CASH_SHEET_COPY_FIELDS,
  DEFAULT_CASH_SHEET_COPY_KEYS,
  formatRecordBlocks,
  getCoordinatorCashToCollect,
} from './bookingFieldOptions.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function defaultShortDate(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split('-');
  const mon = MONTHS[Number(m) - 1] || m;
  return `${Number(d)} ${mon} ${y}`;
}

function compactDayMonth(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [, m, d] = s.split('-');
  const mon = MONTHS[Number(m) - 1] || m;
  return `${Number(d)} ${mon}`;
}

export function isAutoBatchName(batch) {
  if (!batch?.name) return true;
  const dep = String(batch.departureDate || '').slice(0, 10);
  const trip = String(batch.tripName || '').trim().toLowerCase();
  const cleanName = String(batch.name).trim().toLowerCase();
  if (!trip) return false;
  if (cleanName === `${trip} - ${dep}`) return true;
  // Also recognize legacy/seeded names like "Coorg Weekend - December 2026"
  if (/^\d{4}-\d{2}-\d{2}$/.test(dep)) {
    const [y, m] = dep.split('-');
    const fullMon = (FULL_MONTHS[Number(m) - 1] || '').toLowerCase();
    const shortMon = (MONTHS[Number(m) - 1] || '').toLowerCase();
    if (cleanName === `${trip} - ${fullMon} ${y}` || cleanName === `${trip} - ${shortMon} ${y}`) {
      return true;
    }
  }
  return false;
}

export function getCustomBatchLabel(batch) {
  if (!batch?.name || isAutoBatchName(batch)) return '';
  return String(batch.name).trim();
}

export function formatBatchDateRange(batch, formatDateFn = defaultShortDate) {
  const start = String(batch?.departureDate || '').slice(0, 10);
  const end = String(batch?.boardingEndDate || '').slice(0, 10);
  if (!start) return '';
  if (end && end > start) {
    return `${formatDateFn(start)} – ${formatDateFn(end)}`;
  }
  return formatDateFn(start);
}

export function formatBatchCompactDateRange(batch) {
  const start = String(batch?.departureDate || '').slice(0, 10);
  const end = String(batch?.boardingEndDate || '').slice(0, 10);
  if (!start) return '';
  if (end && end > start) {
    const [sy, sm, sd] = start.split('-');
    const [ey, em, ed] = end.split('-');
    if (sy === ey && sm === em) {
      return `${Number(sd)}–${Number(ed)} ${MONTHS[Number(sm) - 1] || sm}`;
    }
    return `${compactDayMonth(start)}–${compactDayMonth(end)}`;
  }
  return compactDayMonth(start);
}

export function getLocalTodayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatBatchDropdownOption(batch) {
  const dateStr = formatBatchCompactDateRange(batch);
  const seats = `${Number(batch?.confirmedSeats || 0)}/${Number(batch?.totalCapacity || 0)}`;
  const custom = getCustomBatchLabel(batch);
  const trip = String(batch?.tripName || '').trim();
  const title = custom || trip || batch?.name || 'Batch';

  return {
    value: batch?.id || '',
    label: `${dateStr ? `${dateStr} · ` : ''}${title}`,
    badge: seats,
    hint: custom && trip ? trip : '',
  };
}

export function formatBatchDropdownLabel(batch) {
  const opt = formatBatchDropdownOption(batch);
  const base = opt.badge ? `${opt.label} (${opt.badge})` : opt.label;
  return opt.hint ? `${base} · ${opt.hint}` : base;
}

export function filterSelectableBatches(batches = [], currentBatchId = '', todayIso) {
  const today = todayIso || getLocalTodayIso();
  return (batches || []).filter((b) => {
    if (!b || b.deleted) return false;
    if (currentBatchId && b.id === currentBatchId) return true;
    if (b.status === 'Completed' || b.status === 'Cancelled') return false;
    const start = String(b.departureDate || '').slice(0, 10);
    const end = String(b.boardingEndDate || '').slice(0, 10);
    const effectiveEnd = end && end > start ? end : start;
    if (effectiveEnd && effectiveEnd < today) return false;
    return true;
  });
}

export function formatCoordinatorCashSheet(
  batch,
  bookings = [],
  formatDateFn = defaultShortDate,
  selectedKeys = DEFAULT_CASH_SHEET_COPY_KEYS
) {
  const activeBookings = (bookings || []).filter(
    (b) => b && b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded'
  );
  const custom = getCustomBatchLabel(batch);
  const dateRange = formatBatchDateRange(batch, formatDateFn);
  const tripTitle = String(batch?.tripName || batch?.name || 'Group Batch').trim();
  const headerTitle = custom ? `${tripTitle} · ${custom}` : tripTitle;
  const totalPax = activeBookings.reduce((sum, b) => sum + Number(b.members || 1), 0);
  const totalCashToCollect = activeBookings.reduce(
    (sum, b) => sum + getCoordinatorCashToCollect(b),
    0
  );

  const blocks = formatRecordBlocks(activeBookings, CASH_SHEET_COPY_FIELDS, selectedKeys, formatDateFn);

  const lines = [
    'COORDINATOR CASH SHEET',
    `${headerTitle}${dateRange ? ` (${dateRange})` : ''}`,
    `Bookings: ${activeBookings.length} · Total Travelers: ${totalPax} pax`,
    '',
    ...blocks.map((blk) => `${blk}\n`),
    `Total Cash to Collect on Trip: ₹${totalCashToCollect.toLocaleString('en-IN')}`,
  ];

  return lines.join('\n').trim();
}
