import { describe, expect, it } from 'vitest';
import {
  adoptRemote,
  checkQuota,
  decodeFromSync,
  encodeForSync,
  LOCAL_DATA_KEY,
  LOCAL_STATUS_KEY,
  pushToSync,
  reconcile,
  SYNC_QUOTA_BYTES_PER_ITEM,
} from '../../src/storage/sync';
import { addShortcut, createSeedData, createShortcut, deleteShortcut, updateSettings, updateShortcut } from '../../src/storage/ops';
import { FakeStorageArea, installFakeChrome } from '../fakeChrome';
import type { AppData } from '../../src/storage/schema';

const seed = (t = 1000): AppData => ({ ...createSeedData({ work: 'Work', learn: 'Learn' }), updatedAt: t });
const areas = () => {
  const fake = installFakeChrome();
  return { local: fake.storage.local as FakeStorageArea, sync: fake.storage.sync as FakeStorageArea };
};

describe('sync codec', () => {
  it('splits data into small per-item keys and round-trips', () => {
    const data = seed();
    const items = encodeForSync(data);
    expect(Object.keys(items)).toEqual(expect.arrayContaining(['meta', 'settings', 'layout']));
    expect(Object.keys(items).filter((k) => k.startsWith('s:'))).toHaveLength(Object.keys(data.shortcuts).length);
    expect(Object.keys(items).filter((k) => k.startsWith('f:'))).toHaveLength(2);
    expect(items.layout).toEqual(data.layout);
    const decoded = decodeFromSync(items)!;
    expect(decoded.folders).toEqual(data.folders);
    expect(decoded.layout).toEqual(data.layout);
    expect(decoded.shortcuts).toEqual(data.shortcuts);
    expect(decoded.updatedAt).toBe(data.updatedAt);
  });

  it('keeps device-local data out of sync and restores it on adopt', () => {
    let data = seed();
    const id = Object.keys(data.shortcuts)[0];
    data = updateShortcut(data, id, { icon: { type: 'upload', value: 'data:image/png;base64,AAAA' } });
    data = updateSettings(data, { syncEnabled: true });
    const items = encodeForSync(data);
    expect((items[`s:${id}`] as { icon: unknown }).icon).toEqual({ type: 'auto' });
    expect(items.settings).not.toHaveProperty('syncEnabled');
    const adopted = adoptRemote(data, decodeFromSync(items)!);
    expect(adopted.shortcuts[id].icon.type).toBe('upload');
  });

  it('returns null without meta and flags oversized items', () => {
    expect(decodeFromSync({})).toBeNull();
    const huge = { 's:x': { title: 'x'.repeat(SYNC_QUOTA_BYTES_PER_ITEM) } };
    expect(checkQuota(huge)).toMatchObject({ ok: false, oversized: ['s:x'] });
    expect(checkQuota(encodeForSync(seed())).ok).toBe(true);
  });

  it('fits several hundred shortcuts in the sync quota', () => {
    let data = seed();
    for (let i = 0; i < 250; i++) data = addShortcut(data, createShortcut(`https://site-${i}.example.com/`));
    expect(checkQuota(encodeForSync(data)).ok).toBe(true);
  });
});

describe('sync schema upgrade', () => {
  it('decodes v1 group keys from an older device and cleans them up on the next push', async () => {
    const { sync } = areas();
    await sync.set({
      meta: { schemaVersion: 1, updatedAt: 500 },
      settings: {},
      layout: { groupOrder: ['home', 'work'], defaultGroupId: 'home' },
      'g:home': { id: 'home', name: 'Home', shortcutIds: ['s1'] },
      'g:work': { id: 'work', name: 'Work', shortcutIds: ['s2'] },
      's:s1': { id: 's1', title: 'A', url: 'https://a.com/' },
      's:s2': { id: 's2', title: 'B', url: 'https://b.com/' },
    });
    const decoded = decodeFromSync(sync.store)!;
    expect(decoded.layout.root).toEqual(['s1', 'work']);
    expect(decoded.folders.work.shortcutIds).toEqual(['s2']);
    await pushToSync(sync, { ...decoded, updatedAt: 600 });
    expect(Object.keys(sync.store).filter((k) => k.startsWith('g:'))).toEqual([]);
    expect(sync.store['f:work']).toBeDefined();
  });
});

