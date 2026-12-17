const customerService = require('../services/customerService');
const auditService = require('../services/auditService');
const { pageParams } = require('../utils/pagination');

async function list(req, res, next) {
  try {
    const { page, limit } = pageParams(req.query);
    const { search = '' } = req.query;

    const result = await customerService.listCustomers({ tenantId: req.user.tenantId, page, limit, search });

    res.json({
      customers: result.customers,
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

async function lookupByPhone(req, res, next) {
  try {
    const phone = (req.query.phone || '').trim();
    if (!phone) return res.json({ customer: null });
    const customer = await customerService.findByPhone(req.user.tenantId, phone);
    res.json({ customer });
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const profile = await customerService.getProfile(req.user.tenantId, req.params.id);
    if (!profile) return res.status(404).json({ message: 'Customer not found.' });
    res.json({ customer: profile });
  } catch (err) {
    next(err);
  }
}

async function duplicates(req, res, next) {
  try {
    const groups = await customerService.listDuplicates(req.user.tenantId);
    res.json({ groups });
  } catch (err) {
    next(err);
  }
}

async function merge(req, res, next) {
  try {
    const canEditRecords = req.user.role === 'ADMIN'
      || req.user.permissions?.leads?.update
      || req.user.permissions?.bookings?.update;
    if (!canEditRecords) {
      return res.status(403).json({ message: 'You do not have permission to merge customer records.' });
    }
    const { primaryId, duplicateIds, preferredPhone, preferredName, preferredEmail } = req.body || {};
    const result = await customerService.mergeCustomers(req.user.tenantId, {
      primaryId,
      duplicateIds,
      preferredPhone,
      preferredName,
      preferredEmail,
    });
    await auditService.logAction(req, 'MERGE_CUSTOMERS', {
      primaryId,
      duplicateIds,
      mergedCount: result.mergedCount,
      movedCounts: result.movedCounts,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { list, getOne, lookupByPhone, duplicates, merge };
