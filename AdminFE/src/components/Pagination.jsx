import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Shared pagination bar with page-size selector for AdminFE tables.
 */
export default function Pagination({
  currentPage = 1,
  totalPages = 1,
  totalCount = 0,
  limit = 20,
  itemName = 'records',
  onPageChange,
  onLimitChange,
  pageSizeOptions = [5, 10, 20, 50, 100],
  className = '',
}) {
  if (totalCount === 0 || (totalPages <= 1 && !onLimitChange)) return null;

  const start = Math.min((currentPage - 1) * limit + 1, totalCount);
  const end = Math.min(currentPage * limit, totalCount);

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (currentPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages];
    }
    if (currentPage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
  };

  const pages = getPageNumbers();

  return (
    <div
      className={`flex flex-col sm:flex-row justify-between items-center gap-3 pt-3 text-xs text-slate-500 dark:text-zinc-400 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
        <span>
          Showing <span className="font-semibold text-slate-700 dark:text-zinc-200">{start}</span> to{' '}
          <span className="font-semibold text-slate-700 dark:text-zinc-200">{end}</span> of{' '}
          <span className="font-semibold text-slate-700 dark:text-zinc-200">{totalCount}</span> {itemName}
        </span>

        {onLimitChange && (
          <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-zinc-400">
            <span>Show</span>
            <select
              aria-label="Rows per page"
              value={limit}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-xs font-semibold text-slate-700 dark:text-zinc-200 outline-none focus:border-amber-500 cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <ChevronLeft size={14} />
            <span className="hidden sm:inline">Prev</span>
          </button>

          {pages.map((p, idx) =>
            p === '...' ? (
              <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-400">
                ...
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                className={`min-w-[30px] px-2 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                  p === currentPage
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                {p}
              </button>
            )
          )}

          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
