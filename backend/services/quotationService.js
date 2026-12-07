const crypto = require('crypto');
const env = require('../config/env');
const quotationRepository = require('../repositories/quotationRepository');
const bookingService = require('./bookingService');
const bookingRepository = require('../repositories/bookingRepository');
const batchRepository = require('../repositories/batchRepository');
const customerService = require('./customerService');
const planService = require('./planService');
const planRepository = require('../repositories/planRepository');
const r2Service = require('./r2Service');

const pdfSigningKey = crypto.createHash('sha256').update(`quotation-pdf:${env.jwtSecret}`).digest();
const signedPdfCache = new Map(); // sig -> { buffer, fileName, expiresAt }

function signPdfToken(tenantId, quotationId, exp) {
  return crypto
    .createHmac('sha256', pdfSigningKey)
    .update(`${tenantId}\n${quotationId}\n${exp}`)
    .digest('base64url');
}

function verifyPdfToken(tenantId, quotationId, exp, sig) {
  if (!tenantId || !quotationId || !/^\d+$/.test(String(exp || '')) || typeof sig !== 'string') return false;
  if (Number(exp) < Date.now()) return false;
  const expected = Buffer.from(signPdfToken(tenantId, quotationId, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

const VALID_SHARE_PREFS = new Set(['uploaded_pdf', 'crm_pdf', 'crm_link']);
const VALID_SECTION_STYLES = new Set(['list', 'highlight', 'paragraph', 'key_value']);

function normalizeGalleryUrls(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 6);
}

function normalizeCustomSections(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((sec, idx) => {
      if (!sec || typeof sec !== 'object') return null;
      const title = String(sec.title || '').trim();
      const style = VALID_SECTION_STYLES.has(sec.style) ? sec.style : 'list';
      const items = Array.isArray(sec.items)
        ? sec.items.map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const pairs = Array.isArray(sec.pairs)
        ? sec.pairs
            .map((p) => ({
              label: String(p?.label || '').trim(),
              value: String(p?.value || '').trim(),
            }))
            .filter((p) => p.label || p.value)
        : [];
      const text = String(sec.text || '').trim();
      if (!title && items.length === 0 && pairs.length === 0 && !text) return null;
      return {
        id: String(sec.id || `sec-${idx + 1}`),
        title,
        style,
        items,
        pairs,
        text,
      };
    })
    .filter(Boolean);
}

function normalizeSharePreference(pref, brochurePdfUrl) {
  if (VALID_SHARE_PREFS.has(pref)) {
    if (pref === 'uploaded_pdf' && !brochurePdfUrl) return 'crm_link';
    return pref;
  }
  return brochurePdfUrl ? 'uploaded_pdf' : 'crm_link';
}

async function enforceBrochurePdfQuota(tenantId, nextUrl, existingUrl = '') {
  const nextClean = String(nextUrl || '').trim();
  const prevClean = String(existingUrl || '').trim();
  const isAddingPdf = Boolean(nextClean) && !prevClean;
  if (!isAddingPdf) return;

  const [limits, count] = await Promise.all([
    planService.getTenantPlanLimits(tenantId),
    planRepository.countBrochurePdfs(tenantId),
  ]);

  if (limits.maxBrochurePdfs !== -1 && count >= limits.maxBrochurePdfs) {
    const msg = limits.maxBrochurePdfs === 0
      ? 'Your current plan does not allow uploading brochure PDFs. Please activate or renew a plan.'
      : `Brochure PDF limit reached (${count}/${limits.maxBrochurePdfs} PDFs used on your ${limits.name} plan). Upgrade or remove an old PDF first.`;
    const err = new Error(msg);
    err.status = 403;
    throw err;
  }
}

async function cleanupUnusedPdf(tenantId, oldUrl) {
  const cleanUrl = String(oldUrl || '').trim();
  if (!cleanUrl) return;
  try {
    const remainingRefs = await quotationRepository.countByBrochurePdfUrl(tenantId, cleanUrl);
    if (remainingRefs === 0) {
      await r2Service.deleteStoredFile(cleanUrl);
    }
  } catch (e) {}
}

function rowToQuotation(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    quotationId: row.quotation_id,
    customerName: row.customer_name,
    email: row.email,
    phone: row.phone,
    tripName: row.trip_name,
    priceQuote: Number(row.price_quote || 0),
    validUntil: row.valid_until || '',
    status: row.status || 'Draft',
    itineraryDays: row.itinerary_days || [],
    inclusions: row.inclusions || [],
    exclusions: row.exclusions || [],
    highlights: row.highlights || [],
    pickupOptions: row.pickup_options || [],
    bannerUrl: row.banner_url || '',
    relatedQuotations: row.related_quotations || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    hotelCostPerPax: Number(row.hotel_cost_per_pax || 0),
    flightCostPerPax: Number(row.flight_cost_per_pax || 0),
    transportCostPerPax: Number(row.transport_cost_per_pax || 0),
    otherCostPerPax: Number(row.other_cost_per_pax || 0),
    costTemplateId: row.cost_template_id || null,
    departureDays: row.departure_days || [],
    tripTypes: row.trip_types || [],
    brochurePdfUrl: row.brochure_pdf_url || '',
    brochurePdfName: row.brochure_pdf_name || '',
    sharePreference: normalizeSharePreference(row.share_preference, row.brochure_pdf_url),
    customSections: normalizeCustomSections(row.custom_sections),
    galleryUrls: normalizeGalleryUrls(row.gallery_urls),
    generatedPdfRef: row.generated_pdf_ref || '',
    generatedPdfAt: row.generated_pdf_at || null,
  };
}

async function getQuotationById(tenantId, quotationId) {
  const row = await quotationRepository.getQuotationById(tenantId, quotationId);
  return rowToQuotation(row);
}

async function getQuotationByUuid(uuid) {
  const row = await quotationRepository.getQuotationByUuid(uuid);
  return rowToQuotation(row);
}

async function createQuotation(tenantId, data) {
  const brochurePdfUrl = String(data.brochurePdfUrl || '').trim();
  const brochurePdfName = brochurePdfUrl ? String(data.brochurePdfName || '').trim() : '';
  const sharePreference = normalizeSharePreference(data.sharePreference, brochurePdfUrl);

  await enforceBrochurePdfQuota(tenantId, brochurePdfUrl, '');

  const quotationId = `QT-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const customerId = data.phone
    ? await customerService.upsertFromContact(tenantId, { name: data.customerName, email: data.email, phone: data.phone })
    : null;
  const row = await quotationRepository.insertQuotation(tenantId, quotationId, {
    ...data,
    brochurePdfUrl,
    brochurePdfName,
    sharePreference,
    customSections: normalizeCustomSections(data.customSections),
    galleryUrls: normalizeGalleryUrls(data.galleryUrls),
  }, customerId);
  return rowToQuotation(row);
}

async function syncBookingForQuotation(tenantId, quote, actor) {
  const existingBooking = await bookingService.getBookingBySourceQuotation(tenantId, quote.quotationId);
  if (existingBooking) {
    const booking = await bookingService.updateBooking(tenantId, existingBooking.bookingId, {
      ...existingBooking,
      customerName: quote.customerName,
      email: quote.email,
      phone: quote.phone,
      trip: quote.tripName,
      departure: quote.validUntil || new Date().toISOString().slice(0, 10),
      pricePerPerson: quote.priceQuote,
      travelStatus: 'Booked',
      deleted: false,
      vendorHotelCost: Number(quote.hotelCostPerPax || 0) * (existingBooking.members || 1),
      vendorFlightCost: Number(quote.flightCostPerPax || 0) * (existingBooking.members || 1),
      vendorTransportCost: Number(quote.transportCostPerPax || 0) * (existingBooking.members || 1),
      vendorOtherCost: Number(quote.otherCostPerPax || 0) * (existingBooking.members || 1),
      costTemplateId: quote.costTemplateId || null,
    });
    return { booking, possibleDuplicates: [] };
  } else {
    // This quotation has no booking of its own yet. Check whether the
    // customer already has a different open booking (e.g. from a Lead
    // conversion) - the two paths don't cross-reference each other, so
    // without this check we'd silently create a second booking for the
    // same person instead of flagging it.
    const customerId = quote.phone
      ? await customerService.upsertFromContact(tenantId, { name: quote.customerName, email: quote.email, phone: quote.phone })
      : null;
    const possibleDuplicates = customerId ? await bookingService.getActiveBookingsByCustomer(tenantId, customerId) : [];

    const bookingPayload = {
      customerName: quote.customerName,
      email: quote.email,
      phone: quote.phone,
      trip: quote.tripName,
      departure: quote.validUntil || new Date().toISOString().slice(0, 10),
      members: 1,
      pricePerPerson: quote.priceQuote,
      paid: 0,
      travelStatus: 'Booked',
      paymentStatus: 'Pending',
      notes: `Automatically generated from Accepted Quotation #: ${quote.quotationId}`,
      sourceQuotationId: quote.quotationId,
      vendorHotelCost: Number(quote.hotelCostPerPax || 0),
      vendorFlightCost: Number(quote.flightCostPerPax || 0),
      vendorTransportCost: Number(quote.transportCostPerPax || 0),
      vendorOtherCost: Number(quote.otherCostPerPax || 0),
      costTemplateId: quote.costTemplateId || null,
    };
    const booking = await bookingService.createBooking(tenantId, bookingPayload, actor || 'System');
    return { booking, possibleDuplicates };
  }
}

