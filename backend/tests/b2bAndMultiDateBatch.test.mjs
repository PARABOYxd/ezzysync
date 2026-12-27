import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const batchService = appRequire('../services/batchService');
const batchRepository = appRequire('../repositories/batchRepository');
const bookingService = appRequire('../services/bookingService');
const b2bPartnerService = appRequire('../services/b2bPartnerService');
const leadService = appRequire('../services/leadService');
const reminderService = appRequire('../services/reminderService');
const { createTenant, resetTenantData, unique } = helpers;

describe('B2B Bookings & Multi-Date Boarding Group Batches', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  async function makeBatch(overrides = {}) {
    return batchRepository.insertBatch(
      tenant.tenantId,
      unique('BATCH'),
      {
        name: 'Chopta New Year',
        tripName: 'Chopta Tungnath',
        departureDate: '2026-12-26',
        boardingEndDate: '2026-12-27',
        totalCapacity: 20,
        pricePerPerson: 6500,
        ...overrides,
      },
      'admin@test.com'
    );
  }

  function makePhone() {
    return unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '4');
  }

  describe('multi-date boarding window & strict unlinked filtering', () => {
    it('matches bookings across departureDate..boardingEndDate, excludes out-of-window, and blocks double linking', async () => {
      const batchA = await makeBatch({ name: 'Delhi 26 + Rishikesh 27', departureDate: '2026-12-26', boardingEndDate: '2026-12-27' });
      const batchB = await makeBatch({ name: 'Delhi 27 Only', departureDate: '2026-12-27', boardingEndDate: null });

      const delhiBooking = await bookingService.createBooking(
        tenant.tenantId,
        {
          customerName: 'Aarav Delhi',
          phone: makePhone(),
          trip: 'Chopta Tungnath',
          departure: '2026-12-26',
          pickup: 'Delhi',
          members: 2,
          pricePerPerson: 6500,
          paid: 0,
        },
        'agent@test.com'
      );

      const rishikeshBooking = await bookingService.createBooking(
        tenant.tenantId,
        {
          customerName: 'Neha Rishikesh',
          phone: makePhone(),
          trip: 'Chopta Tungnath',
          departure: '2026-12-27',
          pickup: 'Rishikesh',
          members: 3,
          pricePerPerson: 5500,
          paid: 0,
        },
        'agent@test.com'
      );

      const outsideBooking = await bookingService.createBooking(
        tenant.tenantId,
        {
          customerName: 'Later Guest',
          phone: makePhone(),
          trip: 'Chopta Tungnath',
          departure: '2026-12-29',
          pickup: 'Delhi',
          members: 1,
          pricePerPerson: 6500,
          paid: 0,
        },
        'agent@test.com'
      );

      const detailABefore = await batchService.getBatchDetail(tenant.tenantId, batchA.batch_id);
      const candIdsA = detailABefore.suggestedBookings.map((b) => b.bookingId);
      expect(candIdsA).toContain(delhiBooking.bookingId);
      expect(candIdsA).toContain(rishikeshBooking.bookingId);
      expect(candIdsA).not.toContain(outsideBooking.bookingId);

      // Out-of-window date must still fail to link or directly create/update into batch
      await expect(
        batchService.linkBooking(tenant.tenantId, batchA.batch_id, outsideBooking.bookingId)
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        bookingService.createBooking(
          tenant.tenantId,
          {
            customerName: 'Direct Out Of Window',
            phone: makePhone(),
            trip: 'Chopta Tungnath',
            departure: '2026-12-28',
            members: 1,
            pricePerPerson: 5000,
            paid: 0,
            batchId: batchA.id,
          },
          'agent@test.com'
        )
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        leadService.createLead(
          tenant.tenantId,
          {
            customerName: 'Lead Out Of Window',
            phone: makePhone(),
            interest: 'Chopta Tungnath',
            departureDate: '2026-12-28',
            batchId: batchA.id,
          },
          'agent@test.com'
        )
      ).rejects.toMatchObject({ status: 400 });

      // Link Rishikesh (27 Dec) into Batch A (26-27 Dec)
      const linked = await batchService.linkBooking(tenant.tenantId, batchA.batch_id, rishikeshBooking.bookingId);
      expect(linked.batchId).toBe(batchA.id);
      expect(linked.departure).toBe('2026-12-27');

      // Now Rishikesh must NOT appear in Batch B's candidate dropdown, and trying to link directly returns 409
      const detailBAfter = await batchService.getBatchDetail(tenant.tenantId, batchB.batch_id);
      expect(detailBAfter.suggestedBookings.map((b) => b.bookingId)).not.toContain(rishikeshBooking.bookingId);

      await expect(
        batchService.linkBooking(tenant.tenantId, batchB.batch_id, rishikeshBooking.bookingId)
      ).rejects.toMatchObject({ status: 409, code: 'ALREADY_LINKED_TO_BATCH' });

      // Unlinking restores it to Batch B's candidates
      await batchService.unlinkBooking(tenant.tenantId, rishikeshBooking.bookingId);
      const detailBAfterUnlink = await batchService.getBatchDetail(tenant.tenantId, batchB.batch_id);
      expect(detailBAfterUnlink.suggestedBookings.map((b) => b.bookingId)).toContain(rishikeshBooking.bookingId);

      // Deleting a batch clears batchId on linked bookings/leads while keeping trip & departure intact
      await batchService.linkBooking(tenant.tenantId, batchB.batch_id, rishikeshBooking.bookingId);
      await batchService.softDeleteBatch(tenant.tenantId, batchB.batch_id);
      const afterDeleteBooking = await bookingService.getBookingById(tenant.tenantId, rishikeshBooking.bookingId);
      expect(afterDeleteBooking.batchId).toBeNull();
      expect(afterDeleteBooking.trip).toBe('Chopta Tungnath');
      expect(afterDeleteBooking.departure).toBe('2026-12-27');
    });

    it('keeps lead inside boarding window on link/convert and excludes already-linked leads from other batches', async () => {
      const batchA = await makeBatch({ departureDate: '2026-12-26', boardingEndDate: '2026-12-27' });
      const batchB = await makeBatch({ departureDate: '2026-12-27', boardingEndDate: null });

      const rishikeshLead = await leadService.createLead(
        tenant.tenantId,
        {
          customerName: 'Rishikesh Lead',
          phone: makePhone(),
          interest: 'Chopta Tungnath',
          departureDate: '2026-12-27',
          pickupLocation: 'Rishikesh',
          travelers: 2,
        },
        'agent@test.com'
      );

      await batchService.linkLead(tenant.tenantId, batchA.batch_id, rishikeshLead.leadId);
      const batchBDetail = await batchService.getBatchDetail(tenant.tenantId, batchB.batch_id);
      expect(batchBDetail.suggestedLeads.map((l) => l.leadId)).not.toContain(rishikeshLead.leadId);

      await expect(
        batchService.linkLead(tenant.tenantId, batchB.batch_id, rishikeshLead.leadId)
      ).rejects.toMatchObject({ status: 409, code: 'ALREADY_LINKED_TO_BATCH' });
    });
  });

  describe('B2B partner bookings, ledger balance & guest privacy skips', () => {
    it('tracks B2B rate vs guest collection, handles receivable and payable partner balances, and skips lead sync & reminders', async () => {
      const guestPhone = makePhone();
      const b1 = await bookingService.createBooking(
        tenant.tenantId,
        {
          bookingType: 'b2b',
          b2bPartnerName: 'Wanderlust Agency',
          b2bPartnerPhone: '9876500011',
          customerName: 'B2B Guest One',
          phone: guestPhone,
          trip: 'Chopta Tungnath',
          departure: '2026-12-26',
          members: 2,
          pricePerPerson: 5000, // 10,000 B2B billed
          paid: 0,
          guestCollectAmount: 4000,
          guestCollectedAmount: 4000,
          travelStatus: 'Booked',
          sendConfirmation: true,
        },
        'admin@test.com'
      );

      // Should not auto-create a B2C lead for B2B guest
      const { leads } = await leadService.listLeadsPaged(tenant.tenantId, { search: guestPhone });
      expect(leads.length).toBe(0);

      // Reminders must skip when !force and throw 400 when force: true
      const skippedRes = await reminderService.sendDepartureReminder(tenant.tenantId, b1.bookingId, {
        daysAhead: 1,
        force: false,
      });
      expect(skippedRes).toMatchObject({ success: true, skipped: true });

      await expect(
        reminderService.sendPaymentReminder(tenant.tenantId, b1.bookingId, { force: true })
      ).rejects.toMatchObject({ status: 400 });

      // Own vs B2B list filter
      await bookingService.createBooking(
        tenant.tenantId,
        {
          bookingType: 'own',
          customerName: 'Own Guest',
          phone: makePhone(),
          trip: 'Chopta Tungnath',
          departure: '2026-12-26',
          members: 1,
          pricePerPerson: 6500,
          paid: 1000,
        },
        'admin@test.com'
      );
      const b2bList = await bookingService.listBookingsPaged(tenant.tenantId, { bookingType: 'b2b' });
      expect(b2bList.bookings.map((x) => x.bookingId)).toEqual([b1.bookingId]);

      // Partial B2B partner filter matches substring case-insensitively
      const partialMatch = await bookingService.listBookingsPaged(tenant.tenantId, { b2bPartnerName: 'Wander' });
      expect(partialMatch.bookings.map((x) => x.bookingId)).toEqual([b1.bookingId]);

      // Receivable: B2B 10,000 - Guest Cash Collected 4,000 = 6,000 due from partner
      let detail = await b2bPartnerService.getPartnerDetail(tenant.tenantId, 'Wanderlust Agency');
      expect(detail.summary.totalB2bBilled).toBe(10000);
      expect(detail.summary.guestCashCollected).toBe(4000);
      expect(detail.summary.netBalance).toBe(6000);

      // Now simulate second booking where guest paid more in cash than B2B cost (net balance becomes negative = pay partner)
      const b2 = await bookingService.createBooking(
        tenant.tenantId,
        {
          bookingType: 'b2b',
          b2bPartnerName: 'Wanderlust Agency',
          customerName: 'B2B Guest Two',
          phone: makePhone(),
          trip: 'Chopta Tungnath',
          departure: '2026-12-26',
          members: 1,
          pricePerPerson: 5000,
          paid: 0,
          guestCollectAmount: 13000,
          guestCollectedAmount: 0,
          travelStatus: 'Booked',
        },
        'admin@test.com'
      );
      await b2bPartnerService.updateGuestCollection(tenant.tenantId, b2.bookingId, 13000);

      // Billed: 15,000; Guest cash collected: 17,000 -> netBalance = -2,000 (owe partner 2,000)
      detail = await b2bPartnerService.getPartnerDetail(tenant.tenantId, 'Wanderlust Agency');
      expect(detail.summary.totalB2bBilled).toBe(15000);
      expect(detail.summary.guestCashCollected).toBe(17000);
      expect(detail.summary.netBalance).toBe(-2000);

      // Record settlement paid back to partner -> netBalance settles to 0
      await b2bPartnerService.recordSettlement(tenant.tenantId, {
        partnerName: 'Wanderlust Agency',
        direction: 'paid_to_partner',
        amount: 2000,
        method: 'UPI',
        createdBy: 'admin@test.com',
      });

      detail = await b2bPartnerService.getPartnerDetail(tenant.tenantId, 'Wanderlust Agency');
      expect(detail.summary.paidToPartner).toBe(2000);
      expect(detail.summary.netBalance).toBe(0);

      // Union query: even if a partner has 0 active bookings (e.g. only settlements / all cancelled), they remain in ledger
      await b2bPartnerService.recordSettlement(tenant.tenantId, {
        partnerName: 'Settled Cancelled Vendor',
        direction: 'received',
        amount: 3000,
        method: 'UPI',
        createdBy: 'admin@test.com',
      });
      const partnersList = await b2bPartnerService.listPartners(tenant.tenantId);
      const unionPartner = partnersList.find((p) => p.partnerName === 'Settled Cancelled Vendor');
      expect(unionPartner).toBeDefined();
      expect(unionPartner.netBalance).toBe(-3000);

      // Cancelled B2B booking where guest cash (8,000) was already collected and NOT refunded keeps partner owed 8,000
      const cancelledWithCash = await bookingService.createBooking(
        tenant.tenantId,
        {
          bookingType: 'b2b',
          b2bPartnerName: 'Held Cash Partner',
          customerName: 'Cancelled Held Cash',
          phone: makePhone(),
          trip: 'Chopta Tungnath',
          departure: '2026-12-26',
          members: 2,
          pricePerPerson: 5000,
          paid: 0,
          guestCollectAmount: 8000,
          guestCollectedAmount: 8000,
          travelStatus: 'Cancelled',
        },
        'admin@test.com'
      );
      const heldCashDetail = await b2bPartnerService.getPartnerDetail(tenant.tenantId, cancelledWithCash.b2bPartnerName);
      expect(heldCashDetail.summary.totalB2bBilled).toBe(0);
      expect(heldCashDetail.summary.guestCashCollected).toBe(8000);
      expect(heldCashDetail.summary.netBalance).toBe(-8000);
    });
  });
});
