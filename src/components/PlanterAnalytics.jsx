import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3, ChevronDown, ChevronRight, Layers, PieChart, Scale, Search } from 'lucide-react';
import { formatHarvestDateReadable, getHarvestSeasonPacing, getHarvestWeeklyTrends, getTableLotProduction, summarizeTableLotProduction } from '../utils/caneCalculations';
import AnalyticsSelect from './AnalyticsSelect';
import './PlanterAnalytics.css';

const METRICS = [
  { key: 'totalHa', label: 'Total hectares', unit: 'ha', decimals: 2, icon: Layers, color: 'planter-analytics-fill-area' },
  { key: 'totalTons', label: 'Cane net tons', unit: 'MT', decimals: 2, icon: Scale, color: 'planter-analytics-fill-tons' },
  { key: 'lkgTc', label: 'LKG/TC', decimals: 3, icon: BarChart3, color: 'planter-analytics-fill-yield' },
];
const KPI_METRICS = [...METRICS, { key: 'harvestedPercent', label: 'Harvested %', icon: PieChart }];
const METRIC_OPTIONS = METRICS.map(({ key, label }) => ({ value: key, label }));
const RANK_METRIC_OPTIONS = [
  { value: 'totalHa', label: 'Hectares' },
  { value: 'totalTons', label: 'Net cane' },
  { value: 'lkgTc', label: 'LKG/TC' },
];
const SORT_OPTIONS = [{ value: 'name', label: 'Name A–Z' }, ...METRIC_OPTIONS];
const DIRECTORY_PAGE_SIZE = 12;
const PANEL = 'planter-analytics-card min-w-0 border';
const CONTROL = 'planter-analytics-control planter-analytics-focus min-h-11 border px-3 sm:min-h-9';
const FOCUS = 'planter-analytics-focus';
const NUMBER_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 });
const TWO_DECIMAL_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const DIRECTORY_FORMAT = {
  2: new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  3: new Intl.NumberFormat('en-PH', { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
};
const TREND_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const CHART_DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const CHART_FULL_DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const CHART_RANGES = [14, 30, 90];
const DAY_MS = 86_400_000;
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
        totalHa: 0,
        cutHa: 0,
      });
    }

    const group = groups.get(key);
    group.lots.push(lot);
    group.totalHa += Number(lot.areaHa) || 0;
    group.cutHa += Number(lot.harvestedAreaHa) || 0;
  }

  return [...groups.values()].map((group) => ({
    ...group,
    totalHa: group.totalHa > 0 ? group.totalHa : null,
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

function RankingBars({ items, metric }) {
  const leader = items[0]?.value ?? 0;
  return (
    <ol className="planter-analytics-ranking-slots border-t border-dashed planter-analytics-divider">
      {Array.from({ length: 5 }, (_, index) => {
        const item = items[index];
        const value = item ? formatMetric(item.value, metric) : '—';
        return (
          <li key={item?.key ?? item?.name ?? `empty-${index}`} aria-hidden={item ? undefined : true}>
            <div className="flex min-w-0 items-baseline gap-2 text-xs">
              <span aria-hidden="true" className="min-w-3 shrink-0 tabular-nums planter-analytics-muted">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium" title={item?.name}>{item?.name ?? '—'}</span>
              <strong className="max-w-[50%] truncate font-semibold tabular-nums" title={value}>{value}</strong>
            </div>
            <div aria-hidden="true" className="mt-1 h-1.5 w-full overflow-hidden rounded-full planter-analytics-track">
              {item && <div className={metric.color + ' h-full rounded-full'} style={{ width: `${leader > 0 ? 100 * item.value / leader : 0}%` }} />}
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
    <span className="planter-analytics-trend" data-direction={change < 0 ? 'down' : change > 0 ? 'up' : undefined} title="Last 7 completed days vs previous 7 days">
      {change !== 0 && <TrendIcon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <strong>{TREND_FORMAT.format(change)}%</strong>
      <span>vs previous 7 days</span>
    </span>
  );
}

function CardState({ state, label, children }) {
  return (
    <div className="planter-analytics-state space-y-2 text-xs planter-analytics-muted">
      <p>{state === 'loading' ? `Loading ${label}…` : state === 'error' ? `Couldn’t load ${label}.` : children}</p>
      {state === 'loading' && (
        <div aria-hidden="true" className="space-y-1.5 motion-safe:animate-pulse">
          <div className="h-2 w-2/3 rounded-full planter-analytics-track" />
          <div className="h-2 w-1/3 rounded-full planter-analytics-track" />
        </div>
      )}
    </div>
  );
}

function groupLoggedHarvestDays(lots, range) {
  const days = new Map();
  let latest = -Infinity;
  for (const lot of lots) {
    if (!Array.isArray(lot.harvestEntries)) continue;
    for (const entry of lot.harvestEntries) {
      if (typeof entry?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) continue;
      const time = Date.parse(entry.date);
      if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== entry.date) continue;
      latest = Math.max(latest, time);
      if (!days.has(time)) days.set(time, { tons: null, hectares: null });
      const day = days.get(time);
      if (Number.isFinite(entry.tonsNetCane) && entry.tonsNetCane >= 0) day.tons = (day.tons ?? 0) + entry.tonsNetCane;
      if (Number.isFinite(entry.areaHa) && entry.areaHa > 0) day.hectares = (day.hectares ?? 0) + entry.areaHa;
    }
  }

  return Number.isFinite(latest)
    ? Array.from({ length: range }, (_, index) => {
        const time = latest - (range - index - 1) * DAY_MS;
        return { time, tons: null, hectares: null, ...days.get(time) };
      })
    : [];
}

function groupChartWeeks(days, field) {
  const weeks = [];
  for (const day of days) {
    const monday = day.time - ((new Date(day.time).getUTCDay() + 6) % 7) * DAY_MS;
    if (weeks.at(-1)?.monday !== monday) {
      weeks.push({ monday, time: day.time, end: day.time, [field]: null });
    }
    const week = weeks.at(-1);
    week.end = day.time;
    if (day[field] !== null) week[field] = (week[field] ?? 0) + day[field];
  }
  return weeks;
}

function chartTicks(peak) {
  if (peak <= 0) return [0, 1, 2];
  const target = peak / 3;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find(tick => tick * magnitude >= target) * magnitude;
  return Array.from({ length: Math.ceil(peak / step) + 1 }, (_, index) => index * step);
}

function LoggedHarvestChart({ title, series: days, field, unit, range, onRangeChange, state }) {
  const id = useId();
  const [hoverIndex, setHoverIndex] = useState(null);
  const [focusIndex, setFocusIndex] = useState(null);
  const [focused, setFocused] = useState(false);
  const lineChart = field === 'tons';
  const weekly = lineChart && range > 14 && days.filter(day => day[field] !== null).length > 20;
  const series = weekly ? groupChartWeeks(days, field) : days;
  const width = 600;
  const height = 144;
  const baseline = height - 1;
  const step = width / (series.length || 1);
  const available = series.flatMap((day, index) => day[field] === null ? [] : [{ ...day, index }]);
  const peak = Math.max(0, ...available.map(day => day[field]));
  const axisTicks = chartTicks(peak);
  const scale = axisTicks.at(-1);
  const x = index => (index + 0.5) * step;
  const y = value => baseline - (value / scale) * (baseline - 10);
  const segments = [];
  const bridges = [];
  const gapLabels = new Map();
  if (lineChart) available.forEach((day, index) => {
    const previous = available[index - 1];
    const point = [x(day.index), y(day[field])];
    if (!previous || day.index - previous.index > 1) segments.push([]);
    segments.at(-1).push(point);
    if (!previous || day.index - previous.index === 1) return;
    const gap = 'No entries between ' + CHART_DATE_FORMAT.format(previous.end ?? previous.time) + ' and ' + CHART_DATE_FORMAT.format(day.time);
    bridges.push({ key: day.time, from: [x(previous.index), y(previous[field])], to: point });
    for (let missing = previous.index + 1; missing < day.index; missing++) gapLabels.set(missing, gap);
  });

  const tabIndex = Math.min(focusIndex ?? series.length - 1, series.length - 1);
  const activeIndex = hoverIndex ?? (focused ? tabIndex : null);
  const active = activeIndex == null ? null : series[activeIndex];
  const lastRecorded = available.at(-1)?.time;
  const summary = available.length
    ? `${title}. ${available.length} of ${series.length} ${weekly ? 'weeks' : 'days'} have recorded values. Peak ${TWO_DECIMAL_FORMAT.format(peak)} ${unit}. ${lineChart ? 'Dashed lines mark gaps in the logs.' : 'Unreported days are gaps.'}`
    : `${title}. No logged values in the selected period.`;
  const describeValue = (day, index) => day[field] === null
    ? gapLabels.get(index) ?? 'No logged value'
    : `${TWO_DECIMAL_FORMAT.format(day[field])} ${unit}`;
  const describeDate = day => day.end === undefined || day.end === day.time
    ? CHART_FULL_DATE_FORMAT.format(day.time)
    : CHART_DATE_FORMAT.format(day.time) + ' – ' + CHART_FULL_DATE_FORMAT.format(day.end);
  const ticks = [...new Set(Array.from({ length: 5 }, (_, index) => Math.round(index * (series.length - 1) / 4)))];

  const moveFocus = (event, index) => {
    if (event.key === 'Escape') {
      setFocused(false);
      setHoverIndex(null);
      return;
    }
    const nextIndex = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: series.length - 1,
    }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    setHoverIndex(null);
    event.currentTarget.parentElement.children[Math.max(0, Math.min(series.length - 1, nextIndex))]?.focus({ preventScroll: true });
  };

  return (
    <section className={PANEL + ` planter-analytics-analysis-card planter-analytics-chart-card planter-analytics-${lineChart ? 'line' : 'bars'}`} aria-labelledby={id + '-title'}>
      <div className="planter-analytics-chart-heading">
        <h2 id={id + '-title'} className="planter-analytics-card-title">{title}</h2>
        <div className="planter-analytics-range" role="group" aria-label={title + ' date range'}>
          {CHART_RANGES.map(days => (
            <button key={days} type="button" className={FOCUS} aria-label={`${days} days`} aria-pressed={range === days} onClick={() => onRangeChange(days)}>{days}d</button>
          ))}
        </div>
        <p className="planter-analytics-chart-subtitle">Logged days only · {weekly && 'Weekly totals · '}{unit}</p>
      </div>
      <div className="planter-analytics-chart">
        <div className="planter-analytics-chart-scale" aria-hidden="true">
          {[...axisTicks].reverse().map(tick => <span key={tick}>{available.length ? NUMBER_FORMAT.format(tick) : '—'}</span>)}
        </div>
        <div className="planter-analytics-plot">
          <svg role="img" aria-label={summary} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            <defs>
              <linearGradient id={id + '-fill'} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--analytics-chart-accent)" stopOpacity=".32" />
                <stop offset="100%" stopColor="var(--analytics-chart-accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {axisTicks.map(tick => <path key={tick} className="planter-analytics-chart-gridline" d={`M0,${y(tick)} H${width}`} />)}
            {bridges.map(({ key, from, to }) => (
              <path key={key} className="planter-analytics-line-bridge" d={`M${from.join(',')} L${to.join(',')}`} vectorEffect="non-scaling-stroke" />
            ))}
            {segments.filter(segment => segment.length > 1).map(segment => {
              const path = segment.map((point, index) => `${index ? 'L' : 'M'}${point.join(',')}`).join(' ');
              return (
                <g key={segment[0][0]}>
                  <path d={`${path} L${segment.at(-1)[0]},${baseline} H${segment[0][0]} Z`} fill={`url(#${id}-fill)`} />
                  <path className="planter-analytics-line-stroke" d={path} vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
            {lineChart && available.map(day => (
              <circle key={day.time} className="planter-analytics-line-dot" cx={x(day.index)} cy={y(day[field])} r={day.index === activeIndex ? 4 : 2.75} />
            ))}
            {!lineChart && series.map((day, index) => {
              if (day[field] === null) return null;
              const barWidth = Math.min(22, step * 0.58);
              return <rect key={day.time} className="planter-analytics-chart-bar" data-highlighted={(active ? activeIndex === index : day.time === lastRecorded) ? '' : undefined} x={x(index) - barWidth / 2} y={y(day[field])} width={barWidth} height={baseline - y(day[field])} rx="2" />;
            })}
            {active && <path className="planter-analytics-chart-cursor" d={`M${x(activeIndex)},0 V${baseline}`} vectorEffect="non-scaling-stroke" />}
          </svg>
          {!available.length && (
            <div className="planter-analytics-chart-empty">
              <CardState state={state} label={title.toLowerCase()}>
                {lineChart ? 'No logged net cane in this range.' : 'No logged hectares in this range.'}
              </CardState>
            </div>
          )}
          {series.length > 0 && (
            <div className="planter-analytics-chart-targets" role="group" aria-label={title + (weekly ? ' weekly' : ' daily') + ' values. Use the left and right arrow keys.'} onPointerLeave={() => setHoverIndex(null)}>
              {series.map((day, index) => (
                <button
                  key={index}
                  type="button"
                  className={FOCUS}
                  tabIndex={tabIndex === index ? 0 : -1}
                  aria-label={`${describeDate(day)}: ${describeValue(day, index)}`}
                  aria-describedby={activeIndex === index ? id + '-tooltip' : undefined}
                  onPointerEnter={() => setHoverIndex(index)}
                  onFocus={() => { setFocusIndex(index); setFocused(true); setHoverIndex(null); }}
                  onBlur={() => setFocused(false)}
                  onKeyDown={event => moveFocus(event, index)}
                />
              ))}
            </div>
          )}
          {active && (
            <div id={id + '-tooltip'} role="tooltip" className="planter-analytics-chart-tooltip" style={{ '--analytics-tooltip-position': `${(x(activeIndex) / width) * 100}%` }}>
              <span>{describeDate(active)}</span>
              <strong>{describeValue(active, activeIndex)}</strong>
            </div>
          )}
        </div>
        <div className="planter-analytics-chart-dates" aria-hidden="true">
          {series.length ? ticks.map(index => <span key={index}>{CHART_DATE_FORMAT.format(series[index].time)}</span>) : <span>Dates unavailable</span>}
        </div>
      </div>
    </section>
  );
}

function HarvestAreaChart({ totalHa, cutHa, remainingInStarted, percent, percentLabel, state }) {
  const remainingHa = Math.max(0, totalHa - cutHa);
  const { dailyHa, completionDay } = state === 'ready' ? getHarvestSeasonPacing(cutHa, remainingHa) : {};
  const hasKnownArea = state === 'ready' && totalHa > 0;
  const areaLabel = (area) => hasKnownArea ? `${TWO_DECIMAL_FORMAT.format(area)} ha` : '—';
  const paceLabel = state !== 'ready' ? '—' : dailyHa === null ? 'No pace yet' : `${TWO_DECIMAL_FORMAT.format(dailyHa)} ha/day`;
  const completionLabel = state !== 'ready' ? '—' : completionDay ? formatHarvestDateReadable(completionDay) : totalHa > 0 && remainingHa === 0 ? 'Complete' : 'No estimate yet';
  const startedHa = Math.min(remainingHa, remainingInStarted);
  const startedPercent = hasKnownArea ? Math.min(100 - percent, (100 * startedHa) / totalHa) : 0;
  const toDisplayCents = area => Math.round(Number(TWO_DECIMAL_FORMAT.format(area).replaceAll(',', '')) * 100);
  const remainingCents = toDisplayCents(remainingHa);
  const startedCents = Math.min(remainingCents, toDisplayCents(startedHa));
  // Give the final segment the display-rounded residual so the two labels add to Remaining.
  const segments = [
    { label: 'Cut', area: cutHa, share: percent, offset: 0, color: 'var(--analytics-chart-accent)' },
    { label: 'Uncut on partly cut lots', shortLabel: 'Uncut · partly cut', area: startedCents / 100, share: startedPercent, offset: percent, color: 'var(--analytics-donut-partly-cut)' },
    { label: 'Uncut on lots with no recorded cut', shortLabel: 'Uncut · no cut logged', area: (remainingCents - startedCents) / 100, share: 100 - percent - startedPercent, offset: percent + startedPercent, color: 'var(--analytics-donut-no-cut)' },
  ];
  const donutSummary = hasKnownArea
    ? `Harvested area: ${percentLabel} harvested. ${segments.map(segment => `${segment.label}: ${areaLabel(segment.area)}`).join('. ')}. Remaining: ${areaLabel(remainingHa)}.`
    : 'Harvested area unavailable. No known field area for this selection.';

  return (
    <section className={PANEL + ' planter-analytics-analysis-card planter-analytics-area'} aria-labelledby="analytics-harvest-area">
      <div className="planter-analytics-panel-heading">
        <h2 id="analytics-harvest-area" className="planter-analytics-card-title">Harvested area</h2>
      </div>
      <div className="planter-analytics-area-body">
        <dl className="planter-analytics-legend text-xs">
          {segments.map(segment => (
            <div key={segment.label}>
              <dt title={segment.label}>
                <span aria-hidden="true" className="planter-analytics-legend-mark" style={{ background: segment.color }} />
                {segment.shortLabel ?? segment.label}
              </dt>
              <dd title={areaLabel(segment.area)}>{areaLabel(segment.area)}</dd>
            </div>
          ))}
          <div className="border-t planter-analytics-divider">
            <dt>Remaining</dt>
            <dd title={areaLabel(remainingHa)}>{areaLabel(remainingHa)}</dd>
          </div>
          <div>
            <dt>Known field area</dt>
            <dd title={areaLabel(totalHa)}>{areaLabel(totalHa)}</dd>
          </div>
        </dl>
        <div className="planter-analytics-donut">
          <svg viewBox="0 0 116 116" role="img" aria-label={donutSummary}>
            <circle cx="58" cy="58" r="48" fill="none" stroke="var(--analytics-track)" strokeWidth="18" />
            {hasKnownArea && segments.filter(segment => segment.share > 0).map(segment => (
              <circle key={segment.label} cx="58" cy="58" r="48" pathLength="100" transform="rotate(-90 58 58)" fill="none" stroke={segment.color} strokeWidth="18" strokeDasharray={`${segment.share} ${100 - segment.share}`} strokeDashoffset={-segment.offset} />
            ))}
          </svg>
          <div className="planter-analytics-donut-center text-center" aria-hidden="true">
            <span className="planter-analytics-percentage font-bold leading-tight tabular-nums">{percentLabel}</span>
            <span className="text-[11px] leading-tight planter-analytics-muted">{hasKnownArea ? 'Harvested' : state === 'loading' ? 'Loading…' : 'No field area'}</span>
          </div>
        </div>
      </div>
      <div className="planter-analytics-pacing border-t planter-analytics-divider">
        <h3 className="text-sm font-semibold">Harvest Season Pacing</h3>
        <dl className="planter-analytics-pacing-stats">
          <div>
            <dt className="text-xs planter-analytics-muted">Daily pace</dt>
            <dd className="mt-1 text-sm font-semibold tabular-nums">{paceLabel}</dd>
          </div>
          <div>
            <dt className="text-xs planter-analytics-muted">Est. completion</dt>
            <dd className="mt-1 text-sm font-semibold tabular-nums">{completionLabel}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export default React.memo(function PlanterAnalytics({
  lots: scopedLots,
  city,
  association,
  isLoading,
  loadError,
  onSelectLot,
}) {
  const [rankMetric, setRankMetric] = useState('totalHa');
  const [sort, setSort] = useState('name');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(DIRECTORY_PAGE_SIZE);
  const [openPlanter, setOpenPlanter] = useState(null);
  const [chartRange, setChartRange] = useState(14);
  const [showAssociations, setShowAssociations] = useState(false);
  const directoryId = useId();
  const directoryRowsRef = useRef(null);
  const pageScrollRef = useRef(null);
  const overlayRef = useRef(null);
  const lastSettledLots = useRef(scopedLots);

  useLayoutEffect(() => {
    pageScrollRef.current?.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (!isLoading && !loadError) lastSettledLots.current = scopedLots;
  }, [isLoading, loadError, scopedLots]);

  useEffect(() => {
    directoryRowsRef.current?.scrollTo(0, 0);
  }, [city, association, query, sort]);

  const displayedLots = isLoading && scopedLots.length === 0 ? lastSettledLots.current : scopedLots;
  const loggedDays = useMemo(() => groupLoggedHarvestDays(displayedLots, chartRange), [displayedLots, chartRange]);
  const groups = useMemo(() => groupLotsByPlanter(displayedLots), [displayedLots]);
  const harvestArea = useMemo(() => {
    let totalHa = 0;
    let cutHa = 0;
    let remainingInStarted = 0;
    for (const lot of displayedLots) {
      const area = Number(lot.areaHa);
      if (area > 0) {
        totalHa += area;
        const cut = Math.min(area, Math.max(0, Number(lot.harvestedAreaHa) || 0));
        cutHa += cut;
        if (cut > 0) remainingInStarted += area - cut;
      }
    }
    return { totalHa, cutHa, remainingInStarted };
  }, [displayedLots]);
  const harvestedPercent = harvestArea.totalHa > 0 ? Math.min(100, (100 * harvestArea.cutHa) / harvestArea.totalHa) : 0;
  const harvestedPercentLabel = harvestArea.totalHa > 0 ? `${NUMBER_FORMAT.format(Number(harvestedPercent.toFixed(1)))}%` : '—';
  const weeklyTrends = useMemo(() => getHarvestWeeklyTrends(displayedLots), [displayedLots]);
  const totals = useMemo(() => {
    const totals = { totalHa: null, cutHa: 0 };
    for (const group of groups) {
      if (group.totalHa !== null) totals.totalHa = (totals.totalHa ?? 0) + group.totalHa;
      totals.cutHa += group.cutHa;
    }
    return { ...totals, ...summarizeTableLotProduction(displayedLots) };
  }, [groups, displayedLots]);
  const ranking = useMemo(
    () => groups.filter((group) => group[rankMetric] !== null).sort((a, b) => comparePlanters(a, b, rankMetric)).slice(0, 5),
    [groups, rankMetric]
  );
  const directory = useMemo(
    () => groups.filter((group) => group.planter.toLowerCase().includes(query.trim().toLowerCase()))
      .sort((a, b) => comparePlanters(a, b, sort)),
    [groups, query, sort]
  );
  const metric = METRICS.find(({ key }) => key === rankMetric);
  const hasLots = displayedLots.length > 0;
  const state = hasLots ? 'ready' : loadError ? 'error' : isLoading ? 'loading' : 'empty';
  const directoryCount = `Showing ${Math.min(limit, directory.length)} of ${directory.length} matching planters`;
  const notes = {
    totalHa: `${TWO_DECIMAL_FORMAT.format(totals.cutHa)} ha cut across ${displayedLots.length} lots`,
    totalTons: `Sum of net cane from ${totals.lotsWithTons} of ${displayedLots.length} Table lots`,
    lkgTc: totals.lkgTc === null
      ? 'Needs a lot with net tons and LKG/TC'
      : `Weighted across ${TWO_DECIMAL_FORMAT.format(totals.tonsWithLkg)} MT with LKG/TC in Table`,
    harvestedPercent: harvestArea.totalHa > 0 ? 'Share of known field area cut' : 'No known field area',
  };

  return (
    <main className="analytics-root relative flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Planter analytics</h1>
      <div ref={pageScrollRef} className="planter-analytics-scroll flex-1 min-h-0 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4 lg:p-5">
        <div className="planter-analytics-workspace mx-auto max-w-[1480px] px-3 pb-3 sm:px-4 sm:pb-4">

          <div role="status" aria-live="polite" className="sr-only">
            {loadError ? (hasLots ? 'Couldn’t refresh planter lots. Showing available figures.' : 'Couldn’t load planter lots.')
              : isLoading ? (hasLots ? 'Refreshing planter lots…' : 'Loading planter lots…')
              : !hasLots ? 'No planter lots match these filters.' : ''}
          </div>
          <div className="planter-analytics-data" data-refreshing={isLoading && hasLots ? '' : undefined} aria-busy={isLoading}>
            <div className="planter-analytics-analysis">
              <section className={PANEL + ' planter-analytics-analysis-card planter-analytics-overview'} aria-labelledby="analytics-overview-title">
                <h2 id="analytics-overview-title" className="planter-analytics-card-title">Harvest overview</h2>
                <dl className="planter-analytics-kpis">
                  {KPI_METRICS.map(({ icon: Icon, ...item }) => {
                    const value = !hasLots ? '—' : item.key === 'harvestedPercent' ? harvestedPercentLabel : formatMetric(totals[item.key], item);
                    const caption = hasLots ? notes[item.key] : state === 'loading' ? 'Loading figures…' : state === 'error' ? 'Couldn’t load figures.' : 'No figures available for these lots.';
                    return (
                      <div key={item.key} className="planter-analytics-kpi">
                        <dt className="flex min-w-0 items-center justify-between gap-2 text-xs font-medium planter-analytics-muted">
                          <span className="truncate" title={item.label}>{item.label}</span>
                          <span className="shrink-0 rounded-md planter-analytics-selected planter-analytics-accent p-1.5">
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        </dt>
                        <dd className="planter-analytics-kpi-value truncate font-semibold tracking-tight tabular-nums" title={item.key === 'lkgTc' && value !== '—' ? `${value} LKG/TC` : value}>
                          {state === 'loading' ? <span aria-hidden="true" className="planter-analytics-kpi-skeleton planter-analytics-track" /> : value}
                          {item.key === 'lkgTc' && value !== '—' && <span className="ml-1.5 text-sm font-medium">LKG/TC</span>}
                        </dd>
                        <dd className="planter-analytics-kpi-lines text-xs tabular-nums planter-analytics-muted" title={caption}>{caption}</dd>
                        <dd className="planter-analytics-kpi-comparison">
                          {item.key === 'totalHa' && hasLots && (
                            <span className="planter-analytics-trend">{TWO_DECIMAL_FORMAT.format(totals.cutHa)} ha cut</span>
                          )}
                          {item.key === 'harvestedPercent' && harvestArea.totalHa > 0 && (
                            <div className="planter-analytics-kpi-progress planter-analytics-track" role="progressbar" aria-label="Harvested area" aria-valuenow={harvestedPercent} aria-valuetext={harvestedPercentLabel}>
                              <span className="planter-analytics-fill-area" style={{ width: `${harvestedPercent}%` }} />
                            </div>
                          )}
                          {hasLots && (item.key === 'totalTons' || item.key === 'lkgTc') && <WeeklyTrend change={weeklyTrends[item.key]} />}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
              <LoggedHarvestChart title="Logged net cane" series={loggedDays} field="tons" unit="MT" range={chartRange} onRangeChange={setChartRange} state={state} />
              <HarvestAreaChart {...harvestArea} percent={harvestedPercent} percentLabel={harvestedPercentLabel} state={state} />
              <LoggedHarvestChart title="Logged hectares" series={loggedDays} field="hectares" unit="ha" range={chartRange} onRangeChange={setChartRange} state={state} />
              <section className={PANEL + ' planter-analytics-analysis-card planter-analytics-rankings'} aria-labelledby="analytics-rankings-title">
                <h2 id="analytics-rankings-title" className="planter-analytics-card-title">Rankings</h2>
                <div className="planter-analytics-rankings-heading">
                  <div className="planter-analytics-range planter-analytics-ranking-toggle" role="group" aria-label="Ranking view">
                    <button type="button" className={FOCUS} aria-pressed={!showAssociations} onClick={() => setShowAssociations(false)}>Planters</button>
                    <button type="button" className={FOCUS} aria-pressed={showAssociations} onClick={() => setShowAssociations(true)}>Associations</button>
                  </div>
                  {showAssociations ? (
                    <span className="planter-analytics-sample-badge" title="Top associations by yield (LKG/TC)">Sample data</span>
                  ) : (
                    <AnalyticsSelect label="Ranking metric" overlayRef={overlayRef} value={rankMetric} options={RANK_METRIC_OPTIONS} onChange={setRankMetric} disabled={!hasLots} />
                  )}
                </div>
                <div className="planter-analytics-ranking-body">
                  <RankingBars
                    items={showAssociations ? (hasLots ? ASSOCIATION_SAMPLE : []) : ranking.map((group) => ({ key: group.key, name: displayPlanterName(group.planter), value: group[rankMetric] }))}
                    metric={showAssociations ? { ...METRICS[2], color: METRICS[0].color } : metric}
                  />
                  {!(showAssociations ? hasLots : ranking.length) && (
                    <div className="planter-analytics-ranking-empty">
                      <CardState state={state} label={showAssociations ? 'association rankings' : 'planter rankings'}>
                        {showAssociations ? 'No association rankings available for these filters.' : 'No figures available for this metric.'}
                      </CardState>
                    </div>
                  )}
                </div>
              </section>
            </div>

              <section className={PANEL + ' planter-analytics-directory'} aria-labelledby="planter-directory-title">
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
                              <CardState state={state} label="the planter directory">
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
