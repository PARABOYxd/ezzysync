import { test as base, expect, loginThroughUi } from '../support/fixtures.js';
import { provisionTenant, sql } from '../support/tenant.js';

/** The low-priority bugs from the December 2026 CRM test round. */
// Its own agency (a worker fixture of its own starts a new worker), so the
// exact counts below are not disturbed by other specs.
const test = base.extend({
  ownAgency: [async ({}, use) => { await use(true); }, { scope: 'worker', auto: true }],
});
test.describe.configure({ mode: 'serial' });

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test.describe('Small CRM fixes', () => {
  test.beforeAll(async ({ api }) => {
    for (let i = 0; i < 12; i += 1) {
      const res = await api.post('bookings', {
        data: {
          customerName: `Trip person ${i}`, phone: `98765012${String(i).padStart(2, '0')}`, trip: 'Goa', departure: inDays(10 + i),
          members: 1, pricePerPerson: 1000, travelStatus: 'Booked',
        },
      });
      expect(res.status(), await res.text()).toBeLessThan(300);
    }
  });

  test('dashboard shows the real totals and does not reload when the session check returns', async ({ page }) => {
    let calls = 0;
    page.on('request', (r) => { if (/\/api\/dashboard(\?|$)/.test(r.url())) calls += 1; });
    await page.goto('/dashboard');
    await expect(page.getByText('12 total')).toBeVisible();
    await expect(page.getByText('12 trips')).toBeVisible();
    await expect(page.getByRole('link', { name: 'View All Upcoming Trips (12)' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    // React's development mode runs the first load twice; a real build once.
    expect(calls).toBeLessThanOrEqual(2);
  });

  test('Follow-ups "All" includes upcoming tasks', async ({ page, api }) => {
    const { lead } = await (await api.post('leads', { data: { customerName: 'Later person', phone: '9811122233' } })).json();
    await api.post(`leads/${lead.leadId}/follow-ups`, { data: { note: 'Call next week', activityType: 'call', nextFollowUpDate: inDays(5) } });
    await page.goto('/follow-ups?segment=all');
    await expect(page.locator('tbody tr', { hasText: 'Later person' })).toHaveCount(1);
    await page.goto('/follow-ups?segment=pending');
    await expect(page.getByRole('button', { name: /Upcoming/ }).first()).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'Later person' })).toHaveCount(0);
  });

  test('the Billing and Follow-ups filters have names', async ({ page }) => {
    await page.goto('/billing');
    await expect(page.getByLabel('Trip or destination')).toBeVisible();
    await page.goto('/follow-ups?status=New');
    await expect(page.getByLabel('Follow-up status')).toBeVisible();
  });

  test('Escape closes the chat menu', async ({ page, account }) => {
    await sql(
      `INSERT INTO whatsapp_chats (tenant_id, phone, jid, customer_name, last_message, last_message_timestamp, last_inbound_at, transport)
       VALUES ($1, '919800011122', '919800011122@s.whatsapp.net', 'Menu person', 'hello', now(), now(), 'web')`,
      [account.tenantId]
    );
    await page.goto('/whatsapp-chat');
    await page.getByText('Menu person').first().hover();
    await page.getByRole('button', { name: 'Chat actions', exact: true }).first().click();
    await expect(page.getByText('Pin chat to top')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Pin chat to top')).toHaveCount(0);
  });

  test('a member cannot open Settings and sees no empty menu headings', async ({ browser, account, baseURL }) => {
    const member = await provisionTenant('member');
    await sql(
      `UPDATE users SET tenant_id = $1, role = 'TEAM_MEMBER', permissions = $2 WHERE email = $3`,
      [account.tenantId, JSON.stringify({ leads: { read: true } }), member.email]
    );
    await sql('DELETE FROM tenants WHERE id = $1', [member.tenantId]);
    const page = await browser.newPage({ baseURL, storageState: undefined });
    await page.addInitScript(() => localStorage.setItem('journeyflow_tour_status', 'completed'));
    await loginThroughUi(page, member);
    const nav = page.locator('#tour-sidebar nav');
    await expect(nav.getByRole('heading', { name: 'Main' })).toBeVisible();
    await expect(nav.getByRole('heading', { name: 'Sales' })).toHaveCount(0);
    await expect(nav.getByRole('heading', { name: 'Billing' })).toHaveCount(0);
    await page.goto('/settings');
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.close();
  });
});
