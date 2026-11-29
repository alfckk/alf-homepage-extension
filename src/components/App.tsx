import { useEffect, useState } from 'preact/hooks';
import type { AppData, Folder, Shortcut } from '../storage/schema';
import { appData, commit, restore, showToast } from '../store';
import {
  addShortcut,
  combine,
  containerOf,
  createShortcut,
  deleteFolder,
  deleteShortcut,
  moveShortcut,
  moveToNewFolder,
  nudgeItem,
  renameFolder,
  updateShortcut,
  type ContainerId,
} from '../storage/ops';
import { loadBackgroundImage } from '../lib/bgImage';
import { FolderOverlay, Grid, type GridActions } from './Grid';
import { beginPointerDrag, type DragHandlers } from './dnd';
import { ShortcutEditor, type ShortcutDraft } from './ShortcutEditor';
import { DeleteFolderDialog, FolderNameDialog } from './FolderDialogs';
import { SettingsPanel } from './SettingsPanel';
import { Clock, SearchBar } from './Widgets';
import { ContextMenu, Icon, Toast, type MenuItem } from './common';
import { t } from '../lib/i18n';

type DialogState =
  | { kind: 'shortcut'; shortcut?: Shortcut; container: ContainerId }
  | { kind: 'rename-folder'; folder: Folder }
  | { kind: 'delete-folder'; folder: Folder }
  | null;

type MenuState = { x: number; y: number; items: MenuItem[] } | null;

function useTheme(data: AppData) {
  const { theme, background } = data.settings;
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    };
    apply();
    localStorage.setItem('alf-theme', theme);
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem('alf-bg', background.type === 'color' ? background.color : background.type === 'gradient' ? background.gradient : '#222');
  }, [background.type, background.color, background.gradient]);
}

