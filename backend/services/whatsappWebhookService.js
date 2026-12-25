const settingsService = require('./settingsService');
const settingsRepository = require('../repositories/settingsRepository');
const whatsappService = require('./whatsappService');
const whatsappWebRepository = require('../repositories/whatsappWebRepository');
const whatsappRepo = require('../repositories/whatsappRepository');
const leadRepository = require('../repositories/leadRepository');
const bookingRepository = require('../repositories/bookingRepository');
const aiPolicy = require('./whatsappAiPolicy');
const adReferral = require('./whatsappAdReferral');
const whatsappWindow = require('./whatsappWindowService');
const whatsappWelcomeService = require('./whatsappWelcomeService');
const aiService = require('./aiService');
const { broadcastToTenant } = require('./websocketService');
const logger = require('../utils/logger');
const { withKeyedLock, phoneLockKey } = require('../utils/keyedLock');

function normalizePhone(phone = '') {
  let clean = phone.replace(/\D/g, '');
  // Remove leading zeros
  clean = clean.replace(/^0+/, '');
  // Prepend country code 91 if it is a 10 digit number
  if (clean.length === 10) {
    clean = '91' + clean;
  }
  return clean;
}

/**
 * Everything that happens once Meta's webhook payload has been accepted with
 * a 200. Moved out of the controller verbatim (same logic, same comments,
 * same order of operations) - only the raw `query()` calls were replaced
 * with the repository functions that already existed for the other WhatsApp
 * paths but this one bypassed. Behaviour is unchanged; this is relocation,
 * not a rewrite.
 */
