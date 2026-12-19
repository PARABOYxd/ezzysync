import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const leadService = appRequire('../services/leadService');
const bookingService = appRequire('../services/bookingService');
const followUpRepository = appRequire('../repositories/followUpRepository');
const sqlSearch = appRequire('../utils/sqlSearch');

const { createTenant, resetTenantData } = helpers;

describe('Assigned & Unassigned filtering across Leads, Bookings, and Follow-ups', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  it('builds SQL predicates for unassigned sentinel vs staff names', () => {
    expect(sqlSearch.isUnassignedFilterValue('__unassigned__')).toBe(true);
    expect(sqlSearch.isUnassignedFilterValue('unassigned')).toBe(true);
    expect(sqlSearch.isUnassignedFilterValue('Payal')).toBe(false);

    const unassignedValues = ['t1'];
    const unassignedSql = sqlSearch.buildAssignedPredicate({
      columnExpr: 'assigned_to',
      value: '__unassigned__',
      values: unassignedValues,
      nextParamIndex: () => unassignedValues.length + 1,
    });
    expect(unassignedSql).toBe("NULLIF(TRIM(assigned_to), '') IS NULL");
    expect(unassignedValues).toEqual(['t1']);

    const staffValues = ['t1'];
    const staffSql = sqlSearch.buildAssignedPredicate({
      columnExpr: 'assigned_to',
      value: 'Payal_%',
      values: staffValues,
      nextParamIndex: () => staffValues.length + 1,
    });
    expect(staffSql).toBe("assigned_to ILIKE $2 ESCAPE '\\'");
    expect(staffValues).toEqual(['t1', '%Payal\\_\\%%']);
  });

  it('filters unassigned vs assigned leads across paged list, export, and pipeline', async () => {
    const unassigned = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Unassigned Lead', phone: '9876500501', assignedTo: '' },
      'admin',
    );
    const assigned = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Payal Lead', phone: '9876500502', assignedTo: 'Payal jain' },
      'admin',
    );

    const pagedUnassigned = await leadService.listLeadsPaged(tenant.tenantId, {
      assignedTo: '__unassigned__',
    });
    expect(pagedUnassigned.leads.map((l) => l.leadId)).toEqual([unassigned.leadId]);

    const exportUnassigned = await leadService.listLeadsForExport(tenant.tenantId, {
      assignedTo: '__unassigned__',
    });
    expect(exportUnassigned.map((l) => l.leadId)).toEqual([unassigned.leadId]);

    const pipelineUnassigned = await leadService.listLeadsForPipeline(tenant.tenantId, '__unassigned__');
    expect(pipelineUnassigned.map((l) => l.lead_id)).toEqual([unassigned.leadId]);

    const pagedAssigned = await leadService.listLeadsPaged(tenant.tenantId, {
      assignedTo: 'Payal jain',
    });
    expect(pagedAssigned.leads.map((l) => l.leadId)).toEqual([assigned.leadId]);
  });

  it('filters unassigned vs assigned follow-ups and bookings', async () => {
    const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const unassignedLead = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Unassigned Followup Lead', phone: '9876500601', assignedTo: '' },
      'admin',
    );
    await leadService.addFollowUp(tenant.tenantId, unassignedLead.leadId, {
      note: 'Call to assign owner',
      activityType: 'call',
      nextFollowUpDate: tomorrowIso,
      createdBy: 'admin',
    });

    const rishabLead = await leadService.createLead(
      tenant.tenantId,
      { customerName: 'Rishab Lead', phone: '9876500602', assignedTo: 'Rishab Jain' },
      'admin',
    );
    await leadService.addFollowUp(tenant.tenantId, rishabLead.leadId, {
      note: 'Rishab follow-up',
      activityType: 'call',
      nextFollowUpDate: tomorrowIso,
      createdBy: 'admin',
    });

    const unassignedBooking = await bookingService.createBooking(
      tenant.tenantId,
      {
        customerName: 'Unassigned Booking',
        phone: '9876500603',
        trip: 'Manali',
        departure: '2027-02-01',
        members: 2,
        pricePerPerson: 5000,
        teamMember: '',
      },
      'admin',
    );
    await bookingService.addFollowUp(tenant.tenantId, unassignedBooking.bookingId, {
      note: 'Booking unassigned follow-up',
      activityType: 'call',
      nextFollowUpDate: tomorrowIso,
      createdBy: 'admin',
    });

    const unassignedFollowUps = await followUpRepository.listDueFollowUps(tenant.tenantId, {
      assignedTo: '__unassigned__',
    });
    expect(unassignedFollowUps.map((f) => f.source_id).sort()).toEqual(
      [unassignedLead.leadId, unassignedBooking.bookingId].sort(),
    );
    expect(unassignedFollowUps.every((f) => f.assigned_to == null)).toBe(true);

    const rishabFollowUps = await followUpRepository.listDueFollowUps(tenant.tenantId, {
      assignedTo: 'Rishab Jain',
    });
    expect(rishabFollowUps.map((f) => f.source_id)).toEqual([rishabLead.leadId]);

    const unassignedBookings = await bookingService.listBookingsPaged(tenant.tenantId, {
      teamMember: '__unassigned__',
    });
    expect(unassignedBookings.bookings.map((b) => b.bookingId)).toEqual([unassignedBooking.bookingId]);
  });
});
