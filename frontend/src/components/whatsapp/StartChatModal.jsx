import React from 'react';
import { MessageSquare, X, Loader2, Send } from 'lucide-react';
import { useMobileViewport, scrollFocusedInputIntoView } from '../../hooks/useMobileViewport.js';

export default function StartChatModal({
  open,
  onClose,
  phone,
  setPhone,
  message,
  setMessage,
  onSubmit,
  starting,
}) {
  const viewportBox = useMobileViewport();
  if (!open) return null;

  return (
    <div
      style={viewportBox ? { height: `${viewportBox.height}px`, top: `${viewportBox.top}px`, bottom: 'auto' } : undefined}
      onFocusCapture={scrollFocusedInputIntoView}
      className={`fixed ${viewportBox ? 'inset-x-0' : 'inset-0'} bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden`}
    >
      <div className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-sm border border-slate-200 dark:border-slate-700 flex flex-col ${viewportBox ? 'max-h-[96%]' : 'max-h-[92dvh]'} overflow-hidden`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center">
              <MessageSquare size={15} className="text-emerald-600 dark:text-emerald-400" />
            </div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">Start New Chat</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={onSubmit} className="p-5 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Phone Number</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9136520538 or +919136520538"
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Opening Message <span className="font-normal text-slate-400">(optional)</span></label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Hi! I'm reaching out regarding..."
              rows={3}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={starting || !phone.trim()}
              className="flex-1 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5"
            >
              {starting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              {starting ? 'Starting...' : 'Start Chat'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
