const planService = require('./planService');
const settingsService = require('./settingsService');
const whatsappWebRepository = require('../repositories/whatsappWebRepository');
const whatsappRateLimiter = require('./whatsappRateLimiter');
const whatsappService = require('./whatsappService');
const whatsappWindow = require('./whatsappWindowService');
const { broadcastToTenant } = require('./websocketService');
const logger = require('../utils/logger').child({ module: 'whatsapp_welcome' });

function renderWelcomeTemplate(template, { customerName = '', companyName = '' } = {}) {
  const cleanName = String(customerName || '').trim();
  const safeName =
    cleanName && cleanName !== 'WhatsApp Contact' && cleanName !== 'Guest' && !/^\+?\d{7,15}$/.test(cleanName)
      ? cleanName
      : 'there';
  const safeCompany = String(companyName || '').trim() || 'our team';

  return String(template || '')
    .replace(/\{\{?\s*name\s*\}?\}/gi, safeName)
    .replace(/\{\{?\s*company\s*\}?\}/gi, safeCompany)
    .trim();
}

/**
 * Dispatches the tenant's configured WhatsApp Default Auto-Reply once when a
 * brand-new lead/customer sends their first inbound message.
 * Works across both QR Web (Baileys socket) and Meta Cloud API.
 */
async function trySendWelcomeMessage({
  tenantId,
  chat,
  senderPhone,
  customerName = '',
  allowAutoReply = true,
  sock = null,
  senderJid = null,
}) {
  if (!allowAutoReply || !chat?.id || chat.opted_out === true) {
    return { sent: false };
  }

  // View-only account: customers' messages are saved, nothing is sent back.
  if (planService.isReadOnly(await planService.getTenantPlanLimits(tenantId))) {
    return { sent: false };
  }

  let settings;
  try {
    settings = await settingsService.getSettingsWithSecrets(tenantId);
  } catch (err) {
    logger.warn({ err, tenantId }, 'Could not load settings for WhatsApp welcome auto-reply');
    return { sent: false };
  }

  if (!settings?.whatsappWelcomeEnabled) {
    return { sent: false };
  }

  const rawTemplate = String(settings.whatsappWelcomeMessage || '').trim();
  if (!rawTemplate) {
    return { sent: false };
  }

  // Atomic DB claim ensures rapid consecutive first messages never double-send.
  const claimed = await whatsappWebRepository.claimWelcomeMessageSlot(tenantId, chat.id);
  if (!claimed) {
    return { sent: false };
  }

  const text = renderWelcomeTemplate(rawTemplate, {
    customerName: customerName || chat.customer_name || '',
    companyName: settings.companyName || '',
  });
  if (!text) {
    await whatsappWebRepository.clearWelcomeMessageClaim(tenantId, chat.id).catch(() => {});
    return { sent: false };
  }

  try {
    let messageId = null;

    if (chat.transport === 'cloud_api') {
      const windowState = whatsappWindow.getWindowState(chat);
      if (windowState.applies && !windowState.isOpen) {
        await whatsappWebRepository.clearWelcomeMessageClaim(tenantId, chat.id).catch(() => {});
        return { sent: false };
      }

      const { phoneNumberId, accessToken } = whatsappService.resolveCloudCredentials(settings);
      if (!phoneNumberId || !accessToken) {
        await whatsappWebRepository.clearWelcomeMessageClaim(tenantId, chat.id).catch(() => {});
        return { sent: false };
      }

      const result = await whatsappService.sendWhatsAppMessage(
        { phone: chat.phone || senderPhone, bookingId: 'CHAT' },
        settings,
        null,
        text,
        'document',
        null
      );
      messageId = result?.messages?.[0]?.id || `welcome_${Date.now()}`;
    } else {
      if (!sock?.user || !senderJid) {
        await whatsappWebRepository.clearWelcomeMessageClaim(tenantId, chat.id).catch(() => {});
        return { sent: false };
      }

      await whatsappRateLimiter.acquire(tenantId);
      await sock.sendPresenceUpdate('composing', senderJid).catch(() => {});
      const delayMs = Math.floor(Math.random() * 1000) + 1200;
      await new Promise((resolve) => setTimeout(resolve, delayMs));

      const sentResult = await sock.sendMessage(senderJid, { text });
      await sock.sendPresenceUpdate('paused', senderJid).catch(() => {});
      messageId = sentResult?.key?.id || `welcome_${Date.now()}`;
    }

    const stored = await whatsappWebRepository.insertMessage(tenantId, {
      chatId: chat.id,
      messageId,
      direction: 'outbound',
      sender: 'ai_bot',
      messageText: text,
      status: 'sent',
    });

    // Keep ai_enabled intact so automated welcome does not disable AI autopilot
    // if the tenant also uses AI on subsequent messages.
    await whatsappWebRepository.recordAiReplyOnChat(chat.id, text);

    try {
      broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_RECEIVED',
        chatId: chat.id,
        phone: senderPhone || chat.phone,
        customerName: chat.customer_name || customerName || 'Customer',
        message: stored.message || stored,
      });
    } catch {}

    logger.info({ tenantId, chatId: chat.id, via: chat.transport || 'web' }, 'Sent WhatsApp default welcome auto-reply');
    return { sent: true, messageText: text };
  } catch (err) {
    logger.warn({ err, tenantId, chatId: chat.id }, 'Failed to send WhatsApp default welcome auto-reply');
    await whatsappWebRepository.clearWelcomeMessageClaim(tenantId, chat.id).catch(() => {});
    return { sent: false };
  }
}

module.exports = { trySendWelcomeMessage, renderWelcomeTemplate };