async function updateQuotation(tenantId, quotationId, updates) {
  const existing = await getQuotationById(tenantId, quotationId);
  if (!existing) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }

  // Intercept status transition
  if (updates.status && updates.status !== existing.status) {
    if (updates.status === 'Accepted') {
      await syncBookingForQuotation(tenantId, { ...existing, ...updates }, 'Admin Panel');
    } else if (existing.status === 'Accepted' && updates.status !== 'Accepted') {
      const booking = await bookingService.getBookingBySourceQuotation(tenantId, quotationId);
      if (booking) {
        await bookingService.softDeleteBooking(tenantId, booking.bookingId, 'Admin Panel');
      }
    }
  }

  const merged = { ...existing, ...updates };
  merged.brochurePdfUrl = String(merged.brochurePdfUrl || '').trim();
  merged.brochurePdfName = merged.brochurePdfUrl ? String(merged.brochurePdfName || '').trim() : '';
  merged.sharePreference = normalizeSharePreference(merged.sharePreference, merged.brochurePdfUrl);
  merged.customSections = normalizeCustomSections(merged.customSections);
  merged.galleryUrls = normalizeGalleryUrls(merged.galleryUrls);

  await enforceBrochurePdfQuota(tenantId, merged.brochurePdfUrl, existing.brochurePdfUrl);

  const row = await quotationRepository.updateQuotation(tenantId, quotationId, merged);
  if (existing.brochurePdfUrl && existing.brochurePdfUrl !== merged.brochurePdfUrl) {
    cleanupUnusedPdf(tenantId, existing.brochurePdfUrl);
  }
  return rowToQuotation(row);
}

