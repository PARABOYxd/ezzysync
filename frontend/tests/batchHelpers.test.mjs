import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAutoBatchName,
  getCustomBatchLabel,
  formatBatchDateRange,
  formatBatchDropdownLabel,
  filterSelectableBatches,
} from '../src/utils/batchHelpers.js';

test('getCustomBatchLabel detects auto-generated names vs custom batch tags', () => {
  const autoBatch = {
    name: 'Harshil Valley 2N/3D - 2026-12-27',
    tripName: 'Harshil Valley 2N/3D',
    departureDate: '2026-12-27',
  };
  assert.equal(isAutoBatchName(autoBatch), true);
  assert.equal(getCustomBatchLabel(autoBatch), '');

  const customBatch = {
    name: 'Delhi Bus 1',
    tripName: 'Harshil Valley 2N/3D',
    departureDate: '2026-12-27',
  };
  assert.equal(isAutoBatchName(customBatch), false);
  assert.equal(getCustomBatchLabel(customBatch), 'Delhi Bus 1');
});

test('formatBatchDropdownLabel distinguishes same-trip same-date batches clearly upfront', () => {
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
    name: 'Batch 2 · Rishikesh Tempo',
    tripName: 'Harshil valley gartang gali gangotri 2N/3D',
    departureDate: '2026-12-27',
    boardingEndDate: '2026-12-28',
    confirmedSeats: 3,
    totalCapacity: 12,
  };

  assert.equal(formatBatchDateRange(b1), '27 Dec 2026 – 28 Dec 2026');
  const l1 = formatBatchDropdownLabel(b1);
  const l2 = formatBatchDropdownLabel(b2);
  assert.ok(l1.startsWith('27 Dec 2026 – 28 Dec 2026 · Batch 1 · Delhi Bus (8/20)'));
  assert.ok(l2.startsWith('27 Dec 2026 – 28 Dec 2026 · Batch 2 · Rishikesh Tempo (3/12)'));
  assert.notEqual(l1, l2);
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
