import { createId, moveItem as moveInArray } from '../lib/misc';
import { titleFromUrl } from '../lib/url';
import { defaultSettings, SCHEMA_VERSION, type AppData, type Folder, type Icon, type Settings, type Shortcut } from './schema';

/** null = the home grid (root); otherwise a folder id. */
export type ContainerId = string | null;

const now = () => Date.now();

export function createFolder(name: string, shortcutIds: string[] = [], t = now()): Folder {
  return { id: createId(), name, shortcutIds, updatedAt: t };
}

export function createShortcut(url: string, title?: string, icon: Icon = { type: 'auto' }, t = now()): Shortcut {
  return { id: createId(), url, title: title?.trim() || titleFromUrl(url), icon, createdAt: t, updatedAt: t };
}

export function createEmptyData(): AppData {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: now(), settings: defaultSettings(), layout: { root: [] }, folders: {}, shortcuts: {} };
}

export function createSeedData(names: { work: string; learn: string }): AppData {
  let data = createEmptyData();
  const add = (container: ContainerId, url: string, title: string) => {
    data = addShortcut(data, createShortcut(url, title), container);
  };
  add(null, 'https://www.google.com/', 'Google');
  add(null, 'https://www.youtube.com/', 'YouTube');
  add(null, 'https://github.com/', 'GitHub');
  const work = createFolder(names.work);
  const learn = createFolder(names.learn);
  data = { ...data, folders: { [work.id]: work, [learn.id]: learn }, layout: { root: [...data.layout.root, work.id, learn.id] } };
  add(work.id, 'https://mail.google.com/', 'Gmail');
  add(work.id, 'https://calendar.google.com/', 'Calendar');
  add(work.id, 'https://www.notion.so/', 'Notion');
  add(work.id, 'https://drive.google.com/', 'Drive');
  add(learn.id, 'https://www.wikipedia.org/', 'Wikipedia');
  add(learn.id, 'https://developer.mozilla.org/', 'MDN');
  add(learn.id, 'https://stackoverflow.com/', 'Stack Overflow');
  return data;
}

export const isFolder = (data: AppData, id: string) => Boolean(data.folders[id]);

/**
 * Repairs referential integrity: every shortcut is in the root grid or exactly one folder, folders
 * only live in the root grid (no nesting), and empty folders disappear.
 */
export function normalize(data: AppData): AppData {
  const shortcuts: Record<string, Shortcut> = {};
  for (const [id, s] of Object.entries(data.shortcuts)) shortcuts[id] = { ...s, id };
  const rawFolders: Record<string, Folder> = {};
  for (const [id, f] of Object.entries(data.folders)) if (!shortcuts[id]) rawFolders[id] = { ...f, id };

  const seen = new Set<string>();
  const root: string[] = [];
  for (const id of data.layout.root) {
    if (seen.has(id)) continue;
    if (shortcuts[id] || rawFolders[id]) {
      seen.add(id);
      root.push(id);
    }
  }
  for (const id of Object.keys(rawFolders)) if (!seen.has(id)) (seen.add(id), root.push(id));

  const folders: Record<string, Folder> = {};
  for (const id of root) {
    const f = rawFolders[id];
    if (!f) continue;
    const ids: string[] = [];
    for (const sid of f.shortcutIds) {
      if (!shortcuts[sid] || seen.has(sid)) continue;
      seen.add(sid);
      ids.push(sid);
    }
    if (ids.length) folders[id] = ids.length === f.shortcutIds.length ? f : { ...f, shortcutIds: ids };
  }
  for (const sid of Object.keys(shortcuts)) if (!seen.has(sid)) root.push(sid);

  return { ...data, shortcuts, folders, layout: { root: root.filter((id) => shortcuts[id] || folders[id]) } };
}

export function containerOf(data: AppData, shortcutId: string): ContainerId | undefined {
  if (data.layout.root.includes(shortcutId)) return null;
  return Object.values(data.folders).find((f) => f.shortcutIds.includes(shortcutId))?.id;
}

export function itemsOf(data: AppData, container: ContainerId): string[] {
  return container === null ? data.layout.root : (data.folders[container]?.shortcutIds ?? []);
}

function touch(data: AppData): AppData {
  return { ...data, updatedAt: now() };
}

function setItems(data: AppData, container: ContainerId, ids: string[]): AppData {
  if (container === null) return { ...data, layout: { ...data.layout, root: ids } };
  const f = data.folders[container];
  if (!f) return data;
  return { ...data, folders: { ...data.folders, [container]: { ...f, shortcutIds: ids, updatedAt: now() } } };
}

/** Removes a folder that has become empty from the root grid. */
function dropIfEmpty(data: AppData, container: ContainerId): AppData {
  if (container === null) return data;
  const f = data.folders[container];
  if (!f || f.shortcutIds.length) return data;
  const { [container]: _removed, ...folders } = data.folders;
  return { ...data, folders, layout: { ...data.layout, root: data.layout.root.filter((id) => id !== container) } };
}

export function addShortcut(data: AppData, shortcut: Shortcut, container: ContainerId = null, index?: number): AppData {
  const target = container !== null && data.folders[container] ? container : null;
  const ids = itemsOf(data, target).slice();
  ids.splice(index ?? ids.length, 0, shortcut.id);
  return touch(setItems({ ...data, shortcuts: { ...data.shortcuts, [shortcut.id]: shortcut } }, target, ids));
}

