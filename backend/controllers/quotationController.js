const quotationService = require('../services/quotationService');
const { pageParams } = require('../utils/pagination');
const settingsService = require('../services/settingsService');
const auditService = require('../services/auditService');

async function list(req, res, next) {
  try {
    const { page, limit } = pageParams(req.query);
    const { search, status } = req.query;

    const result = await quotationService.listQuotationsPaged(req.user.tenantId, {
      page,
      limit,
      search,
      status,
    });

    res.json({
      quotations: result.quotations,
      pagination: {
        totalCount: result.totalCount,
        totalPages: Math.ceil(result.totalCount / limit),
        currentPage: page,
        limit,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const quotation = await quotationService.getQuotationById(req.user.tenantId, req.params.id);
    if (!quotation) return res.status(404).json({ message: 'Quotation not found.' });
    res.json({ quotation });
  } catch (err) {
    next(err);
  }
}

async function getPublic(req, res, next) {
  try {
    const quotation = await quotationService.getQuotationByUuid(req.params.uuid);
    if (!quotation) return res.status(404).json({ message: 'Itinerary details not found.' });

    const settings = await settingsService.getSettings(quotation.tenantId);
    res.json({ quotation, settings });
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const quotation = await quotationService.createQuotation(req.user.tenantId, req.body);
    await auditService.logAction(req, 'CREATE_QUOTATION', { quotationId: quotation.quotationId, customerName: quotation.customerName });
    res.status(201).json({ quotation });
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const quotation = await quotationService.updateQuotation(req.user.tenantId, req.params.id, req.body);
    await auditService.logAction(req, 'UPDATE_QUOTATION', { quotationId: req.params.id, updates: Object.keys(req.body) });
    res.json({ quotation });
  } catch (err) {
    next(err);
  }
}

async function deleteQuote(req, res, next) {
  try {
    const quotation = await quotationService.deleteQuotation(req.user.tenantId, req.params.id);
    if (!quotation) return res.status(404).json({ message: 'Quotation not found.' });
    await auditService.logAction(req, 'DELETE_QUOTATION', { quotationId: req.params.id });
    res.json({ message: 'Quotation deleted successfully.' });
  } catch (err) {
    next(err);
  }
}

async function accept(req, res, next) {
  try {
    // If authenticated user calls it:
    const tenantId = req.user ? req.user.tenantId : req.body.tenantId;
    const acceptedBy = req.user ? req.user.email : 'Client Portal';

    if (!tenantId) {
      return res.status(400).json({ message: 'Tenant identifier is required to confirm booking.' });
    }

    const { booking, quotation, possibleDuplicates } = await quotationService.acceptQuotation(tenantId, req.params.id, acceptedBy);
    res.json({ message: 'Booking confirmed successfully!', booking, quotation, possibleDuplicates });
  } catch (err) {
    next(err);
  }
}

async function getDashboardStats(req, res, next) {
  try {
    const stats = await quotationService.getDashboardStats(req.user.tenantId);
    res.json({ stats });
  } catch (err) {
    next(err);
  }
}

async function duplicate(req, res, next) {
  try {
    const quotation = await quotationService.duplicateQuotation(req.user.tenantId, req.params.id);
    await auditService.logAction(req, 'DUPLICATE_QUOTATION', { originalId: req.params.id, newId: quotation.quotationId });
    res.status(201).json({ quotation });
  } catch (err) {
    next(err);
  }
}

async function syncPdfToAi(req, res, next) {
  try {
    const quotationPlan = await quotationService.syncPdfToAi(req.user.tenantId, req.params.id);
    await auditService.logAction(req, 'SYNC_QUOTATION_PDF_AI', { quotationId: req.params.id });
    res.json({ quotationPlan });
  } catch (err) {
    next(err);
  }
}

async function downloadPdf(req, res, next) {
  try {
    const { buffer, fileName } = await quotationService.downloadQuotationPdf(req.user.tenantId, req.params.id);
    await auditService.logAction(req, 'DOWNLOAD_QUOTATION_PDF', { quotationId: req.params.id });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

async function createDownloadLink(req, res, next) {
  try {
    const data = await quotationService.issuePdfDownloadLink(req.user.tenantId, req.params.id);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

async function downloadSignedPdf(req, res, next) {
  try {
    const { t: tenantId, exp, sig } = req.query;
    const { buffer, fileName } = await quotationService.consumeSignedPdfDownload({
      tenantId,
      quotationId: req.params.id,
      exp,
      sig,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  list,
  getOne,
  getPublic,
  create,
  update,
  deleteQuote,
  accept,
  getDashboardStats,
  duplicate,
  syncPdfToAi,
  downloadPdf,
  createDownloadLink,
  downloadSignedPdf,
};
