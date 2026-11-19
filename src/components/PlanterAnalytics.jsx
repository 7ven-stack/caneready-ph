import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3, ChevronDown, ChevronRight, Layers, Scale, Search } from 'lucide-react';
import { formatHarvestDateReadable, getHarvestSeasonPacing, getHarvestWeeklyTrends, getTableLotProduction, summarizeTableLotProduction } from '../utils/caneCalculations';
import AnalyticsSelect from './AnalyticsSelect';
import './PlanterAnalytics.css';

const METRICS = [
  { key: 'totalHa', label: 'Total hectares', unit: 'ha', decimals: 2, icon: Layers, color: 'bg-emerald-600 dark:bg-emerald-400' },
  { key: 'totalTons', label: 'Cane net tons', unit: 'MT', decimals: 2, icon: Scale, color: 'bg-sky-600 dark:bg-sky-400' },
  { key: 'lkgTc', label: 'LKG/TC', decimals: 3, icon: BarChart3, color: 'bg-violet-600 dark:bg-violet-400' },
];
const METRIC_OPTIONS = METRICS.map(({ key, label }) => ({ value: key, label }));
const SORT_OPTIONS = [{ value: 'name', label: 'Name A–Z' }, ...METRIC_OPTIONS];
const DIRECTORY_PAGE_SIZE = 12;
const PANEL = 'min-w-0 rounded-xl border border-black/5 bg-white dark:border-white/10 dark:bg-slate-900';
const CONTROL = 'min-h-11 rounded-full border border-stone-200 bg-white px-3 text-sm text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-h-9 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600';
const DIRECTORY_GRID = 'items-center gap-x-3 px-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]';
const NUMBER_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 });
const TWO_DECIMAL_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const TREND_FORMAT = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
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
  if (value == null && metric.key !== 'totalHa') {
    return <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">Pending</span>;
  }
  return formatMetric(value, metric);
}

function comparePlanters(a, b, metric) {
  const byName = () => a.planter.localeCompare(b.planter);
  return metric === 'name' ? byName() : ((b[metric] ?? -1) - (a[metric] ?? -1)) || byName();
}

