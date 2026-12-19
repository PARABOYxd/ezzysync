import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useMobileViewport, scrollFocusedInputIntoView } from '../../hooks/useMobileViewport.js';

export default function Drawer({ open, onClose, title, children, size = 'md' }) {
  const drawerRef = useRef(null);
  const viewportBox = useMobileViewport();

  const sizeClasses = {
    sm: 'w-full max-w-[400px]',
    md: 'w-full max-w-[600px]',
    lg: 'w-full max-w-[800px]',
    xl: 'w-full max-w-[1000px]',
    full: 'w-full max-w-7xl'
  };

  const widthClass = sizeClasses[size] || sizeClasses.md;

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
      // Reset scroll position to top after browser focus events complete, only when opening
      setTimeout(() => {
        const scrollBody = drawerRef.current?.querySelector('.overflow-y-auto');
        if (scrollBody) {
          scrollBody.scrollTop = 0;
        }
      }, 50);
    } else {
      document.body.style.overflow = 'unset';
    }
    
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [open]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape' && open) onClose?.();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      style={viewportBox ? { height: `${viewportBox.height}px`, top: `${viewportBox.top}px`, bottom: 'auto' } : undefined}
      className={`fixed ${viewportBox ? 'inset-x-0' : 'inset-0'} z-50 flex justify-end items-stretch overflow-hidden`}
    >
      {/* Scrim: 50% black background */}
      <div 
        className="absolute inset-0 bg-black/50 backdrop-blur-xs transition-opacity duration-200" 
        onClick={onClose} 
      />
      
      {/* Drawer Surface */}
      <div 
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Side Drawer'}
        className={`relative bg-white dark:bg-zinc-900 border-l border-slate-200 dark:border-zinc-800 h-full max-h-full flex flex-col shadow-2xl transition-transform duration-200 ease-out transform translate-x-0 overflow-hidden ${widthClass}`}
      >
        {/* Header: grows cleanly if mobile title wraps onto 2 lines */}
        <div className="flex items-start justify-between gap-2 px-4 sm:px-6 py-3 min-h-[3.5rem] sm:min-h-[4rem] border-b border-slate-100 dark:border-zinc-800/80 shrink-0 bg-white dark:bg-zinc-900">
          <div className="flex-1 min-w-0 text-sm sm:text-base font-bold text-slate-800 dark:text-zinc-100 leading-snug pt-1">
            {title}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg hover:bg-slate-50 dark:hover:bg-zinc-800 active:bg-slate-100 dark:active:bg-zinc-700 text-slate-400 dark:text-zinc-500 transition-colors duration-150 drawer-close-btn cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
        
        {/* Scrollable Body with keyboard & safe-area bottom room */}
        <div
          onFocusCapture={scrollFocusedInputIntoView}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] scroll-pb-24 no-scrollbar"
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
