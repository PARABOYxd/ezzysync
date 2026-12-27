import { formatDate } from './formatters.js';

export const UPCOMING_COPY_STORAGE_KEY = 'ezzysync.upcomingCopyFields.v1';
export const BOOKING_COPY_STORAGE_KEY = 'ezzysync.bookingCopyFields.v1';
export const CASH_SHEET_COPY_STORAGE_KEY = 'ezzysync.cashSheetCopyFields.v1';
export const BOOKING_CSV_STORAGE_KEY = 'ezzysync.bookingCsvFields.v2';

function formatOrdinalDate(dateStr) {
  if (!dateStr) return 'Unscheduled';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const day = d.getDate();
  const month = d.toLocaleString('en-US', { month: 'long' });
  const suffix = (n) => {
    if (n > 3 && n < 21) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };
  return `${day}${suffix(day)} ${month}`;
}

export function formatGenderBreakdown(boys, girls) {
  const b = Number(boys || 0);
  const g = Number(girls || 0);
  if (b <= 0 && g <= 0) return '';
  return `${b}B · ${g}G`;
}

/** Strict privacy: B2B bookings only expose pending guest cash collection (never B2B rate/cost). */
export function getCoordinatorCashToCollect(b) {
  const isB2b = b?.bookingType === 'b2b';
  return isB2b
    ? Math.max(0, Number(b.guestCollectAmount || 0) - Number(b.guestCollectedAmount || 0))
    : Math.max(0, Number(b.remaining || 0));
}

const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

const FIELD_CATALOG = {
  bookingId: { key: 'bookingId', label: 'Booking ID', format: (b) => b.bookingId || 'N/A' },
  customerName: { key: 'customerName', label: 'Name', format: (b) => b.customerName || 'N/A' },
  phone: { key: 'phone', label: 'Phone No', format: (b) => b.phone || 'N/A' },
  trip: { key: 'trip', label: 'Trip', format: (b) => b.trip || 'N/A' },
  members: { key: 'members', label: 'Pax', format: (b) => `${b.members || 1} pax` },
  boysCount: { key: 'boysCount', label: 'Boys', format: (b) => Number(b.boysCount || 0) },
  girlsCount: { key: 'girlsCount', label: 'Girls', format: (b) => Number(b.girlsCount || 0) },
  departure: {
    key: 'departure',
    label: 'Departure Date',
    format: (b, formatDateFn = formatDate) => (b.departure ? formatDateFn(b.departure) : 'N/A'),
  },
  boardingDate: {
    key: 'departure',
    label: 'Boarding Date',
    format: (b, formatDateFn = formatDate) => (b.departure ? formatDateFn(b.departure) : 'TBD'),
  },
  pickup: { key: 'pickup', label: 'Pickup', format: (b) => b.pickup || b.pickupLocation || 'No pickup location' },
  sharingType: { key: 'sharingType', label: 'Sharing', format: (b) => b.sharingType || 'Double' },
  teamMember: { key: 'teamMember', label: 'Assigned', format: (b) => b.teamMember || 'Unassigned' },
  pricePerPerson: { key: 'pricePerPerson', label: 'Per Price', format: (b) => inr(b.pricePerPerson) },
  totalAmount: { key: 'totalAmount', label: 'Total Amount', format: (b) => inr(b.totalAmount) },
  paid: { key: 'paid', label: 'Advance', format: (b) => inr(b.paid) },
  remaining: { key: 'remaining', label: 'Pending', format: (b) => inr(b.remaining) },
  cashToCollect: {
    key: 'cashToCollect',
    label: 'Collect Cash',
    format: (b) => {
      const cash = getCoordinatorCashToCollect(b);
      if (cash > 0) return inr(cash);
      return b?.bookingType === 'b2b' ? '₹0 (Settled)' : '₹0 (Paid)';
    },
  },
  travelStatus: { key: 'travelStatus', label: 'Travel Status', format: (b) => b.travelStatus || 'Confirming' },
  paymentStatus: { key: 'paymentStatus', label: 'Payment Status', format: (b) => b.paymentStatus || 'Pending' },
  email: { key: 'email', label: 'Email', format: (b) => b.email || 'N/A' },
  bookingType: { key: 'bookingType', label: 'Booking Type', format: (b) => (b.bookingType === 'b2b' ? 'B2B' : 'Direct') },
  b2bPartnerName: {
    key: 'b2bPartnerName',
    label: 'B2B Partner',
    format: (b) => (b.bookingType === 'b2b' ? b.b2bPartnerName || 'B2B' : 'Direct'),
  },
  guestCollectAmount: { key: 'guestCollectAmount', label: 'Collect From Guest', format: (b) => inr(b.guestCollectAmount) },
  guestCollectedAmount: { key: 'guestCollectedAmount', label: 'Guest Cash Collected', format: (b) => inr(b.guestCollectedAmount) },
  notes: { key: 'notes', label: 'Notes', format: (b) => (b.notes && String(b.notes).trim()) || 'N/A' },
};

