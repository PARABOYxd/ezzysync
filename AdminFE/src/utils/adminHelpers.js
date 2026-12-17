/**
 * Format a timestamp into short Indian date + relative recency label.
 */
export function formatDateAndRelative(dateVal, { activePrefix = false } = {}) {
  if (!dateVal) {
    return {
      dateLabel: '-',
      timeLabel: '',
      relativeLabel: activePrefix ? 'No activity yet' : '',
      tone: 'text-slate-400 dark:text-zinc-500',
    };
  }
  const d = new Date(dateVal);
  const dateLabel = d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timeLabel = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) {
    return {
      dateLabel,
      timeLabel,
      relativeLabel: activePrefix ? 'Active today' : 'Today',
      tone: 'text-emerald-600 dark:text-emerald-400 font-semibold',
    };
  }
  if (diffDays === 1) {
    return {
      dateLabel,
      timeLabel,
      relativeLabel: activePrefix ? 'Active yesterday' : 'Yesterday',
      tone: 'text-emerald-600 dark:text-emerald-400 font-medium',
    };
  }
  if (diffDays <= 7) {
    return {
      dateLabel,
      timeLabel,
      relativeLabel: activePrefix ? `Active ${diffDays}d ago` : `${diffDays}d ago`,
      tone: 'text-slate-500 dark:text-zinc-400',
    };
  }
  return {
    dateLabel,
    timeLabel,
    relativeLabel: activePrefix ? `Inactive ${diffDays}d` : `${diffDays}d ago`,
    tone: activePrefix ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-400 dark:text-zinc-500',
  };
}

/**
 * Normalize Indian/international phone digits into a wa.me URL.
 */
export function buildWaHref(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return null;
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}`;
}
