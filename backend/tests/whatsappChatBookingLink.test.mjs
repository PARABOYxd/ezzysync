import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const bookingService = appRequire('../services/bookingService');
const leadService = appRequire('../services/leadService');
const whatsappWebRepo = appRequire('../repositories/whatsappWebRepository');
const whatsappSendService = appRequire('../services/whatsappSendService');
const { createTenant, resetTenantData, unique } = helpers;

function bookingData(overrides = {}) {
  return {
    customerName: 'Asha Rao',
    email: '',
    phone: unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '1'),
    trip: 'Goa Getaway',
    departure: '2026-12-01',
    members: 2,
    pricePerPerson: 5000,
    paid: 0,
    ...overrides,
  };
}

describe('Booking <-> WhatsApp chat linking', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  it('links a new booking into an existing chat for the same phone, exact match', async () => {
    const phone = unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '1');
    const chat = await whatsappWebRepo.createChat(tenant.tenantId, {
      phone, jid: `${phone}@s.whatsapp.net`, customerName: 'Asha', leadId: null, lastMessage: 'hi', aiEnabled: false,
    });

    const booking = await bookingService.createBooking(tenant.tenantId, bookingData({ phone }), 'agent@test.com');

    const refreshed = await whatsappWebRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshed.booking_id).toBe(booking.id);
  });

  it('links even when the chat has a country-code prefix the booking phone lacks', async () => {
    const local = unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '1');
    const chat = await whatsappWebRepo.createChat(tenant.tenantId, {
      phone: `91${local}`, jid: `91${local}@s.whatsapp.net`, customerName: 'Rahul', leadId: null, lastMessage: 'hi', aiEnabled: false,
    });

    const booking = await bookingService.createBooking(tenant.tenantId, bookingData({ phone: local }), 'agent@test.com');

    const refreshed = await whatsappWebRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshed.booking_id).toBe(booking.id);
  });

  it('never overwrites a chat that is already linked to a booking', async () => {
    const phone = unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '1');
    const chat = await whatsappWebRepo.createChat(tenant.tenantId, {
      phone, jid: `${phone}@s.whatsapp.net`, customerName: 'Asha', leadId: null, lastMessage: 'hi', aiEnabled: false,
    });

    const first = await bookingService.createBooking(tenant.tenantId, bookingData({ phone }), 'agent@test.com');
    await bookingService.createBooking(tenant.tenantId, bookingData({ phone }), 'agent@test.com');

    const refreshed = await whatsappWebRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshed.booking_id).toBe(first.id);
  });

  it('does nothing when no chat exists for that phone', async () => {
    // Just asserting createBooking does not throw when there is nothing to link.
    const booking = await bookingService.createBooking(tenant.tenantId, bookingData(), 'agent@test.com');
    expect(booking.bookingId).toBeTruthy();
  });

  it('syncs an existing New/unassigned lead and WhatsApp chat when direct Add Booking creates a Booked trip, and syncs teamMember on update', async () => {
    const phone = unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '1');
    const lead = await leadService.createLead(tenant.tenantId, {
      customerName: 'WhatsApp Contact',
      phone: `91${phone}`,
      stage: 'New',
      assignedTo: '',
      interest: '',
      departureDate: '',
    });
    const chat = await whatsappWebRepo.createChat(tenant.tenantId, {
      phone: `91${phone}`,
      jid: `91${phone}@s.whatsapp.net`,
      customerName: 'WhatsApp Contact',
      leadId: lead.id,
      lastMessage: 'Need package details',
      aiEnabled: false,
    });

    const booking = await bookingService.createBooking(tenant.tenantId, bookingData({
      customerName: 'Riya Sharma',
      phone,
      trip: 'Kashmir 5N/6D',
      departure: '2027-02-15',
      members: 4,
      teamMember: 'Payal Jain',
      travelStatus: 'Booked',
    }), 'agent@test.com');

    const refreshedLead = await leadService.getLeadById(tenant.tenantId, lead.leadId);
    expect(refreshedLead.stage).toBe('Won');
    expect(refreshedLead.convertedBookingId).toBe(booking.bookingId);
    expect(refreshedLead.interest).toBe('Kashmir 5N/6D');
    expect(refreshedLead.departureDate).toBe('2027-02-15');
    expect(Number(refreshedLead.travelers)).toBe(4);
    expect(refreshedLead.assignedTo).toBe('Payal Jain');

    const ctx = await whatsappWebRepo.getChatWithContext(tenant.tenantId, chat.id);
    expect(ctx.booking_id).toBe(booking.id);
    expect(ctx.assigned_to).toBe('Payal Jain');
    expect(ctx.lead_stage).toBe('Won');
    expect(ctx.lead_assigned_to).toBe('Payal Jain');
    expect(ctx.lead_interest).toBe('Kashmir 5N/6D');

    await bookingService.updateBooking(tenant.tenantId, booking.bookingId, {
      teamMember: 'Rishab Jain',
      members: 5,
    }, 'agent@test.com');
    const updatedCtx = await whatsappWebRepo.getChatWithContext(tenant.tenantId, chat.id);
    expect(updatedCtx.assigned_to).toBe('Rishab Jain');
    expect(Number(updatedCtx.lead_travelers)).toBe(5);

    // Also verify findOrStartChat carries booking_id and assigned_to onto a brand-new chat
    const phone2 = unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '2');
    const booking2 = await bookingService.createBooking(tenant.tenantId, bookingData({
      customerName: 'Kabir Mehta',
      phone: phone2,
      trip: 'Goa 3N',
      departure: '2027-03-10',
      members: 2,
      teamMember: 'Rishab Jain',
      travelStatus: 'Booked',
    }), 'agent@test.com');
    const newChat = await whatsappSendService.findOrStartChat(tenant.tenantId, {
      phone: phone2,
      customerName: 'Kabir Mehta',
    });
    expect(newChat.booking_id).toBe(booking2.id);
    expect(newChat.assigned_to).toBe('Rishab Jain');
  });

  describe('deleting a booking that came from a lead', () => {
    const { query } = appRequire('../config/db');

    async function convertedLead(t = tenant) {
      const phone = unique('9').replace(/\D/g, '').slice(0, 10).padEnd(10, '3');
      const lead = await leadService.createLead(t.tenantId, { customerName: 'Yash Khan', phone, stage: 'Negotiating', interest: 'Kerala 5N/6D' });
      const chat = await whatsappWebRepo.createChat(t.tenantId, {
        phone: `91${phone}`, jid: `91${phone}@s.whatsapp.net`, customerName: 'Yash Khan', leadId: lead.id, lastMessage: 'hi', aiEnabled: false,
      });
      await leadService.convertToBooking(t.tenantId, lead.leadId, { pricePerPerson: 1000 }, 'Agent');
      const won = await leadService.getLeadById(t.tenantId, lead.leadId);
      expect(won.stage).toBe('Won');
      return { lead: won, chat, phone, bookingId: won.convertedBookingId };
    }

    it('reopens the lead, notes it, and clears the chat', async () => {
      const { lead, chat, bookingId } = await convertedLead();
      await bookingService.softDeleteBooking(tenant.tenantId, bookingId, 'Agent');

      const after = await leadService.getLeadById(tenant.tenantId, lead.leadId);
      expect(after.stage).toBe('Negotiating');
      expect(after.convertedBookingId || '').toBe('');

      const ctx = await whatsappWebRepo.getChatWithContext(tenant.tenantId, chat.id);
      expect(ctx.lead_converted_booking_id).toBeNull();
      expect(ctx.booking_uuid).toBeNull();

      const { rows } = await query(`SELECT status, created_by FROM follow_up_logs WHERE lead_id = $1 AND note LIKE '%was deleted%'`, [lead.id]);
      expect(rows).toEqual([{ status: 'done', created_by: 'Agent' }]);
    });

    it('lets the same lead be converted again', async () => {
      const { lead, chat, bookingId } = await convertedLead();
      await bookingService.softDeleteBooking(tenant.tenantId, bookingId, 'Agent');
      await leadService.convertToBooking(tenant.tenantId, lead.leadId, { pricePerPerson: 2000 }, 'Agent');

      const again = await leadService.getLeadById(tenant.tenantId, lead.leadId);
      expect(again.stage).toBe('Won');
      expect(again.convertedBookingId).not.toBe(bookingId);
      const ctx = await whatsappWebRepo.getChatWithContext(tenant.tenantId, chat.id);
      expect(ctx.formatted_booking_id).toBe(again.convertedBookingId);
    });

    it('does not tie the lead back when other fields change in the same delete', async () => {
      const { lead, bookingId } = await convertedLead();
      await bookingService.updateBooking(tenant.tenantId, bookingId, { deleted: true, travelStatus: 'Booked', members: 1 }, 'Agent');
      const after = await leadService.getLeadById(tenant.tenantId, lead.leadId);
      expect(after.stage).toBe('Negotiating');
      expect(after.convertedBookingId || '').toBe('');
    });

    it('leaves the lead alone when the booking is only cancelled', async () => {
      const { lead, bookingId } = await convertedLead();
      await bookingService.updateBooking(tenant.tenantId, bookingId, { travelStatus: 'Cancelled' }, 'Agent');
      const after = await leadService.getLeadById(tenant.tenantId, lead.leadId);
      expect(after.stage).toBe('Won');
      expect(after.convertedBookingId).toBe(bookingId);
    });

    it('never touches another agency\'s lead holding the same booking id', async () => {
      const { bookingId } = await convertedLead();
      const other = await createTenant();
      const { lead: otherLead } = await convertedLead(other);
      await query('UPDATE leads SET converted_booking_id = $1 WHERE id = $2', [bookingId, otherLead.id]);
      await bookingService.softDeleteBooking(tenant.tenantId, bookingId, 'Agent');
      const after = await leadService.getLeadById(other.tenantId, otherLead.leadId);
      expect(after.stage).toBe('Won');
      expect(after.convertedBookingId).toBe(bookingId);
    });

    it('migration 046 frees leads stuck from earlier deletes, and only those', async () => {
      const stuck = await convertedLead();
      const fine = await convertedLead();
      await query('UPDATE bookings SET deleted = TRUE WHERE booking_id = $1', [stuck.bookingId]);
      const sql = readFileSync(new URL('../migrations/046_release_leads_of_deleted_bookings.sql', import.meta.url), 'utf8');
      await query(sql);

      const freed = await leadService.getLeadById(tenant.tenantId, stuck.lead.leadId);
      expect(freed.stage).toBe('Negotiating');
      expect(freed.convertedBookingId || '').toBe('');
      const untouched = await leadService.getLeadById(tenant.tenantId, fine.lead.leadId);
      expect(untouched.stage).toBe('Won');
      expect(untouched.convertedBookingId).toBe(fine.bookingId);
    });
  });
});
