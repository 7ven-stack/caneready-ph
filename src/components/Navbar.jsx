import React, { lazy, Suspense, useState, useMemo, useRef, useEffect } from 'react';
import {
  RefreshCw,
  Database,
  Download,
  Sun,
  Moon,
  Table,
  Map,
  BarChart3,
  Bell,
  LogOut,
  MoreHorizontal,
} from 'lucide-react';
import { supabase } from '../supabaseClient.js';
import NotificationPanel from './NotificationPanel.jsx';
import { IconButton, ButtonGroup } from './IconButton.jsx';
import { checkIsReadOnly } from '../utils/lotPermissions.js';
import {
  buildNotificationData,
  loadNotificationState,
  pruneNotificationState,
  saveNotificationState,
} from '../utils/notificationState.js';
import { getStatusColors } from '../utils/statusColors.js';
import LiveStatusPill from './LiveStatusPill.jsx';
const ProjectSwitcher = lazy(() => import('./ProjectSwitcher.jsx'));

// Hidden for now: the "View Only" badge and the database/sync status pill.
// Change to true to show them again (the pill is also the re-sync button).
const SHOW_STATUS_BADGES = false;
const MAIN_VIEWS = [
  { id: 'table', label: 'Table', icon: Table },
  { id: 'map', label: 'Map', icon: Map },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

export default function Navbar({
  onOpenNewLotModal,
  dataSource,
  isOnline,
  onRefresh,
  onExport,
  darkMode,
  onToggleDarkMode,
  viewMode = 'table',
  onViewModeChange,
  lots = [],
  onQuickScheduleCut,
  onSelectLot,
  onReviewUnscheduled,
  isLoading = false,
  hasLoadError = false,
  user = null,
  isReadOnly = false,
  liveStatus = 'offline',
  onRetryLive,
  projectSwitcher = null,
  onExportPlanting = null,
  plantingDue30Count = 0,
}) {
  const effectiveReadOnly = isReadOnly || (user ? checkIsReadOnly(user) : false);
  const activePlantingProject = projectSwitcher?.activeProject || null;
  const isPlantingMode = Boolean(projectSwitcher?.activeProjectId && activePlantingProject);
  const activeExportHandler = isPlantingMode ? onExportPlanting : onExport;
  const canExport = !effectiveReadOnly && Boolean(activeExportHandler);
  const showExport = canExport && viewMode !== 'analytics';
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isBellPulsing, setIsBellPulsing] = useState(false);
  const [notifAnnouncement, setNotifAnnouncement] = useState('');
  const notifRef = useRef(null);
  const bellButtonRef = useRef(null);
  const overflowRef = useRef(null);
  const overflowTriggerRef = useRef(null);
  const prevUnreadCountRef = useRef(null);

  const validLotIds = useMemo(() => {
    const ids = new Set();
    for (const lot of lots) {
      if (lot?.id) ids.add(String(lot.id));
    }
    return ids;
  }, [lots]);

  const userScopeKey = user?.id || user?.email || 'anon';
  const [notifState, setNotifState] = useState(() =>
    loadNotificationState(user, validLotIds)
  );

  useEffect(() => {
    const loaded = loadNotificationState(user, validLotIds);
    setNotifState(loaded);
    if (validLotIds.size > 0) {
      saveNotificationState(user, loaded, validLotIds);
    }
    prevUnreadCountRef.current = null;
  }, [userScopeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (validLotIds.size === 0) return;
    setNotifState((prev) => {
      const pruned = pruneNotificationState(prev, validLotIds);
      if (
        pruned.readKeys.size === prev.readKeys.size &&
        pruned.hiddenKeys.size === prev.hiddenKeys.size
      ) {
        return prev;
      }
      saveNotificationState(user, pruned, validLotIds);
      return pruned;
    });
  }, [validLotIds, user]);

  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstallable, setIsInstallable] = useState(false);

useEffect(() => {
  const handleBeforeInstallPrompt = (e) => {
    e.preventDefault();
    setDeferredPrompt(e);
    setIsInstallable(true);
  };
  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
}, []);

