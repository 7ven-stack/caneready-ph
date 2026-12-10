import { useState, useEffect } from 'react';
import { MOBILE_SCROLL_MEDIA_QUERY } from './viewport.js';

const MOBILE_SCROLL_QUERY = MOBILE_SCROLL_MEDIA_QUERY;

function evaluateMobileScrollMode() {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.DEV) {
    try {
      const params = new URLSearchParams(window.location.search);
      const override = params.get('mobileScroll');
      if (override === '1') return true;
      if (override === '0') return false;
    } catch {
      // Ignore malformed search params
    }
  }
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(MOBILE_SCROLL_QUERY).matches;
}

function syncHtmlMobileScrollAttr(active) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute(
    'data-mobile-scroll',
    active ? 'true' : 'false'
  );
}

/**
 * Single source of truth for touch-primary phone scroll behavior.
 * Evaluates `(pointer: coarse) and (max-width: 767px)` (plus dev-only `?mobileScroll=1` override),
 * updates `<html data-mobile-scroll="true|false">`, and returns the boolean.
 */
export function useMobileScroll() {
  const [isMobileScroll, setIsMobileScroll] = useState(() => {
    const initial = evaluateMobileScrollMode();
    syncHtmlMobileScrollAttr(initial);
    return initial;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia(MOBILE_SCROLL_QUERY);
    const update = () => {
      const next = evaluateMobileScrollMode();
      syncHtmlMobileScrollAttr(next);
      setIsMobileScroll(next);
    };

    update();
    mq.addEventListener('change', update);
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update, { passive: true });

    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isMobileScroll;
}

export default useMobileScroll;

