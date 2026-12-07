const whatsappWebService = require('./whatsappWebService');
const whatsappService = require('./whatsappService');
const whatsappWebRepository = require('../repositories/whatsappWebRepository');
const settingsService = require('./settingsService');
const whatsappWindow = require('./whatsappWindowService');
const r2Service = require('./r2Service');
const { convertWebmOpusToOgg } = require('../utils/webmToOggOpus');
const logger = require('../utils/logger').child({ module: 'whatsapp_send' });

/**
 * Sends on whichever WhatsApp connection the chat actually belongs to.
 *
 * One inbox shows chats from two transports, and they are not interchangeable.
 * Everything used to go to the QR-linked socket, so a Cloud API chat could not
 * be replied to at all: there is no socket for that tenant, and the send failed
 * with "WhatsApp is not connected. Please scan the QR code" - advice that makes
 * no sense for a number connected through Meta.
 *
 * The agent should not have to know any of this. They type, and the message
 * leaves by the right road.
 */

async function assertReadyToSend(tenantId, chat) {
  if (chat.transport === 'cloud_api') {
    const settings = await settingsService.getSettingsWithSecrets(tenantId);
    const { phoneNumberId, accessToken } = whatsappService.resolveCloudCredentials(settings);
    if (phoneNumberId && accessToken) {
      whatsappWindow.assertCanSendFreeform(chat);
      return 'cloud_api';
    }
    if (await whatsappWebService.hasLiveOrResumableSocket(tenantId)) {
      return 'web';
    }
    const err = new Error('WhatsApp is not connected. Connect QR Web in WhatsApp Live Chat or Cloud API in Settings to send messages.');
    err.status = 400;
    throw err;
  }

  if (await whatsappWebService.hasLiveOrResumableSocket(tenantId)) {
    return 'web';
  }

  const err = new Error('WhatsApp is not connected right now. Open WhatsApp Live Chat and scan the QR code to reconnect.');
  err.status = 400;
  throw err;
}

const CLOUD_AUDIO_MIMES = new Set([
  'audio/aac',
  'audio/mp4',
  'audio/m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/amr',
  'audio/ogg',
]);

