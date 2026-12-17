import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Mail, Phone, ArrowRight, GitMerge, AlertTriangle } from 'lucide-react';
import * as customerService from '../services/customerService';
import { formatDate } from '../utils/formatters';
import { SkeletonTableRows } from '../components/common/Skeleton.jsx';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/common/Table.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Modal from '../components/common/Modal.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Pagination from '../components/common/Pagination.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

export default function Customers() {
  const { user } = useAuth();
  const canMerge = user?.role === 'ADMIN' || user?.permissions?.leads?.update || user?.permissions?.bookings?.update;
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalCount: 0, totalPages: 1, currentPage: 1, limit: 20 });
  const [duplicateGroups, setDuplicateGroups] = useState([]);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [primaryByGroup, setPrimaryByGroup] = useState({});
  const [manualPrimaryId, setManualPrimaryId] = useState('');
  const [mergingKey, setMergingKey] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const toast = useToast();

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 400);
    return () => clearTimeout(handler);
  }, [searchInput]);

  useEffect(() => {
    setLoading(true);
    customerService.getCustomers({ search: debouncedSearch, page, limit: 20 })
      .then((data) => {
        setCustomers(data.customers || []);
        setPagination(data.pagination || { totalCount: 0, totalPages: 1, currentPage: 1, limit: 20 });
      })
      .catch(() => toast.error('Could not load customers.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, page, refreshNonce]);

  useEffect(() => {
    if (!canMerge) return;
    customerService.getDuplicateGroups()
      .then((groups) => {
        setDuplicateGroups(groups || []);
        const defaults = {};
        (groups || []).forEach((g) => {
          if (g.customers?.[0]?.id) defaults[g.key] = g.customers[0].id;
        });
        setPrimaryByGroup(defaults);
      })
      .catch(() => {});
  }, [canMerge, refreshNonce]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleMergeGroup = async (group) => {
    const primaryId = primaryByGroup[group.key] || group.customers[0]?.id;
    const duplicateIds = group.customers.filter((c) => c.id !== primaryId).map((c) => c.id);
    if (!primaryId || duplicateIds.length === 0) return;

    setMergingKey(group.key);
    try {
      const res = await customerService.mergeCustomers({ primaryId, duplicateIds });
      toast.success(`Merged ${res.mergedCount} duplicate record${res.mergedCount > 1 ? 's' : ''}.`);
      setSelectedIds([]);
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not merge duplicate customers.');
    } finally {
      setMergingKey(null);
    }
  };

  const selectedCustomers = customers.filter((c) => selectedIds.includes(c.id));

  const openManualMerge = () => {
    if (selectedCustomers.length < 2) return;
    setManualPrimaryId(selectedCustomers[0].id);
    setMergeModalOpen(true);
  };

  const handleManualMerge = async () => {
    const primaryId = manualPrimaryId || selectedCustomers[0]?.id;
    const duplicateIds = selectedCustomers.filter((c) => c.id !== primaryId).map((c) => c.id);
    if (!primaryId || duplicateIds.length === 0) return;

    setMergingKey('manual');
    try {
      const res = await customerService.mergeCustomers({ primaryId, duplicateIds });
      toast.success(`Merged ${res.mergedCount} customer record${res.mergedCount > 1 ? 's' : ''}.`);
      setSelectedIds([]);
      setMergeModalOpen(false);
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not merge customers.');
    } finally {
      setMergingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
          <span>Customers</span>
          <span className="text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 font-semibold px-2 py-0.5 rounded-full">
            {pagination.totalCount}
          </span>
        </h1>
        <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
          {canMerge && selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={openManualMerge}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
            >
              <GitMerge size={14} /> Merge Selected ({selectedIds.length})
            </button>
          )}
          {canMerge && duplicateGroups.length > 0 && (
            <button
              type="button"
              onClick={() => { setManualPrimaryId(''); setMergeModalOpen(true); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 text-xs font-semibold transition cursor-pointer"
            >
              <AlertTriangle size={14} />
              <span>{duplicateGroups.length} Duplicate{duplicateGroups.length > 1 ? 's' : ''}</span>
            </button>
          )}
          <div className="w-full sm:w-64">
            <Input icon={Search} placeholder="Search name, email, phone…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        {/* Desktop Table View */}
        <div className="hidden md:block">
          <Table>
            <Thead>
              {canMerge && <Th className="w-10" />}
              <Th>Name</Th>
              <Th>Contact</Th>
              <Th>First Seen</Th>
              <Th>Last Active</Th>
              <Th className="text-right">Actions</Th>
            </Thead>
            <Tbody>
              {loading && <SkeletonTableRows rows={8} cols={canMerge ? 6 : 5} />}
              {!loading && customers.map((c) => (
                <Tr key={c.id}>
                  {canMerge && (
                    <Td className="w-10">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={() => toggleSelect(c.id)}
                        aria-label={`Select ${c.name || c.phone}`}
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500/20 cursor-pointer"
                      />
                    </Td>
                  )}
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950/20 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-xs shrink-0">
                        {(c.name || '?').slice(0, 1).toUpperCase()}
                      </div>
                      <span className="font-medium text-slate-700 dark:text-zinc-200">{c.name || 'Unnamed Customer'}</span>
                    </div>
                  </Td>
                  <Td className="text-slate-500 dark:text-zinc-400 text-xs">
                    <div className="flex flex-col gap-0.5">
                      {c.email && <span className="flex items-center gap-1.5"><Mail size={11} /> {c.email}</span>}
                      <span className="flex items-center gap-1.5"><Phone size={11} /> {c.phone}</span>
                    </div>
                  </Td>
                  <Td className="text-slate-500 dark:text-zinc-400 text-xs">{formatDate(c.first_seen_at)}</Td>
                  <Td className="text-slate-500 dark:text-zinc-400 text-xs">{formatDate(c.last_activity_at)}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <Link
                        to={`/customers/${c.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                      >
                        View Profile <ArrowRight size={12} />
                      </Link>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </div>

        {/* Mobile Cards View */}
        <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
          {loading && (
            <div className="p-6 text-center text-slate-400 text-xs">
              <span className="animate-spin inline-block mr-2">⏳</span> Loading customer profiles...
            </div>
          )}
          {!loading && customers.map((c) => (
            <div key={c.id} className="p-4 space-y-3 hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {canMerge && (
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(c.id)}
                      onChange={() => toggleSelect(c.id)}
                      aria-label={`Select ${c.name || c.phone}`}
                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-500/20 shrink-0"
                    />
                  )}
                  <div className="w-10 h-10 rounded-full bg-brand-50 dark:bg-brand-950/20 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-sm shrink-0">
                    {(c.name || '?').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-bold text-slate-800 dark:text-zinc-100 text-sm truncate">{c.name || 'Unnamed Customer'}</h4>
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500">Active: {formatDate(c.last_activity_at)}</p>
                  </div>
                </div>
                <Link
                  to={`/customers/${c.id}`}
                  className="px-3 py-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300 text-xs font-semibold hover:bg-brand-100 transition inline-flex items-center gap-1 min-h-[36px] shrink-0"
                >
                  Profile <ArrowRight size={12} />
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-zinc-400 pt-1">
                {c.phone && (
                  <a href={`tel:${c.phone}`} className="flex items-center gap-1 hover:text-brand-600 font-mono">
                    <Phone size={12} className="text-brand-500" /> {c.phone}
                  </a>
                )}
                {c.email && (
                  <a href={`mailto:${c.email}`} className="flex items-center gap-1 hover:text-brand-600 truncate max-w-[200px]">
                    <Mail size={12} className="text-slate-400" /> {c.email}
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
        {!loading && customers.length === 0 && (
          <EmptyState
            title="No customers yet"
            message="A customer profile is created automatically the first time someone books, gets quoted, or becomes a lead - nothing to set up here."
          />
        )}
      </div>

      {!loading && (
        <Pagination
          currentPage={page}
          totalPages={pagination.totalPages}
          totalCount={pagination.totalCount}
          limit={pagination.limit}
          itemName="customers"
          onPageChange={setPage}
          className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
        />
      )}

      <Modal
        open={mergeModalOpen}
        onClose={() => !mergingKey && setMergeModalOpen(false)}
        title={manualPrimaryId ? 'Merge Selected Customers' : 'Review & Merge Duplicate Customers'}
        size="lg"
      >
        {manualPrimaryId ? (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-zinc-300">
              Select the primary customer profile to keep. All bookings, leads, and itineraries from the other selected customer(s) will be moved to the primary profile.
            </p>
            <div className="space-y-2">
              {selectedCustomers.map((c) => (
                <label
                  key={c.id}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                    manualPrimaryId === c.id
                      ? 'border-brand-500 bg-brand-50/40 dark:bg-brand-950/20'
                      : 'border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/40'
                  }`}
                >
                  <input
                    type="radio"
                    name="manualPrimaryCustomer"
                    checked={manualPrimaryId === c.id}
                    onChange={() => setManualPrimaryId(c.id)}
                    className="mt-1 text-brand-600 focus:ring-brand-500/20"
                  />
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="font-semibold text-slate-800 dark:text-zinc-100">{c.name || 'Unnamed Customer'}</div>
                    <div className="text-slate-500 dark:text-zinc-400 flex flex-wrap gap-x-3 mt-0.5">
                      <span className="font-mono">{c.phone}</span>
                      {c.email && <span>{c.email}</span>}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-zinc-800">
              <Button type="button" variant="ghost" onClick={() => setMergeModalOpen(false)} disabled={!!mergingKey}>
                Cancel
              </Button>
              <Button type="button" onClick={handleManualMerge} disabled={mergingKey === 'manual'}>
                {mergingKey === 'manual' ? 'Merging...' : 'Merge into Primary'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {duplicateGroups.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
                No duplicate customer records detected right now.
              </p>
            ) : (
              duplicateGroups.map((group) => (
                <div key={group.key} className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 space-y-2.5 bg-slate-50/40 dark:bg-zinc-900/40">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-full border border-amber-200/70 dark:border-amber-900/50">
                      {group.reason}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleMergeGroup(group)}
                      disabled={mergingKey === group.key}
                    >
                      <GitMerge size={13} />
                      {mergingKey === group.key ? 'Merging...' : 'Merge Group'}
                    </Button>
                  </div>
                  <div className="space-y-1.5">
                    {group.customers.map((c) => (
                      <label
                        key={c.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs transition ${
                          (primaryByGroup[group.key] || group.customers[0]?.id) === c.id
                            ? 'border-brand-500 bg-white dark:bg-zinc-900'
                            : 'border-slate-200/70 dark:border-zinc-800/80 bg-white/60 dark:bg-zinc-950/40'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`dup-group-${group.key}`}
                          checked={(primaryByGroup[group.key] || group.customers[0]?.id) === c.id}
                          onChange={() => setPrimaryByGroup((prev) => ({ ...prev, [group.key]: c.id }))}
                          className="mt-0.5 text-brand-600 focus:ring-brand-500/20"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-zinc-100 truncate">
                              {c.name || 'Unnamed Customer'}
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-zinc-500 shrink-0">
                              {c.bookings_count || 0} bookings · {c.leads_count || 0} leads · {c.quotations_count || 0} quotes
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-zinc-400 flex flex-wrap gap-x-3 mt-0.5">
                            <span className="font-mono">{c.phone}</span>
                            {c.email && <span>{c.email}</span>}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
