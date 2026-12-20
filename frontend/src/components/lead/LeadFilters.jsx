import React, { useState, useEffect, useRef } from 'react';
import { Search, X, Filter, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Button from '../ui/Button.jsx';
import TeamMemberSelect from '../common/TeamMemberSelect.jsx';
import DateRangeField from '../common/DateRangeField.jsx';
import { useAuth } from '../../hooks/useAuth.jsx';

const LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Negotiating', 'Future Plan', 'Won', 'Lost'];
const LEAD_PRIORITIES = ['Hot', 'Warm', 'Cold'];

export default function LeadFilters({ filters, onChange }) {
  const { user } = useAuth();
  const isTeamMember = user?.role === 'TEAM_MEMBER';
  const [localSearch, setLocalSearch] = useState(filters.search || '');
  const [showFilters, setShowFilters] = useState(() => Boolean(
    filters.departureFrom || filters.departureTo || filters.tripName || filters.priority || filters.assignedTo || filters.createdFrom || filters.createdTo
  ));

  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  useEffect(() => {
    setLocalSearch(filters.search || '');
  }, [filters.search]);

  useEffect(() => {
    const handler = setTimeout(() => {
      if (localSearch !== (filtersRef.current.search || '')) {
        onChange({ ...filtersRef.current, search: localSearch });
      }
    }, 350);
    return () => clearTimeout(handler);
  }, [localSearch, onChange]);

  const set = (key) => (e) => onChange({ ...filtersRef.current, [key]: e.target.value, page: 1 });

  const activeCount = [
    Boolean(filters.stage),
    Boolean(filters.departureFrom || filters.departureTo),
    Boolean(filters.tripName),
    Boolean(filters.missingTrip),
    Boolean(filters.missingDate),
    Boolean(filters.departureWindow),
    Boolean(filters.priority),
    Boolean(filters.assignedTo),
    Boolean(filters.createdFrom || filters.createdTo),
    filters.sort && filters.sort !== 'newest',
  ].filter(Boolean).length;

  const handleClearAll = () => {
    setLocalSearch('');
    onChange({
      ...filters,
      search: '',
      stage: '',
      departureFrom: '',
      departureTo: '',
      tripName: '',
      missingTrip: '',
      missingDate: '',
      departureWindow: '',
      priority: '',
      assignedTo: '',
      createdFrom: '',
      createdTo: '',
      sort: 'newest',
      page: 1,
    });
  };

  return (
    <div className="w-full">
      {/* Sleek Single-Line Command Bar */}
      <div className="flex flex-wrap items-start sm:items-center justify-between gap-2.5 w-full">
        {/* Left: Search input + Quick Stage Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          {/* Search Box with instant clear button */}
          <div className="relative w-full sm:w-64 lg:w-72">
            <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Search size={14} />
            </span>
            <input
              type="text"
              className="input pl-8 pr-7 !h-8 !text-xs placeholder:text-xs w-full bg-white dark:bg-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-700/50 focus:bg-white border-slate-200 dark:border-zinc-700"
              placeholder="Search by name, ID, phone, email…"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => {
                  setLocalSearch('');
                  onChange({ ...filters, search: '', page: 1 });
                }}
                className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Quick Stage Filter Pills (Single-Select) */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => onChange({ ...filters, stage: '', page: 1 })}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                !filters.stage
                  ? 'bg-slate-800 text-white dark:bg-zinc-200 dark:text-zinc-900 shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-400'
              }`}
            >
              All Stages
            </button>
            {LEAD_STAGES.map((stg) => {
              const isActive = filters.stage === stg;
              return (
                <button
                  key={stg}
                  type="button"
                  onClick={() => onChange({ ...filters, stage: isActive ? '' : stg, page: 1 })}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                    isActive
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  {stg}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: "Upper se Slider" Toggle Button & Reset */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="h-8 px-2 text-[11px] text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 flex items-center gap-1 transition cursor-pointer"
              title="Reset all filters"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowFilters((prev) => !prev)}
            className={`h-8 px-2.5 text-xs rounded-lg border font-medium flex items-center gap-1.5 transition cursor-pointer ${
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
        </div>
      </div>

      {/* Peak-Season Quick Targeting Strip: Missing Info & Close Departures */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mr-0.5">
          Focus:
        </span>
        <button
          type="button"
          onClick={() => onChange({ ...filters, missingTrip: filters.missingTrip ? '' : '1', page: 1 })}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
            filters.missingTrip
              ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          No Trip
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...filters, missingDate: filters.missingDate ? '' : '1', page: 1 })}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
            filters.missingDate
              ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          No Date
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...filters,
              departureWindow: filters.departureWindow === 'this_weekend' ? '' : 'this_weekend',
              page: 1,
            })
          }
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
            filters.departureWindow === 'this_weekend'
              ? 'bg-emerald-100 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-700 dark:text-emerald-300'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          This Weekend
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...filters,
              departureWindow: filters.departureWindow === 'next_7_days' ? '' : 'next_7_days',
              page: 1,
            })
          }
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
            filters.departureWindow === 'next_7_days'
              ? 'bg-emerald-100 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-700 dark:text-emerald-300'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          Next 7 Days
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...filters,
              departureWindow: filters.departureWindow === 'past' ? '' : 'past',
              page: 1,
            })
          }
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
            filters.departureWindow === 'past'
              ? 'bg-rose-100 border-rose-300 text-rose-800 dark:bg-rose-950/50 dark:border-rose-700 dark:text-rose-300'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          Past Date
        </button>
        {filters.missingTrip && filters.missingDate && (
          <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium ml-1">
            (No trip OR no date)
          </span>
        )}
      </div>

      {/* Upper se Slider (Collapsible Top Filter Panel) */}
      {showFilters && (
        <div className="mt-2.5 p-3.5 bg-slate-50 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-xl flex flex-wrap items-end gap-3 animate-fade-in shadow-xs">
          {/* Trip Name Filter */}
          <div className="w-44">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Trip Name</label>
            <input
              type="text"
              placeholder="e.g. Manali, Kasol…"
              value={filters.tripName || ''}
              onChange={set('tripName')}
              className="input h-8 text-xs w-full bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700"
            />
          </div>

          {/* Departure Date Range (matching Created filter style) */}
          <DateRangeField
            label="Departure Date"
            from={filters.departureFrom}
            to={filters.departureTo}
            onFromChange={set('departureFrom')}
            onToChange={set('departureTo')}
            onClear={() => onChange({ ...filters, departureFrom: '', departureTo: '', page: 1 })}
          />

          <div className="w-36">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Priority</label>
            <Select
              className="w-full"
              inputClassName="w-full h-8 text-xs py-0 bg-white dark:bg-zinc-800"
              value={filters.priority || ''}
              onChange={set('priority')}
              options={[{ value: '', label: 'All Priorities' }, ...LEAD_PRIORITIES]}
            />
          </div>

          {!isTeamMember && (
            <div className="w-44">
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Assigned Agent</label>
              <TeamMemberSelect
                value={filters.assignedTo}
                onChange={(name) => onChange({ ...filters, assignedTo: name })}
                className="w-full"
              />
            </div>
          )}

          <DateRangeField
            label="Created"
            from={filters.createdFrom}
            to={filters.createdTo}
            onFromChange={set('createdFrom')}
            onToChange={set('createdTo')}
            onClear={() => onChange({ ...filters, createdFrom: '', createdTo: '' })}
          />

          <div className="w-44">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Sort Order</label>
            <Select
              className="w-full"
              inputClassName="w-full h-8 text-xs py-0 bg-white dark:bg-zinc-800"
              value={filters.sort}
              onChange={set('sort')}
              options={[
                { value: 'newest', label: 'Newest First' },
                { value: 'oldest', label: 'Oldest First' },
                { value: 'departure_asc', label: 'Departure: Soonest First' },
              ]}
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
