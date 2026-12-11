import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  getHarvestDay, groupChartWeeks, groupLoggedHarvestDays, summarizeKnownHarvestArea,
  summarizeTableLotProduction,
} from '../utils/caneCalculations';
import LiveStatusPill from './LiveStatusPill';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';
import './PlanterAnalytics.css';

const PHONE_MEDIA_QUERY =
  '(max-width: 767.98px), (max-width: 1023.98px) and (max-height: 500px) and (orientation: landscape)';

function matchesMediaQuery(query) {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

const PANEL = 'planter-analytics-card min-w-0';
const ANALYSIS_CARD = PANEL + ' planter-analytics-analysis-card flex flex-col gap-3 p-6';
const CONTROL = 'planter-analytics-control planter-analytics-focus min-h-11 border px-3 sm:min-h-9';
const FOCUS = 'planter-analytics-focus';
const NUMBER_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 });
const TWO_DECIMAL_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
// harvestDay is a YYYY-MM-DD string parsed as UTC midnight, so format in UTC to keep the same calendar day.
const RANGE_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const UPDATED_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const CHART_DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const CHART_FULL_DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const CHART_RANGES = [14, 30, 90];
const UNASSIGNED_CITY_KEY = '__unassigned__';

function formatMetric(value, metric) {
  if (value === null) return '—';
  const formatter = metric.decimals === 2 ? TWO_DECIMAL_FORMAT : NUMBER_FORMAT;
  return [formatter.format(value), metric.unit].filter(Boolean).join(' ');
}

