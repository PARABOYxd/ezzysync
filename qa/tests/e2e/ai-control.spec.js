import path from 'path';
import { test, expect, expectToast, unique, uniquePhone } from '../support/fixtures.js';
import { createLead, createWhatsAppChat } from '../support/seed.js';
import { sql } from '../support/tenant.js';

/**
 * AI Control, credit alerts, and what happens when a plan ends - each state is
 * set on the throwaway tenant in the database, then read off the real screen.
 *
 * SHOTS_DIR=/some/dir also saves a picture of every state for a human to look at.
 */
test.describe.configure({ mode: 'default' });

const shot = async (page, name) => {
  if (!process.env.SHOTS_DIR) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(process.env.SHOTS_DIR, `${name}.png`) });
};
const period = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

const setPlan = (id, plan, offset) => sql(`UPDATE tenants SET plan_id = $2, plan_expires_at = now() + $3::interval WHERE id = $1`, [id, plan, offset]);
const setUsed = (id, used) => sql(
  `INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ($1, $2, $3)
   ON CONFLICT (tenant_id, period) DO UPDATE SET used = EXCLUDED.used`, [id, period(), used]);
const setWallet = (id, balance) => sql(
  `INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, $2) ON CONFLICT (tenant_id) DO UPDATE SET balance = EXCLUDED.balance`, [id, balance]);
const setAi = (id, { autopilot = true, autofill = true, chosen = true, notice = false } = {}) => sql(
  `UPDATE settings SET ai_autopilot_enabled = $2, ai_autofill_enabled = $3, ai_notice_pending = $5,
          ai_choice_at = CASE WHEN $4 THEN now() ELSE NULL END WHERE tenant_id = $1`, [id, autopilot, autofill, chosen, notice]);
const aiRow = async (id) => (await sql('SELECT ai_autopilot_enabled ap, ai_autofill_enabled af, ai_choice_at chosen, ai_notice_pending notice FROM settings WHERE tenant_id = $1', [id])).rows[0];

const banner = (page) => page.getByRole('status').filter({ has: page.locator('span.rounded') }).first();
const sw = (scope, name) => scope.getByRole('switch', { name });

test.beforeEach(async ({ page, account }) => {
  // The app keeps the plan for 30 seconds; these tests change it underneath.
  await page.addInitScript(() => Object.keys(localStorage)
    .filter((k) => k.startsWith('ezzy_cache:plan_status')).forEach((k) => localStorage.removeItem(k)));
  await setPlan(account.tenantId, 'GROWTH', '20 days');
  await setUsed(account.tenantId, 0);
  await setWallet(account.tenantId, 0);
  await setAi(account.tenantId);
});

test('AI Control: both switches save, and stay after a reload', async ({ page, account }) => {
  await page.goto('/settings?tab=ai');
  await expect(page.getByRole('heading', { name: 'AI Control' })).toBeVisible();
  await expect(sw(page, 'Autopilot replies')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('5 credits').first()).toBeVisible();
  await shot(page, '01-ai-control-on');

  await sw(page, 'Lead auto-fill').click();
  await expectToast(page, 'Lead auto-fill is OFF.');
  await sw(page, 'Autopilot replies').click();
  await expectToast(page, 'Autopilot replies is OFF.');
  expect(await aiRow(account.tenantId)).toMatchObject({ ap: false, af: false });

  await page.reload();
  await expect(sw(page, 'Autopilot replies')).toHaveAttribute('aria-checked', 'false');
  await expect(sw(page, 'Lead auto-fill')).toHaveAttribute('aria-checked', 'false');
  await shot(page, '02-ai-control-off');
  await sw(page, 'Autopilot replies').click();
  await expectToast(page, 'Autopilot replies is ON.');
  expect(await aiRow(account.tenantId)).toMatchObject({ ap: true, af: false });
});

