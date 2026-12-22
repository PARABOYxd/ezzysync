import { useCallback, useEffect, useRef, useState } from 'react';
import * as leadService from '../services/leadService';
import { useToast } from './useToast.jsx';

const COLUMN_STEP = 50;
// The API returns at most this many cards for one column.
export const MAX_COLUMN_CARDS = 500;

const newestFirst = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);

/**
 * The Kanban board's data: the newest cards of each stage, the true count of
 * every stage, and "load more" per column. The board used to download every
 * lead of the agency on each load.
 */
export default function useLeadPipeline({ enabled = true, search = '', assignedTo = '' } = {}) {
  const [leads, setLeads] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadingStage, setLoadingStage] = useState('');
  const columnSizeRef = useRef({});
  const requestRef = useRef(0);
  const toast = useToast();

  const reload = useCallback(async () => {
    if (!enabled) return;
    const request = ++requestRef.current;
    setLoadingStage('');
    // Keep what "Load more" already opened.
    const limit = Math.max(COLUMN_STEP, ...Object.values(columnSizeRef.current));
    try {
      const data = await leadService.getLeadPipeline({ search, assignedTo, limit });
      if (request !== requestRef.current) return;
      setLeads(data.leads || []);
      setCounts(data.counts || {});
    } catch {
      if (request === requestRef.current) toast.error('Could not load pipeline.');
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [enabled, search, assignedTo, toast]);

  useEffect(() => {
    columnSizeRef.current = {};
    reload();
  }, [reload]);

  const loadMore = async (stage) => {
    const request = ++requestRef.current;
    const shown = leads.filter((l) => l.stage === stage).length;
    const limit = Math.min(shown + COLUMN_STEP, MAX_COLUMN_CARDS);
    setLoadingStage(stage);
    try {
      const data = await leadService.getLeadPipeline({ search, assignedTo, stage, limit });
      if (request !== requestRef.current) return;
      columnSizeRef.current[stage] = limit;
      const fresh = data.leads || [];
      const freshIds = new Set(fresh.map((l) => l.leadId));
      setLeads((prev) => [
        ...prev.filter((l) => l.stage !== stage && !freshIds.has(l.leadId)),
        ...fresh,
      ].sort(newestFirst));
      setCounts((prev) => ({ ...prev, [stage]: data.counts?.[stage] || 0 }));
    } catch {
      if (request === requestRef.current) toast.error('Could not load more leads.');
    } finally {
      if (request === requestRef.current) setLoadingStage('');
    }
  };

  /** Moves a card on screen only; the caller saves it. */
  const moveLead = (leadId, from, to) => {
    if (from === to) return;
    setLeads((prev) => prev.map((l) => (l.leadId === leadId ? { ...l, stage: to } : l)));
    setCounts((prev) => ({
      ...prev,
      [from]: Math.max((prev[from] || 0) - 1, 0),
      [to]: (prev[to] || 0) + 1,
    }));
  };

  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return { leads, counts, total, loading, loadingStage, reload, loadMore, moveLead };
}
