import path from 'path';
import { test, expect, unique } from '../support/fixtures.js';
import { sql } from '../support/tenant.js';

/** Uploading a brochure: "Read with AI" or "Only keep the PDF", and what the agency is told about each. */
test.describe.configure({ mode: 'default' });

const shot = async (page, name) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: path.join(process.env.SHOTS_DIR, `${name}.png`) });
};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
// The shared confirm box carries no dialog role, so it is found by its text.
const warningBox = (page) => page.locator('div.max-w-sm').filter({ hasText: 'Some details are empty' });
const form = (page, name = 'Create Itinerary') => page.getByRole('dialog', { name });

async function openUpload(page) {
  // No real storage in tests: the upload answers, the form behaves as usual.
  await page.route('**/api/upload**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'http://localhost:5001/uploads/test.pdf' }) }));
  await page.goto('/quotations');
  await page.getByRole('button', { name: /Create Quotation/ }).click();
  await form(page).getByRole('button', { name: 'Upload PDF' }).click();
}
const upload = (page, name) => form(page).locator('input[type=file][accept="application/pdf"]').setInputFiles({ name, mimeType: 'application/pdf', buffer: PDF });

test('only keeping the PDF spends no AI and says what AI cannot answer', async ({ page, account }) => {
  const trip = unique('Harshil').replace(/[_-]+/g, ' '); // as the file name becomes the trip name
  let aiCalls = 0;
  await page.route('**/api/ai/parse-itinerary', (r) => { aiCalls += 1; return r.abort(); });
  await openUpload(page);
  await expect(form(page).getByRole('radio', { name: /Read with AI/ })).toBeChecked();
  await form(page).getByRole('radio', { name: /Only keep the PDF/ }).check();
  await shot(page, 'pdf-choice');
  await upload(page, `${trip}.pdf`);
  await expect(form(page).getByRole('status').filter({ hasText: 'AI cannot answer customers about' })).toContainText('price, departure days, pickup cities and day plan');
  await shot(page, 'pdf-only-note');
  expect(aiCalls).toBe(0);

  await form(page).getByRole('button', { name: 'Create Itinerary' }).click();
  const warning = warningBox(page);
  await expect(warning).toContainText('price, departure days, pickup cities and day plan');
  await shot(page, 'pdf-only-warning');
  await warning.getByRole('button', { name: 'Go back and fill' }).click();
  await form(page).getByLabel('Package Price (₹)').fill('6500');
  await form(page).getByRole('button', { name: 'Fri', exact: true }).click();
  await form(page).getByRole('button', { name: 'Create Itinerary' }).click();
  await expect(warning).toContainText('Empty: pickup cities and day plan.');
  await warning.getByRole('button', { name: 'Save anyway' }).click();

  await expect(page.getByText('AI details missing: pickup cities and day plan')).toBeVisible();
  await shot(page, 'pdf-only-list');
  const { rows } = await sql('SELECT departure_days, price_quote FROM quotations WHERE tenant_id = $1 AND trip_name = $2', [account.tenantId, trip]);
  expect(rows[0].departure_days).toEqual(['Fri']);
  expect(Number(rows[0].price_quote)).toBe(6500);
});

test('editing a PDF without departure days does not turn it into a daily trip', async ({ page, account }) => {
  const trip = unique('Spiti');
  await sql(`INSERT INTO quotations (tenant_id, quotation_id, customer_name, email, phone, trip_name, brochure_pdf_url, brochure_pdf_name, share_preference)
             VALUES ($1, $2, 'Catalog', '', '', $3, 'http://localhost:5001/uploads/s.pdf', 's.pdf', 'uploaded_pdf')`, [account.tenantId, unique('Q'), trip]);
  await page.goto('/quotations');
  await page.getByRole('button', { name: `Edit ${trip}` }).click();
  await form(page, 'Edit Itinerary').getByRole('button', { name: 'Update Itinerary' }).click();
  await warningBox(page).getByRole('button', { name: 'Save anyway' }).click();
  await expect(page.getByText('Itinerary updated successfully.')).toBeVisible();
  const { rows } = await sql('SELECT departure_days FROM quotations WHERE tenant_id = $1 AND trip_name = $2', [account.tenantId, trip]);
  expect(rows[0].departure_days).toEqual([]);
});

test('reading with AI fills the form and saves without a warning', async ({ page }) => {
  await page.route('**/api/ai/parse-itinerary', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    quotationPlan: { tripName: 'Harshil Read', estimatedPrice: 6500, itineraryDays: [{ day: 1, title: 'Drive to Harshil', description: 'Morning start' }], departureDays: ['Fri'], pickupOptions: [{ location: 'Delhi', price: 6500 }], highlights: [], inclusions: [], exclusions: [], tripTypes: ['group'] },
  }) }));
  await openUpload(page);
  await upload(page, 'h.pdf');
  await expect(form(page).getByLabel('Package Price (₹)')).toHaveValue('6500');
  await expect(form(page).getByText('AI cannot answer customers about')).toHaveCount(0);
  await form(page).getByRole('button', { name: 'Create Itinerary' }).click();
  await expect(page.getByText('Itinerary created successfully.')).toBeVisible();
});
