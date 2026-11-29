import { signal } from '@preact/signals';
import type { ContainerId } from '../storage/ops';

export type DropTarget = { kind: 'combine'; targetId: string } | { kind: 'insert'; container: ContainerId; index: number };

export interface DragItem {
  id: string;
  isFolder: boolean;
  origin: ContainerId;
}

export interface DragState extends DragItem {
  target: DropTarget | null;
}

export const drag = signal<DragState | null>(null);

export interface DragHandlers {
  onDrop: (state: DragState & { target: DropTarget }) => void;
  /** Called when a drag that started inside the open folder leaves its panel (the folder should close). */
  onLeaveFolder: () => void;
}

const START_DISTANCE = 6;
const GRID_MARGIN = 48;
/** Share of the icon (from each edge) that counts as "between tiles" rather than "onto the tile". */
const COMBINE_INSET = 0.18;

const containerOfGrid = (grid: HTMLElement): ContainerId => (grid.dataset.container === 'root' ? null : grid.dataset.container!);

function within(r: DOMRect, x: number, y: number, margin = 0) {
  return x >= r.left - margin && x <= r.right + margin && y >= r.top - margin && y <= r.bottom + margin;
}

function insertTarget(grid: HTMLElement, x: number, y: number, item: DragItem): DropTarget {
  const tiles = Array.from(grid.querySelectorAll<HTMLElement>(':scope > .tile[data-id]')).filter((t) => t.dataset.id !== item.id);
  let best = -1;
  let bestDist = Infinity;
  let after = false;
  tiles.forEach((tile, i) => {
    const r = tile.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // Rows matter more than columns so the nearest tile is on the pointer's row.
    const d = Math.hypot(x - cx, (y - cy) * 2);
    if (d < bestDist) {
      bestDist = d;
      best = i;
      after = x > cx;
    }
  });
  return { kind: 'insert', container: containerOfGrid(grid), index: best < 0 ? 0 : best + (after ? 1 : 0) };
}

export function computeTarget(x: number, y: number, item: DragItem, handlers: DragHandlers): DropTarget | null {
  const panel = document.querySelector<HTMLElement>('.folder-panel');
  if (panel) {
    if (within(panel.getBoundingClientRect(), x, y, 8)) {
      const grid = panel.querySelector<HTMLElement>('.grid[data-container]');
      return grid ? insertTarget(grid, x, y, item) : null;
    }
    handlers.onLeaveFolder();
    return null;
  }
  const grid = document.querySelector<HTMLElement>('.grid[data-container="root"]');
  if (!grid || !within(grid.getBoundingClientRect(), x, y, GRID_MARGIN)) return null;
  if (!item.isFolder) {
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tile[data-id]');
    if (hit && hit.dataset.id !== item.id && grid.contains(hit)) {
      const icon = (hit.querySelector('.tile-icon') ?? hit).getBoundingClientRect();
      const ix = icon.width * COMBINE_INSET;
      const iy = icon.height * COMBINE_INSET;
      if (x > icon.left + ix && x < icon.right - ix && y > icon.top + iy && y < icon.bottom - iy) {
        return { kind: 'combine', targetId: hit.dataset.id! };
      }
    }
  }
  return insertTarget(grid, x, y, item);
}

function suppressNextClick() {
  const block = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('click', block, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', block, { capture: true }), 0);
}

const sameTarget = (a: DropTarget | null, b: DropTarget | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Pointer-based drag (instead of HTML5 DnD or SortableJS) so we can distinguish "drop between tiles"
 * from "drop onto a tile" and keep Preact as the only owner of the DOM; the ghost lives outside it.
 */
export function beginPointerDrag(e: PointerEvent, item: DragItem, source: HTMLElement, handlers: DragHandlers) {
  if (e.button !== 0 || drag.value) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let ghost: HTMLElement | null = null;
  let offsetX = 0;
  let offsetY = 0;

  const cleanup = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('keydown', onKey, true);
    ghost?.remove();
    document.body.classList.remove('is-dragging');
  };

  const onMove = (ev: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < START_DISTANCE) return;
      const icon = source.querySelector<HTMLElement>('.tile-icon') ?? source;
      const r = icon.getBoundingClientRect();
      offsetX = startX - r.left;
      offsetY = startY - r.top;
      ghost = icon.cloneNode(true) as HTMLElement;
      ghost.classList.add('drag-ghost');
      ghost.style.width = `${r.width}px`;
      ghost.style.height = `${r.height}px`;
      document.body.appendChild(ghost);
      document.body.classList.add('is-dragging');
      drag.value = { ...item, target: null };
    }
    ev.preventDefault();
    ghost.style.transform = `translate(${ev.clientX - offsetX}px, ${ev.clientY - offsetY}px)`;
    const target = computeTarget(ev.clientX, ev.clientY, item, handlers);
    if (drag.value && !sameTarget(drag.value.target, target)) drag.value = { ...drag.value, target };
  };

  const onUp = () => {
    const started = Boolean(ghost);
    cleanup();
    if (!started) return;
    suppressNextClick();
    const state = drag.value;
    drag.value = null;
    if (state?.target) handlers.onDrop(state as DragState & { target: DropTarget });
  };

  const onCancel = () => {
    cleanup();
    drag.value = null;
  };

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && ghost) {
      ev.preventDefault();
      ev.stopPropagation();
      onCancel();
    }
  };

  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('keydown', onKey, true);
}
