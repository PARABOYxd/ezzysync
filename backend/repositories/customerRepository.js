const { query, pool } = require('../config/db');
const { buildTokenPredicate, canonicalPhone, phoneLast10 } = require('../utils/sqlSearch');

/**
 * Creates or refreshes the customer rollup row for a given phone number
 * within a tenant. (tenant_id, phone) is the natural key - phone is the
 * one field every booking/lead/quotation always has, unlike email/name.
 */
async function upsertByPhone(tenantId, { name, email, phone }) {
  const normalizedPhone = canonicalPhone(phone);
  const { rows } = await query(
    `INSERT INTO customers (tenant_id, name, email, phone)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, phone) DO UPDATE SET
       name = COALESCE(NULLIF(EXCLUDED.name, ''), customers.name),
       email = COALESCE(NULLIF(EXCLUDED.email, ''), customers.email),
       last_activity_at = now()
     RETURNING *`,
    [tenantId, name || '', email || '', normalizedPhone]
  );
  return rows[0];
}

/** Matches on canonical phone or last 10 digits so a typed number without
 * a country code still matches a stored canonical one (or vice versa). */
async function findByPhone(tenantId, phone) {
  const canonical = canonicalPhone(phone);
  const last10 = phoneLast10(phone);
  if (!canonical) return null;
  const { rows } = await query(
    `SELECT * FROM customers
     WHERE tenant_id = $1
       AND (
         phone = $2
         OR ($3 <> '' AND length($3) >= 7 AND RIGHT(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $3)
       )
     ORDER BY (phone = $2) DESC, last_activity_at DESC
     LIMIT 1`,
    [tenantId, canonical, last10]
  );
  return rows[0];
}

/**
 * The same upsert for a whole batch, for the spreadsheet lead import.
 *
 * Two rows of one file can carry the same phone with different spellings of
 * the name; Postgres rejects a multi-row upsert that hits the same conflict
 * target twice, so the batch is de-duplicated on canonical phone first.
 *
 * @returns {Promise<Object>} phone (as supplied & canonical) -> customer id
 */
async function bulkUpsertByPhone(tenantId, contacts) {
  const byPhone = new Map();
  for (const c of contacts) {
    const normalized = canonicalPhone(c.phone);
    if (normalized && !byPhone.has(normalized)) {
      byPhone.set(normalized, { ...c, normalizedPhone: normalized });
    }
  }
  if (byPhone.size === 0) return {};

  const list = [...byPhone.values()];
  const values = [tenantId];
  const placeholders = list.map((c) => {
    values.push(c.customerName || c.name || '', c.email || '', c.normalizedPhone);
    return `($1, $${values.length - 2}, $${values.length - 1}, $${values.length})`;
  });

  const { rows } = await query(
    `INSERT INTO customers (tenant_id, name, email, phone)
     VALUES ${placeholders.join(',')}
     ON CONFLICT (tenant_id, phone) DO UPDATE SET
       name = COALESCE(NULLIF(EXCLUDED.name, ''), customers.name),
       email = COALESCE(NULLIF(EXCLUDED.email, ''), customers.email),
       last_activity_at = now()
     RETURNING id, phone`,
    values
  );

  return Object.fromEntries(rows.map((r) => [r.phone, r.id]));
}

async function getCustomerById(tenantId, customerId) {
  const { rows } = await query(
    `SELECT * FROM customers WHERE tenant_id = $1 AND id = $2`,
    [tenantId, customerId]
  );
  return rows[0];
}

