import React from 'react';
import { AlertCircle } from 'lucide-react';

// Display-only preview for "Running total from report" mode. All math comes from
// deriveEntryFromRunningTotal / summarizeLoggedHarvest in caneCalculations.js.

const formatTons = (value) =>
  Number(value).toLocaleString('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 3 });
const formatHa = (value) => Number(value).toFixed(2);
const formatLkgTc = (value) =>
  Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function toNumber(text) {
  const value = String(text ?? '').trim();
  if (value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function describeError(error, context) {
  const { totalTons, totalHa, logged, newHa, remainingHa } = context;
  switch (error.code) {
    case 'MISSING_TOTAL_TONS':
      return 'Enter a valid total cane net tons from the report.';
    case 'TONS_NOT_ABOVE_LOGGED':
      return `The report total (${formatTons(totalTons ?? 0)} t) must be more than the ${formatTons(logged.loggedTons)} t already logged. Check the report, or use "This harvest" instead.`;
    case 'HA_BELOW_LOGGED':
      return `Total hectares (${formatHa(totalHa ?? 0)} ha) is less than the ${formatHa(logged.loggedHa)} ha already logged.`;
    case 'HA_EXCEEDS_REMAINING':
      return `This entry would add ${formatHa(newHa ?? 0)} ha, but only ${formatHa(remainingHa)} ha remain on this lot.`;
    case 'NEGATIVE_LKGTC':
      return 'The overall LKG/TC is too low for the entries already logged. Check the report value.';
    default:
      return error.message || 'Check the report figures.';
  }
}

export default function HarvestRunningTotalPreview({
  reported,
  logged,
  derived,
  remainingHa,
  extraErrors = [],
  disabled = false,
  showManual,
  manualValue,
  manualInvalid,
  onManualChange,
  inputClassName,
}) {
  const totalTons = toNumber(reported.totalTons);
  const totalHa = toNumber(reported.totalHa);
  const overallLkgTc = toNumber(reported.overallLkgTc);
  const manualLkgNum = toNumber(manualValue);
  const { newTons, newHa, newLkgTc, canDeriveLkgTc, errors } = derived;
  const awaitingTons = String(reported.totalTons ?? '').trim() === '';
  const visibleErrors = errors.filter((error) => !(awaitingTons && error.code === 'MISSING_TOTAL_TONS'));
  const hasNewTons = newTons !== null && newTons > 0;
  const context = { totalTons, totalHa, logged, newHa, remainingHa };

  const errorItems = [
    ...visibleErrors.map((error) => ({ key: error.code, text: describeError(error, context) })),
    ...extraErrors.map((text) => ({ key: text, text })),
  ];
  const hasErrors = errorItems.length > 0;

  let manualReason = null;
  if (overallLkgTc === null) manualReason = 'Overall LKG/TC left blank.';
  else if (!logged.lkgTcIsClean || (logged.loggedTons > 0 && logged.loggedLkgTc === null)) {
    manualReason = 'Prior entries are missing LKG/TC.';
  } else if (newTons !== null && newTons <= 0.001) {
    manualReason = 'Added tons too small to derive.';
  }

  const cardToneClass = hasErrors
    ? 'border-rose-200 bg-rose-50/90 dark:border-rose-900/70 dark:bg-rose-950/40'
    : hasNewTons
      ? 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-900/80 dark:bg-emerald-950/40'
      : 'border-slate-200 bg-slate-100/70 dark:border-slate-700 dark:bg-slate-800/60';

  const headingToneClass = hasErrors
    ? 'text-rose-900 dark:text-rose-200'
    : hasNewTons
      ? 'text-emerald-900 dark:text-emerald-200'
      : 'text-slate-700 dark:text-slate-300';

  return (
    <section
      id="cut-total-preview"
      aria-label="Running total preview"
      className={`min-h-[88px] rounded-xl border p-3.5 transition-colors ${cardToneClass}`}
    >
      <div className="flex items-center gap-1.5">
        {hasErrors && (
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        )}
        <h4 className={`text-xs font-bold tracking-wide ${headingToneClass}`}>This entry</h4>
      </div>

      {hasErrors ? (
        <ul role="alert" className="mt-2 space-y-1.5">
          {errorItems.map((item) => (
            <li key={item.key} className="text-xs font-medium leading-relaxed text-rose-800 dark:text-rose-200">
              {item.text}
            </li>
          ))}
        </ul>
      ) : hasNewTons ? (
        <>
          <div aria-live="polite" className="mt-1.5">
            <p className="text-2xl font-bold leading-tight tracking-tight tabular-nums text-emerald-950 dark:text-emerald-50">
              +{formatTons(newTons)} t
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-emerald-800 dark:text-emerald-300">
              Report {formatTons(totalTons)} t - already logged {formatTons(logged.loggedTons)} t
            </p>
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-emerald-200/80 pt-2.5 dark:border-emerald-800/80">
            <div className="min-w-0">
              <dt className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">Hectares</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-950 dark:text-emerald-50">
                {newHa !== null && newHa > 0 ? (
                  `+${formatHa(newHa)} ha`
                ) : (
                  <span className="font-normal text-emerald-800/80 dark:text-emerald-300/80">no hectares</span>
                )}
              </dd>
            </div>
            <div className="min-w-0 border-l border-emerald-200/80 pl-3 dark:border-emerald-800/80">
              <dt className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">LKG/TC</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-950 dark:text-emerald-50">
                {canDeriveLkgTc && newLkgTc !== null ? (
                  formatLkgTc(newLkgTc)
                ) : manualInvalid ? (
                  <span className="font-normal text-rose-700 dark:text-rose-300">Check below</span>
                ) : manualLkgNum !== null ? (
                  formatLkgTc(manualLkgNum)
                ) : (
                  <span className="font-normal text-amber-800 dark:text-amber-300">Enter below</span>
                )}
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <p aria-live="polite" className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Enter the report&apos;s total tons to see this entry.
        </p>
      )}

      {showManual && (
        <div className="mt-3 rounded-lg border border-amber-200/90 bg-amber-50/70 p-2.5 dark:border-amber-800/70 dark:bg-amber-950/30">
          <label
            htmlFor="cut-manual-lkg"
            className="flex flex-wrap items-baseline gap-x-1 text-xs font-semibold text-amber-950 dark:text-amber-100"
          >
            <span>Enter this harvest&apos;s LKG/TC</span>
            <span className="font-normal text-amber-800/80 dark:text-amber-300/80">(optional)</span>
          </label>
          {manualReason && (
            <p id="cut-manual-lkg-help" className="mt-0.5 text-xs text-amber-800 dark:text-amber-300">
              {manualReason}
            </p>
          )}
          <input
            id="cut-manual-lkg"
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            disabled={disabled}
            placeholder="e.g. 1.85"
            value={manualValue}
            onChange={onManualChange}
            aria-invalid={manualInvalid}
            aria-describedby={manualInvalid
              ? (manualReason ? 'cut-manual-lkg-help cut-manual-lkg-error' : 'cut-manual-lkg-error')
              : (manualReason ? 'cut-manual-lkg-help' : undefined)}
            className={`mt-2 ${inputClassName}`}
          />
          {manualInvalid && (
            <p id="cut-manual-lkg-error" className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              Enter a non-negative number such as 1.85.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
