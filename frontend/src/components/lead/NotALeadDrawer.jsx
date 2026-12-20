import React, { useEffect, useState } from 'react';
import { UserX, RotateCcw, Phone, Loader2, Search } from 'lucide-react';
import Drawer from '../common/Drawer.jsx';
import * as leadService from '../../services/leadService';
import { formatRelativeDate } from '../../utils/formatters';
import { useToast } from '../../hooks/useToast.jsx';

export default function NotALeadDrawer({ open, onClose, onRestored }) {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState(null);
  const [query, setQuery] = useState('');

  const loadList = async () => {
    setLoading(true);
    try {
      const list = await leadService.getNotALeads();
      setItems(list);
    } catch {
      toast.error('Could not load Not a Lead list.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setQuery('');
      loadList();
    }
  }, [open]);

  const handleRestore = async (item) => {
    setRestoringId(item.leadId);
    try {
      await leadService.restoreLead(item.leadId);
      setItems((prev) => prev.filter((l) => l.leadId !== item.leadId));
      toast.success('Restored back to Leads.');
      onRestored?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not restore lead.');
    } finally {
      setRestoringId(null);
    }
  };

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (l) =>
          String(l.customerName || '').toLowerCase().includes(q) ||
          String(l.phone || '').toLowerCase().includes(q) ||
          String(l.interest || '').toLowerCase().includes(q)
      )
    : items;

  return (
    <Drawer open={open} onClose={onClose} title={`Not a Lead (${items.length})`} size="md">
      <div className="space-y-4">
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          B2B, vendor, or personal numbers marked as Not a Lead stay hidden from Leads &amp; Follow-ups while keeping their WhatsApp chat intact. Restore any contact below if marked by mistake.
        </p>

        {items.length > 0 && (
          <div className="relative">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or phone…"
              className="input pl-8 !h-9 text-xs w-full"
            />
          </div>
        )}

        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-slate-100 dark:bg-zinc-800 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-10 px-4 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 text-slate-400">
            <UserX className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-zinc-700" />
            <p className="text-xs font-medium">
              {items.length === 0 ? 'No contacts marked as Not a Lead yet.' : 'No matching contacts found.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden bg-white dark:bg-zinc-900">
            {filtered.map((item) => (
              <div key={item.leadId} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-zinc-100 truncate">
                    {item.customerName || item.phone || 'Contact'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    {item.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone size={10} /> {item.phone}
                      </span>
                    )}
                    {item.notALeadAt && <span>· Marked {formatRelativeDate(item.notALeadAt)}</span>}
                    {item.markedBy && <span>by {item.markedBy}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={restoringId === item.leadId}
                  onClick={() => handleRestore(item)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800 transition disabled:opacity-50 cursor-pointer"
                >
                  {restoringId === item.leadId ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <RotateCcw size={12} />
                  )}
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  );
}
