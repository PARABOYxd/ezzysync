import { formatDate } from './formatters';

export const UPCOMING_COPY_STORAGE_KEY = 'ezzysync.upcomingCopyFields.v1';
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

export const UPCOMING_COPY_FIELDS = [
  { key: 'customerName', label: 'Name', format: (b) => b.customerName || 'N/A' },
  { key: 'phone', label: 'Phone No', format: (b) => b.phone || 'N/A' },
  { key: 'members', label: 'Pax', format: (b) => `${b.members || 1} pax` },
  { key: 'boysCount', label: 'Boys', format: (b) => Number(b.boysCount || 0) },
  { key: 'girlsCount', label: 'Girls', format: (b) => Number(b.girlsCount || 0) },
  { key: 'departure', label: 'Departure Date', format: (b) => (b.departure ? formatDate(b.departure) : 'N/A') },
  { key: 'pickup', label: 'Pickup', format: (b) => b.pickup || b.pickupLocation || 'No pickup location' },
  { key: 'sharingType', label: 'Sharing', format: (b) => b.sharingType || 'Double' },
  { key: 'teamMember', label: 'Assigned', format: (b) => b.teamMember || 'Unassigned' },
  { key: 'pricePerPerson', label: 'Per Price', format: (b) => `₹${Number(b.pricePerPerson || 0).toLocaleString('en-IN')}` },
  { key: 'paid', label: 'Advance', format: (b) => `₹${Number(b.paid || 0).toLocaleString('en-IN')}` },
  { key: 'remaining', label: 'Pending', format: (b) => `₹${Number(b.remaining || 0).toLocaleString('en-IN')}` },
  { key: 'email', label: 'Email', format: (b) => b.email || 'N/A' },
  { key: 'b2bPartnerName', label: 'B2B Partner', format: (b) => (b.bookingType === 'b2b' ? b.b2bPartnerName || 'B2B' : 'Direct') },
  { key: 'guestCollectAmount', label: 'Collect From Guest', format: (b) => `₹${Number(b.guestCollectAmount || 0).toLocaleString('en-IN')}` },
];

export const DEFAULT_UPCOMING_COPY_KEYS = UPCOMING_COPY_FIELDS
  .filter((f) => f.key !== 'b2bPartnerName' && f.key !== 'guestCollectAmount')
  .map((f) => f.key);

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

export function formatUpcomingCopyText(bookings, selectedKeys) {
  const activeFields = UPCOMING_COPY_FIELDS.filter((f) => selectedKeys.includes(f.key));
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
    const blocks = items.map((b, idx) => {
      const lines = activeFields.map((f) => `${f.label} : ${f.format(b)}`);
      return `${idx + 1})\n${lines.join('\n')}`;
    });
    return `${groupTitle}\n\n${blocks.join('\n\n')}`;
  });

  return sections.join('\n\n');
}
