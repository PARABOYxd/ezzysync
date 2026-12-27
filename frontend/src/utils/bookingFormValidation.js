import { isValidEmail, isValidPhone } from './validators';
import { getLocalTodayIso } from './formatters';

/**
 * Booked+ statuses require the full customer/trip/pricing picture; earlier
 * stages (still "Confirming") don't, since the deal may not be final yet.
 */
export function validateBookingForm(form, { isEdit, previousStatus, stayAvailability = {}, selectedBatch = null } = {}) {
  const e = {};
  const status = form.travelStatus;
  const isBookedOrBeyond = ['Booked', 'Completed', 'Refunded'].includes(status);

  // Phone is always required
  if (!isValidPhone(form.phone)) e.phone = 'Contact number is required.';

  // B2B Partner validations
  if (form.bookingType === 'b2b') {
    if (!String(form.b2bPartnerName || '').trim()) {
      e.b2bPartnerName = 'Partner / Vendor name is required for B2B bookings.';
    }
    if (Number(form.guestCollectAmount || 0) < 0) {
      e.guestCollectAmount = 'Collect from guest cannot be negative.';
    }
    if (Number(form.guestCollectedAmount || 0) < 0) {
      e.guestCollectedAmount = 'Collected amount cannot be negative.';
    }
  }

  // Every booking has at least one traveller, whatever its status
  if (!form.members || Number(form.members) < 1) e.members = 'At least 1 member required.';

  // When status is Booked, all key fields become required - except email,
  // which most WhatsApp-first leads never give. It stays validated (a typo
  // shouldn't slip through), just not mandatory: invoice/confirmation sends
  // already fall back to WhatsApp when a booking has no email on file.
  if (isBookedOrBeyond) {
    if (!form.customerName) e.customerName = 'Required when status is Booked+';
    if (form.email && !isValidEmail(form.email)) e.email = 'Enter a valid email address, or leave it blank.';
    if (!form.trip) e.trip = 'Required when status is Booked+';
    if (!form.departure) e.departure = 'Required when status is Booked+';
    if (form.pricePerPerson === '' || Number(form.pricePerPerson) < 0) e.pricePerPerson = 'Required when status is Booked+';
  }

  const depIso = String(form.departure || '').slice(0, 10);
  if (selectedBatch && !selectedBatch.deleted && depIso) {
    const startIso = String(selectedBatch.departureDate || '').slice(0, 10);
    const rawEndIso = String(selectedBatch.boardingEndDate || '').slice(0, 10);
    const endIso = rawEndIso && rawEndIso >= startIso ? rawEndIso : startIso;
    if (startIso && (depIso < startIso || depIso > endIso)) {
      e.departure = endIso > startIso
        ? `Departure date must be between ${startIso} and ${endIso} for this batch.`
        : `Departure date must match the linked batch (${startIso}).`;
    }
  }

  // Validate departure date is today or in the future for new booking deals (local calendar date)
  const today = getLocalTodayIso();
  if (!isEdit && depIso && depIso < today) {
    e.departure = 'Departure date must be today or a future date.';
  }

  // Completed/Refunded can only be set if previous status was Booked
  if (isEdit && (status === 'Completed' || status === 'Refunded')) {
    if (previousStatus && previousStatus !== 'Booked' && previousStatus !== 'Completed' && previousStatus !== 'Refunded') {
      e.travelStatus = `Cannot mark as ${status} unless the booking was first Booked. Current status: ${previousStatus}`;
    }
  }

  // Validate advance / collected amount does not exceed total booking amount
  const totalAmount = Number(form.members || 0) * Number(form.pricePerPerson || 0);
  const paidAmount = Number(form.paid || 0);
  if (paidAmount < 0) {
    e.paid = 'Amount paid cannot be negative.';
  } else if (!isEdit && paidAmount > totalAmount) {
    e.paid = `Advance paid cannot exceed total amount (₹${totalAmount.toLocaleString('en-IN')}).`;
  } else if (isEdit && paidAmount > totalAmount) {
    e.pricePerPerson = `Total amount (₹${totalAmount.toLocaleString('en-IN')}) cannot be less than already paid ₹${paidAmount.toLocaleString('en-IN')}.`;
  }

  // Validate linked hotel stays & prevent Own-Property overbooking
  if (!['Cancelled', 'Refunded'].includes(status)) {
    const stays = Array.isArray(form.hotelsStay) ? form.hotelsStay : [];
    for (let i = 0; i < stays.length; i++) {
      const s = stays[i];
      if (!s?.hotelId || s.hotelBookingStatus === 'Cancelled') continue;

      const label = `Stay #${i + 1}`;
      if (!String(s.roomCategory || '').trim()) {
        e.hotelsStay = `${label}: Please select a Room Category.`;
        break;
      }
      const checkIn = String(s.hotelCheckIn || '').slice(0, 10);
      const checkOut = String(s.hotelCheckOut || '').slice(0, 10);
      if (!checkIn || !checkOut) {
        e.hotelsStay = `${label}: Please select both Hotel Check-In and Check-Out dates.`;
        break;
      }
      if (checkOut <= checkIn) {
        e.hotelsStay = `${label}: Hotel Check-Out date must be after Check-In date (at least 1 night).`;
        break;
      }

      const avail = stayAvailability?.[i];
      if (avail?.propertyType === 'own') {
        if (!avail.isAvailable) {
          e.hotelsStay = `${avail.hotelName} (${avail.roomType}) is full for ${checkIn} to ${checkOut} (${avail.availableRooms} of ${avail.totalRooms} free).`;
          break;
        }
        if (s.roomUnit && Array.isArray(avail.unitLabels) && avail.unitLabels.length > 0 && !avail.availableUnits?.includes(s.roomUnit)) {
          e.hotelsStay = `Room ${s.roomUnit} at ${avail.hotelName} is already occupied for ${checkIn} to ${checkOut}.`;
          break;
        }
      }
    }
  }

  return e;
}
