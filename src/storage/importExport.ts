import { ExportFileSchema, type AppData, type ExportFile } from './schema';
import { migrate } from './migrations';
import { addShortcut, createFolder, normalize } from './ops';
import { hostnameOf } from '../lib/url';

export function toExportFile(data: AppData, includeUploads = true): ExportFile {
  const shortcuts = Object.values(data.shortcuts).map((s) =>
    !includeUploads && s.icon.type === 'upload' ? { ...s, icon: { type: 'auto' as const } } : s,
  );
  return {
    app: 'alf-newtab',
    schemaVersion: data.schemaVersion,
    exportedAt: new Date().toISOString(),
    settings: data.settings,
    layout: data.layout,
    folders: data.layout.root.filter((id) => data.folders[id]).map((id) => data.folders[id]),
    shortcuts,
  };
}

export function exportFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `alf-newtab-backup-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}.json`;
}

/** Validates and migrates an export file (current or older schema) into AppData. Throws on malformed input. */
export function parseExportFile(text: string): AppData {
  const file = ExportFileSchema.parse(JSON.parse(text));
  const byId = (list: unknown[] = []) => Object.fromEntries((list as { id: string }[]).map((x) => [x.id, x]));
  return migrate({
    schemaVersion: file.schemaVersion,
    updatedAt: Date.now(),
    settings: file.settings,
    layout: file.layout,
    ...(file.groups ? { groups: byId(file.groups) } : {}),
    folders: byId(file.folders),
    shortcuts: byId(file.shortcuts),
  });
}

function urlKey(url: string): string {
  return hostnameOf(url) + new URL(url, 'https://x').pathname.replace(/\/$/, '');
}

/**
 * Merges imported data into current data. Folders are matched by name (case-insensitive); shortcuts
 * whose URL already exists anywhere are skipped. Current settings are kept.
 */
export function mergeData(current: AppData, incoming: AppData): AppData {
  let data = current;
  const existing = new Set(Object.values(current.shortcuts).map((s) => urlKey(s.url)));
  const uniqueId = (id: string) => (data.shortcuts[id] || data.folders[id] ? `${id}-${Date.now().toString(36)}` : id);

  for (const rid of incoming.layout.root) {
    const folder = incoming.folders[rid];
    const ids = folder ? folder.shortcutIds : [rid];
    let target: string | null = null;
    if (folder) {
      const match = Object.values(data.folders).find((f) => f.name.trim().toLowerCase() === folder.name.trim().toLowerCase());
      if (match) target = match.id;
    }
    for (const sid of ids) {
      const s = incoming.shortcuts[sid];
      if (!s || existing.has(urlKey(s.url))) continue;
      existing.add(urlKey(s.url));
      if (folder && target === null) {
        const f = createFolder(folder.name);
        data = { ...data, folders: { ...data.folders, [f.id]: f }, layout: { root: [...data.layout.root, f.id] } };
        target = f.id;
      }
      data = addShortcut(data, { ...s, id: uniqueId(s.id) }, target);
    }
  }
  return normalize({ ...data, updatedAt: Date.now() });
}
