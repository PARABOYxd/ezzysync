#!/usr/bin/env node
/**
 * Standalone CLI utility to inspect and merge duplicate customer records
 * (by canonical phone or shared email) and normalize legacy phone formats.
 *
 * Usage:
 *   node scripts/mergeDuplicateCustomers.js --dry-run
 *   node scripts/mergeDuplicateCustomers.js --apply
 *   node scripts/mergeDuplicateCustomers.js --apply --merge-email
 *   node scripts/mergeDuplicateCustomers.js --apply --tenant=<tenant_uuid>
 */
require('dotenv').config();
const { query, pool } = require('../config/db');
const customerRepository = require('../repositories/customerRepository');
const { canonicalPhone, phoneLast10 } = require('../utils/sqlSearch');

function parseArgs(argv) {
  const args = { dryRun: true, mergeEmail: false, tenantId: null };
  for (const a of argv) {
    if (a === '--apply') args.dryRun = false;
    if (a === '--dry-run') args.dryRun = true;
    if (a === '--merge-email') args.mergeEmail = true;
    if (a.startsWith('--tenant=')) args.tenantId = a.slice('--tenant='.length).trim() || null;
  }
  return args;
}

function pickPrimary(members) {
  return [...members].sort((a, b) => {
    const aCanon = a.phone === canonicalPhone(a.phone) ? 1 : 0;
    const bCanon = b.phone === canonicalPhone(b.phone) ? 1 : 0;
    if (bCanon !== aCanon) return bCanon - aCanon;
    const aTotal = (a.bookings_count || 0) * 3 + (a.leads_count || 0) + (a.quotations_count || 0);
    const bTotal = (b.bookings_count || 0) * 3 + (b.leads_count || 0) + (b.quotations_count || 0);
    if (bTotal !== aTotal) return bTotal - aTotal;
    return new Date(b.last_activity_at || 0) - new Date(a.last_activity_at || 0);
  })[0];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { rows: tenants } = opts.tenantId
    ? await query(`SELECT id, company_name FROM tenants WHERE id = $1`, [opts.tenantId])
    : await query(`SELECT id, company_name FROM tenants ORDER BY created_at ASC`);

  console.log(`[mergeDuplicateCustomers] Mode: ${opts.dryRun ? 'DRY RUN' : 'APPLY'} | Merge email groups: ${opts.mergeEmail} | Tenants: ${tenants.length}`);

  for (const t of tenants) {
    const groups = await customerRepository.listDuplicateGroups(t.id);
    if (groups.length === 0) continue;

    console.log(`\nTenant ${t.company_name || t.id} (${t.id}): ${groups.length} duplicate group(s)`);
    for (const g of groups) {
      const phones = new Set(g.customers.map((c) => phoneLast10(c.phone)).filter(Boolean));
      const samePhoneOnly = phones.size <= 1;
      const primary = pickPrimary(g.customers);
      const dups = g.customers.filter((c) => c.id !== primary.id);

      console.log(`  - Group [${g.reason}] -> keep ${primary.name || 'Unnamed'} (${primary.phone}, ${primary.email || 'no email'}) | merge ${dups.length} record(s)`);
      if (opts.dryRun) continue;
      if (!samePhoneOnly && !opts.mergeEmail) {
        console.log('    Skipped cross-phone email duplicate (pass --merge-email to merge these automatically).');
        continue;
      }

      const res = await customerRepository.mergeCustomers(t.id, {
        primaryId: primary.id,
        duplicateIds: dups.map((d) => d.id),
        preferredPhone: primary.phone,
      });
      console.log(`    Merged ${res.mergedCount} customer(s); re-linked bookings=${res.movedCounts.bookings}, leads=${res.movedCounts.leads}, quotations=${res.movedCounts.quotations}`);
    }
  }
}

main()
  .catch((err) => {
    console.error('[mergeDuplicateCustomers] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
