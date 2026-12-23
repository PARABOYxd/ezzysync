import { useCallback, useRef, useState } from 'react';
import * as leadService from '../services/leadService';

const PAGE_SIZE = 200;

/**
 * The Lead Pool's data: pending transfers, unassigned leads page by page, and
 * the totals. `refresh` keeps everything already scrolled through, so claiming
 * a lead far down the list does not throw the agent back to the top.
 */
export default function useLeadPool({ onError, onCountChange }) {
  const [leads, setLeads] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const shownRef = useRef(0);
  // Only the newest request may write: a claim refreshes the list while a
  // page may still be on its way.
  const requestRef = useRef(0);
  const refreshingRef = useRef(false);

  const refresh = useCallback(async ({ fromTop = false } = {}) => {
    const request = ++requestRef.current;
    refreshingRef.current = true;
    setLoading(true);
    setLoadingMore(false);
    setLoadMoreFailed(false);
    try {
      const limit = fromTop ? PAGE_SIZE : Math.max(PAGE_SIZE, shownRef.current);
      const data = await leadService.getLeadPoolOverview({ limit });
      if (request !== requestRef.current) return;
      shownRef.current = data.leads.length;
      setLeads(data.leads);
      setTransfers(data.transfers);
      setUnassignedCount(Number(data.unassignedCount || 0));
      setHasMore(data.hasMore);
      onCountChange?.(Number(data.totalCount || 0));
    } catch {
      if (request === requestRef.current) onError?.();
    } finally {
      if (request === requestRef.current) {
        refreshingRef.current = false;
        setLoading(false);
      }
    }
  }, [onCountChange, onError]);

  const loadMore = async () => {
    const last = leads[leads.length - 1];
    if (!last || !hasMore || refreshingRef.current || loadingMore) return;
    const request = ++requestRef.current;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const data = await leadService.getLeadPoolPage({ before: last.leadId, limit: PAGE_SIZE });
      if (request !== requestRef.current) return;
      const known = new Set(leads.map((l) => l.leadId));
      const next = [...leads, ...(data.leads || []).filter((l) => !known.has(l.leadId))];
      shownRef.current = next.length;
      setLeads(next);
      setHasMore(Boolean(data.hasMore));
    } catch {
      if (request === requestRef.current) setLoadMoreFailed(true);
    } finally {
      if (request === requestRef.current) setLoadingMore(false);
    }
  };

  return { leads, transfers, unassignedCount, hasMore, loading, loadingMore, loadMoreFailed, refresh, loadMore };
}