async function sendText(tenantId, { chat, messageText, mediaBuffer, fileName, mimeType, userId, storedMediaRef = null, isVoiceNote = false, sender = 'agent' }) {
  const transport = await assertReadyToSend(tenantId, chat);

  if (mediaBuffer && mimeType) {
    const cleanInputMime = String(mimeType).split(';')[0].trim().toLowerCase();
    if (cleanInputMime.startsWith('audio/') && cleanInputMime.includes('webm')) {
      const oggBuffer = convertWebmOpusToOgg(mediaBuffer);
      if (oggBuffer) {
        mediaBuffer = oggBuffer;
        mimeType = 'audio/ogg; codecs=opus';
        fileName = (fileName || 'voice-note.webm').replace(/\.webm$/i, '.ogg');
      } else {
        const err = new Error('Could not convert recorded WebM audio to WhatsApp-compatible OGG Opus format.');
        err.status = 400;
        throw err;
      }
    }
  }

  if (transport === 'cloud_api') {
    // Meta refuses free-form outside the 24-hour window; checked here as well
    // as in the controller because this is the last point before the network.
    whatsappWindow.assertCanSendFreeform(chat);

    // `storedMediaRef` is a file the caller already uploaded (a voucher), so
    // it is not stored a second time.
    let mediaUrl = storedMediaRef;
    let messageType = 'text';
    if (mediaBuffer && mimeType) {
      const cleanMime = String(mimeType).split(';')[0].trim().toLowerCase();
      const isImage = cleanMime.startsWith('image/');
      const isAudio = cleanMime.startsWith('audio/');
      const isVideo = cleanMime.startsWith('video/');

      if (isAudio && !CLOUD_AUDIO_MIMES.has(cleanMime)) {
        const err = new Error('WhatsApp Cloud API only supports .ogg, .mp3, .m4a, .aac, or .amr audio files (raw browser .webm is not supported by Meta).');
        err.status = 400;
        throw err;
      }

      messageType = isImage ? 'image' : isAudio ? 'audio' : isVideo ? 'video' : 'document';
      if (!mediaUrl) {
        try {
          const typeFolder = isImage ? 'images' : isAudio ? 'audios' : isVideo ? 'videos' : 'documents';
          const folder = `whatsapp/outbound/${tenantId}/${typeFolder}`;
          mediaUrl = await r2Service.uploadPrivateFile(mediaBuffer, fileName || 'attachment', cleanMime, folder);
        } catch (err) {
          logger.error({ err, tenantId, chatId: chat.id }, 'Could not store Cloud API outgoing attachment');
        }
      }
    }

    const settings = await settingsService.getSettingsWithSecrets(tenantId);
    const result = await whatsappService.sendWhatsAppMessage(
      { phone: chat.phone, bookingId: 'CHAT' },
      settings,
      // Meta downloads the file from this link, so it gets a signed one.
      r2Service.resolveMediaUrl(mediaUrl),
      messageText,
      messageType === 'text' ? 'document' : messageType,
      fileName || null
    );

    const messageId = result?.messages?.[0]?.id || null;
    const isAiBot = sender === 'ai_bot';
    const inserted = await whatsappWebRepository.insertMessage(tenantId, {
      chatId: chat.id,
      messageId,
      direction: 'outbound',
      sender: isAiBot ? 'ai_bot' : 'agent',
      messageText,
      status: 'sent',
      messageType,
      mediaUrl,
      userId: isAiBot ? null : userId,
    });
    const preview = messageText || (
      messageType === 'image' ? '📷 Photo' : messageType === 'audio' ? '🎤 Voice Note' : messageType === 'video' ? '🎥 Video' : `📄 ${fileName || 'Attachment'}`
    );
    if (isAiBot) {
      await whatsappWebRepository.recordAiReplyOnChat(chat.id, preview);
    } else {
      await whatsappWebRepository.recordHumanReplyOnChat(chat.id, preview);
    }

    if (!isAiBot && messageText && String(messageText).trim().length > 1) {
      setImmediate(() => {
        require('./leadService').autoFillFromChatHistory(tenantId, chat.phone, { latestMessage: messageText }).catch(() => {});
      });
    }

    return {
      sent: true,
      via: 'cloud_api',
      messageId,
      mediaUrl: r2Service.resolveMediaUrl(mediaUrl),
      messageType,
      message: inserted?.message || inserted,
    };
  }

  const webRes = await whatsappWebService.sendManualMessage(tenantId, {
    chatId: chat.id,
    phone: chat.phone,
    jid: chat.jid,
    messageText,
    mediaBuffer,
    fileName,
    mimeType,
    userId,
    storedMediaRef,
    isVoiceNote,
    sender,
  });

  if (sender !== 'ai_bot' && messageText && String(messageText).trim().length > 1) {
    setImmediate(() => {
      require('./leadService').autoFillFromChatHistory(tenantId, chat.phone, { latestMessage: messageText }).catch(() => {});
    });
  }

  return webRes;
}

/**
 * Sends an approved template - the only thing Meta accepts once the window has
 * closed, and the way a conversation gets re-opened.
 *
 * Templates exist only on the Cloud API. A QR-linked number has no such
 * concept, and nothing outside the window to work around, so asking for one
 * there is a mistake worth naming rather than silently sending plain text.
 */
async function sendTemplate(tenantId, { chat, template, variables = {}, userId }) {
  if (chat.transport !== 'cloud_api') {
    const err = new Error(
      'Ready-made messages are only needed on WhatsApp Business API chats. ' +
        'You can reply to this customer normally.'
    );
    err.status = 400;
    throw err;
  }

  const settings = await settingsService.getSettingsWithSecrets(tenantId);

  // Meta substitutes {{1}}, {{2}} ... positionally, so the components are
  // built in the template's own variable order rather than object order.
  const positions = Object.keys(template.variables_map || {}).sort((a, b) => Number(a) - Number(b));
  const parameters = positions.map((position) => ({
    type: 'text',
    text: String(variables[template.variables_map[position]] ?? chat.customer_name ?? 'there'),
  }));

  const components = parameters.length ? [{ type: 'body', parameters }] : null;

  const result = await whatsappService.sendWhatsAppMessage(
    { phone: chat.phone, bookingId: 'CHAT' },
    settings,
    null,
    null,
    'document',
    null,
    template.name,
    template.language_code || 'en',
    components
  );

  const messageId = result?.messages?.[0]?.id || null;

  // Stored with the rendered text rather than the raw {{1}} so the thread
  // reads like what the customer received.
  const rendered = positions.reduce(
    (text, position, index) => text.replace(`{{${position}}}`, parameters[index]?.text ?? ''),
    template.body
  );

  await whatsappWebRepository.insertMessage(tenantId, {
    chatId: chat.id,
    messageId,
    direction: 'outbound',
    sender: 'agent',
    messageText: rendered,
    status: 'sent',
    userId,
  });
  await whatsappWebRepository.recordHumanReplyOnChat(chat.id, rendered);

  logger.info({ tenantId, chatId: chat.id, template: template.name }, 'Template sent to re-open a closed window');

  // Deliberately not treated as re-opening the window: only a message from the
  // customer does that, and pretending otherwise would let the next free-form
  // send through to a refusal from Meta.
  return { sent: true, via: 'cloud_api', messageId, windowReopened: false };
}

