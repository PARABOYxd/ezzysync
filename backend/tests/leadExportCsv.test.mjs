import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const leadService = appRequire('../services/leadService');
const { csvCell, buildCsv } = appRequire('../utils/csv');
const { createTenant, resetTenantData } = helpers;

describe('Leads CSV export (filtered & unfiltered, no pagination limit)', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  it('exports all leads when unfiltered, ignoring pagination sizes', async () => {
    for (let i = 1; i <= 14; i += 1) {
      await leadService.createLead(
        tenant.tenantId,
        {
          customerName: `Traveller ${i}`,
          phone: `98765010${String(i).padStart(2, '0')}`,
          interest: i % 2 === 0 ? 'Manali' : '',
          departureDate: i % 3 === 0 ? '2027-02-15' : '',
          stage: i <= 5 ? 'New' : 'Qualified',
          assignedTo: i <= 7 ? 'Payal' : 'Amit',
        },
        'admin@test.com'
      );
    }

    // Even if page/limit were supplied in the query, export returns every row.
    const all = await leadService.listLeadsForExport(tenant.tenantId, { page: 2, limit: 5 });
    expect(all).toHaveLength(14);

    // Stage filter
    const onlyNew = await leadService.listLeadsForExport(tenant.tenantId, { stage: 'New' });
    expect(onlyNew).toHaveLength(5);

    // Combined filters: missingTrip + assignedTo
    const missingTripPayal = await leadService.listLeadsForExport(tenant.tenantId, {
      missingTrip: '1',
      assignedTo: 'Payal',
    });
    expect(missingTripPayal.every((l) => !l.interest && l.assignedTo === 'Payal')).toBe(true);
    expect(missingTripPayal).toHaveLength(4); // i = 1, 3, 5, 7

    // Combined missingTrip + missingDate matches OR semantics same as listLeadsPaged
    const missingAny = await leadService.listLeadsForExport(tenant.tenantId, {
      missingTrip: '1',
      missingDate: '1',
    });
    expect(missingAny.every((l) => !l.interest || !l.departureDate)).toBe(true);
  });

  it('neutralizes spreadsheet formula prefixes while keeping numbers intact', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(csvCell('+919876543210')).toBe('"\'+919876543210"');
    expect(csvCell(5)).toBe('"5"');
    const csv = buildCsv(['Name', 'Travelers'], [['=CMD()', 2]], { bom: true });
    expect(csv.startsWith('\uFEFF"Name","Travelers"\n"\'=CMD()","2"')).toBe(true);
  });
});
