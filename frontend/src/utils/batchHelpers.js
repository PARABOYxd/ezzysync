const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function defaultShortDate(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split('-');
  const mon = MONTHS[Number(m) - 1] || m;
  return `${Number(d)} ${mon} ${y}`;
}

export function isAutoBatchName(batch) {
  if (!batch?.name) return true;
  const dep = String(batch.departureDate || '').slice(0, 10);
  const autoName = `${String(batch.tripName || '').trim()} - ${dep}`.trim().toLowerCase();
  return String(batch.name).trim().toLowerCase() === autoName;
}

export function getCustomBatchLabel(batch) {
  if (!batch?.name || isAutoBatchName(batch)) return '';
  return String(batch.name).trim();
}

export function formatBatchDateRange(batch, formatDateFn = defaultShortDate) {
  const start = String(batch?.departureDate || '').slice(0, 10);
  const end = String(batch?.boardingEndDate || '').slice(0, 10);
  if (!start) return '';
  if (end && end > start) {
    return `${formatDateFn(start)} – ${formatDateFn(end)}`;
  }
  return formatDateFn(start);
}

export function formatBatchDropdownLabel(batch, formatDateFn = defaultShortDate) {
  const dateStr = formatBatchDateRange(batch, formatDateFn);
  const seats = `${Number(batch?.confirmedSeats || 0)}/${Number(batch?.totalCapacity || 0)}`;
  const custom = getCustomBatchLabel(batch);
  const trip = String(batch?.tripName || '').trim();

  if (custom) {
    return `${dateStr ? `${dateStr} · ` : ''}${custom} (${seats})${trip ? ` · ${trip}` : ''}`;
  }
  return `${dateStr ? `${dateStr} · ` : ''}${trip || batch?.name || 'Batch'} (${seats})`;
}

export function filterSelectableBatches(batches = [], currentBatchId = '', todayIso) {
  const today = todayIso || new Date().toISOString().slice(0, 10);
  return (batches || []).filter((b) => {
    if (!b || b.deleted) return false;
    if (currentBatchId && b.id === currentBatchId) return true;
    if (b.status === 'Completed' || b.status === 'Cancelled') return false;
    const start = String(b.departureDate || '').slice(0, 10);
    const end = String(b.boardingEndDate || '').slice(0, 10);
    const effectiveEnd = end && end > start ? end : start;
    if (effectiveEnd && effectiveEnd < today) return false;
    return true;
  });
}
