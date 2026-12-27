const b2bRepo = require('../repositories/b2bSettlementRepository');

async function listPartners(tenantId) {
  return b2bRepo.listPartnerSummaries(tenantId);
}

async function getPartnerDetail(tenantId, partnerName) {
  const detail = await b2bRepo.getPartnerDetail(tenantId, partnerName);
  if (!detail) {
    const err = new Error('Partner name is required.');
    err.status = 400;
    throw err;
  }
  const summaryList = await b2bRepo.listPartnerSummaries(tenantId);
  const summary = summaryList.find((p) => p.partnerKey === detail.partnerKey) || {
    partnerKey: detail.partnerKey,
    partnerName: detail.partnerName,
    partnerPhone: detail.partnerPhone,
    bookingsCount: 0,
    totalSeats: 0,
    totalB2bBilled: 0,
    guestCollectExpected: 0,
    guestCashCollected: 0,
    directPaidToAgency: 0,
    paidToPartner: 0,
    netBalance: 0,
  };
  return { ...detail, summary };
}

async function recordSettlement(tenantId, { partnerName, direction = 'received', amount, method, reference, settledOn, notes, createdBy }) {
  if (!String(partnerName || '').trim()) {
    const err = new Error('B2B Partner name is required.');
    err.status = 400;
    throw err;
  }
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    const err = new Error('Settlement amount must be greater than zero.');
    err.status = 400;
    throw err;
  }
  if (!['received', 'paid_to_partner'].includes(direction)) {
    const err = new Error('Invalid settlement direction.');
    err.status = 400;
    throw err;
  }
  return b2bRepo.insertSettlement(tenantId, {
    partnerName,
    direction,
    amount: numAmount,
    method,
    reference,
    settledOn,
    notes,
    createdBy,
  });
}

async function removeSettlement(tenantId, settlementId) {
  const ok = await b2bRepo.deleteSettlement(tenantId, settlementId);
  if (!ok) {
    const err = new Error('Settlement entry not found.');
    err.status = 404;
    throw err;
  }
  return { deleted: true };
}

async function updateGuestCollection(tenantId, bookingIdText, amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) {
    const err = new Error('Collected amount must be zero or more.');
    err.status = 400;
    throw err;
  }
  const booking = await b2bRepo.updateGuestCollectedAmount(tenantId, bookingIdText, num);
  if (!booking) {
    const err = new Error('B2B booking not found.');
    err.status = 404;
    throw err;
  }
  return booking;
}

module.exports = {
  listPartners,
  getPartnerDetail,
  recordSettlement,
  removeSettlement,
  updateGuestCollection,
};
