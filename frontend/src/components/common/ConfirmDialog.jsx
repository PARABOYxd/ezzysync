import React from 'react';
import Modal from './Modal';

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Are you sure?',
  message,
  danger = true,
  loading = false,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  zIndex = 'z-[70]',
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" zIndex={zIndex}>
      <p className="text-sm text-slate-500 dark:text-zinc-400 whitespace-pre-line mb-6">{message}</p>
      <div className="flex justify-end gap-3">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
          {cancelText}
        </button>
        <button type="button" className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={loading}>
          {loading ? 'Please wait…' : confirmText}
        </button>
      </div>
    </Modal>
  );
}