async function deleteQuotation(tenantId, quotationId) {
  const existing = await getQuotationById(tenantId, quotationId);
  if (!existing) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }

  // An itinerary that's still powering a live Group Tour batch or a
  // booking can't be silently deleted out from under them - surface what
  // it's used in instead of guessing (e.g. cascading the delete).
  const [batchCount, bookingCount] = await Promise.all([
    batchRepository.countBySourceQuotation(tenantId, quotationId),
    bookingRepository.countBySourceQuotation(tenantId, quotationId),
  ]);

  if (batchCount > 0 || bookingCount > 0) {
    const parts = [];
    if (batchCount > 0) parts.push(`${batchCount} tour batch${batchCount > 1 ? 'es' : ''}`);
    if (bookingCount > 0) parts.push(`${bookingCount} booking${bookingCount > 1 ? 's' : ''}`);
    const err = new Error(`This itinerary is used in ${parts.join(' and ')}. Unlink or remove those first before deleting it.`);
    err.status = 409;
    throw err;
  }

  const row = await quotationRepository.deleteQuotation(tenantId, quotationId);
  if (existing.brochurePdfUrl) {
    cleanupUnusedPdf(tenantId, existing.brochurePdfUrl);
  }
  if (existing.generatedPdfRef) {
    quotationRepository.countMessagesUsingMediaRef(tenantId, existing.generatedPdfRef)
      .then((cnt) => {
        if (cnt === 0) return r2Service.deleteStoredFile(existing.generatedPdfRef);
      })
      .catch(() => {});
  }
  return rowToQuotation(row);
}

async function listQuotationsPaged(tenantId, params) {
  const result = await quotationRepository.listQuotationsPaged({ ...params, tenantId });
  return {
    quotations: result.quotations.map(rowToQuotation),
    totalCount: result.totalCount,
  };
}

async function acceptQuotation(tenantId, quotationId, acceptedBy) {
  const quote = await getQuotationById(tenantId, quotationId);
  if (!quote) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }

  // Sync booking (will create or restore)
  const { booking, possibleDuplicates } = await syncBookingForQuotation(tenantId, quote, acceptedBy);

  // Update status directly using repository to prevent double hook calls
  const merged = { ...quote, status: 'Accepted' };
  await quotationRepository.updateQuotation(tenantId, quotationId, merged);

  return { booking, quotation: merged, possibleDuplicates };
}

