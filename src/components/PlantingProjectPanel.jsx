import React from 'react';
import { Map } from 'lucide-react';
import { sumParcelAreaHa } from '../utils/caneCalculations.js';
import { PLANTING_AGE_BANDS } from '../utils/plantingCalculations.js';

const buttonClass =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3 text-sm font-semibold hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]';

export default function PlantingProjectPanel({
  project, fields, viewMode, isLoading, loadError, onRetry, onOpenMap,
}) {
  const isAnalytics = viewMode === 'analytics';
  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-[var(--harvest-canvas)] text-[var(--harvest-ink)]">
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-xl font-bold">{project.name}</h1>
            {project.description && (
              <p className="mt-1 break-words text-sm text-[var(--harvest-muted)]">{project.description}</p>
            )}
          </div>
          <button type="button" className={buttonClass} onClick={onOpenMap}>
            <Map className="size-4" aria-hidden="true" />
            Open planting map
          </button>
        </header>

        <section className="harvest-table-card p-4 sm:p-5" aria-labelledby="planting-view-title" aria-busy={isLoading}>
          <h2 id="planting-view-title" className="text-base font-semibold">
            {isAnalytics ? 'Planting analytics' : 'Planting fields'}
          </h2>
          {loadError && (
            <div className="mt-3 flex flex-wrap items-center gap-3" role="alert">
              <p className="text-sm">Couldn’t refresh planting fields. {loadError}</p>
              <button type="button" className={buttonClass} onClick={onRetry}>Retry</button>
            </div>
          )}
          {isLoading && <p className="mt-3 text-sm" role="status">Loading planting fields…</p>}
          {fields.length === 0 && !isLoading && !loadError && (
            <p className="mt-3 text-sm text-[var(--harvest-muted)]">No planting fields yet.</p>
          )}
          {fields.length > 0 && (
            isAnalytics ? <PlantingAnalytics fields={fields} /> : <PlantingFieldTable fields={fields} />
          )}
        </section>
      </div>
    </main>
  );
}

function PlantingFieldTable({ fields }) {
  return (
    <ul className="mt-3 divide-y divide-[var(--cr-border)]">
      {fields.map((field) => {
        const location = [field.hacienda, field.barangay, field.city].filter(Boolean).join(', ');
        return (
          <li key={field.id} className="grid gap-2 py-3 sm:grid-cols-2 sm:items-start">
            <div className="min-w-0 break-words text-sm">
              <p className="font-semibold">{field.planterName || 'Unnamed field'}</p>
              {[location, field.variety].filter(Boolean).join(' · ')}
              {field.notes && <p className="mt-1 text-[var(--harvest-muted)]">{field.notes}</p>}
            </div>
            <dl className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div><dt className="text-[var(--harvest-muted)]">Area</dt><dd>{field.areaHa > 0 ? field.areaHa.toFixed(2) + ' ha' : '—'}</dd></div>
              <div><dt className="text-[var(--harvest-muted)]">Planted</dt><dd>{field.plantingDate || '—'}</dd></div>
              <div><dt className="text-[var(--harvest-muted)]">Expected harvest</dt><dd>{field.expectedHarvestDate || '—'}</dd></div>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}

function PlantingAnalytics({ fields }) {
  const counts = {};
  for (const field of fields) {
    if (field.ageMonths == null) continue;
    counts[field.ageBandKey] = (counts[field.ageBandKey] || 0) + 1;
  }
  const undated = fields.filter((field) => field.ageMonths == null).length;
  return (
    <>
      <dl className="my-4 flex flex-wrap gap-x-10 gap-y-2 text-sm tabular-nums">
        <div><dt className="text-[var(--harvest-muted)]">Fields</dt><dd className="text-xl font-semibold">{fields.length}</dd></div>
        <div><dt className="text-[var(--harvest-muted)]">Total planted area</dt><dd className="text-xl font-semibold">{sumParcelAreaHa(fields).toFixed(2)} ha</dd></div>
      </dl>
      <h3 className="border-t border-[var(--cr-border)] pt-4 text-sm font-semibold">Fields by planting age</h3>
      <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {PLANTING_AGE_BANDS.map(({ key, label, dotClass }) => (
          <div key={key} className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${dotClass}`} aria-hidden="true" />{label}</dt>
            <dd className="font-semibold tabular-nums">{counts[key] || 0}</dd>
          </div>
        ))}
        {undated > 0 && <div className="flex justify-between gap-2"><dt>Unknown planting date</dt><dd>{undated}</dd></div>}
      </dl>
    </>
  );
}
