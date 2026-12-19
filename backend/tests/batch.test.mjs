import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const batchService = appRequire('../services/batchService');
const batchRepository = appRequire('../repositories/batchRepository');
const bookingService = appRequire('../services/bookingService');
const leadService = appRequire('../services/leadService');
const expenseRepository = appRequire('../repositories/expenseRepository');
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

    it('supports syncTrip when departure date matches, and refuses when departure date differs', async () => {
      const batch = await makeBatch();
      const sameDateDiffTrip = await bookingService.createBooking(
        tenant.tenantId,
        bookingFor(batch, { trip: 'Goa Custom', departure: batch.departure_date }),
        'agent@test.com'
      );

      await expect(
        batchService.linkBooking(tenant.tenantId, batch.batch_id, sameDateDiffTrip.bookingId)
      ).rejects.toMatchObject({ status: 400, code: 'BATCH_TRIP_MISMATCH' });

      const linked = await batchService.linkBooking(tenant.tenantId, batch.batch_id, sameDateDiffTrip.bookingId, {
        syncTrip: true,
      });
      expect(linked.batchId).toBe(batch.id);
      expect(linked.trip).toBe(batch.trip_name);
    });
  });

  describe('lead batch persistence, same-date suggestions, and convert auto-link', () => {
    it('persists batchId on lead create/update and carries it into the booking on convert', async () => {
      const batch = await makeBatch({ departureDate: '2026-12-24', tripName: 'Harshil Batch' });
      const lead = await leadService.createLead(
        tenant.tenantId,
        {
          customerName: 'Pranav',
          phone: '9821816377',
          interest: batch.trip_name,
          departureDate: '2026-12-24',
          travelers: 5,
        },
        'agent@test.com'
      );
      const otherTripLead = await leadService.createLead(
        tenant.tenantId,
        {
          customerName: 'Other Trip',
          phone: '9821816399',
          interest: 'TEST',
          departureDate: '2026-12-24',
          travelers: 2,
        },
        'agent@test.com'
      );

      // Only unlinked leads matching BOTH tripName AND departureDate appear in suggestions.
      const beforeLink = await batchService.getBatchDetail(tenant.tenantId, batch.batch_id);
      expect(beforeLink.suggestedLeads.some((l) => l.leadId === lead.leadId)).toBe(true);
      expect(beforeLink.suggestedLeads.some((l) => l.leadId === otherTripLead.leadId)).toBe(false);

      // Updating lead with batchId persists across reload.
      const updatedLead = await leadService.updateLead(
        tenant.tenantId,
        lead.leadId,
        { batchId: batch.id, interest: batch.trip_name },
        'agent@test.com'
      );
      expect(updatedLead.batchId).toBe(batch.id);

      const reloadedLead = await leadService.getLeadById(tenant.tenantId, lead.leadId);
      expect(reloadedLead.batchId).toBe(batch.id);

      const duringPipeline = await batchService.getBatchDetail(tenant.tenantId, batch.batch_id);
      expect(duringPipeline.leads.map((l) => l.leadId)).toContain(lead.leadId);

      // Changing departure date during conversion unlinks from the 24 Dec batch instead of wrongly linking!
      const rescheduledLead = await leadService.createLead(
        tenant.tenantId,
        {
          customerName: 'Moved Date',
          phone: '9821816388',
          interest: batch.trip_name,
          departureDate: '2026-12-24',
          travelers: 2,
          batchId: batch.id,
        },
        'agent@test.com'
      );
      const { booking: movedBooking } = await leadService.convertToBooking(
        tenant.tenantId,
        rescheduledLead.leadId,
        { departure: '2026-12-25', pricePerPerson: 5000, members: 2 },
        'agent@test.com'
      );
      expect(movedBooking.batchId).toBeNull();
      const reloadedMovedLead = await leadService.getLeadById(tenant.tenantId, rescheduledLead.leadId);
      expect(reloadedMovedLead.batchId).toBeNull();

      // Converting lead with matching trip & date auto-links the booking to the batch.
      const { booking } = await leadService.convertToBooking(
        tenant.tenantId,
        lead.leadId,
        { pricePerPerson: 5000, members: 5 },
        'agent@test.com'
      );
      expect(booking.batchId).toBe(batch.id);

      const afterConvert = await batchService.getBatchDetail(tenant.tenantId, batch.batch_id);
      expect(afterConvert.bookings.map((b) => b.bookingId)).toContain(booking.bookingId);
      expect(afterConvert.leads.map((l) => l.leadId)).not.toContain(lead.leadId);
      expect(afterConvert.summary.confirmedSeats).toBe(5);

      await expenseRepository.createExpense(tenant.tenantId, {
        title: 'Batch Tempo Traveller',
        amount: 8000,
        category: 'Transport',
        link_type: 'batch',
        batch_id: batch.id,
      });

      const pnlDetail = await batchService.getBatchDetail(tenant.tenantId, batch.batch_id);
      expect(pnlDetail.summary.totalRevenue).toBe(25000);
      expect(pnlDetail.summary.batchExpenses).toBe(8000);
      expect(pnlDetail.summary.netProfit).toBe(17000);
    });
  });
});
