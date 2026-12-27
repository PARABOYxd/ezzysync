import { CheckSquare, RotateCcw } from 'lucide-react';
import Modal from './Modal.jsx';

export default function FieldSelectionModal({
  open,
  onClose,
  title,
  subtitle,
  fields,
  selectedKeys,
  onChange,
  onResetDefaults,
  extraContent = null,
  manualCopyText = '',
  previewText = '',
  confirmLabel = 'Confirm',
  confirmIcon: ConfirmIcon = null,
  onConfirm,
  loading = false,
}) {
  const allSelected = fields.length > 0 && selectedKeys.length === fields.length;

  const toggleKey = (key) => {
    if (selectedKeys.includes(key)) {
      onChange(selectedKeys.filter((k) => k !== key));
    } else {
      // Keep canonical catalog order for predictable output columns/lines
      const next = fields
        .map((f) => f.key)
        .filter((k) => k === key || selectedKeys.includes(k));
      onChange(next);
    }
  };

  const toggleAll = () => {
    onChange(allSelected ? [] : fields.map((f) => f.key));
  };

  return (
    <Modal open={open} onClose={onClose} title={title} size="md">
      <div className="space-y-4">
        {subtitle && (
          <p className="text-xs text-slate-500 dark:text-zinc-400">{subtitle}</p>
        )}

        {extraContent}

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Select Fields ({selectedKeys.length}/{fields.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleAll}
                className="text-[11px] font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 flex items-center gap-1 cursor-pointer"
              >
                <CheckSquare size={12} />
                {allSelected ? 'Clear All' : 'Select All'}
              </button>
              {onResetDefaults && (
                <button
                  type="button"
                  onClick={onResetDefaults}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-zinc-400 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw size={12} />
                  Defaults
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {fields.map((field) => {
              const checked = selectedKeys.includes(field.key);
              return (
                <label
                  key={field.key}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs font-medium cursor-pointer transition select-none ${
                    checked
                      ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-950/30 text-brand-800 dark:text-brand-200'
                      : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleKey(field.key)}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 shrink-0"
                  />
                  <span className="truncate">{field.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {manualCopyText && (
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Tap text below to select &amp; copy manually
            </label>
            <textarea
              readOnly
              value={manualCopyText}
              onFocus={(e) => e.target.select()}
              rows={5}
              className="w-full text-xs font-mono bg-amber-50/50 dark:bg-zinc-950 border border-amber-300 dark:border-amber-800 rounded-xl p-2.5 text-slate-800 dark:text-zinc-200"
            />
          </div>
        )}

        {previewText && (
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
              Format Preview
            </span>
            <pre className="text-[11px] leading-relaxed font-mono bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl p-3 max-h-40 overflow-y-auto whitespace-pre-wrap text-slate-700 dark:text-zinc-300">
              {previewText}
            </pre>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary text-xs px-4 py-2"
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading || selectedKeys.length === 0}
            className="btn-primary text-xs px-4 py-2 flex items-center gap-1.5 disabled:opacity-50"
          >
            {ConfirmIcon && <ConfirmIcon size={14} />}
            <span>{loading ? 'Processing...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
