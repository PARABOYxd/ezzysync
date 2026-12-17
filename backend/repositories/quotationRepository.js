const { query } = require('../config/db');
const { buildTokenPredicate } = require('../utils/sqlSearch');

async function getQuotationById(tenantId, quotationId) {
  const { rows } = await query(
    `SELECT * FROM quotations WHERE tenant_id = $1 AND quotation_id = $2`,
    [tenantId, quotationId]
  );
  return rows[0];
}

async function getQuotationByUuid(uuid) {
  const { rows } = await query(
    `SELECT * FROM quotations WHERE id = $1`,
    [uuid]
  );
  return rows[0];
}

async function insertQuotation(tenantId, quotationId, data, customerId) {
  const { rows } = await query(
    `INSERT INTO quotations (
       tenant_id, quotation_id, customer_name, email, phone, trip_name, price_quote, valid_until, status, itinerary_days, customer_id, inclusions, exclusions, highlights, pickup_options, banner_url, related_quotations,
       hotel_cost_per_pax, flight_cost_per_pax, transport_cost_per_pax, other_cost_per_pax, cost_template_id,
       departure_days, trip_types, brochure_pdf_url, brochure_pdf_name, share_preference, custom_sections, gallery_urls
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29)
     RETURNING *`,
    [
      tenantId,
      quotationId,
      data.customerName || 'TBD',
      data.email || '',
      data.phone || '',
      data.tripName,
      Number(data.priceQuote || 0),
      data.validUntil || '',
      data.status || 'Draft',
      JSON.stringify(data.itineraryDays || []),
      customerId || null,
      JSON.stringify(data.inclusions || []),
      JSON.stringify(data.exclusions || []),
      JSON.stringify(data.highlights || []),
      JSON.stringify(data.pickupOptions || []),
      data.bannerUrl || '',
      JSON.stringify(data.relatedQuotations || []),
      Number(data.hotelCostPerPax || 0),
      Number(data.flightCostPerPax || 0),
      Number(data.transportCostPerPax || 0),
      Number(data.otherCostPerPax || 0),
      data.costTemplateId || null,
      JSON.stringify(data.departureDays || []),
      JSON.stringify(data.tripTypes || []),
      data.brochurePdfUrl || '',
      data.brochurePdfName || '',
      data.sharePreference || (data.brochurePdfUrl ? 'uploaded_pdf' : 'crm_link'),
      JSON.stringify(data.customSections || []),
      JSON.stringify(data.galleryUrls || [])
    ]
  );
  return rows[0];
}

async function updateQuotation(tenantId, quotationId, merged) {
  const { rows } = await query(
    `UPDATE quotations SET
       customer_name = $1, email = $2, phone = $3, trip_name = $4, price_quote = $5,
       valid_until = $6, status = $7, itinerary_days = $8, inclusions = $11, exclusions = $12,
       highlights = $13, pickup_options = $14, banner_url = $15, related_quotations = $16,
       hotel_cost_per_pax = $17, flight_cost_per_pax = $18, transport_cost_per_pax = $19, other_cost_per_pax = $20, cost_template_id = $21,
       departure_days = $22, trip_types = $23, brochure_pdf_url = $24, brochure_pdf_name = $25, share_preference = $26, custom_sections = $27, gallery_urls = $28,
       generated_pdf_at = NULL,
       updated_at = now()
     WHERE tenant_id = $9 AND quotation_id = $10
     RETURNING *`,
    [
      merged.customerName,
      merged.email,
      merged.phone,
      merged.tripName,
      Number(merged.priceQuote || 0),
      merged.validUntil || '',
      merged.status || 'Draft',
      JSON.stringify(merged.itineraryDays || []),
      tenantId,
      quotationId,
      JSON.stringify(merged.inclusions || []),
      JSON.stringify(merged.exclusions || []),
      JSON.stringify(merged.highlights || []),
      JSON.stringify(merged.pickupOptions || []),
      merged.bannerUrl || '',
      JSON.stringify(merged.relatedQuotations || []),
      Number(merged.hotelCostPerPax || 0),
      Number(merged.flightCostPerPax || 0),
      Number(merged.transportCostPerPax || 0),
      Number(merged.otherCostPerPax || 0),
      merged.costTemplateId || null,
      JSON.stringify(merged.departureDays || []),
      JSON.stringify(merged.tripTypes || []),
      merged.brochurePdfUrl || '',
      merged.brochurePdfName || '',
      merged.sharePreference || (merged.brochurePdfUrl ? 'uploaded_pdf' : 'crm_link'),
      JSON.stringify(merged.customSections || []),
      JSON.stringify(merged.galleryUrls || [])
    ]
  );
  return rows[0];
}

