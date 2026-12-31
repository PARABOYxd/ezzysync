import React, { useState, useEffect, useRef } from 'react';
import { Search, Download, Copy, X, Filter, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Button from '../ui/Button.jsx';
import TeamMemberSelect from '../common/TeamMemberSelect.jsx';
import DateRangeField from '../common/DateRangeField.jsx';

const TRAVEL_STATUSES = ['Confirming', 'Booked', 'Completed', 'Cancelled'];

export default function BookingFilters({ filters, onChange, onExport, onCopyDetails }) {
  const [localSearch, setLocalSearch] = useState(filters.search || '');
  const [localPartner, setLocalPartner] = useState(filters.b2bPartnerName || '');
  const [showFilters, setShowFilters] = useState(() => Boolean(
    filters.paymentStatus || filters.trip || filters.teamMember || filters.bookingType || filters.b2bPartnerName ||
    filters.departureFrom || filters.departureTo || filters.createdFrom || filters.createdTo
  ));

  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  useEffect(() => {
    setLocalSearch(filters.search || '');
  }, [filters.search]);

  useEffect(() => {
    setLocalPartner(filters.b2bPartnerName || '');
  }, [filters.b2bPartnerName]);

  useEffect(() => {
    const handler = setTimeout(() => {
      if (localSearch !== (filtersRef.current.search || '')) {
        onChange({ ...filtersRef.current, search: localSearch });
      }
    }, 350);
    return () => clearTimeout(handler);
  }, [localSearch, onChange]);

  useEffect(() => {
    const handler = setTimeout(() => {
      if (localPartner !== (filtersRef.current.b2bPartnerName || '')) {
        onChange({ ...filtersRef.current, b2bPartnerName: localPartner });
      }
    }, 350);
    return () => clearTimeout(handler);
  }, [localPartner, onChange]);

  const set = (key) => (e) => onChange({ ...filtersRef.current, [key]: e.target.value, page: 1 });

  const activeCount = [
    Boolean(filters.status),
    Boolean(filters.paymentStatus),
    Boolean(filters.bookingType),
    Boolean(filters.b2bPartnerName),
    Boolean(filters.trip),
    Boolean(filters.teamMember),
    Boolean(filters.departureFrom || filters.departureTo || filters.travelDateFrom || filters.travelDateTo),
    Boolean(filters.createdFrom || filters.createdTo),
    filters.sort && filters.sort !== 'newest',
  ].filter(Boolean).length;

  const handleClearAll = () => {
    setLocalSearch('');
    setLocalPartner('');
    onChange({
      ...filters,
      search: '',
      status: '',
      paymentStatus: '',
      bookingType: '',
      b2bPartnerName: '',
      trip: '',
      teamMember: '',
      departureFrom: '',
      departureTo: '',
      travelDateFrom: '',
      travelDateTo: '',
      createdFrom: '',
      createdTo: '',
      sort: 'newest',
    });
  };

  return (
    <div className="w-full">
      {/* Sleek Single-Line Command Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
        {/* Left: Search input + Quick Status Pills */}
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          {/* Search Box */}
          <div className="relative w-full sm:w-64 lg:w-72">
            <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Search size={14} />
            </span>
            <input
              type="text"
              className="input pl-8 pr-7 h-8 text-xs w-full bg-white dark:bg-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-700/50 focus:bg-white border-slate-200 dark:border-zinc-700"
              placeholder="Search by customer, booking ID, phone…"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => {
                  setLocalSearch('');
                  onChange({ ...filters, search: '' });
                }}
                className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Quick Status Pills */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => onChange({ ...filters, status: '', page: 1 })}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                !filters.status
                  ? 'bg-slate-800 text-white dark:bg-zinc-200 dark:text-zinc-900 shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-400'
              }`}
            >
              All Statuses
            </button>
            {TRAVEL_STATUSES.map((st) => {
              const isActive = filters.status === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => onChange({ ...filters, status: isActive ? '' : st, page: 1 })}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                    isActive
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  {st}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Filters Slider Toggle, Export & Reset */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="h-8 px-2 text-[11px] text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 flex items-center gap-1 transition"
              title="Reset all filters"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowFilters((prev) => !prev)}
            className={`h-8 px-2.5 text-xs rounded-lg border font-medium flex items-center gap-1.5 transition ${
              showFilters || activeCount > 0
                ? 'bg-brand-50 border-brand-300 text-brand-700 dark:bg-brand-950/40 dark:border-brand-800 dark:text-brand-300 shadow-xs'
                : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-700'
            }`}
            title="Toggle advanced filter slider"
          >
            <Filter size={13} className={activeCount > 0 ? 'text-brand-600' : 'text-slate-400 dark:text-zinc-400'} />
            <span>Filters</span>
            {activeCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center">
                {activeCount}
              </span>
            )}
            {showFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {onCopyDetails && (
            <button
              type="button"
              onClick={onCopyDetails}
              className="btn-secondary h-8 px-2.5 text-xs gap-1"
              title="Select fields and copy matching booking details"
            >
              <Copy size={13} />
              <span className="hidden sm:inline">Copy Details</span>
              <span className="sm:hidden">Copy</span>
            </button>
          )}

          {onExport && (
            <button
              type="button"
              onClick={onExport}
              className="btn-secondary h-8 px-2.5 text-xs gap-1"
              title="Export bookings CSV"
            >
              <Download size={13} />
              <span className="hidden sm:inline">Export CSV</span>
              <span className="sm:hidden">CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Upper se Slider (Collapsible Top Filter Panel) */}
      {showFilters && (
        <div className="mt-2.5 p-3.5 bg-slate-50 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-xl flex flex-wrap items-end gap-3 animate-fade-in shadow-xs">

          <div className="w-40">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Trip Name</label>
            <Input
              className="w-full"
              inputClassName="w-full h-8 text-xs bg-white dark:bg-zinc-800"
              placeholder="e.g. Bali, Dubai…"
              value={filters.trip || ''}
              onChange={set('trip')}
            />
          </div>

          <div className="w-36">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Payment Status</label>
            <Select
              className="w-full"
              inputClassName="w-full h-8 text-xs py-0 bg-white dark:bg-zinc-800"
              value={filters.paymentStatus || ''}
              onChange={set('paymentStatus')}
              options={[
                { value: '', label: 'All Payments' },
                { value: 'unpaid', label: 'Balance Due' },
                { value: 'Pending', label: 'Pending' },
                { value: 'Partial', label: 'Partial' },
                { value: 'Paid', label: 'Paid' },
              ]}
            />
          </div>

          <div className="w-36">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Booking Type</label>
            <Select
              className="w-full"
              inputClassName="w-full h-8 text-xs py-0 bg-white dark:bg-zinc-800"
              value={filters.bookingType || ''}
              onChange={set('bookingType')}
              options={[
                { value: '', label: 'All (Own + B2B)' },
                { value: 'own', label: 'Own Bookings' },
                { value: 'b2b', label: 'B2B Partner' },
              ]}
            />
          </div>

          <div className="w-40">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">B2B Partner</label>
            <Input
              className="w-full"
              inputClassName="w-full h-8 text-xs bg-white dark:bg-zinc-800"
              placeholder="Partner name…"
              value={localPartner}
              onChange={(e) => setLocalPartner(e.target.value)}
            />
          </div>

          <div className="w-44">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Assigned Agent</label>
            <TeamMemberSelect
              value={filters.teamMember}
              onChange={(name) => onChange({ ...filters, teamMember: name })}
              className="w-full"
            />
          </div>

          <DateRangeField
            label="Departure Date"
            from={filters.departureFrom || filters.travelDateFrom}
            to={filters.departureTo || filters.travelDateTo}
            onFromChange={(e) => onChange({ ...filters, departureFrom: e.target.value, travelDateFrom: e.target.value, page: 1 })}
            onToChange={(e) => onChange({ ...filters, departureTo: e.target.value, travelDateTo: e.target.value, page: 1 })}
            onClear={() => onChange({ ...filters, departureFrom: '', departureTo: '', travelDateFrom: '', travelDateTo: '', page: 1 })}
          />

          <DateRangeField
            label="Booked Date"
            from={filters.createdFrom}
            to={filters.createdTo}
            onFromChange={set('createdFrom')}
            onToChange={set('createdTo')}
            onClear={() => onChange({ ...filters, createdFrom: '', createdTo: '' })}
          />

          <div className="w-36">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Sort Order</label>
            <Select
              className="w-full"
              inputClassName="w-full h-8 text-xs py-0 bg-white dark:bg-zinc-800"
              value={filters.sort}
              onChange={set('sort')}
              options={[{ value: 'newest', label: 'Newest First' }, { value: 'oldest', label: 'Oldest First' }]}
            />
          </div>

          <div className="flex items-center gap-2 ml-auto self-end">
            <button
              type="button"
              onClick={handleClearAll}
              className="btn-secondary h-8 px-2.5 text-xs gap-1"
            >
              <RotateCcw size={12} /> Clear
            </button>
            <button
              type="button"
              onClick={() => setShowFilters(false)}
              className="btn-ghost h-8 px-2.5 text-xs text-slate-500 hover:text-slate-700 dark:text-zinc-400"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