function groupLotsByCity(lots) {
  const groups = new Map();

  for (const lot of lots) {
    const rawCity = String(lot.city ?? '').trim().replace(/\s+/g, ' ');
    const isUnassigned = !rawCity;
    const key = isUnassigned ? UNASSIGNED_CITY_KEY : `city:${rawCity.toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        name: isUnassigned ? 'Unassigned' : rawCity,
        isUnassigned,
        lots: [],
      });
    } else if (!isUnassigned) {
      const existing = groups.get(key);
      if (existing.name === existing.name.toLocaleUpperCase('en-PH') && rawCity !== rawCity.toLocaleUpperCase('en-PH')) {
        existing.name = rawCity;
      }
    }
    groups.get(key).lots.push(lot);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      lotCount: group.lots.length,
      area: summarizeKnownHarvestArea(group.lots),
    }))
    .sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      return (b.area.totalHa - a.area.totalHa) || (b.lotCount - a.lotCount) || a.name.localeCompare(b.name);
    });
}

function buildDonutArcPath(cx, cy, r, startTurn, endTurn) {
  const span = Math.max(0, endTurn - startTurn);
  if (span <= 0) return '';
  if (span >= 0.999) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx} ${cy + r} A ${r} ${r} 0 1 1 ${cx} ${cy - r}`;
  }
  const startAngle = startTurn * Math.PI * 2 - Math.PI / 2;
  const endAngle = endTurn * Math.PI * 2 - Math.PI / 2;
  const x0 = cx + r * Math.cos(startAngle);
  const y0 = cy + r * Math.sin(startAngle);
  const x1 = cx + r * Math.cos(endAngle);
  const y1 = cy + r * Math.sin(endAngle);
  const largeArc = span > 0.5 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${largeArc} 1 ${x1} ${y1}`;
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

function HarvestChartPlot({ id, title, subtitle, days, series, field, unit, weekly, today, state, range, cityName, onClearCity, onRetry }) {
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
                <strong>{hasError ? 'Chart unavailable' : `No harvest logged${cityName ? ` in ${cityName}` : ''} in the last ${range} days`}</strong>
                {!hasError && <span>{range < CHART_RANGES.at(-1)
                  ? (cityName ? 'Try a longer date range or clear the city filter.' : 'Try a longer date range.')
                  : (cityName ? 'No logged values for this city in the selected window.' : 'No logged values match these filters.')}</span>}
                {!hasError && cityName && onClearCity && (
                  <button type="button" className={CONTROL + ' planter-analytics-retry text-xs font-semibold'} onClick={onClearCity}>
                    Clear city filter
                  </button>
                )}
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
      <legend className="sr-only">Date range for logged harvest chart</legend>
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

function LoggedHarvestChart({ title, series: days, field, unit, range, state, today, controls, cityName, onClearCity, onRetry }) {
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
  const plotKey = [field, range, weekly, cityName || 'all', days[0]?.time, days.at(-1)?.time].join(':');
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
        subtitle={subtitle} weekly={weekly} today={today} state={state} range={range}
        cityName={cityName} onClearCity={onClearCity} onRetry={onRetry} />
    </section>
  );
}

function HarvestedAreaCard({ area, percentLabel, state, onRetry, emptyMessage }) {
  const {
    totalHa, cutHa, remainingHa, percent, startedPercent, partlyCutRemainingHa, noCutRemainingHa, noCutPercent,
  } = area;
  const donutFrameRef = useRef(null);
  const [activeKey, setActiveKey] = useState(null);
  const [tooltipPos, setTooltipPos] = useState(null);
  const hasKnownArea = state === 'ready' && totalHa > 0;
  const areaLabel = value => hasKnownArea ? TWO_DECIMAL_FORMAT.format(value) + ' ha' : '—';
  const shareLabel = value => NUMBER_FORMAT.format(Number(value.toFixed(1))) + '%';
  const segments = [
    { key: 'cut', label: 'Cut', area: cutHa, share: percent, offset: 0, color: 'var(--analytics-status-cut)' },
    { key: 'partly', label: 'Uncut · partly cut', area: partlyCutRemainingHa, share: startedPercent, offset: percent, color: 'var(--analytics-status-partly-cut)' },
    { key: 'uncut', label: 'Uncut · no cut logged', area: noCutRemainingHa, share: noCutPercent, offset: percent + startedPercent, color: 'var(--analytics-status-no-cut)' },
  ];
  const visibleSegments = hasKnownArea ? segments.filter(segment => segment.share > 0) : [];
  const gap = visibleSegments.length > 1 ? Math.min(0.65, ...visibleSegments.map(segment => segment.share / 2)) : 0;
  const areaStateLabel = state === 'loading' || state === 'pending' ? 'Loading…' : state === 'error' ? 'Area unavailable' : 'No field area';
  const donutSummary = hasKnownArea
    ? 'Harvested area: ' + percentLabel + ' harvested. ' + segments.map(segment => segment.label + ': ' + areaLabel(segment.area)).join('. ') + '. Remaining: ' + areaLabel(remainingHa) + '.'
    : 'Harvested area: ' + areaStateLabel + '.';
  const activeSegment = hasKnownArea ? segments.find(segment => segment.key === activeKey) ?? null : null;

  const positionTooltipFromMidpoint = (segment) => {
    const frame = donutFrameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const midTurn = (segment.offset + segment.share / 2) / 100;
    const midAngle = midTurn * Math.PI * 2 - Math.PI / 2;
    const normX = (58 + 48 * Math.cos(midAngle) - 3) / 110;
    const normY = (58 + 48 * Math.sin(midAngle) - 3) / 110;
    const rawX = rect.width * (0.2 + 0.6 * normX);
    const rawY = rect.height * (0.18 + 0.64 * normY);
    const halfGuard = Math.min(76, rect.width / 2 - 4);
    setTooltipPos({
      x: Math.max(halfGuard, Math.min(rect.width - halfGuard, rawX)),
      y: rawY,
      below: rawY < 56,
    });
  };

  const positionTooltipFromPointer = (event, segment) => {
    const frame = donutFrameRef.current;
    setActiveKey(segment.key);
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const rawX = event.clientX - rect.left;
    const rawY = event.clientY - rect.top;
    const halfGuard = Math.min(76, rect.width / 2 - 4);
    setTooltipPos({
      x: Math.max(halfGuard, Math.min(rect.width - halfGuard, rawX)),
      y: rawY,
      below: rawY < 56,
    });
  };

  const clearActive = () => {
    setActiveKey(null);
    setTooltipPos(null);
  };

  return (
    <section className={ANALYSIS_CARD + ' planter-analytics-area'} aria-labelledby="analytics-harvest-area" onPointerLeave={clearActive}>
      <h3 id="analytics-harvest-area" className="planter-analytics-card-title">Harvested area</h3>
      <div className="planter-analytics-area-content my-auto grid grid-cols-1 gap-4">
        <div ref={donutFrameRef} className="planter-analytics-donut-frame relative grid min-w-0 place-items-center">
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
                <svg viewBox="3 3 110 110" role="img" aria-label={donutSummary}>
                  {!visibleSegments.length && <circle cx="58" cy="58" r="48" fill="none" stroke="var(--analytics-track)" strokeWidth="10" />}
                  {visibleSegments.map(segment => {
                    const startTurn = (segment.offset + gap / 2) / 100;
                    const endTurn = (segment.offset + segment.share - gap / 2) / 100;
                    const pathD = buildDonutArcPath(58, 58, 48, startTurn, endTurn);
                    const isActive = activeSegment?.key === segment.key;
                    const isDimmed = Boolean(activeSegment && !isActive);
                    return (
                      <g key={segment.key} className="planter-analytics-donut-segment"
                        data-active={isActive || undefined}
                        data-dimmed={isDimmed || undefined}
                        tabIndex={0}
                        role="button"
                        aria-label={`${segment.label}: ${areaLabel(segment.area)}, ${shareLabel(segment.share)}`}
                        onPointerEnter={event => positionTooltipFromPointer(event, segment)}
                        onPointerMove={event => positionTooltipFromPointer(event, segment)}
                        onClick={event => positionTooltipFromPointer(event, segment)}
                        onFocus={() => {
                          setActiveKey(segment.key);
                          positionTooltipFromMidpoint(segment);
                        }}
                        onBlur={clearActive}>
                        <path d={pathD} fill="none" stroke={segment.color}
                          strokeWidth={isActive ? 12 : 10}
                          className="planter-analytics-donut-arc" />
                        <path d={pathD} fill="none" stroke="transparent" strokeWidth="18" />
                      </g>
                    );
                  })}
                </svg>
                <div className="planter-analytics-donut-center pointer-events-none text-center" aria-hidden="true">
                  <span className="planter-analytics-percentage font-semibold leading-tight">{percentLabel}</span>
                  <span className="text-xs leading-tight planter-analytics-muted">{hasKnownArea ? 'Harvested' : areaStateLabel}</span>
                </div>
              </>
            )}
          </div>
          {activeSegment && tooltipPos && (
            <div role="tooltip" className="planter-analytics-donut-tooltip tabular-nums"
              style={{
                left: `${tooltipPos.x}px`,
                top: `${tooltipPos.below ? tooltipPos.y + 14 : tooltipPos.y - 10}px`,
                transform: tooltipPos.below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
              }}>
              <span className="flex items-center gap-1.5 font-medium">
                <span aria-hidden="true" className="planter-analytics-legend-mark shrink-0" style={{ background: activeSegment.color }} />
                <span>{activeSegment.label}</span>
              </span>
              <span className="planter-analytics-donut-tooltip-values">
                <strong>{areaLabel(activeSegment.area)}</strong>
                <span className="planter-analytics-muted">· {shareLabel(activeSegment.share)}</span>
              </span>
            </div>
          )}
        </div>
        {hasKnownArea ? (
          <dl className="planter-analytics-area-legend text-xs">
            {segments.map(segment => {
              const isActive = activeSegment?.key === segment.key;
              return (
                <div key={segment.key}
                  data-active={isActive || undefined}
                  onPointerEnter={() => {
                    setActiveKey(segment.key);
                    positionTooltipFromMidpoint(segment);
                  }}
                  onPointerLeave={clearActive}>
                  <dt className="flex items-baseline planter-analytics-muted">
                    <span aria-hidden="true" className="planter-analytics-legend-mark shrink-0" style={{ background: segment.color }} />
                    {segment.label}
                  </dt>
                  <dd className="tabular-nums">{areaLabel(segment.area)}</dd>
                </div>
              );
            })}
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
  );
}

function MunicipalityAreaCard({
  cities,
  districtTotalHa,
  selectedCityKey,
  onToggleCity,
  onClearCity,
  state,
  onRetry,
  emptyMessage,
}) {
  const districtTotalLabel = state === 'ready'
    ? `DISTRICT TOTAL: ${TWO_DECIMAL_FORMAT.format(districtTotalHa)} ha`
    : 'DISTRICT TOTAL: — ha';

  return (
    <section className={ANALYSIS_CARD + ' planter-analytics-cities'} aria-labelledby="analytics-cities-title">
      <header className="planter-analytics-cities-header grid gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="analytics-cities-title" className="planter-analytics-card-title">Area summary per municipality / city</h3>
          <div className="flex items-center gap-2 tabular-nums">
            {selectedCityKey && (
              <button type="button" onClick={onClearCity}
                className={'planter-analytics-city-clear-inline ' + FOCUS}>
                Clear
              </button>
            )}
            {state === 'loading' ? (
              <Skeleton className="h-3.5 w-36" rounded="full" />
            ) : (
              <span className="planter-analytics-cities-total text-xs font-semibold uppercase tracking-wide planter-analytics-muted">
                {districtTotalLabel}
              </span>
            )}
          </div>
        </div>
        <p className="text-xs planter-analytics-muted">Total lots, known hectares, and harvest progress by city.</p>
      </header>
      <div tabIndex={0} role="region" aria-label="Area summary per municipality or city"
        className={'planter-analytics-city-scroll ' + FOCUS}>
        {state === 'loading' ? (
          <div className="planter-analytics-city-grid" role="status" aria-label="Loading municipality area summary">
            <span className="sr-only">Loading municipality area summary…</span>
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="planter-analytics-city-card planter-analytics-city-card-skeleton" aria-hidden="true">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3.5 w-24" />
                </div>
                <div className="flex items-center gap-2">
                  <Skeleton className="h-2.5 w-16" rounded="full" />
                  <Skeleton className="h-2.5 w-20" rounded="full" />
                  <Skeleton className="h-2.5 w-16" rounded="full" />
                </div>
                <Skeleton className="h-1.5 w-full" rounded="full" />
              </div>
            ))}
          </div>
        ) : state === 'ready' && cities.length > 0 ? (
          <div className="planter-analytics-city-grid">
            {cities.map((item) => {
              const isSelected = selectedCityKey === item.key;
              const cutWidth = Math.min(100, Math.max(0, item.area.percent));
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onToggleCity(item.key)}
                  className={'planter-analytics-city-card text-left ' + FOCUS}
                  data-selected={isSelected || undefined}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <span className="planter-analytics-city-name min-w-0 truncate font-semibold" title={item.name}>
                      {item.name}
                    </span>
                    <span className="shrink-0 text-xs sm:text-[0.8125rem] tabular-nums">
                      <strong className="font-bold">{TWO_DECIMAL_FORMAT.format(item.area.totalHa)} ha</strong>{' '}
                      <span className="text-xs font-normal planter-analytics-muted">
                        ({NUMBER_FORMAT.format(item.lotCount)} {item.lotCount === 1 ? 'lot' : 'lots'})
                      </span>
                    </span>
                  </div>
                  <div className="planter-analytics-city-legend tabular-nums">
                    <span className="planter-analytics-city-stat">
                      <i aria-hidden="true" style={{ background: 'var(--analytics-status-cut)' }} />
                      <span>Cut: <strong>{TWO_DECIMAL_FORMAT.format(item.area.cutHa)} ha</strong></span>
                    </span>
                    <span aria-hidden="true" className="planter-analytics-muted">·</span>
                    <span className="planter-analytics-city-stat">
                      <i aria-hidden="true" style={{ background: 'var(--analytics-status-partly-cut)' }} />
                      <span>Partly cut: <strong>{TWO_DECIMAL_FORMAT.format(item.area.partlyCutRemainingHa)} ha</strong></span>
                    </span>
                    <span aria-hidden="true" className="planter-analytics-muted">·</span>
                    <span className="planter-analytics-city-stat">
                      <i aria-hidden="true" style={{ background: 'var(--analytics-status-no-cut)' }} />
                      <span>Uncut: <strong>{TWO_DECIMAL_FORMAT.format(item.area.noCutRemainingHa)} ha</strong></span>
                    </span>
                  </div>
                  <div aria-hidden="true" className="planter-analytics-city-progress planter-analytics-track">
                    <div className="planter-analytics-city-progress-fill" style={{ width: `${cutWidth}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <CardState state={state} label="municipality area summary" onRetry={onRetry}>
            {emptyMessage}
          </CardState>
        )}
      </div>
    </section>
  );
}

