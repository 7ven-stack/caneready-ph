import { isHarvestOngoing } from '../utils/caneCalculations.js';
import { getStatusColors } from '../utils/statusColors.js';

export default function LotHeaderBadges({ lot }) {
  const ongoing = isHarvestOngoing(lot);
  const styles = getStatusColors(ongoing ? 'Harvest Ongoing' : lot.status);

  return (
    <>
      <span className="rounded-md border border-slate-300 bg-slate-100 px-2 py-1 font-mono text-xs font-bold uppercase tracking-wider text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
        {lot.id}
      </span>
      {ongoing ? (
        <span
          title="Automatically tracking based on logged entries and schedule."
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${styles.badge}`}
        >
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full motion-safe:animate-pulse ${styles.dot}`} />
          <span className="font-semibold">Ongoing</span>
          <span className={`rounded-full px-1.5 text-[10px] font-normal ${styles.chip}`}>Auto</span>
        </span>
      ) : (
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles.badge}`}>
          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} />
          {lot.statusBadgeLabel || lot.status}
        </span>
      )}
    </>
  );
}
