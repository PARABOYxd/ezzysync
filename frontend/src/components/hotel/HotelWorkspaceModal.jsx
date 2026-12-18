import React, { useEffect, useState } from 'react';
import { Calendar, Plus, Trash2, Tag, Users, BarChart3, Edit3 } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Button from '../ui/Button.jsx';
import HotelCalendarTab from './HotelCalendarTab.jsx';
import HotelAnalyticsTab from './HotelAnalyticsTab.jsx';
import AllocationModal from './AllocationModal.jsx';
import * as hotelService from '../../services/hotelService';
import { useToast } from '../../hooks/useToast.jsx';
import { formatDate } from '../../utils/formatters';

export default function HotelWorkspaceModal({ open, onClose, hotel, canEdit = false, onChanged }) {
  const [tab, setTab] = useState('calendar'); // 'calendar' | 'analytics' | 'seasons' | 'stays'
  const [rates, setRates] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [editingAlloc, setEditingAlloc] = useState(null);
  const [allocDefaults, setAllocDefaults] = useState(null);
  const [editingRateId, setEditingRateId] = useState(null);
  const emptySeasonForm = {
    seasonName: '',
    roomType: '',
    startDate: '',
    endDate: '',
    adjustmentType: 'fixed',
    sellingPrice: '',
    costPrice: '',
    percentDelta: '',
  };
  const [form, setForm] = useState(emptySeasonForm);
  const toast = useToast();

  const resetSeasonForm = () => {
    setEditingRateId(null);
    setForm(emptySeasonForm);
  };

  const loadWorkspace = () => {
    if (!hotel?.id) return;
    setLoading(true);
    hotelService
      .getHotelWorkspace(hotel.id)
      .then((data) => {
        setRates(data.seasonalRates || []);
        setAllocations(data.allocations || []);
      })
      .catch(() => toast.error('Could not load property rates & stays.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open && hotel?.id) {
      setTab('calendar');
      resetSeasonForm();
      loadWorkspace();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hotel?.id]);

  if (!hotel) return null;

  const roomTypes = (hotel.rooms_and_rates || [])
    .map((r) => r.roomType)
    .filter(Boolean);

  const startEditRate = (r) => {
    setEditingRateId(r.id);
    setForm({
      seasonName: r.season_name || '',
      roomType: r.room_type || '',
      startDate: String(r.start_date || '').slice(0, 10),
      endDate: String(r.end_date || '').slice(0, 10),
      adjustmentType: r.adjustment_type === 'percent' ? 'percent' : 'fixed',
      sellingPrice: r.selling_price !== null && r.selling_price !== undefined ? String(r.selling_price) : '',
      costPrice: r.cost_price !== null && r.cost_price !== undefined ? String(r.cost_price) : '',
      percentDelta: r.percent_delta !== null && r.percent_delta !== undefined ? String(r.percent_delta) : '',
    });
  };

  const handleAddSeason = async (e) => {
    e.preventDefault();
    if (!form.seasonName.trim() || !form.startDate || !form.endDate) {
      toast.error('Season name, start date, and end date are required.');
      return;
    }
    if (form.endDate < form.startDate) {
      toast.error('End date must be on or after start date.');
      return;
    }
    setSaving(true);
    try {
      await hotelService.saveSeasonalRate(hotel.id, {
        ...(editingRateId ? { id: editingRateId } : {}),
        seasonName: form.seasonName.trim(),
        roomType: form.roomType,
        startDate: form.startDate,
        endDate: form.endDate,
        adjustmentType: form.adjustmentType,
        sellingPrice: form.adjustmentType === 'fixed' ? form.sellingPrice : null,
        costPrice: form.costPrice !== '' ? form.costPrice : null,
        percentDelta: form.adjustmentType === 'percent' ? form.percentDelta : 0,
      });
      toast.success(editingRateId ? 'Seasonal rate rule updated.' : 'Seasonal rate rule saved.');
      resetSeasonForm();
      loadWorkspace();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save seasonal rate.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRate = async (rateId) => {
    try {
      await hotelService.deleteSeasonalRate(hotel.id, rateId);
      toast.success('Seasonal rate deleted.');
      loadWorkspace();
      onChanged?.();
    } catch {
      toast.error('Could not delete seasonal rate.');
    }
  };

  const openNewAlloc = (defaults = null) => {
    setEditingAlloc(null);
    setAllocDefaults(defaults);
    setAllocModalOpen(true);
  };

  const openEditAlloc = (alloc) => {
    setEditingAlloc(alloc);
    setAllocDefaults(null);
    setAllocModalOpen(true);
  };

  const sourceLabel = (src) => {
    if (src === 'vendor_b2b') return 'Vendor B2B';
    if (src === 'crm_booking') return 'CRM Booking';
    if (src === 'crm_lead_hold') return 'Lead Hold';
    if (src === 'blocked') return 'Blocked';
    return 'Walk-in';
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={`${hotel.name}${hotel.city ? ` (${hotel.city})` : ''} — Property PMS`}
        size="2xl"
      >
        <div className="space-y-4">
          <div className="flex gap-2 border-b border-slate-100 dark:border-zinc-800 pb-2 overflow-x-auto">
            {[
              { id: 'calendar', label: 'Room Calendar', icon: Calendar },
              { id: 'analytics', label: 'Revenue & Profit', icon: BarChart3 },
              { id: 'seasons', label: `Seasonal Rates (${rates.length})`, icon: Tag },
              { id: 'stays', label: `All Bookings (${allocations.length})`, icon: Users },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                    tab === item.id
                      ? 'bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-900/50'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Icon size={13} /> {item.label}
                </button>
              );
            })}
          </div>

          {loading && tab !== 'analytics' ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading property workspace...</div>
          ) : tab === 'calendar' ? (
            <HotelCalendarTab
              hotel={hotel}
              allocations={allocations}
              canEdit={canEdit}
              onSelectVacantSlot={(slot) => openNewAlloc(slot)}
              onSelectAllocation={(alloc) => openEditAlloc(alloc)}
              onOpenNewAllocation={() => openNewAlloc(null)}
            />
          ) : tab === 'analytics' ? (
            <HotelAnalyticsTab hotel={hotel} />
          ) : tab === 'seasons' ? (
            <div className="space-y-5">
              {canEdit && (
                <form
                  onSubmit={handleAddSeason}
                  className="p-3.5 rounded-2xl bg-slate-50/70 dark:bg-zinc-900/50 border border-slate-200/80 dark:border-zinc-800 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-700 dark:text-zinc-200">
                        {editingRateId ? 'Edit Seasonal / Peak Tariff Rule' : 'Add Seasonal / Peak Tariff Rule'}
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Override base selling rate &amp; optional vendor/op cost for peak or off-season dates.
                      </p>
                    </div>
                    {editingRateId && (
                      <button
                        type="button"
                        onClick={resetSeasonForm}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200 px-2 py-1 rounded-lg hover:bg-slate-200/60 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <Input
                      label="Season Name *"
                      placeholder="e.g. Christmas Peak"
                      value={form.seasonName}
                      onChange={(e) => setForm((p) => ({ ...p, seasonName: e.target.value }))}
                    />
                    <Select
                      label="Room Category"
                      value={form.roomType}
                      onChange={(e) => setForm((p) => ({ ...p, roomType: e.target.value }))}
                      options={[
                        { value: '', label: 'All Room Types' },
                        ...roomTypes.map((rt) => ({ value: rt, label: rt })),
                      ]}
                    />
                    <Input
                      label="Start Date *"
                      type="date"
                      value={form.startDate}
                      onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
                    />
                    <Input
                      label="End Date *"
                      type="date"
                      min={form.startDate || undefined}
                      value={form.endDate}
                      onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                    <Select
                      label="Adjustment Type"
                      value={form.adjustmentType}
                      onChange={(e) => setForm((p) => ({ ...p, adjustmentType: e.target.value }))}
                      options={[
                        { value: 'fixed', label: 'Fixed Nightly Rate (₹)' },
                        { value: 'percent', label: 'Percent Increase / Drop (%)' },
                      ]}
                    />
                    {form.adjustmentType === 'fixed' ? (
                      <Input
                        label="Season Selling Rate (₹/n)"
                        type="number"
                        min={0}
                        placeholder="e.g. 4500"
                        value={form.sellingPrice}
                        onChange={(e) => setForm((p) => ({ ...p, sellingPrice: e.target.value }))}
                      />
                    ) : (
                      <Input
                        label="% Change (+ or -)"
                        type="number"
                        placeholder="e.g. 25 or -20"
                        value={form.percentDelta}
                        onChange={(e) => setForm((p) => ({ ...p, percentDelta: e.target.value }))}
                      />
                    )}
                    <Input
                      label="Cost Override (₹, opt)"
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={form.costPrice}
                      onChange={(e) => setForm((p) => ({ ...p, costPrice: e.target.value }))}
                    />
                    <Button type="submit" disabled={saving} className="w-full">
                      {editingRateId ? <Edit3 size={14} /> : <Plus size={14} />}
                      {saving ? 'Saving...' : editingRateId ? 'Update Rule' : 'Add Rule'}
                    </Button>
                  </div>
                </form>
              )}

              {rates.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  No seasonal overrides configured yet. Base room tariffs apply year-round.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200/70 dark:border-zinc-800 rounded-xl overflow-hidden">
                  {rates.map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white dark:bg-zinc-900 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
                          <span>{r.season_name}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                            {r.room_type || 'All Rooms'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                          {formatDate(String(r.start_date).slice(0, 10))} → {formatDate(String(r.end_date).slice(0, 10))}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="font-mono font-bold text-brand-600 dark:text-brand-400">
                            {r.adjustment_type === 'percent'
                              ? `${Number(r.percent_delta) >= 0 ? '+' : ''}${Number(r.percent_delta)}%`
                              : `₹${Number(r.selling_price || 0).toLocaleString('en-IN')}/n`}
                          </div>
                          {r.cost_price !== null && r.cost_price !== undefined && (
                            <div className="text-[10px] text-slate-400 font-mono">
                              Cost ₹{Number(r.cost_price).toLocaleString('en-IN')}
                            </div>
                          )}
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditRate(r)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                              title="Edit seasonal rule"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRate(r.id)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                              title="Delete seasonal rule"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {canEdit && (
                <div className="flex justify-end">
                  <Button type="button" size="sm" onClick={() => openNewAlloc(null)}>
                    <Plus size={13} /> Allocate / B2B Room
                  </Button>
                </div>
              )}
              {allocations.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 space-y-1">
                  <Users size={22} className="mx-auto text-slate-300" />
                  <p className="font-semibold text-slate-600 dark:text-zinc-300">No room bookings yet</p>
                  <p>Assign this hotel on a Booking/Lead conversion or click &quot;Allocate / B2B Room&quot; above.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200/70 dark:border-zinc-800 rounded-xl overflow-hidden max-h-[55vh] overflow-y-auto">
                  {allocations.map((a) => (
                    <div key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white dark:bg-zinc-900 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2 flex-wrap">
                          <span>{a.source_type === 'blocked' ? (a.notes || 'Blocked Room') : (a.guest_name || 'Guest')}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                            {sourceLabel(a.source_type)}
                          </span>
                          {a.external_vendor_name && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300">
                              {a.external_vendor_name}
                            </span>
                          )}
                          {a.formatted_booking_id && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300">
                              {a.formatted_booking_id}
                            </span>
                          )}
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 font-semibold">
                            {a.room_type} × {a.rooms_count || 1}{a.room_unit ? ` (#${a.room_unit})` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                          {formatDate(String(a.check_in).slice(0, 10))} → {formatDate(String(a.check_out).slice(0, 10))} · {a.meal_plan || 'CP'}
                          {a.confirmation_no ? ` · Ref: ${a.confirmation_no}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              a.status === 'Confirmed' || a.status === 'Checked-In' || a.status === 'Checked-Out'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            }`}
                          >
                            {a.status}
                          </span>
                          {Number(a.total_revenue || 0) > 0 && (
                            <div className="text-[11px] font-mono text-slate-600 dark:text-zinc-300 mt-0.5">
                              ₹{Number(a.total_revenue).toLocaleString('en-IN')}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openEditAlloc(a)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-500 cursor-pointer"
                          title="View / Edit allocation"
                        >
                          <Edit3 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      <AllocationModal
        open={allocModalOpen}
        onClose={() => setAllocModalOpen(false)}
        hotel={hotel}
        allocation={editingAlloc}
        defaults={allocDefaults}
        canEdit={canEdit}
        onSaved={() => {
          loadWorkspace();
          onChanged?.();
        }}
      />
    </>
  );
}
