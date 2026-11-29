import { del, get, set } from 'idb-keyval';

const KEY = 'background-image';
export const MAX_BG_BYTES = 15 * 1024 * 1024;

export async function saveBackgroundImage(file: Blob): Promise<void> {
  await set(KEY, file);
}

export async function loadBackgroundImage(): Promise<Blob | undefined> {
  return get<Blob>(KEY);
}

export async function clearBackgroundImage(): Promise<void> {
  await del(KEY);
}
