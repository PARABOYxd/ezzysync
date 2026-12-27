import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CASH_SHEET_COPY_FIELDS,
  DEFAULT_CASH_SHEET_COPY_KEYS,
  formatUpcomingCopyText,
  formatBookingCopyText,
  loadSavedFieldKeys,
} from './bookingFieldOptions.js';
import { formatCoordinatorCashSheet } from './batchHelpers.js';

describe('Copy Details & Coordinator Cash Sheet formatting', () => {
  const sampleBookings = [
    {
      bookingId: 'BK-101',
      bookingType: 'b2b',
      b2bPartnerName: 'Trekify',
      customerName: 'Riya Sharma',
      phone: '+919876543210',
      trip: 'Harshil Valley 2N3D',
      members: 2,
      boysCount: 1,
      girlsCount: 1,
      departure: '2027-01-05',
      pickup: 'Rishikesh',
      sharingType: 'Double',
      teamMember: 'Rishab',
      pricePerPerson: 4500,
      totalAmount: 9000,
      paid: 0,
      remaining: 9000,
      guestCollectAmount: 5000,
      guestCollectedAmount: 1000,
      travelStatus: 'Booked',
      paymentStatus: 'Pending',
      email: 'riya@example.com',
      notes: 'Window seat',
    },
    {
      bookingId: 'BK-102',
      bookingType: 'own',
      customerName: 'Amit Verma',
      phone: '+919811112222',
      trip: 'Harshil Valley 2N3D',
      members: 1,
      boysCount: 1,
      girlsCount: 0,
      departure: '2027-01-05',
      pickup: 'Delhi',
      sharingType: 'Triple',
      teamMember: 'Payal',
      pricePerPerson: 6500,
      totalAmount: 6500,
      paid: 2000,
      remaining: 4500,
      travelStatus: 'Booked',
      paymentStatus: 'Partial',
      email: 'amit@example.com',
    },
    {
      bookingId: 'BK-103',
      bookingType: 'b2b',
      b2bPartnerName: 'Trekify',
      customerName: 'Cancelled Guest',
      phone: '+919800000000',
      trip: 'Harshil Valley 2N3D',
      members: 3,
      departure: '2027-01-05',
      totalAmount: 15000,
      remaining: 15000,
      guestCollectAmount: 12000,
      guestCollectedAmount: 0,
      travelStatus: 'Cancelled',
    },
  ];

  it('excludes B2B rate/total and cancelled bookings in Cash Sheet while preserving Key : Value format & selected fields', () => {
    const out = formatCoordinatorCashSheet(
      { tripName: 'Harshil Valley 2N3D', customLabel: 'Batch 1', departureDate: '2027-01-05' },
      sampleBookings,
      (d) => d,
      ['customerName', 'phone', 'members', 'boysCount', 'girlsCount', 'cashToCollect', 'b2bPartnerName']
    );

    assert.match(out, /COORDINATOR CASH SHEET/);
    assert.match(out, /Bookings: 2 · Total Travelers: 3 pax/);
    assert.match(out, /1\)\nName : Riya Sharma\nPhone No : \+919876543210\nPax : 2 pax\nBoys : 1\nGirls : 1\nCollect Cash : ₹4,000\nB2B Partner : Trekify/);
    assert.match(out, /2\)\nName : Amit Verma/);
    assert.match(out, /Collect Cash : ₹4,500/);
    assert.match(out, /Total Cash to Collect on Trip: ₹8,500/);
    assert.equal(out.includes('9,000'), false);
    assert.equal(out.includes('Cancelled Guest'), false);
  });

  it('respects unchecked fields in Cash Sheet and hides unselected lines', () => {
    const minimal = formatCoordinatorCashSheet(
      { tripName: 'Harshil Valley 2N3D', departureDate: '2027-01-05' },
      sampleBookings,
      (d) => d,
      ['customerName', 'cashToCollect']
    );
    assert.match(minimal, /Name : Riya Sharma\nCollect Cash : ₹4,000/);
    assert.equal(minimal.includes('Phone No :'), false);
    assert.equal(minimal.includes('Sharing :'), false);
  });

  it('formats Bookings Copy Details in grouped Key : Value blocks including internal/B2B fields when selected', () => {
    const text = formatBookingCopyText(sampleBookings.slice(0, 2), [
      'bookingId',
      'customerName',
      'bookingType',
      'b2bPartnerName',
      'totalAmount',
      'remaining',
    ]);
    assert.match(text, /5th January - Harshil Valley 2N3D/);
    assert.match(text, /1\)\nBooking ID : BK-101\nName : Riya Sharma\nTotal Amount : ₹9,000\nPending : ₹9,000\nBooking Type : B2B\nB2B Partner : Trekify/);
    assert.match(text, /2\)\nBooking ID : BK-102\nName : Amit Verma\nTotal Amount : ₹6,500\nPending : ₹4,500\nBooking Type : Direct/);
  });

  it('keeps Upcoming Copy output aligned with selected keys', () => {
    const text = formatUpcomingCopyText([sampleBookings[1]], ['customerName', 'phone', 'pickup']);
    assert.match(text, /1\)\nName : Amit Verma\nPhone No : \+919811112222\nPickup : Delhi/);
    assert.equal(text.includes('Email :'), false);
  });

  it('exposes only coordinator-safe keys in CASH_SHEET_COPY_FIELDS and validates saved keys safely', () => {
    const keys = CASH_SHEET_COPY_FIELDS.map((f) => f.key);
    assert.equal(keys.includes('totalAmount'), false);
    assert.equal(keys.includes('pricePerPerson'), false);
    assert.equal(keys.includes('paid'), false);
    assert.equal(keys.includes('cashToCollect'), true);
    assert.deepEqual(
      loadSavedFieldKeys('missing-key', CASH_SHEET_COPY_FIELDS, DEFAULT_CASH_SHEET_COPY_KEYS),
      DEFAULT_CASH_SHEET_COPY_KEYS
    );
  });
});
