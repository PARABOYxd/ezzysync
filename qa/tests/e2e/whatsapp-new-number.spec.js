import { test, expect, unique, uniquePhone } from '../support/fixtures.js';
import { createWhatsAppChat } from '../support/seed.js';
import { sql } from '../support/tenant.js';

/** Searching a number that has no chat yet, and starting one with it. */
test.describe.configure({ mode: 'default' });

const search = (page) => page.getByRole('searchbox', { name: 'Search chats' });
const startNew = (page, phone) => page.getByRole('button', { name: `Start New Chat with ${phone}` });
/** The list reloads itself every 10 seconds; wait past one reload. */
const waitForAutoRefresh = (page) => page.waitForTimeout(11_500);

test.beforeEach(async ({ page, account }) => {
  await page.route('**/api/whatsapp-web/status', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'connected', phoneNumber: '919999999999' }) }));
  await createWhatsAppChat(sql, account.tenantId, { phone: uniquePhone(), name: unique('Old Customer') });
});

test('a searched new number stays while the list refreshes itself', async ({ page }) => {
  const phone = uniquePhone();
  await page.goto('/whatsapp-chat');
  await search(page).fill(phone);
  await expect(startNew(page, phone)).toBeVisible();
  await waitForAutoRefresh(page);
  await expect(search(page)).toHaveValue(phone);
  await expect(startNew(page, phone)).toBeVisible();
});

test('starting the chat opens the new number and it stays open', async ({ page }) => {
  const phone = uniquePhone();
  await page.goto('/whatsapp-chat');
  await page.getByText(/Old Customer/).first().click();
  await search(page).fill(phone);
  await startNew(page, phone).click();
  await page.getByRole('button', { name: 'Start Chat', exact: true }).click();
  // The new number is on screen before anything is typed; the old chat has a box too.
  await expect(page.getByRole('heading', { name: 'Start New Chat' })).toBeHidden();
  await expect(page.getByText(new RegExp(phone)).first()).toBeVisible();
  const box = page.getByPlaceholder(/message/i).last();
  await box.fill('Hello, about your trip');
  await expect(search(page)).toHaveValue('');
  await expect(page.getByText(/Old Customer/).first()).toBeVisible();
  await waitForAutoRefresh(page);
  await expect(page.getByText(new RegExp(phone)).first()).toBeVisible();
  await expect(box).toHaveValue('Hello, about your trip');
});
