import { SCHEMA_VERSION, type AppData, type Folder, type Shortcut } from './schema';
import { migrate } from './migrations';

export const LOCAL_DATA_KEY = 'data';
export const LOCAL_STATUS_KEY = 'syncStatus';

export const SYNC_QUOTA_BYTES = 102_400;
export const SYNC_QUOTA_BYTES_PER_ITEM = 8_192;
export const SYNC_MAX_ITEMS = 512;
const QUOTA_SAFETY = 0.97;

export interface SyncStatus {
  state: 'ok' | 'disabled' | 'quota' | 'error';
  message?: string;
  bytesInUse?: number;
  lastSyncedAt?: number;
}

export type StorageAreaLike = {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  getBytesInUse?(keys?: string | string[] | null): Promise<number>;
};

// g: keys are schema v1 groups; still ours so they get cleaned up after the move to folders.
const isOurKey = (k: string) => k === 'meta' || k === 'settings' || k === 'layout' || /^[gfs]:/.test(k);

/**
 * Splits data into small keys (meta, settings, layout, f:<id>, s:<id>) so no single item exceeds the
 * 8KB per-item sync quota. Device-local things (uploaded icons, the sync switch) stay out.
 */
export function encodeForSync(data: AppData): Record<string, unknown> {
  const { syncEnabled: _local, ...settings } = data.settings;
  const items: Record<string, unknown> = {
    meta: { schemaVersion: data.schemaVersion, updatedAt: data.updatedAt },
    settings,
    layout: data.layout,
  };
  for (const f of Object.values(data.folders)) items[`f:${f.id}`] = f;
  for (const s of Object.values(data.shortcuts)) {
    items[`s:${s.id}`] = s.icon.type === 'upload' ? { ...s, icon: { type: 'auto' } } : s;
  }
  return items;
}

export function decodeFromSync(items: Record<string, unknown>): AppData | null {
  const meta = items.meta as { schemaVersion?: number; updatedAt?: number } | undefined;
  if (!meta || typeof meta.updatedAt !== 'number') return null;
  const groups: Record<string, unknown> = {};
  const folders: Record<string, Folder> = {};
  const shortcuts: Record<string, Shortcut> = {};
  for (const [k, v] of Object.entries(items)) {
    if (k.startsWith('g:')) groups[k.slice(2)] = v;
    else if (k.startsWith('f:')) folders[k.slice(2)] = v as Folder;
    else if (k.startsWith('s:')) shortcuts[k.slice(2)] = v as Shortcut;
  }
  try {
    return migrate({
      schemaVersion: meta.schemaVersion ?? SCHEMA_VERSION,
      updatedAt: meta.updatedAt,
      settings: items.settings ?? {},
      layout: items.layout ?? {},
      ...(Object.keys(groups).length ? { groups } : {}),
      folders,
      shortcuts,
    });
  } catch {
    return null;
  }
}

/** Takes remote data but keeps what never leaves this device. */
export function adoptRemote(local: AppData | null, remote: AppData): AppData {
  if (!local) return remote;
  const shortcuts = { ...remote.shortcuts };
  for (const [id, s] of Object.entries(shortcuts)) {
    const mine = local.shortcuts[id];
    if (mine?.icon.type === 'upload' && s.icon.type === 'auto' && mine.url === s.url) shortcuts[id] = { ...s, icon: mine.icon };
  }
  return { ...remote, shortcuts, settings: { ...remote.settings, syncEnabled: local.settings.syncEnabled } };
}

export function itemBytes(key: string, value: unknown): number {
  return new TextEncoder().encode(key).length + new TextEncoder().encode(JSON.stringify(value)).length;
}

export function checkQuota(items: Record<string, unknown>): { total: number; oversized: string[]; ok: boolean } {
  let total = 0;
  const oversized: string[] = [];
  for (const [k, v] of Object.entries(items)) {
    const b = itemBytes(k, v);
    total += b;
    if (b > SYNC_QUOTA_BYTES_PER_ITEM) oversized.push(k);
  }
  const ok = oversized.length === 0 && total <= SYNC_QUOTA_BYTES * QUOTA_SAFETY && Object.keys(items).length <= SYNC_MAX_ITEMS;
  return { total, oversized, ok };
}

export async function readLocalData(local: StorageAreaLike): Promise<AppData | null> {
  const { [LOCAL_DATA_KEY]: raw } = await local.get(LOCAL_DATA_KEY);
  if (!raw) return null;
  try {
    return migrate(raw);
  } catch {
    return null;
  }
}

/** Writes only changed keys and removes keys for deleted groups/shortcuts. */
export async function pushToSync(sync: StorageAreaLike, data: AppData): Promise<SyncStatus> {
  const items = encodeForSync(data);
  const quota = checkQuota(items);
  if (!quota.ok) {
    return { state: 'quota', message: `${quota.total} bytes${quota.oversized.length ? `, oversized: ${quota.oversized.join(', ')}` : ''}`, bytesInUse: quota.total };
  }
  const current = await sync.get(null);
  const changed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(items)) {
    if (JSON.stringify(current[k]) !== JSON.stringify(v)) changed[k] = v;
  }
  const stale = Object.keys(current).filter((k) => isOurKey(k) && !(k in items));
  if (Object.keys(changed).length) await sync.set(changed);
  if (stale.length) await sync.remove(stale);
  const bytesInUse = sync.getBytesInUse ? await sync.getBytesInUse(null) : quota.total;
  return { state: 'ok', bytesInUse, lastSyncedAt: Date.now() };
}

export type ReconcileResult = 'pulled' | 'pushed' | 'noop' | 'disabled' | 'empty' | 'error';

/** Dataset-level last-write-wins between chrome.storage.local (source of truth) and chrome.storage.sync. */
export async function reconcile(local: StorageAreaLike, sync: StorageAreaLike): Promise<ReconcileResult> {
  const localData = await readLocalData(local);
  if (localData && !localData.settings.syncEnabled) {
    await local.set({ [LOCAL_STATUS_KEY]: { state: 'disabled' } satisfies SyncStatus });
    return 'disabled';
  }
  let status: SyncStatus;
  let result: ReconcileResult;
  try {
    const remote = decodeFromSync(await sync.get(null));
    if (!localData) {
      if (!remote) return 'empty';
      await local.set({ [LOCAL_DATA_KEY]: remote });
      return 'pulled';
    }
    if (remote && remote.updatedAt > localData.updatedAt) {
      await local.set({ [LOCAL_DATA_KEY]: adoptRemote(localData, remote) });
      status = { state: 'ok', lastSyncedAt: Date.now(), bytesInUse: await sync.getBytesInUse?.(null) };
      result = 'pulled';
    } else if (!remote || localData.updatedAt > remote.updatedAt) {
      status = await pushToSync(sync, localData);
      result = status.state === 'ok' ? 'pushed' : 'error';
    } else {
      return 'noop';
    }
  } catch (e) {
    status = { state: 'error', message: e instanceof Error ? e.message : String(e) };
    result = 'error';
  }
  await local.set({ [LOCAL_STATUS_KEY]: status });
  return result;
}
