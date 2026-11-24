import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { haciendaKey } from '../utils/parcelLocation.js';

const MENU_GAP = 4;
const MENU_HEIGHT = 256;
const MODAL_INSET = 8;

export default function HaciendaCombobox({ id, value, options, onChange, onSelect, className, 'aria-describedby': describedBy }) {
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState(null);
  const anchor = useRef(null);
  const menu = useRef(null);
  const listId = `${id}-options`;
  const query = searching ? haciendaKey(value) : '';
  const matches = query ? options.filter(({ hacienda }) => haciendaKey(hacienda).includes(query)) : options;

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function select(option) {
    onChange(option.hacienda);
    setSearching(false);
    close();
    onSelect?.(option);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const root = anchor.current.closest('[role="dialog"]');
    if (!root) return;
    const viewport = window.visualViewport;

    function positionMenu() {
      const field = anchor.current.getBoundingClientRect();
      const modal = root.getBoundingClientRect();
      const visibleTop = Math.max(modal.top, viewport?.offsetTop ?? 0) + MODAL_INSET;
      const visibleBottom = Math.min(modal.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - MODAL_INSET;
      const below = visibleBottom - field.bottom - MENU_GAP;
      const above = field.top - visibleTop - MENU_GAP;
      const preferredHeight = Math.min(MENU_HEIGHT, Math.max(40, matches.length * 44));
      const opensAbove = below < preferredHeight && above > below;
      const maxHeight = Math.min(MENU_HEIGHT, opensAbove ? above : below);

      if (maxHeight <= 0 || field.bottom < visibleTop || field.top > visibleBottom) {
        setPosition(null);
        return;
      }
      setPosition({
        root,
        style: {
          left: field.left - modal.left - root.clientLeft,
          width: field.width,
          top: (opensAbove ? field.top - MENU_GAP : field.bottom + MENU_GAP) - modal.top - root.clientTop,
          maxHeight,
          transform: opensAbove ? 'translateY(-100%)' : undefined,
        },
      });
    }

    positionMenu();
    const observer = new ResizeObserver(positionMenu);
    observer.observe(root);
    observer.observe(anchor.current);
    window.addEventListener('resize', positionMenu);
    viewport?.addEventListener('resize', positionMenu);
    viewport?.addEventListener('scroll', positionMenu);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionMenu);
      viewport?.removeEventListener('resize', positionMenu);
      viewport?.removeEventListener('scroll', positionMenu);
    };
  }, [open, matches.length]);

  useLayoutEffect(() => {
    const list = menu.current;
    const option = list?.children[active];
    if (!option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }, [active, matches.length]);

  useEffect(() => {
    if (!open) return;
    const isInsideMenu = (event) => event.target instanceof Node && menu.current?.contains(event.target);
    const closeOutside = (event) => {
      if (!isInsideMenu(event) && !anchor.current?.contains(event.target)) close();
    };
    const closeOnScroll = (event) => { if (!isInsideMenu(event)) close(); };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('focusin', closeOutside);
    window.addEventListener('scroll', closeOnScroll, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('focusin', closeOutside);
      window.removeEventListener('scroll', closeOnScroll, true);
    };
  }, [open]);

  const expanded = Boolean(open && position);
  return (
    <div ref={anchor} className="relative">
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-describedby={describedBy}
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && matches[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        required
        value={value}
        placeholder="Search haciendas"
        className={className + ' pr-8'}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          onChange(event.target.value);
          setSearching(true);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Tab') close();
          if (open && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            const down = event.key === 'ArrowDown';
            setOpen(true);
            if (matches.length) setActive((current) => current < 0
              ? (down ? 0 : matches.length - 1)
              : Math.max(0, Math.min(matches.length - 1, current + (down ? 1 : -1))));
          }
          if (expanded && event.key === 'Enter' && matches[active]) {
            event.preventDefault();
            select(matches[active]);
          }
        }}
      />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
      {expanded && createPortal(
        <ul
          id={listId}
          ref={menu}
          role="listbox"
          aria-label="Haciendas"
          style={position.style}
          className="absolute z-[60] m-0 max-h-64 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white py-1 text-xs shadow-xl [scrollbar-color:#059669_transparent] [scrollbar-width:thin] dark:border-slate-700 dark:bg-slate-900 dark:[scrollbar-color:#34d399_transparent]"
        >
          {matches.map((option, index) => (
            <li
              key={option.hacienda}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active || (active === -1 && option.hacienda === value)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(option)}
              className="cursor-pointer px-3 py-2 hover:bg-emerald-50 aria-selected:bg-emerald-50 dark:hover:bg-emerald-950 dark:aria-selected:bg-emerald-950"
            >
              <span className="block font-semibold text-slate-900 dark:text-slate-100">{option.hacienda}</span>
              <span className="block text-slate-600 dark:text-slate-300">{option.barangay}, {option.city}</span>
            </li>
          ))}
          {matches.length === 0 && <li role="option" aria-disabled="true" className="px-3 py-2 text-slate-600 dark:text-slate-300">No matches. Use Enter manually to add the location.</li>}
        </ul>,
        position.root,
      )}
    </div>
  );
}
