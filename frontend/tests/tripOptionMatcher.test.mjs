import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUniqueTripNames,
  findMatchingTripTitle,
  normalizePickupOptions,
  findMatchingPickup,
} from '../src/utils/tripOptionMatcher.js';

test('buildUniqueTripNames merges quotations and active batches case-insensitively', () => {
  const quotes = [
    { trip_name: 'Manali 3N/4D' },
    { tripName: 'Goa Beach Tour' },
  ];
  const batches = [
    { tripName: 'manali 3n/4d', deleted: false },
    { tripName: 'Harshil Valley', deleted: false },
    { tripName: 'Deleted Old Trip', deleted: true },
  ];
  assert.deepEqual(
    buildUniqueTripNames(quotes, batches),
    ['Manali 3N/4D', 'Goa Beach Tour', 'Harshil Valley']
  );
});

test('findMatchingTripTitle matches case-insensitively and returns canonical label', () => {
  const names = ['Manali 3N/4D', 'Harshil Valley'];
  assert.equal(findMatchingTripTitle('  manali 3n/4d ', names), 'Manali 3N/4D');
  assert.equal(findMatchingTripTitle('HARSHIL VALLEY', names), 'Harshil Valley');
  assert.equal(findMatchingTripTitle('Spiti Custom', names), '');
  assert.equal(findMatchingTripTitle('', names), '');
});

test('normalizePickupOptions and findMatchingPickup handle string & object variants', () => {
  const opts = normalizePickupOptions([
    'Delhi ISBT',
    { pickupPoint: 'Rishikesh', price: '5500' },
    { location: 'Haridwar', price: 0 },
    null,
    { location: '' },
  ]);
  assert.deepEqual(opts, [
    { location: 'Delhi ISBT', price: null },
    { location: 'Rishikesh', price: 5500 },
    { location: 'Haridwar', price: 0 },
  ]);

  assert.equal(findMatchingPickup(' delhi isbt ', opts), 'Delhi ISBT');
  assert.equal(findMatchingPickup('rishikesh', opts), 'Rishikesh');
  assert.equal(findMatchingPickup('Custom Boarding', opts), '');
});