function Background({ data }: { data: AppData }) {
  const bg = data.settings.background;
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  useEffect(() => {
    if (bg.type !== 'image') return;
    let url: string | null = null;
    let cancelled = false;
    void loadBackgroundImage().then((blob) => {
      if (cancelled || !blob) return setImageUrl(null);
      url = URL.createObjectURL(blob);
      setImageUrl(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [bg.type, bg.imageVersion]);

  // A synced device may say "image" without having the image locally; fall back to the gradient.
  const style =
    bg.type === 'color' ? { background: bg.color } : bg.type === 'image' && imageUrl ? { backgroundImage: `url("${imageUrl}")` } : { background: bg.gradient };
  return (
    <div class="bg" aria-hidden="true">
      <div class="bg-layer" style={{ ...style, filter: bg.blur ? `blur(${bg.blur}px)` : undefined, transform: bg.blur ? 'scale(1.05)' : undefined }} />
      <div class="bg-dim" style={{ opacity: bg.dim / 100 }} />
    </div>
  );
}

export function App() {
  const data = appData.value;
  return data ? <Home data={data} /> : null;
}

function Home({ data }: { data: AppData }) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [menu, setMenu] = useState<MenuState>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);

  useTheme(data);
  const s = data.settings;
  const openFolder = openFolderId ? data.folders[openFolderId] : undefined;

  const withUndo = (message: string, update: (d: AppData) => AppData) => {
    const snapshot = data;
    commit(update);
    showToast(message, { label: t('undo'), run: () => restore(snapshot) });
  };

  const dragHandlers: DragHandlers = {
    onDrop: ({ id, target }) => {
      if (target.kind === 'combine') commit((d) => combine(d, id, target.targetId, t('newFolderName')));
      else commit((d) => moveShortcut(d, id, target.container, target.index));
    },
    onLeaveFolder: () => setOpenFolderId(null),
  };

  const focusItem = (id: string) =>
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.tile[data-id="${id}"] .tile-link`)?.focus());

  const actions: GridActions = {
    onAddShortcut: (container) => setDialog({ kind: 'shortcut', container }),
    onOpenFolder: setOpenFolderId,
    onNudge: (id, dir) => {
      commit((d) => nudgeItem(d, id, dir));
      focusItem(id);
    },
    onDragStart: (e, item, el) => beginPointerDrag(e, item, el, dragHandlers),
    onShortcutMenu: (sc, x, y) => {
      const current = containerOf(data, sc.id) ?? null;
      const folders = data.layout.root.filter((id) => data.folders[id] && id !== current);
      setMenu({
        x,
        y,
        items: [
          { label: t('edit'), onSelect: () => setDialog({ kind: 'shortcut', shortcut: sc, container: current }) },
          { label: t('moveToFolder'), heading: true },
          ...folders.map((fid) => ({ label: data.folders[fid].name, indent: true, onSelect: () => commit((d) => moveShortcut(d, sc.id, fid)) })),
          { label: `＋ ${t('moveToNewFolder')}`, indent: true, onSelect: () => commit((d) => moveToNewFolder(d, sc.id, t('newFolderName'))) },
          ...(current !== null
            ? [
                {
                  label: t('moveOutOfFolder'),
                  onSelect: () => commit((d) => moveShortcut(d, sc.id, null, d.layout.root.indexOf(current) + 1)),
                },
              ]
            : []),
          { label: t('delete'), danger: true, onSelect: () => withUndo(t('shortcutDeleted', sc.title), (d) => deleteShortcut(d, sc.id)) },
        ],
      });
    },
    onFolderMenu: (folder, x, y) =>
      setMenu({
        x,
        y,
        items: [
          { label: t('openFolder'), onSelect: () => setOpenFolderId(folder.id) },
          { label: t('addShortcut'), onSelect: () => setDialog({ kind: 'shortcut', container: folder.id }) },
          { label: t('rename'), onSelect: () => setDialog({ kind: 'rename-folder', folder }) },
          { label: t('deleteFolder'), danger: true, onSelect: () => setDialog({ kind: 'delete-folder', folder }) },
        ],
      }),
  };

  const saveShortcut = (draft: ShortcutDraft) => {
    if (dialog?.kind !== 'shortcut') return;
    const existing = dialog.shortcut;
    if (existing) {
      commit((d) => {
        let next = updateShortcut(d, existing.id, { url: draft.url, title: draft.title, icon: draft.icon });
        if (containerOf(next, existing.id) !== draft.container) next = moveShortcut(next, existing.id, draft.container);
        return next;
      });
    } else {
      commit((d) => addShortcut(d, createShortcut(draft.url, draft.title, draft.icon), draft.container));
    }
    setDialog(null);
  };

  return (
    <div class={`app tile-${s.tileSize}`}>
      <Background data={data} />
      <button class="settings-btn icon-btn" aria-label={t('settings')} title={t('settings')} aria-expanded={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>
        <Icon name="gear" />
      </button>

      <main class="main" inert={Boolean(openFolder)}>
        {s.clock.enabled && <Clock settings={s} />}
        {s.search.enabled && <SearchBar settings={s} />}
        <Grid data={data} container={null} ids={data.layout.root} actions={actions} columns={s.gridColumns} />
      </main>

      {openFolder && (
        <FolderOverlay
          key={openFolder.id}
          data={data}
          folder={openFolder}
          actions={actions}
          onRename={(name) => commit((d) => renameFolder(d, openFolder.id, name))}
          onClose={() => setOpenFolderId(null)}
        />
      )}
      {settingsOpen && <SettingsPanel data={data} onClose={() => setSettingsOpen(false)} />}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}

      {dialog?.kind === 'shortcut' && (
        <ShortcutEditor data={data} shortcut={dialog.shortcut} container={dialog.container} onSave={saveShortcut} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'rename-folder' && (
        <FolderNameDialog
          initial={dialog.folder.name}
          onClose={() => setDialog(null)}
          onSave={(name) => {
            commit((d) => renameFolder(d, dialog.folder.id, name));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'delete-folder' && (
        <DeleteFolderDialog
          folder={dialog.folder}
          onClose={() => setDialog(null)}
          onConfirm={(mode) => {
            setDialog(null);
            if (openFolderId === dialog.folder.id) setOpenFolderId(null);
            withUndo(t('folderDeleted', dialog.folder.name), (d) => deleteFolder(d, dialog.folder.id, mode));
          }}
        />
      )}
      <Toast />
    </div>
  );
}
