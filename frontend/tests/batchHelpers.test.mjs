import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAutoBatchName,
  getCustomBatchLabel,
  formatBatchDateRange,
  formatBatchCompactDateRange,
  formatBatchDropdownOption,
  formatBatchDropdownLabel,
  filterSelectableBatches,
  formatCoordinatorCashSheet,
} from '../src/utils/batchHelpers.js';

test('getCustomBatchLabel detects auto-generated & legacy names vs custom batch tags', () => {
  const autoBatch = {
    name: 'Harshil Valley 2N/3D - 2026-12-27',
    tripName: 'Harshil Valley 2N/3D',
    departureDate: '2026-12-27',
  };
  assert.equal(isAutoBatchName(autoBatch), true);
  assert.equal(getCustomBatchLabel(autoBatch), '');

  const legacySeed = {
    name: 'Coorg Weekend - December 2026',
    tripName: 'Coorg Weekend',
    departureDate: '2026-12-28',
  };
  assert.equal(isAutoBatchName(legacySeed), true);
  assert.equal(getCustomBatchLabel(legacySeed), '');

  const customBatch = {
    name: 'Delhi Bus 1',
    tripName: 'Harshil Valley 2N/3D',
    departureDate: '2026-12-27',
  };
  assert.equal(isAutoBatchName(customBatch), false);
  assert.equal(getCustomBatchLabel(customBatch), 'Delhi Bus 1');
});

test('formatBatchDropdownOption shows compact date, label, seats cleanly on line 1 and trip on hint line 2', () => {
  const b1 = {
    id: 'b1',
    name: 'Batch 1 · Delhi Bus',
    tripName: 'Harshil valley gartang gali gangotri 2N/3D',
    departureDate: '2026-12-27',
    boardingEndDate: '2026-12-28',
    confirmedSeats: 8,
    totalCapacity: 20,
  };
  const b2 = {
    id: 'b2',
    name: 'Batch 2',
    tripName: 'Harshil valley gartang gali gangotri 2N/3D',
    departureDate: '2026-12-27',
    boardingEndDate: '2026-12-28',
    confirmedSeats: 0,
    totalCapacity: 15,
  };
  const legacy = {
    id: 'b3',
    name: 'Coorg Weekend - December 2026',
    tripName: 'Coorg Weekend',
    departureDate: '2026-12-28',
    confirmedSeats: 2,
    totalCapacity: 20,
  };

  assert.equal(formatBatchDateRange(b1), '27 Dec 2026 – 28 Dec 2026');
  assert.equal(formatBatchCompactDateRange(b1), '27–28 Dec');

  const o1 = formatBatchDropdownOption(b1);
  const o2 = formatBatchDropdownOption(b2);
  const o3 = formatBatchDropdownOption(legacy);

  assert.deepEqual(o1, {
    value: 'b1',
    label: '27–28 Dec · Batch 1 · Delhi Bus',
    badge: '8/20',
    hint: 'Harshil valley gartang gali gangotri 2N/3D',
  });
  assert.deepEqual(o2, {
    value: 'b2',
    label: '27–28 Dec · Batch 2',
    badge: '0/15',
    hint: 'Harshil valley gartang gali gangotri 2N/3D',
  });
  assert.deepEqual(o3, {
    value: 'b3',
    label: '28 Dec · Coorg Weekend',
    badge: '2/20',
    hint: '',
  });
  assert.ok(formatBatchDropdownLabel(b2).includes('27–28 Dec · Batch 2 (0/15)'));
});

test('filterSelectableBatches hides past/completed/deleted batches but keeps current linked batch', () => {
  const batches = [
    { id: 'past', name: 'Old Dec 2025', tripName: 'Kerala', departureDate: '2025-12-10', status: 'Planning' },
    { id: 'done', name: 'Completed Trip', tripName: 'Goa', departureDate: '2026-12-29', status: 'Completed' },
    { id: 'cancelled', name: 'Cancelled Trip', tripName: 'Goa', departureDate: '2026-12-29', status: 'Cancelled' },
    { id: 'deleted', name: 'Deleted Trip', tripName: 'Goa', departureDate: '2026-12-29', deleted: true },
    { id: 'multiActive', name: 'Chopta Multi', tripName: 'Chopta', departureDate: '2026-12-26', boardingEndDate: '2026-12-28', status: 'Planning' },
    { id: 'future', name: 'New Year', tripName: 'Manali', departureDate: '2026-12-30', status: 'Confirmed' },
  ];

  // Today = 2026-12-27 -> multiActive ends 2026-12-28 so it stays selectable alongside future
  const active = filterSelectableBatches(batches, '', '2026-12-27');
  assert.deepEqual(active.map((b) => b.id), ['multiActive', 'future']);

  // Editing an older booking still keeps its own linked past batch in the options
  const editingPast = filterSelectableBatches(batches, 'past', '2026-12-27');
  assert.deepEqual(editingPast.map((b) => b.id), ['past', 'multiActive', 'future']);

  // Deleted batch never appears and active match is null so Trip/Departure stay editable
  const withDeletedId = filterSelectableBatches(batches, 'deleted', '2026-12-27');
  assert.equal(withDeletedId.some((b) => b.id === 'deleted'), false);
});

test('formatCoordinatorCashSheet hides B2B billing cost and computes total cash to collect cleanly', () => {
  const batch = {
    name: 'Delhi Bus 1',
    tripName: 'Chopta Tungnath',
    departureDate: '2026-12-26',
    boardingEndDate: '2026-12-27',
  };
  const bookings = [
    {
      bookingType: 'b2b',
      b2bPartnerName: 'Secret Vendor',
      customerName: 'Riya B2B',
      phone: '9876543210',
      departure: '2026-12-27',
      pickup: 'Rishikesh',
      members: 2,
      boysCount: 1,
      girlsCount: 1,
      sharingType: 'Double',
      pricePerPerson: 4500,
      totalAmount: 9000, // internal B2B price - MUST stay hidden!
      remaining: 9000,
      guestCollectAmount: 5000,
      guestCollectedAmount: 1000,
      travelStatus: 'Booked',
    },
    {
      bookingType: 'own',
      customerName: 'Aman Direct',
      phone: '9811112222',
      departure: '2026-12-26',
      pickup: 'Delhi',
      members: 1,
      sharingType: 'Triple',
      remaining: 3500,
      travelStatus: 'Booked',
    },
    {
      bookingType: 'own',
      customerName: 'Cancelled Guest',
      phone: '9999999999',
      departure: '2026-12-26',
      members: 2,
      remaining: 8000,
      travelStatus: 'Cancelled',
    },
  ];

  const text = formatCoordinatorCashSheet(batch, bookings);
  assert.ok(text.includes('COORDINATOR CASH SHEET'));
  assert.ok(text.includes('Chopta Tungnath · Delhi Bus 1 (26 Dec 2026 – 27 Dec 2026)'));
  assert.ok(text.includes('Riya B2B · 2 pax (1B · 1G)'));
  assert.ok(text.includes('Collect Cash : ₹4,000'));
  assert.ok(text.includes('Collect Cash : ₹3,500'));
  assert.ok(text.includes('Total Cash to Collect on Trip: ₹7,500'));
  // Ensure Cancelled booking, B2B billing rate (9,000), and B2B partner cost stay absent
  assert.equal(text.includes('Cancelled Guest'), false);
  assert.equal(text.includes('9,000'), false);
  assert.equal(text.includes('4,500'), false);
});
