import fs from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import { db, appRequire, helpers } from './app.mjs';

const { query } = db;
const repo = appRequire('../repositories/whatsappWebRepository');
const { isRealContactName } = appRequire('../utils/contactName');
const HIDDEN = '+91∙∙∙∙∙∙∙∙65';

describe('isRealContactName', () => {
  it.each([[HIDDEN, false], ['+91 ••••• •••65', false], ['+91********65', false], ['+91 98765 43265', false], ['', false], [null, false],
    ['Asha', true], ['Raj 2', true], ['आशा', true], ['Asha • Goa trip', true], ['Ravi 9876543265', true]])(
    '%s -> %s', (name, real) => expect(isRealContactName(name)).toBe(real));
});

describe('a number WhatsApp sends with its digits hidden', () => {
  let tenantId;
  beforeEach(async () => {
    await helpers.resetTenantData();
    ({ tenantId } = await helpers.createTenant());
  });

  it('is not a saved contact, so it is neither shown as a name nor ignored as personal', async () => {
    await repo.upsertSavedContacts(tenantId, [{ phone: '919876543265', name: HIDDEN }, { phone: '919876543266', name: 'Asha' }]);
    expect(await repo.getSavedContactName(tenantId, '919876543265')).toBe('');
    expect(await repo.isSavedContact(tenantId, '919876543265')).toBe(false);
    expect(await repo.getSavedContactName(tenantId, '919876543266')).toBe('Asha');
  });

  it('does not replace the real name saved earlier', async () => {
    await repo.upsertSavedContacts(tenantId, [{ phone: '919876543265', name: 'Asha' }]);
    await repo.upsertSavedContacts(tenantId, [{ phone: '919876543265', name: HIDDEN }]);
    expect(await repo.getSavedContactName(tenantId, '919876543265')).toBe('Asha');
  });

  it('is cleared from old contacts and leads, leaving real names', async () => {
    await query('INSERT INTO whatsapp_saved_contacts (tenant_id, phone_key, name) VALUES ($1, $2, $3), ($1, $4, $5)', [tenantId, '9876543265', HIDDEN, '9876543266', 'Asha • Goa']);
    const hidden = await repo.createLeadFromWhatsapp(tenantId, { customerName: HIDDEN, phone: '919876543265' });
    const real = await repo.createLeadFromWhatsapp(tenantId, { customerName: 'Raj 2', phone: '919876543266' });
    await query(fs.readFileSync(new URL('../migrations/048_remove_hidden_number_names.sql', import.meta.url), 'utf8'));
    const { rows: contacts } = await query('SELECT name FROM whatsapp_saved_contacts WHERE tenant_id = $1', [tenantId]);
    expect(contacts.map((c) => c.name)).toEqual(['Asha • Goa']);
    const nameOf = async (id) => (await query('SELECT customer_name FROM leads WHERE id = $1', [id])).rows[0].customer_name;
    expect(await nameOf(hidden.id)).toBe('');
    expect(await nameOf(real.id)).toBe('Raj 2');
  });
});
