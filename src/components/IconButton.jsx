import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';

function isHoverDevice() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: hover)').matches);
}

export function Tooltip({ label, disabled = false, disabledReason, children }) {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const timerRef = useRef(null);
  const tooltipId = useId();

  const text = disabled && disabledReason ? disabledReason : label;

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const placeAbove = rect.bottom + 42 > window.innerHeight && rect.top > 48;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
    const centerX = Math.max(16, Math.min(rect.left + rect.width / 2, window.innerWidth - 16));
    setCoords({ top, left: centerX, placeAbove });
  }, []);

  const scheduleShow = useCallback(() => {
    if (!text || !isHoverDevice()) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      updatePosition();
      setVisible(true);
    }, 150);
  }, [text, clearTimer, updatePosition]);

  const hide = useCallback(() => {
    clearTimer();
    setVisible(false);
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useEffect(() => {
    if (!visible) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') hide();
    };
    const handleScrollOrResize = () => hide();
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [visible, hide]);

  return (
    <span
      ref={triggerRef}
      tabIndex={disabled && disabledReason ? 0 : undefined}
      aria-label={disabled && disabledReason ? `${label}: ${disabledReason}` : undefined}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') scheduleShow();
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={scheduleShow}
      onBlur={hide}
      className="cane-tooltip-wrap inline-flex shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] rounded-lg"
    >
      {children}
      {visible &&
        coords &&
        text &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            onPointerEnter={clearTimer}
            onPointerLeave={hide}
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              transform: coords.placeAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            }}
            className="cane-portal-tooltip fixed z-[1400] max-w-xs pointer-events-auto select-none whitespace-nowrap rounded-lg bg-slate-900/95 dark:bg-slate-800/95 px-2.5 py-1.5 text-[11.5px] font-semibold leading-tight text-slate-50 shadow-lg border border-slate-700/80"
          >
            {text}
          </div>,
          document.body
        )}
    </span>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  active,
  isToggle = false,
  variant = 'default',
  disabledReason,
  buttonRef,
  className = '',
  children,
  type = 'button',
  ...rest
}) {
  const isPressed = isToggle || typeof active === 'boolean' ? Boolean(active) : undefined;
  const variantClass =
    variant === 'primary'
      ? isPressed
        ? 'cane-icon-btn-primary-active'
        : 'cane-icon-btn-primary'
      : variant === 'danger'
      ? isPressed
        ? 'cane-icon-btn-danger-active'
        : 'cane-icon-btn-danger'
      : isPressed
      ? 'cane-icon-btn-active'
      : 'cane-icon-btn-default';

  const renderedIcon = React.isValidElement(Icon) ? (
    Icon
  ) : Icon ? (
    <Icon className="w-5 h-5 shrink-0" strokeWidth={2} aria-hidden="true" />
  ) : null;

  return (
    <Tooltip label={label} disabled={disabled} disabledReason={disabledReason}>
      <button
        ref={buttonRef}
        type={type}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={isToggle ? Boolean(active) : undefined}
        className={`cane-icon-btn ${variantClass} ${className}`.trim()}
        {...rest}
      >
        {renderedIcon}
        {children}
      </button>
    </Tooltip>
  );
}

export function ButtonGroup({ ariaLabel, className = '', children }) {
  const validChildren = React.Children.toArray(children).filter(Boolean);
  if (validChildren.length === 0) return null;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`cane-icon-group inline-flex items-center gap-0.5 shrink-0 ${className}`.trim()}
    >
      {validChildren}
    </div>
  );
}

export default IconButton;

