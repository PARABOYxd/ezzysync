import { test, expect, API_URL } from '../support/fixtures.js';
import { provisionTenant, destroyTenant, sql } from '../support/tenant.js';

/** A trial has a stored end date; extending it from the admin portal must really give the agency more days. */
test('admin extends a trial, by button and by typing the days', async ({ page, account }) => {
  const agency = await provisionTenant('trial');
  try {
    await sql(`UPDATE users SET is_super_admin = TRUE WHERE tenant_id = $1`, [account.tenantId]);
    await sql(`UPDATE tenants SET plan_id = 'FREE', plan_expires_at = now() + interval '5 days' WHERE id = $1`, [agency.tenantId]);
    const daysLeft = async () => {
      const { rows } = await sql(`SELECT (EXTRACT(EPOCH FROM plan_expires_at - now()) / 86400)::float AS d, trial_extended_days AS bonus FROM tenants WHERE id = $1`, [agency.tenantId]);
      return rows[0];
    };
    const login = await page.request.post(`${API_URL}/auth/login`, { data: { email: account.email, password: account.password } });
    const session = await login.json();
    await page.addInitScript((s) => {
      localStorage.setItem('hf_token', s.token);
      localStorage.setItem('hf_user', JSON.stringify(s.user));
    }, session);

    const open = async () => {
      await page.goto('/admin');
      await page.getByPlaceholder(/search/i).first().fill(agency.email);
      const row = page.getByRole('row').filter({ hasText: agency.email });
      await row.getByTitle('Extend Trial / Change Plan / Pause').click();
      await expect(page.getByText('Manage Plan & Subscription')).toBeVisible();
    };
    const save = async () => {
      const done = page.waitForResponse((r) => r.request().method() !== 'GET' && r.url().includes(agency.tenantId));
      await page.getByRole('button', { name: /save|update/i }).last().click();
      expect((await done).status()).toBe(200);
    };

    await open();
    await page.getByRole('button', { name: /\+\s*7/ }).click();
    await save();
    let now = await daysLeft();
    expect(now.bonus).toBe(7);
    expect(now.d).toBeGreaterThan(10.9);

    await open();
    await page.locator('div', { hasText: /bonus days/i }).last().locator('input[type="number"]').fill('17');
    await save();
    now = await daysLeft();
    expect(now.bonus).toBe(17);
    expect(now.d).toBeGreaterThan(20.9);
  } finally {
    await sql(`UPDATE users SET is_super_admin = FALSE WHERE tenant_id = $1`, [account.tenantId]);
    await destroyTenant(agency.tenantId);
  }
});