export default React.memo(function PlanterAnalytics({
  lots: scopedLots,
  city,
  association,
  hasTableSearchOrStatus = false,
  isLoading,
  loadError,
  chartLoadError,
  onRetry,
  onRefresh,
  scrollContainerRef,
  preserveMobileScroll = false,
  liveStatus = 'offline',
  onRetryLive,
}) {
  const [chartRange, setChartRange] = useState(90);
  const [chartMetric, setChartMetric] = useState('hectares');
  const [selectedCityKey, setSelectedCityKey] = useState(null);
  const internalPageScrollRef = useRef(null);
  const pageScrollRef = scrollContainerRef || internalPageScrollRef;
  const lastSettledLots = useRef(scopedLots);
  const warnedAreaMismatchRef = useRef(false);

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

  const displayedLots = isLoading && scopedLots.length === 0 ? lastSettledLots.current : scopedLots;
  const harvestDay = getHarvestDay();
  const districtArea = useMemo(() => summarizeKnownHarvestArea(displayedLots), [displayedLots]);
  const districtPercentLabel = districtArea.totalHa > 0
    ? `${NUMBER_FORMAT.format(Number(districtArea.percent.toFixed(1)))}%`
    : '—';
  const totals = useMemo(() => summarizeTableLotProduction(displayedLots), [displayedLots]);
  const citySummaries = useMemo(() => groupLotsByCity(displayedLots), [displayedLots]);
  const activeCity = useMemo(
    () => (selectedCityKey ? citySummaries.find((item) => item.key === selectedCityKey) ?? null : null),
    [citySummaries, selectedCityKey]
  );

  const hasLots = displayedLots.length > 0;
  const hasActiveFilters = Boolean(city || association || hasTableSearchOrStatus);
  const emptyLotsText = hasActiveFilters ? 'No planter lots match these filters.' : 'No lots yet';
  const hasLoadError = Boolean(loadError || chartLoadError);
  const retry = onRetry ?? onRefresh;
  const isInitialLoading = isLoading && !hasLots && !hasLoadError;
  const showSkeleton = useDelayedSkeleton(isInitialLoading);
  const state = showSkeleton ? 'loading' : hasLots ? 'ready' : hasLoadError ? 'error' : isInitialLoading ? 'pending' : 'empty';
  const chartState = hasLoadError ? 'error' : showSkeleton ? 'loading' : isInitialLoading ? 'pending' : 'ready';

  useEffect(() => {
    if (state === 'ready' && selectedCityKey && !activeCity) {
      setSelectedCityKey(null);
    }
  }, [state, selectedCityKey, activeCity]);

  useEffect(() => {
    if (!import.meta.env?.DEV || state !== 'ready' || warnedAreaMismatchRef.current) return;
    const donutLegendTotal = districtArea.cutHa + districtArea.partlyCutRemainingHa + districtArea.noCutRemainingHa;
    const citySumTotal = citySummaries.reduce((sum, item) => sum + item.area.totalHa, 0);
    if (Math.abs(donutLegendTotal - districtArea.totalHa) > 0.01 || Math.abs(citySumTotal - districtArea.totalHa) > 0.01) {
      warnedAreaMismatchRef.current = true;
      console.warn('[PlanterAnalytics] Harvest area totals differ:', {
        donutLegendTotal,
        knownHectares: districtArea.totalHa,
        cityCardsSum: citySumTotal,
      });
    }
  }, [state, districtArea, citySummaries]);

  const scopedChartLots = activeCity ? activeCity.lots : displayedLots;
  const activeArea = activeCity ? activeCity.area : districtArea;
  const activePercentLabel = activeArea.totalHa > 0
    ? `${NUMBER_FORMAT.format(Number(activeArea.percent.toFixed(1)))}%`
    : '—';
  const loggedDays = useMemo(
    () => withChartLogCounts(groupLoggedHarvestDays(scopedChartLots, chartRange, new Date(harvestDay)), scopedChartLots),
    [scopedChartLots, chartRange, harvestDay]
  );

  const rangeEnd = Date.parse(harvestDay);
  const rangeLabel = Number.isFinite(rangeEnd)
    ? RANGE_DATE_FORMAT.format(rangeEnd - (chartRange - 1) * 86400000) + ' – ' + RANGE_DATE_FORMAT.format(rangeEnd)
    : '';

  const districtHaValue = !hasLots ? '—' : formatMetric(districtArea.totalHa || null, { decimals: 2 });
  const districtTonsValue = !hasLots ? '—' : formatMetric(totals.totalTons, { decimals: 2 });
  const districtSummaryText = `DISTRICT TOTAL: ${districtHaValue} HA · ${districtPercentLabel} harvested · ${districtTonsValue === '—' ? '—' : `${districtTonsValue} MT`} net cane`;

  const toggleCityFilter = (cityKey) => {
    setSelectedCityKey((current) => (current === cityKey ? null : cityKey));
  };
  const clearCityFilter = () => setSelectedCityKey(null);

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
          <div className="planter-analytics-data" data-refreshing={isLoading && hasLots ? '' : undefined} aria-busy={isLoading}>
            <header className="planter-analytics-overview-header flex min-w-0 flex-wrap items-end justify-between gap-3 pb-1">
              <div className="planter-analytics-overview-heading grid min-w-0 gap-0.5">
                <h2 id="analytics-overview-title" className="planter-analytics-display">Harvest overview</h2>
                {state === 'loading' ? (
                  <div className="planter-analytics-district-summary" role="status" aria-label="Loading district summary">
                    <span className="sr-only">Loading district summary…</span>
                    <Skeleton className="h-3.5 w-80 max-w-full" rounded="full" />
                  </div>
                ) : state === 'pending' ? (
                  <div className="planter-analytics-district-summary" role="status">
                    <span className="sr-only">Loading district summary…</span>
                  </div>
                ) : state === 'error' ? (
                  <div className="planter-analytics-district-summary flex flex-wrap items-center gap-2 text-xs" role="alert">
                    <span className="planter-analytics-muted">Couldn’t load harvest summary.</span>
                    {retry && <RetryButton onRetry={retry} />}
                  </div>
                ) : state === 'empty' ? (
                  <p className="planter-analytics-district-summary text-xs planter-analytics-muted">
                    {emptyLotsText}
                  </p>
                ) : (
                  <p className="planter-analytics-district-summary text-xs font-medium planter-analytics-muted tabular-nums">
                    {districtSummaryText}
                  </p>
                )}
              </div>
              <div className="planter-analytics-overview-actions flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
                {activeCity && (
                  <button
                    type="button"
                    onClick={clearCityFilter}
                    className={'planter-analytics-city-chip ' + FOCUS}
                    aria-label={`Clear ${activeCity.name} city filter`}
                    title={`Filtered to ${activeCity.name} — click to clear`}
                  >
                    <span aria-hidden="true" className="planter-analytics-city-chip-dot" />
                    <span className="max-w-[10rem] truncate font-semibold">{activeCity.name}</span>
                    <span className="planter-analytics-city-chip-clear">
                      Clear
                      <X className="size-3.5 shrink-0" aria-hidden="true" />
                    </span>
                  </button>
                )}
                <div className="ml-auto flex items-center gap-2.5 sm:ml-0">
                  <LiveStatusPill status={liveStatus} onRetry={onRetryLive || onRetry} />
                  <p className="planter-analytics-range-meta grid text-right text-xs leading-tight tabular-nums">
                    {rangeLabel && <span className="font-semibold">{rangeLabel}</span>}
                    {updatedAt && <span className="planter-analytics-muted">Updated {UPDATED_TIME_FORMAT.format(updatedAt)}</span>}
                  </p>
                </div>
                <HarvestChartRange range={chartRange} onRangeChange={setChartRange} disabled={chartState !== 'ready'} />
              </div>
            </header>
            <section className="planter-analytics-overview grid min-w-0 gap-4" aria-labelledby="analytics-overview-title">
              <div className="planter-analytics-harvest-grid">
                <HarvestedAreaCard
                  area={activeArea}
                  percentLabel={activePercentLabel}
                  state={state}
                  onRetry={retry}
                  emptyMessage={!hasActiveFilters ? 'No lots yet' : emptyLotsText}
                />
                <LoggedHarvestChart
                  title={chartMetric === 'hectares' ? 'Logged hectares' : 'Logged net cane'}
                  series={loggedDays}
                  field={chartMetric}
                  unit={chartMetric === 'hectares' ? 'ha' : 'MT'}
                  range={chartRange}
                  state={chartState}
                  today={Date.parse(harvestDay)}
                  cityName={activeCity?.name || ''}
                  onClearCity={activeCity ? clearCityFilter : undefined}
                  onRetry={retry}
                  controls={(
                    <div className="planter-analytics-range planter-analytics-metric-toggle" role="group" aria-label="Chart metric">
                      <button type="button" className={FOCUS} aria-pressed={chartMetric === 'hectares'} onClick={() => setChartMetric('hectares')}>Hectares</button>
                      <button type="button" className={FOCUS} aria-pressed={chartMetric === 'tons'} onClick={() => setChartMetric('tons')}>Net cane</button>
                    </div>
                  )}
                />
                <MunicipalityAreaCard
                  cities={citySummaries}
                  districtTotalHa={districtArea.totalHa}
                  selectedCityKey={activeCity?.key || null}
                  onToggleCity={toggleCityFilter}
                  onClearCity={clearCityFilter}
                  state={state}
                  onRetry={retry}
                  emptyMessage={emptyLotsText}
                />
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
});
