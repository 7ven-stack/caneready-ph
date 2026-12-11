import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, LoaderCircle, MapPin, RefreshCw, Sprout, X } from 'lucide-react';
import { PHONE_MEDIA_QUERY, matchesMediaQuery } from '../utils/viewport.js';

export default function NewMapProjectDialog({
  isOpen = false,
  mode = 'create',
  initialProject = null,
  existingActiveProjects = [],
  currentMapView = null,
  isReadOnly = false,
  onClose,
  onSubmit,
}) {
  const isRename = mode === 'rename' && Boolean(initialProject);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [useCurrentMapView, setUseCurrentMapView] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const overlayRef = useRef(null);
  const dialogRef = useRef(null);
  const formRef = useRef(null);
  const nameInputRef = useRef(null);
  const openerRef = useRef(null);
  const titleId = useId();
  const nameId = useId();
  const descId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;
    openerRef.current = document.activeElement;
    setName(isRename ? initialProject?.name || '' : '');
    setDescription(isRename ? initialProject?.description || '' : '');
    setUseCurrentMapView(!isRename && Boolean(currentMapView));
    setFieldError('');
    setSubmitError('');
    setIsSaving(false);

    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.focus({ preventScroll: true });
      if (isRename) nameInputRef.current?.select?.();
    });

    return () => {
      cancelAnimationFrame(frame);
      if (openerRef.current?.isConnected && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus({ preventScroll: true });
      }
    };
  }, [isOpen, isRename, initialProject, currentMapView]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (!isSaving) {
          event.preventDefault();
          onClose?.();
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
  }, [isOpen, isSaving, onClose]);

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

  const validateName = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return 'Enter a project name.';
    if (clean.length > 120) return 'Project name must be 120 characters or fewer.';
    const lower = clean.toLowerCase();
    const duplicate = existingActiveProjects.some(
      (project) =>
        !project.archivedAt &&
        (!isRename || String(project.id) !== String(initialProject?.id)) &&
        String(project.name || '').trim().toLowerCase() === lower
    );
    if (duplicate) {
      return 'A planting project with this name already exists. Choose a different name.';
    }
    return '';
  };

  const executeSave = async () => {
    const validationError = validateName(name);
    if (validationError) {
      setFieldError(validationError);
      nameInputRef.current?.focus();
      return;
    }

    setFieldError('');
    setSubmitError('');
    setIsSaving(true);

    const settings =
      !isRename && useCurrentMapView && currentMapView
        ? { startView: currentMapView }
        : undefined;

    try {
      const result = await onSubmit?.({
        name: name.trim(),
        description: description.trim(),
        ...(settings ? { settings } : {}),
      });

      if (!result?.ok) {
        if (String(result?.code) === '23505' || /already exists/i.test(result?.error || '')) {
          setFieldError(result.error);
          nameInputRef.current?.focus();
        } else {
          setSubmitError(result?.error || 'Could not save planting project. Please try again.');
        }
        setIsSaving(false);
        return;
      }

      setIsSaving(false);
      onClose?.();
    } catch (err) {
      setSubmitError(err?.message || 'Could not save planting project. Please try again.');
      setIsSaving(false);
    }
  };

  const handleFormSubmit = (event) => {
    event.preventDefault();
    if (!isSaving) void executeSave();
  };

  const content = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[1550] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-xs phone:bottom-auto phone:top-[var(--planting-dialog-top,0px)] phone:h-[var(--planting-dialog-height,100dvh)]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md max-h-[92dvh] phone:max-h-[calc(var(--planting-dialog-height,100dvh)-1.5rem)] flex flex-col rounded-2xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--cr-border)] px-4 py-3.5 sm:px-5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
              <Sprout className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 id={titleId} className="truncate text-sm sm:text-base font-bold">
              {isRename ? 'Rename Planting Project' : 'New Map Project'}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSaving}
            aria-label="Close dialog"
            onClick={() => onClose?.()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form ref={formRef} onSubmit={handleFormSubmit} className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {!isRename && (
            <p className="text-xs leading-relaxed text-[var(--harvest-muted)]">
              Create a separate workspace for newly planted sugarcane fields. Planting fields stay
              completely separate from harvest lots, KPIs, and harvest reminders.
            </p>
          )}

          <div className="space-y-1.5">
            <label htmlFor={nameId} className="block text-xs font-semibold text-[var(--harvest-ink)]">
              Project name <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <input
              ref={nameInputRef}
              id={nameId}
              type="text"
              maxLength={120}
              disabled={isSaving}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldError) setFieldError('');
              }}
              placeholder="e.g. CY 2026-2027 Newly Planted"
              aria-invalid={Boolean(fieldError)}
              className={
                'w-full min-h-10 rounded-lg border bg-[var(--harvest-canvas)] px-3 text-sm text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-60 ' +
                (fieldError ? 'border-rose-500 dark:border-rose-400' : 'border-[var(--cr-border)]')
              }
            />
            {fieldError && (
              <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
                {fieldError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={descId} className="block text-xs font-semibold text-[var(--harvest-ink)]">
              Description <span className="font-normal text-[var(--harvest-muted)]">(optional)</span>
            </label>
            <textarea
              id={descId}
              rows={2}
              maxLength={400}
              disabled={isSaving}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Season notes, district, or planting focus…"
              className="w-full rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] px-3 py-2 text-sm text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-60 resize-none"
            />
          </div>

          {!isRename && (
            <label
              className={
                'flex items-start gap-2.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/70 p-3 text-xs ' +
                (currentMapView ? 'cursor-pointer' : 'opacity-65 cursor-not-allowed')
              }
            >
              <input
                type="checkbox"
                disabled={isSaving || !currentMapView}
                checked={useCurrentMapView}
                onChange={(e) => setUseCurrentMapView(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded cursor-pointer disabled:cursor-not-allowed"
              />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--harvest-ink)]">
                  <MapPin className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <span>Use current map view as start view</span>
                </span>
                <span className="block text-[11px] text-[var(--harvest-muted)]">
                  {currentMapView
                    ? `Saves ${currentMapView.center[0].toFixed(4)}, ${currentMapView.center[1].toFixed(4)} · Zoom ${Math.round(currentMapView.zoom)}`
                    : 'Open the Map tab first to capture a starting view (optional).'}
                </span>
              </span>
            </label>
          )}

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
                className="inline-flex min-h-7 items-center gap-1 rounded-md border border-rose-300 dark:border-rose-700 bg-[var(--harvest-surface)] px-2.5 py-1 font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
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
              onClick={() => onClose?.()}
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
              <span>{isSaving ? (isRename ? 'Saving…' : 'Creating…') : isRename ? 'Save name' : 'Create project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