async function countByBrochurePdfUrl(tenantId, pdfUrl) {
  if (!pdfUrl) return 0;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS count FROM quotations WHERE tenant_id = $1 AND brochure_pdf_url = $2`,
    [tenantId, pdfUrl]
  );
  return rows[0]?.count || 0;
}

async function updateGeneratedPdfCache(tenantId, quotationId, { ref, generatedAt = new Date() }) {
  const { rows } = await query(
    `UPDATE quotations
     SET generated_pdf_ref = $1, generated_pdf_at = $2
     WHERE tenant_id = $3 AND quotation_id = $4
     RETURNING *`,
    [ref || '', generatedAt || null, tenantId, quotationId]
  );
  return rows[0] || null;
}

async function invalidateGeneratedPdfsForTenant(tenantId) {
  await query(
    `UPDATE quotations
     SET generated_pdf_at = NULL
     WHERE tenant_id = $1 AND COALESCE(generated_pdf_ref, '') <> ''`,
    [tenantId]
  );
}

async function countMessagesUsingMediaRef(tenantId, mediaRef) {
  if (!mediaRef) return 0;
  try {
    const { rows } = await query(
      `SELECT COUNT(*)::int AS count FROM whatsapp_messages WHERE tenant_id = $1 AND media_url = $2`,
      [tenantId, mediaRef]
    );
    return rows[0]?.count || 0;
  } catch {
    return 0;
  }
}

async function deleteQuotation(tenantId, quotationId) {
  const { rows } = await query(
    `DELETE FROM quotations WHERE tenant_id = $1 AND quotation_id = $2 RETURNING *`,
    [tenantId, quotationId]
  );
  return rows[0];
}

async function listQuotationsPaged(params) {
  const {
    tenantId,
    page = 1,
    limit = 10,
    search = '',
    status = '',
  } = params;

  const values = [tenantId];
  let paramIndex = 2;

  let whereClauses = ['tenant_id = $1'];

  if (status) {
    whereClauses.push(`status = $${paramIndex++}`);
    values.push(status);
  }

  if (search && search.trim()) {
    const tokens = search.trim().split(/\s+/).filter(Boolean);
    const searchTarget = "CONCAT_WS(' ', customer_name, quotation_id, email, phone, trip_name)";
    const searchConditions = tokens.map((token) =>
      buildTokenPredicate({
        token,
        searchTarget,
        phoneExpr: 'phone',
        values,
        nextParamIndex: () => paramIndex++,
      })
    );
    whereClauses.push(`(${searchConditions.join(' AND ')})`);
  }

  const whereSql = whereClauses.join(' AND ');

  // Total matching count query
  const countRes = await query(`SELECT COUNT(*)::int as count FROM quotations WHERE ${whereSql}`, values);
  const totalCount = countRes.rows[0]?.count || 0;

  // Pagination offset
  const offset = Math.max((page - 1) * limit, 0);

  values.push(Number(limit));
  const limitIndex = paramIndex++;
  values.push(Number(offset));
  const offsetIndex = paramIndex++;

  const selectSql = `
    SELECT *
    FROM quotations
    WHERE ${whereSql}
    ORDER BY created_at DESC
    LIMIT $${limitIndex} OFFSET $${offsetIndex}
  `;

  const { rows } = await query(selectSql, values);

  return {
    quotations: rows,
    totalCount,
  };
}

module.exports = {
  getQuotationById,
  getQuotationByUuid,
  insertQuotation,
  updateQuotation,
  deleteQuotation,
  listQuotationsPaged,
  countByBrochurePdfUrl,
  updateGeneratedPdfCache,
  invalidateGeneratedPdfsForTenant,
  countMessagesUsingMediaRef,
};