async function listCustomersPaged({ tenantId, page = 1, limit = 10, search = '' }) {
  const values = [tenantId];
  let whereSql = 'tenant_id = $1';
  let paramIndex = 2;

  if (search && search.trim()) {
    const tokens = search.trim().split(/\s+/).filter(Boolean);
    const searchTarget = "CONCAT_WS(' ', name, email, phone)";
    const searchConditions = tokens.map((token) =>
      buildTokenPredicate({
        token,
        searchTarget,
        phoneExpr: 'phone',
        values,
        nextParamIndex: () => paramIndex++,
      })
    );
    whereSql += ` AND (${searchConditions.join(' AND ')})`;
  }

  const countRes = await query(`SELECT COUNT(*)::int as count FROM customers WHERE ${whereSql}`, values);
  const totalCount = countRes.rows[0]?.count || 0;

  const offset = Math.max((page - 1) * limit, 0);
  values.push(Number(limit));
  const limitIndex = paramIndex++;
  values.push(Number(offset));
  const offsetIndex = paramIndex++;

  const { rows } = await query(
    `SELECT * FROM customers WHERE ${whereSql} ORDER BY last_activity_at DESC LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
    values
  );

  return { customers: rows, totalCount };
}

/** Everything tied to one customer, for the unified profile view. `phone` is
 * needed separately because whatsapp_chats has no customer_id column - it
 * matches via canonical phone or last-10-digit phone_key. */
async function getCustomerHistory(tenantId, customerId, phone) {
  const last10 = phoneLast10(phone);
  const [bookings, quotations, leads, followUps, media] = await Promise.all([
    query(`SELECT * FROM bookings WHERE tenant_id = $1 AND customer_id = $2 AND deleted = FALSE ORDER BY booking_timestamp DESC`, [tenantId, customerId]),
    query(`SELECT * FROM quotations WHERE tenant_id = $1 AND customer_id = $2 ORDER BY created_at DESC`, [tenantId, customerId]),
    query(`SELECT * FROM leads WHERE tenant_id = $1 AND customer_id = $2 AND deleted = FALSE ORDER BY created_at DESC`, [tenantId, customerId]),
    query(
      `SELECT f.* FROM follow_up_logs f
       LEFT JOIN bookings b ON f.booking_id = b.id
       LEFT JOIN leads l ON f.lead_id = l.id
       WHERE f.tenant_id = $1 AND (b.customer_id = $2 OR l.customer_id = $2)
       ORDER BY f.created_at DESC`,
      [tenantId, customerId]
    ),
    phone
      ? query(
          `SELECT m.id, m.message_type, m.media_url, m.message_timestamp
           FROM whatsapp_messages m
           JOIN whatsapp_chats c ON m.chat_id = c.id
           WHERE c.tenant_id = $1
             AND (
               c.phone = $2
               OR ($3 <> '' AND length($3) >= 7 AND (c.phone_key = $3 OR RIGHT(regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g'), 10) = $3))
             )
             AND m.media_url IS NOT NULL
           ORDER BY m.message_timestamp DESC
           LIMIT 50`,
          [tenantId, phone, last10]
        )
      : Promise.resolve({ rows: [] }),
  ]);

  return {
    bookings: bookings.rows,
    quotations: quotations.rows,
    leads: leads.rows,
    followUps: followUps.rows,
    media: media.rows,
  };
}

/**
 * Detects duplicate customer groups within a tenant (by canonical/last-10 phone
 * or non-empty lowercased email) and attaches booking/lead/quotation counts.
 */
async function listDuplicateGroups(tenantId) {
  const { rows } = await query(
    `SELECT c.*,
       (SELECT COUNT(*)::int FROM bookings b WHERE b.tenant_id = c.tenant_id AND b.customer_id = c.id AND b.deleted = FALSE) AS bookings_count,
       (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = c.tenant_id AND l.customer_id = c.id AND l.deleted = FALSE) AS leads_count,
       (SELECT COUNT(*)::int FROM quotations q WHERE q.tenant_id = c.tenant_id AND q.customer_id = c.id) AS quotations_count
     FROM customers c
     WHERE c.tenant_id = $1
     ORDER BY c.last_activity_at DESC, c.first_seen_at ASC`,
    [tenantId]
  );
  if (rows.length < 2) return [];

  const parent = rows.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byPhone = new Map();
  const byEmail = new Map();
  const groupReasons = new Map();

  rows.forEach((r, idx) => {
    const pKey = phoneLast10(r.phone);
    if (pKey && pKey.length >= 7) {
      if (byPhone.has(pKey)) {
        union(byPhone.get(pKey), idx);
        groupReasons.set(find(idx), 'Same phone number');
      } else {
        byPhone.set(pKey, idx);
      }
    }
    const eKey = String(r.email || '').trim().toLowerCase();
    if (eKey) {
      if (byEmail.has(eKey)) {
        union(byEmail.get(eKey), idx);
        const root = find(idx);
        const existingReason = groupReasons.get(root);
        groupReasons.set(root, existingReason ? 'Same phone & email' : `Same email (${eKey})`);
      } else {
        byEmail.set(eKey, idx);
      }
    }
  });

  const clusters = new Map();
  rows.forEach((r, idx) => {
    const root = find(idx);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(r);
  });

  const groups = [];
  for (const [root, members] of clusters.entries()) {
    if (members.length < 2) continue;
    const emails = new Set(members.map((m) => String(m.email || '').trim().toLowerCase()).filter(Boolean));
    const phones = new Set(members.map((m) => phoneLast10(m.phone)).filter((k) => k.length >= 7));
    const reasons = [];
    if (phones.size < members.length && phones.size > 0) reasons.push('Duplicate phone');
    if (emails.size < members.filter((m) => String(m.email || '').trim()).length) reasons.push('Duplicate email');
    groups.push({
      key: members[0].id,
      reason: reasons.join(' & ') || groupReasons.get(root) || 'Potential duplicate',
      customers: members,
    });
  }
  return groups;
}

/**
 * Merges one or more duplicate customer rows into `primaryId` inside a transaction.
 * Re-links bookings, leads, and quotations to the primary row, rolls up name/email/dates,
 * and deletes the duplicate rows.
 */
async function mergeCustomers(tenantId, { primaryId, duplicateIds = [], preferredPhone, preferredName, preferredEmail }) {
  const uniqueDupIds = [...new Set((duplicateIds || []).filter((id) => id && id !== primaryId))];
  if (!primaryId || uniqueDupIds.length === 0) {
    const err = new Error('Select a primary customer and at least one duplicate customer to merge.');
    err.status = 400;
    throw err;
  }

  const allIds = [primaryId, ...uniqueDupIds];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: found } = await client.query(
      `SELECT * FROM customers WHERE tenant_id = $1 AND id = ANY($2::uuid[]) FOR UPDATE`,
      [tenantId, allIds]
    );
    if (found.length !== allIds.length) {
      const err = new Error('One or more selected customers could not be found in your workspace.');
      err.status = 404;
      throw err;
    }

    const byId = new Map(found.map((r) => [r.id, r]));
    const primary = byId.get(primaryId);
    const others = uniqueDupIds.map((id) => byId.get(id));

    const firstNonEmpty = (vals) => vals.map((v) => String(v || '').trim()).find(Boolean) || '';
    const finalName = String(preferredName || '').trim() || firstNonEmpty([primary.name, ...others.map((o) => o.name)]);
    const finalEmail = String(preferredEmail || '').trim() || firstNonEmpty([primary.email, ...others.map((o) => o.email)]);
    const finalPhone = canonicalPhone(preferredPhone || primary.phone) || primary.phone;

    const minFirstSeen = found.reduce(
      (min, r) => (r.first_seen_at && (!min || new Date(r.first_seen_at) < new Date(min)) ? r.first_seen_at : min),
      primary.first_seen_at
    );
    const maxLastActivity = found.reduce(
      (max, r) => (r.last_activity_at && (!max || new Date(r.last_activity_at) > new Date(max)) ? r.last_activity_at : max),
      primary.last_activity_at
    );

    const bRes = await client.query(
      `UPDATE bookings SET customer_id = $1 WHERE tenant_id = $2 AND customer_id = ANY($3::uuid[])`,
      [primaryId, tenantId, uniqueDupIds]
    );
    const lRes = await client.query(
      `UPDATE leads SET customer_id = $1 WHERE tenant_id = $2 AND customer_id = ANY($3::uuid[])`,
      [primaryId, tenantId, uniqueDupIds]
    );
    const qRes = await client.query(
      `UPDATE quotations SET customer_id = $1 WHERE tenant_id = $2 AND customer_id = ANY($3::uuid[])`,
      [primaryId, tenantId, uniqueDupIds]
    );

    // Delete duplicates BEFORE updating primary.phone in case primary takes a duplicate's phone.
    await client.query(
      `DELETE FROM customers WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, uniqueDupIds]
    );

    const { rows: updatedRows } = await client.query(
      `UPDATE customers
       SET name = $3,
           email = $4,
           phone = $5,
           first_seen_at = $6,
           last_activity_at = $7
       WHERE tenant_id = $1 AND id = $2
       RETURNING *`,
      [tenantId, primaryId, finalName, finalEmail, finalPhone, minFirstSeen, maxLastActivity]
    );

    await client.query('COMMIT');
    return {
      customer: updatedRows[0],
      mergedCount: uniqueDupIds.length,
      movedCounts: {
        bookings: bRes.rowCount || 0,
        leads: lRes.rowCount || 0,
        quotations: qRes.rowCount || 0,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  upsertByPhone,
  findByPhone,
  bulkUpsertByPhone,
  getCustomerById,
  listCustomersPaged,
  getCustomerHistory,
  listDuplicateGroups,
  mergeCustomers,
};
