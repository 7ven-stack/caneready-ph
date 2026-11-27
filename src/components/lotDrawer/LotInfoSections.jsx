import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Images, Layers, MapPin, Pencil, User } from 'lucide-react';

function cleanValue(value) {
  const text = String(value ?? '').trim();
  if (!text || /^(not provided|not specified|n\/a|—|-)$/i.test(text)) return '';
  return text;
}

function DetailItem({ label, children, fullWidth = false }) {
  return (
    <div className={fullWidth ? 'min-w-0 min-[480px]:col-span-2' : 'min-w-0'}>
      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-semibold text-slate-900 dark:text-white">
        {children}
      </dd>
    </div>
  );
}

export default function LotInfoSections({
  lot,
  lat,
  lng,
  isReadOnly,
  onEdit,
  lotPhotos = null,
  onOpenFieldPhotos,
}) {
  const [copiedCoords, setCopiedCoords] = useState(false);

  const millingDest = cleanValue(lot.millingDestination || lot.milling_destination);
  const hacienda = cleanValue(lot.hacienda);
  const barangay = cleanValue(lot.barangay);
  const city = cleanValue(lot.city);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
  const coordString = hasCoords ? `${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E` : '';

  const variety = cleanValue(lot.variety);
  const cropClass = cleanValue(lot.cropClass);
  const notes = cleanValue(lot.harvestNotes);

  const hasFieldPhotos = Boolean(lotPhotos && lotPhotos.totalPhotos > 0 && onOpenFieldPhotos);
  const showPlanterSection = Boolean(millingDest || hasFieldPhotos);
  const showLocationSection = Boolean(hacienda || barangay || city || hasCoords);
  const showFieldSection = Boolean(variety || cropClass || notes);

  if (!showPlanterSection && !showLocationSection && !showFieldSection) {
    return null;
  }

  const handleCopyCoords = async () => {
    if (!hasCoords) return;
    const raw = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(raw);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      {/* Planter section (only non-repeated fields: Milling destination) */}
      {showPlanterSection && (
        <section className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <User className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Planter
            </h3>
            {!isReadOnly && onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                Edit
              </button>
            )}
          </div>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2">
            {millingDest && (
              <DetailItem label="Milling destination" fullWidth>{millingDest}</DetailItem>
            )}
            {hasFieldPhotos && (
              <DetailItem label="Drive uploads" fullWidth>
                <button
                  type="button"
                  onClick={() => onOpenFieldPhotos(lot)}
                  className="inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 hover:border-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-300 dark:hover:bg-slate-700"
                >
                  <Images className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Field Photos ({lotPhotos.totalPhotos})</span>
                </button>
              </DetailItem>
            )}
          </dl>
        </section>
      )}

      {/* Location section */}
      {showLocationSection && (
        <section className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Location
            </h3>
            {!isReadOnly && onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                Edit
              </button>
            )}
          </div>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2">
            {hacienda && <DetailItem label="Hacienda">{hacienda}</DetailItem>}
            {barangay && <DetailItem label="Barangay">{barangay}</DetailItem>}
            {city && <DetailItem label="City / Municipality">{city}</DetailItem>}
            {hasCoords && (
              <DetailItem label="Coordinates" fullWidth>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {coordString}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCoords}
                    aria-label="Copy coordinates"
                    className="inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 sm:px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {copiedCoords ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${lat},${lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-emerald-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400"
                  >
                    Open in Google Maps
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                </div>
              </DetailItem>
            )}
          </dl>
        </section>
      )}

      {/* Field details (only rendered if Variety, Crop class, or Notes exist) */}
      {showFieldSection && (
        <section className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Field details
            </h3>
          </div>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2">
            {variety && <DetailItem label="Variety">{variety}</DetailItem>}
            {cropClass && <DetailItem label="Crop class">{cropClass}</DetailItem>}
            {notes && (
              <DetailItem label="Notes" fullWidth>
                <span className="font-medium text-slate-700 dark:text-slate-200">{notes}</span>
              </DetailItem>
            )}
          </dl>
        </section>
      )}
    </div>
  );
}

