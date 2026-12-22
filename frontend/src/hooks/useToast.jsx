import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';

const ToastContext = createContext(null);

let idCounter = 0;

export function ToastProvider({ children, initialError = null }) {
  const [toasts, setToasts] = useState([]);
  const shownInitialErrorRef = useRef(false);

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message, type = 'success') => {
      const id = ++idCounter;
      setToasts((prev) => [...prev, { id, message, type }]);

      // Errors stay up longer than confirmations. A server error now carries a
      // reference id the person is asked to send on, and three and a half
      // seconds is not enough time to read a UUID, let alone copy it.
      setTimeout(() => remove(id), type === 'error' ? 10000 : 3500);
    },
    [remove]
  );

  const toast = useMemo(
    () => ({
      success: (msg) => push(msg, 'success'),
      error: (msg) => push(msg, 'error'),
      info: (msg) => push(msg, 'info'),
      warning: (msg) => push(msg, 'warning'),
    }),
    [push]
  );

  useEffect(() => {
    if (initialError && !shownInitialErrorRef.current) {
      shownInitialErrorRef.current = true;
      push(initialError, 'error');
    }
  }, [initialError, push]);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {/* Top centre on desktop: at the bottom right an error sat on the Save
          button of every drawer for ten seconds. */}
      <div className="fixed bottom-20 sm:bottom-auto sm:top-4 left-1/2 -translate-x-1/2 z-[120] flex flex-col gap-2 w-80 max-w-[92vw] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => remove(t.id)}
            role="status"
            title="Click to dismiss"
            // whitespace-pre-line so the reference id lands on its own line;
            // break-words so a long id cannot push the toast off screen.
            className={`pointer-events-auto rounded-xl px-4 py-3 shadow-soft text-sm font-medium text-white animate-[fadeIn_.2s_ease] cursor-pointer whitespace-pre-line break-words ${
              t.type === 'success' ? 'bg-emerald-600' : t.type === 'error' ? 'bg-red-600' : t.type === 'warning' ? 'bg-amber-600' : 'bg-slate-800'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
