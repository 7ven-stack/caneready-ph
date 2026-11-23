import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export default function AnalyticsSelect({ label, value, options, onChange, overlayRef, className = '', disabled = false }) {
  const id = useId();
  const trigger = useRef(null);
  const list = useRef(null);
  const [position, setPosition] = useState(null);
  const isOpen = position !== null && !disabled;
  const selected = options.find((option) => option.value === value);

  const open = () => {
    const overlay = overlayRef.current?.getBoundingClientRect();
    if (!overlay) return;
    const bounds = trigger.current.getBoundingClientRect();
    const edge = 8;
    const gap = 6;
    const width = Math.max(bounds.width, Math.min(160, overlay.width - 2 * edge));
    const below = overlay.bottom - bounds.bottom - gap - edge;
    const above = bounds.top - overlay.top - gap - edge;
    const opensUp = below < Math.min(248, options.length * 44 + 8) && above > below;
    setPosition({
      width,
      minWidth: bounds.width,
      left: Math.max(0, Math.min(bounds.left - overlay.left, overlay.width - width - edge)),
      maxHeight: Math.max(0, Math.min(248, opensUp ? above : below)),
      ...(opensUp ? { bottom: overlay.bottom - bounds.top + gap } : { top: bounds.bottom - overlay.top + gap }),
    });
  };

  const closeAndFocus = () => {
    setPosition(null);
    trigger.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (disabled) setPosition(null);
  }, [disabled]);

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
    const option = items[nextIndex];
    if (!option) return;
    option.focus({ preventScroll: true });
    const optionBounds = option.getBoundingClientRect();
    const popupBounds = list.current.getBoundingClientRect();
    if (optionBounds.top < popupBounds.top) list.current.scrollTop += optionBounds.top - popupBounds.top;
    if (optionBounds.bottom > popupBounds.bottom) list.current.scrollTop += optionBounds.bottom - popupBounds.bottom;
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        title={selected?.label}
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
        className={'planter-analytics-select planter-analytics-control planter-analytics-focus inline-flex min-h-11 min-w-0 items-center justify-between gap-2 border px-3 text-left font-medium sm:min-h-9 ' + className}
      >
        <span className="min-w-0 truncate">{selected?.label}</span>
        <ChevronDown aria-hidden="true" className={'h-4 w-4 shrink-0 planter-analytics-muted ' + (isOpen ? 'rotate-180' : '')} />
      </button>
      {isOpen && createPortal(
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label={label}
          style={position}
          onKeyDown={handleListKeyDown}
          className="planter-analytics-popup absolute overflow-y-auto overscroll-contain border shadow-lg"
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
                className={'planter-analytics-option planter-analytics-focus flex min-h-11 w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-sm sm:min-h-10 ' + (active
                  ? 'planter-analytics-selected planter-analytics-accent font-semibold'
                  : 'planter-analytics-hover')}
              >
                <span className="min-w-0 break-words">{option.label}</span>
                {active && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
        </div>,
        overlayRef.current
      )}
    </>
  );
}