async function processIncomingWebhook(body) {
  // Meta batches: one POST can carry several entries, each with several
  // changes, each with several messages and statuses. Reading only
  // entry[0].changes[0].value[0] silently dropped everything else, and
  // batching is exactly what happens under load or after an outage.
  const changes = (body.entry || []).flatMap((entry) => entry?.changes || []);
  for (const change of changes) {
    const value = change?.value;
    if (!value) continue;
    const phoneId = value.metadata?.phone_number_id;

    // Resolve Tenant ID
    const tenantId = await settingsRepository.getTenantIdByWhatsappPhoneNumberId(phoneId);
    // An unrecognised phone_number_id is dropped, not guessed at.
    //
    // This used to fall back to `SELECT id FROM tenants LIMIT 1` - an
    // arbitrary business. Someone else's customer conversation was then
    // written into that tenant's CRM: their inbox, their leads, and their
    // AI auto-replying to a stranger. A webhook we cannot attribute is not
    // ours to process.
    if (!tenantId) {
      logger.warn({ phoneId }, '[WhatsApp Webhook] No tenant owns this phone_number_id - ignoring event');
      continue;
    }
    logger.info({ phoneId, tenantId }, '[WhatsApp Webhook] Resolved tenant ID from phone_number_id');

    // Fetched once per tenant per webhook call, not once per message: this
    // used to be re-fetched (and re-decrypted) for every image/document
    // message and again for every AI-reply check, so a 5-message batch for
    // one tenant paid for the same unchanging settings row up to 10 times.
    const settings = await settingsService.getSettingsWithSecrets(tenantId);

    const messages = value.messages || [];
    const saidBefore = new Map(); // sender -> what they said earlier in this same post
    for (const [index, message] of messages.entries()) {
      const from = message.from; // Sender's phone number
      const contactName = value.contacts?.[0]?.profile?.name || '';
      const messageId = message.id; // wamid from Meta
      const msgTimestamp = message.timestamp; // Epoch seconds string from Meta

      let messageType = 'text';
      let mediaUrl = null;
      let text = '';

      // Duplicate guard — skip if we already processed this message ID
      const isDuplicate = await whatsappRepo.messageExistsByMessageId(tenantId, messageId);
      if (isDuplicate) {
        logger.info({ messageId, tenantId }, '[WhatsApp Webhook] Duplicate message ID — skipping to avoid double reply');
        continue; // this message only; the rest of the batch still runs
      }

      if (message.type === 'text') {
        text = message.text ? message.text.body : '';
      } else if (message.type === 'image') {
        messageType = 'image';
        text = message.image?.caption || '[Image]';
        mediaUrl = await whatsappService.downloadMetaMedia(message.image.id, settings);
      } else if (message.type === 'document') {
        messageType = 'document';
        text = message.document?.caption || message.document?.filename || '[Document]';
        mediaUrl = await whatsappService.downloadMetaMedia(message.document.id, settings);
      } else if (message.type === 'audio' && message.audio?.id) {
        messageType = 'audio';
        text = '[Voice Note]';
        mediaUrl = await whatsappService.downloadMetaMedia(message.audio.id, settings);
      } else if (message.type === 'video' && message.video?.id) {
        messageType = 'video';
        text = message.video?.caption || '[Video]';
        mediaUrl = await whatsappService.downloadMetaMedia(message.video.id, settings);
      } else {
        text = `[Unsupported Media: ${message.type}]`;
      }

      logger.info({ tenantId, from, text, contactName, messageId, msgTimestamp, messageType, mediaUrl }, '[WhatsApp Webhook] Saving inbound message');

      // Save the inbound message to DB (increment unread count by 1).
      // A new chat follows "AI will answer new customers" in Settings, the same
      // as on a linked phone; a contact marked Not a Lead never does.
      const aiForNewChat = !(await leadRepository.isNonLeadPhone(tenantId, from).catch(() => false))
        && await whatsappWebRepository.getAutopilotDefault(tenantId);
      const saved = await whatsappRepo.saveMessage(
        tenantId,
        from,
        'inbound',
        text,
        contactName,
        1,
        messageId,
        'read',
        msgTimestamp,
        messageType,
        mediaUrl,
        aiForNewChat
      );

      logger.info({ dbMessageId: saved.message.id, chatId: saved.chat.id }, '[WhatsApp Webhook] Inbound message saved successfully');

      // "STOP" has to end it here too. A customer who cannot make the
      // messages stop blocks and reports the number instead.
      if (aiPolicy.isOptOutRequest(text)) {
        await whatsappWebRepository.setChatOptedOut(tenantId, saved.chat.id, true);
        logger.info({ tenantId, chatId: saved.chat.id }, '[WhatsApp Webhook] Customer opted out');
        continue;
      }

      let isNonLead = false;
      // One at a time per customer, so messages arriving together make one lead.
      await withKeyedLock(phoneLockKey(tenantId, from), async () => {
        // Auto-capture Lead if it doesn't exist in CRM leads or bookings
        try {
          const cleanPhone = normalizePhone(from);

          const [leadExists, bookingExists, nonLeadFlag] = await Promise.all([
            leadRepository.existsByPhone(tenantId, cleanPhone),
            bookingRepository.existsByPhone(tenantId, cleanPhone),
            leadRepository.isNonLeadPhone(tenantId, cleanPhone).catch(() => false),
          ]);
          isNonLead = nonLeadFlag;

          // A message from a Meta "Click to WhatsApp" ad names the ad it came from.
          const ad = adReferral.fromCloud(message.referral);
          let adTripInterest = '';
          if (ad) {
            const aiContextRepository = require('../repositories/aiContextRepository');
            const knownTitles = await aiContextRepository.listKnownTripTitles(tenantId).catch(() => []);
            adTripInterest = adReferral.resolveAdTripInterest(ad, text, knownTitles);
          }

          if (!isNonLead && !leadExists && !bookingExists) {
            const leadService = require('./leadService');
            const savedContactName = await whatsappWebRepository.getSavedContactName(tenantId, cleanPhone).catch(() => '');
            await leadService.createLead(
              tenantId,
              {
                customerName: savedContactName || '',
                phone: cleanPhone,
                interest: adTripInterest || 'Inquiry via WhatsApp',
                source: ad ? adReferral.AD_SOURCE : 'WhatsApp',
                stage: 'New',
                notes: ad ? adReferral.notesFor(ad, text) : `Auto-captured from first WhatsApp message: "${text}"`,
                bypassDuplicateCheck: true,
              },
              'WhatsApp Bot'
            );
            logger.info({ tenantId, phone: cleanPhone }, '[WhatsApp Webhook] Auto-created new Lead for inbound message (not in leads or bookings)');

            // Links this chat back to the lead it just spawned - the Baileys/QR
            // transport already does this at chat-creation time; the Cloud API
            // path creates the lead a step later, so it needs its own link-up.
            try {
              const newLeadRow = await leadRepository.findByPhone(tenantId, cleanPhone);
              if (newLeadRow) {
                await whatsappRepo.setChatLeadId(tenantId, saved.chat.id, newLeadRow.id);
              }
            } catch (linkErr) {
              logger.warn({ err: linkErr }, '[WhatsApp Webhook] Could not link chat to its new lead');
            }
          }

          // An ad click leaves a mark on the timeline, new lead or returning customer.
          if (ad) {
            const leadRow = await leadRepository.findByPhone(tenantId, cleanPhone);
            if (leadRow) {
              await leadRepository.bulkInsertFollowUps(tenantId, [
                { leadUuid: leadRow.id, note: adReferral.describe(ad), createdBy: 'WhatsApp' },
              ]);
            }
          }
        } catch (leadErr) {
          logger.error({ err: leadErr }, '[WhatsApp Webhook] Failed to auto-create Lead from inbound message');
        }
      });

      // Broadcast to tenant's WebSocket clients for the incoming message
      broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_RECEIVED',
        chatId: saved.chat?.id,
        chat: saved.chat,
        message: saved.message
      });

      if (isNonLead) {
        logger.debug({ tenantId, phone: from }, '[WhatsApp Webhook] Contact is marked Not a Lead; skipping automated reply');
        continue;
      }

      // Several messages of one customer in one post are answered together, with the last.
      const said = [saidBefore.get(from), text].filter(Boolean).join('\n');
      if (messages.slice(index + 1).some((m) => m.from === from)) {
        saidBefore.set(from, said);
        continue;
      }

      // Send tenant's configured Default Welcome Message once on a brand-new
      // Cloud API conversation before AI auto-reply (no double-reply on msg 1).
      const chatForWelcome = await whatsappWebRepository.findChatById(tenantId, saved.chat.id);
      const welcomeResult = saved.duplicate
        ? { sent: false }
        : await whatsappWelcomeService.trySendWelcomeMessage({
            tenantId,
            chat: chatForWelcome || saved.chat,
            senderPhone: from,
            customerName: contactName,
            allowAutoReply: true,
          });

      // One customer message is one credit: when the AI's answer to it was
      // charged, filling the lead from the same message is included.
      let replyWasCharged = false;
      let claimed = false;

      const callPerson = async (reason) => {
        await whatsappWebRepository.flagChatForHuman(saved.chat.id, reason);
        broadcastToTenant(tenantId, { type: 'WHATSAPP_HUMAN_HANDOFF_TRIGGERED', chatId: saved.chat.id, customerName: saved.chat.customer_name || from, phone: from });
      };

      // Trigger Automated AI Reply if enabled
      try {
        // The same gates the QR path applies. This used to check only
        // ai_enabled and needs_human, so on Cloud API a customer's "STOP"
        // was ignored, a tenant whose plan no longer includes AI still got
        // automated replies, and a redelivered webhook could answer twice.
        const verdict = welcomeResult.sent
          ? { allowed: false, reason: 'default welcome message sent' }
          : await aiPolicy.canAiReply(tenantId, saved.chat, {
              messageAgeSeconds: msgTimestamp
                ? Math.max(0, Math.floor(Date.now() / 1000) - Number(msgTimestamp))
                : 0,
              isBacklog: false,
            });

        // An automated reply is free-form, so Meta will only deliver it
        // inside the 24-hour window. In practice the window is always
        // open here - the AI answers a message the customer just sent -
        // but only because AI_REPLY_MAX_AGE_SECONDS happens to be fifteen
        // minutes, and that is an environment variable anyone can raise
        // above 24 hours. Checked rather than assumed: without this, the
        // send fails at Meta with 131047 and the webhook's catch swallows
        // it, so the customer gets nothing and the log says nothing.
        const chatRow = await whatsappWebRepository.findChatById(tenantId, saved.chat.id);
        const windowState = whatsappWindow.getWindowState(chatRow || saved.chat);
        const windowClosed = windowState.applies && !windowState.isOpen;
        if (windowClosed) {
          logger.warn(
            { tenantId, chatId: saved.chat.id },
            '[WhatsApp Webhook] Window closed - not sending an automated reply'
          );
        }

        if (!windowClosed && verdict.allowed && !aiPolicy.claim(saved.chat.id)) {
          // Another message of this burst is already being answered; its writer
          // answers this one too.
          aiPolicy.noteMissed(saved.chat.id, said);
          replyWasCharged = true;
        } else if (!windowClosed && verdict.allowed) {
          claimed = true;
          // Human-like delay, and time for the rest of a burst to arrive.
          await new Promise((resolve) => setTimeout(resolve, 5000));

          // Everything that came in during the wait is part of the same burst.
          let latestText = [said, aiPolicy.takeMissed(saved.chat.id)].filter(Boolean).join('\n');

          // Zero-token fast-path for a customer's very first plain greeting ("Hi", "Hello").
          const fastGreeting = await aiService.tryFastGreetingReply(tenantId, { phone: from, message: latestText });
          let aiReplyResult = fastGreeting ? { reply: fastGreeting } : null;
          // What this reply was charged, so a failed generation can give it back.
          let aiCharge = null;
          let delivered = false;

          if (!aiReplyResult) {
            // Spent here, after the burst has been waited out, so a customer
            // sending three quick messages costs one credit, not three.
            const allowance = await require('./aiUsageService').tryConsume(tenantId, 'autopilot_reply');
            aiCharge = allowance.ok ? allowance.charge : null;
            replyWasCharged = allowance.ok;
            if (!allowance.ok) {
              logger.info({ tenantId, from }, '[WhatsApp Webhook] Monthly AI allowance used up - leaving the chat for a person');
              aiPolicy.release(saved.chat.id);
              claimed = false;
              await callPerson('AI credits are used up');
              continue;
            }
          }

          logger.info({ tenantId, from }, '[WhatsApp Webhook] Initiating AI auto-reply generation');

          // Broadcast AI typing state to WebSocket clients
          broadcastToTenant(tenantId, {
            type: 'WHATSAPP_AI_TYPING',
            chatId: saved.chat.id,
            typing: true
          });

          try {
            if (!aiReplyResult) {
              // Written again when the customer adds something meanwhile, so
              // they never get an answer to half of what they asked.
              for (let attempt = 0; attempt < 3; attempt += 1) {
                aiReplyResult = await aiService.generateWhatsappReply(
                  tenantId,
                  { phone: from, message: latestText },
                  { onHistoryError: (err) => logger.warn({ err }, 'Error fetching follow-up history for live webhook context') }
                );
                const more = attempt < 2 ? aiPolicy.takeMissed(saved.chat.id) : null;
                if (more === null) break;
                latestText = `${latestText}\n${more}`;
              }
            }

            const chatNow = await whatsappWebRepository.findChatById(tenantId, saved.chat.id);
            const aiStopped = !chatNow?.ai_enabled || chatNow.needs_human || chatNow.opted_out;
            if (aiStopped) {
              // An agent stepped in, or the customer said STOP, while it was written.
              if (aiCharge) await require('./aiUsageService').refund(tenantId, aiCharge).catch(() => {});
              aiCharge = null;
              replyWasCharged = false;
              logger.info({ tenantId, chatId: saved.chat.id }, '[WhatsApp Webhook] AI was switched off while it was writing - reply not sent');
            } else if (aiReplyResult && aiReplyResult.reply) {
              const parsed = aiPolicy.parseAiDirectives(aiReplyResult.reply);

              const sendItineraryPdf = async () => {
                if (!parsed.sendPdfQuotationId) return;
                try {
                  if (!(await require('./whatsappWebService').maySendItinerary(tenantId, saved.chat.id))) return;
                  const pdfRes = await require('./whatsappSendService').sendAiItinerary(tenantId, {
                    chat: saved.chat,
                    quotationId: parsed.sendPdfQuotationId,
                  });
                  if (pdfRes?.message) {
                    broadcastToTenant(tenantId, {
                      type: 'WHATSAPP_MESSAGE_RECEIVED',
                      chatId: saved.chat.id,
                      chat: saved.chat,
                      message: pdfRes.message,
                    });
                  }
                } catch (pdfErr) {
                  logger.warn({ err: pdfErr.message, tenantId, from, quotationId: parsed.sendPdfQuotationId }, '[WhatsApp Webhook] AI itinerary PDF auto-send failed');
                }
              };

              if (parsed.needsHuman) {
                logger.info({ tenantId, from }, '[WhatsApp Webhook] AI fallback triggered. Switching to human.');

                // Send the AI's handoff message before switching; a silent handover has none.
                if (!parsed.reply) {
                  if (aiCharge) await require('./aiUsageService').refund(tenantId, aiCharge).catch(() => {});
                  aiCharge = null;
                  replyWasCharged = false;
                } else try {
                  const handoffMsg = parsed.reply;
                  const mockBooking = { phone: from, bookingId: 'CHAT' };
                  const handoffRes = await whatsappService.sendWhatsAppMessage(mockBooking, settings, null, handoffMsg);
                  const handoffMsgId = handoffRes?.messages?.[0]?.id || null;
                  await whatsappRepo.saveMessage(
                    tenantId, from, 'outbound', handoffMsg,
                    saved.chat.customer_name || from, 0, handoffMsgId, 'sent', null, 'text', null, false, 'ai_bot'
                  );
                } catch (handoffErr) {
                  logger.warn({ err: handoffErr }, '[WhatsApp Webhook] Failed to send handoff message');
                }

                // Hand this chat to a human with needs_human = TRUE (matching Web/QR path).
                // Before the PDF: whatever a person does while it is on its way must stand.
                await whatsappWebRepository.flagChatForHuman(saved.chat.id, 'AI escalated: needs a human');
                delivered = true;
                await sendItineraryPdf();

                // Broadcast handoff notification to websocket clients
                broadcastToTenant(tenantId, {
                  type: 'WHATSAPP_HUMAN_HANDOFF_TRIGGERED',
                  chatId: saved.chat.id,
                  customerName: saved.chat.customer_name || from,
                  phone: from
                });
                // Reload chats to reflect the handover
                broadcastToTenant(tenantId, {
                  type: 'WHATSAPP_MESSAGE_RECEIVED',
                  chatId: saved.chat.id,
                  chat: { ...saved.chat, ai_enabled: false, needs_human: true },
                  message: null
                });

              } else if (parsed.reply) {
                const replyText = parsed.reply;
                logger.info({ tenantId, from, replyText }, '[WhatsApp Webhook] Sending automated AI response');

                // Send response via WhatsApp Service
                const mockBooking = { phone: from, bookingId: 'CHAT' };
                const sendResult = await whatsappService.sendWhatsAppMessage(
                  mockBooking,
                  settings,
                  null, // no media for auto-reply
                  replyText
                );

                const outboundMessageId = sendResult?.messages?.[0]?.id || null;
                delivered = true;

                // Save outbound message to DB
                const outboundSaved = await whatsappRepo.saveMessage(
                  tenantId,
                  from,
                  'outbound',
                  replyText,
                  saved.chat.customer_name || from,
                  0,
                  outboundMessageId,
                  'sent', null, 'text', null, false, 'ai_bot'
                );

                // Broadcast outbound message to websocket clients
                broadcastToTenant(tenantId, {
                  type: 'WHATSAPP_MESSAGE_RECEIVED',
                  chatId: outboundSaved.chat?.id,
                  chat: outboundSaved.chat,
                  message: outboundSaved.message
                });

                await sendItineraryPdf();
              }
            } else {
              // No answer came back, so it is not charged.
              if (aiCharge) await require('./aiUsageService').refund(tenantId, aiCharge).catch(() => {});
              aiCharge = null;
              replyWasCharged = false;
              logger.warn({ tenantId, from }, '[WhatsApp Webhook] AI returned no response or GEMINI_API_KEY is unconfigured. Triggering fallback handoff.');
              await callPerson('AI could not answer: needs a human');
              try {
                const fallbackMsg = `🙏 Thank you for contacting us! Our team has received your message and will assist you shortly.`;
                const mockBooking = { phone: from, bookingId: 'CHAT' };
                await whatsappService.sendWhatsAppMessage(mockBooking, settings, null, fallbackMsg);
                const outboundSaved = await whatsappRepo.saveMessage(
                  tenantId,
                  from,
                  'outbound',
                  fallbackMsg,
                  saved.chat.customer_name || from,
                  0,
                  null,
                  'sent', null, 'text', null, false, 'ai_bot'
                );
                broadcastToTenant(tenantId, {
                  type: 'WHATSAPP_MESSAGE_RECEIVED',
                  chatId: outboundSaved.chat?.id,
                  chat: outboundSaved.chat,
                  message: outboundSaved.message
                });
              } catch (fbErr) {
                logger.warn({ err: fbErr }, '[WhatsApp Webhook] Failed to send fallback handoff message');
              }
            }
          } catch (aiErr) {
            logger.error({ err: aiErr }, '[WhatsApp Webhook] Error during AI auto-reply processing');
            if (!delivered) await callPerson('AI reply could not be sent').catch(() => {});
            if (aiCharge && !delivered) await require('./aiUsageService').refund(tenantId, aiCharge).catch(() => {});
            replyWasCharged = replyWasCharged && delivered;
          } finally {
            aiPolicy.release(saved.chat.id);
            claimed = false;
            // Broadcast AI typing completed
            broadcastToTenant(tenantId, {
              type: 'WHATSAPP_AI_TYPING',
              chatId: saved.chat.id,
              typing: false
            });
          }
          await require('./whatsappWebService').answerMissedMessages(tenantId, saved.chat.id);
        }
      } catch (aiErr) {
        logger.error({ err: aiErr }, '[WhatsApp Webhook] Error during AI auto-reply processing');
        if (claimed) {
          // Kept, the claim would silence the AI on this chat until a restart.
          aiPolicy.release(saved.chat.id);
          await callPerson('AI reply could not be sent').catch(() => {});
        }
      }

      // Best-effort lead auto-fill (trip, travellers, date, name, pickup) in
      // BOTH AI Mode and Human Mode. Non-informative messages ("hi", "ok") are
      // filtered out before spending AI quota.
      if (text && text.trim().length > 1) {
        try {
          const leadService = require('./leadService');
          await leadService.autoFillFromChatHistory(tenantId, from, { latestMessage: said, coveredByReply: replyWasCharged });
        } catch (fillErr) {
          logger.warn({ err: fillErr }, '[WhatsApp Webhook] Lead auto-fill from conversation failed');
        }
      }
    }

    // Handle Status Updates (sent, delivered, read)
    for (const statusObj of value.statuses || []) {
      const messageId = statusObj.id;
      const status = statusObj.status; // 'sent', 'delivered', 'read' or 'failed'

      logger.info({ tenantId, messageId, status }, '[WhatsApp Webhook] Processing status update');

      // Update message status in the DB
      const updatedMessage = await whatsappRepo.updateMessageStatus(tenantId, messageId, status);
      if (updatedMessage) {
        logger.info({ messageId, status, chatId: updatedMessage.chat_id }, '[WhatsApp Webhook] Message status updated in database');
        // Broadcast the status update to WebSocket clients
        broadcastToTenant(tenantId, {
          type: 'WHATSAPP_STATUS_UPDATED',
          messageId,
          status,
          chatId: updatedMessage.chat_id
        });
      } else {
        logger.warn({ messageId, status }, '[WhatsApp Webhook] Message ID not found in database, status update skipped');
      }
    }
  }
}

module.exports = { processIncomingWebhook, normalizePhone };