test('AI Control: who AI answers - new customers and old chats, in one place', async ({ page, account }) => {
  const id = account.tenantId;
  const newRow = async () => (await sql('SELECT ai_autopilot_enabled on_ FROM whatsapp_sessions WHERE tenant_id = $1', [id])).rows[0]?.on_;
  const aiChats = async () => (await sql('SELECT count(*) FILTER (WHERE ai_enabled)::int n FROM whatsapp_chats WHERE tenant_id = $1', [id])).rows[0].n;
  // Never linked a number: this is where the switch used to say saved and forget.
  await sql('DELETE FROM whatsapp_sessions WHERE tenant_id = $1', [id]);
  await createWhatsAppChat(sql, id, { phone: uniquePhone(), name: unique('Old A') });
  await createWhatsAppChat(sql, id, { phone: uniquePhone(), name: unique('Old B') });
  await sql('UPDATE whatsapp_chats SET ai_enabled = FALSE WHERE tenant_id = $1', [id]);

  await page.goto('/settings?tab=ai');
  await expect(page.getByText('WhatsApp is not connected')).toBeVisible();
  await sw(page, 'New customers').click();
  await expectToast(page, 'AI will answer new customers.');
  await page.reload();
  await expect(sw(page, 'New customers')).toHaveAttribute('aria-checked', 'true');
  await sw(page, 'New customers').click();
  await expect(sw(page, 'New customers')).toHaveAttribute('aria-checked', 'false');
  expect(await newRow()).toBe(false);

  // Main switch off greys out both; on again brings new customers with it, not old chats.
  await sw(page, 'Autopilot replies').click();
  await expect(sw(page, 'New customers')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Give all to AI' })).toBeDisabled();
  await shot(page, '23-who-off');
  await sw(page, 'Autopilot replies').click();
  await expect(sw(page, 'New customers')).toHaveAttribute('aria-checked', 'true');
  expect(await aiChats()).toBe(0);
  await shot(page, '24-who-on');

  await page.getByRole('button', { name: 'Give all to AI' }).click();
  await expect(page.getByText('Give all old chats to AI?')).toBeVisible();
  await shot(page, '25-give-all');
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await aiChats()).toBe(0);
  await page.getByRole('button', { name: 'Give all to AI' }).click();
  await page.getByRole('button', { name: 'Give all to AI' }).last().click();
  await expectToast(page, 'given to AI.');
  expect(await aiChats()).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Take all back' }).click();
  await page.getByRole('button', { name: 'Take all back' }).last().click();
  await expectToast(page, 'taken back.');
  expect(await aiChats()).toBe(0);

  // Gone from WhatsApp Configuration, with a way back.
  await page.getByRole('button', { name: 'Connect WhatsApp' }).click();
  await expect(page.getByText('Your WhatsApp setup right now')).toBeVisible();
  await expect(page.getByText('Which chats AI answers')).toHaveCount(0);
  await shot(page, '26-whatsapp-tab');
  await page.getByRole('button', { name: 'AI Control' }).last().click();
  await expect(sw(page, 'New customers')).toBeVisible();
});

