import { describe, expect, it } from 'vitest';
import { migrate, MigrationError } from '../../src/storage/migrations';
import { exportFileName, mergeData, parseExportFile, toExportFile } from '../../src/storage/importExport';
import { addShortcut, createFolder, createSeedData, createShortcut, updateShortcut } from '../../src/storage/ops';
import { SCHEMA_VERSION, type AppData } from '../../src/storage/schema';

const v1Data = {
  schemaVersion: 1,
  updatedAt: 123,
  settings: { theme: 'dark', groupDisplay: 'tabs' },
  layout: { groupOrder: ['work', 'home', 'empty'], defaultGroupId: 'home', activeGroupId: 'work' },
  groups: {
    home: { id: 'home', name: '首頁', shortcutIds: ['s1', 's2'], collapsed: false, updatedAt: 1 },
    work: { id: 'work', name: '工作', shortcutIds: ['s3'], collapsed: true, updatedAt: 2 },
    empty: { id: 'empty', name: 'Empty', shortcutIds: [], collapsed: false, updatedAt: 3 },
  },
  shortcuts: {
    s1: { id: 's1', title: 'A', url: 'https://a.com/', icon: { type: 'auto' }, createdAt: 0, updatedAt: 0 },
    s2: { id: 's2', title: 'B', url: 'https://b.com/', icon: { type: 'auto' }, createdAt: 0, updatedAt: 0 },
    s3: { id: 's3', title: 'C', url: 'https://c.com/', icon: { type: 'auto' }, createdAt: 0, updatedAt: 0 },
  },
};

describe('migrations', () => {
  it('v1 groups -> v2 folders: default group becomes the grid, other groups become folders', () => {
    const data = migrate(v1Data);
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(data.layout.root).toEqual(['s1', 's2', 'work']);
    expect(data.folders.work).toMatchObject({ name: '工作', shortcutIds: ['s3'] });
    expect(data.folders.empty).toBeUndefined();
    expect(data.settings.theme).toBe('dark');
    expect(data.settings).not.toHaveProperty('groupDisplay');
    expect(data).not.toHaveProperty('groups');
    expect(data.updatedAt).toBe(123);
  });

  it('upgrades v0 (array-shaped) data all the way', () => {
    const data = migrate({
      groups: [
        { id: 'g1', name: 'Home', shortcutIds: ['s1'] },
        { id: 'g2', name: 'Other', shortcutIds: ['s2'] },
      ],
      shortcuts: [
        { id: 's1', title: 'A', url: 'https://a.com/' },
        { id: 's2', title: 'B', url: 'https://b.com/' },
      ],
      layout: { groupOrder: ['g1', 'g2'] },
    });
    expect(data.layout.root).toEqual(['s1', 'g2']);
    expect(data.folders.g2.shortcutIds).toEqual(['s2']);
    expect(data.shortcuts.s1.icon).toEqual({ type: 'auto' });
    expect(data.settings.syncEnabled).toBe(true);
  });

  it('rejects data from a newer version and garbage', () => {
    expect(() => migrate({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(MigrationError);
    expect(() => migrate(null)).toThrow(MigrationError);
    expect(() => migrate({ schemaVersion: SCHEMA_VERSION, settings: { theme: 'neon' } })).toThrow();
  });
});

describe('import / export', () => {
  it('round-trips through the export file', () => {
    const seed = createSeedData({ work: 'Work', learn: 'Learn' });
    const file = toExportFile(seed);
    expect(file.app).toBe('alf-newtab');
    expect(file.folders.map((f) => f.name)).toEqual(['Work', 'Learn']);
    const parsed = parseExportFile(JSON.stringify(file));
    expect(parsed.folders).toEqual(seed.folders);
    expect(parsed.shortcuts).toEqual(seed.shortcuts);
    expect(parsed.layout).toEqual(seed.layout);
  });

  it('imports a v1 (groups) export file into folders', () => {
    const file = {
      app: 'alf-newtab',
      schemaVersion: 1,
      exportedAt: '2026-11-29T00:00:00.000Z',
      settings: v1Data.settings,
      layout: v1Data.layout,
      groups: Object.values(v1Data.groups),
      shortcuts: Object.values(v1Data.shortcuts),
    };
    const data = parseExportFile(JSON.stringify(file));
    expect(data.layout.root).toEqual(['s1', 's2', 'work']);
    expect(data.folders.work.shortcutIds).toEqual(['s3']);
  });

  it('can strip uploaded icons from exports', () => {
    let seed = createSeedData({ work: 'Work', learn: 'Learn' });
    const id = Object.keys(seed.shortcuts)[0];
    seed = updateShortcut(seed, id, { icon: { type: 'upload', value: 'data:image/png;base64,AAA' } });
    expect(toExportFile(seed, false).shortcuts.find((s) => s.id === id)?.icon).toEqual({ type: 'auto' });
    expect(toExportFile(seed, true).shortcuts.find((s) => s.id === id)?.icon.type).toBe('upload');
  });

  it('rejects invalid files', () => {
    expect(() => parseExportFile('{')).toThrow();
    expect(() => parseExportFile(JSON.stringify({ app: 'other' }))).toThrow();
  });

  it('merges by folder name and de-duplicates by URL', () => {
    const current = createSeedData({ work: 'Work', learn: 'Learn' });
    let incoming: AppData = createSeedData({ work: 'work', learn: 'Hobby' });
    const hobby = incoming.layout.root.find((id) => incoming.folders[id]?.name === 'Hobby')!;
    incoming = addShortcut(incoming, createShortcut('https://new-site.com/', 'New'), hobby);
    incoming = addShortcut(incoming, createShortcut('https://root-new.com/', 'RootNew'));
    const dupOnly = createFolder('OnlyDups');
    incoming = { ...incoming, folders: { ...incoming.folders, [dupOnly.id]: dupOnly }, layout: { root: [...incoming.layout.root, dupOnly.id] } };
    incoming = addShortcut(incoming, createShortcut('https://www.google.com', 'Dup'), dupOnly.id);

    const merged = mergeData(current, incoming);
    const names = merged.layout.root.filter((id) => merged.folders[id]).map((id) => merged.folders[id].name);
    expect(names).toEqual(['Work', 'Learn', 'Hobby']);
    const urls = Object.values(merged.shortcuts).map((s) => s.url);
    expect(urls.filter((u) => u === 'https://www.google.com/')).toHaveLength(1);
    expect(urls).toContain('https://new-site.com/');
    expect(merged.layout.root.map((id) => merged.shortcuts[id]?.title)).toContain('RootNew');
    expect(merged.settings).toEqual(current.settings);
  });

  it('names export files by date', () => {
    expect(exportFileName(new Date(2026, 10, 9))).toBe('alf-newtab-backup-20261109.json');
  });
});
