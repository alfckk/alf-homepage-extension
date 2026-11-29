import { debounce } from './lib/misc';
import { LOCAL_DATA_KEY, reconcile } from './storage/sync';

const SYNC_DEBOUNCE_MS = 1500;

let running: Promise<unknown> = Promise.resolve();
const runReconcile = () => {
  running = running.then(() => reconcile(chrome.storage.local, chrome.storage.sync)).catch(console.error);
};
const scheduleReconcile = debounce(runReconcile, SYNC_DEBOUNCE_MS);

chrome.runtime.onInstalled.addListener(runReconcile);
chrome.runtime.onStartup.addListener(runReconcile);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[LOCAL_DATA_KEY]) scheduleReconcile();
  if (area === 'sync') scheduleReconcile();
});

scheduleReconcile();
