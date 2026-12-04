import React from 'react';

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
  showManual,
  manualValue,
  manualInvalid,
  onManualChange,
  inputClassName,
}) {
  const totalTons = toNumber(reported.totalTons);
  const totalHa = toNumber(reported.totalHa);
  const overallLkgTc = toNumber(reported.overallLkgTc);
  const { newTons, newHa, newLkgTc, canDeriveLkgTc, errors } = derived;
  const awaitingTons = String(reported.totalTons ?? '').trim() === '';
  const visibleErrors = errors.filter((error) => !(awaitingTons && error.code === 'MISSING_TOTAL_TONS'));
  const hasNewTons = newTons !== null && newTons > 0;
  const context = { totalTons, totalHa, logged, newHa, remainingHa };

  let manualReason = null;
  if (overallLkgTc === null) manualReason = 'No overall LKG/TC was entered from the report.';
  else if (!logged.lkgTcIsClean || (logged.loggedTons > 0 && logged.loggedLkgTc === null)) {
    manualReason = "Some entries already logged have no LKG/TC, so the overall value can't be split.";
  } else if (newTons !== null && newTons <= 0.001) {
    manualReason = 'The added tonnage is too small to derive a reliable value.';
  }

  return (
    <section
      id="cut-total-preview"
      aria-label="Running total preview"
      className="rounded-lg border border-emerald-100 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/40"
    >
      <h4 className="text-sm font-bold text-emerald-950 dark:text-emerald-100">This entry</h4>
      <p aria-live="polite" className="mt-1 text-xs leading-relaxed tabular-nums text-emerald-900 dark:text-emerald-200">
        Already logged: {formatTons(logged.loggedTons)} t
        {totalTons !== null && <> · Report total: {formatTons(totalTons)} t</>}
        {hasNewTons && (
          <>
            {' '}→ <strong className="font-bold text-emerald-950 dark:text-white">This entry adds {formatTons(newTons)} t</strong>
          </>
        )}
      </p>

      {awaitingTons && (
        <p className="mt-1 text-xs text-emerald-900 dark:text-emerald-200">
          Enter the report&apos;s total cane net tons to see what this entry adds.
        </p>
      )}

      {hasNewTons && (
        <dl className="mt-2 grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <dt className="text-xs text-emerald-900 dark:text-emerald-200">Hectares this entry</dt>
            <dd className="mt-1 text-sm font-bold tabular-nums text-emerald-950 dark:text-white">
              {newHa !== null ? `${formatHa(newHa)} ha` : totalHa === null ? 'Not recorded' : 'No new hectares'}
            </dd>
          </div>
          <div className="min-w-0 border-l border-emerald-200 pl-2 dark:border-emerald-800">
            <dt className="text-xs text-emerald-900 dark:text-emerald-200">LKG/TC this entry</dt>
            <dd className="mt-1 text-sm font-bold tabular-nums text-emerald-950 dark:text-white">
              {canDeriveLkgTc && newLkgTc !== null ? formatLkgTc(newLkgTc) : showManual ? 'Enter below' : '—'}
            </dd>
          </div>
        </dl>
      )}

      {visibleErrors.length > 0 && (
        <ul role="alert" className="mt-2 space-y-1">
          {visibleErrors.map((error) => (
            <li key={error.code} className="text-xs font-medium text-rose-700 dark:text-rose-300">
              {describeError(error, context)}
            </li>
          ))}
        </ul>
      )}

      {showManual && (
        <div className="mt-3 border-t border-emerald-200 pt-3 dark:border-emerald-800">
          <p id="cut-manual-lkg-help" className="text-xs font-semibold text-amber-800 dark:text-amber-200">
            Can&apos;t derive LKG/TC, enter this harvest&apos;s value manually.
          </p>
          {manualReason && (
            <p className="mt-0.5 text-[11px] text-emerald-900 dark:text-emerald-200">{manualReason}</p>
          )}
          <label
            htmlFor="cut-manual-lkg"
            className="mt-2 mb-1.5 flex items-baseline justify-between text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            <span>This harvest&apos;s LKG/TC</span>
            <span className="font-normal text-slate-500 dark:text-slate-400">Optional</span>
          </label>
          <input
            id="cut-manual-lkg"
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            placeholder="e.g. 1.85"
            value={manualValue}
            onChange={onManualChange}
            aria-invalid={manualInvalid}
            aria-describedby={manualInvalid ? 'cut-manual-lkg-help cut-manual-lkg-error' : 'cut-manual-lkg-help'}
            className={inputClassName}
          />
          {manualInvalid && (
            <p id="cut-manual-lkg-error" className="mt-1 text-xs font-medium text-rose-700 dark:text-rose-300">
              Enter a non-negative number such as 1.85.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