export const UPCOMING_COPY_FIELDS = [
  FIELD_CATALOG.customerName,
  FIELD_CATALOG.phone,
  FIELD_CATALOG.members,
  FIELD_CATALOG.boysCount,
  FIELD_CATALOG.girlsCount,
  FIELD_CATALOG.departure,
  FIELD_CATALOG.pickup,
  FIELD_CATALOG.sharingType,
  FIELD_CATALOG.teamMember,
  FIELD_CATALOG.pricePerPerson,
  FIELD_CATALOG.paid,
  FIELD_CATALOG.remaining,
  FIELD_CATALOG.email,
  FIELD_CATALOG.b2bPartnerName,
  FIELD_CATALOG.guestCollectAmount,
];

export const DEFAULT_UPCOMING_COPY_KEYS = UPCOMING_COPY_FIELDS
  .filter((f) => f.key !== 'b2bPartnerName' && f.key !== 'guestCollectAmount')
  .map((f) => f.key);

export const BOOKING_COPY_FIELDS = [
  FIELD_CATALOG.bookingId,
  FIELD_CATALOG.customerName,
  FIELD_CATALOG.phone,
  FIELD_CATALOG.trip,
  FIELD_CATALOG.members,
  FIELD_CATALOG.boysCount,
  FIELD_CATALOG.girlsCount,
  FIELD_CATALOG.departure,
  FIELD_CATALOG.pickup,
  FIELD_CATALOG.sharingType,
  FIELD_CATALOG.teamMember,
  FIELD_CATALOG.pricePerPerson,
  FIELD_CATALOG.totalAmount,
  FIELD_CATALOG.paid,
  FIELD_CATALOG.remaining,
  FIELD_CATALOG.travelStatus,
  FIELD_CATALOG.paymentStatus,
  FIELD_CATALOG.email,
  FIELD_CATALOG.bookingType,
  FIELD_CATALOG.b2bPartnerName,
  FIELD_CATALOG.guestCollectAmount,
  FIELD_CATALOG.guestCollectedAmount,
  FIELD_CATALOG.notes,
];

export const DEFAULT_BOOKING_COPY_KEYS = [...DEFAULT_UPCOMING_COPY_KEYS];

// Coordinator-safe catalog: never exposes B2B rate / totalAmount / paid margin.
export const CASH_SHEET_COPY_FIELDS = [
  FIELD_CATALOG.customerName,
  FIELD_CATALOG.phone,
  FIELD_CATALOG.members,
  FIELD_CATALOG.boysCount,
  FIELD_CATALOG.girlsCount,
  FIELD_CATALOG.boardingDate,
  FIELD_CATALOG.pickup,
  FIELD_CATALOG.sharingType,
  FIELD_CATALOG.teamMember,
  FIELD_CATALOG.cashToCollect,
  FIELD_CATALOG.b2bPartnerName,
  FIELD_CATALOG.notes,
];

export const DEFAULT_CASH_SHEET_COPY_KEYS = [
  'customerName',
  'phone',
  'members',
  'boysCount',
  'girlsCount',
  'departure',
  'pickup',
  'sharingType',
  'cashToCollect',
  'b2bPartnerName',
];

