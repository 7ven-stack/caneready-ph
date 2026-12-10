import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Eye,
  EyeOff,
  MoreHorizontal,
  RefreshCw,
  X,
} from 'lucide-react';
import { NOTIFICATION_SECTIONS } from '../utils/notificationState.js';
import { getStatusColors } from '../utils/statusColors.js';

const PAGE_SIZE = 20;

const DUE_STATUS_COLORS = getStatusColors('Harvest Due');
const UPCOMING_STATUS_COLORS = getStatusColors('Upcoming');

const URGENCY_STYLES = {
  overdue: {
    icon: AlertCircle,
    badgeClass: DUE_STATUS_COLORS.badge,
    timeClass: DUE_STATUS_COLORS.text,
    label: 'Overdue',
  },
  due: {
    icon: Clock,
    badgeClass: DUE_STATUS_COLORS.badge,
    timeClass: DUE_STATUS_COLORS.text,
    label: 'Due soon',
  },
  upcoming: {
    icon: Calendar,
    badgeClass: UPCOMING_STATUS_COLORS.badge,
    timeClass: 'text-[var(--harvest-muted)]',
    label: 'Upcoming',
  },
};

export default function NotificationPanel({
  isOpen,
  items = [],
  unreadCount = 0,
  dueCount = 0,
  totalCount = 0,
  unscheduledCount = 0,
  isLoading = false,
  hasLoadError = false,
  isReadOnly = false,
  onRetry,
  onClose,
  onMarkRead,
  onToggleRead,
  onMarkAllRead,
  onHideNotification,
  onSelectLot,
  onRescheduleLot,
  onReviewUnscheduled,
  emptyStateOverride = null,
}) {
  const [activeTab, setActiveTab] = useState('ALL');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [openMenuKey, setOpenMenuKey] = useState(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const rowRefs = useRef([]);
  const menuRef = useRef(null);
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setOpenMenuKey(null);
      setFocusedIndex(-1);
      return;
    }
    setVisibleLimit(PAGE_SIZE);
    const frame = requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setOpenMenuKey(null);
    setFocusedIndex(-1);
    rowRefs.current = [];
  }, [activeTab]);

  useEffect(() => {
    if (!openMenuKey) return;
    const handleOutsideMenu = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpenMenuKey(null);
      }
    };
    const handleMenuEsc = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenMenuKey(null);
      }
    };
    document.addEventListener('pointerdown', handleOutsideMenu);
    window.addEventListener('keydown', handleMenuEsc, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideMenu);
      window.removeEventListener('keydown', handleMenuEsc, true);
    };
  }, [openMenuKey]);

  const filteredItems = useMemo(() => {
    if (activeTab === 'UNREAD') return items.filter((item) => !item.isRead);
    if (activeTab === 'DUE') return items.filter((item) => item.isDueSoon);
    return items;
  }, [items, activeTab]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );

  const groupedSections = useMemo(() => {
    const map = new Map();
    for (const sec of NOTIFICATION_SECTIONS) {
      map.set(sec.id, []);
    }
    for (let i = 0; i < visibleItems.length; i += 1) {
      const item = visibleItems[i];
      const bucket = map.get(item.section);
      if (bucket) bucket.push({ ...item, flatIndex: i });
    }
    return NOTIFICATION_SECTIONS
      .map((sec) => ({ ...sec, entries: map.get(sec.id) || [] }))
      .filter((sec) => sec.entries.length > 0);
  }, [visibleItems]);

  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  if (!isOpen) return null;

  const handleOpenRow = (item) => {
    onMarkRead?.(item.key);
    onClose?.({ restoreFocus: false });
    onSelectLot?.(item.lot);
  };

  const handleListKeyDown = (e) => {
    if (visibleItems.length === 0 || openMenuKey) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = focusedIndex < visibleItems.length - 1 ? focusedIndex + 1 : 0;
      setFocusedIndex(next);
      rowRefs.current[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next = focusedIndex > 0 ? focusedIndex - 1 : visibleItems.length - 1;
      setFocusedIndex(next);
      rowRefs.current[next]?.focus();
    }
  };

  const tabs = [
    { id: 'ALL', label: 'All', count: totalCount },
    { id: 'UNREAD', label: 'Unread', count: unreadCount },
    { id: 'DUE', label: 'Due ≤7d', count: dueCount },
  ];

  const emptyMessage =
    activeTab === 'UNREAD'
      ? 'No unread harvest reminders.'
      : activeTab === 'DUE'
        ? 'No lots due within 7 days or overdue.'
        : 'All scheduled harvest reminders are up to date.';

  return (
    <>
      {/* Mobile dim backdrop (phone portrait & short landscape) */}
      <div
        aria-hidden="true"
        onClick={() => onClose?.({ restoreFocus: false })}
        className="fixed inset-0 z-[1290] bg-slate-900/40 dark:bg-slate-950/60 backdrop-blur-[1px] tablet:hidden"
      />

      <div
        role="dialog"
        aria-modal="false"
        aria-label="Notifications"
        className="cane-navbar-notifications fixed inset-x-0 bottom-0 z-[1300] flex max-h-[82dvh] flex-col rounded-t-2xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xl tablet:absolute tablet:inset-x-auto tablet:bottom-auto tablet:right-0 tablet:top-full tablet:mt-2.5 tablet:w-[400px] tablet:max-w-[calc(100vw-1.5rem)] tablet:max-h-[min(70dvh,calc(100dvh-5rem))] tablet:rounded-xl animate-drawer-item"
      >
        {/* Optional mobile drag handle */}
        <div className="flex justify-center pt-2 pb-1 tablet:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[var(--harvest-divider)]" />
        </div>

        {/* Header */}
        <div className="shrink-0 border-b border-[var(--harvest-divider)] px-4 pt-2.5 pb-2.5 sm:pt-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-[15px] font-bold tracking-tight text-[var(--harvest-ink)]">
                Notifications
              </h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[var(--harvest-track)] px-2 py-0.5 text-xs font-bold tabular-nums text-[var(--harvest-muted)]">
                  {unreadCount} unread
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={unreadCount === 0 || isLoading || hasLoadError}
                onClick={() => onMarkAllRead?.()}
                className="inline-flex min-h-[44px] sm:min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[var(--harvest-teal)] transition-colors hover:bg-[var(--harvest-track)] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
              >
                <CheckCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Mark all as read</span>
              </button>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => onClose?.({ restoreFocus: true })}
                aria-label="Close notifications"
                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded-lg text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div
            role="tablist"
            aria-label="Notification filters"
            className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-0.5 text-xs font-semibold"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    'min-h-[44px] sm:min-h-8 rounded-md px-2 py-1 flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] ' +
                    (selected
                      ? 'bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xs'
                      : 'text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
                  }
                >
                  {tab.id === 'DUE' && (
                    <span
                      aria-hidden="true"
                      className={'h-2 w-2 shrink-0 rounded-full ' + DUE_STATUS_COLORS.dot}
                    />
                  )}
                  <span>{tab.label}</span>
                  <span className="font-mono text-xs opacity-75 tabular-nums">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div
          onKeyDown={handleListKeyDown}
          className="cane-notification-list min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {isLoading ? (
            <div className="divide-y divide-[var(--harvest-divider)] p-2" aria-busy="true" aria-label="Loading notifications">
              {[0, 1, 2].map((skeletonIdx) => (
                <div key={skeletonIdx} className="flex items-start gap-3 px-2.5 py-3 motion-safe:animate-pulse">
                  <div className="h-9 w-9 shrink-0 rounded-full bg-[var(--harvest-track)]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-3.5 w-3/4 rounded bg-[var(--harvest-track)]" />
                    <div className="h-3 w-1/2 rounded bg-[var(--harvest-track)]" />
                    <div className="h-2.5 w-2/5 rounded bg-[var(--harvest-track)]" />
                  </div>
                </div>
              ))}
            </div>
          ) : hasLoadError ? (
            <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[var(--harvest-ink)]">
                  Unable to load notifications
                </p>
                <p className="text-xs text-[var(--harvest-muted)]">
                  Check your connection and retry syncing planter lots.
                </p>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-[44px] sm:min-h-9 items-center gap-1.5 rounded-lg border border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-3.5 text-xs font-semibold text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-selected)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <Check className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-bold text-[var(--harvest-ink)]">
                {emptyStateOverride?.title || "You're all caught up"}
              </p>
              <p className="text-xs text-[var(--harvest-muted)]">
                {emptyStateOverride?.message || emptyMessage}
              </p>
            </div>
          ) : (
            <div className="pb-1">
              {groupedSections.map((section) => (
                <section key={section.id} aria-label={section.label} className="relative">
                  <div className="sticky top-0 z-20 border-y border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-4 py-1.5 shadow-2xs">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                      {section.label}
                    </h3>
                  </div>

                  <div className="divide-y divide-[var(--harvest-divider)]">
                    {section.entries.map((item) => {
                      const lot = item.lot;
                      const style = URGENCY_STYLES[item.urgency] || URGENCY_STYLES.upcoming;
                      const lotColors = getStatusColors(lot.status);
                      const UrgencyIcon = style.icon;
                      const isMenuOpen = openMenuKey === item.key;

                      return (
                        <div
                          key={item.key}
                          className={
                            'group relative flex items-start gap-2.5 px-3.5 py-3 transition-colors ' +
                            (!item.isRead
                              ? 'bg-emerald-500/[0.06] dark:bg-emerald-400/[0.09] hover:bg-emerald-500/[0.11] dark:hover:bg-emerald-400/[0.14]'
                              : 'hover:bg-[var(--harvest-track)]')
                          }
                        >
                          {/* Main row clickable button for keyboard + screen reader semantics */}
                          <button
                            ref={(el) => {
                              rowRefs.current[item.flatIndex] = el;
                            }}
                            type="button"
                            onFocus={() => setFocusedIndex(item.flatIndex)}
                            onClick={() => handleOpenRow(item)}
                            className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                          >
                            {/* Circular status icon */}
                            <span
                              aria-label={style.label}
                              className={
                                'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ' +
                                lotColors.badge
                              }
                            >
                              <UrgencyIcon className="w-4 h-4" aria-hidden="true" />
                            </span>

                            {/* 3-line content */}
                            <span className="min-w-0 flex-1 space-y-0.5">
                              {/* Line 1: up to 2 lines, wrap, no ellipsis on first line */}
                              <span
                                className={
                                  'block text-[13px] leading-snug text-[var(--harvest-ink)] line-clamp-2 break-words ' +
                                  (item.isRead ? 'font-medium' : 'font-semibold')
                                }
                              >
                                <span className="font-mono text-xs font-bold text-[var(--harvest-muted)]">
                                  {lot.id}
                                </span>
                                {' · '}
                                <span>{lot.planter || 'Unknown planter'}</span>
                              </span>

                              {/* Line 2: 1 line, truncate with title tooltip */}
                              <span
                                title={item.locationText}
                                className="block truncate text-xs text-[var(--harvest-muted)]"
                              >
                                {item.locationText}
                              </span>

                              {/* Line 3: ONE relative-time label only */}
                              <span
                                className={
                                  'block text-xs font-medium tabular-nums ' +
                                  style.timeClass
                                }
                              >
                                {item.timeLabel}
                              </span>
                            </span>
                          </button>

                          {/* Right side: unread dot + three-dot menu */}
                          <div className="relative flex shrink-0 items-center gap-1 pt-0.5">
                            <span
                              className={
                                'h-2 w-2 rounded-full ' +
                                (!item.isRead
                                  ? 'bg-blue-600 dark:bg-blue-400'
                                  : 'bg-transparent')
                              }
                              aria-hidden="true"
                            />

                            <button
                              type="button"
                              aria-label={`Actions for ${lot.id}`}
                              aria-expanded={isMenuOpen}
                              aria-haspopup="menu"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuKey((prev) =>
                                  prev === item.key ? null : item.key
                                );
                              }}
                              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded-full text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                            >
                              <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                            </button>

                            {isMenuOpen && (
                              <div
                                ref={menuRef}
                                role="menu"
                                aria-label={`Actions for ${lot.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className={
                                  'absolute right-0 z-30 w-48 rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] p-1 shadow-xl ' +
                                  (visibleItems.length > 2 && item.flatIndex >= visibleItems.length - 2
                                    ? 'bottom-full mb-1'
                                    : 'top-full mt-1')
                                }
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuKey(null);
                                    onToggleRead?.(item.key);
                                  }}
                                  className="flex min-h-[44px] sm:min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                                >
                                  <Check className="w-3.5 h-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                                  <span>{item.isRead ? 'Mark as unread' : 'Mark as read'}</span>
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={isReadOnly}
                                  title={
                                    isReadOnly
                                      ? 'Read-only account cannot reschedule lots'
                                      : 'Reschedule harvest date'
                                  }
                                  onClick={() => {
                                    if (isReadOnly) return;
                                    setOpenMenuKey(null);
                                    onClose?.({ restoreFocus: false });
                                    onRescheduleLot?.(lot);
                                  }}
                                  className="flex min-h-[44px] sm:min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                                >
                                  <CalendarClock className="w-3.5 h-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                                  <span>Reschedule</span>
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuKey(null);
                                    handleOpenRow(item);
                                  }}
                                  className="flex min-h-[44px] sm:min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                                >
                                  <Eye className="w-3.5 h-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                                  <span>View lot</span>
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuKey(null);
                                    onHideNotification?.(item.key);
                                  }}
                                  className="flex min-h-[44px] sm:min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                                >
                                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Hide this reminder</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {remainingCount > 0 && (
                <div className="border-t border-[var(--harvest-divider)] p-2.5">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                    className="flex min-h-[44px] sm:min-h-9 w-full items-center justify-center rounded-lg bg-[var(--harvest-track)] px-3 text-xs font-semibold text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-selected)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                  >
                    Show earlier notifications ({remainingCount} more)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer: Single summary row for "No Date" lots + safe-area padding */}
        {!isLoading && !hasLoadError && unscheduledCount > 0 && (
          <div className="shrink-0 border-t border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-2.5 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[var(--harvest-muted)] tabular-nums">
              {unscheduledCount} {unscheduledCount === 1 ? 'lot has' : 'lots have'} no harvest date
            </span>
            <button
              type="button"
              onClick={() => {
                onClose?.({ restoreFocus: false });
                onReviewUnscheduled?.();
              }}
              className="inline-flex min-h-[44px] sm:min-h-8 shrink-0 items-center rounded-lg border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 text-xs font-bold text-[var(--harvest-teal)] transition-colors hover:bg-[var(--harvest-selected)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
            >
              Review
            </button>
          </div>
        )}
        {(!unscheduledCount || isLoading || hasLoadError) && (
          <div className="h-[env(safe-area-inset-bottom,0px)] sm:hidden" aria-hidden="true" />
        )}
      </div>
    </>
  );
}
