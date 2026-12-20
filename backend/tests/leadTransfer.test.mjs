import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

const leadService = appRequire('../services/leadService');
const leadTransferService = appRequire('../services/leadTransferService');
const whatsappWebRepo = appRequire('../repositories/whatsappWebRepository');
const { createTenant, createUser, resetTenantData } = helpers;

describe('Lead Handover / Transfer workflow', () => {
  let tenant;
  let rishab;
  let rahul;
  let prem;
  let restrictedMember;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
    rishab = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name: 'Rishab' });
    rahul = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name: 'Rahul' });
    prem = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name: 'Prem' });
    restrictedMember = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name: 'Blocked User' });
    await db.query(`UPDATE users SET is_restricted = TRUE WHERE id = $1`, [restrictedMember.id]);
  });

  it('excludes restricted users from transfer candidates', async () => {
    const candidates = await leadTransferService.listCandidates(tenant.tenantId);
    const names = candidates.map((c) => c.name);
    expect(names).toContain('Rishab');
    expect(names).toContain('Rahul');
    expect(names).toContain('Prem');
    expect(names).not.toContain('Blocked User');
  });

  it('keeps old owner until accepted, supports target decline + pickup by another teammate, and logs timeline', async () => {
    const lead = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Karan', phone: '9876500901', interest: 'Manali', assignedTo: 'Rishab' },
      'Rishab'
    );

    // Link a WhatsApp chat to this lead so we verify chat assignment sync on Accept
    const chat = await whatsappWebRepo.createChat(tenant.tenantId, {
      phone: '919876500901',
      jid: '919876500901@s.whatsapp.net',
      customerName: 'Karan',
      leadId: lead.id,
      lastMessage: 'Hi',
      aiEnabled: false,
    });
    await whatsappWebRepo.assignChat(tenant.tenantId, chat.id, 'Rishab');
    const chatId = chat.id;

    // Restricted target rejected
    await expect(
      leadTransferService.requestTransfer(
        tenant.tenantId,
        lead.leadId,
        { toUserId: restrictedMember.id, reason: 'Off tomorrow' },
        rishab
      )
    ).rejects.toMatchObject({ status: 400 });

    // Valid transfer request from Rishab -> Rahul
    const reqRes = await leadTransferService.requestTransfer(
      tenant.tenantId,
      lead.leadId,
      { toUserId: rahul.id, reason: 'Going on leave, call 4 PM' },
      rishab
    );
    expect(reqRes.lead.assignedTo).toBe('Rishab');
    expect(reqRes.lead.pendingTransfer).toMatchObject({
      fromUserName: 'Rishab',
      toUserName: 'Rahul',
      reason: 'Going on leave, call 4 PM',
    });

    // Appears in Lead Pool transfers for the whole team
    const pool = await leadTransferService.getCombinedLeadPool(tenant.tenantId);
    expect(pool.transfers.some((t) => t.leadId === lead.leadId && t.toUserName === 'Rahul')).toBe(true);

    // Duplicate transfer request rejected
    await expect(
      leadTransferService.requestTransfer(
        tenant.tenantId,
        lead.leadId,
        { toUserId: prem.id, reason: 'Duplicate attempt' },
        rishab
      )
    ).rejects.toMatchObject({ status: 409 });

    // Self-accept rejected
    await expect(
      leadTransferService.acceptTransfer(tenant.tenantId, lead.leadId, rishab)
    ).rejects.toMatchObject({ status: 400 });

    // Rahul declines -> still remains Rishab's lead & open in Pool
    const decRes = await leadTransferService.declineTransfer(
      tenant.tenantId,
      lead.leadId,
      { reason: 'Busy with Kedarnath group' },
      rahul
    );
    expect(decRes.transfer.declinedByTarget).toBe(true);
    expect(decRes.lead.assignedTo).toBe('Rishab');

    // Prem picks/accepts instead!
    const accRes = await leadTransferService.acceptTransfer(tenant.tenantId, lead.leadId, prem);
    expect(accRes.lead.assignedTo).toBe('Prem');
    expect(accRes.lead.pendingTransfer).toBeNull();

    // Linked WhatsApp chat also moved to Prem
    const { rows: updatedChat } = await db.query(`SELECT assigned_to FROM whatsapp_chats WHERE id = $1`, [chatId]);
    expect(updatedChat[0].assigned_to).toBe('Prem');

    // Second concurrent accept fails with 409
    await expect(
      leadTransferService.acceptTransfer(tenant.tenantId, lead.leadId, rahul)
    ).rejects.toMatchObject({ status: 409 });

    // Timeline logs capture the full handover story
    const logs = await leadService.getFollowUps(tenant.tenantId, lead.leadId);
    const notes = logs.map((l) => l.note).join('\n');
    expect(notes).toContain('Transfer requested by *Rishab* for *Rahul*');
    expect(notes).toContain('Transfer declined by *Rahul*');
    expect(notes).toContain('Transfer requested by *Rishab* for *Rahul*, accepted by *Prem*');
  });

  it('auto-clears pending transfer when Admin directly reassigns or requester cancels', async () => {
    const lead = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Sonia', phone: '9876500902', assignedTo: 'Rishab' },
      'Rishab'
    );

    await leadTransferService.requestTransfer(
      tenant.tenantId,
      lead.leadId,
      { toUserId: rahul.id, reason: 'Away for afternoon' },
      rishab
    );

    // Admin directly overrides assignment
    await leadService.updateLead(tenant.tenantId, lead.leadId, { assignedTo: 'Prem' }, 'Admin');
    const afterOverride = await leadService.getLeadById(tenant.tenantId, lead.leadId);
    expect(afterOverride.assignedTo).toBe('Prem');
    expect(afterOverride.pendingTransfer).toBeNull();

    // Prem requests new transfer, then cancels
    await leadTransferService.requestTransfer(
      tenant.tenantId,
      lead.leadId,
      { reason: 'Need coverage' },
      prem
    );
    const cancelled = await leadTransferService.cancelTransfer(tenant.tenantId, lead.leadId, prem);
    expect(cancelled.lead.assignedTo).toBe('Prem');
    expect(cancelled.lead.pendingTransfer).toBeNull();
  });

  it('forbids closed leads or another team member requesting transfer of someone else lead', async () => {
    const lead = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Meera', phone: '9876500903', assignedTo: 'Rishab' },
      'Rishab'
    );

    await expect(
      leadTransferService.requestTransfer(
        tenant.tenantId,
        lead.leadId,
        { toUserId: prem.id, reason: 'Trying to steal lead' },
        rahul
      )
    ).rejects.toMatchObject({ status: 403 });

    await leadService.updateStage(tenant.tenantId, lead.leadId, 'Lost', 'Rishab');
    await expect(
      leadTransferService.requestTransfer(
        tenant.tenantId,
        lead.leadId,
        { toUserId: prem.id, reason: 'Too late' },
        rishab
      )
    ).rejects.toMatchObject({ status: 400 });
  });
});
