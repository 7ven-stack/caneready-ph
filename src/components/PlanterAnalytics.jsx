import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Info, Search } from 'lucide-react';
import {
  formatHarvestDateReadable, getHarvestDay, getHarvestSeasonPacing, getHarvestWeeklyTrends,
  getTableLotProduction, groupChartWeeks, groupLoggedHarvestDays, summarizeKnownHarvestArea,
  summarizeSeasonStatusCounts, summarizeTableLotProduction, sumParcelAreaHa,
} from '../utils/caneCalculations';
import AnalyticsSelect from './AnalyticsSelect';
import LiveStatusPill from './LiveStatusPill';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';
import { PHONE_MEDIA_QUERY, matchesMediaQuery } from '../utils/viewport.js';
import './PlanterAnalytics.css';

const METRICS = [
  { key: 'totalHa', label: 'Total hectares', unit: 'ha', decimals: 2 },
  { key: 'totalTons', label: 'Cane net tons', unit: 'MT', decimals: 2 },
  { key: 'lkgTc', label: 'LKG/TC', decimals: 3 },
];
const KPI_METRICS = [...METRICS, { key: 'harvestedPercent', label: 'Harvested %' }];
const METRIC_OPTIONS = METRICS.map(({ key, label }) => ({ value: key, label }));
const RANK_METRIC_OPTIONS = [
  { value: 'totalHa', label: 'Total lot hectares' },
  { value: 'totalTons', label: 'Net cane' },
  { value: 'lkgTc', label: 'LKG/TC' },
];
const SORT_OPTIONS = [{ value: 'name', label: 'Name A–Z' }, ...METRIC_OPTIONS];
const DIRECTORY_PAGE_SIZE = 12;
const RANKING_LIMIT = 10;
const PANEL = 'planter-analytics-card min-w-0';
const ANALYSIS_CARD = PANEL + ' planter-analytics-analysis-card flex flex-col gap-3 p-6';
const CONTROL = 'planter-analytics-control planter-analytics-focus min-h-11 border px-3 sm:min-h-9';
const FOCUS = 'planter-analytics-focus';
const NUMBER_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 });
const TWO_DECIMAL_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const DIRECTORY_FORMAT = {
  2: new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  3: new Intl.NumberFormat('en-PH', { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
};
const TREND_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
// harvestDay is a YYYY-MM-DD string parsed as UTC midnight, so format in UTC to keep the same calendar day.
const RANGE_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const GREETING_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
const UPDATED_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const CHART_DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const CHART_FULL_DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const CHART_RANGES = [14, 30, 90];
const ASSOCIATION_SAMPLE = [
  { name: 'APSSI', value: 1.64 },
  { name: 'AHSSI', value: 1.53 },
  { name: 'APP-NEG', value: 1.41 },
];

function groupLotsByPlanter(lots) {
  const groups = new Map();

  for (const lot of lots) {
    const name = String(lot.planter ?? '').trim().replace(/\s+/g, ' ');
    const key = name ? `planter:${name.toLowerCase()}` : `lot:${lot.id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        planter: name || 'Unknown planter',
        lots: [],
      });
    }

    groups.get(key).lots.push(lot);
  }

  return [...groups.values()].map((group) => ({
    ...group,
    totalHa: sumParcelAreaHa(group.lots, { round: false }) || null,
    ...summarizeTableLotProduction(group.lots),
  }));
}

function formatMetric(value, metric) {
  if (value === null) return '—';
  const formatter = metric.decimals === 2 ? TWO_DECIMAL_FORMAT : NUMBER_FORMAT;
  return [formatter.format(value), metric.unit].filter(Boolean).join(' ');
}

function renderDirectoryMetric(value, metric) {
  return value == null ? (
    <span className="planter-analytics-muted font-normal">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Not reported</span>
    </span>
  ) : DIRECTORY_FORMAT[metric.decimals].format(value);
}

function comparePlanters(a, b, metric) {
  const byName = () => a.planter.localeCompare(b.planter);
  return metric === 'name' ? byName() : ((b[metric] ?? -1) - (a[metric] ?? -1)) || byName();
}

function displayPlanterName(name) {
  if (name !== name.toLocaleUpperCase('en-PH') || name === name.toLocaleLowerCase('en-PH')) return name;
  const particles = new Set(['de', 'del', 'dela', 'la', 'las', 'los', 'da', 'dos', 'van', 'von']);
  const suffixes = { jr: 'Jr.', sr: 'Sr.', corp: 'Corp.', inc: 'Inc.', ltd: 'Ltd.' };
  return name.toLocaleLowerCase('en-PH').split(/(\s+)/).map((word, index) => {
    const bare = word.replace(/\.$/, '');
    if (Object.hasOwn(suffixes, bare)) return suffixes[bare];
    if (/^(ii|iii|iv|vi|vii|viii|ix)$/.test(bare)) return word.toUpperCase();
    if (index > 0 && particles.has(word)) return word;
    return word.replace(/(^|[-'’])\p{L}/gu, match => match.toLocaleUpperCase('en-PH'));
  }).join('');
}

function RankingBars({ items, metric, id }) {
  const leader = items[0]?.value ?? 0;
  return (
    <ol id={id} className="planter-analytics-ranking-slots">
      {items.map((item, index) => {
        const value = formatMetric(item.value, metric);
        return (
          <li key={item.key ?? item.name} className={index >= RANKING_LIMIT ? 'md:hidden' : undefined}>
            <div className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-2 text-xs">
              <span aria-hidden="true" className="tabular-nums planter-analytics-muted">{index + 1}</span>
              <span className="min-w-0 truncate font-medium" title={item.name}>{item.name}</span>
              <strong className="text-right font-semibold tabular-nums" title={value}>{value}</strong>
            </div>
            <div aria-hidden="true" className="ml-7 mt-1.5 h-1.5 overflow-hidden rounded-full planter-analytics-track">
              <div className="planter-analytics-ranking-fill h-full rounded-full" style={{ width: `${leader > 0 ? 100 * item.value / leader : 0}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function WeeklyTrend({ change }) {
  const TrendIcon = change < 0 ? ArrowDown : ArrowUp;
  if (change == null) return <span>No weekly comparison yet</span>;

  return (
    <span className="planter-analytics-trend-meta" title="Last 7 completed days vs previous 7 days">
      <span className="sr-only">
        {change === 0 ? 'No change' : (change > 0 ? 'up ' : 'down ') + TREND_FORMAT.format(Math.abs(change)).replace(/^\+/, '') + '%'} vs previous 7 days
      </span>
      <span className="planter-analytics-trend tabular-nums" aria-hidden="true"
        data-direction={change > 0 ? 'up' : change < 0 ? 'down' : undefined}>
        {change !== 0 && <TrendIcon className="h-3 w-3 shrink-0" aria-hidden="true" />}
        <strong>{TREND_FORMAT.format(change)}%</strong>
      </span>
      <span className="planter-analytics-trend-label" aria-hidden="true">vs previous 7 days</span>
      <span className="planter-analytics-trend-short" aria-hidden="true">vs prev 7d</span>
    </span>
  );
}

function RetryButton({ onRetry }) {
  return (
    <button type="button" className={CONTROL + ' planter-analytics-retry text-sm font-semibold'} onClick={onRetry}>
      Retry
    </button>
  );
}

function CardState({ state, label, onRetry, children }) {
  if (state === 'pending') {
    return (
      <div className="planter-analytics-state text-xs planter-analytics-muted" role="status">
        <span className="sr-only">{`Loading ${label}…`}</span>
      </div>
    );
  }
  return (
    <div className="planter-analytics-state space-y-2 text-xs planter-analytics-muted" role={state === 'error' ? 'alert' : 'status'}>
      {state === 'loading' ? (
        <>
          <span className="sr-only">{`Loading ${label}…`}</span>
          <div aria-hidden="true" className="space-y-2">
            <Skeleton className="h-2.5 w-2/3" rounded="full" />
            <Skeleton className="h-2.5 w-1/3" rounded="full" />
          </div>
        </>
      ) : (
        <p>{state === 'error' ? `Couldn’t load ${label}.` : children}</p>
      )}
      {state === 'error' && onRetry && <RetryButton onRetry={onRetry} />}
    </div>
  );
}

function chartTicks(peak) {
  if (peak <= 0) return [0, 1, 2];
  const target = peak / 5;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find(tick => tick * magnitude >= target) * magnitude;
  return Array.from({ length: Math.ceil(peak / step) + 1 }, (_, index) => index * step);
}

function withChartLogCounts(days, lots) {
  if (!days.length) return days;
  const byDate = new Map(days.map(day => [
    new Date(day.time).toISOString().slice(0, 10), { ...day, tonsLogs: 0, hectaresLogs: 0 },
  ]));
  for (const lot of lots) {
    if (!Array.isArray(lot.harvestEntries)) continue;
    for (const entry of lot.harvestEntries) {
      const day = byDate.get(entry?.date);
      if (!day) continue;
      if (Number.isFinite(entry.tonsNetCane) && entry.tonsNetCane >= 0) day.tonsLogs += 1;
      if (Number.isFinite(entry.areaHa) && entry.areaHa > 0) day.hectaresLogs += 1;
    }
  }
  return [...byDate.values()];
}

function isPartialChartWeek(week, today) {
  return week.monday !== undefined && (week.time !== week.monday || new Date(week.end).getUTCDay() !== 0 || week.end === today);
}

function chartPeriodLabel(period) {
  return period.end === undefined || period.end === period.time
    ? CHART_FULL_DATE_FORMAT.format(period.time)
    : CHART_DATE_FORMAT.format(period.time) + ' – ' + CHART_FULL_DATE_FORMAT.format(period.end);
}

function HarvestChartPlot({ id, title, subtitle, days, series, field, unit, weekly, today, state, range, onRetry }) {
  const plotRef = useRef(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const [hoverIndex, setHoverIndex] = useState(null);
  const [focusIndex, setFocusIndex] = useState(null);
  const lineChart = field === 'tons';
  const hasError = state === 'error';
  const isLoading = state === 'loading';
  const layout = useMemo(() => {
    const available = series.flatMap((period, index) => period[field] === null ? [] : [{ ...period, index }]);
    const peak = available.reduce((highest, period) => !highest || period[field] > highest[field] ? period : highest, null);
    const axisTicks = chartTicks(peak?.[field] ?? 0);
    const scale = axisTicks.at(-1);
    const topTickLabel = NUMBER_FORMAT.format(scale) + ' ' + unit;
    const left = Math.min(width / 3, topTickLabel.length * 7 + 12);
    const right = width - 12;
    const top = 25;
    const baseline = height - 23;
    const dayStep = Math.max(0, right - left) / (days.length || 1);
    const dayIndex = new Map(days.map((day, index) => [day.time, index]));
    const xDate = time => left + (dayIndex.get(time) + 0.5) * dayStep;
    const x = index => (xDate(series[index].time) + xDate(series[index].end ?? series[index].time)) / 2;
    const y = value => baseline - (value / scale) * (baseline - top);
    const segments = [];
    const bridges = [];
    if (lineChart) {
      available.forEach((period, index) => {
        const previous = available[index - 1];
        const point = [x(period.index), y(period[field])];
        const isGap = previous && period.index - previous.index > 1;
        if (!previous || isGap) segments.push([]);
        segments.at(-1).push(point);
        if (isGap) bridges.push([previous, period]);
      });
    }
    return { available, peak, axisTicks, topTickLabel, left, right, top, baseline, dayStep, xDate, x, y, segments, bridges };
  }, [days, series, field, lineChart, unit, width, height]);

  useLayoutEffect(() => {
    const node = plotRef.current;
    function measure({ width, height }) {
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    }
    measure(node.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { available, peak, axisTicks, topTickLabel, left, right, top, baseline, dayStep, xDate, x, y, segments, bridges } = layout;
  const isMeasured = width > 0 && baseline > top;
  const tickCount = Math.min(days.length, width < 320 ? 3 : 5);
  const tickStep = Math.floor((days.length - 1) / Math.max(1, tickCount - 1));
  const firstTick = days.length - 1 - tickStep * (tickCount - 1);
  const ticks = Array.from({ length: tickCount }, (_, index) => firstTick + index * tickStep);
  const activeIndex = hoverIndex ?? focusIndex;
  const active = activeIndex === null ? null : series[activeIndex];
  const partial = available.some(period => isPartialChartWeek(period, today));
  const valueLabel = period => TWO_DECIMAL_FORMAT.format(period[field]) + ' ' + unit;
  const logLabel = period => {
    const count = period[field + 'Logs'];
    return NUMBER_FORMAT.format(count) + (count === 1 ? ' log' : ' logs');
  };
  const activeValue = active && (active[field] === null ? 'No logged value' : valueLabel(active));
  // Bar chart (hectares) periods are daily and also carry that day's net cane total.
  const netCaneLabel = period => period.tons == null ? 'No net cane logged' : TWO_DECIMAL_FORMAT.format(period.tons) + ' MT net cane';
  const summary = peak
    ? title + '. ' + available.length + ' of ' + series.length + (weekly ? ' weeks' : ' days') + ' have logged values. Peak ' + valueLabel(peak) + ' on ' + chartPeriodLabel(peak) + '.'
    : title + '. No logged values in this range.';

  function showPointerPeriod(event, persist = false) {
    const bounds = plotRef.current.getBoundingClientRect();
    const position = event.clientX - bounds.left;
    const index = series.findIndex(period => position < xDate(period.end ?? period.time) + dayStep / 2);
    const next = index === -1 ? series.length - 1 : index;
    if (persist) {
      setHoverIndex(null);
      setFocusIndex(next);
    } else if (hoverIndex !== next) {
      setHoverIndex(next);
    }
  }

  function moveFocus(event) {
    const index = focusIndex ?? hoverIndex ?? available.at(-1).index;
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: series.length - 1 }[event.key];
    if (next === undefined && event.key !== 'Escape') return;
    event.preventDefault();
    setHoverIndex(null);
    setFocusIndex(next === undefined ? null : Math.max(0, Math.min(series.length - 1, next)));
  }

  return (
    <div className="planter-analytics-chart" onPointerLeave={() => setHoverIndex(null)}>
      <div className="planter-analytics-chart-detail">
        <span className="planter-analytics-chart-subtitle">{subtitle}</span>
        {hasError && peak && onRetry && <RetryButton onRetry={onRetry} />}
        {active ? (
          <div id={id + '-tooltip'} role="tooltip" className="planter-analytics-chart-tooltip">
            <span>{chartPeriodLabel(active)}{isPartialChartWeek(active, today) && ' · Partial week'}
              {!lineChart && activeIndex === peak?.index && ' · Peak day'}</span>
            <span><strong>{activeValue}</strong>{' '}<span className="planter-analytics-chart-log-count">{logLabel(active)}</span></span>
            {!lineChart && <span>{netCaneLabel(active)}</span>}
          </div>
        ) : peak && (
          <span className="planter-analytics-chart-peak">
            · Peak {CHART_DATE_FORMAT.format(peak.time)} <strong>{valueLabel(peak)}</strong>
          </span>
        )}
      </div>
      <div ref={plotRef} className="planter-analytics-plot">
        {isMeasured && peak && (
          <svg role="img" aria-label={summary} viewBox={'0 0 ' + width + ' ' + height}>
            {!lineChart && (
              <defs>
                <clipPath id={id + '-bars'}>
                  <rect x={left} y={top} width={right - left} height={baseline - top} />
                </clipPath>
              </defs>
            )}
            {axisTicks.map(tick => (
              <g key={tick} aria-hidden="true">
                <path className="planter-analytics-chart-gridline" data-baseline={tick === 0 || undefined} d={'M' + left + ',' + y(tick) + ' H' + right} />
                <text className="planter-analytics-axis-label" x={left - 9} y={y(tick)} textAnchor="end" dominantBaseline="central">
                  {tick === axisTicks.at(-1) ? topTickLabel : NUMBER_FORMAT.format(tick)}
                </text>
              </g>
            ))}
            {ticks.map(index => {
              const time = days[index].time;
              const center = xDate(time);
              const anchor = center < 20 ? 'start' : center > width - 20 ? 'end' : 'middle';
              return (
                <g key={time} aria-hidden="true">
                  <path className="planter-analytics-chart-tick" d={'M' + center + ',' + baseline + ' v4'} />
                  <text className="planter-analytics-axis-label" data-axis-date="" x={center} y={height - 3} textAnchor={anchor}>{CHART_DATE_FORMAT.format(time)}</text>
                </g>
              );
            })}
            {bridges.map(([from, to]) => (
              <path key={to.time} className="planter-analytics-line-bridge"
                d={'M' + x(from.index) + ',' + y(from[field]) + ' L' + x(to.index) + ',' + y(to[field])} />
            ))}
            {segments.filter(segment => segment.length > 1).map(segment => {
              const path = 'M' + segment.map(point => point.join(',')).join(' L');
              return (
                <g key={segment[0][0]}>
                  <path className="planter-analytics-line-area"
                    d={path + ' L' + segment.at(-1)[0] + ',' + baseline + ' H' + segment[0][0] + ' Z'} />
                  <path className="planter-analytics-line-stroke" d={path} />
                </g>
              );
            })}
            {active && <path className="planter-analytics-chart-cursor" d={'M' + x(activeIndex) + ',' + top + ' V' + baseline} />}
            {available.map(period => {
              const isActive = period.index === activeIndex;
              const isPeak = period.index === peak.index;
              if (lineChart) return <circle key={period.time} className="planter-analytics-line-dot" cx={x(period.index)} cy={y(period[field])}
                data-partial={isPartialChartWeek(period, today) || undefined} r={isActive ? 5 : 3.5} />;
              const barWidth = Math.min(26, dayStep * 0.77);
              const barHeight = baseline - y(period[field]);
              const radius = Math.min(3, barWidth / 2, barHeight);
              return <rect key={period.time} className="planter-analytics-chart-bar" data-active={isActive || undefined}
                data-peak={isPeak || undefined} x={x(period.index) - barWidth / 2} y={y(period[field])}
                width={barWidth} height={barHeight + radius} rx={radius} clipPath={'url(#' + id + '-bars)'} />;
            })}
            {!lineChart && (
              <text x={x(peak.index)} y={y(peak[field]) - 8} textAnchor={x(peak.index) > width - 16 ? 'end' : 'middle'}
                className="planter-analytics-peak-callout" aria-hidden="true">Peak</text>
            )}
          </svg>
        )}
        {!peak && (
          <div className="planter-analytics-chart-empty" role={hasError ? 'alert' : 'status'}>
            {isLoading && !hasError ? (
              <>
                <span className="sr-only">Loading harvest logs…</span>
                <div aria-hidden="true" className="planter-analytics-chart-skeleton">
                  {[38, 64, 30, 82, 54, 72, 46, 60].map((size, index) => (
                    <Skeleton key={index} rounded="sm" className="planter-analytics-chart-skeleton-bar" style={{ blockSize: size + '%' }} />
                  ))}
                </div>
              </>
            ) : state === 'pending' && !hasError ? (
              <span className="sr-only">Loading harvest logs…</span>
            ) : (
              <>
                <strong>{hasError ? 'Chart unavailable' : `No harvest logged in the last ${range} days`}</strong>
                {!hasError && <span>{range < CHART_RANGES.at(-1)
                  ? 'Try a longer date range.' : 'No logged values match these filters.'}</span>}
                {hasError && <span>Check your connection and try again.</span>}
                {hasError && onRetry && <RetryButton onRetry={onRetry} />}
              </>
            )}
          </div>
        )}
        {isMeasured && peak && (
          <button type="button" className={'planter-analytics-chart-explore ' + FOCUS} aria-label={'Explore ' + title.toLowerCase()}
            aria-describedby={id + '-instructions'} style={{ left, right: width - right, top, bottom: height - baseline }}
            onPointerMove={event => { if (event.pointerType !== 'touch') showPointerPeriod(event); }}
            onClick={event => {
              if (event.detail > 0) showPointerPeriod(event, matchesMediaQuery(PHONE_MEDIA_QUERY));
            }}
            onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setFocusIndex(available.at(-1).index); }}
            onBlur={() => { setFocusIndex(null); setHoverIndex(null); }}
            onKeyDown={moveFocus}
          />
        )}
      </div>
      <div className="planter-analytics-chart-legend">
        {bridges.length > 0 && <span><i className="planter-analytics-gap-key" aria-hidden="true" /> Dashed line · No logs</span>}
        {partial && <span><i className="planter-analytics-partial-key" aria-hidden="true" /> Partial week</span>}
      </div>
      {isMeasured && peak && <p className="planter-analytics-muted text-xs tablet:hidden">Tap the chart for details</p>}
      <span id={id + '-instructions'} className="sr-only">Use the left and right arrow keys to read each period. Home and End jump to the first and last period. Escape dismisses the details.</span>
      <div role="status" className="sr-only">
        {focusIndex !== null && activeIndex === focusIndex && active &&
          [chartPeriodLabel(active), activeValue, !lineChart ? netCaneLabel(active) : '', logLabel(active), isPartialChartWeek(active, today) ? 'Partial week' : ''].filter(Boolean).join('. ')}
      </div>
    </div>
  );
}

function HarvestChartRange({ range, onRangeChange, disabled }) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="planter-analytics-chart-range">
      <legend className="sr-only">Date range for both harvest charts</legend>
      {CHART_RANGES.map(option => (
        <label key={option}>
          <input type="radio" className="sr-only" name={name} value={option}
            checked={range === option} onChange={() => onRangeChange(option)} />
          <span>{option}<span aria-hidden="true">d</span><span className="sr-only"> days</span></span>
        </label>
      ))}
    </fieldset>
  );
}

function LoggedHarvestChart({ title, series: days, field, unit, range, state, today, controls, onRetry }) {
  const id = useId();
  const lineChart = field === 'tons';
  const weekly = lineChart && range > 14 && days.filter(day => day[field] !== null).length > 20;
  const series = useMemo(() => {
    if (!weekly) return days;
    const countKey = field + 'Logs';
    const totals = groupChartWeeks(days, field);
    const counts = groupChartWeeks(days, countKey);
    return totals.map((week, index) => ({ ...week, [countKey]: counts[index][countKey] }));
  }, [days, field, weekly]);
  const plotKey = [field, range, weekly, days[0]?.time, days.at(-1)?.time].join(':');
  const hasValues = days.some(day => day[field] !== null);
  const refreshLabel = state === 'loading' ? 'Refreshing · Showing loaded data' : 'Update failed · Showing loaded data';
  const subtitle = state !== 'ready' && hasValues ? refreshLabel : (weekly ? 'Weekly' : 'Daily') + ' · Logged days only';

  return (
    <section className={ANALYSIS_CARD + ' planter-analytics-chart-card planter-analytics-' + (lineChart ? 'line' : 'bars')} aria-labelledby={id + '-title'}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 id={id + '-title'} className="planter-analytics-card-title">{title}</h3>
        {controls}
      </header>
      <HarvestChartPlot key={plotKey} id={id} title={title} days={days} series={series} field={field} unit={unit}
        subtitle={subtitle} weekly={weekly} today={today} state={state} range={range} onRetry={onRetry} />
    </section>
  );
}

function HarvestAreaCards({ area, pacing, percentLabel, state, onRetry, emptyMessage, children }) {
  const {
    totalHa, cutHa, remainingHa, percent, startedPercent, partlyCutRemainingHa, noCutRemainingHa, noCutPercent,
  } = area;
  const { dailyHa, completionDay } = pacing;
  const hasKnownArea = state === 'ready' && totalHa > 0;
  const areaLabel = value => hasKnownArea ? TWO_DECIMAL_FORMAT.format(value) + ' ha' : '—';
  const completionLabel = state !== 'ready' ? '—' : completionDay ? formatHarvestDateReadable(completionDay) : totalHa > 0 && remainingHa === 0 ? 'Complete' : 'No estimate yet';
  const segments = [
    { label: 'Cut', area: cutHa, share: percent, offset: 0, color: 'var(--analytics-status-cut)' },
    { label: 'Uncut · partly cut', area: partlyCutRemainingHa, share: startedPercent, offset: percent, color: 'var(--analytics-status-partly-cut)' },
    { label: 'Uncut · no cut logged', area: noCutRemainingHa, share: noCutPercent, offset: percent + startedPercent, color: 'var(--analytics-status-no-cut)' },
  ];
  const visibleSegments = hasKnownArea ? segments.filter(segment => segment.share > 0) : [];
  const gap = visibleSegments.length > 1 ? Math.min(0.65, ...visibleSegments.map(segment => segment.share / 2)) : 0;
  const areaStateLabel = state === 'loading' || state === 'pending' ? 'Loading…' : state === 'error' ? 'Area unavailable' : 'No field area';
  const donutSummary = hasKnownArea
    ? 'Harvested area: ' + percentLabel + ' harvested. ' + segments.map(segment => segment.label + ': ' + areaLabel(segment.area)).join('. ') + '. Remaining: ' + areaLabel(remainingHa) + '.'
    : 'Harvested area: ' + areaStateLabel + '.';
  const breakdownSummary = hasKnownArea
    ? 'Area breakdown: ' + areaLabel(totalHa) + ' known field area, ' + areaLabel(remainingHa) + ' remaining. ' + segments.map(segment => segment.label + ': ' + areaLabel(segment.area)).join('. ') + '.'
    : 'Area breakdown: ' + areaStateLabel + '.';

  return (
    <>
      <section className={ANALYSIS_CARD + ' planter-analytics-area'} aria-labelledby="analytics-harvest-area">
        <h3 id="analytics-harvest-area" className="planter-analytics-card-title">Harvested area</h3>
        <div className="planter-analytics-area-content my-auto grid grid-cols-1 gap-4">
          <div className="planter-analytics-donut-frame grid min-w-0 place-items-center">
            <div className="planter-analytics-donut" role={state === 'loading' ? 'status' : undefined}>
              {state === 'loading' ? (
                <>
                  <span className="sr-only">Loading harvested area…</span>
                  <Skeleton rounded="full" className="planter-analytics-donut-skeleton" />
                  <div className="planter-analytics-donut-center text-center" aria-hidden="true">
                    <Skeleton className="mx-auto h-6 w-14" />
                    <Skeleton className="mx-auto mt-1.5 h-2.5 w-16" rounded="full" />
                  </div>
                </>
              ) : (
                <>
                  <svg viewBox="5 5 106 106" role="img" aria-label={donutSummary}>
                    {!visibleSegments.length && <circle cx="58" cy="58" r="48" fill="none" stroke="var(--analytics-track)" strokeWidth="10" />}
                    {visibleSegments.map(segment => (
                      <circle key={segment.label} cx="58" cy="58" r="48" pathLength="100"
                        transform="rotate(-90 58 58)" fill="none" stroke={segment.color} strokeWidth="10"
                        strokeDasharray={(segment.share - gap) + ' ' + (100 - segment.share + gap)} strokeDashoffset={-segment.offset - gap / 2} />
                    ))}
                  </svg>
                  <div className="planter-analytics-donut-center text-center" aria-hidden="true">
                    <span className="planter-analytics-percentage font-semibold leading-tight">{percentLabel}</span>
                    <span className="text-xs leading-tight planter-analytics-muted">{hasKnownArea ? 'Harvested' : areaStateLabel}</span>
                  </div>
                </>
              )}
            </div>
          </div>
          {hasKnownArea ? (
            <dl className="planter-analytics-area-legend text-xs">
              {segments.map(segment => (
                <div key={segment.label}>
                  <dt className="flex items-baseline planter-analytics-muted">
                    <span aria-hidden="true" className="planter-analytics-legend-mark shrink-0" style={{ background: segment.color }} />
                    {segment.label}
                  </dt>
                  <dd className="tabular-nums">{areaLabel(segment.area)}</dd>
                </div>
              ))}
            </dl>
          ) : state === 'loading' ? (
            <dl className="planter-analytics-area-legend text-xs" aria-hidden="true">
              {['4.5rem', '5.5rem', '4rem'].map((labelWidth, index) => (
                <div key={index}>
                  <dt className="flex items-center gap-1.5">
                    <Skeleton rounded="full" className="size-1.5 shrink-0" />
                    <Skeleton className="h-3" style={{ width: labelWidth }} />
                  </dt>
                  <dd className="flex justify-end">
                    <Skeleton className="h-3 w-12" />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <CardState state={state} label="harvested area" onRetry={onRetry}>
              {emptyMessage || 'No harvested area logged for these filters.'}
            </CardState>
          )}
        </div>
      </section>
      {children}
      <section className={ANALYSIS_CARD + ' planter-analytics-pacing'} aria-labelledby="analytics-pacing-title">
        <header className="flex items-center justify-between gap-1">
          <h3 id="analytics-pacing-title" className="planter-analytics-card-title">Season pacing</h3>
          <span className="planter-analytics-kpi-hint">
            <button type="button" className={'planter-analytics-kpi-info ' + FOCUS} aria-label="About season pacing"
              aria-describedby="analytics-pacing-hint" onClick={event => event.currentTarget.focus()}>
              <Info className="size-4" aria-hidden="true" />
            </button>
            <span id="analytics-pacing-hint" role="tooltip" className="planter-analytics-kpi-tooltip text-xs font-normal">
              Est. completion: the date the remaining uncut area would be finished if cutting continues at the season average.
              Season avg: hectares cut since September 1, divided by the days elapsed since then.
            </span>
          </span>
        </header>
        {state === 'ready' ? (
          <dl className="planter-analytics-pacing-stats grid gap-4">
            <div>
              <dt className="text-xs">Est. completion</dt>
              <dd className="planter-analytics-stat-value mt-1 font-medium">{completionLabel}</dd>
            </div>
            <div>
              <dt className="text-xs">Season avg</dt>
              <dd className="mt-1 font-semibold">
                {dailyHa === null ? 'No pace yet' : (
                  <>{TWO_DECIMAL_FORMAT.format(dailyHa)} <span className="text-xs font-medium">ha/day</span></>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <CardState state={state} label="season pacing" onRetry={onRetry}>
            No season pacing available for these filters.
          </CardState>
        )}
      </section>
      <section className={ANALYSIS_CARD + ' planter-analytics-breakdown'} aria-labelledby="analytics-breakdown-title">
        <h3 id="analytics-breakdown-title" className="planter-analytics-card-title">Area breakdown</h3>
        {hasKnownArea ? (
          <div className="planter-analytics-breakdown-content grid gap-2">
            <dl className="planter-analytics-breakdown-stats flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm tabular-nums">
              <div className="flex items-baseline gap-1.5">
                <dt className="text-xs planter-analytics-muted">Known field area</dt>
                <dd className="font-semibold">{areaLabel(totalHa)}</dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt className="text-xs planter-analytics-muted">Remaining</dt>
                <dd className="font-semibold">{areaLabel(remainingHa)}</dd>
              </div>
            </dl>
            <div className="planter-analytics-breakdown-bar flex rounded-full planter-analytics-track" role="img" aria-label={breakdownSummary}>
              {visibleSegments.map(segment => (
                <span key={segment.label} style={{ width: segment.share + '%', background: segment.color }} />
              ))}
            </div>
          </div>
        ) : (
          <CardState state={state} label="area breakdown" onRetry={onRetry}>
            No known field area to break down.
          </CardState>
        )}
      </section>
    </>
  );
}

function getUserDisplayName(user) {
  const meta = user?.user_metadata;
  const raw = meta?.full_name || meta?.display_name || meta?.name || '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function getTimeOfDayGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function buildGreetingHeadline(date, displayName) {
  return `${getTimeOfDayGreeting(date)}${displayName ? `, ${displayName}` : ''}. ${GREETING_DATE_FORMAT.format(date)}`;
}

const AnalyticsGreetingLine = React.memo(function AnalyticsGreetingLine({ user }) {
  const displayName = getUserDisplayName(user);
  const [headline, setHeadline] = useState(() => buildGreetingHeadline(new Date(), displayName));

  useEffect(() => {
    setHeadline(buildGreetingHeadline(new Date(), displayName));
    const timer = setInterval(() => {
      const next = buildGreetingHeadline(new Date(), displayName);
      setHeadline((prev) => (prev === next ? prev : next));
    }, 60_000);
    return () => clearInterval(timer);
  }, [displayName]);

  return <p className="planter-analytics-greeting-line">{headline}</p>;
});

export default React.memo(function PlanterAnalytics({
  lots: scopedLots,
  user = null,
  city,
  association,
  hasTableSearchOrStatus = false,
  isLoading,
  loadError,
  chartLoadError,
  onRetry,
  onRefresh,
  onSelectLot,
  scrollContainerRef,
  preserveMobileScroll = false,
  liveStatus = 'offline',
  onRetryLive,
}) {
  const [rankMetric, setRankMetric] = useState('totalHa');
  const [sort, setSort] = useState('name');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(DIRECTORY_PAGE_SIZE);
  const [openPlanter, setOpenPlanter] = useState(null);
  const [chartRange, setChartRange] = useState(90);
  const [chartMetric, setChartMetric] = useState('hectares');
  const [showAssociations, setShowAssociations] = useState(false);
  const [showAllRankings, setShowAllRankings] = useState(false);
  const [showDirectory, setShowDirectory] = useState(false);
  const directoryId = useId();
  const rankingListId = useId();
  const directoryRowsRef = useRef(null);
  const internalPageScrollRef = useRef(null);
  const pageScrollRef = scrollContainerRef || internalPageScrollRef;
  const overlayRef = useRef(null);
  const lastSettledLots = useRef(scopedLots);

  useLayoutEffect(() => {
    if (!preserveMobileScroll) {
      pageScrollRef.current?.scrollTo(0, 0);
    }
  }, [pageScrollRef, preserveMobileScroll]);

  useEffect(() => {
    if (!isLoading && !loadError) lastSettledLots.current = scopedLots;
  }, [isLoading, loadError, scopedLots]);

  // Display-only "Updated hh:mm" stamp for the last settled load.
  const [updatedAt, setUpdatedAt] = useState(null);
  useEffect(() => {
    if (!isLoading && !loadError) setUpdatedAt(new Date());
  }, [isLoading, loadError, scopedLots]);

  useEffect(() => {
    directoryRowsRef.current?.scrollTo(0, 0);
  }, [city, association, query, sort]);

  const displayedLots = isLoading && scopedLots.length === 0 ? lastSettledLots.current : scopedLots;
  const harvestDay = getHarvestDay();
  const loggedDays = useMemo(
    () => withChartLogCounts(groupLoggedHarvestDays(displayedLots, chartRange, new Date(harvestDay)), displayedLots),
    [displayedLots, chartRange, harvestDay]
  );
  const groups = useMemo(() => groupLotsByPlanter(displayedLots), [displayedLots]);
  const harvestArea = useMemo(() => summarizeKnownHarvestArea(displayedLots), [displayedLots]);
  const statusCounts = useMemo(() => summarizeSeasonStatusCounts(displayedLots), [displayedLots]);
  const pacing = useMemo(
    () => getHarvestSeasonPacing(displayedLots, harvestArea.remainingHa, new Date(harvestDay)),
    [displayedLots, harvestArea.remainingHa, harvestDay]
  );
  const harvestedPercent = harvestArea.percent;
  const harvestedPercentLabel = harvestArea.totalHa > 0 ? `${NUMBER_FORMAT.format(Number(harvestedPercent.toFixed(1)))}%` : '—';
  const weeklyTrends = useMemo(() => getHarvestWeeklyTrends(displayedLots), [displayedLots]);
  const totals = useMemo(() => summarizeTableLotProduction(displayedLots), [displayedLots]);
  const ranking = useMemo(
    () => groups.filter((group) => group[rankMetric] !== null).sort((a, b) => comparePlanters(a, b, rankMetric)),
    [groups, rankMetric]
  );
  const visiblePlanterRanks = showAllRankings ? ranking : ranking.slice(0, RANKING_LIMIT);
  const directory = useMemo(
    () => groups.filter((group) => group.planter.toLowerCase().includes(query.trim().toLowerCase()))
      .sort((a, b) => comparePlanters(a, b, sort)),
    [groups, query, sort]
  );
  const metric = METRICS.find(({ key }) => key === rankMetric);
  const hasLots = displayedLots.length > 0;
  const hasActiveFilters = Boolean(city || association || hasTableSearchOrStatus);
  const emptyLotsText = hasActiveFilters ? 'No planter lots match these filters.' : 'No lots yet';
  const hasLoadError = Boolean(loadError || chartLoadError);
  const retry = onRetry ?? onRefresh;
  const isInitialLoading = isLoading && !hasLots && !hasLoadError;
  const showSkeleton = useDelayedSkeleton(isInitialLoading);
  const state = showSkeleton ? 'loading' : hasLots ? 'ready' : hasLoadError ? 'error' : isInitialLoading ? 'pending' : 'empty';
  const chartState = hasLoadError ? 'error' : showSkeleton ? 'loading' : isInitialLoading ? 'pending' : 'ready';
  const directoryCount = `Showing ${Math.min(limit, directory.length)} of ${directory.length} matching planters`;
  const rangeEnd = Date.parse(harvestDay);
  const rangeLabel = Number.isFinite(rangeEnd)
    ? RANGE_DATE_FORMAT.format(rangeEnd - (chartRange - 1) * 86400000) + ' – ' + RANGE_DATE_FORMAT.format(rangeEnd)
    : '';
  const openDirectory = () => {
    setShowDirectory(true);
    requestAnimationFrame(() => {
      const panel = document.getElementById(directoryId + '-panel');
      panel?.scrollIntoView({ block: 'start' });
      panel?.querySelector('input, button')?.focus({ preventScroll: true });
    });
  };
  const notes = {
    totalHa: harvestArea.lotsWithArea ? 'Lots with known field area' : 'No known field area',
    totalTons: `Sum of net cane from ${totals.lotsWithTons} of ${displayedLots.length} Table lots`,
    lkgTc: totals.lkgTc === null
      ? 'Needs a lot with net tons and LKG/TC'
      : `Weighted across ${TWO_DECIMAL_FORMAT.format(totals.tonsWithLkg)} MT with LKG/TC in Table`,
    harvestedPercent: harvestArea.totalHa > 0 ? 'Share of known field area cut' : 'No known field area',
  };

  const seasonSummaryParts = useMemo(() => {
    if (!hasLots) return [];
    const formatLotCount = (count) => `${NUMBER_FORMAT.format(count)} ${count === 1 ? 'lot' : 'lots'}`;
    const parts = [
      harvestArea.totalHa > 0
        ? `${harvestedPercentLabel} harvested`
        : `${formatLotCount(statusCounts.totalLots)} tracked`,
    ];
    if (statusCounts.partiallyHarvested > 0) {
      parts.push(`${formatLotCount(statusCounts.partiallyHarvested)} partially harvested`);
    }
    if (statusCounts.harvestDue > 0) {
      parts.push(`${formatLotCount(statusCounts.harvestDue)} harvest due in ≤7 days`);
    }
    if (statusCounts.upcoming > 0 && parts.length < 3) {
      parts.push(`${formatLotCount(statusCounts.upcoming)} upcoming (8–30d)`);
    }
    if (parts.length === 1) {
      parts.push(
        statusCounts.fullyHarvested > 0 && statusCounts.fullyHarvested === statusCounts.totalLots
          ? 'All lots harvested'
          : 'No lots due in the next 30 days'
      );
    }
    return parts;
  }, [hasLots, harvestArea.totalHa, harvestedPercentLabel, statusCounts]);

  return (
    <main className="analytics-root relative flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Planter analytics</h1>
      <div ref={pageScrollRef} className="planter-analytics-scroll flex-1 min-h-0 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4 lg:p-5">
        <div className="planter-analytics-workspace mx-auto max-w-[1480px] px-3 pb-3 sm:px-4 sm:pb-4">

          <div role="status" aria-live="polite" className="sr-only">
            {loadError ? (hasLots ? 'Couldn’t refresh planter lots. Showing available figures.' : 'Couldn’t load planter lots.')
              : isLoading ? (hasLots ? 'Refreshing planter lots…' : 'Loading planter lots…')
              : !hasLots ? emptyLotsText : ''}
          </div>
          <div className="planter-analytics-data" data-refreshing={isLoading && hasLots ? '' : undefined}
            data-show-directory={showDirectory || undefined} aria-busy={isLoading}>
            <section className="planter-analytics-greeting" aria-label="Daily season summary">
              <AnalyticsGreetingLine user={user} />
              {state === 'loading' ? (
                <div className="planter-analytics-greeting-summary" role="status" aria-label="Loading season summary">
                  <span className="sr-only">Loading season summary…</span>
                  <Skeleton className="h-4 w-72 max-w-full" rounded="full" />
                </div>
              ) : state === 'pending' ? (
                <div className="planter-analytics-greeting-summary" role="status">
                  <span className="sr-only">Loading season summary…</span>
                </div>
              ) : state === 'error' ? (
                <div className="planter-analytics-greeting-summary flex flex-wrap items-center gap-2" role="alert">
                  <span className="planter-analytics-muted">Couldn’t load season summary.</span>
                  {retry && <RetryButton onRetry={retry} />}
                </div>
              ) : state === 'empty' ? (
                <p className="planter-analytics-greeting-summary planter-analytics-muted">
                  {hasActiveFilters ? emptyLotsText : 'No lots yet — register a lot or draw one on the map to start tracking the season.'}
                </p>
              ) : (
                <p className="planter-analytics-greeting-summary planter-analytics-muted tabular-nums">
                  {seasonSummaryParts.join(' · ')}
                </p>
              )}
            </section>
            <header className="planter-analytics-overview-header flex min-w-0 flex-wrap items-baseline justify-between gap-4 pb-1">
              <h2 id="analytics-overview-title" className="planter-analytics-display">Harvest overview</h2>
              <div className="planter-analytics-overview-actions flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2.5">
                  <LiveStatusPill status={liveStatus} onRetry={onRetryLive || onRetry} />
                  <p className="planter-analytics-range-meta grid text-right text-xs leading-tight tabular-nums">
                    {rangeLabel && <span className="font-semibold">{rangeLabel}</span>}
                    {updatedAt && <span className="planter-analytics-muted">Updated {UPDATED_TIME_FORMAT.format(updatedAt)}</span>}
                  </p>
                </div>
                <HarvestChartRange range={chartRange} onRangeChange={setChartRange} disabled={chartState !== 'ready'} />
                <button type="button" className={CONTROL + ' planter-analytics-directory-toggle hidden'}
                  aria-controls={directoryId + '-panel'} aria-pressed={showDirectory}
                  onClick={() => setShowDirectory(open => !open)}>
                  Planter directory
                </button>
              </div>
            </header>
            <section className="planter-analytics-overview grid min-w-0 gap-4" aria-labelledby="analytics-overview-title">
              <div className="planter-analytics-harvest-grid">
              <dl className="planter-analytics-kpi-grid grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-4">
                {KPI_METRICS.map(item => {
                  const metricValue = item.key === 'totalHa' ? harvestArea.totalHa || null : totals[item.key];
                  const isPercent = item.key === 'harvestedPercent';
                  const unit = isPercent ? '%' : item.key === 'lkgTc' ? 'LKG/TC' : item.unit;
                  const value = !hasLots ? '—' : isPercent ? harvestedPercentLabel.replace(/%$/, '') : formatMetric(metricValue, { decimals: item.decimals });
                  const caption = hasLots ? notes[item.key] : state === 'loading' || state === 'pending' ? 'Loading figures…' : state === 'error' ? 'Couldn’t load figures.' : emptyLotsText;
                  const captionId = directoryId + '-' + item.key + '-caption';
                  return (
                    <div key={item.key} className={PANEL + ' planter-analytics-kpi grid gap-2 p-6'}>
                      <dt className="flex items-center justify-between gap-1 text-[0.8125rem] font-medium planter-analytics-muted">
                        {item.label}
                        {hasLots && (
                          <span className="planter-analytics-kpi-hint">
                            <button type="button" className={'planter-analytics-kpi-info ' + FOCUS} aria-label={'About ' + item.label}
                              aria-describedby={captionId} onClick={event => event.currentTarget.focus()}>
                              <Info className="size-4" aria-hidden="true" />
                            </button>
                            <span id={captionId} role="tooltip" className="planter-analytics-kpi-tooltip">{caption}</span>
                          </span>
                        )}
                      </dt>
                      <dd className="self-end tabular-nums">
                        <span className="planter-analytics-kpi-value font-medium">
                          {state === 'loading' ? <Skeleton className="planter-analytics-kpi-skeleton" /> : (
                            <>
                              <span>{value}</span>
                              {unit && value !== '—' && <span className="planter-analytics-kpi-unit">{isPercent ? '' : ' '}{unit}</span>}
                            </>
                          )}
                        </span>
                      </dd>
                      <dd className="planter-analytics-kpi-meta tabular-nums">
                        {state === 'loading' && (
                          <span className="flex items-center gap-2">
                            <Skeleton className="h-2.5 w-28" rounded="full" />
                            <span className="sr-only">{caption}</span>
                          </span>
                        )}
                        {state === 'error' && (
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span>{caption}</span>
                            {retry && <RetryButton onRetry={retry} />}
                          </span>
                        )}
                        {state === 'empty' && caption}
                        {hasLots && item.key === 'totalHa' && (
                          <span>{harvestArea.lotsWithArea > 0 ? NUMBER_FORMAT.format(harvestArea.lotsWithArea) + (harvestArea.lotsWithArea === 1 ? ' lot' : ' lots') + ' with field area' : caption}</span>
                        )}
                        {hasLots && (item.key === 'totalTons' || item.key === 'lkgTc') && <WeeklyTrend change={weeklyTrends[item.key]} />}
                        {hasLots && isPercent && (
                          <span>{harvestArea.totalHa > 0
                            ? TWO_DECIMAL_FORMAT.format(harvestArea.cutHa) + ' ha cut of ' + TWO_DECIMAL_FORMAT.format(harvestArea.totalHa)
                            : caption}</span>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
                <HarvestAreaCards area={harvestArea} pacing={pacing} percentLabel={harvestedPercentLabel} state={state} onRetry={retry} emptyMessage={!hasActiveFilters ? 'No lots yet' : undefined}>
                  <LoggedHarvestChart title={chartMetric === 'hectares' ? 'Logged hectares' : 'Logged net cane'}
                    series={loggedDays} field={chartMetric} unit={chartMetric === 'hectares' ? 'ha' : 'MT'}
                    range={chartRange} state={chartState} today={Date.parse(harvestDay)} onRetry={retry}
                    controls={(
                      <div className="planter-analytics-range planter-analytics-metric-toggle" role="group" aria-label="Chart metric">
                        <button type="button" className={FOCUS} aria-pressed={chartMetric === 'hectares'} onClick={() => setChartMetric('hectares')}>Hectares</button>
                        <button type="button" className={FOCUS} aria-pressed={chartMetric === 'tons'} onClick={() => setChartMetric('tons')}>Net cane</button>
                      </div>
                    )} />
                  <section className={ANALYSIS_CARD + ' planter-analytics-rankings'} aria-labelledby="analytics-rankings-title">
                    <header className="grid gap-3">
                      <h3 id="analytics-rankings-title" tabIndex={-1} className="planter-analytics-card-title">Rankings</h3>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="planter-analytics-range planter-analytics-ranking-toggle" role="group" aria-label="Ranking view">
                          <button type="button" className={FOCUS} aria-pressed={!showAssociations} onClick={() => setShowAssociations(false)}>Planters</button>
                          <button type="button" className={FOCUS} aria-pressed={showAssociations} onClick={() => setShowAssociations(true)}>Associations</button>
                        </div>
                        {showAssociations ? (
                          <span className="planter-analytics-sample-badge" title="Top associations by yield (LKG/TC)">Sample data</span>
                        ) : (
                          <AnalyticsSelect label="Ranking metric" overlayRef={overlayRef} value={rankMetric} options={RANK_METRIC_OPTIONS}
                            onChange={setRankMetric} disabled={!hasLots} className="planter-analytics-ranking-metric" />
                        )}
                      </div>
                    </header>
                    <div className={'planter-analytics-ranking-body ' + FOCUS} tabIndex={0} role="region" aria-label="Scrollable rankings">
                      {state === 'loading' ? (
                        <ol id={rankingListId} className="planter-analytics-ranking-slots" role="status" aria-label="Loading rankings">
                          {[
                            { name: '74%', bar: '100%' },
                            { name: '62%', bar: '82%' },
                            { name: '56%', bar: '68%' },
                            { name: '68%', bar: '55%' },
                            { name: '50%', bar: '42%' },
                            { name: '60%', bar: '30%' },
                          ].map((row, idx) => (
                            <li key={idx}>
                              <div className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                                <Skeleton className="h-3 w-3" rounded="sm" />
                                <Skeleton className="h-3.5" style={{ width: row.name }} />
                                <Skeleton className="h-3.5 w-12" />
                              </div>
                              <div aria-hidden="true" className="ml-7 mt-1.5 h-1.5 overflow-hidden rounded-full planter-analytics-track">
                                <Skeleton className="h-full" rounded="full" style={{ width: row.bar }} />
                              </div>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <>
                          <RankingBars
                            id={rankingListId}
                            items={showAssociations ? (hasLots ? ASSOCIATION_SAMPLE : []) : visiblePlanterRanks.map(group => ({
                              key: group.key, name: displayPlanterName(group.planter), value: group[rankMetric],
                            }))}
                            metric={showAssociations ? METRICS[2] : metric}
                          />
                          {!(showAssociations ? hasLots : ranking.length) && (
                            <div className="planter-analytics-ranking-empty">
                              <CardState state={state} label={showAssociations ? 'association rankings' : 'planter rankings'} onRetry={retry}>
                                {!hasLots ? emptyLotsText : showAssociations ? 'No association rankings available for these filters.' : 'No figures available for this metric.'}
                              </CardState>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    {!showAssociations && ranking.length > RANKING_LIMIT && (
                      <button type="button" aria-expanded={showAllRankings} aria-controls={rankingListId}
                        className={CONTROL + ' planter-analytics-show-rankings md:hidden text-sm font-semibold'}
                        onClick={event => {
                          const title = event.currentTarget.closest('section')?.querySelector('h3');
                          setShowAllRankings(!showAllRankings);
                          if (showAllRankings && title) {
                            requestAnimationFrame(() => {
                              title.focus({ preventScroll: true });
                              title.scrollIntoView({ block: 'start' });
                            });
                          }
                        }}>
                        {showAllRankings ? 'Show top 10' : 'Show all planters'}
                      </button>
                    )}
                    <footer className="planter-analytics-ranking-footer flex justify-end border-t planter-analytics-divider">
                      <button type="button" className={'planter-analytics-link ' + FOCUS} aria-controls={directoryId + '-panel'}
                        disabled={!hasLots} onClick={openDirectory}>
                        View all
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </button>
                    </footer>
                  </section>
                </HarvestAreaCards>
              </div>
            </section>

              <section id={directoryId + '-panel'} className={PANEL + ' planter-analytics-directory'} aria-labelledby="planter-directory-title">
                <div className="planter-analytics-directory-toolbar flex shrink-0 flex-wrap items-end justify-between gap-3 p-4">
                  <h2 id="planter-directory-title" className="text-sm font-semibold">Planter directory</h2>
                  <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
                    <label className="relative min-w-0 flex-1 sm:w-52">
                      <span className="sr-only">Search by planter name</span>
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 planter-analytics-muted" aria-hidden="true" />
                      <input
                        type="search"
                        disabled={!hasLots}
                        value={query}
                        onChange={(event) => {
                          setQuery(event.target.value);
                          setLimit(DIRECTORY_PAGE_SIZE);
                        }}
                        placeholder="Search planters"
                        className={CONTROL + ' w-full pl-9'}
                      />
                    </label>
                    <AnalyticsSelect
                      label="Sort planters by"
                      overlayRef={overlayRef}
                      value={sort}
                      options={SORT_OPTIONS}
                      disabled={!hasLots}
                      onChange={(nextSort) => {
                        setSort(nextSort);
                        setLimit(DIRECTORY_PAGE_SIZE);
                      }}
                    />
                  </div>
                </div>

                <div ref={directoryRowsRef} tabIndex={0} role="region" aria-label="Scrollable planter directory rows" className={FOCUS + ' planter-analytics-rows'}>
                    <table className="planter-analytics-table" aria-labelledby="planter-directory-title">
                      <colgroup>
                        <col />
                        <col className="planter-analytics-number-column" span={METRICS.length} />
                      </colgroup>
                      <thead className="planter-analytics-columns text-xs planter-analytics-muted">
                        <tr>
                          <th scope="col" className="py-2 pl-4 pr-2 text-left font-medium">Planter</th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">Area (ha)</th>
                          <th scope="col" className="px-2 py-2 text-right font-medium">Net cane (MT)</th>
                          <th scope="col" className="py-2 pl-2 pr-4 text-right font-medium">LKG/TC</th>
                        </tr>
                      </thead>
                      <tbody>
                        {directory.length > 0 ? directory.slice(0, limit).map((group, index) => {
                          const isOpen = openPlanter === group.key;
                          const detailsId = `${directoryId}-${index}`;
                          const displayName = displayPlanterName(group.planter);
                          return (
                            <React.Fragment key={group.key}>
                              <tr className={'planter-analytics-directory-row ' + (isOpen ? 'planter-analytics-selected' : 'planter-analytics-hover')}>
                                <th scope="row" className="planter-analytics-name-cell">
                                  <div className="planter-analytics-name-content">
                                  <button
                                    type="button"
                                    aria-label={`Lots for ${displayName}`}
                                    aria-expanded={isOpen}
                                    aria-controls={isOpen ? detailsId : undefined}
                                    onClick={() => setOpenPlanter(isOpen ? null : group.key)}
                                    className={FOCUS + ' planter-analytics-expander'}
                                  >
                                    <ChevronDown aria-hidden="true" className={'h-3.5 w-3.5 shrink-0 ' + (isOpen ? 'rotate-180' : '')} />
                                  </button>
                                  <span className="min-w-0">
                                    <span className="block truncate font-semibold" title={displayName}>{displayName}</span>
                                    <span className="block font-normal planter-analytics-muted">
                                      {group.lots.length} {group.lots.length === 1 ? 'lot' : 'lots'}
                                    </span>
                                  </span>
                                  </div>
                                </th>
                                {METRICS.map((item) => (
                                  <td key={item.key} className="break-words px-2 text-right text-xs font-semibold tabular-nums last:pr-4">
                                    {renderDirectoryMetric(group[item.key], item)}
                                  </td>
                                ))}
                              </tr>
                              {isOpen && (
                                <tr className="planter-analytics-selected">
                                  <td id={detailsId} colSpan={METRICS.length + 1}>
                                    <ul className="grid gap-2 p-3 sm:grid-cols-2">
                                      {group.lots.map((lot) => {
                                        const { tonsNetCane, lkgTc } = getTableLotProduction(lot);
                                        return (
                                          <li key={lot.id} className="min-w-0 border-b planter-analytics-divider">
                                            <button type="button" onClick={() => onSelectLot(lot)} className={FOCUS + ' flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left planter-analytics-hover'}>
                                              <span className="min-w-0 break-words">
                                                <span className="block text-sm font-semibold">{lot.hacienda || lot.id}</span>
                                                <span className="block text-xs planter-analytics-muted">{[lot.barangay, lot.city].filter(Boolean).join(', ')}</span>
                                                <span className="mt-1 flex flex-wrap gap-x-2 text-xs tabular-nums planter-analytics-muted">
                                                  <span>Net cane (MT) {renderDirectoryMetric(tonsNetCane, METRICS[1])}</span>
                                                  <span>LKG/TC {renderDirectoryMetric(lkgTc, METRICS[2])}</span>
                                                </span>
                                              </span>
                                              <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums planter-analytics-muted">
                                                {lot.areaHa > 0 && <span>{renderDirectoryMetric(lot.areaHa, METRICS[0])} ha</span>}
                                                <ChevronRight className="h-4 w-4 planter-analytics-muted" aria-hidden="true" />
                                              </span>
                                            </button>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        }) : (
                          <tr>
                            <td className="planter-analytics-directory-empty px-4 py-3" colSpan={METRICS.length + 1}>
                              <CardState state={state} label="the planter directory" onRetry={retry}>
                                {hasLots ? 'No planters match your search.' : 'No planters match these filters.'}
                              </CardState>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                </div>
                <div className="planter-analytics-directory-footer border-t planter-analytics-divider py-2">
                  <div className="min-w-0 space-y-1 text-xs planter-analytics-muted">
                    <p aria-live="polite" className="truncate" title={directoryCount}>{directoryCount}</p>
                    <p className="truncate" title="— means a figure hasn’t been reported.">— means a figure hasn’t been reported.</p>
                  </div>
                  <div className="planter-analytics-directory-more">
                    {limit < directory.length && (
                      <button
                        type="button"
                        onClick={() => {
                          if (limit + DIRECTORY_PAGE_SIZE >= directory.length) directoryRowsRef.current?.focus({ preventScroll: true });
                          setLimit((current) => current + DIRECTORY_PAGE_SIZE);
                        }}
                        className={FOCUS + ' planter-analytics-action planter-analytics-accent min-h-11 px-2 text-sm font-semibold'}
                      >
                        Show more planters
                      </button>
                    )}
                  </div>
                </div>
              </section>
          </div>
        </div>
      </div>
      <div ref={overlayRef} className="planter-analytics-overlay" />
    </main>
  );
})