test('After buying a plan: asked once, off until answered', async ({ page, account }) => {
  await setAi(account.tenantId, { chosen: false });
  await page.goto('/dashboard');
  const dialog = page.locator('.fixed', { has: page.getByRole('heading', { name: 'Keep AI on?' }) }).last();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('8,000 AI credits every month');
  await shot(page, '03-keep-ai-on');
  await dialog.getByRole('button', { name: 'Close modal' }).click();
  await expect(dialog).toBeHidden();
  await expect(banner(page)).toContainText('It stays off until you choose');
  await shot(page, '04-ai-off-banner');

  await page.reload();
  await expect(banner(page)).toContainText('AI is off');
  await expect(dialog).toBeHidden();
  await banner(page).getByRole('button', { name: 'Choose now' }).click();
  await sw(dialog, 'Lead auto-fill').click();
  await dialog.getByRole('button', { name: 'Save my choice' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('It stays off until you choose')).toHaveCount(0);
  const row = await aiRow(account.tenantId);
  expect(row).toMatchObject({ ap: true, af: false });
  expect(row.chosen).not.toBeNull();
});

test('Existing users see the new-switches notice once', async ({ page, account }) => {
  await setAi(account.tenantId, { notice: true });
  await page.goto('/dashboard');
  await expect(banner(page)).toContainText('New: AI Control');
  await shot(page, '05-notice');
  await banner(page).getByRole('link', { name: 'See AI settings' }).click();
  await expect(page).toHaveURL(/tab=ai/);
  await expect(page.getByText('New: AI Control')).toHaveCount(0);
  await expect.poll(async () => (await aiRow(account.tenantId)).notice).toBe(false);
  await page.goto('/dashboard');
  await expect(page.getByText('New: AI Control')).toHaveCount(0);
});

test('Credit alerts: 80%, wallet in use, finished; top-up offers 2,200 for ₹999', async ({ page, account }) => {
  await setUsed(account.tenantId, 6400);
  await page.goto('/dashboard');
  await expect(banner(page)).toContainText('80% AI credits used');
  await expect(banner(page)).toContainText('1,600 of 8,000');
  await shot(page, '06-alert-80');
  await banner(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByText('80% AI credits used')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading').first()).toBeVisible();
  await expect(page.getByText('80% AI credits used')).toHaveCount(0);

  await setUsed(account.tenantId, 8000);
  await setWallet(account.tenantId, 450);
  await page.reload();
  await expect(banner(page)).toContainText('450 credits left');
  await shot(page, '07-alert-wallet');

  await setWallet(account.tenantId, 0);
  await page.reload();
  await expect(banner(page)).toContainText('AI credits finished');
  await shot(page, '08-alert-empty');
  await banner(page).getByRole('button', { name: 'Top up credits' }).click();
  const dialog = page.locator('.fixed').filter({ hasText: '2,200' }).last();
  await expect(dialog).toContainText('2,200');
  await expect(dialog).toContainText('999');
  await shot(page, '09-top-up');
  await page.goto('/leads');
  await expect(page.getByRole('heading', { name: /leads/i }).first()).toBeVisible();
});

test('Grace: CRM works, AI is paused, renew reminder comes once a day', async ({ page, api, account }) => {
  await setPlan(account.tenantId, 'GROWTH', '-1 day');
  await page.goto('/dashboard');
  const picker = page.getByRole('dialog').first();
  await expect(picker).toBeVisible();
  await shot(page, '10-grace-daily-reminder');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(banner(page)).toContainText('2 days left to renew');
  await shot(page, '11-grace-banner');
  await page.reload();
  await expect(banner(page)).toContainText('AI is paused');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const lead = await createLead(api, { customerName: unique('Grace Lead') });
  expect(lead.leadId).toBeTruthy();
  const ai = await api.post('quotations/ai-itinerary', { data: { tripName: 'Goa', days: 3 } });
  expect(ai.ok()).toBe(false);
  await page.goto('/settings?tab=ai');
  await expect(page.getByText('AI is paused because your plan has ended')).toBeVisible();
  await expect(sw(page, 'Autopilot replies')).toBeDisabled();
  await shot(page, '12-grace-ai-control');
});

test('View-only: everything opens, nothing can be changed, renewing restores it', async ({ page, api, account }) => {
  const lead = await createLead(api, { customerName: unique('Kept Lead') });
  await setWallet(account.tenantId, 300);
  await setPlan(account.tenantId, 'GROWTH', '-4 days');

  for (const p of ['dashboard', 'leads', 'pipeline', 'bookings', 'follow-ups', 'customers', 'quotations', 'invoices', 'whatsapp-chat', 'billing', 'expenses', 'tour-batches', 'hotels', 'team', 'settings', 'profile']) {
    await page.goto(`/${p}`);
    await expect(banner(page), p).toContainText('View only');
    await expect(page, p).toHaveURL(new RegExp(p));
    if (['leads', 'profile'].includes(p)) await shot(page, `13-view-only-${p}`);
  }
  expect((await api.get('leads')).status()).toBe(200);
  for (const url of ['leads/export/csv', 'bookings/export/csv']) expect((await api.get(url)).status(), url).toBe(200);
  for (const [method, url, data] of [
    ['post', 'leads', { customerName: 'x', phone: uniquePhone() }],
    ['put', `leads/${lead.leadId}`, { customerName: 'changed' }],
    ['delete', `leads/${lead.leadId}`, undefined],
    ['post', 'bookings', { customerName: 'x' }],
    ['post', 'expenses', { title: 'x', amount: 1 }],
    ['put', 'ai-control', { autopilot: false }],
  ]) {
    const res = await api[method](url, { data });
    expect(res.status(), `${method} ${url}`).toBe(403);
    expect((await res.json()).readOnly, `${method} ${url}`).toBe(true);
  }

  // Trying to change something on screen explains why, and offers the plans.
  await page.goto('/leads');
  const stage = page.getByRole('row', { name: /Kept Lead/ }).locator('select').first();
  await stage.selectOption('Contacted');
  await expect(page.getByText('Your subscription has ended')).toBeVisible();
  await shot(page, '23-view-only-edit-refused');
  await page.reload();
  await expect(stage).toHaveValue('New');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await download;

  await page.goto('/leads');
  await banner(page).getByRole('button', { name: 'Renew plan' }).click();
  await expect(page.getByRole('dialog').first()).toContainText('Growth');
  await shot(page, '14-renew-picker');

  await setPlan(account.tenantId, 'GROWTH', '30 days');
  await page.goto('/leads');
  await expect(page.getByText('View only')).toHaveCount(0);
  const edited = await api.put(`leads/${lead.leadId}`, { data: { customerName: 'Kept Lead Renewed' } });
  expect(edited.status(), await edited.text()).toBe(200);
  expect((await edited.json()).lead.customerName).toBe('Kept Lead Renewed');
  expect((await sql('SELECT balance FROM ai_wallets WHERE tenant_id = $1', [account.tenantId])).rows[0].balance).toBe(300);
});

test('Chat shows whether AI will answer', async ({ page, account }) => {
  const name = unique('AI Chat');
  const { chatId } = await createWhatsAppChat(sql, account.tenantId, { phone: uniquePhone(), name });
  await page.goto('/whatsapp-chat');
  await page.locator('[role="button"]:has(h4)', { hasText: name }).click();
  await expect(page.getByText('Autopilot:').first()).toBeVisible();
  await shot(page, '15-chat-autopilot-on');
  await sql(`UPDATE whatsapp_chats SET ai_enabled = TRUE WHERE id = $1`, [chatId]);
  await setAi(account.tenantId, { autopilot: false });
  await page.reload();
  await page.locator('[role="button"]:has(h4)', { hasText: name }).click();
  await expect(page.getByText('AI is off').first()).toBeVisible();
  await shot(page, '16-chat-autopilot-off');
});

test('AI buttons say what they cost', async ({ page }) => {
  await page.goto('/quotations');
  await page.getByRole('button', { name: /new quotation|create quotation/i }).first().click();
  await page.getByRole('button', { name: 'Use AI' }).click();
  await expect(page.getByText('· 5 credits').first()).toBeVisible();
  await page.getByText('· 5 credits').first().scrollIntoViewIfNeeded();
  await shot(page, '17-quotation-cost');
});

test('Phone and dark theme', async ({ page, account }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings?tab=ai');
  await expect(page.getByRole('heading', { name: 'AI Control' })).toBeVisible();
  await shot(page, '18-mobile-ai-control');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await shot(page, '19-mobile-dark');
  await setUsed(account.tenantId, 8000);
  await page.goto('/dashboard');
  await expect(banner(page)).toContainText('AI credits finished');
  await shot(page, '20-mobile-empty');
  await setAi(account.tenantId, { chosen: false });
  await page.reload();
  await expect(page.locator('.fixed', { has: page.getByRole('heading', { name: 'Keep AI on?' }) }).last()).toBeVisible();
  await shot(page, '21-mobile-choice');
  await page.setViewportSize({ width: 1440, height: 900 });
  await setUsed(account.tenantId, 0);
  await setAi(account.tenantId);
  await page.goto('/settings?tab=ai');
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect(page.getByRole('heading', { name: 'AI Control' })).toBeVisible();
  await shot(page, '22-dark-ai-control');
});
