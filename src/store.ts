import { signal } from '@preact/signals';
import type { AppData } from './storage/schema';
import { createSeedData } from './storage/ops';
import { migrate } from './storage/migrations';
import { decodeFromSync, LOCAL_DATA_KEY, LOCAL_STATUS_KEY, readLocalData, type SyncStatus } from './storage/sync';
import { setLanguage, t } from './lib/i18n';

export const BACKUP_KEY = 'backup:last';

export const appData = signal<AppData | null>(null);
export const syncStatus = signal<SyncStatus | null>(null);
export const hasBackup = signal(false);

export interface ToastState {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}
export const toast = signal<ToastState | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string, action?: ToastState['action'], ms = 5000) {
  clearTimeout(toastTimer);
  toast.value = { id: Date.now(), message, action };
  toastTimer = setTimeout(() => (toast.value = null), ms);
}

export function dismissToast() {
  clearTimeout(toastTimer);
  toast.value = null;
}

function applyLanguage(data: AppData) {
  setLanguage(data.settings.language);
}

export async function initStore(): Promise<void> {
  const local = chrome.storage.local;
  let data = await readLocalData(local);
  if (!data) {
    let remote: AppData | null = null;
    try {
      remote = decodeFromSync(await chrome.storage.sync.get(null));
    } catch {
      remote = null;
    }
    applyLanguage({ settings: { language: 'auto' } } as AppData);
    // Seed data is stamped updatedAt=0 so any data already in Chrome sync wins over it.
    data = remote ?? { ...createSeedData({ work: t('work'), learn: t('learn') }), updatedAt: 0 };
    await local.set({ [LOCAL_DATA_KEY]: data });
  }
  applyLanguage(data);
  appData.value = data;

  const extra = await local.get([LOCAL_STATUS_KEY, BACKUP_KEY]);
  syncStatus.value = (extra[LOCAL_STATUS_KEY] as SyncStatus) ?? null;
  hasBackup.value = Boolean(extra[BACKUP_KEY]);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const incoming = changes[LOCAL_DATA_KEY]?.newValue;
    if (incoming) {
      try {
        const next = migrate(incoming);
        if (!appData.value || next.updatedAt > appData.value.updatedAt) {
          appData.value = next;
          applyLanguage(next);
        }
      } catch (e) {
        console.error('Ignoring invalid stored data', e);
      }
    }
    if (changes[LOCAL_STATUS_KEY]) syncStatus.value = (changes[LOCAL_STATUS_KEY].newValue as SyncStatus) ?? null;
    if (changes[BACKUP_KEY]) hasBackup.value = Boolean(changes[BACKUP_KEY].newValue);
  });
}

/** Applies a pure update and persists it to chrome.storage.local (other tabs pick it up via onChanged). */
export function commit(update: (data: AppData) => AppData): void {
  const current = appData.value;
  if (!current) return;
  const next = update(current);
  if (next === current) return;
  appData.value = next;
  applyLanguage(next);
  void chrome.storage.local.set({ [LOCAL_DATA_KEY]: next });
}

/** Restores a snapshot (used by undo, import and backup restore) as the newest version. */
export function restore(snapshot: AppData): void {
  commit(() => ({ ...snapshot, updatedAt: Date.now() }));
}

export async function saveBackup(): Promise<void> {
  if (appData.value) await chrome.storage.local.set({ [BACKUP_KEY]: appData.value });
}

export async function restoreBackup(): Promise<boolean> {
  const { [BACKUP_KEY]: raw } = await chrome.storage.local.get(BACKUP_KEY);
  if (!raw) return false;
  restore(migrate(raw));
  return true;
}
