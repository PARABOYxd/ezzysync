import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const batchService = appRequire('../services/batchService');
const batchRepository = appRequire('../repositories/batchRepository');
const bookingService = appRequire('../services/bookingService');
const { createTenant, resetTenantData, unique } = helpers;

describe('Group Tour batches', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  async function makeBatch(overrides = {}) {
    return batchRepository.insertBatch(tenant.tenantId, unique('BATCH'), {
      name: 'Goa Group', tripName: 'Goa Beach Tour', departureDate: '2026-12-20', totalCapacity: 10, pricePerPerson: 4000,
      ...overrides,
    }, 'agent');
  }

  function bookingFor(batch, overrides = {}) {
    return {
      customerName: 'Batch Traveler',
      email: `${unique('bt')}@example.com`,
      phone: unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '3'),
      trip: batch.trip_name,
      departure: batch.departure_date,
      members: 1,
      pricePerPerson: 4000,
      paid: 0,
      ...overrides,
    };
  }

  describe('linking a booking to a batch', () => {
    it('links normally when there is room', async () => {
      const batch = await makeBatch({ totalCapacity: 10 });
      const booking = await bookingService.createBooking(tenant.tenantId, bookingFor(batch, { members: 4 }), 'agent@test.com');

      const linked = await batchService.linkBooking(tenant.tenantId, batch.batch_id, booking.bookingId);
      expect(linked.batchId).toBe(batch.id);
    });

    it('warns instead of blocking when it would exceed capacity', async () => {
      const batch = await makeBatch({ totalCapacity: 5 });
      const booking = await bookingService.createBooking(tenant.tenantId, bookingFor(batch, { members: 8 }), 'agent@test.com');

      await expect(
        batchService.linkBooking(tenant.tenantId, batch.batch_id, booking.bookingId)
      ).rejects.toMatchObject({ status: 409, code: 'BATCH_CAPACITY_EXCEEDED', remainingSeats: 5 });

      // Not actually linked yet - the warning didn't silently go through.
      const detail = await batchService.getBatchDetail(tenant.tenantId, batch.batch_id);
      expect(detail.bookings).toHaveLength(0);
    });

    it('links anyway once the agent confirms the overbook with force', async () => {
      const batch = await makeBatch({ totalCapacity: 5 });
      const booking = await bookingService.createBooking(tenant.tenantId, bookingFor(batch, { members: 8 }), 'agent@test.com');

      const linked = await batchService.linkBooking(tenant.tenantId, batch.batch_id, booking.bookingId, { force: true });
      expect(linked.batchId).toBe(batch.id);
    });

    it('still refuses a booking for a different trip/date, even with force', async () => {
      const batch = await makeBatch();
      const booking = await bookingService.createBooking(
        tenant.tenantId,
        bookingFor(batch, { trip: 'A Totally Different Trip', departure: '2027-01-01' }),
        'agent@test.com'
      );

      await expect(
        batchService.linkBooking(tenant.tenantId, batch.batch_id, booking.bookingId, { force: true })
      ).rejects.toMatchObject({ status: 400 });
    });
  });
});