/**
 * Which connection a chat the business starts should use.
 *
 * A live QR link wins when there is one: it has no 24-hour rule, so a voucher
 * or first message actually arrives. Otherwise a configured Meta number, and
 * only then the QR path - whose send will explain that it needs connecting.
 */
async function chooseTransportForNewChat(tenantId) {
  const [session, settings] = await Promise.all([
    whatsappWebRepository.getSession(tenantId),
    settingsService.getSettings(tenantId),
  ]);
  if (session?.status === 'connected') return 'web';
  if (settings?.whatsappPhoneNumberId) return 'cloud_api';
  return 'web';
}

/** Bookings and forms hold bare 10-digit numbers; WhatsApp needs the country code. */
function toWhatsAppNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

/**
 * Whether client input is a number WhatsApp could actually deliver to.
 *
 * Both "start chat" routes used to strip every non-digit and carry on, so
 * "not-a-phone" became an empty string and opened a chat with no number at
 * all, and a numeric (non-string) phone crashed the replace() call. Same
 * character rule the lead and booking validators use, plus a digit count
 * that fits E.164 once the India prefix is applied.
 */
const PHONE_INPUT = /^[0-9+\-\s()]{7,20}$/;
function isDialablePhone(phone) {
  if (typeof phone !== 'string' || !PHONE_INPUT.test(phone.trim())) return false;
  const digits = toWhatsAppNumber(phone);
  return digits.length >= 10 && digits.length <= 15;
}

/** The existing chat for this number, or a new one the business opened. */
async function findOrStartChat(tenantId, { phone, customerName = '', aiEnabled = false }) {
  const normalized = toWhatsAppNumber(phone);
  const existing = await whatsappWebRepository.findChatByPhone(tenantId, normalized);
  const needsProfile =
    !existing ||
    !existing.lead_id ||
    !existing.customer_name ||
    existing.customer_name === 'WhatsApp Contact';
  const profile = needsProfile
    ? await whatsappWebRepository.findCustomerProfileByPhone(tenantId, normalized)
    : null;

  if (existing) {
    const resolvedName = customerName || profile?.customerName || '';
    const resolvedLeadId = existing.lead_id ? null : (profile?.leadId || null);
    if ((resolvedName && (!existing.customer_name || existing.customer_name === 'WhatsApp Contact')) || resolvedLeadId) {
      const updated = await whatsappWebRepository.fillMissingChatProfile(tenantId, existing.id, {
        customerName: resolvedName,
        leadId: resolvedLeadId,
      });
      if (updated) return updated;
    }
    return existing;
  }

  return whatsappWebRepository.createChat(tenantId, {
    phone: normalized,
    jid: `${normalized}@s.whatsapp.net`,
    customerName: customerName || profile?.customerName || '',
    leadId: profile?.leadId || null,
    // Set by the send itself, once something has actually gone out.
    lastMessage: '',
    aiEnabled,
    transport: await chooseTransportForNewChat(tenantId),
    openedByUs: true,
  });
}

function formatQuotationDaysForPdf(quotation) {
  if (!quotation) return '';
  const days = Array.isArray(quotation.itineraryDays) ? quotation.itineraryDays : [];
  let text = days
    .filter((d) => String(d?.title || d?.description || '').trim())
    .map((d, idx) => `Day ${d.day || idx + 1}: ${d.title || ''}\n${d.description || ''}`.trim())
    .join('\n\n');

  if (!text && quotation.tripName) {
    const parts = [];
    if (Number(quotation.priceQuote) > 0) {
      parts.push(`Package Price: ₹${Number(quotation.priceQuote).toLocaleString('en-IN')}`);
    }
    if (Array.isArray(quotation.highlights) && quotation.highlights.length > 0) {
      parts.push(`Highlights:\n${quotation.highlights.map((h) => `• ${h}`).join('\n')}`);
    }
    if (Array.isArray(quotation.inclusions) && quotation.inclusions.length > 0) {
      parts.push(`Inclusions:\n${quotation.inclusions.map((i) => `• ${i}`).join('\n')}`);
    }
    text = parts.join('\n\n');
  }
  return text.trim();
}

