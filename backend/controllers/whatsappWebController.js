const whatsappWebService = require('../services/whatsappWebService');
const whatsappWebRepository = require('../repositories/whatsappWebRepository');
const whatsappWindow = require('../services/whatsappWindowService');
const r2Service = require('../services/r2Service');
const whatsappSendService = require('../services/whatsappSendService');
const templateRepo = require('../repositories/whatsappTemplateRepository');
const itineraryPdfService = require('../services/itineraryPdfService');
const aiService = require('../services/aiService');
const hotelRepository = require('../repositories/hotelRepository');
const leadRepository = require('../repositories/leadRepository');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getStatus(req, res, next) {
  try {
    const status = await whatsappWebService.getSessionStatus(req.user.tenantId);
    res.json(status);
  } catch (err) {
    next(err);
  }
}

/** Everything the Settings page needs to explain the WhatsApp setup in one
 * place: what is live, what a reply will use, and what the AI may answer. */
async function getConnectionOverview(req, res, next) {
  try {
    res.json(await whatsappWebService.getConnectionOverview(req.user.tenantId));
  } catch (err) {
    next(err);
  }
}

/** Applies the AI on/off decision to every existing chat, which the
 * tenant-level default deliberately does not touch. */
async function setAiForAllChats(req, res, next) {
  try {
    const enabled = Boolean(req.body.enabled);
    const tenantId = req.user.tenantId;
    const updated = await whatsappWebRepository.setAiEnabledForAllChats(tenantId, enabled);

    // When an owner hands existing conversations to the AI, immediately
    // reply to recent chats where the customer is already waiting instead
    // of leaving them unanswered until the customer writes again.
    if (enabled) {
      setImmediate(() => {
        whatsappWebService.catchUpWaitingChats(tenantId).catch((err) => {
          req.log?.warn?.({ err, tenantId }, 'Catch-up AI pass after setAiForAllChats failed');
        });
      });
    }

    res.json({ updated, enabled });
  } catch (err) {
    next(err);
  }
}

async function startSession(req, res, next) {
  try {
    const fresh = req.body?.fresh === true || req.body?.fresh === 'true';
    const tenantId = req.user.tenantId;

    if (!fresh && whatsappWebService.hasLiveSocket(tenantId)) {
      return res.json(await whatsappWebService.getSessionStatus(tenantId));
    }

    await whatsappWebService.initWhatsAppSession(tenantId, true, { resetAuth: fresh });

    // Wait briefly (up to ~6s) so live WA Web version fetch + any pre-QR retry
    // has time to produce the QR code on the very first click.
    let status = await whatsappWebService.getSessionStatus(tenantId);
    for (let i = 0; i < 30 && status.status === 'connecting' && !status.qrCode; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      status = await whatsappWebService.getSessionStatus(tenantId);
      if (status.status === 'qrcode' || status.status === 'connected' || status.status === 'disconnected') break;
    }

    res.json(status);
  } catch (err) {
    next(err);
  }
}