async function getDashboardStats(tenantId) {
  return await quotationRepository.getQuotationStats(tenantId);
}

async function duplicateQuotation(tenantId, quotationId) {
  const existing = await getQuotationById(tenantId, quotationId);
  if (!existing) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }
  
  const duplicatedData = {
    ...existing,
    tripName: `${existing.tripName} - Copy`,
    status: 'Draft',
  };
  
  delete duplicatedData.id;
  delete duplicatedData.quotationId;
  delete duplicatedData.createdAt;
  delete duplicatedData.updatedAt;

  return await createQuotation(tenantId, duplicatedData);
}

async function syncPdfToAi(tenantId, quotationId) {
  const quotation = await getQuotationById(tenantId, quotationId);
  if (!quotation) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }
  if (!quotation.brochurePdfUrl) {
    const err = new Error('No brochure PDF is attached to this itinerary.');
    err.status = 400;
    throw err;
  }

  const canUseAi = await planService.checkFeatureAccess(tenantId, 'canUseAi');
  if (!canUseAi) {
    const err = new Error('AI PDF extraction requires an active AI plan (Trial, Solo, or Pro).');
    err.status = 403;
    throw err;
  }

  const aiUsageService = require('./aiUsageService');
  const allowance = await aiUsageService.tryConsume(tenantId, 'pdf_extract');
  if (!allowance.ok) {
    const err = new Error(allowance.message || 'Monthly AI action allowance reached.');
    err.status = 402;
    throw err;
  }

  const stored = await r2Service.readStoredBuffer(quotation.brochurePdfUrl);
  if (!stored?.buffer || stored.buffer.length === 0) {
    const err = new Error('Saved brochure PDF could not be read from storage. Please upload it again.');
    err.status = 404;
    throw err;
  }

  const aiService = require('./aiService');
  const quotationPlan = await aiService.extractItineraryFromPdf({
    file: {
      buffer: stored.buffer,
      mimetype: 'application/pdf',
      originalname: quotation.brochurePdfName || `${quotation.tripName || 'itinerary'}.pdf`,
    },
  });

  if (!quotationPlan) {
    const err = new Error('Could not extract itinerary details from the saved PDF.');
    err.status = 502;
    throw err;
  }

  return quotationPlan;
}

async function downloadQuotationPdf(tenantId, quotationId) {
  const quotation = await getQuotationById(tenantId, quotationId);
  if (!quotation) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }

  const pdfDownloadUsageService = require('./pdfDownloadUsageService');
  const allowance = await pdfDownloadUsageService.tryConsume(tenantId);
  if (!allowance.ok) {
    const msg = allowance.reason === 'plan'
      ? 'Branded itinerary PDF download is available on paid plans (Solo & Pro) and active Trial. Upgrade your plan to unlock downloads.'
      : `Monthly PDF download limit reached (${allowance.used}/${allowance.limit}). Resets on ${allowance.resetsOn} or upgrade to Pro for higher limits.`;
    const err = new Error(msg);
    err.status = allowance.reason === 'plan' ? 403 : 402;
    throw err;
  }

  try {
    const settingsService = require('./settingsService');
    const itineraryPdfService = require('./itineraryPdfService');
    const settings = await settingsService.getSettings(tenantId);
    const buffer = await itineraryPdfService.buildQuotationPdf(quotation, settings);
    return {
      buffer,
      fileName: itineraryPdfService.itineraryFileName(quotation.tripName || quotation.quotationId),
      usage: allowance,
    };
  } catch (err) {
    await pdfDownloadUsageService.refund(tenantId);
    throw err;
  }
}

