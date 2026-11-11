import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export default function AnalyticsSelect({ label, value, options, onChange, className = '' }) {
  const id = useId();
  const trigger = useRef(null);
  const list = useRef(null);
  const [position, setPosition] = useState(null);
  const isOpen = position !== null;
  const selected = options.find((option) => option.value === value);

  const open = () => {
    const bounds = trigger.current.getBoundingClientRect();
    const edge = 8;
    const gap = 6;
    const width = Math.min(Math.max(160, bounds.width), window.innerWidth - 2 * edge);
    const below = window.innerHeight - bounds.bottom - gap - edge;
    const above = bounds.top - gap - edge;
    const opensUp = below < Math.min(248, options.length * 44 + 8) && above > below;
    setPosition({
      width,
      left: Math.max(edge, Math.min(bounds.left, window.innerWidth - width - edge)),
      maxHeight: Math.min(248, opensUp ? above : below),
      ...(opensUp ? { bottom: window.innerHeight - bounds.top + gap } : { top: bounds.bottom + gap }),
    });
  };

  const closeAndFocus = () => {
    setPosition(null);
    trigger.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!isOpen) return;
    const popup = list.current;
    const activeOption = popup.querySelector('[aria-selected="true"]') || popup.firstElementChild;
    activeOption?.focus({ preventScroll: true });
    if (activeOption) popup.scrollTop = Math.max(0, activeOption.offsetTop - popup.clientHeight / 2);

    const handleOutside = (event) => {
      if (!popup.contains(event.target) && !trigger.current?.contains(event.target)) {
        setPosition(null);
      }
    };
    const closeOnMovement = (event) => {
      if (!popup.contains(event.target)) {
        if (popup.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
        setPosition(null);
      }
    };
    const closeOnResize = () => {
      if (popup.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
      setPosition(null);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('scroll', closeOnMovement, true);
    window.addEventListener('resize', closeOnResize);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('scroll', closeOnMovement, true);
      window.removeEventListener('resize', closeOnResize);
    };
  }, [isOpen]);

  const handleListKeyDown = (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      closeAndFocus();
      return;
    }

    const items = Array.from(list.current.children);
    const index = items.indexOf(document.activeElement);
    let nextIndex;
    if (event.key === 'ArrowDown') nextIndex = Math.min(index + 1, items.length - 1);
    else if (event.key === 'ArrowUp') nextIndex = Math.max(index - 1, 0);
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else return;

    event.preventDefault();
    items[nextIndex]?.focus({ preventScroll: true });
    items[nextIndex]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label + ': ' + (selected?.label ?? '')}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={isOpen ? closeAndFocus : open}
        onKeyDown={(event) => {
          if (!isOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            open();
          }
        }}
        className={'inline-flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 text-left text-sm font-medium text-slate-800 hover:border-emerald-500/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 aria-expanded:border-emerald-600 aria-expanded:ring-2 aria-expanded:ring-emerald-600/15 sm:min-h-9 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ' + className}
      >
        <span className="truncate">{selected?.label}</span>
        <ChevronDown aria-hidden="true" className={'h-4 w-4 shrink-0 text-slate-500 ' + (isOpen ? 'rotate-180' : '')} />
      </button>
      {isOpen && createPortal(
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label={label}
          style={position}
          onKeyDown={handleListKeyDown}
          className="fixed z-[100] overflow-y-auto overscroll-contain rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {options.map((option) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={active}
                onClick={() => {
                  onChange(option.value);
                  closeAndFocus();
                }}
                className={'flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 sm:text-xs ' + (active
                  ? 'bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'text-slate-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800')}
              >
                <span className="min-w-0 break-words">{option.label}</span>
                {active && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
}