async function disconnect(req, res, next) {
  try {
    const result = await whatsappWebService.disconnectSession(req.user.tenantId);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function toggleAiAutopilot(req, res, next) {
  try {
    const { enabled } = req.body;
    await whatsappWebRepository.setAutopilotDefault(req.user.tenantId, enabled);
    res.json({ success: true, aiAutopilotEnabled: Boolean(enabled) });
  } catch (err) {
    next(err);
  }
}

/** Whether numbers saved in the agent's phone are left out of the CRM. */
async function setIgnoreSavedContacts(req, res, next) {
  try {
    const enabled = req.body.enabled === true || req.body.enabled === 'true';
    await whatsappWebRepository.setIgnoreSavedContacts(req.user.tenantId, enabled);
    res.json({ success: true, ignoreSavedContacts: enabled });
  } catch (err) {
    next(err);
  }
}

async function listChats(req, res, next) {
  try {
    const {
      search,
      filter = 'all',
      focusNoTrip,
      focusNoDate,
      focusSoon,
      focusPast,
      agentFilter = '',
      includeCounts,
    } = req.query;
    const rawLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 100;
    const rawOffset = Number.parseInt(req.query.offset, 10);
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;
    const shouldIncludeCounts = includeCounts !== 'false' && includeCounts !== '0';

    const listPromise = whatsappWebRepository.listChats(req.user.tenantId, search, req.user, {
      limit: limit + 1,
      offset,
      filter,
      focusNoTrip: focusNoTrip === 'true' || focusNoTrip === '1',
      focusNoDate: focusNoDate === 'true' || focusNoDate === '1',
      focusSoon: focusSoon === 'true' || focusSoon === '1',
      focusPast: focusPast === 'true' || focusPast === '1',
      agentFilter,
    });
    const countsPromise = shouldIncludeCounts
      ? whatsappWebRepository.getChatCounts(req.user.tenantId, search, req.user)
      : Promise.resolve(null);

    const [rows, counts] = await Promise.all([listPromise, countsPromise]);
    const hasMore = rows.length > limit;
    res.json({
      chats: rows.slice(0, limit),
      hasMore,
      ...(counts ? { counts } : {}),
    });
  } catch (err) {
    next(err);
  }
}

async function deleteChat(req, res, next) {
  try {
    const { chatId } = req.params;
    if (!UUID_RE.test(chatId)) {
      return res.status(400).json({ message: 'Invalid chat ID.' });
    }
    const deleted = await whatsappWebRepository.deleteChat(req.user.tenantId, chatId);
    if (!deleted) return res.status(404).json({ message: 'Chat not found' });

    try {
      const websocketService = require('../services/websocketService');
      websocketService.broadcastToTenant(req.user.tenantId, {
        type: 'WHATSAPP_CHATS_UPDATED',
        chatId: deleted.id,
      });
    } catch {}

    res.json({ success: true, chatId: deleted.id });
  } catch (err) {
    next(err);
  }
}

async function assignChat(req, res, next) {
  try {
    const { chatId } = req.params;
    const { assignedTo } = req.body;
    const chat = await whatsappWebRepository.assignChat(req.user.tenantId, chatId, assignedTo);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    try {
      const websocketService = require('../services/websocketService');
      websocketService.broadcastToTenant(req.user.tenantId, {
        type: 'WHATSAPP_CHAT_ASSIGNED',
        chatId: chat.id,
        assignedTo: chat.assigned_to,
        leadId: chat.lead_id,
      });
      websocketService.broadcastToTenant(req.user.tenantId, {
        type: 'WHATSAPP_CHATS_UPDATED',
        chatId: chat.id,
      });
    } catch (wsErr) {}

    res.json({ message: 'Chat assigned successfully', chat });
  } catch (err) {
    next(err);
  }
}

async function addChatFollowUp(req, res, next) {
  try {
    const { chatId } = req.params;
    const { note, activityType, nextFollowUpDate, markDone } = req.body;
    if (!note || !note.trim()) {
      return res.status(400).json({ message: 'Follow-up note is required.' });
    }
    const followUp = await whatsappWebRepository.insertChatFollowUp(req.user.tenantId, chatId, {
      note: note.trim(),
      activityType: activityType || 'call',
      nextFollowUpDate,
      createdBy: req.user.name || req.user.email || 'Agent',
      markDone: Boolean(markDone),
    });
    res.status(201).json({ message: 'Follow-up created', followUp });
  } catch (err) {
    next(err);
  }
}

async function getChatFollowUps(req, res, next) {
  try {
    const { chatId } = req.params;
    const followUps = await whatsappWebRepository.listChatFollowUps(req.user.tenantId, chatId);
    res.json(followUps || []);
  } catch (err) {
    next(err);
  }
}

async function getChatMessages(req, res, next) {
  try {
    const { chatId } = req.params;
    // Paging: newest `limit` messages, or the page before message `before`.
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
    const before = typeof req.query.before === 'string' && UUID_RE.test(req.query.before) ? req.query.before : null;

    // Reset unread count
    await whatsappWebRepository.clearUnread(req.user.tenantId, chatId);

    let chat = await whatsappWebRepository.getChatWithContext(req.user.tenantId, chatId);
    const page = await whatsappWebRepository.listMessages(req.user.tenantId, chatId, { limit, beforeId: before });
    // Stored media is a private reference; each read gets short-lived links.
    const messages = page.messages.map((m) => ({ ...m, media_url: r2Service.resolveMediaUrl(m.media_url) }));

    // If chat row was merged into another ID, resolve context from messages
    if (!chat && messages.length > 0) {
      const canonicalChatId = messages[messages.length - 1].chat_id;
      chat = await whatsappWebRepository.getChatWithContext(req.user.tenantId, canonicalChatId);
    }
    // Neither a chat nor any messages under this id for this tenant.
    if (!chat && messages.length === 0) return res.status(404).json({ message: 'Chat not found' });

    // If chat has no linked lead, try to link an existing lead by phone (skip if marked Not a Lead)
    if (chat && !chat.lead_id && !chat.is_non_lead) {
      const leadId = await whatsappWebRepository.findLeadIdByPhone(req.user.tenantId, chat.phone);
      if (leadId) {
        await whatsappWebRepository.setChatLeadId(req.user.tenantId, chat.id, leadId);
        chat = await whatsappWebRepository.getChatWithContext(req.user.tenantId, chat.id);
      }
    }

    // The agent needs to know what WhatsApp will actually accept here before
    // they type, not after the send silently fails.
    res.json({ chat, messages, hasMore: page.hasMore, window: chat ? whatsappWindow.toClientWindow(chat) : null });
  } catch (err) {
    next(err);
  }
}

async function createLeadFromChat(req, res, next) {
  try {
    const { chatId } = req.params;
    let chat = await whatsappWebRepository.getChatWithContext(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    if (chat.lead_id) {
      return res.json({ message: 'Lead already linked', chat });
    }

    const leadService = require('../services/leadService');
    const existingNonLead = await leadRepository.getNonLeadByPhone(req.user.tenantId, chat.phone);
    if (existingNonLead?.lead_id) {
      const { query } = require('../config/db');
      const { rows } = await query(
        `SELECT lead_id FROM leads WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
        [req.user.tenantId, existingNonLead.lead_id]
      );
      if (rows[0]?.lead_id) {
        await leadService.restoreFromNotALead(req.user.tenantId, rows[0].lead_id);
        chat = await whatsappWebRepository.getChatWithContext(req.user.tenantId, chat.id);
        return res.status(201).json({ message: 'Lead restored and linked', chat });
      }
    }
    await leadRepository.removeNonLeadByPhone(req.user.tenantId, chat.phone).catch(() => {});

    const assignedTo = chat.assigned_to || (req.user?.role === 'TEAM_MEMBER' ? req.user.name : null);
    const created = await whatsappWebRepository.createLeadFromWhatsapp(req.user.tenantId, {
      customerName: chat.saved_contact_name || chat.customer_name || '',
      phone: chat.phone,
      assignedTo,
    });

    if (created?.id) {
      await whatsappWebRepository.setChatLeadId(req.user.tenantId, chat.id, created.id);
      if (assignedTo && !chat.assigned_to) {
        await whatsappWebRepository.assignChat(req.user.tenantId, chat.id, assignedTo);
      }
      chat = await whatsappWebRepository.getChatWithContext(req.user.tenantId, chat.id);

      try {
        const websocketService = require('../services/websocketService');
        websocketService.broadcastToTenant(req.user.tenantId, {
          type: 'LEAD_CREATED',
          leadId: created.id,
          leadCode: created.leadCode,
          assignedTo,
        });
        websocketService.broadcastToTenant(req.user.tenantId, {
          type: 'WHATSAPP_CHATS_UPDATED',
          chatId: chat.id,
        });
      } catch (wsErr) {}

      // AI pre-fill of name/trip/pax/date from the conversation. It used to be
      // awaited here, so the agent's "Create lead" click sat for as long as the
      // model took - over ten seconds locally - with nothing on screen. It only
      // ever fills fields that are still empty, so running it after the reply
      // changes nothing about the result; the inbox's next poll picks it up.
      const { tenantId } = req.user;
      const { phone } = chat;
      setImmediate(async () => {
        try {
          const leadService = require('../services/leadService');
          await leadService.autoFillFromChatHistory(tenantId, phone);
        } catch (fillErr) {
          req.log?.warn({ err: fillErr, chatId }, 'AI lead auto-fill after create-lead failed');
        }
      });
    }

    res.json({ success: true, chat });
  } catch (err) {
    next(err);
  }
}

/**
 * Sends one customer message: text, up to eight attachments, or both.
 *
 * Each attachment becomes its own WhatsApp message, which is how WhatsApp
 * itself handles a multi-file send. The caption rides on the first one only -
 * repeating it under every photo reads as spam to the customer.
 *
 * Sends are sequential with a gap between them on purpose. Firing eight media
 * uploads at WhatsApp back-to-back from one account is exactly the burst
 * pattern that gets a number rate-limited or flagged.
 */
async function sendMessage(req, res, next) {
  try {
    const { chatId } = req.params;
    const { messageText, isVoiceNote, replyToMessageId } = req.body;
    const voiceNoteFlag = isVoiceNote === true || isVoiceNote === 'true';
    const files = req.files || [];

    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    const caption = String(messageText || '').trim();
    if (!files.length && !caption) {
      return res.status(400).json({ message: 'Nothing to send. Type a message or attach a file.' });
    }

    // Fails upfront with 400 (disconnected) or 409 (24h window closed) before
    // uploading/pacing attachments.
    await whatsappSendService.assertReadyToSend(req.user.tenantId, chat);

    let quotedCtx = {};
    if (replyToMessageId) {
      const targetMsg = await whatsappWebRepository.findMessageByRef(req.user.tenantId, chatId, replyToMessageId);
      if (targetMsg && !targetMsg.deleted_at) {
        const fallbackMedia = targetMsg.message_type === 'image'
          ? '📷 Photo'
          : targetMsg.message_type === 'video'
            ? '🎥 Video'
            : targetMsg.message_type === 'audio'
              ? '🎤 Voice Note'
              : targetMsg.message_type === 'document'
                ? '📄 Document'
                : 'Message';
        quotedCtx = {
          replyToMessageId: targetMsg.message_id,
          quotedDirection: targetMsg.direction,
          quotedSender: targetMsg.direction === 'outbound'
            ? (targetMsg.sender === 'ai_bot' ? 'AI Auto-Pilot' : 'You')
            : (chat.customer_name || chat.phone || 'Customer'),
          quotedText: String(targetMsg.message_text || '').trim().slice(0, 180) || fallbackMedia,
        };
      }
    }

    const results = [];

    if (!files.length) {
      results.push(
        await whatsappSendService.sendText(req.user.tenantId, {
          chat,
          messageText: caption,
          userId: req.user.userId,
          ...quotedCtx,
        })
      );
    } else {
      for (const [index, file] of files.entries()) {
        if (index > 0) {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }

        results.push(
          await whatsappSendService.sendText(req.user.tenantId, {
            chat,
            userId: req.user.userId,
            messageText: index === 0 ? caption : '',
            mediaBuffer: file.buffer,
            fileName: file.originalname,
            mimeType: file.mimetype,
            isVoiceNote: voiceNoteFlag,
            ...(index === 0 ? quotedCtx : {}),
          })
        );
      }
    }

    res.json({ success: true, sent: results.length, results });
  } catch (err) {
    next(err);
  }
}

async function toggleChatAi(req, res, next) {
  try {
    const { chatId } = req.params;
    const { enabled } = req.body;

    // The update below is tenant-scoped, so another tenant's chat was never
    // actually changed - but the response still said success, and a caller
    // could not tell "toggled" from "that chat is not yours". Look first.
    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });
    if (enabled && chat.opted_out) {
      return res.status(409).json({ message: 'This customer sent STOP, so AI cannot message them. You can still reply yourself.' });
    }
    if (enabled && await leadRepository.isNonLeadPhone(req.user.tenantId, chat.phone)) {
      return res.status(409).json({ message: 'This contact is marked Not a Lead. Restore the lead first to use AI on this chat.' });
    }

    await whatsappWebRepository.setChatAiEnabled(req.user.tenantId, chatId, enabled);

    // Handing a chat to AI mid-conversation should actually move it forward,
    // so if the customer is sitting on an unanswered message the AI replies
    // straight away instead of waiting for them to write again. Never fatal:
    // the toggle itself has already succeeded by this point.
    let catchUp = { sent: false, reason: 'not_requested' };
    if (Boolean(enabled)) {
      catchUp = await whatsappWebService.startAiCatchUp(req.user.tenantId, chatId);
    }

    res.json({ success: true, aiEnabled: Boolean(enabled), catchUp });
  } catch (err) {
    next(err);
  }
}

async function sendItineraryPdf(req, res, next) {
  try {
    const { chatId, tripName, itineraryText, quotationId } = req.body;
    if (!chatId || (!quotationId && (!tripName || !itineraryText))) {
      return res.status(400).json({ message: 'chatId and either quotationId or (tripName and itineraryText) are required.' });
    }

    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    const result = await whatsappSendService.sendQuotationPdf(req.user.tenantId, {
      chat,
      quotationId: quotationId || null,
      tripName,
      itineraryText,
      userId: req.user.userId,
      sender: 'agent',
    });

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}


/**
 * Returns an AI draft for the agent to read, edit and send themselves.
 * Deliberately does not touch the socket - nothing here reaches the customer.
 */
async function aiSuggest(req, res, next) {
  try {
    const { chatId } = req.params;
    const { draft = '', mode = 'suggest' } = req.body;

    // Everything except 'suggest' rewrites something the agent typed, so it
    // needs that text to exist.
    const REWRITE_MODES = ['improve', 'shorten', 'friendly', 'professional', 'hinglish'];
    if (REWRITE_MODES.includes(mode) && !draft.trim()) {
      return res.status(400).json({ message: 'Type a message first, then ask AI to rewrite it.' });
    }
    if (mode !== 'suggest' && !REWRITE_MODES.includes(mode)) {
      return res.status(400).json({ message: 'Unknown AI action.' });
    }

    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    if (!aiService.isConfigured()) {
      return res.status(503).json({ message: 'AI is not configured. Add a Gemini API key in your environment.' });
    }

    const lastInbound = await whatsappWebRepository.getLastInboundMessage(req.user.tenantId, chatId);

    const { suggestion } = await aiService.suggestWhatsappDraft(req.user.tenantId, {
      phone: chat.phone,
      mode,
      draft,
      lastCustomerMessage: lastInbound,
    });

    if (!suggestion) {
      return res.status(502).json({ message: 'AI could not produce a suggestion. Please try again.' });
    }

    res.json({ suggestion });
  } catch (err) {
    next(err);
  }
}

/* ------------------------------------------------------------------ *
 * Quick replies - canned messages an agent inserts with "/shortcut"
 * ------------------------------------------------------------------ */

async function listQuickReplies(req, res, next) {
  try {
    const quickReplies = await whatsappWebRepository.listQuickReplies(req.user.tenantId);
    res.json({ quickReplies });
  } catch (err) {
    next(err);
  }
}

async function startChat(req, res, next) {
  try {
    const { phone, message, createIfMissing = false } = req.body;
    if (!phone) return res.status(400).json({ message: 'phone is required.' });
    if (!whatsappSendService.isDialablePhone(phone)) {
      return res.status(400).json({ message: 'Enter a valid phone number (10 to 15 digits).' });
    }

    const normalized = whatsappSendService.toWhatsAppNumber(phone);
    const tenantId = req.user.tenantId;
    const trimmedMessage = typeof message === 'string' ? message.trim() : '';

    // Opening a chat from Leads / Bookings / Start Chat with no initial message
    // must NOT insert an empty ghost row into whatsapp_chats before anything
    // is actually sent or received. Return an in-memory draft carrying CRM context.
    if (!trimmedMessage && !createIfMissing) {
      const [transport, aiEnabled] = await Promise.all([
        whatsappSendService.chooseTransportForNewChat(tenantId),
        whatsappWebRepository.getAutopilotDefault(tenantId),
      ]);
      const resolved = await whatsappWebRepository.getDraftChatContext(tenantId, normalized, {
        transport,
        aiEnabled,
      });
      if (resolved.existingChatId) {
        return res.json({ success: true, chatId: resolved.existingChatId });
      }
      return res.json({
        success: true,
        chatId: null,
        draftChat: resolved.draftChat,
        window: whatsappWindow.toClientWindow(resolved.draftChat),
      });
    }

    // Re-uses an existing chat, otherwise opens one on the connection that can
    // actually deliver (a Cloud-API-only tenant used to get a QR chat that
    // could never send). The last message is left for sendText to set, so a
    // rejected send does not leave a preview of a message that never went.
    const chat = await whatsappSendService.findOrStartChat(tenantId, {
      phone: normalized,
      aiEnabled: await whatsappWebRepository.getAutopilotDefault(tenantId),
    });

    if (trimmedMessage) {
      // Transport-aware: routes to Cloud API or the QR socket depending on
      // chat.transport, instead of always assuming the QR path.
      await whatsappSendService.assertReadyToSend(tenantId, chat);
      await whatsappSendService.sendText(tenantId, {
        chat,
        messageText: trimmedMessage,
        userId: req.user.userId,
      });
    }

    res.json({ success: true, chatId: chat.id });
  } catch (err) {
    next(err);
  }
}


/**
 * The ready-made messages an agent can send when the 24-hour window has shut.
 *
 * Seeded on first use, so an agency that has just connected is not staring at
 * an empty list at the exact moment it needs one.
 */
async function listSendableTemplates(req, res, next) {
  try {
    await templateRepo.seedStarterTemplates(req.user.tenantId);
    const templates = await templateRepo.getTemplates(req.user.tenantId);
    res.json({ templates });
  } catch (err) {
    next(err);
  }
}

async function sendTemplateMessage(req, res, next) {
  try {
    const { chatId } = req.params;
    const { templateId, variables } = req.body;

    if (!templateId) {
      return res.status(400).json({ message: 'Choose a message to send.' });
    }

    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found.' });

    const template = await templateRepo.getTemplateById(req.user.tenantId, templateId);
    if (!template) return res.status(404).json({ message: 'That message is no longer available.' });

    const result = await whatsappSendService.sendTemplate(req.user.tenantId, {
      chat,
      template,
      variables: { customer_name: chat.customer_name, ...(variables || {}) },
      userId: req.user.userId,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function forwardMessages(req, res, next) {
  try {
    const { messageIds, targetChatIds } = req.body || {};
    const outcome = await whatsappSendService.forwardMessages(req.user.tenantId, {
      messageIds,
      targetChatIds,
      userId: req.user.userId,
    });
    res.json({ success: true, ...outcome });
  } catch (err) {
    next(err);
  }
}

async function deleteMessages(req, res, next) {
  try {
    const { chatId } = req.params;
    const { messageIds, forEveryone = true } = req.body || {};
    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    const outcome = await whatsappSendService.deleteMessages(req.user.tenantId, {
      chat,
      messageIds,
      forEveryone: Boolean(forEveryone),
    });
    res.json({ success: true, ...outcome });
  } catch (err) {
    next(err);
  }
}

async function editMessage(req, res, next) {
  try {
    const { chatId, messageId } = req.params;
    const { messageText } = req.body || {};
    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    const message = await whatsappSendService.editMessage(req.user.tenantId, {
      chat,
      dbMessageId: messageId,
      newText: messageText,
    });
    res.json({ success: true, message });
  } catch (err) {
    next(err);
  }
}

async function addInternalNote(req, res, next) {
  try {
    const { chatId } = req.params;
    const text = String(req.body?.noteText || req.body?.messageText || '').trim();
    if (!text) {
      return res.status(400).json({ message: 'Internal note text is required.' });
    }

    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    const noteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const inserted = await whatsappWebRepository.insertMessage(req.user.tenantId, {
      chatId: chat.id,
      messageId: noteId,
      direction: 'internal',
      sender: 'internal_note',
      messageText: text,
      status: 'read',
      messageType: 'note',
      userId: req.user.userId,
    });

    const noteMessage = inserted?.message
      ? { ...inserted.message, agent_name: req.user.name || req.user.email || 'Agent' }
      : null;

    try {
      const websocketService = require('../services/websocketService');
      websocketService.broadcastToTenant(req.user.tenantId, {
        type: 'WHATSAPP_MESSAGE_RECEIVED',
        chatId: chat.id,
        phone: chat.phone,
        message: noteMessage,
      });
    } catch {}

    res.status(201).json({ success: true, message: noteMessage });
  } catch (err) {
    next(err);
  }
}

async function pinChat(req, res, next) {
  try {
    const { chatId } = req.params;
    const pinned = req.body?.pinned !== false;
    const chat = await whatsappWebRepository.setChatPinned(req.user.tenantId, chatId, pinned);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });
    res.json({ success: true, chat });
  } catch (err) {
    next(err);
  }
}

async function markChatUnread(req, res, next) {
  try {
    const { chatId } = req.params;
    const unreadCount = req.body?.unreadCount !== undefined ? req.body.unreadCount : 1;
    const chat = await whatsappWebRepository.setChatUnread(req.user.tenantId, chatId, unreadCount);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });
    res.json({ success: true, chat });
  } catch (err) {
    next(err);
  }
}

async function sendStayPhotos(req, res, next) {
  try {
    const { chatId } = req.params;
    const { hotelId, photoUrls, caption = '' } = req.body || {};

    if (!hotelId || !Array.isArray(photoUrls) || photoUrls.length === 0) {
      return res.status(400).json({ message: 'Please select a hotel and at least one stay photo.' });
    }

    const chat = await whatsappWebRepository.findChatById(req.user.tenantId, chatId);
    if (!chat) return res.status(404).json({ message: 'Chat not found' });

    await whatsappSendService.assertReadyToSend(req.user.tenantId, chat);

    const hotel = await hotelRepository.getHotelById(req.user.tenantId, hotelId);
    if (!hotel) return res.status(404).json({ message: 'Hotel not found.' });

    const allowedUrls = new Set([
      ...(Array.isArray(hotel.gallery_images) ? hotel.gallery_images : []),
      ...(Array.isArray(hotel.rooms_and_rates)
        ? hotel.rooms_and_rates.flatMap((r) => (Array.isArray(r?.imageUrls) ? r.imageUrls : []))
        : []),
    ]);

    const selected = [...new Set(photoUrls.map((u) => String(u || '').trim()))]
      .filter((u) => u && allowedUrls.has(u))
      .slice(0, 15);

    if (selected.length === 0) {
      return res.status(400).json({ message: 'Selected photos do not belong to this hotel.' });
    }

    const cleanCaption = String(caption || '').trim();
    const safeSlug = String(hotel.name || 'stay').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'stay';
    const results = [];

    for (let i = 0; i < selected.length; i += 1) {
      const url = selected[i];
      const loaded = await r2Service.readStoredBuffer(url);
      if (!loaded?.buffer) {
        return res.status(502).json({ message: `Could not load stay photo #${i + 1} from storage.` });
      }
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
      const mime = String(loaded.contentType || 'image/jpeg').split(';')[0].trim();
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      // Pass storedMediaRef so whatsappSendService/whatsappWebService reuses the
      // single master R2 object instead of uploading duplicate copies per customer.
      results.push(
        await whatsappSendService.sendText(req.user.tenantId, {
          chat,
          userId: req.user.userId,
          messageText: i === 0 ? cleanCaption : '',
          mediaBuffer: loaded.buffer,
          fileName: `${safeSlug}-${i + 1}.${ext}`,
          mimeType: mime,
          storedMediaRef: url,
        })
      );
    }

    res.json({ success: true, sent: results.length, results });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  setAiForAllChats,
  getConnectionOverview,
  listSendableTemplates,
  sendTemplateMessage,
  getStatus,
  startSession,
  disconnect,
  toggleAiAutopilot,
  setIgnoreSavedContacts,
  listChats,
  getChatMessages,
  createLeadFromChat,
  sendMessage,
  forwardMessages,
  deleteMessages,
  editMessage,
  addInternalNote,
  pinChat,
  markChatUnread,
  toggleChatAi,
  sendItineraryPdf,
  aiSuggest,
  listQuickReplies,
  startChat,
  assignChat,
  deleteChat,
  addChatFollowUp,
  getChatFollowUps,
  sendStayPhotos,
};
