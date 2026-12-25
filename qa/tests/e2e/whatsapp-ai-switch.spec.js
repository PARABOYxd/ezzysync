import { test, expect, unique, uniquePhone } from '../support/fixtures.js';
import { createWhatsAppChat } from '../support/seed.js';
import { sql } from '../support/tenant.js';

/** Moving one chat between AI and a person. */
test.describe.configure({ mode: 'default' });

const aiButton = (page) => page.getByRole('button', { name: 'Human Mode' });

test.beforeEach(async ({ page, account }) => {
  await page.route('**/api/whatsapp-web/status', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'connected', phoneNumber: '919999999999' }) }));
  const { chatId } = await createWhatsAppChat(sql, account.tenantId, { phone: uniquePhone(), name: unique('Switch Customer') });
  await sql('UPDATE whatsapp_chats SET ai_enabled = FALSE WHERE id = $1', [chatId]);
  await page.goto('/whatsapp-chat');
  await page.getByText(/Switch Customer/).first().click();
  await expect(aiButton(page)).toBeVisible();
});

test('a lost answer is not shown as a failure when the switch was saved', async ({ page }) => {
  await page.route('**/toggle-ai', async (route) => { await route.fetch(); await route.abort('timedout'); });
  await aiButton(page).click();
  await expect(page.getByText('AI is on for this chat.')).toBeVisible();
  await expect(page.getByText(/Could not change the AI setting/)).toBeHidden();
  await expect(aiButton(page)).toBeHidden();
});

test('a slow reply says the AI is still writing', async ({ page }) => {
  await page.route('**/toggle-ai', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), catchUp: { sent: false, reason: 'in_progress' } } });
  });
  await aiButton(page).click();
  await expect(page.getByText(/is writing a reply now/)).toBeVisible();
});

test('a refusal shows the reason from the server', async ({ page }) => {
  await page.route('**/toggle-ai', (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'Your plan has ended. Renew to use AI.' }) }));
  await aiButton(page).click();
  await expect(page.getByText('Your plan has ended. Renew to use AI.')).toBeVisible();
  await expect(aiButton(page)).toBeVisible();
});