async function issuePdfDownloadLink(tenantId, quotationId) {
  const quotation = await getQuotationById(tenantId, quotationId);
  if (!quotation) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }

  const [limits, usage] = await Promise.all([
    planService.getTenantPlanLimits(tenantId),
    require('./pdfDownloadUsageService').getUsage(tenantId),
  ]);
  const limit = Number(limits.maxPdfDownloads ?? 0);
  if (limits.isExpired || limit === 0) {
    const err = new Error('Branded itinerary PDF download is available on paid plans (Solo & Pro) and active Trial. Upgrade your plan to unlock downloads.');
    err.status = 403;
    throw err;
  }
  if (limit > 0 && usage.used >= limit) {
    const err = new Error(`Monthly PDF download limit reached (${usage.used}/${limit}). Resets on ${usage.resetsOn} or upgrade to Pro for higher limits.`);
    err.status = 402;
    throw err;
  }

  const exp = Date.now() + 120 * 1000;
  const sig = signPdfToken(tenantId, quotation.quotationId, exp);
  const itineraryPdfService = require('./itineraryPdfService');
  const fileName = itineraryPdfService.itineraryFileName(quotation.tripName || quotation.quotationId);
  const downloadPath = `/quotations/public-pdf/${encodeURIComponent(quotation.quotationId)}?t=${encodeURIComponent(tenantId)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;

  return { downloadPath, fileName };
}

async function consumeSignedPdfDownload({ tenantId, quotationId, exp, sig }) {
  if (!verifyPdfToken(tenantId, quotationId, exp, sig)) {
    const err = new Error('PDF download link expired or invalid. Please click Download again.');
    err.status = 403;
    throw err;
  }

  const now = Date.now();
  for (const [k, v] of signedPdfCache.entries()) {
    if (v.expiresAt < now) signedPdfCache.delete(k);
  }
  const cached = signedPdfCache.get(sig);
  if (cached && cached.expiresAt >= now) {
    return { buffer: cached.buffer, fileName: cached.fileName };
  }

  const result = await downloadQuotationPdf(tenantId, quotationId);
  if (signedPdfCache.size >= 30) {
    const oldest = signedPdfCache.keys().next().value;
    if (oldest) signedPdfCache.delete(oldest);
  }
  signedPdfCache.set(sig, {
    buffer: result.buffer,
    fileName: result.fileName,
    expiresAt: now + 45 * 1000,
  });

  return result;
}

/**
 * Returns the colorful CRM-generated brochure PDF for WhatsApp sharing, cached
 * at a deterministic R2 key (`whatsapp/catalog-pdfs/<tenant>/<quotationId>/<slug>.pdf`).
 * Sending to 100 leads reuses 1 single R2 object; editing the quotation or
 * agency branding clears `generatedPdfAt`, so the next send overwrites cleanly.
 */
async function getOrBuildCachedCatalogPdf(tenantId, quotation) {
  const itineraryPdfService = require('./itineraryPdfService');
  const fileName = itineraryPdfService.itineraryFileName(quotation.tripName || quotation.quotationId);
  const exactKey = `whatsapp/catalog-pdfs/${tenantId}/${quotation.quotationId}/${fileName}`;
  const expectedRef = `${r2Service.PRIVATE_PREFIX}${exactKey}`;

  const isCacheFresh = Boolean(
    quotation.generatedPdfRef === expectedRef &&
    quotation.generatedPdfAt &&
    (!quotation.updatedAt || new Date(quotation.generatedPdfAt).getTime() >= new Date(quotation.updatedAt).getTime())
  );

  if (isCacheFresh) {
    const existing = await r2Service.readStoredBuffer(quotation.generatedPdfRef);
    if (existing?.buffer && existing.buffer.length > 0) {
      return {
        buffer: existing.buffer,
        fileName,
        storedMediaRef: quotation.generatedPdfRef,
        cached: true,
      };
    }
  }

  const settingsService = require('./settingsService');
  const settings = await settingsService.getSettings(tenantId);
  const buffer = await itineraryPdfService.buildQuotationPdf(quotation, settings);
  const storedRef = await r2Service.uploadPrivateFileAtKey(buffer, exactKey, 'application/pdf');

  // If trip name changed cleanly, delete the old unused slug key if no chats point to it
  if (quotation.generatedPdfRef && quotation.generatedPdfRef !== storedRef) {
    quotationRepository.countMessagesUsingMediaRef(tenantId, quotation.generatedPdfRef)
      .then((cnt) => {
        if (cnt === 0) return r2Service.deleteStoredFile(quotation.generatedPdfRef);
      })
      .catch(() => {});
  }

  await quotationRepository.updateGeneratedPdfCache(tenantId, quotation.quotationId, {
    ref: storedRef,
    generatedAt: new Date(),
  }).catch(() => {});

  return {
    buffer,
    fileName,
    storedMediaRef: storedRef,
    cached: false,
  };
}

module.exports = {
  createQuotation,
  getQuotationById,
  getQuotationByUuid,
  updateQuotation,
  deleteQuotation,
  listQuotationsPaged,
  acceptQuotation,
  getDashboardStats,
  duplicateQuotation,
  syncPdfToAi,
  downloadQuotationPdf,
  issuePdfDownloadLink,
  consumeSignedPdfDownload,
  getOrBuildCachedCatalogPdf,
};