async function resolveQuotationForPdf(tenantId, quotationId) {
  if (!quotationId) return null;
  const quotationService = require('./quotationService');
  const idStr = String(quotationId).trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idStr);
  if (isUuid) {
    const byUuid = await quotationService.getQuotationByUuid(idStr);
    if (byUuid && String(byUuid.tenantId) === String(tenantId)) return byUuid;
  }
  return quotationService.getQuotationById(tenantId, idStr);
}

/**
 * Sends a quotation brochure PDF or CRM-generated PDF via whichever transport
 * owns the chat. Reuses uploaded brochure PDFs via `storedMediaRef` so R2 never
 * stores duplicate copies.
 */
async function sendQuotationPdf(
  tenantId,
  {
    chat,
    quotation = null,
    quotationId = null,
    tripName = '',
    itineraryText = '',
    userId = null,
    sender = 'agent',
    caption = null,
  }
) {
  const itineraryPdfService = require('./itineraryPdfService');
  const resolvedQuotation = quotation || (quotationId ? await resolveQuotationForPdf(tenantId, quotationId) : null);
  const resolvedTripName = String(tripName || resolvedQuotation?.tripName || 'Travel Itinerary').trim();

  const daysText = String(itineraryText || formatQuotationDaysForPdf(resolvedQuotation) || '').trim();
  const hasUploadedPdf = Boolean(resolvedQuotation?.brochurePdfUrl);
  const pref = resolvedQuotation?.sharePreference || (hasUploadedPdf ? 'uploaded_pdf' : 'crm_link');
  const shouldUseUploadedPdf = hasUploadedPdf && (pref === 'uploaded_pdf' || !daysText);

  const defaultCaption = `Hi! Please find attached the travel itinerary for *${resolvedTripName}* ✈️`;
  const finalCaption = caption === null || caption === undefined ? defaultCaption : caption;

  if (shouldUseUploadedPdf) {
    const stored = await r2Service.readStoredBuffer(resolvedQuotation.brochurePdfUrl);
    if (stored?.buffer && stored.buffer.length > 0) {
      return sendText(tenantId, {
        chat,
        messageText: finalCaption,
        mediaBuffer: stored.buffer,
        fileName: resolvedQuotation.brochurePdfName || itineraryPdfService.itineraryFileName(resolvedTripName),
        mimeType: 'application/pdf',
        userId,
        sender,
        storedMediaRef: resolvedQuotation.brochurePdfUrl,
      });
    }
    if (!daysText) {
      const err = new Error('Saved brochure PDF could not be read from storage. Please re-upload the PDF.');
      err.status = 404;
      throw err;
    }
  }

  if (resolvedQuotation) {
    const quotationService = require('./quotationService');
    const cachedPdf = await quotationService.getOrBuildCachedCatalogPdf(tenantId, resolvedQuotation);
    return sendText(tenantId, {
      chat,
      messageText: finalCaption,
      mediaBuffer: cachedPdf.buffer,
      fileName: cachedPdf.fileName,
      mimeType: 'application/pdf',
      userId,
      sender,
      storedMediaRef: cachedPdf.storedMediaRef,
    });
  }

  if (!daysText) {
    const err = new Error('This itinerary has no day-by-day schedule or uploaded PDF to send.');
    err.status = 400;
    throw err;
  }

  const pdfBuffer = await itineraryPdfService.buildSimpleWhatsappItineraryPdf({
    tripName: resolvedTripName,
    itineraryText: daysText,
  });

  return sendText(tenantId, {
    chat,
    messageText: finalCaption,
    mediaBuffer: pdfBuffer,
    fileName: itineraryPdfService.itineraryFileName(resolvedTripName),
    mimeType: 'application/pdf',
    userId,
    sender,
  });
}

module.exports = {
  isDialablePhone,
  assertReadyToSend,
  sendText,
  sendTemplate,
  sendQuotationPdf,
  chooseTransportForNewChat,
  toWhatsAppNumber,
  findOrStartChat,
};