describe('pushToSync', () => {
  it('writes only changed keys and removes deleted items', async () => {
    const { sync } = areas();
    let data = seed();
    await pushToSync(sync, data);
    expect(sync.setCalls).toBe(1);
    const id = Object.keys(data.shortcuts)[0];

    const before = { ...sync.store };
    data = updateShortcut(data, id, { title: 'Renamed' });
    const setSpy: string[][] = [];
    const origSet = sync.set.bind(sync);
    sync.set = async (items) => {
      setSpy.push(Object.keys(items));
      return origSet(items);
    };
    await pushToSync(sync, data);
    expect(setSpy[0].sort()).toEqual(['meta', `s:${id}`].sort());
    expect(Object.keys(sync.store).length).toBe(Object.keys(before).length);

    data = deleteShortcut(data, id);
    await pushToSync(sync, data);
    expect(sync.store[`s:${id}`]).toBeUndefined();
  });

  it('reports quota problems without writing', async () => {
    const { sync } = areas();
    let data = seed();
    const id = Object.keys(data.shortcuts)[0];
    data = updateShortcut(data, id, { title: 'x'.repeat(9000) });
    const status = await pushToSync(sync, data);
    expect(status.state).toBe('quota');
    expect(sync.setCalls).toBe(0);
  });
});

describe('reconcile (last-write-wins)', () => {
  it('pushes local data when sync is empty', async () => {
    const { local, sync } = areas();
    await local.set({ [LOCAL_DATA_KEY]: seed(2000) });
    expect(await reconcile(local, sync)).toBe('pushed');
    expect(decodeFromSync(sync.store)!.updatedAt).toBe(2000);
    expect((local.store[LOCAL_STATUS_KEY] as { state: string }).state).toBe('ok');
    expect(await reconcile(local, sync)).toBe('noop');
  });

  it('pulls newer remote data into local', async () => {
    const { local, sync } = areas();
    await local.set({ [LOCAL_DATA_KEY]: seed(1000) });
    const remote = updateSettings(seed(), { theme: 'dark' });
    await sync.set(encodeForSync({ ...remote, updatedAt: 5000 }));
    expect(await reconcile(local, sync)).toBe('pulled');
    const stored = local.store[LOCAL_DATA_KEY] as AppData;
    expect(stored.settings.theme).toBe('dark');
    expect(stored.updatedAt).toBe(5000);
    // the pulled data is not pushed back
    expect(await reconcile(local, sync)).toBe('noop');
  });

  it('seed data (updatedAt 0) never overwrites existing sync data', async () => {
    const { local, sync } = areas();
    await sync.set(encodeForSync(seed(3000)));
    await local.set({ [LOCAL_DATA_KEY]: seed(0) });
    expect(await reconcile(local, sync)).toBe('pulled');
  });

  it('does nothing when sync is disabled', async () => {
    const { local, sync } = areas();
    await local.set({ [LOCAL_DATA_KEY]: updateSettings(seed(), { syncEnabled: false }) });
    expect(await reconcile(local, sync)).toBe('disabled');
    expect(Object.keys(sync.store)).toHaveLength(0);
  });

  it('records write errors as sync status and keeps local data', async () => {
    const { local, sync } = areas();
    const data = seed(2000);
    await local.set({ [LOCAL_DATA_KEY]: data });
    sync.failNextSet = new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
    expect(await reconcile(local, sync)).toBe('error');
    expect(local.store[LOCAL_STATUS_KEY]).toMatchObject({ state: 'error', message: expect.stringContaining('QUOTA') });
    expect((local.store[LOCAL_DATA_KEY] as AppData).updatedAt).toBe(2000);
  });
});
