import { test as base, expect, drawer } from '../support/fixtures.js';
import { sql } from '../support/tenant.js';

/**
 * An agency with 5,000 leads. The Follow-ups page used to look at the newest
 * 100 only, so everyone older silently dropped off the to-do list, and the
 * Kanban board and Lead Pool button downloaded every lead on each load.
 */
// A worker fixture of its own makes Playwright start a new worker, so this file
// gets a separate agency and the 5,000 leads never leak into other specs.
const test = base.extend({
  ownAgency: [async ({}, use) => { await use(true); }, { scope: 'worker', auto: true }],
});

test.describe.configure({ mode: 'serial' });

test.describe('Large agency', () => {
  test.beforeAll(async ({ account }) => {
    await sql(
      `INSERT INTO leads (tenant_id, lead_id, customer_name, phone, stage, assigned_to, created_at, updated_at)
       SELECT $1, 'BIG-' || g, 'Big customer ' || g, '98' || lpad(g::text, 8, '0'),
              CASE WHEN g % 5 = 0 THEN 'Qualified' ELSE 'New' END, '',
              now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval
       FROM generate_series(1, 5000) g`,
      [account.tenantId]
    );
  });

  const column = (page, stage) => page.locator(`#stage-${stage}`);

  test('Follow-ups lists every open lead, and finds the oldest', async ({ page }) => {
    await page.goto('/follow-ups');
    await expect(page.getByText(/\b5,?000\b/).first()).toBeVisible();
    await expect(page.locator('tbody tr').first()).toContainText('Big customer');
    await page.goto('/follow-ups?search=98' + '5000'.padStart(8, '0'));
    await expect(page.locator('tbody tr', { hasText: 'Big customer 5000' })).toBeVisible();
  });

  test('Lead Pool button shows the exact count and the drawer opens on the newest', async ({ page }) => {
    const poolLists = [];
    page.on('request', (r) => { if (/\/leads\/pool$/.test(r.url())) poolLists.push(r.url()); });
    await page.goto('/dashboard');
    const button = page.getByRole('button', { name: /Pool/ });
    await expect(button).toContainText('5000');
    expect(poolLists).toEqual([]);
    await button.click();
    await expect(page.getByText('Showing the newest 200 of 5000', { exact: false })).toBeVisible();
  });

  test('Pipeline shows true counts, loads more and searches every lead', async ({ page }) => {
    await page.goto('/pipeline');
    const fresh = column(page, 'New');
    await expect(fresh.getByRole('button', { name: 'Load more New leads' })).toHaveText('Load more (50 of 4000)');
    await fresh.getByRole('button', { name: 'Load more New leads' }).click();
    await expect(fresh.getByRole('button', { name: 'Load more New leads' })).toHaveText('Load more (100 of 4000)');
    await page.getByPlaceholder('Search name, phone…').fill('BIG-4999');
    await expect(page.getByText('Big customer 4999')).toBeVisible();
    await expect(fresh.getByRole('button', { name: 'Load more New leads' })).toHaveCount(0);
  });

  for (const board of ['/pipeline', '/leads']) {
    test(`moving a card on ${board} saves it and corrects both counts`, async ({ page, account }) => {
      const stageOf = async (id) => (await sql('SELECT stage FROM leads WHERE tenant_id = $1 AND lead_id = $2', [account.tenantId, id])).rows[0].stage;
      const id = board === '/leads' ? 'BIG-2' : 'BIG-1';
      await page.addInitScript(() => localStorage.setItem('leads_view_mode', 'pipeline'));
      await page.goto(board);
      const card = page.locator(`[data-rfd-drag-handle-draggable-id="${id}"]`);
      await card.focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(500);
      await page.keyboard.press('Space');
      await expect.poll(() => stageOf(id)).toBe('Contacted');
      const contacted = page.locator('[data-rfd-droppable-id="Contacted"]');
      await expect(contacted.locator(`[data-rfd-draggable-id="${id}"]`)).toBeVisible();
      const left = board === '/leads' ? 3998 : 3999;
      await expect(page.getByRole('button', { name: 'Load more New leads' })).toContainText(`of ${left}`);
      await page.reload();
      await expect(page.getByRole('button', { name: 'Load more New leads' })).toContainText(`of ${left}`);
    });
  }

  test('an error message does not cover the Save button', async ({ page }) => {
    await page.goto('/leads');
    await page.getByRole('button', { name: 'Add Lead' }).click();
    const form = drawer(page, 'Create New Lead');
    const phone = form.getByLabel('Contact Number');
    await phone.fill('-------');
    const save = form.getByRole('button', { name: 'Create Lead' });
    await save.click();
    await expect(form.getByText('A valid phone number is required.')).toBeVisible();
    expect((await sql(`SELECT 1 FROM leads WHERE phone LIKE '%-------%'`)).rows).toHaveLength(0);

    // Make saving fail, so a real error toast is on screen.
    await page.route('**/api/leads', (r) => (r.request().method() === 'POST'
      ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"QA failure"}' }) : r.continue()));
    await phone.fill('9876501234');
    await save.click();
    const toast = page.getByRole('status').first();
    await expect(toast).toBeVisible();
    const [a, b] = [await toast.boundingBox(), await save.boundingBox()];
    const overlaps = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(overlaps).toBe(false);
    await save.click({ timeout: 3000 });
  });
});
