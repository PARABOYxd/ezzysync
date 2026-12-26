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

async function sendText(tenantId, {
  chat,
  messageText,
  mediaBuffer,
  fileName,
  mimeType,
  userId,
  storedMediaRef = null,
  isVoiceNote = false,
  sender = 'agent',
  replyToMessageId = null,
  quotedSender = null,
  quotedText = null,
  quotedDirection = null,
  isForwarded = false,
}) {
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
      fileName || null,
      null,
      'en',
      null,
      replyToMessageId || null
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
      mediaFilename: fileName || null,
      userId: isAiBot ? null : userId,
      replyToMessageId,
      quotedSender,
      quotedText,
      isForwarded,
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

    const resolvedMessage = inserted?.message
      ? { ...inserted.message, media_url: r2Service.resolveMediaUrl(inserted.message.media_url) }
      : inserted;

    try {
      const websocketService = require('./websocketService');
      websocketService.broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_RECEIVED',
        chatId: chat.id,
        phone: chat.phone,
        message: resolvedMessage,
      });
    } catch {}

    return {
      sent: true,
      via: 'cloud_api',
      messageId,
      mediaUrl: r2Service.resolveMediaUrl(mediaUrl),
      messageType,
      message: resolvedMessage,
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
    replyToMessageId,
    quotedSender,
    quotedText,
    quotedDirection,
    isForwarded,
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
    !existing.booking_id ||
    !existing.assigned_to ||
    !existing.customer_name ||
    existing.customer_name === 'WhatsApp Contact';
  const profile = needsProfile
    ? await whatsappWebRepository.findCustomerProfileByPhone(tenantId, normalized)
    : null;

  if (existing) {
    const resolvedName = customerName || profile?.customerName || '';
    const resolvedLeadId = existing.lead_id ? null : (profile?.leadId || null);
    const resolvedBookingId = existing.booking_id ? null : (profile?.bookingId || null);
    const resolvedAssignedTo = existing.assigned_to ? '' : (profile?.assignedTo || '');
    if (
      (resolvedName && (!existing.customer_name || existing.customer_name === 'WhatsApp Contact')) ||
      resolvedLeadId ||
      resolvedBookingId ||
      resolvedAssignedTo
    ) {
      const updated = await whatsappWebRepository.fillMissingChatProfile(tenantId, existing.id, {
        customerName: resolvedName,
        leadId: resolvedLeadId,
        bookingId: resolvedBookingId,
        assignedTo: resolvedAssignedTo,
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
    bookingId: profile?.bookingId || null,
    assignedTo: profile?.assignedTo || '',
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

  // Send pure PDF/brochure with no unsolicited greeting caption unless caller explicitly supplies one.
  const finalCaption = caption === null || caption === undefined ? '' : String(caption);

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

/**
 * Sends the itinerary an AI reply promised: the PDF, or the preview link when
 * the file could not be sent, so the customer is never left with nothing.
 */
async function sendAiItinerary(tenantId, { chat, quotationId }, { sendPdf = sendQuotationPdf, send = sendText } = {}) {
  const quotation = await resolveQuotationForPdf(tenantId, quotationId).catch(() => null);
  try {
    // Made for one customer: anyone else gets its day plan, without that price.
    const itineraryText = quotation && (quotation.phone || quotation.email)
      ? formatQuotationDaysForPdf({ ...quotation, priceQuote: 0 })
      : '';
    if (itineraryText) {
      return await sendPdf(tenantId, { chat, tripName: quotation.tripName, itineraryText, sender: 'ai_bot', caption: '' });
    }
    return await sendPdf(tenantId, { chat, quotationId, sender: 'ai_bot', caption: '' });
  } catch (err) {
    logger.warn({ err: err.message, tenantId, chatId: chat.id, quotationId }, 'AI itinerary PDF failed');
    // The model made up this id: its link would open nothing.
    if (!quotation) return null;
    return send(tenantId, {
      chat,
      messageText: `Here is the itinerary:\n${require('../config/env').frontendUrl}/quote-preview/${quotationId}`,
      sender: 'ai_bot',
    });
  }
}

function fallbackMimeForMessageType(messageType) {
  if (messageType === 'image') return 'image/jpeg';
  if (messageType === 'video') return 'video/mp4';
  if (messageType === 'audio') return 'audio/ogg';
  return 'application/pdf';
}

function deriveFileNameFromStored(mediaUrl, messageType) {
  const raw = String(mediaUrl || '').split('?')[0].split('/').pop() || '';
  const clean = raw.replace(/^private:/, '');
  if (clean && clean.includes('.') && !/^[a-f0-9]{24,64}(\.[a-z0-9]+)?$/i.test(clean)) {
    return clean;
  }
  const extMatch = clean.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  if (messageType === 'image') return ext ? `forwarded-image.${ext}` : 'forwarded-image.jpg';
  if (messageType === 'video') return ext ? `forwarded-video.${ext}` : 'forwarded-video.mp4';
  if (messageType === 'audio') return ext ? `forwarded-audio.${ext}` : 'forwarded-audio.ogg';
  return ext ? `forwarded-document.${ext}` : 'forwarded-document.pdf';
}

/**
 * Forwards 1..10 stored messages to 1..10 target chats, reusing already-stored
 * media objects in R2 so forwarded files are not uploaded multiple times.
 */
async function forwardMessages(tenantId, { messageIds = [], targetChatIds = [], userId = null }) {
  const cleanMsgIds = [...new Set((Array.isArray(messageIds) ? messageIds : []).map(String).filter(Boolean))].slice(0, 10);
  const cleanChatIds = [...new Set((Array.isArray(targetChatIds) ? targetChatIds : []).map(String).filter(Boolean))].slice(0, 10);

  if (cleanMsgIds.length === 0 || cleanChatIds.length === 0) {
    const err = new Error('Select at least one message and one recipient chat to forward.');
    err.status = 400;
    throw err;
  }

  const rawSourceMessages = await whatsappWebRepository.findMessagesByIds(tenantId, cleanMsgIds);
  const sourceMessages = rawSourceMessages.filter(
    (m) => m.direction !== 'internal' && m.sender !== 'internal_note'
  );
  if (sourceMessages.length === 0) {
    const err = new Error('Selected messages were not found, are private internal notes, or have been deleted.');
    err.status = 404;
    throw err;
  }

  // Load media buffers once per source attachment before iterating target chats.
  const preparedSources = [];
  for (const m of sourceMessages) {
    let mediaData = null;
    if (m.media_url) {
      mediaData = await r2Service.readStoredBuffer(m.media_url);
      if (!mediaData?.buffer) {
        if (!String(m.message_text || '').trim()) continue;
      }
    }
    preparedSources.push({
      msg: m,
      mediaBuffer: mediaData?.buffer || null,
      mimeType: mediaData?.contentType || fallbackMimeForMessageType(m.message_type),
      fileName: m.media_filename || deriveFileNameFromStored(m.media_url, m.message_type),
      storedMediaRef: m.media_url || null,
    });
  }

  if (preparedSources.length === 0) {
    const err = new Error('None of the selected messages could be read for forwarding.');
    err.status = 400;
    throw err;
  }

  let forwardedCount = 0;
  const failures = [];

  for (const targetChatId of cleanChatIds) {
    const chat = await whatsappWebRepository.findChatById(tenantId, targetChatId);
    if (!chat) {
      failures.push({ chatId: targetChatId, error: 'Chat not found' });
      continue;
    }

    try {
      await assertReadyToSend(tenantId, chat);
    } catch (err) {
      failures.push({ chatId: targetChatId, phone: chat.phone, error: err.message });
      continue;
    }

    for (const item of preparedSources) {
      if (forwardedCount > 0) {
        await new Promise((resolve) => setTimeout(resolve, 450));
      }
      try {
        await sendText(tenantId, {
          chat,
          userId,
          messageText: item.msg.message_text || '',
          mediaBuffer: item.mediaBuffer,
          fileName: item.fileName,
          mimeType: item.mimeType,
          storedMediaRef: item.storedMediaRef,
          isVoiceNote: false,
          isForwarded: true,
        });
        forwardedCount += 1;
      } catch (err) {
        failures.push({ chatId: targetChatId, phone: chat.phone, error: err.message });
      }
    }
  }

  if (forwardedCount === 0 && failures.length > 0) {
    const err = new Error(failures[0].error || 'Failed to forward selected messages.');
    err.status = 400;
    throw err;
  }

  return { forwardedCount, failures };
}

/**
 * Soft-deletes messages in CRM and, when `forEveryone` is requested on a QR
 * web session for outbound messages, sends WhatsApp's protocol delete revoke.
 */
async function deleteMessages(tenantId, { chat, messageIds = [], forEveryone = true }) {
  const cleanMsgIds = [...new Set((Array.isArray(messageIds) ? messageIds : []).map(String).filter(Boolean))];
  if (cleanMsgIds.length === 0) {
    const err = new Error('Select at least one message to delete.');
    err.status = 400;
    throw err;
  }

  const targetMsgs = await whatsappWebRepository.findChatMessagesByIds(tenantId, chat.id, cleanMsgIds);
  if (targetMsgs.length === 0) {
    return { deletedCount: 0, revokedCount: 0 };
  }

  let revokedCount = 0;
  if (forEveryone && chat.transport !== 'cloud_api') {
    for (const m of targetMsgs) {
      if (m.direction === 'outbound' && m.message_id) {
        const ok = await whatsappWebService.deleteMessageForEveryone(tenantId, {
          phone: chat.phone,
          jid: chat.jid,
          whatsappMessageId: m.message_id,
          fromMe: true,
        });
        if (ok) revokedCount += 1;
      }
    }
  }

  const deletedCount = await whatsappWebRepository.softDeleteMessages(
    tenantId,
    chat.id,
    targetMsgs.map((m) => m.id)
  );

  if (deletedCount > 0) {
    try {
      const websocketService = require('./websocketService');
      const nowIso = new Date().toISOString();
      for (const m of targetMsgs) {
        websocketService.broadcastToTenant(tenantId, {
          type: 'WHATSAPP_MESSAGE_DELETED',
          chatId: chat.id,
          id: m.id,
          messageId: m.message_id || null,
          deletedAt: nowIso,
        });
      }
    } catch {}
  }

  return { deletedCount, revokedCount };
}

const WHATSAPP_EDIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Edits a recently sent outbound text message on WhatsApp (QR sessions, <= 15 min)
 * and updates CRM storage + live chat clients.
 */
async function editMessage(tenantId, { chat, dbMessageId, newText }) {
  const cleanText = String(newText || '').trim();
  if (!cleanText) {
    const err = new Error('Message text cannot be empty.');
    err.status = 400;
    throw err;
  }
  if (chat.transport === 'cloud_api') {
    const err = new Error('WhatsApp Cloud API does not support editing sent messages.');
    err.status = 400;
    throw err;
  }

  const msg = await whatsappWebRepository.findMessageByRef(tenantId, chat.id, dbMessageId);
  if (!msg || msg.deleted_at) {
    const err = new Error('Message not found or already deleted.');
    err.status = 404;
    throw err;
  }
  if (msg.direction !== 'outbound' || msg.sender === 'internal_note') {
    const err = new Error('Only your own sent messages can be edited.');
    err.status = 400;
    throw err;
  }
  if (msg.media_url || (msg.message_type && msg.message_type !== 'text')) {
    const err = new Error('Only plain text messages can be edited.');
    err.status = 400;
    throw err;
  }

  const sentMs = msg.message_timestamp ? new Date(msg.message_timestamp).getTime() : 0;
  if (!sentMs || Date.now() - sentMs > WHATSAPP_EDIT_WINDOW_MS) {
    const err = new Error('WhatsApp only allows editing messages within 15 minutes of sending.');
    err.status = 400;
    throw err;
  }

  if (cleanText === String(msg.message_text || '').trim()) {
    return msg;
  }

  await whatsappWebService.editSentMessage(tenantId, {
    phone: chat.phone,
    jid: chat.jid,
    whatsappMessageId: msg.message_id,
    newText: cleanText,
    fromMe: true,
  });

  const updated = await whatsappWebRepository.editMessageById(tenantId, chat.id, msg.id, cleanText);
  if (updated) {
    try {
      const websocketService = require('./websocketService');
      websocketService.broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_EDITED',
        chatId: chat.id,
        id: updated.id,
        messageId: updated.message_id,
        messageText: updated.message_text,
        editedAt: updated.edited_at,
      });
    } catch {}
  }
  return updated;
}

module.exports = {
  isDialablePhone,
  assertReadyToSend,
  sendText,
  sendTemplate,
  sendQuotationPdf,
  sendAiItinerary,
  forwardMessages,
  deleteMessages,
  editMessage,
  chooseTransportForNewChat,
  toWhatsAppNumber,
  findOrStartChat,
};
