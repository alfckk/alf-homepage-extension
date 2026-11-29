import { describe, expect, it } from 'vitest';
import {
  addShortcut,
  combine,
  containerOf,
  createEmptyData,
  createSeedData,
  createShortcut,
  deleteFolder,
  deleteShortcut,
  moveShortcut,
  moveToNewFolder,
  normalize,
  nudgeItem,
  renameFolder,
  updateShortcut,
} from '../../src/storage/ops';
import type { AppData } from '../../src/storage/schema';

/** Root: a, b, c, d. Then a+b combined into folder F at a's position. */
function setup() {
  let data = createEmptyData();
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((n) => createShortcut(`https://${n}.com/`));
  for (const s of [a, b, c, d]) data = addShortcut(data, s);
  return { data, a: a.id, b: b.id, c: c.id, d: d.id };
}

function withFolder() {
  const s = setup();
  const data = combine(s.data, s.b, s.a, 'F');
  const folderId = data.layout.root[0];
  return { ...s, data, f: folderId };
}

/** Every shortcut appears exactly once across the root grid and all folders. */
function assertInvariant(data: AppData) {
  const placed = [...data.layout.root.filter((id) => data.shortcuts[id]), ...Object.values(data.folders).flatMap((f) => f.shortcutIds)];
  expect(placed.sort()).toEqual(Object.keys(data.shortcuts).sort());
  for (const f of Object.values(data.folders)) {
    expect(data.layout.root).toContain(f.id);
    expect(f.shortcutIds.length).toBeGreaterThan(0);
    for (const sid of f.shortcutIds) expect(data.folders[sid]).toBeUndefined();
  }
}

describe('shortcuts in the root grid', () => {
  it('adds, updates and deletes', () => {
    const { data, a } = setup();
    expect(data.layout.root).toHaveLength(4);
    expect(data.shortcuts[a].title).toBe('A');
    const updated = updateShortcut(data, a, { title: 'Alpha' });
    expect(updated.shortcuts[a].title).toBe('Alpha');
    const deleted = deleteShortcut(updated, a);
    expect(deleted.shortcuts[a]).toBeUndefined();
    expect(deleted.layout.root).not.toContain(a);
    assertInvariant(deleted);
  });

  it('reorders and nudges', () => {
    const { data, a, b, c, d } = setup();
    expect(moveShortcut(data, a, null, 2).layout.root).toEqual([b, c, a, d]);
    expect(moveShortcut(data, d, null, 0).layout.root).toEqual([d, a, b, c]);
    expect(nudgeItem(data, a, 'right').layout.root).toEqual([b, a, c, d]);
    expect(nudgeItem(data, a, 'left')).toBe(data);
  });
});

