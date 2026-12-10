import React from 'react';
import {
  ArrowLeft,
  X,
  Building2,
  Phone,
  ExternalLink,
  Layers,
  Scissors,
} from 'lucide-react';
import LotHeaderBadges from '../LotHeaderBadges.jsx';

function formatAddressLine(lot) {
  const parts = [lot.hacienda, lot.barangay, lot.city]
    .map((part) => String(part || '').trim())
    .filter((part) => part !== '' && !/^(not provided|n\/a|—|-)$/i.test(part));
  return parts.join(' · ');
}

export default function LotDrawerHeader({
  lot,
  isReadOnly,
  isEditingInfo,
  isHistoryTab,
  contactOk,
  lat,
  lng,
  mobileTableSheet,
  mobileCloseRef,
  detailsTabRef,
  historyTabRef,
  onClose,
  onOpenDetails,
  onOpenHistory,
  onUseSavedLot,
  onTabKeyDown,
}) {
  const addressLine = formatAddressLine(lot);
  const association = String(lot.association || '').trim();
  const hasAssociation = association !== '' && !/^(not provided|n\/a|—|-)$/i.test(association);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
  const cleanPhone = contactOk ? String(lot.contactNumber).replace(/[^\d+]/g, '') : '';

  const tabClass = (active) =>
    'inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ' +
    (active
      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white');

  // Hide header close X on full-screen mobile when read-only footer provides the single Close button
  const closeBtnVisibility = isReadOnly ? 'hidden sm:inline-flex' : 'inline-flex';

  return (
    <div className="shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Header: fixed layout, never changes height at runtime */}
      <header className="cane-lot-sheet-header px-4 sm:px-5">
          <div className="space-y-1.5 py-2.5 [@media(max-height:520px)]:space-y-0.5 [@media(max-height:520px)]:py-1.5">
            {/* Row 1: lot ID + status chip + close X */}
            <div className="cane-lot-sheet-header-row flex items-center justify-between gap-2">
              <div className="cane-lot-sheet-badges flex flex-wrap items-center gap-1.5">
                <LotHeaderBadges lot={lot} />
              </div>
              <button
                ref={mobileCloseRef}
                type="button"
                onClick={onClose}
                title="Close (Esc)"
                aria-label="Close"
                className={`cane-lot-sheet-close -mr-1 ${closeBtnVisibility} h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-300 dark:hover:bg-slate-800`}
              >
                <X className="cane-lot-sheet-x size-5" aria-hidden="true" />
                {mobileTableSheet && (
                  <ArrowLeft className="cane-lot-sheet-back hidden size-5" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Row 2: planter name */}
            <div>
              <h2
                id="lot-drawer-title"
                title={lot.planter}
                className="truncate text-lg font-bold leading-snug tracking-tight text-slate-900 dark:text-white"
              >
                {lot.planter}
              </h2>

              {/* Row 3: single muted address line with truncation + tooltip */}
              {addressLine && (
                <p
                  title={addressLine}
                  className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400 [@media(max-height:520px)]:hidden"
                >
                  {addressLine}
                </p>
              )}
            </div>

            {/* Row 4: association chip, tappable tel: phone, open in maps icon */}
            {(hasAssociation || contactOk || hasCoords || (!isReadOnly && !isEditingInfo && lot.rowVersion && !lot.pendingSync && onUseSavedLot)) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 [@media(max-height:520px)]:hidden">
                {hasAssociation && (
                  <span className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                    <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate max-w-[160px]" title={association}>
                      {association}
                    </span>
                  </span>
                )}
                {contactOk && (
                  <a
                    href={`tel:${cleanPhone}`}
                    title={`Call ${lot.contactNumber}`}
                    aria-label={`Call planter at ${lot.contactNumber}`}
                    className="inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold tabular-nums text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Phone className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>{lot.contactNumber}</span>
                  </a>
                )}
                {hasCoords && (
                  <a
                    href={`https://www.google.com/maps?q=${lat},${lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open in Google Maps"
                    aria-label="Open lot location in Google Maps"
                    className="inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-emerald-300"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                {!isReadOnly && !isEditingInfo && lot.rowVersion && !lot.pendingSync && onUseSavedLot && (
                  <button
                    type="button"
                    onClick={() => onUseSavedLot(lot)}
                    className="inline-flex min-h-11 sm:min-h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Use saved lot
                  </button>
                )}
              </div>
            )}
          </div>
      </header>

      {/* Sticky Tabs */}
      <div className="px-4 pb-2.5 pt-1 [@media(max-height:520px)]:pb-1.5 [@media(max-height:520px)]:pt-0 sm:px-5">
        <div
          role="tablist"
          aria-label="Lot detail views"
          onKeyDown={onTabKeyDown}
          className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
        >
          <button
            ref={detailsTabRef}
            id="lot-tab-details"
            type="button"
            role="tab"
            aria-selected={!isHistoryTab}
            aria-controls="lot-panel-details"
            tabIndex={!isHistoryTab ? 0 : -1}
            onClick={onOpenDetails}
            className={tabClass(!isHistoryTab)}
          >
            <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Details</span>
          </button>
          <button
            ref={historyTabRef}
            id="lot-tab-history"
            type="button"
            role="tab"
            aria-selected={isHistoryTab}
            aria-controls="lot-panel-history"
            tabIndex={isHistoryTab ? 0 : -1}
            onClick={onOpenHistory}
            className={tabClass(isHistoryTab)}
          >
            <Scissors className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Harvest & Cut Log</span>
          </button>
        </div>
      </div>
    </div>
  );
}

