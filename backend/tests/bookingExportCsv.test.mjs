import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const bookingService = appRequire('../services/bookingService');
const bookingController = appRequire('../controllers/bookingController');
const { createTenant, resetTenantData } = helpers;

describe('Bookings CSV export (filtered & unfiltered, no pagination limit)', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  it('exports all bookings when unfiltered and honors active filters without pagination cap', async () => {
    for (let i = 1; i <= 14; i += 1) {
      await bookingService.createBooking(
        tenant.tenantId,
        {
          customerName: `Guest ${i}`,
          phone: `98765020${String(i).padStart(2, '0')}`,
          trip: i % 2 === 0 ? 'Manali' : 'Kashmir',
          departure: i <= 6 ? '2027-03-10' : '2027-04-15',
          members: 2,
          pricePerPerson: 5000,
          travelStatus: i <= 5 ? 'Booked' : 'Confirming',
          teamMember: i <= 7 ? 'Payal' : 'Amit',
        },
        'admin@test.com'
      );
    }

    // Even if page/limit are passed, export returns every matching row.
    const all = await bookingService.listBookingsForExport(tenant.tenantId, { page: 2, limit: 5 });
    expect(all).toHaveLength(14);

    // Status filter
    const onlyBooked = await bookingService.listBookingsForExport(tenant.tenantId, { status: 'Booked' });
    expect(onlyBooked).toHaveLength(5);
    expect(onlyBooked.every((b) => b.travelStatus === 'Booked')).toBe(true);

    // Combined filters: trip + teamMember
    const manaliPayal = await bookingService.listBookingsForExport(tenant.tenantId, {
      trip: 'Manali',
      teamMember: 'Payal',
    });
    expect(manaliPayal).toHaveLength(3); // i = 2, 4, 6
    expect(manaliPayal.every((b) => b.trip === 'Manali' && b.teamMember === 'Payal')).toBe(true);

    // Departure range filter
    const marchDepartures = await bookingService.listBookingsForExport(tenant.tenantId, {
      departureFrom: '2027-03-01',
      departureTo: '2027-03-31',
    });
    expect(marchDepartures).toHaveLength(6);

    // Search filter
    const guest12 = await bookingService.listBookingsForExport(tenant.tenantId, { search: '9876502012' });
    expect(guest12).toHaveLength(1);
    expect(guest12[0].customerName).toBe('Guest 12');
  });

  it('exports only selected CSV columns including assigned, pickup, sharing, and per price', async () => {
    await bookingService.createBooking(
      tenant.tenantId,
      {
        customerName: 'Aarav',
        phone: '9876502099',
        trip: 'Spiti',
        departure: '2027-05-01',
        members: 3,
        boysCount: 2,
        girlsCount: 1,
        pricePerPerson: 7500,
        travelStatus: 'Booked',
        teamMember: 'Payal',
        pickup: 'Chandigarh ISBT',
        sharingType: 'Triple',
      },
      'admin@test.com'
    );

    let body = '';
    let statusCode = 200;
    const res = {
      setHeader: () => {},
      status: (c) => { statusCode = c; return res; },
      json: (d) => { body = d; },
      send: (d) => { body = d; },
    };

    await bookingController.exportCSV({
      user: { tenantId: tenant.tenantId, role: 'ADMIN', name: 'Admin' },
      query: { fields: 'customerName,boysCount,girlsCount,teamMember,pickup,sharingType,pricePerPerson' },
    }, res, (e) => { throw e; });

    expect(statusCode).toBe(200);
    const lines = body.replace(/^\uFEFF/, '').trim().split('\n');
    expect(lines[0]).toBe('"Customer","Boys","Girls","Assigned","Pickup","Sharing","Per Price"');
    expect(lines[1]).toContain('"Aarav","2","1","Payal","Chandigarh ISBT","Triple","7500"');

    // Unknown-only fields -> 400
    await bookingController.exportCSV({
      user: { tenantId: tenant.tenantId, role: 'ADMIN', name: 'Admin' },
      query: { fields: 'doesNotExist' },
    }, res, (e) => { throw e; });
    expect(statusCode).toBe(400);
  });
});
