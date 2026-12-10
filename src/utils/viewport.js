import { useSyncExternalStore } from 'react';

/**
 * Single source of truth for responsive viewport tiers.
 *
 * Keeps phones in portrait (<768px) AND short landscape phones (<=500px tall,
 * <1024px wide, landscape) on the compact mobile layout so desktop `md:`/`lg:`
 * panes never crush content when a phone is rotated.
 *
 * Mirror of the `phone:` / `tablet:` variants in `tailwind.config.js`.
 */
export const PHONE_MEDIA_QUERY =
  '(max-width: 767.98px), (max-width: 1023.98px) and (max-height: 500px) and (orientation: landscape)';

export const TABLET_UP_MEDIA_QUERY =
  '(min-width: 768px) and (min-height: 500.02px), (min-width: 1024px)';

export const DESKTOP_MEDIA_QUERY =
  '(min-width: 1024px) and (min-height: 500.02px)';

export const MOBILE_SCROLL_MEDIA_QUERY =
  '(pointer: coarse) and (max-width: 767.98px), (pointer: coarse) and (max-width: 1023.98px) and (max-height: 500px) and (orientation: landscape)';

export function matchesMediaQuery(query) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(query).matches;
}

export function useMediaQuery(query, serverFallback = false) {
  return useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
      }
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onStoreChange);
      return () => mq.removeEventListener('change', onStoreChange);
    },
    () => matchesMediaQuery(query),
    () => serverFallback
  );
}

export function useIsPhoneViewport() {
  return useMediaQuery(PHONE_MEDIA_QUERY, false);
}

export function useIsTabletUpViewport() {
  return useMediaQuery(TABLET_UP_MEDIA_QUERY, true);
}

export function useIsDesktopViewport() {
  return useMediaQuery(DESKTOP_MEDIA_QUERY, true);
}

