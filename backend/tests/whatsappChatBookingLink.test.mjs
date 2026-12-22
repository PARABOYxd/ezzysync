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
});
