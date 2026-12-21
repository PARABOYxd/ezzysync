const express = require('express');
const multer = require('multer');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireFeature, requireAiAllowance } = require('../middleware/planMiddleware');
const { requirePermission } = require('../middleware/permissionMiddleware');
const ctrl = require('../controllers/whatsappWebController');
const { validate } = require('../middleware/validate');
const { toggleValidators } = require('../validators/whatsappWebValidators');

const router = express.Router();
// One customer message may carry several attachments. The count cap is
// enforced here so multer rejects the extras before anything is buffered.
const MAX_ATTACHMENTS = 8;
const upload = multer({
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB per file
    files: MAX_ATTACHMENTS,
  },
});

router.use(requireAuth);

router.get('/status', ctrl.getStatus);
router.get('/overview', ctrl.getConnectionOverview);
router.post('/connect', requirePermission('whatsapp', 'manage'), ctrl.startSession);
router.post('/disconnect', requirePermission('whatsapp', 'manage'), ctrl.disconnect);
router.post('/toggle-autopilot', requirePermission('whatsapp', 'manage'), requireFeature('canUseAi'), toggleValidators, validate, ctrl.toggleAiAutopilot);
router.post('/ignore-saved-contacts', requirePermission('whatsapp', 'manage'), toggleValidators, validate, ctrl.setIgnoreSavedContacts);
router.post('/ai-all-chats', requirePermission('whatsapp', 'manage'), requireFeature('canUseAi'), toggleValidators, validate, ctrl.setAiForAllChats);
router.get('/chats', ctrl.listChats);
router.post('/start-chat', ctrl.startChat);

router.get('/chats/:chatId/messages', ctrl.getChatMessages);
router.patch('/chats/:chatId/assign', ctrl.assignChat);
router.patch('/chats/:chatId/pin', ctrl.pinChat);
router.patch('/chats/:chatId/unread', ctrl.markChatUnread);
router.delete('/chats/:chatId', ctrl.deleteChat);
router.get('/chats/:chatId/follow-ups', ctrl.getChatFollowUps);
router.post('/chats/:chatId/follow-ups', ctrl.addChatFollowUp);
router.post('/chats/:chatId/create-lead', ctrl.createLeadFromChat);
router.post('/chats/:chatId/send', upload.array('files', MAX_ATTACHMENTS), ctrl.sendMessage);
router.post('/chats/:chatId/send-stay-photos', ctrl.sendStayPhotos);
router.post('/chats/:chatId/internal-note', ctrl.addInternalNote);
router.post('/chats/:chatId/messages/delete', ctrl.deleteMessages);
router.patch('/chats/:chatId/messages/:messageId', ctrl.editMessage);
router.post('/messages/forward', ctrl.forwardMessages);
// Ready-made messages, for when the 24-hour window has closed.
router.get('/templates', ctrl.listSendableTemplates);
router.post('/chats/:chatId/send-template', ctrl.sendTemplateMessage);

router.post('/chats/:chatId/toggle-ai', requireFeature('canUseAi'), toggleValidators, validate, ctrl.toggleChatAi);
router.post('/chats/:chatId/ai-suggest', requireFeature('canUseAi'), requireAiAllowance('reply_draft'), ctrl.aiSuggest);
router.post('/send-itinerary-pdf', ctrl.sendItineraryPdf);

// Quick replies for the composer's "/" picker. Read-only: these are the
// text templates from Settings, which owns creating and editing them.
router.get('/quick-replies', ctrl.listQuickReplies);

module.exports = router;
