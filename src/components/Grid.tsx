import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppData, Folder, Shortcut } from '../storage/schema';
import type { ContainerId } from '../storage/ops';
import { ShortcutTile, TileIcon } from './ShortcutTile';
import { Icon } from './common';
import { drag, type DragItem } from './dnd';
import { t } from '../lib/i18n';

export interface GridActions {
  onShortcutMenu: (shortcut: Shortcut, x: number, y: number) => void;
  onFolderMenu: (folder: Folder, x: number, y: number) => void;
  onOpenFolder: (folderId: string) => void;
  onAddShortcut: (container: ContainerId) => void;
  onNudge: (id: string, dir: 'left' | 'right') => void;
  onDragStart: (e: PointerEvent, item: DragItem, el: HTMLElement) => void;
}

/** CSS classes that visualize the current drag over this grid. */
function dragClasses(container: ContainerId, ids: string[]) {
  const state = drag.value;
  const classes: Record<string, string> = {};
  if (!state) return { classes, addInsert: false };
  classes[state.id] = 'dragging';
  const target = state.target;
  if (target?.kind === 'combine') classes[target.targetId] = 'combine-target';
  let addInsert = false;
  if (target?.kind === 'insert' && target.container === container) {
    const visible = ids.filter((id) => id !== state.id);
    if (target.index >= visible.length) addInsert = true;
    else classes[visible[target.index]] = `${classes[visible[target.index]] ?? ''} insert-before`;
  }
  return { classes, addInsert };
}

function FolderTile(props: { data: AppData; folder: Folder; actions: GridActions; className: string }) {
  const { folder, data, actions } = props;
  const previews = folder.shortcutIds.slice(0, 4).map((id) => data.shortcuts[id]).filter(Boolean);
  return (
    <div
      class={`tile folder-tile ${props.className}`}
      data-id={folder.id}
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('.tile-more')) actions.onDragStart(e, { id: folder.id, isFolder: true, origin: null }, e.currentTarget as HTMLElement);
      }}
    >
      <button
        class="tile-link"
        aria-label={t('folderLabel', folder.name, folder.shortcutIds.length)}
        aria-haspopup="dialog"
        title={folder.name}
        onClick={() => actions.onOpenFolder(folder.id)}
        onKeyDown={(e) => {
          if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            actions.onNudge(folder.id, e.key === 'ArrowLeft' ? 'left' : 'right');
          } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            actions.onFolderMenu(folder, r.left, r.bottom);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          actions.onFolderMenu(folder, e.clientX, e.clientY);
        }}
      >
        <span class="tile-icon folder-icon">
          {previews.map((s) => (
            <span class="mini" key={s.id}>
              <TileIcon shortcut={s} />
            </span>
          ))}
        </span>
        {data.settings.showTitles && <span class="tile-title">{folder.name}</span>}
      </button>
      <button
        class="tile-more icon-btn"
        aria-label={`${t('more')}: ${folder.name}`}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          actions.onFolderMenu(folder, r.left, r.bottom + 4);
        }}
      >
        <Icon name="dots" />
      </button>
    </div>
  );
}

export function Grid(props: { data: AppData; container: ContainerId; ids: string[]; actions: GridActions; columns: number }) {
  const { data, container, ids, actions } = props;
  const { classes, addInsert } = dragClasses(container, ids);
  return (
    <div class="grid" data-container={container ?? 'root'} style={{ maxWidth: `calc(${props.columns} * var(--cell))` }}>
      {ids.map((id) => {
        const folder = data.folders[id];
        if (folder) return <FolderTile key={id} data={data} folder={folder} actions={actions} className={classes[id] ?? ''} />;
        const s = data.shortcuts[id];
        if (!s) return null;
        return (
          <ShortcutTile
            key={id}
            shortcut={s}
            settings={data.settings}
            className={classes[id]}
            onMenu={actions.onShortcutMenu}
            onNudge={actions.onNudge}
            onPointerDown={(e, el) => actions.onDragStart(e, { id, isFolder: false, origin: container }, el)}
          />
        );
      })}
      <button
        class={`add-tile ${addInsert ? 'insert-before' : ''}`}
        aria-label={t('addShortcut')}
        title={t('addShortcut')}
        onClick={() => actions.onAddShortcut(container)}
      >
        <span class="tile-icon add-icon">
          <Icon name="plus" />
        </span>
        {data.settings.showTitles && <span class="tile-title">{t('addShortcut')}</span>}
      </button>
    </div>
  );
}

export function FolderOverlay(props: { data: AppData; folder: Folder; actions: GridActions; onRename: (name: string) => void; onClose: () => void }) {
  const { data, folder } = props;
  const [name, setName] = useState(folder.name);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => setName(folder.name), [folder.name]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>('.tile-link')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || drag.value || document.querySelector('dialog[open], .context-menu')) return;
      props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // Keep keyboard focus inside the panel while it is open.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const focusable = Array.from(panelRef.current!.querySelectorAll<HTMLElement>('input, button, a[href]'));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const commitName = () => {
    if (name.trim() && name.trim() !== folder.name) props.onRename(name);
    else setName(folder.name);
  };

  return (
    <div class="folder-overlay" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="folder-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label={folder.name} onKeyDown={onKeyDown}>
        <input
          class="folder-name"
          aria-label={t('folderName')}
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
          }}
        />
        <Grid data={data} container={folder.id} ids={folder.shortcutIds} actions={props.actions} columns={Math.min(5, data.settings.gridColumns)} />
      </div>
    </div>
  );
}
