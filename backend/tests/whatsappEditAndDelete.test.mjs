import { describe, it, expect, beforeEach } from 'vitest';
import crypto from 'node:crypto';
import { db, appRequire, helpers } from './app.mjs';

const { query } = db;
const webRepo = appRequire('../repositories/whatsappWebRepository');
const webService = appRequire('../services/whatsappWebService');
const sendService = appRequire('../services/whatsappSendService');
const { createTenant, resetTenantData } = helpers;

describe('WhatsApp message edit and delete sync', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  async function seedChatWithMessage({
    phone = '919876543210',
    transport = 'web',
    direction = 'outbound',
    sender = 'agent',
    messageText = 'Original message',
    messageType = 'text',
    mediaUrl = null,
    sentAt = Math.floor(Date.now() / 1000),
    messageId = `wa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  } = {}) {
    const chat = await webRepo.createChat(tenant.tenantId, {
      phone,
      jid: `${phone}@s.whatsapp.net`,
      customerName: 'Test Traveller',
      leadId: null,
      lastMessage: messageText,
      aiEnabled: false,
      transport,
    });
    const inserted = await webRepo.insertMessage(tenant.tenantId, {
      chatId: chat.id,
      messageId,
      direction,
      sender,
      messageText,
      status: direction === 'outbound' ? 'sent' : 'received',
      messageType,
      mediaUrl,
      sentAt,
    });
    return { chat, msg: inserted.message };
  }

  it('syncs phone/customer editedMessage updates into message_text, edited_at, and chat preview', async () => {
    const { chat, msg } = await seedChatWithMessage({
      direction: 'outbound',
      messageText: 'Trip starts Friday',
      messageId: 'wa_edit_target_1',
    });

    const updated = await webService.handleRemoteEdit(tenant.tenantId, 'wa_edit_target_1', {
      editedMessage: {
        message: { extendedTextMessage: { text: 'Trip starts Saturday' } },
      },
    });

    expect(updated).toBeTruthy();
    expect(updated.id).toBe(msg.id);
    expect(updated.message_text).toBe('Trip starts Saturday');
    expect(updated.edited_at).toBeTruthy();

    const refreshedChat = await webRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshedChat.last_message).toBe('Trip starts Saturday');
  });

  it('decrypts WhatsApp SecretEncryptedMessage (MESSAGE_EDIT = 2) using stored messageSecret', async () => {
    const { proto } = appRequire('@whiskeysockets/baileys');
    const secretBuf = crypto.randomBytes(32);
    const targetMsgId = '3EB0SECRETEDIT001';
    const customerJid = '919876543210@s.whatsapp.net';
    const key0 = crypto.createHmac('sha256', Buffer.alloc(32)).update(secretBuf).digest();
    const sign = Buffer.concat([
      Buffer.from(targetMsgId),
      Buffer.from(customerJid),
      Buffer.from(customerJid),
      Buffer.from('Message Edit'),
      Buffer.from([1]),
    ]);
    const encKey = crypto.createHmac('sha256', key0).update(sign).digest();
    const iv = crypto.randomBytes(12);
    const innerProto = proto.Message.encode({
      editedMessage: { message: { conversation: 'Hi updated via SecretEncryptedMessage' } },
    }).finish();
    const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
    cipher.setAAD(Buffer.from(`${targetMsgId}\u0000${customerJid}`));
    const encPayload = Buffer.concat([cipher.update(innerProto), cipher.final(), cipher.getAuthTag()]);

    const { chat } = await seedChatWithMessage({
      direction: 'inbound',
      sender: 'customer',
      messageText: 'Hi',
      messageId: targetMsgId,
    });
    await webRepo.saveMessageSecret(tenant.tenantId, targetMsgId, secretBuf.toString('base64'));

    const res = await webService.handleSecretEncryptedEdit(
      tenant.tenantId,
      { user: { id: '919999999999:1@s.whatsapp.net' } },
      { key: { remoteJid: customerJid, fromMe: false } },
      {
        targetMessageKey: { id: targetMsgId, remoteJid: customerJid, fromMe: false },
        encPayload,
        encIv: iv,
        secretEncType: 2,
      }
    );

    expect(res).toBeTruthy();
    expect(res.message_text).toBe('Hi updated via SecretEncryptedMessage');
    expect(res.edited_at).toBeTruthy();

    const refreshedChat = await webRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshedChat.last_message).toBe('Hi updated via SecretEncryptedMessage');
  });

  it('decrypts outbound phone-sent (fromMe) SecretEncryptedMessage edit using own LID resolved via lidMapping', async () => {
    const { proto } = appRequire('@whiskeysockets/baileys');
    const secretBuf = crypto.randomBytes(32);
    const targetMsgId = '3EB0FROMMEEDIT002';
    const customerJid = '919876543210@s.whatsapp.net';
    const myPn = '918291861360@s.whatsapp.net';
    const myLid = '555666777888@lid';

    const key0 = crypto.createHmac('sha256', Buffer.alloc(32)).update(secretBuf).digest();
    const sign = Buffer.concat([
      Buffer.from(targetMsgId),
      Buffer.from(myLid),
      Buffer.from(myLid),
      Buffer.from('Message Edit'),
      Buffer.from([1]),
    ]);
    const encKey = crypto.createHmac('sha256', key0).update(sign).digest();
    const iv = crypto.randomBytes(12);
    const innerProto = proto.Message.encode({
      editedMessage: { message: { conversation: 'Hello edited from phone' } },
    }).finish();
    const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
    cipher.setAAD(Buffer.from(`${targetMsgId}\u0000${myLid}`));
    const encPayload = Buffer.concat([cipher.update(innerProto), cipher.final(), cipher.getAuthTag()]);

    const { chat } = await seedChatWithMessage({
      direction: 'outbound',
      sender: 'agent',
      messageText: 'Hello',
      messageId: targetMsgId,
    });
    await webRepo.saveMessageSecret(tenant.tenantId, targetMsgId, secretBuf.toString('base64'));

    const res = await webService.handleSecretEncryptedEdit(
      tenant.tenantId,
      {
        user: { id: '918291861360:42@s.whatsapp.net' },
        signalRepository: {
          lidMapping: {
            getLIDForPN: async (pn) => (pn === myPn ? myLid : null),
            getPNForLID: async () => null,
          },
        },
      },
      { key: { remoteJid: customerJid, fromMe: true } },
      {
        targetMessageKey: { id: targetMsgId, remoteJid: customerJid, fromMe: true },
        encPayload,
        encIv: iv,
        secretEncType: 2,
      }
    );

    expect(res).toBeTruthy();
    expect(res.message_text).toBe('Hello edited from phone');
    expect(res.edited_at).toBeTruthy();

    const refreshedChat = await webRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshedChat.last_message).toBe('Hello edited from phone');
  });

  it('syncs remote phone/customer REVOKE deletes into CRM soft-delete state', async () => {
    const { chat } = await seedChatWithMessage({
      direction: 'inbound',
      sender: 'customer',
      messageText: 'Cancel please',
      messageId: 'wa_revoke_target_1',
    });

    const deleted = await webService.handleRemoteRevoke(tenant.tenantId, 'wa_revoke_target_1');
    expect(deleted).toBeTruthy();
    expect(deleted.deleted_at).toBeTruthy();

    const { rows } = await query('SELECT message_text, deleted_at FROM whatsapp_messages WHERE id = $1', [deleted.id]);
    expect(rows[0].message_text).toBe('');
    expect(rows[0].deleted_at).toBeTruthy();

    const refreshedChat = await webRepo.findChatById(tenant.tenantId, chat.id);
    expect(refreshedChat.last_message).toBe('🚫 Message deleted');
  });

  it('allows CRM edit on recent outbound QR text messages and rejects invalid targets', async () => {
    const origEdit = webService.editSentMessage;
    const sentCalls = [];
    webService.editSentMessage = async (_t, payload) => {
      sentCalls.push(payload);
      return true;
    };

    try {
      const { chat, msg } = await seedChatWithMessage({
        phone: '919876543211',
        messageText: 'Price is 12000',
        messageId: 'wa_crm_edit_1',
      });

      const edited = await sendService.editMessage(tenant.tenantId, {
        chat,
        dbMessageId: msg.id,
        newText: 'Price is 11500',
      });
      expect(sentCalls).toHaveLength(1);
      expect(sentCalls[0].whatsappMessageId).toBe('wa_crm_edit_1');
      expect(edited.message_text).toBe('Price is 11500');
      expect(edited.edited_at).toBeTruthy();

      // Reject > 15 minutes old
      const oldSec = Math.floor((Date.now() - 20 * 60 * 1000) / 1000);
      const { chat: oldChat, msg: oldMsg } = await seedChatWithMessage({
        phone: '919876543212',
        messageText: 'Old msg',
        sentAt: oldSec,
        messageId: 'wa_crm_edit_old',
      });
      await expect(
        sendService.editMessage(tenant.tenantId, { chat: oldChat, dbMessageId: oldMsg.id, newText: 'Too late' })
      ).rejects.toThrow(/15 minutes/i);

      // Reject inbound customer message
      const { chat: inChat, msg: inMsg } = await seedChatWithMessage({
        phone: '919876543213',
        direction: 'inbound',
        sender: 'customer',
        messageText: 'Customer msg',
        messageId: 'wa_crm_edit_in',
      });
      await expect(
        sendService.editMessage(tenant.tenantId, { chat: inChat, dbMessageId: inMsg.id, newText: 'Tamper' })
      ).rejects.toThrow(/own sent messages/i);

      // Reject Cloud API chat
      const { chat: cloudChat, msg: cloudMsg } = await seedChatWithMessage({
        phone: '919876543214',
        transport: 'cloud_api',
        messageText: 'Cloud msg',
        messageId: 'wa_crm_edit_cloud',
      });
      await expect(
        sendService.editMessage(tenant.tenantId, { chat: cloudChat, dbMessageId: cloudMsg.id, newText: 'Update' })
      ).rejects.toThrow(/Cloud API/i);
    } finally {
      webService.editSentMessage = origEdit;
    }
  });

  it('deleteMessages revokes outbound QR messages only when forEveryone=true and skips remote revoke for Delete for me', async () => {
    const origDelete = webService.deleteMessageForEveryone;
    const revokeCalls = [];
    webService.deleteMessageForEveryone = async (_t, payload) => {
      revokeCalls.push(payload);
      return true;
    };

    try {
      const { chat, msg: outMsg } = await seedChatWithMessage({
        phone: '919876543215',
        direction: 'outbound',
        messageText: 'To delete locally',
        messageId: 'wa_del_local_1',
      });
      const inRes = await webRepo.insertMessage(tenant.tenantId, {
        chatId: chat.id,
        messageId: 'wa_del_in_1',
        direction: 'inbound',
        sender: 'customer',
        messageText: 'Customer msg',
        status: 'received',
      });

      const resMe = await sendService.deleteMessages(tenant.tenantId, {
        chat,
        messageIds: [outMsg.id, inRes.message.id],
        forEveryone: false,
      });
      expect(resMe.deletedCount).toBe(2);
      expect(resMe.revokedCount).toBe(0);
      expect(revokeCalls).toHaveLength(0);
    } finally {
      webService.deleteMessageForEveryone = origDelete;
    }
  });
});
