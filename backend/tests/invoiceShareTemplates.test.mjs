import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const settingsService = appRequire('../services/settingsService');
const settingsSchema = appRequire('../models/settingsSchema');
const invoiceService = appRequire('../services/invoiceService');
const emailService = appRequire('../services/emailService');
const whatsappSendService = appRequire('../services/whatsappSendService');
const whatsappService = appRequire('../services/whatsappService');
const {
  buildInvoiceEmailContent,
  buildInvoiceWhatsappMessage,
} = appRequire('../utils/invoiceTemplates');

const { createTenant, resetTenantData } = helpers;

describe('Invoice share message templates', () => {
  let tenantA;
  let tenantB;

  beforeEach(async () => {
    await resetTenantData();
    tenantA = await createTenant({ companyName: 'Alpine Tours' });
    tenantB = await createTenant({ companyName: 'Oceanic Travels' });
  });

  it('keeps templates empty until configured and isolates saved templates per company', async () => {
    const initialA = await settingsService.getSettings(tenantA.tenantId);
    expect(initialA.invoiceEmailSubject).toBe('');
    expect(initialA.invoiceEmailBody).toBe('');
    expect(initialA.invoiceWhatsappMessage).toBe('');

    await settingsService.updateSettings(tenantA.tenantId, {
      invoiceEmailSubject: 'Namaste {{customer_name}} — {{invoice_number}}',
      invoiceEmailBody: 'Hi {{customer_name}},\nTrip: {{trip}}\nBal: {{remaining}}',
      invoiceWhatsappMessage: 'WA {{invoice_number}} for {{trip}} — Pay {{remaining}}',
    });

    const savedA = await settingsService.getSettings(tenantA.tenantId);
    const savedB = await settingsService.getSettings(tenantB.tenantId);

    expect(savedA.invoiceEmailSubject).toBe('Namaste {{customer_name}} — {{invoice_number}}');
    expect(savedA.invoiceEmailBody).toBe('Hi {{customer_name}},\nTrip: {{trip}}\nBal: {{remaining}}');
    expect(savedA.invoiceWhatsappMessage).toBe('WA {{invoice_number}} for {{trip}} — Pay {{remaining}}');

    expect(savedB.invoiceEmailSubject).toBe('');
    expect(savedB.invoiceEmailBody).toBe('');
    expect(savedB.invoiceWhatsappMessage).toBe('');

    const fallback = settingsSchema.rowToSettings({
      invoice_email_subject: '',
      invoice_email_body: null,
      invoice_whatsapp_message: '',
    });
    expect(fallback.invoiceEmailSubject).toBe('');
    expect(fallback.invoiceEmailBody).toBe('');
    expect(fallback.invoiceWhatsappMessage).toBe('');
  });

  it('falls back to legacy default Email & WhatsApp messages when unconfigured, and uses custom placeholders safely when configured', () => {
    const booking = {
      bookingId: 'BK-501',
      customerName: '<script>alert(1)</script> Rohan',
      trip: 'Spiti & Leh',
      departure: '2026-06-10',
      pickup: 'Chandigarh',
      members: 3,
      totalAmount: 45000,
      paid: 15000,
      remaining: 30000,
    };

    const unconfigured = {
      companyName: 'Alpine Tours',
      invoiceEmailSubject: '',
      invoiceEmailBody: '',
      invoiceWhatsappMessage: '',
    };

    const defaultEmail = buildInvoiceEmailContent(booking, unconfigured);
    expect(defaultEmail.isDefaultBody).toBe(true);
    expect(defaultEmail.subject).toBe('Your Invoice for Spiti & Leh');
    expect(defaultEmail.html).toContain('<ul>');
    expect(defaultEmail.html).not.toContain('<script>');
    expect(defaultEmail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Rohan');

    const defaultWa = buildInvoiceWhatsappMessage(booking, unconfigured);
    expect(defaultWa).toContain('Thank you for booking with Alpine Tours.');
    expect(defaultWa).toContain('Your invoice is attached.');
    expect(whatsappService.buildMessageText(booking, unconfigured)).toBe(defaultWa);

    const customSettings = {
      companyName: 'Alpine Tours',
      invoiceEmailSubject: 'Invoice {{invoice_number}}\r\nBcc: evil@test.com for {{trip}}',
      invoiceEmailBody: 'Hi {{customer_name}},\nCompany: {{company_name}}\nPaid {{paid}} / {{total_amount}}, Rem {{remaining}}, Pickup {{pickup}}, Pax {{members}}, Stay {{sharing_type}}, Dep {{departure}}',
      invoiceWhatsappMessage: 'Hey *{{customer_name}}*! {{invoice_number}} ({{company_name}}) {{sharing_type}} Rem: {{remaining}}',
    };

    const bookingTriple = { ...booking, sharingType: 'Triple' };
    const customEmail = buildInvoiceEmailContent(bookingTriple, customSettings);
    expect(customEmail.isDefaultBody).toBe(false);
    expect(customEmail.subject).not.toMatch(/[\r\n]/);
    expect(customEmail.subject).toContain('INV-BK-501');
    expect(customEmail.html).toContain('<br />');
    expect(customEmail.html).toContain('Stay Triple Sharing');
    expect(customEmail.html).toContain('₹30,000');

    const customWa = buildInvoiceWhatsappMessage(bookingTriple, customSettings);
    expect(customWa).toBe('Hey *<script>alert(1)</script> Rohan*! INV-BK-501 (Alpine Tours) Triple Sharing Rem: ₹30,000');
  });

  it('uses tenant configured email and WhatsApp templates inside invoiceService.sendInvoiceForBooking', async () => {
    const origSendInvoiceEmail = emailService.sendInvoiceEmail;
    const origFindOrStart = whatsappSendService.findOrStartChat;
    const origSendText = whatsappSendService.sendText;

    let sentEmail = null;
    let sentWa = null;

    emailService.sendInvoiceEmail = async (payload) => {
      sentEmail = payload;
      return { messageId: 'msg-1' };
    };
    whatsappSendService.findOrStartChat = async () => ({ id: 'chat-1' });
    whatsappSendService.sendText = async (_tid, payload) => {
      sentWa = payload;
      return { ok: true };
    };

    try {
      const settings = await settingsService.updateSettings(tenantA.tenantId, {
        companyName: 'Alpine Tours',
        invoiceEmailSubject: 'Custom Sub {{invoice_number}} - {{trip}}',
        invoiceEmailBody: 'Dear {{customer_name}},\nBalance due: {{remaining}}',
        invoiceWhatsappMessage: 'Invoice {{invoice_number}} attached for {{trip}} ({{remaining}} left)',
      });

      const booking = {
        bookingId: 'BK-999',
        customerName: 'Meera',
        email: 'meera@example.com',
        phone: '9876543210',
        trip: 'Kedarnath Yatra',
        departure: '2026-05-20',
        pickup: 'Haridwar',
        members: 2,
        totalAmount: 20000,
        paid: 5000,
        remaining: 15000,
        paymentStatus: 'Partial',
      };

      const res = await invoiceService.sendInvoiceForBooking(tenantA.tenantId, booking, settings);
      expect(res.emailSent).toBe(true);
      expect(res.whatsappSent).toBe(true);
      expect(sentEmail.subject).toBe('Custom Sub INV-BK-999 - Kedarnath Yatra');
      expect(sentEmail.html).toContain('Dear Meera,');
      expect(sentEmail.html).toContain('Balance due: ₹15,000');
      expect(Buffer.isBuffer(sentEmail.pdfBuffer)).toBe(true);
      expect(sentWa.messageText).toBe('Invoice INV-BK-999 attached for Kedarnath Yatra (₹15,000 left)');
    } finally {
      emailService.sendInvoiceEmail = origSendInvoiceEmail;
      whatsappSendService.findOrStartChat = origFindOrStart;
      whatsappSendService.sendText = origSendText;
    }
  }, 15_000);
});