const handleInstallClick = async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  if (outcome === 'accepted') {
    setDeferredPrompt(null);
    setIsInstallable(false);
  }
};

  const notificationData = useMemo(
    () =>
      isPlantingMode
        ? { items: [], unreadCount: 0, dueCount: 0, totalCount: 0, unscheduledCount: 0 }
        : buildNotificationData(lots, notifState.readKeys, notifState.hiddenKeys),
    [isPlantingMode, lots, notifState.readKeys, notifState.hiddenKeys]
  );

  const {
    items: notifItems,
    unreadCount,
    dueCount,
    totalCount,
    unscheduledCount,
  } = notificationData;

  const updateNotifState = (updater) => {
    setNotifState((prev) => {
      const next = updater(prev);
      saveNotificationState(user, next, validLotIds);
      return next;
    });
  };

  const handleMarkRead = (key) => {
    if (!key) return;
    updateNotifState((prev) => {
      if (prev.readKeys.has(key)) return prev;
      const nextRead = new Set(prev.readKeys);
      nextRead.add(key);
      return { ...prev, readKeys: nextRead };
    });
  };

  const handleToggleRead = (key) => {
    if (!key) return;
    updateNotifState((prev) => {
      const nextRead = new Set(prev.readKeys);
      if (nextRead.has(key)) nextRead.delete(key);
      else nextRead.add(key);
      return { ...prev, readKeys: nextRead };
    });
  };

  const handleMarkAllRead = () => {
    updateNotifState((prev) => {
      const nextRead = new Set(prev.readKeys);
      for (const item of notifItems) {
        nextRead.add(item.key);
      }
      return { ...prev, readKeys: nextRead };
    });
  };

  const handleHideNotification = (key) => {
    if (!key) return;
    updateNotifState((prev) => {
      const nextHidden = new Set(prev.hiddenKeys);
      nextHidden.add(key);
      return { ...prev, hiddenKeys: nextHidden };
    });
  };

  const closeNotifications = ({ restoreFocus = false } = {}) => {
    setIsNotifOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        bellButtonRef.current?.focus();
      });
    }
  };

  useEffect(() => {
    if (isLoading) return;
    const prev = prevUnreadCountRef.current;
    prevUnreadCountRef.current = unreadCount;

    if (prev !== null && unreadCount !== prev) {
      setNotifAnnouncement(
        unreadCount === 0
          ? 'All harvest notifications read'
          : `${unreadCount} unread harvest ${unreadCount === 1 ? 'notification' : 'notifications'}`
      );
    }

    if (prev !== null && unreadCount > prev) {
      setIsBellPulsing(true);
      const timer = setTimeout(() => setIsBellPulsing(false), 700);
      return () => clearTimeout(timer);
    }
  }, [unreadCount, isLoading]);

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  // Close notification popover on outside click or Escape key
  useEffect(() => {
    if (!isNotifOpen) return;
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setIsNotifOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        closeNotifications({ restoreFocus: true });
      }
    };
    document.addEventListener('pointerdown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isNotifOpen]);

  useEffect(() => {
    function closeOutside(event) {
      const menu = overflowRef.current;
      if (menu?.open && !menu.contains(event.target)) menu.open = false;
    }

    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, []);

  function closeMobileOverflow() {
    overflowRef.current.open = false;
    overflowTriggerRef.current.focus();
  }

  const handleSignOut = () => supabase.auth.signOut();

  return (
    <>
    <header className="cane-navbar sticky top-0 z-40 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-xs transition-colors min-h-14 pt-[env(safe-area-inset-top,0px)] flex shrink-0 items-center select-none">
      <div className="max-w-[1920px] w-full mx-auto px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3">
        {/* Brand Identity & Project Switcher */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          <div className="cane-brand-tile w-9 h-9 md:w-10 md:h-10 rounded-xl bg-white ring-1 ring-slate-200 dark:ring-slate-600 shadow-sm flex items-center justify-center shrink-0 p-1">
            <img src="/hpco-logo.png" alt="HPCO logo" className="h-full w-full object-contain" draggable={false} />
          </div>
          {!projectSwitcher && (
            <span className="cane-mobile-screen-title truncate text-lg font-semibold md:hidden">
              {MAIN_VIEWS.find(({ id }) => id === viewMode)?.label}
            </span>
          )}
          {SHOW_STATUS_BADGES && isReadOnly && (
            <span className="sm:hidden inline-flex items-center text-xs font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              View Only
            </span>
          )}
          <div className="hidden md:block min-w-0 truncate">
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                HPCO Harvest Profile
              </h1>
              {!isPlantingMode && (
                <span className="hidden xl:inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80">
                  CY 2026-2027
                </span>
              )}
              {SHOW_STATUS_BADGES && isReadOnly && (
                <span className="inline-flex items-center text-xs font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  View Only
                </span>
              )}
              {SHOW_STATUS_BADGES && (
                <IconButton
                  icon={RefreshCw}
                  label={`Re-sync database (${dataSource})`}
                  onClick={onRefresh}
                >
                  <span
                    aria-hidden="true"
                    className={
                      'absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ' +
                      (isOnline ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-amber-500')
                    }
                  />
                </IconButton>
              )}
            </div>
            <p
              title={
                isPlantingMode
                  ? `Planting Project · ${activePlantingProject.name}`
                  : 'Planter Harvest Schedule, Field Hectarage & GIS Coordinate Monitor'
              }
              className="text-xs text-slate-500 dark:text-slate-400 truncate hidden lg:block"
            >
              {isPlantingMode
                ? `Planting Project · ${activePlantingProject.name}`
                : 'Planter Harvest Schedule, Field Hectarage & GIS Coordinate Monitor'}
            </p>
          </div>
          {projectSwitcher && (
            <Suspense fallback={null}>
              <ProjectSwitcher
                {...projectSwitcher}
                isReadOnly={effectiveReadOnly}
              />
            </Suspense>
          )}
        </div>

        {/* Right Controls: Live Status + Table/Map Switcher + Notification Bell + Theme + Export + Sign Out */}
        <div className="cane-navbar-actions flex items-center gap-2 shrink-0">
          {viewMode !== 'analytics' && (
            <LiveStatusPill
              status={liveStatus}
              onRetry={onRetryLive || onRefresh}
            />
          )}
          {/* Phone-only sync button: status dot + refresh icon */}
          {SHOW_STATUS_BADGES && (
            <IconButton
              icon={RefreshCw}
              label={'Re-sync database. Data source: ' + dataSource}
              onClick={onRefresh}
              className="sm:hidden"
            >
              <span
                aria-hidden="true"
                className={
                  'absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ' +
                  (isOnline ? 'bg-emerald-400' : 'bg-amber-500')
                }
              />
            </IconButton>
          )}

          {onViewModeChange && (
            <nav aria-label="Main views" className="cane-desktop-nav cane-icon-group inline-flex items-center gap-0.5">
              {MAIN_VIEWS.map(({ id, label, icon: ViewIcon }) => {
                const isActive = viewMode === id;
                return (
                  <IconButton
                    key={id}
                    icon={ViewIcon}
                    label={label}
                    variant={isActive ? 'primary' : 'default'}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onViewModeChange(id)}
                  />
                );
              })}
            </nav>
          )}

          {/* NOTIFICATION BELL & POPOVER */}
          <div ref={notifRef} className="relative inline-flex">
            <span className="sr-only" aria-live="polite" aria-atomic="true">
              {notifAnnouncement}
            </span>
            <IconButton
              buttonRef={bellButtonRef}
              icon={<Bell className={'w-5 h-5' + (isBellPulsing ? ' cane-bell-pulse' : '')} strokeWidth={2} aria-hidden="true" />}
              label={
                unreadCount > 0
                  ? `Notifications (${unreadCount} unread)`
                  : 'Notifications'
              }
              active={isNotifOpen}
              onClick={() => setIsNotifOpen((prev) => !prev)}
              aria-expanded={isNotifOpen}
              aria-haspopup="dialog"
              className="cane-notification-trigger"
            >
              {unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className={
                    'absolute -top-1.5 -right-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold shadow-xs tabular-nums ' +
                    (isBellPulsing ? 'cane-bell-pulse ' : '') +
                    (dueCount > 0
                      ? getStatusColors('Harvest Due').bellBadge
                      : getStatusColors('Upcoming').bellBadge)
                  }
                >
                  {badgeText}
                </span>
              )}
            </IconButton>

            <NotificationPanel
              isOpen={isNotifOpen}
              items={notifItems}
              unreadCount={unreadCount}
              dueCount={dueCount}
              totalCount={totalCount}
              unscheduledCount={unscheduledCount}
              isLoading={!isPlantingMode && isLoading}
              hasLoadError={!isPlantingMode && hasLoadError}
              isReadOnly={effectiveReadOnly}
              emptyStateOverride={
                isPlantingMode
                  ? plantingDue30Count > 0
                    ? {
                        title: `${plantingDue30Count} planting ${plantingDue30Count === 1 ? 'field' : 'fields'} due within 30 days`,
                        message:
                          'Expected harvests for this planting project are tracked separately from harvest lots. Review them in Table or Analytics.',
                      }
                    : {
                        title: 'No planting reminders',
                        message:
                          'No planting fields in this project are due for expected harvest within 30 days.',
                      }
                  : null
              }
              onRetry={onRefresh}
              onClose={closeNotifications}
              onMarkRead={handleMarkRead}
              onToggleRead={handleToggleRead}
              onMarkAllRead={handleMarkAllRead}
              onHideNotification={handleHideNotification}
              onSelectLot={onSelectLot}
              onRescheduleLot={onQuickScheduleCut}
              onReviewUnscheduled={onReviewUnscheduled}
            />
          </div>

          <ButtonGroup ariaLabel="Utilities and account" className="hidden md:inline-flex">
            <IconButton
              icon={
                darkMode ? (
                  <Sun className="w-5 h-5 text-amber-400" strokeWidth={2} style={{ animation: 'themeIconIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) both' }} aria-hidden="true" />
                ) : (
                  <Moon className="w-5 h-5" strokeWidth={2} style={{ animation: 'themeIconIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) both' }} aria-hidden="true" />
                )
              }
              label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              isToggle
              active={darkMode}
              onClick={onToggleDarkMode}
            />

            {canExport && (
              <IconButton
                icon={Download}
                label={
                  isPlantingMode
                    ? 'Export planting fields (CSV)'
                    : 'Export planter harvest schedule & coordinates'
                }
                disabled={!showExport}
                disabledReason="Switch to Table or Map view to export"
                onClick={() => activeExportHandler?.()}
              />
            )}

            {isInstallable && (
              <IconButton
                icon={Download}
                label="Install HPCO Harvest Profile"
                onClick={handleInstallClick}
              />
            )}

            <IconButton
              icon={LogOut}
              label="Sign out"
              onClick={handleSignOut}
            />
          </ButtonGroup>
          <details ref={overflowRef} className="relative md:hidden"
            onKeyDown={event => {
              if (event.key !== 'Escape' || !event.currentTarget.open) return;
              event.stopPropagation();
              closeMobileOverflow();
            }}>
            <summary ref={overflowTriggerRef} aria-label="More actions" className="cane-mobile-more inline-flex list-none [&::-webkit-details-marker]:hidden items-center justify-center rounded-lg cursor-pointer">
              <MoreHorizontal className="size-5" aria-hidden="true" />
            </summary>
            <div className="cane-mobile-overflow absolute right-0 top-full z-[1300] mt-2 w-48 overflow-y-auto rounded-xl border p-2 text-sm font-medium">
              <button
                type="button"
                aria-pressed={darkMode}
                onClick={() => {
                  closeMobileOverflow();
                  onToggleDarkMode();
                }}
                className="cane-mobile-menu-row flex w-full items-center gap-3 rounded-lg px-3 text-left"
              >
                {darkMode ? <Sun className="size-5" aria-hidden="true" /> : <Moon className="size-5" aria-hidden="true" />}
                {darkMode ? 'Light mode' : 'Dark mode'}
              </button>
              <button
                type="button"
                disabled={!showExport}
                onClick={() => {
                  closeMobileOverflow();
                  activeExportHandler?.();
                }}
                className="cane-mobile-menu-row flex w-full items-center gap-3 rounded-lg px-3 text-left"
              >
                <Download className="size-5" aria-hidden="true" />
                Export
              </button>
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => {
                    closeMobileOverflow();
                    handleInstallClick();
                  }}
                  className="cane-mobile-menu-row flex w-full items-center gap-3 rounded-lg px-3 text-left"
                >
                  <Download className="size-5" aria-hidden="true" />
                  Install App
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  closeMobileOverflow();
                  handleSignOut();
                }}
                className="cane-mobile-menu-row flex w-full items-center gap-3 rounded-lg px-3 text-left"
              >
                <LogOut className="size-5" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </details>
        </div>
      </div>
    </header>
    {onViewModeChange && (
      <nav aria-label="Main views" className="cane-mobile-nav hidden">
        {MAIN_VIEWS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={viewMode === id ? 'page' : undefined}
            onClick={() => onViewModeChange(id)}
            className="flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-semibold">
            <span className="cane-mobile-nav-pill grid h-7 w-14 place-items-center rounded-full">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    )}
    </>
  );
}
