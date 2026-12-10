import React, { useMemo } from 'react';
import {
  HARVEST_WEEKS,
  getWeekWindow,
  formatWeekLabel,
  formatWeekRange,
} from '../utils/caneCalculations';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const FIELD_CLASS =
  'w-full min-h-11 lg:h-10 lg:min-h-0 px-3 text-base lg:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-shadow';

const BAR_FIELD_CLASS =
  'px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-white font-medium focus:outline-none focus:border-emerald-500';

/**
 * Lets staff record a harvest either as an exact date or as a week of a month.
 *
 * value:    { precision: 'exact' | 'week', date: 'YYYY-MM-DD', month: 'YYYY-MM', week: 1-4 | null }
 * onChange: receives the next value
 * variant:  'form' (full size) or 'bar' (compact, for the dark bulk-action bar)
 *
 * Use harvestPickerFromLot() to create the starting value and
 * harvestPayloadFromPicker() to turn it into what gets saved.
 */
export default function HarvestDatePicker({
  value,
  onChange,
  idPrefix = 'harvest',
  required = true,
  variant = 'form',
}) {
  const v = value || { precision: 'exact', date: '', month: '', week: null };
  const set = (patch) => onChange({ ...v, ...patch });

  const now = new Date();
  const [yearStr, monthStr] = String(v.month || '').split('-');
  const year = Number(yearStr) || now.getFullYear();
  const monthNum = Number(monthStr) || now.getMonth() + 1;

  const years = useMemo(() => {
    const thisYear = new Date().getFullYear();
    return Array.from(new Set([thisYear - 1, thisYear, thisYear + 1, thisYear + 2, year])).sort();
  }, [year]);

  const setMonthYear = (nextYear, nextMonth) =>
    set({ month: `${nextYear}-${String(nextMonth).padStart(2, '0')}` });

  const monthKey = `${year}-${String(monthNum).padStart(2, '0')}`;
  const chosenLabel = v.week ? formatWeekLabel(monthKey, v.week) : '';
  const chosenRange = v.week ? formatWeekRange(monthKey, v.week) : '';

  /* ---------- Compact version for the dark bulk-action bar ---------- */
  if (variant === 'bar') {
    return (
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <div
          role="radiogroup"
          aria-label="Type of harvest date"
          className="inline-flex rounded-md bg-slate-800 border border-slate-700 p-0.5"
        >
          {[
            ['exact', 'Exact'],
            ['week', 'Week'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={v.precision === key}
              onClick={() => set({ precision: key })}
              className={
                'px-2.5 py-0.5 rounded text-[11px] font-semibold transition-colors ' +
                (v.precision === key
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:text-white')
              }
            >
              {label}
            </button>
          ))}
        </div>

        {v.precision === 'exact' ? (
          <input
            type="date"
            required={required}
            aria-label="Harvest date"
            value={v.date || ''}
            onChange={(e) => set({ date: e.target.value })}
            className={BAR_FIELD_CLASS}
          />
        ) : (
          <>
            <select
              aria-label="Month"
              value={monthNum}
              onChange={(e) => setMonthYear(year, Number(e.target.value))}
              className={BAR_FIELD_CLASS}
            >
              {MONTH_NAMES.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name.slice(0, 3)}
                </option>
              ))}
            </select>
            <select
              aria-label="Year"
              value={year}
              onChange={(e) => setMonthYear(Number(e.target.value), monthNum)}
              className={BAR_FIELD_CLASS}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Week of the month"
              required={required}
              value={v.week || ''}
              onChange={(e) => set({ week: e.target.value ? Number(e.target.value) : null })}
              className={BAR_FIELD_CLASS}
            >
              <option value="">Week…</option>
              {HARVEST_WEEKS.map(({ week, short }) => {
                const win = getWeekWindow(monthKey, week);
                return (
                  <option key={week} value={week}>
                    {short} ({win.startDay}–{win.endDay})
                  </option>
                );
              })}
            </select>
          </>
        )}
      </div>
    );
  }

  /* ---------- Full version for forms and pop-ups ---------- */
  return (
    <div className="space-y-3">
      <div
        role="radiogroup"
        aria-label="How was the harvest time given?"
        className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
      >
        {[
          ['exact', 'Exact date'],
          ['week', 'Week of month'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={v.precision === key}
            onClick={() => set({ precision: key })}
            className={
              'h-9 rounded-lg text-sm font-semibold transition-all ' +
              (v.precision === key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm ring-1 ring-slate-200/70 dark:ring-slate-700'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200')
            }
          >
            {label}
          </button>
        ))}
      </div>

      {v.precision === 'exact' ? (
        <input
          id={`${idPrefix}-date`}
          type="date"
          required={required}
          aria-label="Harvest date"
          value={v.date || ''}
          onChange={(e) => set({ date: e.target.value })}
          className={FIELD_CLASS}
        />
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <select
              id={`${idPrefix}-month`}
              aria-label="Month"
              value={monthNum}
              onChange={(e) => setMonthYear(year, Number(e.target.value))}
              className={FIELD_CLASS}
            >
              {MONTH_NAMES.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </select>
            <select
              id={`${idPrefix}-year`}
              aria-label="Year"
              value={year}
              onChange={(e) => setMonthYear(Number(e.target.value), monthNum)}
              className={FIELD_CLASS}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <fieldset>
            <legend className="sr-only">Week of the month</legend>
            <div className="grid grid-cols-4 gap-2">
              {HARVEST_WEEKS.map(({ week, short }) => {
                const win = getWeekWindow(monthKey, week);
                return (
                  <label key={week} className="cursor-pointer">
                    <input
                      type="radio"
                      name={`${idPrefix}-week`}
                      value={week}
                      checked={Number(v.week) === week}
                      onChange={() => set({ week })}
                      required={required}
                      className="sr-only peer"
                    />
                    <span className="flex flex-col items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/90 py-2 text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 peer-checked:border-emerald-600 dark:peer-checked:border-emerald-500 peer-checked:bg-emerald-50 peer-checked:text-emerald-800 dark:peer-checked:bg-emerald-950 dark:peer-checked:text-emerald-300 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500/40">
                      <span className="text-sm font-semibold">{short}</span>
                      <span className="text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                        {win.startDay}–{win.endDay}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className="text-[11px] leading-snug text-slate-500">
            {chosenLabel ? (
              <>
                Planned for the{' '}
                <strong className="text-slate-700 dark:text-slate-200">{chosenLabel}</strong> (
                {chosenRange}). Use this when the planter only gave a week, not a day.
              </>
            ) : (
              'Pick the week the planter gave. Use this when they did not give an exact day.'
            )}
          </p>
        </div>
      )}
    </div>
  );
}