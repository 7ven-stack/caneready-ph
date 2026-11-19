import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { approvePendingOperation, getPendingOperationReview } from '../services/lotService.js';

const FIELD_NAMES = {
  label_pos: 'Lot details', dispatch: 'Harvest schedule', svg_points: 'Boundary coordinates',
  area_ha: 'Area (ha)', crop_class: 'Crop class', multi_coordinates: 'Additional boundaries',
  tonsNetCane: 'Net cane (MT)', lkgTc: 'LKG/TC', lat: 'Latitude', lng: 'Longitude',
};
const fieldName = (path) => path.split('.').map((part) => FIELD_NAMES[part] ||
  part.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')).join(' / ');
const displayValue = (value) => value == null || value === '' ? 'Empty' :
  typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);

export default function PendingSyncDialog({ operations, onClose, onApplied }) {
  const dialogRef = useRef(null);
  const [selectedId, setSelectedId] = useState(operations[0]?.opId || '');
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    let active = true;
    setReview(null);
    setError('');
    setIsLoading(true);
    getPendingOperationReview(selectedId).then((result) => {
      if (active) setReview(result);
    }).catch((failure) => {
      if (active) setError(failure.message);
    }).finally(() => {
      if (active) setIsLoading(false);
    });
    return () => { active = false; };
  }, [selectedId]);

  const apply = async () => {
    setIsApplying(true);
    setError('');
    try {
      const next = approvePendingOperation(review);
      await onApplied(next);
      onClose();
    } catch (failure) {
      setError(failure.message);
      setIsApplying(false);
    }
  };

  return (
    <dialog ref={dialogRef} aria-labelledby="pending-review-title"
      onCancel={(event) => { event.preventDefault(); if (!isApplying) onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-2xl max-h-[85dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 id="pending-review-title" className="text-lg font-bold">Review saved changes</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Compare your saved edit with the latest database record before applying it.</p>
        </div>
        <button type="button" onClick={onClose} disabled={isApplying} aria-label="Close review"
          className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
      </header>
      <label className="mb-4 block text-sm font-medium">Saved change
        <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)} disabled={isApplying}
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
          {operations.map((op) => <option key={op.opId} value={op.opId}>{op.lotId} · {op.type.replace(/_/g, ' ').toLowerCase()}</option>)}
        </select>
      </label>
      <div aria-live="polite">
        {isLoading && <p role="status" className="py-6 text-sm text-slate-500">Loading the latest lot…</p>}
        {error && <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
        {review && review.changes === null && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Your saved action deletes {review.operation.lotId}. Applying it removes the latest database record.</p>}
        {review?.restoreLot && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{review.operation.lotId} has no visible database record. You can try to restore the local registration under this exact ID. Your account must have permission to create it.</p>}
        {review?.changes?.length === 0 && <p className="py-4 text-sm text-emerald-700">The database already contains your saved values. Retry to confirm and clear this pending change.</p>}
        {review?.changes?.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800"><tr>
                <th className="w-1/4 p-3">Field</th><th className="p-3">Latest database value</th><th className="p-3">Your saved edit</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {review.changes.map((change) => <tr key={change.path}>
                  <th scope="row" className="break-words p-3 font-medium">{fieldName(change.path)}</th>
                  <td className="p-3 align-top"><pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words font-sans">{displayValue(change.before)}</pre></td>
                  <td className="bg-emerald-50/50 p-3 align-top dark:bg-emerald-950/30"><pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words font-sans">{displayValue(change.after)}</pre></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <footer className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={isApplying} className="rounded-lg border border-slate-300 px-4 py-2 text-sm disabled:opacity-40">Keep for later</button>
        <button type="button" onClick={apply} disabled={!review || isApplying || isLoading}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-40">
          {isApplying ? 'Syncing…' : review?.restoreLot ? 'Restore local registration' : review?.changes === null ? 'Confirm deletion' :
            review?.changes?.length === 0 ? 'Confirm saved values' : 'Apply saved edit'}
        </button>
      </footer>
    </dialog>
  );
}
