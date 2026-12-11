import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Calendar, LoaderCircle, RefreshCw, RotateCcw, Sprout, X } from 'lucide-react';
import { PHONE_MEDIA_QUERY, matchesMediaQuery } from '../utils/viewport.js';
import {
  PLANTING_TO_HARVEST_MONTHS,
  computePlantingFieldAreaHa,
  expectedHarvestDate as computeExpectedHarvestDate,
} from '../utils/plantingCalculations.js';

function formatLocalIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function PlantingFieldRegisterDialog({
  isOpen = false,
  isReadOnly = false,
  projectName = '',
  initialField = null,
  drawnCoordinates = null,
  drawnAreaHa = null,
  planterSuggestions = [],
  varietySuggestions = [],
  onCancel,
  onSave,
}) {
  const isEditMode = Boolean(initialField?.id);
  const todayIso = useMemo(() => formatLocalIsoDate(new Date()), []);
  const tomorrowIso = useMemo(() => {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    return formatLocalIsoDate(next);
  }, []);

  const [planterName, setPlanterName] = useState('');
  const [hacienda, setHacienda] = useState('');
  const [barangay, setBarangay] = useState('');
  const [city, setCity] = useState('');
  const [plantingDate, setPlantingDate] = useState(todayIso);
  const [variety, setVariety] = useState('');
  const [expectedDate, setExpectedDate] = useState(() => computeExpectedHarvestDate(todayIso) || '');
  const [expectedEdited, setExpectedEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [dateError, setDateError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const overlayRef = useRef(null);
  const dialogRef = useRef(null);
  const formRef = useRef(null);
  const planterInputRef = useRef(null);
  const openerRef = useRef(null);

  const titleId = useId();
  const planterListId = useId();
  const varietyListId = useId();

  const computedAreaHa = useMemo(() => {
    if (Number.isFinite(Number(drawnAreaHa)) && Number(drawnAreaHa) > 0) {
      return Number(Number(drawnAreaHa).toFixed(2));
    }
    if (initialField && Number.isFinite(Number(initialField.areaHa)) && Number(initialField.areaHa) > 0) {
      return Number(Number(initialField.areaHa).toFixed(2));
    }
    return computePlantingFieldAreaHa(drawnCoordinates);
  }, [drawnAreaHa, drawnCoordinates, initialField]);

  useEffect(() => {
    if (!isOpen) return undefined;
    openerRef.current = document.activeElement;
    const nowIso = formatLocalIsoDate(new Date());
    if (initialField) {
      const pDate = initialField.plantingDate || nowIso;
      setPlanterName(initialField.planterName || '');
      setHacienda(initialField.hacienda || '');
      setBarangay(initialField.barangay || '');
      setCity(initialField.city || '');
      setPlantingDate(pDate);
      setVariety(initialField.variety || '');
      setExpectedDate(initialField.expectedHarvestDate || computeExpectedHarvestDate(pDate) || '');
      setExpectedEdited(Boolean(initialField.expectedHarvestEdited));
      setNotes(initialField.notes || '');
    } else {
      setPlanterName('');
      setHacienda('');
      setBarangay('');
      setCity('');
      setPlantingDate(nowIso);
      setVariety('');
      setExpectedDate(computeExpectedHarvestDate(nowIso) || '');
      setExpectedEdited(false);
      setNotes('');
    }
    setDateError('');
    setSubmitError('');
    setIsSaving(false);

    const frame = requestAnimationFrame(() => {
      planterInputRef.current?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (openerRef.current?.isConnected && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus({ preventScroll: true });
      }
    };
  }, [isOpen, initialField]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (!isSaving) {
          event.preventDefault();
          onCancel?.();
        }
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onCancel]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !window.visualViewport) return undefined;
    const viewport = window.visualViewport;
    const overlay = overlayRef.current;
    if (!overlay) return undefined;
    let frame = 0;
    let previousHeight = viewport.height;
    const syncViewport = () => {
      cancelAnimationFrame(frame);
      if (
        !(matchesMediaQuery(PHONE_MEDIA_QUERY) || matchesMediaQuery('(pointer: coarse)')) ||
        viewport.scale !== 1
      ) {
        overlay.style.removeProperty('--planting-dialog-height');
        overlay.style.removeProperty('--planting-dialog-top');
        return;
      }
      overlay.style.setProperty('--planting-dialog-height', `${Math.round(viewport.height)}px`);
      overlay.style.setProperty('--planting-dialog-top', `${Math.round(viewport.offsetTop)}px`);
      if (viewport.height < previousHeight || viewport.height < window.innerHeight - 80) {
        frame = requestAnimationFrame(() => {
          const body = formRef.current;
          const active = document.activeElement;
          if (!body?.contains(active)) return;
          const bounds = body.getBoundingClientRect();
          const focus = active.getBoundingClientRect();
          if (focus.bottom > bounds.bottom - 8) body.scrollTop += focus.bottom - bounds.bottom + 8;
          else if (focus.top < bounds.top + 8) body.scrollTop -= bounds.top - focus.top + 8;
        });
      }
      previousHeight = viewport.height;
    };
    syncViewport();
    viewport.addEventListener('resize', syncViewport);
    viewport.addEventListener('scroll', syncViewport);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', syncViewport);
      viewport.removeEventListener('scroll', syncViewport);
      overlay.style.removeProperty('--planting-dialog-height');
      overlay.style.removeProperty('--planting-dialog-top');
    };
  }, [isOpen]);

  if (!isOpen || isReadOnly) return null;

  const handlePlantingDateChange = (nextDate) => {
    setPlantingDate(nextDate);
    if (dateError) setDateError('');
    if (!expectedEdited) {
      setExpectedDate(computeExpectedHarvestDate(nextDate) || '');
    }
  };

  const handleExpectedDateChange = (nextDate) => {
    setExpectedDate(nextDate);
    const autoDate = computeExpectedHarvestDate(plantingDate) || '';
    setExpectedEdited(Boolean(nextDate && nextDate !== autoDate));
  };

  const handleResetExpectedAuto = () => {
    setExpectedDate(computeExpectedHarvestDate(plantingDate) || '');
    setExpectedEdited(false);
  };

  const executeSave = async () => {
    const cleanDate = String(plantingDate || '').trim();
    if (!cleanDate) {
      setDateError('Planting date is required.');
      return;
    }
    if (cleanDate > tomorrowIso) {
      setDateError('Planting date cannot be later than tomorrow.');
      return;
    }

    setDateError('');
    setSubmitError('');
    setIsSaving(true);

    try {
      const payload = {
        planterName: planterName.trim(),
        hacienda: hacienda.trim(),
        barangay: barangay.trim(),
        city: city.trim(),
        plantingDate: cleanDate,
        variety: variety.trim(),
        expectedHarvestDate: expectedDate || computeExpectedHarvestDate(cleanDate),
        expectedHarvestEdited: expectedEdited,
        notes: notes.trim(),
        ...(!isEditMode
          ? {
              coordinates: drawnCoordinates,
              areaHa: computedAreaHa,
            }
          : {}),
      };
      const result = await onSave?.(payload);

      if (!result?.ok) {
        setSubmitError(result?.error || 'Could not save planting field. Please try again.');
        setIsSaving(false);
        return;
      }

      setIsSaving(false);
    } catch (err) {
      setSubmitError(err?.message || 'Could not save planting field. Please try again.');
      setIsSaving(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!isSaving) void executeSave();
  };

  const inputClass =
    'w-full min-h-10 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] px-3 text-sm text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-60';

  const content = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[1550] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-xs phone:bottom-auto phone:top-[var(--planting-dialog-top,0px)] phone:h-[var(--planting-dialog-height,100dvh)]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onCancel?.();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg max-h-[92dvh] phone:max-h-[calc(var(--planting-dialog-height,100dvh)-1.5rem)] flex flex-col rounded-2xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--cr-border)] px-4 py-3.5 sm:px-5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300">
              <Sprout className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-sm sm:text-base font-bold leading-tight">
                {isEditMode ? 'Edit Planting Field' : 'Register Planting Field'}
              </h2>
              <p className="truncate text-[11px] text-[var(--harvest-muted)]">
                {projectName ? `${projectName} · ` : ''}
                <span className="font-semibold tabular-nums">{computedAreaHa.toFixed(2)} ha</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            aria-label={isEditMode ? 'Close edit dialog' : 'Cancel and discard drawing'}
            onClick={() => onCancel?.()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {/* Read-only polygon area summary */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/75 px-3.5 py-2.5 text-xs">
            <span className="font-medium text-[var(--harvest-muted)]">Plotted field area</span>
            <span className="font-bold text-sm tabular-nums text-[var(--harvest-ink)]">
              {computedAreaHa.toFixed(2)} ha
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
                Planter name
              </label>
              <input
                ref={planterInputRef}
                type="text"
                list={planterListId}
                maxLength={120}
                disabled={isSaving}
                value={planterName}
                onChange={(e) => setPlanterName(e.target.value)}
                placeholder="Start typing or enter new…"
                className={inputClass}
              />
              <datalist id={planterListId}>
                {planterSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
                Hacienda
              </label>
              <input
                type="text"
                maxLength={120}
                disabled={isSaving}
                value={hacienda}
                onChange={(e) => setHacienda(e.target.value)}
                placeholder="e.g. Hda. San Antonio"
                className={inputClass}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
                Barangay
              </label>
              <input
                type="text"
                maxLength={120}
                disabled={isSaving}
                value={barangay}
                onChange={(e) => setBarangay(e.target.value)}
                placeholder="Barangay"
                className={inputClass}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
                City / Municipality
              </label>
              <input
                type="text"
                maxLength={120}
                disabled={isSaving}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Silay City"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
                Planting date <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <input
                type="date"
                required
                max={tomorrowIso}
                disabled={isSaving}
                value={plantingDate}
                onChange={(e) => handlePlantingDateChange(e.target.value)}
                aria-invalid={Boolean(dateError)}
                className={
                  inputClass +
                  (dateError ? ' border-rose-500 dark:border-rose-400' : '')
                }
              />
              {dateError && (
                <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                  {dateError}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
                Cane variety
              </label>
              <input
                type="text"
                list={varietyListId}
                maxLength={80}
                disabled={isSaving}
                value={variety}
                onChange={(e) => setVariety(e.target.value)}
                placeholder="e.g. VMC 84-524"
                className={inputClass}
              />
              <datalist id={varietyListId}>
                {varietySuggestions.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex min-h-5 items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--harvest-ink)]">
                <Calendar className="h-3.5 w-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                <span>Expected harvest date</span>
                <span
                  className={
                    'rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ' +
                    (expectedEdited
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                      : 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200')
                  }
                >
                  {expectedEdited ? 'edited' : 'auto'}
                </span>
              </label>
              {expectedEdited && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleResetExpectedAuto}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--harvest-teal)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset (+{PLANTING_TO_HARVEST_MONTHS} mo)</span>
                </button>
              )}
            </div>
            <input
              type="date"
              disabled={isSaving}
              value={expectedDate}
              onChange={(e) => handleExpectedDateChange(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[var(--harvest-ink)]">
              Notes <span className="font-normal text-[var(--harvest-muted)]">(optional)</span>
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              disabled={isSaving}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Seedpiece source, soil prep, irrigation notes…"
              className="w-full rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] px-3 py-2 text-sm text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-60 resize-none"
            />
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-800 dark:text-rose-200"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{submitError}</span>
              </span>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void executeSave()}
                className="inline-flex min-h-7 items-center gap-1 rounded-md border border-rose-300 dark:border-rose-700 bg-[var(--harvest-surface)] px-2.5 py-1 font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => onCancel?.()}
              className="min-h-10 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-4 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-60 cursor-pointer"
            >
              {isSaving && (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              )}
              <span>
                {isSaving
                  ? 'Saving field…'
                  : isEditMode
                    ? 'Save Changes'
                    : 'Save Planting Field'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

