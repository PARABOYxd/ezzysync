const aiControlService = require('../services/aiControlService');

async function get(req, res, next) {
  try {
    res.json({ aiControl: await aiControlService.getControl(req.user.tenantId) });
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const { autopilot, autofill } = req.body || {};
    res.json({ aiControl: await aiControlService.updateControl(req.user.tenantId, { autopilot, autofill }) });
  } catch (err) {
    next(err);
  }
}

async function dismissNotice(req, res, next) {
  try {
    res.json({ aiControl: await aiControlService.dismissNotice(req.user.tenantId) });
  } catch (err) {
    next(err);
  }
}

module.exports = { get, update, dismissNotice };