describe('folders', () => {
  it('dropping a shortcut onto another creates a folder at the target position', () => {
    const { data, a, b, c, d, f } = withFolder();
    expect(data.layout.root).toEqual([f, c, d]);
    expect(data.folders[f]).toMatchObject({ name: 'F', shortcutIds: [a, b] });
    expect(containerOf(data, b)).toBe(f);
    assertInvariant(data);
  });

  it('dropping onto a folder moves the shortcut inside; folders cannot be dragged into anything', () => {
    const { data, c, d, f } = withFolder();
    const next = combine(data, c, f, 'X');
    expect(next.folders[f].shortcutIds).toHaveLength(3);
    expect(next.layout.root).toEqual([f, d]);
    expect(combine(data, f, d, 'X')).toBe(data);
    expect(moveShortcut(data, f, f)).toBe(data);
    assertInvariant(next);
  });

  it('only shortcuts in the root grid can be combine targets (no nested folders)', () => {
    const { data, a, c } = withFolder();
    expect(combine(data, c, a, 'X')).toBe(data);
  });

  it('moves shortcuts into, within and out of folders', () => {
    const { data, a, b, c, d, f } = withFolder();
    const inside = moveShortcut(data, c, f, 0);
    expect(inside.folders[f].shortcutIds).toEqual([c, a, b]);
    const reordered = moveShortcut(inside, c, f, 2);
    expect(reordered.folders[f].shortcutIds).toEqual([a, b, c]);
    const out = moveShortcut(reordered, a, null, 0);
    expect(out.layout.root).toEqual([a, f, d]);
    expect(out.folders[f].shortcutIds).toEqual([b, c]);
    assertInvariant(out);
  });

  it('removes a folder when its last shortcut leaves', () => {
    const { data, a, b, f } = withFolder();
    let next = moveShortcut(data, a, null);
    next = moveShortcut(next, b, null);
    expect(next.folders[f]).toBeUndefined();
    expect(next.layout.root).not.toContain(f);
    const viaDelete = deleteShortcut(deleteShortcut(data, a), b);
    expect(viaDelete.folders[f]).toBeUndefined();
    assertInvariant(next);
  });

  it('dragging a folder shortcut onto a root shortcut creates a new folder', () => {
    const { data, a, c, d, f } = withFolder();
    const next = combine(data, a, d, 'New');
    const newFolder = next.layout.root[2];
    expect(next.folders[newFolder].shortcutIds).toEqual([d, a]);
    expect(next.folders[f].shortcutIds).toHaveLength(1);
    expect(next.layout.root).toEqual([f, c, newFolder]);
    assertInvariant(next);
  });

  it('wraps a shortcut in a new folder from the menu', () => {
    const { data, c, d } = setup();
    const next = moveToNewFolder(data, c, 'Solo');
    const fid = next.layout.root[2];
    expect(next.folders[fid]).toMatchObject({ name: 'Solo', shortcutIds: [c] });
    expect(next.layout.root[3]).toBe(d);
    assertInvariant(next);
  });

  it('renames (ignoring blanks)', () => {
    const { data, f } = withFolder();
    expect(renameFolder(data, f, '  Work ').folders[f].name).toBe('Work');
    expect(renameFolder(data, f, '   ')).toBe(data);
  });

  it('deletes a folder moving its shortcuts back to the grid in place', () => {
    const { data, a, b, c, d, f } = withFolder();
    const next = deleteFolder(data, f, 'move-to-root');
    expect(next.layout.root).toEqual([a, b, c, d]);
    expect(next.folders[f]).toBeUndefined();
    assertInvariant(next);
  });

  it('deletes a folder together with its shortcuts', () => {
    const { data, a, b, c, d, f } = withFolder();
    const next = deleteFolder(data, f, 'delete-shortcuts');
    expect(next.layout.root).toEqual([c, d]);
    expect(next.shortcuts[a]).toBeUndefined();
    expect(next.shortcuts[b]).toBeUndefined();
    assertInvariant(next);
  });

  it('nudges a folder tile within the grid', () => {
    const { data, c, d, f } = withFolder();
    expect(nudgeItem(data, f, 'right').layout.root).toEqual([c, f, d]);
  });
});

describe('normalize', () => {
  it('repairs duplicates, dangling ids, orphans, nesting and empty folders', () => {
    const { data, a, b, c, d, f } = withFolder();
    const broken: AppData = {
      ...data,
      layout: { root: [f, c, 'ghost', c, b, 'emptyFolder'] },
      folders: {
        ...data.folders,
        [f]: { ...data.folders[f], shortcutIds: [a, b, 'missing', a, f] },
        emptyFolder: { id: 'emptyFolder', name: 'E', shortcutIds: [], updatedAt: 0 },
        stray: { id: 'stray', name: 'S', shortcutIds: [c], updatedAt: 0 },
      },
    };
    const fixed = normalize(broken);
    expect(fixed.layout.root).toEqual([f, c, b, d]);
    expect(fixed.folders[f].shortcutIds).toEqual([a]);
    expect(fixed.folders.emptyFolder).toBeUndefined();
    expect(fixed.folders.stray).toBeUndefined();
    assertInvariant(fixed);
  });

  it('seed data has root shortcuts and two folders', () => {
    const seed = createSeedData({ work: '工作', learn: '學習' });
    const folders = seed.layout.root.filter((id) => seed.folders[id]).map((id) => seed.folders[id].name);
    expect(folders).toEqual(['工作', '學習']);
    expect(normalize(seed)).toEqual(seed);
    assertInvariant(seed);
  });
});
