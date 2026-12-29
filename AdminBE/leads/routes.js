const express = require('express');
const { requireSuperAdmin } = require('../auth');
const service = require('./service');
const whatsapp = require('./whatsapp');

/** The admin's own leads and WhatsApp, under /api/leads. */
const router = express.Router();
router.use(requireSuperAdmin);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const handle = (fn) => async (req, res) => {
  try {
    res.json((await fn(req)) ?? { ok: true });
  } catch (err) {
    if (err instanceof service.LeadError) return res.status(err.status).json({ error: err.message });
    console.error('[Leads] Request failed:', err);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
  return undefined;
};

router.get('/', handle((req) => service.list(req.query)));
router.get('/summary', handle(() => service.summary()));

router.get('/whatsapp', handle(() => service.whatsappStatus()));
router.post('/whatsapp/connect', handle(async () => {
  await whatsapp.connect();
  return service.whatsappStatus();
}));
router.post('/whatsapp/disconnect', handle(async () => {
  await whatsapp.disconnect();
  return service.whatsappStatus();
}));
router.patch('/whatsapp/settings', handle((req) => service.updateSettings(req.body)));

router.get('/skipped', handle(() => service.listSkipped()));
router.post('/skipped/:id/keep', handle((req) => service.keepSkipped(req.params.id)));

router.get('/:id', handle((req) => service.get(req.params.id)));
router.patch('/:id', handle((req) => service.update(req.params.id, req.body)));
router.post('/:id/read', handle((req) => service.markRead(req.params.id)));
router.post('/:id/draft', handle(async (req) => {
  await service.draft(req.params.id, req.body);
  return service.get(req.params.id);
}));
router.post('/:id/send', handle((req) => service.send(req.params.id, req.body)));

module.exports = router;
