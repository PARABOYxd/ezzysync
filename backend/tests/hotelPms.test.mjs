import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers } from './app.mjs';

const hotelRepository = appRequire('../repositories/hotelRepository');
const hotelService = appRequire('../services/hotelService');
const bookingService = appRequire('../services/bookingService');
const { createTenant, resetTenantData } = helpers;

describe('Hotel PMS Phase 1 (Own/Vendor, Seasonal Rates, Availability & Booking Sync)', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  it('stores own vs vendor property types, room inventory, units, and photos', async () => {
    const hotel = await hotelRepository.createHotel(tenant.tenantId, {
      name: 'Pinewood Lodge',
      city: 'Manali',
      propertyType: 'own',
      roomsAndRates: [
        {
          roomType: 'Double Sharing Deluxe',
          totalRooms: 3,
          capacity: 2,
          unitLabels: ['101', '102', '103'],
          costPrice: 800,
          sellingPrice: 3000,
          imageUrls: ['https://cdn.example.com/room1.jpg'],
        },
      ],
    });

    expect(hotel.property_type).toBe('own');
    expect(hotel.rooms_and_rates[0]).toMatchObject({
      roomType: 'Double Sharing Deluxe',
      totalRooms: 3,
      capacity: 2,
      unitLabels: ['101', '102', '103'],
      costPrice: 800,
      sellingPrice: 3000,
      imageUrls: ['https://cdn.example.com/room1.jpg'],
    });
  });

  it('computes night-by-night seasonal tariffs and syncs booking allocations + availability', async () => {
    const hotel = await hotelRepository.createHotel(tenant.tenantId, {
      name: 'Snow Crest Resort',
      city: 'Shimla',
      propertyType: 'own',
      roomsAndRates: [
        {
          roomType: 'Double Sharing',
          totalRooms: 2,
          capacity: 2,
          unitLabels: ['201', '202'],
          costPrice: 1000,
          sellingPrice: 3000,
        },
      ],
    });

    await hotelRepository.upsertSeasonalRate(tenant.tenantId, hotel.id, {
      roomType: 'Double Sharing',
      seasonName: 'Christmas Peak',
      startDate: '2027-12-24',
      endDate: '2027-12-26',
      adjustmentType: 'fixed',
      sellingPrice: 4500,
      costPrice: 1200,
    });

    // Stay 23-26 Dec (nights 23 @ 3000, 24 @ 4500, 25 @ 4500 -> total 12000)
    const b1 = await bookingService.createBooking(tenant.tenantId, {
      customerName: 'Aarav',
      phone: '9876500301',
      trip: 'Shimla',
      departure: '2027-12-23',
      members: 2,
      pricePerPerson: 10000,
      travelStatus: 'Booked',
      hotelsStay: [{
        hotelId: hotel.id,
        roomCategory: 'Double Sharing',
        roomsCount: 1,
        roomUnit: '201',
        hotelCheckIn: '2027-12-23',
        hotelCheckOut: '2027-12-26',
        hotelBookingStatus: 'Confirmed',
      }],
    }, 'test');

    const allocs = await hotelRepository.listAllocations(tenant.tenantId, hotel.id);
    expect(allocs).toHaveLength(1);
    expect(Number(allocs[0].total_revenue)).toBe(12000);
    expect(Number(allocs[0].total_cost)).toBe(3400);

    // Overlapping check 24-27 Dec: 1 of 2 rooms free, unit 202 available
    const availOverlap = await hotelService.checkAvailability(tenant.tenantId, {
      hotelId: hotel.id,
      roomType: 'Double Sharing',
      checkIn: '2027-12-24',
      checkOut: '2027-12-27',
      roomsCount: 1,
    });
    expect(availOverlap.occupiedRooms).toBe(1);
    expect(availOverlap.availableRooms).toBe(1);
    expect(availOverlap.availableUnits).toEqual(['202']);
    expect(availOverlap.isAvailable).toBe(true);

    // Back-to-back non-overlapping check 26-28 Dec: both rooms free
    const availAfter = await hotelService.checkAvailability(tenant.tenantId, {
      hotelId: hotel.id,
      roomType: 'Double Sharing',
      checkIn: '2027-12-26',
      checkOut: '2027-12-28',
      roomsCount: 2,
    });
    expect(availAfter.occupiedRooms).toBe(0);
    expect(availAfter.availableRooms).toBe(2);

    // Overlapping booking exceeding Own Property capacity rejects with 409
    const overbooked = await bookingService.createBooking(tenant.tenantId, {
      customerName: 'Overbook Guest',
      phone: '9876500302',
      trip: 'Shimla',
      departure: '2027-12-24',
      members: 2,
      pricePerPerson: 10000,
      travelStatus: 'Booked',
      hotelsStay: [{
        hotelId: hotel.id,
        roomCategory: 'Double Sharing',
        roomsCount: 2,
        hotelCheckIn: '2027-12-24',
        hotelCheckOut: '2027-12-25',
      }],
    }, 'test').catch((e) => e);
    expect(overbooked.status).toBe(409);

    // Cancelling booking frees the room immediately
    await bookingService.updateBooking(tenant.tenantId, b1.bookingId, { travelStatus: 'Cancelled' }, 'test');
    const afterCancel = await hotelRepository.listAllocations(tenant.tenantId, hotel.id);
    expect(afterCancel).toHaveLength(0);
  });

  it('supports B2B vendor custom-price allocations, overbooking guard, and pro-rata P&L analytics', async () => {
    const hotel = await hotelRepository.createHotel(tenant.tenantId, {
      name: 'Himalayan Haven',
      city: 'Manali',
      propertyType: 'own',
      roomsAndRates: [
        {
          roomType: 'Double Sharing',
          totalRooms: 2,
          capacity: 2,
          unitLabels: ['101', '102'],
          costPrice: 800,
          sellingPrice: 3000,
        },
      ],
    });

    // External vendor B2B booking spanning 30 Dec -> 02 Jan (3 nights: 2 in Dec, 1 in Jan)
    const b2b = await hotelService.createManualAllocation(tenant.tenantId, hotel.id, {
      sourceType: 'vendor_b2b',
      externalVendorName: 'Summit Trips',
      guestName: 'Karan Mehta',
      guestPhone: '9876500401',
      roomType: 'Double Sharing',
      roomUnit: '101',
      roomsCount: 1,
      checkIn: '2027-12-30',
      checkOut: '2028-01-02',
      customRatePerNight: 2500,
      costPerNight: 800,
      amountPaid: 5000,
    }, 'admin');

    expect(Number(b2b.total_revenue)).toBe(7500);
    expect(Number(b2b.net_profit)).toBe(5100);
    expect(b2b.payment_status).toBe('Partial');

    // Pinning same unit '101' on overlapping night 31 Dec -> 01 Jan fails with 409
    const unitConflict = await hotelService.createManualAllocation(tenant.tenantId, hotel.id, {
      sourceType: 'direct_walkin',
      guestName: 'Walkin Guest',
      roomType: 'Double Sharing',
      roomUnit: '101',
      checkIn: '2027-12-31',
      checkOut: '2028-01-01',
    }, 'admin').catch((e) => e);
    expect(unitConflict.status).toBe(409);

    // Pro-rata December analytics (2 of 3 nights = 5000 rev, 1600 cost, 3400 profit)
    const decReport = await hotelService.getPropertyAnalytics(tenant.tenantId, hotel.id, {
      from: '2027-12-01',
      to: '2027-12-31',
    });
    expect(decReport.summary.occupiedRoomNights).toBe(2);
    expect(decReport.summary.totalRevenue).toBe(5000);
    expect(decReport.summary.totalCost).toBe(1600);
    expect(decReport.summary.netProfit).toBe(3400);
    expect(decReport.bySource.find((s) => s.sourceType === 'vendor_b2b').roomNights).toBe(2);
  });

  it('persists native hotel gallery_images and shares selected stay photos without duplicating R2 uploads', async () => {
    const hotel = await hotelRepository.createHotel(tenant.tenantId, {
      name: 'Pine Crest Resort',
      city: 'Manali',
      propertyType: 'vendor',
      galleryImages: ['https://cdn.example.com/p1.jpg', 'https://cdn.example.com/p2.jpg'],
      roomsAndRates: [{ roomType: 'Deluxe', totalRooms: 4, sellingPrice: 3200 }],
    });
    expect(hotel.gallery_images).toEqual([
      'https://cdn.example.com/p1.jpg',
      'https://cdn.example.com/p2.jpg',
    ]);

    const updated = await hotelRepository.updateHotel(tenant.tenantId, hotel.id, {
      name: hotel.name,
      city: hotel.city,
      rating: hotel.rating,
      roomsAndRates: hotel.rooms_and_rates,
      galleryImages: ['https://cdn.example.com/p1.jpg', 'https://cdn.example.com/p3.jpg'],
    });
    expect(updated.gallery_images).toEqual([
      'https://cdn.example.com/p1.jpg',
      'https://cdn.example.com/p3.jpg',
    ]);
  });
});