export function updateShortcut(data: AppData, id: string, patch: Partial<Omit<Shortcut, 'id'>>): AppData {
  const s = data.shortcuts[id];
  if (!s) return data;
  return touch({ ...data, shortcuts: { ...data.shortcuts, [id]: { ...s, ...patch, updatedAt: now() } } });
}

export function deleteShortcut(data: AppData, id: string): AppData {
  if (!data.shortcuts[id]) return data;
  const container = containerOf(data, id);
  const { [id]: _removed, ...shortcuts } = data.shortcuts;
  let next: AppData = { ...data, shortcuts };
  if (container !== undefined) {
    next = setItems(next, container, itemsOf(next, container).filter((sid) => sid !== id));
    next = dropIfEmpty(next, container);
  }
  return touch(next);
}

/**
 * Moves a root item (shortcut or folder) or a folder's shortcut to `to` at `index`, where `index` is
 * the position among the target's items with the moved item already taken out. Folders can only
 * move within the root grid.
 */
export function moveShortcut(data: AppData, id: string, to: ContainerId, index?: number): AppData {
  const folderMove = isFolder(data, id);
  if (folderMove && to !== null) return data;
  if (to !== null && !data.folders[to]) return data;
  const from = folderMove ? null : containerOf(data, id);
  if (from === undefined) return data;

  if (from === to) {
    const ids = itemsOf(data, from);
    const fromIndex = ids.indexOf(id);
    const target = Math.min(index ?? ids.length - 1, ids.length - 1);
    if (fromIndex === target) return data;
    return touch(setItems(data, from, moveInArray(ids, fromIndex, target)));
  }
  let next = setItems(data, from, itemsOf(data, from).filter((sid) => sid !== id));
  const ids = itemsOf(next, to).slice();
  ids.splice(index ?? ids.length, 0, id);
  next = setItems(next, to, ids);
  return touch(dropIfEmpty(next, from));
}

/**
 * Drops `draggedId` onto `targetId` in the root grid: onto a folder moves it inside; onto another
 * shortcut creates a folder containing both at the target's position.
 */
export function combine(data: AppData, draggedId: string, targetId: string, folderName: string): AppData {
  if (draggedId === targetId || !data.shortcuts[draggedId] || isFolder(data, draggedId)) return data;
  if (isFolder(data, targetId)) return moveShortcut(data, draggedId, targetId);
  if (!data.shortcuts[targetId] || containerOf(data, targetId) !== null) return data;

  const from = containerOf(data, draggedId);
  if (from === undefined) return data;
  let next = setItems(data, from, itemsOf(data, from).filter((sid) => sid !== draggedId));
  next = dropIfEmpty(next, from);
  const folder = createFolder(folderName, [targetId, draggedId]);
  const root = next.layout.root.map((id) => (id === targetId ? folder.id : id));
  return touch({ ...next, folders: { ...next.folders, [folder.id]: folder }, layout: { ...next.layout, root } });
}

/** Wraps a single shortcut in a new folder at its current position (keyboard/menu alternative to dragging). */
export function moveToNewFolder(data: AppData, shortcutId: string, folderName: string): AppData {
  const from = containerOf(data, shortcutId);
  if (from === undefined) return data;
  const folder = createFolder(folderName, [shortcutId]);
  let next: AppData = { ...data, folders: { ...data.folders, [folder.id]: folder } };
  if (from === null) {
    next = setItems(next, null, next.layout.root.map((id) => (id === shortcutId ? folder.id : id)));
  } else {
    next = setItems(next, from, itemsOf(next, from).filter((sid) => sid !== shortcutId));
    const root = next.layout.root.slice();
    root.splice(root.indexOf(from) + 1, 0, folder.id);
    next = dropIfEmpty(setItems(next, null, root), from);
  }
  return touch(next);
}

/** Keyboard alternative to dragging: shift one step left/right within the item's container. */
export function nudgeItem(data: AppData, id: string, direction: 'left' | 'right'): AppData {
  const container = isFolder(data, id) ? null : containerOf(data, id);
  if (container === undefined) return data;
  const ids = itemsOf(data, container);
  const target = ids.indexOf(id) + (direction === 'left' ? -1 : 1);
  if (target < 0 || target >= ids.length) return data;
  return moveShortcut(data, id, container, target);
}

export function renameFolder(data: AppData, id: string, name: string): AppData {
  const f = data.folders[id];
  const trimmed = name.trim();
  if (!f || !trimmed || trimmed === f.name) return data;
  return touch({ ...data, folders: { ...data.folders, [id]: { ...f, name: trimmed, updatedAt: now() } } });
}

/** `move-to-root` puts the folder's shortcuts back into the grid where the folder was. */
export function deleteFolder(data: AppData, id: string, mode: 'move-to-root' | 'delete-shortcuts'): AppData {
  const f = data.folders[id];
  if (!f) return data;
  const { [id]: _removed, ...folders } = data.folders;
  let shortcuts = data.shortcuts;
  let root: string[];
  if (mode === 'delete-shortcuts') {
    shortcuts = { ...shortcuts };
    for (const sid of f.shortcutIds) delete shortcuts[sid];
    root = data.layout.root.filter((x) => x !== id);
  } else {
    root = data.layout.root.flatMap((x) => (x === id ? f.shortcutIds : [x]));
  }
  return touch({ ...data, folders, shortcuts, layout: { ...data.layout, root } });
}

export function updateSettings(data: AppData, patch: Partial<Settings>): AppData {
  return touch({ ...data, settings: { ...data.settings, ...patch } });
}
