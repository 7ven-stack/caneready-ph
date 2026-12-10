import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Minus, MoveDiagonal, Plus, RotateCw } from 'lucide-react';
import { getReportPhotoFrames, MAP_REPORT_SCALE, MAP_REPORT_ZOOM, REPORT_SIZE } from '../utils/parcelMapReport.js';
import { DRIVE_REPORT_PHOTO_TYPE } from '../utils/driveReportPhoto.js';

const headerFields = [
  ['kicker', 'Kicker'],
  ['title', 'Title'],
  ['subtitle', 'Subtitle'],
];
const legendFields = [
  ['legendTitle', 'Legend title'],
  ['legendSubtitle', 'Legend subtitle'],
  ['legendUnscheduled', 'Unscheduled legend label'],
];
const fieldNames = Object.fromEntries([
  ...headerFields,
  ...legendFields,
  ...[0, 1, 2].flatMap((index) => [
    [`stats.${index}.label`, `Metric ${index + 1} label`],
    [`stats.${index}.value`, `Metric ${index + 1} value`],
  ]),
]);
const inputStyle = 'min-h-11 lg:min-h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-base lg:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 dark:border-slate-600 dark:bg-slate-900 dark:text-white';

export function ReportMapZoomControl({ zoom, range = MAP_REPORT_ZOOM, disabled, onChange }) {
  const sliderId = useId();
  const value = Math.max(range.min, Math.min(range.max, zoom));
  const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:focus-visible:outline-emerald-400';
  const button = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 text-slate-700 enabled:hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:enabled:hover:bg-slate-800 ${focus}`;

  return (
    <fieldset disabled={disabled} className="min-w-0 shrink-0 space-y-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
      <legend className="text-sm font-bold text-slate-900 dark:text-slate-100">
        <label htmlFor={sliderId}>Map zoom</label>
      </legend>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs tabular-nums text-slate-700 dark:text-slate-300" aria-hidden="true">{value}%</span>
        <button type="button" className={`${button} px-2.5 text-xs font-semibold`} aria-label="Reset map zoom to fit plots"
          disabled={zoom === MAP_REPORT_ZOOM.fit} onClick={() => onChange(MAP_REPORT_ZOOM.fit)}>Reset</button>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={button} aria-label="Zoom map out" disabled={value <= range.min}
          onClick={() => onChange(Math.max(range.min, value - 10))}><Minus className="h-4 w-4" aria-hidden="true" /></button>
        <input id={sliderId} type="range" min={range.min} max={range.max} value={value}
          aria-valuetext={`${value}% of fit to plots`} onChange={(event) => onChange(event.target.valueAsNumber, 'map-zoom-slider')}
          className={`h-11 min-w-0 flex-1 cursor-pointer accent-emerald-700 disabled:cursor-not-allowed dark:accent-emerald-400 ${focus}`} />
        <button type="button" className={button} aria-label="Zoom map in" disabled={value >= range.max}
          onClick={() => onChange(Math.min(range.max, value + 10))}><Plus className="h-4 w-4" aria-hidden="true" /></button>
      </div>
    </fieldset>
  );
}

function fieldValue(text, field) {
  if (!field.startsWith('stats.')) return text[field];
  const [, index, property] = field.split('.');
  return text.stats[index][property];
}

export function ReportTextSettings({ text, onChange, onReset, expanded }) {
  const inputs = (fields) => fields.map(([field, label]) => (
    <label key={field} className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
      <span>{label}</span>
      <input type="text" value={fieldValue(text, field)} onChange={(event) => onChange(field, event.target.value)} className={inputStyle} />
    </label>
  ));

  return (
    <details open={expanded || undefined} className="group rounded-lg border border-slate-200 dark:border-slate-700">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-semibold hover:bg-slate-50 focus-visible:outline-emerald-600 dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden">
        Text &amp; customization
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-700">
        {inputs(headerFields)}
        {text.stats.map(({ visible }, index) => (
          <fieldset key={index} className="space-y-2 rounded-md border border-slate-200 p-2 dark:border-slate-700">
            <legend className="px-1 text-xs font-semibold">Metric {index + 1}</legend>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={visible} onChange={(event) => onChange(`stats.${index}.visible`, event.target.checked)} className="accent-emerald-700" />
              Show metric {index + 1}
            </label>
            {inputs(['label', 'value'].map((property) => {
              const field = `stats.${index}.${property}`;
              return [field, fieldNames[field]];
            }))}
          </fieldset>
        ))}
        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={text.showLegend} onChange={(event) => onChange('showLegend', event.target.checked)} className="accent-emerald-700" />
          Show map legend
        </label>
        {inputs(legendFields)}
        <button type="button" onClick={onReset} className="min-h-11 lg:min-h-9 rounded-md px-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-emerald-600 dark:text-emerald-300 dark:hover:bg-emerald-950">
          Reset text to defaults
        </button>
      </div>
    </details>
  );
}

function boxStyle(box) {
  return {
    left: `${100 * box.x / REPORT_SIZE.width}%`,
    top: `${100 * box.y / REPORT_SIZE.height}%`,
    width: `${100 * box.width / REPORT_SIZE.width}%`,
    height: `${100 * box.height / REPORT_SIZE.height}%`,
  };
}

function boxCenter(box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function ReportPreviewCanvas({ prepared, layout, text, onChangeText, onDraft, onDrop, onResize, interactive,
  snapping, selection, onSelection, onTransform, renderPlotTools, onThumbnailDrop, onDriveDrop, children }) {
  const canvas = useRef(null);
  const surface = useRef(null);
  const drag = useRef(null);
  const resizeDrag = useRef(null);
  const transformDrag = useRef(null);
  const editor = useRef(null);
  const editTrigger = useRef(null);
  const editAnchor = useRef(null);
  const [editingField, setEditingField] = useState(null);
  const [guides, setGuides] = useState(null);
  const [driveDropTarget, setDriveDropTarget] = useState(null);
  const photoFrames = getReportPhotoFrames(layout.headerOffset);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (canvas.current) prepared.draw(canvas.current, layout);
    });
    return () => cancelAnimationFrame(frame);
  }, [prepared, layout]);

  useEffect(() => {
    if (editingField) editor.current?.focus({ preventScroll: true });
  }, [editingField]);

  function closeEditor() {
    setEditingField(null);
    editTrigger.current?.focus({ preventScroll: true });
  }

  function openEditor(field, trigger) {
    editTrigger.current = trigger;
    editAnchor.current = layout.textAreas.find((area) => area.field === field);
    setEditingField(field);
  }

  function pointAt(event) {
    const rect = surface.current.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * REPORT_SIZE.width / rect.width,
      y: (event.clientY - rect.top) * REPORT_SIZE.height / rect.height,
    };
  }

  function driveSlotAt(event) {
    const { x, y } = pointAt(event);
    const slot = photoFrames.findIndex((box) =>
      x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height);
    return slot < 0 ? undefined : slot;
  }

  function dragPosition(state, point) {
    return {
      x: state.center.x + point.x - state.origin.x,
      y: state.center.y + point.y - state.origin.y,
    };
  }

  function select(id, extend) {
    onSelection(extend
      ? selection.includes(id) ? selection.filter((entry) => entry !== id) : [...selection, id]
      : [id]);
  }

  function snapPhoto(center, index) {
    if (!snapping || typeof index !== 'number') return { center, guides: null };
    const other = layout.photoBoxes.filter((_, position) => index !== position).map(boxCenter);
    other.push({ x: REPORT_SIZE.width / 2, y: REPORT_SIZE.height / 2 });
    const snap = (axis) => {
      const value = center[axis];
      return other.reduce((best, item) => {
        const distance = Math.abs(item[axis] - value);
        return distance <= 12 && (best === null || distance < Math.abs(best - value)) ? item[axis] : best;
      }, null);
    };
    const guideX = snap('x');
    const guideY = snap('y');
    const x = guideX ?? Math.round(center.x / 24) * 24;
    const y = guideY ?? Math.round(center.y / 24) * 24;
    const box = layout.photoBoxes[index];
    if (!box) return { center: { x, y }, guides: null };
    const next = {
      x: Math.max(4 + box.width / 2, Math.min(REPORT_SIZE.width - box.width / 2 - 4, x)),
      y: Math.max(152 + layout.headerOffset + box.height / 2, Math.min(REPORT_SIZE.height - box.height / 2 - 4, y)),
    };
    return { center: next, guides: { x: guideX === next.x ? guideX : null, y: guideY === next.y ? guideY : null } };
  }

  function transformStyle(id) {
    const value = layout.transforms[id];
    return value ? { transform: `rotate(${value.angle}rad) scale(${value.scale})` } : {};
  }

  function transformAt(event) {
    const { center, mode, base, start } = transformDrag.current;
    const point = pointAt(event);
    return mode === 'rotate'
      ? { ...base, angle: base.angle + Math.atan2(point.y - center.y, point.x - center.x) - start }
      : { ...base, scale: Math.max(0.35, Math.min(3, base.scale * Math.hypot(point.x - center.x, point.y - center.y) / start)) };
  }

  function selectionFrame(id, box) {
    const base = layout.transforms[id] ?? { scale: 1, angle: 0 };
    const handles = [['top-0 left-0', 'Resize from top left'], ['top-0 left-full', 'Resize from top right'],
      ['top-full left-0', 'Resize from bottom left'], ['top-full left-full', 'Resize from bottom right'],
      ['-top-6 left-1/2', 'Rotate']];
    return (
      <div key={id} aria-label="Selected canvas element" className="pointer-events-none absolute z-20 rounded-sm ring-2 ring-emerald-400" style={{ ...boxStyle(box), ...transformStyle(id) }}>
        {handles.map(([position, label]) => {
          const rotate = label === 'Rotate';
          return <button key={label} type="button" aria-label={label} title={label}
            className={`pointer-events-auto absolute grid -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full border border-emerald-600 bg-white text-emerald-800 shadow focus-visible:outline-emerald-600 ${position} ${rotate ? 'h-6 w-6 cursor-grab' : 'h-3 w-3 cursor-nwse-resize before:absolute before:-inset-1 before:content-[""]'}`}
            onPointerDown={(event) => {
              if (event.button !== 0 || transformDrag.current) return;
              const center = boxCenter(box);
              const point = pointAt(event);
              transformDrag.current = { pointerId: event.pointerId, id, center, base, mode: rotate ? 'rotate' : 'scale',
                start: rotate ? Math.atan2(point.y - center.y, point.x - center.x) : Math.max(1, Math.hypot(point.x - center.x, point.y - center.y)) };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (transformDrag.current?.pointerId !== event.pointerId) return;
              onDraft({ index: 'transform', id, transform: transformAt(event) });
            }}
            onPointerUp={(event) => {
              if (transformDrag.current?.pointerId !== event.pointerId) return;
              const result = transformAt(event);
              transformDrag.current = null;
              onTransform(id, result);
            }}
            onLostPointerCapture={(event) => {
              if (transformDrag.current?.pointerId !== event.pointerId) return;
              transformDrag.current = null;
              onDraft(null);
            }}
            onKeyDown={(event) => {
              const direction = ['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 0;
              if (!direction) return;
              event.preventDefault();
              const step = event.shiftKey ? 0.15 : 0.05;
              onTransform(id, rotate ? { ...base, angle: base.angle + direction * step }
                : { ...base, scale: Math.max(0.35, Math.min(3, base.scale + direction * step)) });
            }}
          >{rotate && <RotateCw className="h-3 w-3" aria-hidden="true" />}</button>;
        })}
      </div>
    );
  }

  function resizeHandle(index, box, label) {
    const isMap = index === 'map';
    const right = 100 * (box.x + box.width) / REPORT_SIZE.width;
    const bottom = 100 * (box.y + box.height) / REPORT_SIZE.height;
    function change(from, dx, dy) {
      if (isMap) {
        if (!dx && !dy) return null;
        const scaleX = 2 * dx / REPORT_SIZE.width;
        const scaleY = 2 * dy / REPORT_SIZE.height;
        const delta = Math.abs(scaleX) >= Math.abs(scaleY) ? scaleX : scaleY;
        const current = from.width / REPORT_SIZE.width;
        const scale = Math.max(MAP_REPORT_SCALE.min, Math.min(MAP_REPORT_SCALE.max,
          Math.round((current + delta) * 100) / 100));
        return scale === current ? null : { index, scale };
      }
      if (index === 'header') {
        if (!dx && !dy) return null;
        return { index, size: { ...(dx && { width: from.width + dx }), ...(dy && { height: from.height + dy }) } };
      }
      const { width: minWidth, height: minHeight } = layout.legendMinimum;
      const width = Math.max(minWidth, Math.min(REPORT_SIZE.width - from.x - 4, from.width + dx));
      const height = Math.max(minHeight, Math.min(REPORT_SIZE.height - from.y - 4, from.height + dy));
      if (width === from.width && height === from.height) return null;
      return { index, size: { width, height }, center: boxCenter({ ...from, width, height }) };
    }

    function pointerChange(event) {
      const { origin, box: from } = resizeDrag.current;
      const point = pointAt(event);
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      return change(from, Math.abs(dx) >= 4 ? dx : 0, Math.abs(dy) >= 4 ? dy : 0);
    }

    return (
      <button
        type="button"
        aria-label={`${label}${isMap ? `, ${Math.round(layout.mapScale * 100)}%` : ''}. Drag or use the arrow keys.`}
        title={isMap ? `${label} (${Math.round(layout.mapScale * 100)}%)` : label}
        className={`absolute z-20 grid touch-none cursor-nwse-resize place-items-center rounded-md border border-emerald-600 shadow-sm focus-visible:outline-2 focus-visible:outline-emerald-600 ${isMap
          ? 'size-11 -translate-x-full -translate-y-full bg-slate-50 text-emerald-800 hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-200 dark:hover:bg-slate-800'
          : 'h-7 w-7 -translate-x-1/2 -translate-y-1/2 bg-white text-emerald-800 hover:bg-emerald-50'}`}
        style={isMap ? { left: `min(${right}%, calc(100% - 4px))`, top: `min(${bottom}%, calc(100% - 4px))` }
          : { left: `${right}%`, top: `${bottom}%` }}
        onPointerDown={(event) => {
          if (event.button !== 0 || resizeDrag.current) return;
          resizeDrag.current = { pointerId: event.pointerId, origin: pointAt(event), box };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (resizeDrag.current?.pointerId === event.pointerId) onDraft(pointerChange(event));
        }}
        onPointerUp={(event) => {
          if (resizeDrag.current?.pointerId !== event.pointerId) return;
          const patch = pointerChange(event);
          resizeDrag.current = null;
          if (patch) onResize(patch);
          else onDraft(null);
        }}
        onLostPointerCapture={(event) => {
          if (resizeDrag.current?.pointerId !== event.pointerId) return;
          resizeDrag.current = null;
          onDraft(null);
        }}
        onKeyDown={(event) => {
          const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
          if (!delta || resizeDrag.current) return;
          event.preventDefault();
          const step = event.shiftKey ? 64 : 16;
          const patch = change(box, delta[0] * step, delta[1] * step);
          if (patch) onResize(patch);
        }}
      >
        <MoveDiagonal className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  }

  function dragBox(index, box, label) {
    return (
      <button
        key={index}
        type="button"
        aria-label={`${label}. Drag or use the arrow keys to move.`}
        title={`Move ${label.toLowerCase()}`}
        style={{ ...boxStyle(box), ...transformStyle(`photo:${index}`) }}
        className="absolute touch-none cursor-grab rounded-sm outline-none hover:ring-2 hover:ring-teal-500 focus-visible:ring-2 focus-visible:ring-teal-500 active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          if (index !== 'legend') select(`photo:${index}`, event.shiftKey);
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { index, pointerId: event.pointerId, origin: pointAt(event), center: boxCenter(box), moved: false };
        }}
        onPointerMove={(event) => {
          const state = drag.current;
          if (state?.pointerId !== event.pointerId) return;
          const point = pointAt(event);
          if (!state.moved && Math.hypot(point.x - state.origin.x, point.y - state.origin.y) < 4) return;
          state.moved = true;
          const { center, guides } = snapPhoto(dragPosition(state, point), index);
          setGuides(guides);
          onDraft({ index, center });
        }}
        onPointerUp={(event) => {
          const state = drag.current;
          if (state?.pointerId !== event.pointerId) return;
          drag.current = null;
          if (!state.moved) return;
          setGuides(null);
          const point = pointAt(event);
          let target = -1;
          if (index !== 'legend') {
            layout.photoBoxes.forEach((other, position) => {
              if (position !== index && point.x >= other.x && point.x <= other.x + other.width &&
                  point.y >= other.y && point.y <= other.y + other.height) target = position;
            });
          }
          onDrop(index, snapPhoto(dragPosition(state, point), index).center, target);
        }}
        onLostPointerCapture={() => {
          if (drag.current?.index === index) {
            drag.current = null;
            setGuides(null);
            onDraft(null);
          }
        }}
        onKeyDown={(event) => {
          const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
          if (!delta) return;
          event.preventDefault();
          const center = boxCenter(box);
          const step = event.shiftKey ? 20 : 4;
          onDrop(index, { x: center.x + delta[0] * step, y: center.y + delta[1] * step }, -1);
        }}
        onClick={(event) => {
          if (event.detail === 0 && index !== 'legend') select(`photo:${index}`, event.shiftKey);
        }}
        onDoubleClick={index === 'legend' ? (event) => openEditor('legendTitle', event.currentTarget) : undefined}
      />
    );
  }

  const editArea = editingField && (layout.textAreas.find(({ field }) => field === editingField) ?? editAnchor.current);
  const selectable = new Map([
    ...layout.plotLayers.map(({ id, displayBox }) => [`plot:${id}`, displayBox]),
    ...layout.photoBoxes.map((box, index) => [`photo:${index}`, box]),
    ...layout.textAreas.map((box) => [`text:${box.field}`, box]),
  ]);
  const activePlot = selection.findLast((id) => id.startsWith('plot:') && selectable.has(id));
  const plotBox = selectable.get(activePlot);
  const activeText = selection.length === 1 && selection[0].startsWith('text:') ? selectable.get(selection[0]) : null;

  return (
    <div ref={surface} className="absolute inset-0"
      onDragOver={(event) => {
        if (interactive && onDriveDrop && event.dataTransfer.types.includes(DRIVE_REPORT_PHOTO_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDriveDropTarget(driveSlotAt(event) ?? 'artboard');
          return;
        }
        if (interactive && event.dataTransfer.types.includes('application/x-caneready-photo')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDriveDropTarget(null);
      }}
      onDrop={(event) => {
        setDriveDropTarget(null);
        if (interactive && onDriveDrop && event.dataTransfer.types.includes(DRIVE_REPORT_PHOTO_TYPE)) {
          onDriveDrop(event, driveSlotAt(event));
          return;
        }
        if (!interactive || !event.dataTransfer.types.includes('application/x-caneready-photo')) return;
        event.preventDefault();
        const index = Number(event.dataTransfer.getData('application/x-caneready-photo'));
        const { center } = snapPhoto(pointAt(event), index);
        onThumbnailDrop(index, center);
      }}
    >
      {interactive && driveDropTarget !== null && (
        <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-30 ${driveDropTarget === 'artboard' ? 'ring-2 ring-inset ring-emerald-500' : ''}`}>
          {photoFrames.map((box, slot) => (
            <div key={slot} style={boxStyle(box)}
              className={`absolute grid place-items-center border-2 border-dashed border-emerald-500 ${driveDropTarget === slot ? 'bg-emerald-500/30' : 'bg-emerald-500/10'}`}>
              <span className="rounded bg-emerald-900 px-2 py-1 text-xs font-semibold text-emerald-50">{['TL', 'TR', 'BL', 'BR'][slot]}</span>
            </div>
          ))}
        </div>
      )}
      <canvas ref={canvas} width={REPORT_SIZE.width} height={REPORT_SIZE.height} aria-label="Plotted area report preview" role="img" className="block h-full w-full max-w-full max-h-full"
        onClick={(event) => {
          if (!interactive) return;
          const id = prepared.hitPlot(layout, pointAt(event));
          if (id) select(`plot:${id}`, event.shiftKey);
          else if (!event.shiftKey) onSelection([]);
        }} />
      {interactive && (
        <>
          {layout.photoBoxes.map((box, index) => dragBox(index, box, `Photo ${index + 1}`))}
          {layout.legendBox && dragBox('legend', layout.legendBox, 'Map legend')}
          {children}
          {layout.textAreas.map((area) => (
            <button
              key={area.field}
              type="button"
              aria-label={`Edit ${fieldNames[area.field].toLowerCase()}`}
              title={`Double-click to edit ${fieldNames[area.field].toLowerCase()}`}
              style={{ ...boxStyle(area), ...transformStyle(`text:${area.field}`) }}
              onClick={(event) => {
                select(`text:${area.field}`, event.shiftKey);
                if (event.detail === 0) openEditor(area.field, event.currentTarget);
              }}
              onDoubleClick={(event) => openEditor(area.field, event.currentTarget)}
              className="absolute z-10 cursor-text rounded-sm outline-none hover:ring-2 hover:ring-emerald-500 focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
          ))}
          {selection.map((id) => selectable.has(id) && selectionFrame(id, selectable.get(id)))}
          {guides?.x != null && <div className="pointer-events-none absolute inset-y-0 z-20 border-l border-fuchsia-400/75" style={{ left: `${100 * guides.x / REPORT_SIZE.width}%` }} />}
          {guides?.y != null && <div className="pointer-events-none absolute inset-x-0 z-20 border-t border-violet-400/75" style={{ top: `${100 * guides.y / REPORT_SIZE.height}%` }} />}
          {activeText && <button type="button" onClick={(event) => openEditor(activeText.field, event.currentTarget)}
            aria-label={`Edit selected ${fieldNames[activeText.field].toLowerCase()}`}
            className="absolute z-20 min-h-11 lg:min-h-8 -translate-x-1/2 rounded-md bg-slate-900 px-3 text-xs font-semibold text-white shadow-md hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-500"
            style={{ left: `clamp(3.25rem, ${100 * boxCenter(activeText).x / REPORT_SIZE.width}%, calc(100% - 3.25rem))`,
              top: `min(calc(100% - 2rem), calc(${100 * (activeText.y + activeText.height) / REPORT_SIZE.height}% + 0.6rem))` }}>
            Edit text
          </button>}
          {plotBox && <div className="absolute z-30 w-max max-w-[98%] -translate-x-1/2 rounded-lg bg-slate-900 p-1.5 text-white shadow-lg"
            style={{ left: `clamp(min(8.5rem, 50%), ${100 * boxCenter(plotBox).x / REPORT_SIZE.width}%, max(50%, calc(100% - 8.5rem)))`,
              top: `max(0px, calc(${100 * plotBox.y / REPORT_SIZE.height}% - 4.75rem))` }}>
            {renderPlotTools()}
          </div>}
          {resizeHandle('header', layout.headerBox, 'Resize report banner')}
          {layout.legendBox && resizeHandle('legend-size', layout.legendBox, 'Resize map legend')}
          {resizeHandle('map', layout.mapBox, 'Resize map image')}
          {editArea && (
            <div
              className="absolute z-30 w-64 max-w-[94%] rounded-lg border border-emerald-500 bg-white p-2 shadow-lg dark:bg-slate-900"
              style={{ left: `clamp(3%, ${editArea.x / REPORT_SIZE.width * 100}%, max(3%, calc(97% - 16rem)))`, top: `min(${(editArea.y + editArea.height) / REPORT_SIZE.height * 100}%, max(0px, calc(100% - 4.75rem)))` }}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setEditingField(null);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' && event.key !== 'Enter') return;
                event.preventDefault();
                event.stopPropagation();
                closeEditor();
              }}
            >
              <label className="block space-y-1 text-xs font-semibold">
                <span>{fieldNames[editingField]}</span>
                <input ref={editor} type="text" value={fieldValue(text, editingField)} onChange={(event) => onChangeText(editingField, event.target.value)} className={inputStyle + ' pr-9'} />
              </label>
              <button type="button" onClick={closeEditor} aria-label="Done editing" className="absolute bottom-2 right-2 grid h-11 w-11 lg:h-9 lg:w-9 place-items-center rounded-md text-emerald-800 hover:bg-emerald-50 focus-visible:outline-emerald-600 dark:text-emerald-300 dark:hover:bg-emerald-950">
                <Check className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
