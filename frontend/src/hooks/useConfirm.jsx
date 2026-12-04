import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';

const ConfirmContext = createContext(null);

const INITIAL_STATE = {
  open: false,
  title: 'Are you sure?',
  message: '',
  danger: true,
  confirmText: 'Confirm',
  cancelText: 'Cancel',
};

/**
 * Provides an imperative async confirm() dialog backed by ConfirmDialog,
 * replacing native browser window.confirm() popups across the app.
 */
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(INITIAL_STATE);
  const resolverRef = useRef(null);

  const settle = useCallback((confirmed) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setState(INITIAL_STATE);
    resolve?.(confirmed);
  }, []);

  const confirm = useCallback((options) => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    const normalized = typeof options === 'string' ? { message: options } : (options || {});
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setState({
        open: true,
        title: normalized.title || 'Are you sure?',
        message: normalized.message || '',
        danger: normalized.danger ?? true,
        confirmText: normalized.confirmText || 'Confirm',
        cancelText: normalized.cancelText || 'Cancel',
      });
    });
  }, []);

  useEffect(() => {
    if (!state.open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        settle(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [state.open, settle]);

  useEffect(() => () => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={state.open}
        onClose={() => settle(false)}
        onConfirm={() => settle(true)}
        title={state.title}
        message={state.message}
        danger={state.danger}
        confirmText={state.confirmText}
        cancelText={state.cancelText}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider');
  return ctx;
}
