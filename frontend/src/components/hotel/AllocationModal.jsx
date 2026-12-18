import React, { useEffect, useState } from 'react';
import { Trash2, Building2, Handshake, User, Wrench, Ban } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Button from '../ui/Button.jsx';
import RoomAvailabilityStrip from './RoomAvailabilityStrip.jsx';
import * as hotelService from '../../services/hotelService';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';

const SOURCE_OPTIONS = [
  { id: 'vendor_b2b', label: 'Other Vendor Lead', icon: Handshake, hint: 'Partner agency booking at custom rate' },
  { id: 'direct_walkin', label: 'Direct / Walk-in', icon: User, hint: 'Direct guest booking' },
  { id: 'crm_lead_hold', label: 'CRM Lead Hold', icon: Building2, hint: 'Temporary hold for open enquiry' },
  { id: 'blocked', label: 'Block / Maint.', icon: Wrench, hint: 'Repair or owner block' },
];

const STATUS_OPTIONS = ['Hold', 'Confirmed', 'Checked-In', 'Checked-Out', 'Cancelled'];
const MEAL_PLANS = ['EP', 'CP', 'MAP', 'AP'];

export default function AllocationModal({
  open,
  onClose,
  hotel,
  allocation = null,
  defaults = null,
  canEdit = false,
  onSaved,
}) {
  const isEdit = !!allocation?.id;
  const isCrmBooking = allocation?.source_type === 'crm_booking';
  const toast = useToast();
  const confirm = useConfirm();

  const [form, setForm] = useState({
    sourceType: 'vendor_b2b',
    roomType: '',
    roomUnit: '',
    roomsCount: 1,
    checkIn: '',
    checkOut: '',
    externalVendorName: '',
    guestName: '',
    guestPhone: '',
    customRatePerNight: '',
    costPerNight: '',
    amountPaid: 0,
    mealPlan: 'CP',
    confirmationNo: '',
    status: 'Confirmed',
    notes: '',
  });
  const [availabilityInfo, setAvailabilityInfo] = useState(null);
  const [saving, setSaving] = useState(false);

  const roomDefs = hotel?.rooms_and_rates || [];

  useEffect(() => {
    if (!open) return;
    if (allocation) {
      setForm({
        sourceType: allocation.source_type || 'direct_walkin',
        roomType: allocation.room_type || roomDefs[0]?.roomType || '',
        roomUnit: allocation.room_unit || '',
        roomsCount: Math.max(1, Number(allocation.rooms_count || 1)),
        checkIn: String(allocation.check_in || '').slice(0, 10),
        checkOut: String(allocation.check_out || '').slice(0, 10),
        externalVendorName: allocation.external_vendor_name || '',
        guestName: allocation.guest_name || '',
        guestPhone: allocation.guest_phone || '',
        customRatePerNight: allocation.custom_rate_per_night ?? '',
        costPerNight: allocation.cost_per_night ?? '',
        amountPaid: allocation.amount_paid ?? 0,
        mealPlan: allocation.meal_plan || 'CP',
        confirmationNo: allocation.confirmation_no || '',
        status: allocation.status || 'Confirmed',
        notes: allocation.notes || '',
      });
    } else {
      const firstRoom = defaults?.roomType || roomDefs[0]?.roomType || '';
      const matchedDef = roomDefs.find((r) => r.roomType === firstRoom);
      setForm({
        sourceType: defaults?.sourceType || 'vendor_b2b',
        roomType: firstRoom,
        roomUnit: defaults?.roomUnit || '',
        roomsCount: 1,
        checkIn: defaults?.checkIn || '',
        checkOut: defaults?.checkOut || '',
        externalVendorName: '',
        guestName: '',
        guestPhone: '',
        customRatePerNight: matchedDef?.sellingPrice ?? '',
        costPerNight: matchedDef?.costPrice ?? '',
        amountPaid: 0,
        mealPlan: 'CP',
        confirmationNo: '',
        status: 'Confirmed',
        notes: '',
      });
    }
  }, [open, allocation, defaults, hotel?.id]);

  // Pre-fill seasonal rate when creating a new allocation and availability resolves
  const handleAvailabilityResolved = (info) => {
    setAvailabilityInfo(info);
    if (!isEdit && info?.rateQuote && form.sourceType !== 'blocked') {
      setForm((prev) => ({
        ...prev,
        customRatePerNight: prev.customRatePerNight === '' ? info.rateQuote.avgSellingRate : prev.customRatePerNight,
        costPerNight: prev.costPerNight === '' ? info.rateQuote.avgCostRate : prev.costPerNight,
      }));
    }
  };

  if (!hotel) return null;

  const selectedRoomDef = roomDefs.find((r) => r.roomType === form.roomType);
  const unitLabels = Array.isArray(selectedRoomDef?.unitLabels) ? selectedRoomDef.unitLabels : [];

  const nights = (() => {
    if (!form.checkIn || !form.checkOut || form.checkOut <= form.checkIn) return 0;
    const ms = new Date(`${form.checkOut}T00:00:00Z`) - new Date(`${form.checkIn}T00:00:00Z`);
    return Math.max(0, Math.round(ms / 86400000));
  })();

  const isBlocked = form.sourceType === 'blocked';
  const roomsCount = Math.max(1, Number(form.roomsCount || 1));
  const rateNum = isBlocked ? 0 : Math.max(0, Number(form.customRatePerNight || 0));
  const costNum = isBlocked ? 0 : Math.max(0, Number(form.costPerNight || 0));
  const totalRevenue = nights * roomsCount * rateNum;
  const totalCost = nights * roomsCount * costNum;
  const netProfit = totalRevenue - totalCost;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.roomType) {
      toast.error('Please select a room category.');
      return;
    }
    if (!form.checkIn || !form.checkOut || form.checkOut <= form.checkIn) {
      toast.error('Check-out date must be after check-in date.');
      return;
    }
    if (form.sourceType === 'vendor_b2b' && !form.externalVendorName.trim()) {
      toast.error('Please enter the Partner / Vendor agency name.');
      return;
    }
    if (!isBlocked && !form.guestName.trim()) {
      toast.error('Guest name is required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        roomsCount,
        customRatePerNight: rateNum,
        costPerNight: costNum,
        amountPaid: isBlocked ? 0 : Math.max(0, Number(form.amountPaid || 0)),
      };
      if (isEdit) {
        await hotelService.updateAllocation(hotel.id, allocation.id, payload);
        toast.success('Room allocation updated.');
      } else {
        await hotelService.createAllocation(hotel.id, payload);
        toast.success('Room allocated successfully.');
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save room allocation.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const confirmed = await confirm({
      title: 'Remove room allocation?',
      message: 'This will remove the stay from the hotel calendar and free up the room.',
      confirmText: 'Remove',
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      await hotelService.deleteAllocation(hotel.id, allocation.id);
      toast.success('Room allocation removed.');
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not remove allocation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={isEdit ? (isCrmBooking ? `CRM Booking — ${allocation.formatted_booking_id || 'Stay'}` : 'Edit Room Allocation') : 'Allocate / Book Room'}
      size="lg"
      zIndex="z-[70]"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {isCrmBooking ? (
          <div className="px-3.5 py-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50 text-xs text-sky-800 dark:text-sky-300 flex items-center justify-between gap-2">
            <span>
              Synced from CRM Booking <strong>{allocation.formatted_booking_id || ''}</strong>. You can assign Room Number, update Check-In Status, or adjust custom room rate here.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {SOURCE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = form.sourceType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setForm((p) => ({ ...p, sourceType: opt.id, status: opt.id === 'crm_lead_hold' ? 'Hold' : 'Confirmed' }))}
                  className={`flex flex-col items-start gap-1 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    active
                      ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300'
                      : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800/40'
                  }`}
                >
                  <Icon size={14} />
                  <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label="Room Category *"
            disabled={!canEdit || isCrmBooking}
            value={form.roomType}
            onChange={(e) => {
              const rt = e.target.value;
              const def = roomDefs.find((r) => r.roomType === rt);
              setForm((p) => ({
                ...p,
                roomType: rt,
                roomUnit: '',
                ...(isEdit ? {} : {
                  customRatePerNight: def?.sellingPrice ?? '',
                  costPerNight: def?.costPrice ?? '',
                }),
              }));
            }}
            options={[
              { value: '', label: 'Select room category' },
              ...roomDefs.map((r) => ({ value: r.roomType, label: `${r.roomType} (${r.totalRooms || 1})` })),
            ]}
          />
          <Input
            label="Rooms Count"
            type="number"
            min={1}
            max={50}
            disabled={!canEdit || isCrmBooking}
            value={form.roomsCount}
            onChange={(e) => setForm((p) => ({ ...p, roomsCount: Math.max(1, Number.parseInt(e.target.value || 1, 10) || 1) }))}
          />
          {unitLabels.length > 0 ? (
            <Select
              label="Room Number"
              disabled={!canEdit}
              value={form.roomUnit}
              onChange={(e) => setForm((p) => ({ ...p, roomUnit: e.target.value }))}
              options={[
                { value: '', label: 'Auto / Pool' },
                ...unitLabels.map((u) => ({ value: u, label: `Room ${u}` })),
              ]}
            />
          ) : (
            <Select
              label="Status"
              disabled={!canEdit}
              value={form.status}
              onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
              options={STATUS_OPTIONS}
            />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            label="Check-In Date *"
            type="date"
            disabled={!canEdit || isCrmBooking}
            value={form.checkIn}
            onChange={(e) => setForm((p) => ({ ...p, checkIn: e.target.value }))}
          />
          <Input
            label="Check-Out Date *"
            type="date"
            disabled={!canEdit || isCrmBooking}
            min={form.checkIn || undefined}
            value={form.checkOut}
            onChange={(e) => setForm((p) => ({ ...p, checkOut: e.target.value }))}
          />
          {unitLabels.length > 0 ? (
            <Select
              label="Status"
              disabled={!canEdit}
              value={form.status}
              onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
              options={STATUS_OPTIONS}
            />
          ) : (
            <Select
              label="Meal Plan"
              disabled={!canEdit || isBlocked}
              value={form.mealPlan}
              onChange={(e) => setForm((p) => ({ ...p, mealPlan: e.target.value }))}
              options={MEAL_PLANS}
            />
          )}
        </div>

        <RoomAvailabilityStrip
          hotel={hotel}
          roomCategory={form.roomType}
          checkIn={form.checkIn}
          checkOut={form.checkOut}
          roomsCount={roomsCount}
          onAvailabilityChange={handleAvailabilityResolved}
        />

        {!isBlocked && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {form.sourceType === 'vendor_b2b' && (
              <Input
                label="Partner / Vendor Name *"
                disabled={!canEdit}
                placeholder="e.g. Himalayan Travels"
                value={form.externalVendorName}
                onChange={(e) => setForm((p) => ({ ...p, externalVendorName: e.target.value }))}
              />
            )}
            <Input
              label="Guest Name *"
              disabled={!canEdit || isCrmBooking}
              placeholder="e.g. Rahul Sharma"
              value={form.guestName}
              onChange={(e) => setForm((p) => ({ ...p, guestName: e.target.value }))}
            />
            <Input
              label="Guest Phone"
              disabled={!canEdit || isCrmBooking}
              placeholder="+91..."
              value={form.guestPhone}
              onChange={(e) => setForm((p) => ({ ...p, guestPhone: e.target.value }))}
            />
          </div>
        )}

        {!isBlocked && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label={form.sourceType === 'vendor_b2b' ? 'Custom Vendor Rate (₹/n)' : 'Selling Rate (₹/n)'}
                type="number"
                min={0}
                disabled={!canEdit}
                hint={availabilityInfo?.rateQuote?.avgSellingRate ? `Season Rack: ₹${availabilityInfo.rateQuote.avgSellingRate}/n` : undefined}
                value={form.customRatePerNight}
                onChange={(e) => setForm((p) => ({ ...p, customRatePerNight: e.target.value }))}
              />
              <Input
                label={hotel.property_type === 'own' ? 'Operating Cost (₹/n)' : 'Vendor Cost (₹/n)'}
                type="number"
                min={0}
                disabled={!canEdit}
                value={form.costPerNight}
                onChange={(e) => setForm((p) => ({ ...p, costPerNight: e.target.value }))}
              />
              <Input
                label="Amount Collected (₹)"
                type="number"
                min={0}
                disabled={!canEdit}
                value={form.amountPaid}
                onChange={(e) => setForm((p) => ({ ...p, amountPaid: e.target.value }))}
              />
            </div>

            {nights > 0 && (
              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-center text-xs">
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-400">Room Revenue ({nights}N)</div>
                  <div className="font-mono font-bold text-slate-800 dark:text-zinc-100">₹{totalRevenue.toLocaleString('en-IN')}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-400">Total Cost</div>
                  <div className="font-mono font-bold text-slate-600 dark:text-zinc-300">₹{totalCost.toLocaleString('en-IN')}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-400">Net Profit</div>
                  <div className={`font-mono font-bold ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                    ₹{netProfit.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Confirmation / Ref No"
            disabled={!canEdit}
            placeholder="Optional ref no"
            value={form.confirmationNo}
            onChange={(e) => setForm((p) => ({ ...p, confirmationNo: e.target.value }))}
          />
          <Input
            label="Notes"
            disabled={!canEdit}
            placeholder={isBlocked ? 'Reason (e.g. AC maintenance)' : 'Special requests, extra bed...'}
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-zinc-800">
          <div>
            {isEdit && !isCrmBooking && canEdit && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-xs font-semibold transition cursor-pointer"
              >
                <Trash2 size={14} /> Remove
              </button>
            )}
            {isEdit && isCrmBooking && (
              <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                <Ban size={12} /> Cancel or remove from Bookings page
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Close
            </Button>
            {canEdit && (
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Allocate Room'}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