export const BOOKING_CSV_FIELDS = [
  { key: 'bookingId', label: 'Booking ID' },
  { key: 'bookingType', label: 'Booking Type' },
  { key: 'b2bPartnerName', label: 'B2B Partner' },
  { key: 'customerName', label: 'Customer' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'trip', label: 'Trip' },
  { key: 'departure', label: 'Departure' },
  { key: 'members', label: 'Members' },
  { key: 'boysCount', label: 'Boys' },
  { key: 'girlsCount', label: 'Girls' },
  { key: 'pricePerPerson', label: 'Per Price' },
  { key: 'totalAmount', label: 'Total Amount' },
  { key: 'paid', label: 'Paid' },
  { key: 'remaining', label: 'Remaining' },
  { key: 'guestCollectAmount', label: 'Collect From Guest' },
  { key: 'guestCollectedAmount', label: 'Guest Cash Collected' },
  { key: 'travelStatus', label: 'Travel Status' },
  { key: 'paymentStatus', label: 'Payment Status' },
  { key: 'teamMember', label: 'Assigned' },
  { key: 'pickup', label: 'Pickup' },
  { key: 'sharingType', label: 'Sharing' },
  { key: 'emergencyContact', label: 'Emergency Contact' },
  { key: 'notes', label: 'Notes' },
  { key: 'bookingTimestamp', label: 'Booked On' },
];

export const DEFAULT_BOOKING_CSV_KEYS = [
  'bookingId', 'bookingType', 'b2bPartnerName', 'customerName', 'email', 'phone',
  'trip', 'departure', 'members', 'boysCount', 'girlsCount', 'pricePerPerson',
  'totalAmount', 'paid', 'remaining', 'guestCollectAmount', 'guestCollectedAmount',
  'travelStatus', 'paymentStatus', 'teamMember', 'pickup', 'sharingType',
];

export function loadSavedFieldKeys(storageKey, catalog, defaultKeys) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaultKeys;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaultKeys;
    const valid = new Set(catalog.map((c) => c.key));
    const filtered = catalog.map((c) => c.key).filter((k) => parsed.includes(k) && valid.has(k));
    return filtered.length > 0 ? filtered : defaultKeys;
  } catch {
    return defaultKeys;
  }
}

export function saveFieldKeys(storageKey, keys) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(keys));
  } catch {
    // Ignore storage quota / private mode issues
  }
}

export function formatRecordBlocks(items, catalog, selectedKeys, formatDateFn = formatDate) {
  const activeFields = catalog.filter((f) => selectedKeys.includes(f.key));
  if (!items?.length || activeFields.length === 0) return [];
  return items.map((item, idx) => {
    const lines = activeFields.map((f) => `${f.label} : ${f.format(item, formatDateFn)}`);
    return `${idx + 1})\n${lines.join('\n')}`;
  });
}

function formatGroupedCopyText(bookings, catalog, selectedKeys) {
  const activeFields = catalog.filter((f) => selectedKeys.includes(f.key));
  if (!bookings?.length || activeFields.length === 0) return '';

  const groups = {};
  bookings.forEach((b) => {
    const dateFormatted = formatOrdinalDate(b.departure);
    const tripName = b.trip || 'Trip';
    const key = `${dateFormatted} - ${tripName}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(b);
  });

  const sections = Object.entries(groups).map(([groupTitle, items]) => {
    const blocks = formatRecordBlocks(items, catalog, selectedKeys);
    return `${groupTitle}\n\n${blocks.join('\n\n')}`;
  });

  return sections.join('\n\n');
}

export function formatUpcomingCopyText(bookings, selectedKeys) {
  return formatGroupedCopyText(bookings, UPCOMING_COPY_FIELDS, selectedKeys);
}

export function formatBookingCopyText(bookings, selectedKeys) {
  return formatGroupedCopyText(bookings, BOOKING_COPY_FIELDS, selectedKeys);
}
