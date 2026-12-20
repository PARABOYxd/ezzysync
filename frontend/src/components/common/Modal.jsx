import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useMobileViewport, scrollFocusedInputIntoView } from '../../hooks/useMobileViewport.js';

export default function Modal({ open, onClose, title, children, size = 'md', zIndex = 'z-[60]' }) {
  const viewportBox = useMobileViewport();
  if (!open) return null;
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', '2xl': 'max-w-6xl' };

  return createPortal(
    <div
      style={viewportBox ? { height: `${viewportBox.height}px`, top: `${viewportBox.top}px`, bottom: 'auto' } : undefined}
      className={`fixed ${viewportBox ? 'inset-x-0' : 'inset-0'} ${zIndex} flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-200 overflow-hidden`}
    >
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />
      <div className={`relative bg-white dark:bg-zinc-900 rounded-2xl shadow-card w-full ${widths[size]} ${viewportBox ? 'max-h-[96%]' : 'max-h-[92dvh] sm:max-h-[90vh]'} overflow-hidden border border-slate-100 dark:border-zinc-800 flex flex-col`}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-zinc-800 sticky top-0 bg-white dark:bg-zinc-900 rounded-t-2xl z-10 shrink-0">
          <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-zinc-100 truncate pr-2">{title}</h3>
          <button 
            onClick={onClose} 
            className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-400 dark:text-zinc-500 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>
        <div
          onFocusCapture={scrollFocusedInputIntoView}
          className="p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] scroll-pb-20 overflow-y-auto overscroll-contain no-scrollbar flex-1 min-h-0"
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