function RankingBars({ items, metric }) {
  const leader = items[0].value;
  return (
    <ol className="grid gap-2.5 border-t border-dashed border-stone-200 pt-3 dark:border-slate-800">
      {items.map(({ name, value, key }, index) => (
        <li key={key ?? name}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="min-w-0 break-words font-medium text-slate-700 dark:text-slate-200">
              <span aria-hidden="true" className="mr-2 inline-block min-w-3 tabular-nums text-slate-500 dark:text-slate-400">{index + 1}</span>
              {name}
            </span>
            <strong className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-white">{formatMetric(value, metric)}</strong>
          </div>
          <div aria-hidden="true" className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
            <div className={metric.color + ' h-full rounded-full'} style={{ width: `${leader > 0 ? 100 * value / leader : 0}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function WeeklyTrend({ change }) {
  const TrendIcon = change < 0 ? ArrowDown : ArrowUp;
  const color = change > 0 ? 'text-emerald-700 dark:text-emerald-300'
    : change < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400';
  return (
    <span title="Last 7 completed days vs. the previous 7 days, from harvest logs" className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap tabular-nums ${color}`}>
      {change !== null && change !== 0 && <TrendIcon className="h-3.5 w-3.5" aria-hidden="true" />}
      {change === null ? 'No trend yet' : `${TREND_FORMAT.format(change)}% wk/wk`}
    </span>
  );
}

function HarvestAreaChart({ totalHa, cutHa }) {
  const percent = totalHa > 0 ? Math.min(100, (100 * cutHa) / totalHa) : 0;
  const remainingHa = Math.max(0, totalHa - cutHa);
  const { dailyHa, completionDay } = getHarvestSeasonPacing(cutHa, remainingHa);

  return (
    <section className={PANEL + ' planter-analytics-area p-4 lg:!min-h-[14rem]'} aria-labelledby="analytics-harvest-area">
      <h2 id="analytics-harvest-area" className="shrink-0 text-sm font-semibold text-slate-900 dark:text-white">Harvested area</h2>
      {totalHa > 0 ? (
        <div className="planter-analytics-area-body mt-3 flex flex-wrap items-center gap-x-4 gap-y-3 sm:gap-x-6">
          <div
            className="planter-analytics-donut grid shrink-0 place-items-center rounded-full [--cut:#059669] [--remaining:#e7e5e4] dark:[--cut:#34d399] dark:[--remaining:#334155]"
            style={{ background: `conic-gradient(var(--cut) ${percent}%, var(--remaining) 0)` }}
          >
            <div className="grid h-full w-full place-content-center rounded-full bg-white text-center dark:bg-slate-900">
              <span className="planter-analytics-percentage font-bold leading-tight tabular-nums text-slate-900 dark:text-white">{NUMBER_FORMAT.format(Number(percent.toFixed(1)))}%</span>
              <span className="text-[11px] leading-tight text-slate-600 dark:text-slate-300">Harvested</span>
            </div>
          </div>
          <dl className="min-w-[8rem] flex-1 space-y-2 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" /> Cut
              </dt>
              <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">{TWO_DECIMAL_FORMAT.format(cutHa)} ha</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-stone-300 dark:bg-slate-500" /> Remaining
              </dt>
              <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">{TWO_DECIMAL_FORMAT.format(remainingHa)} ha</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-2 border-t border-stone-100 pt-2 text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <dt>Known field area</dt>
              <dd className="tabular-nums">{TWO_DECIMAL_FORMAT.format(totalHa)} ha</dd>
            </div>
          </dl>
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">No field area has been recorded for these lots.</p>
      )}
      <div className="mt-3 shrink-0 border-t border-stone-200 pt-3 dark:border-slate-800">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Harvest Season Pacing</h3>
        <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
          <div>
            <dt className="text-xs text-slate-600 dark:text-slate-400">Daily pace</dt>
            <dd className="text-sm font-medium tabular-nums text-slate-800 dark:text-slate-200">{dailyHa === null ? 'No pace yet' : `${TWO_DECIMAL_FORMAT.format(dailyHa)} ha/day`}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-600 dark:text-slate-400">Est. completion</dt>
            <dd className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {completionDay ? formatHarvestDateReadable(completionDay) : totalHa > 0 && remainingHa === 0 ? 'Complete' : 'No estimate yet'}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export default React.memo(function PlanterAnalytics({
  lots: scopedLots,
  cities,
  associations,
  city,
  association,
  onCityChange,
  onAssociationChange,
  hasTableSearchOrStatus,
  isLoading,
  onSelectLot,
}) {
  const [rankMetric, setRankMetric] = useState('totalHa');
  const [sort, setSort] = useState('name');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(DIRECTORY_PAGE_SIZE);
  const [openPlanter, setOpenPlanter] = useState(null);
  const directoryRowsRef = useRef(null);

  useEffect(() => {
    directoryRowsRef.current?.scrollTo(0, 0);
  }, [city, association, query, sort]);

  const groups = useMemo(() => groupLotsByPlanter(scopedLots), [scopedLots]);
  const harvestArea = useMemo(() => {
    let totalHa = 0;
    let cutHa = 0;
    for (const lot of scopedLots) {
      const area = Number(lot.areaHa);
      if (area > 0) {
        totalHa += area;
        cutHa += Math.min(area, Math.max(0, Number(lot.harvestedAreaHa) || 0));
      }
    }
    return { totalHa, cutHa };
  }, [scopedLots]);
  const weeklyTrends = useMemo(() => getHarvestWeeklyTrends(scopedLots), [scopedLots]);
  const totals = useMemo(() => {
    const totals = { totalHa: null, cutHa: 0 };
    for (const group of groups) {
      if (group.totalHa !== null) totals.totalHa = (totals.totalHa ?? 0) + group.totalHa;
      totals.cutHa += group.cutHa;
    }
    return { ...totals, ...summarizeTableLotProduction(scopedLots) };
  }, [groups, scopedLots]);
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
  const notes = {
    totalHa: `${TWO_DECIMAL_FORMAT.format(totals.cutHa)} ha cut across ${scopedLots.length} lots`,
    totalTons: `Sum of net cane from ${totals.lotsWithTons} of ${scopedLots.length} Table lots`,
    lkgTc: totals.lkgTc === null
      ? 'Needs a lot with net tons and LKG/TC'
      : `Weighted across ${TWO_DECIMAL_FORMAT.format(totals.tonsWithLkg)} MT with LKG/TC in Table`,
  };

  return (
    <main className="planter-analytics min-h-0 flex-1 bg-[#e9e9e7] p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4 lg:p-5 dark:bg-slate-950">
      <div className="planter-analytics-workspace mx-auto max-w-[1480px] rounded-[20px] bg-[#f5f5f3] p-3 sm:p-4 dark:bg-slate-900/60">
        <div className="planter-analytics-content flex min-w-0 flex-col gap-3">
          <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-3 px-0.5 pb-1 pt-0.5 sm:px-1">
            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Harvest dashboard</p>
              <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[1.75rem] dark:text-white">Planter analytics</h1>
              {hasTableSearchOrStatus && (
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Table search and status filters apply here.</p>
              )}
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:min-w-[16rem]">
              <div className="min-w-0 text-xs font-medium text-slate-600 dark:text-slate-400">
                City
                <AnalyticsSelect
                  label="City"
                  className="mt-1 w-full"
                  value={city}
                  options={[{ value: '', label: 'All cities' }, ...cities.map((name) => ({ value: name, label: name }))]}
                  onChange={(nextCity) => {
                    onCityChange(nextCity);
                    setLimit(DIRECTORY_PAGE_SIZE);
                  }}
                />
              </div>
              <div className="min-w-0 text-xs font-medium text-slate-600 dark:text-slate-400">
                Association
                <AnalyticsSelect
                  label="Association"
                  className="mt-1 w-full"
                  value={association}
                  options={[{ value: '', label: 'All associations' }, ...associations.map((name) => ({ value: name, label: name }))]}
                  onChange={(nextAssociation) => {
                    onAssociationChange(nextAssociation);
                    setLimit(DIRECTORY_PAGE_SIZE);
                  }}
                />
              </div>
            </div>
          </header>

          {scopedLots.length === 0 ? (
            <p role="status" className={PANEL + ' p-6 text-sm text-slate-600 dark:text-slate-300'}>
              {isLoading ? 'Loading planter lots…' : 'No planter lots match these filters.'}
            </p>
          ) : (
            <>
              <dl className="grid shrink-0 gap-2 sm:grid-cols-3">
                {METRICS.map(({ icon: Icon, ...item }) => (
                  <div key={item.key} className={PANEL + ' px-3.5 py-3 sm:px-4'}>
                    <dt className="flex min-h-[1.625rem] items-center justify-between gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                      {item.label}
                      {item.key === 'totalHa' ? (
                        <span className="rounded-md bg-emerald-50 p-1.5 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      ) : <WeeklyTrend change={weeklyTrends[item.key]} />}
                    </dt>
                    <dd className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-950 tabular-nums dark:text-white">
                      {formatMetric(totals[item.key], item)}
                    </dd>
                    <dd className="mt-1 text-xs text-slate-600 dark:text-slate-400">{notes[item.key]}</dd>
                  </div>
                ))}
              </dl>

              <div className="planter-analytics-panels grid items-start gap-2.5 lg:grid-cols-2">
                <div className="planter-analytics-charts flex min-w-0 flex-col gap-2.5 lg:overflow-y-auto">
                  <div className="grid shrink-0 gap-2.5 sm:grid-cols-2">
                    <section className={PANEL + ' planter-analytics-ranking space-y-3 p-4'} aria-labelledby="planter-ranking-title">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 id="planter-ranking-title" className="text-sm font-semibold text-slate-900 dark:text-white">Top 5 planters</h2>
                        <AnalyticsSelect label="Ranking metric" className="max-w-full" value={rankMetric} options={METRIC_OPTIONS} onChange={setRankMetric} />
                      </div>
                      {ranking.length ? (
                        <RankingBars items={ranking.map((group) => ({ key: group.key, name: group.planter, value: group[rankMetric] }))} metric={metric} />
                      ) : <p className="text-sm text-slate-600 dark:text-slate-400">No figures available for this metric.</p>}
                    </section>
                    <section className={PANEL + ' planter-analytics-ranking space-y-3 p-4'} aria-labelledby="association-ranking-title">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h2 id="association-ranking-title" className="text-sm font-semibold text-slate-900 dark:text-white">Top associations by yield (LKG/TC)</h2>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">Sample data</span>
                      </div>
                      <RankingBars items={ASSOCIATION_SAMPLE} metric={{ ...METRICS[2], color: METRICS[0].color }} />
                    </section>
                  </div>
                  <HarvestAreaChart {...harvestArea} />
                </div>

                <section className={PANEL + ' planter-analytics-directory'} aria-labelledby="planter-directory-title">
                  <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 p-4">
                    <div>
                      <h2 id="planter-directory-title" className="text-sm font-semibold text-slate-900 dark:text-white">Planter directory</h2>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        Showing {Math.min(limit, directory.length)} of {directory.length} matching planters
                      </p>
                    </div>
                    <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
                      <label className="relative min-w-0 flex-1 sm:w-52">
                        <span className="sr-only">Search by planter name</span>
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        <input
                          type="search"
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
                        className="max-w-full"
                        value={sort}
                        options={SORT_OPTIONS}
                        onChange={(nextSort) => {
                          setSort(nextSort);
                          setLimit(DIRECTORY_PAGE_SIZE);
                        }}
                      />
                    </div>
                  </div>

                  <div ref={directoryRowsRef} tabIndex={0} role="region" aria-label="Planter directory rows" className={FOCUS + ' planter-analytics-rows rounded-b-xl'}>
                    {directory.length > 0 && (
                      <div aria-hidden="true" className={DIRECTORY_GRID + ' planter-analytics-columns hidden border-y border-stone-200 bg-stone-50 py-2 text-[11px] font-medium text-slate-600 sm:grid dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300'}>
                        <span>Planter</span>
                        <div className="grid grid-cols-3 gap-2">
                          <span>Hectares</span>
                          <span>Net cane</span>
                          <span>LKG/TC</span>
                        </div>
                      </div>
                    )}
                    {directory.length ? (
                      <ul className="divide-y divide-dashed divide-stone-200 border-t border-stone-100 sm:border-t-0 dark:divide-slate-800 dark:border-slate-800">
                        {directory.slice(0, limit).map((group) => {
                          const isOpen = openPlanter === group.key;
                          return (
                            <li key={group.key} className={isOpen ? 'bg-emerald-50/60 dark:bg-emerald-950/30' : undefined}>
                              <div className={DIRECTORY_GRID + ' grid pb-2.5 sm:py-1' + (isOpen ? '' : ' hover:bg-stone-50/60 dark:hover:bg-slate-800/40')}>
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  onClick={() => setOpenPlanter(isOpen ? null : group.key)}
                                  className={FOCUS + ' -ml-1 flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-md px-1 text-left text-xs'}
                                >
                                  <span className="min-w-0 break-words font-semibold text-slate-900 dark:text-white">
                                    {group.planter}
                                  </span>
                                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                                    {group.lots.length} {group.lots.length === 1 ? 'lot' : 'lots'}
                                    <ChevronDown aria-hidden="true" className={'h-3.5 w-3.5 ' + (isOpen ? 'rotate-180' : '')} />
                                  </span>
                                </button>
                                <dl className="grid grid-cols-3 gap-2">
                                  {METRICS.map((item) => (
                                    <div key={item.key} className="min-w-0">
                                      <dt className="text-[11px] text-slate-600 sm:sr-only dark:text-slate-400">{item.label}</dt>
                                      <dd className="break-words text-xs font-semibold tabular-nums text-slate-900 dark:text-white">{renderDirectoryMetric(group[item.key], item)}</dd>
                                    </div>
                                  ))}
                                </dl>
                              </div>
                              {isOpen && (
                                <ul className="grid gap-2 border-t border-emerald-100 p-3 sm:grid-cols-2 dark:border-emerald-900/50">
                                  {group.lots.map((lot) => {
                                    const { tonsNetCane, lkgTc } = getTableLotProduction(lot);
                                    return (
                                      <li key={lot.id} className={PANEL}>
                                        <button type="button" onClick={() => onSelectLot(lot)} className={FOCUS + ' flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-stone-50 dark:hover:bg-slate-800'}>
                                          <span className="min-w-0 break-words">
                                            <span className="block text-sm font-semibold text-slate-900 dark:text-white">{lot.hacienda || lot.id}</span>
                                            <span className="block text-xs text-slate-600 dark:text-slate-400">{[lot.barangay, lot.city].filter(Boolean).join(', ')}</span>
                                            <span className="mt-1 flex flex-wrap gap-x-2 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                                              <span>Net cane {renderDirectoryMetric(tonsNetCane, METRICS[1])}</span>
                                              <span>LKG/TC {renderDirectoryMetric(lkgTc, METRICS[2])}</span>
                                            </span>
                                          </span>
                                          <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                                            {lot.areaHa > 0 && formatMetric(lot.areaHa, METRICS[0])}
                                            <ChevronRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                                          </span>
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400">No planters match your search.</p>}
                    {limit < directory.length && (
                      <div className="border-t border-slate-100 p-3 text-center dark:border-slate-800">
                        <button type="button" onClick={() => setLimit((current) => current + DIRECTORY_PAGE_SIZE)} className={FOCUS + ' min-h-11 rounded-lg px-4 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950'}>
                          Show more planters
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
})
