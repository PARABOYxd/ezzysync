import React from 'react';
import { MAX_COLUMN_CARDS } from '../../hooks/useLeadPipeline';

/** Foot of a Kanban column that has more leads than cards on screen. */
export default function PipelineLoadMore({ stage, shown, total, loading, onLoadMore }) {
  if (shown >= total) return null;
  if (shown >= MAX_COLUMN_CARDS) {
    return (
      <p className="py-2 text-center text-[11px] text-slate-500 dark:text-zinc-400">
        Newest {shown} of {total} shown. Search to find older leads.
      </p>
    );
  }
  return (
    <button
      type="button"
      disabled={loading}
      onClick={() => onLoadMore(stage)}
      aria-label={`Load more ${stage} leads`}
      className="w-full py-2 rounded-lg border border-dashed border-slate-300 dark:border-zinc-700 text-[11px] font-semibold text-slate-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 transition disabled:opacity-60 cursor-pointer"
    >
      {loading ? 'Loading…' : `Load more (${shown} of ${total})`}
    </button>
  );
}
