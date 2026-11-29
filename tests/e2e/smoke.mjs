// End-to-end smoke test against real Google Chrome with the unpacked build loaded.
// Usage: node tests/e2e/smoke.mjs [--headed] [--video DIR] [--shots DIR]
import { chromium } from 'playwright-core';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const headed = args.includes('--headed');
const videoDir = opt('--video');
const shotsDir = opt('--shots');
const dist = resolve('dist');
const viewport = { width: 1440, height: 900 };

const assert = (cond, msg) => {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  console.log(`  ✓ ${msg}`);
};

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'alf-e2e-')), {
  executablePath: process.env.CHROME_PATH || '/usr/local/bin/google-chrome',
  headless: !headed,
  viewport,
  locale: 'zh-TW',
  ignoreDefaultArgs: ['--disable-extensions', '--disable-component-extensions-with-background-pages'],
  args: ['--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check', '--lang=zh-TW'],
  recordVideo: videoDir ? { dir: videoDir, size: viewport } : undefined,
});

try {
  // Branded Chrome ignores --load-extension, so load the unpacked build over CDP instead.
  const cdp = await context.browser()?.newBrowserCDPSession();
  let extensionId;
  if (cdp) {
    ({ id: extensionId } = await cdp.send('Extensions.loadUnpacked', { path: dist }));
  } else {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    extensionId = new URL(sw.url()).host;
  }
  console.log(`Loaded extension ${extensionId}`);

  // Warm Chrome's local favicon cache so tiles show real icons (the extension itself never fetches them).
  const warm = await context.newPage();
  for (const url of [
    'https://www.google.com/', 'https://www.youtube.com/', 'https://github.com/', 'https://mail.google.com/', 'https://calendar.google.com/',
    'https://www.notion.so/', 'https://drive.google.com/', 'https://www.wikipedia.org/', 'https://developer.mozilla.org/', 'https://stackoverflow.com/',
    'https://developer.chrome.com/',
  ]) {
    await warm.goto(url, { waitUntil: 'load', timeout: 15000 }).catch(() => {});
  }
  await warm.close();

  const page = context.pages()[0] ?? (await context.newPage());
  const cursor = () =>
    page.evaluate(() => {
      if (document.getElementById('pw-cursor')) return;
      const c = document.createElement('div');
      c.id = 'pw-cursor';
      c.style.cssText = 'position:fixed;z-index:99999;width:18px;height:18px;border-radius:50%;background:rgba(255,80,80,.85);border:2px solid #fff;pointer-events:none;transform:translate(-50%,-50%);left:-20px;top:-20px';
      document.documentElement.appendChild(c);
      window.addEventListener('pointermove', (e) => { c.style.left = `${e.clientX}px`; c.style.top = `${e.clientY}px`; }, true);
    });
  const pause = (ms = 600) => page.waitForTimeout(ms);
  const storageData = () => page.evaluate(async () => (await chrome.storage.local.get('data')).data);
  const root = page.locator('.grid[data-container="root"]');
  const panel = page.locator('.folder-panel');
  const rootTile = (text) => root.locator(':scope > .tile', { hasText: text });
  const center = async (locator) => {
    const b = await locator.locator('.tile-icon').boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const byTitle = (data, title) => Object.values(data.shortcuts).find((s) => s.title === title)?.id;
  const folderByName = (data, name) => Object.values(data.folders).find((f) => f.name === name);
  const invariant = (data) => {
    const placed = [...data.layout.root.filter((id) => data.shortcuts[id]), ...Object.values(data.folders).flatMap((f) => f.shortcutIds)];
    return placed.length === Object.keys(data.shortcuts).length && new Set(placed).size === placed.length;
  };

  /** Pointer drag with intermediate moves; `via` points are visited before the target. */
  async function drag(fromLocator, to, via = []) {
    const start = await center(fromLocator);
    await page.mouse.move(start.x, start.y, { steps: 5 });
    await pause(200);
    await page.mouse.down();
    for (const p of [...via, to]) {
      await page.mouse.move(p.x, p.y, { steps: 18 });
      await pause(250);
    }
    await pause(350);
    await page.mouse.up();
    await pause(500);
  }

  // 1. chrome://newtab is overridden by the extension and shows one grid with folder tiles.
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.folder-tile', { timeout: 10000 });
  await cursor();
  assert((await page.locator('.clock').count()) === 1, 'new tab page is replaced by the extension');
  assert((await root.locator(':scope > .folder-tile').count()) === 2, 'single grid with folder tiles (工作, 學習)');
  assert((await rootTile('工作').locator('.mini').count()) === 4, 'folder tile shows mini previews of its shortcuts');
  await pause(1000);

  // 2. Add a shortcut to the grid.
  await root.locator('.add-tile').hover();
  await pause(300);
  await root.locator('.add-tile').click();
  await page.waitForSelector('dialog[open] input[name="url"]:focus');
  await pause(300);
  await page.locator('dialog input[name="url"]').pressSequentially('developer.chrome.com', { delay: 40 });
  await page.locator('dialog input[name="title"]').pressSequentially('Chrome Dev', { delay: 40 });
  await page.locator('dialog button[type="submit"]').hover();
  await page.locator('dialog button[type="submit"]').click();
  await root.locator('.tile-link[href="https://developer.chrome.com/"]').waitFor();
  assert(true, 'shortcut added through the editor dialog');
  await pause();

  // 3. Drop a shortcut onto another shortcut -> a new folder appears in its place.
  await drag(rootTile('Chrome Dev'), await center(rootTile('YouTube')));
  let data = await storageData();
  const created = folderByName(data, '新資料夾');
  assert(created && created.shortcutIds.includes(byTitle(data, 'YouTube')) && created.shortcutIds.includes(byTitle(data, 'Chrome Dev')), 'dropping Chrome Dev onto YouTube created a folder containing both');
  assert(data.layout.root[1] === created.id, 'the new folder took YouTube’s grid position');

  // 4. Open it, rename inline, close.
  await rootTile('新資料夾').locator('.tile-link').click();
  await panel.waitFor();
  await pause(500);
  await panel.locator('.folder-name').click();
  await panel.locator('.folder-name').fill('');
  await panel.locator('.folder-name').pressSequentially('影音', { delay: 80 });
  await page.keyboard.press('Enter');
  await pause(400);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  data = await storageData();
  assert(folderByName(data, '影音'), 'folder renamed inline to 影音');

  // 5. Drag a shortcut onto a folder tile -> moved inside.
  await drag(rootTile('GitHub'), await center(rootTile('工作')));
  data = await storageData();
  assert(folderByName(data, '工作').shortcutIds.includes(byTitle(data, 'GitHub')) && !data.layout.root.includes(byTitle(data, 'GitHub')), 'GitHub dragged into folder 工作');

  // 6. Drag a shortcut out of an open folder back onto the grid (before Google).
  await rootTile('工作').locator('.tile-link').click();
  await panel.waitFor();
  await pause(500);
  const googleBox = await rootTile('Google').locator('.tile-icon').boundingBox();
  await drag(panel.locator('.tile', { hasText: 'Notion' }), { x: googleBox.x - 6, y: googleBox.y + googleBox.height / 2 }, [{ x: 720, y: 860 }]);
  data = await storageData();
  assert(data.layout.root[0] === byTitle(data, 'Notion') && !folderByName(data, '工作').shortcutIds.includes(byTitle(data, 'Notion')), 'Notion dragged out of the open folder to the start of the grid');
  assert((await panel.count()) === 0, 'folder closes when a shortcut is dragged out of it');

  // 7. Reorder within the grid: drag Notion to the end (over the + tile).
  await drag(rootTile('Notion'), await center(root.locator('.add-tile')));
  data = await storageData();
  assert(data.layout.root[data.layout.root.length - 1] === byTitle(data, 'Notion'), 'Notion reordered to the end of the grid');
  assert(invariant(data), 'every shortcut is in the grid or exactly one folder');

  // 8. Persistence + chrome.storage.sync mirror.
  await page.reload();
  await page.waitForSelector('.folder-tile');
  await cursor();
  assert((await root.locator(':scope > .folder-tile').count()) === 3, 'folders persist after reload');
  await page.waitForTimeout(2500);
  const syncItems = await page.evaluate(() => chrome.storage.sync.get(null));
  data = await storageData();
  assert(Object.keys(syncItems).filter((k) => k.startsWith('f:')).length === 3 && !Object.keys(syncItems).some((k) => k.startsWith('g:')), 'chrome.storage.sync holds f:<folder> keys (no old g: keys)');
  assert(syncItems.meta.updatedAt === data.updatedAt && syncItems.meta.schemaVersion === 2, 'sync copy matches latest local data (schema v2)');

  // 9. Cross-tab propagation and undo.
  const second = await context.newPage();
  await second.goto(`chrome-extension://${extensionId}/newtab.html`);
  await second.waitForSelector('.folder-tile');
  await page.bringToFront();
  await rootTile('Notion').locator('.tile-link').click({ button: 'right' });
  await pause(400);
  await page.locator('.context-menu button.danger').hover();
  await page.locator('.context-menu button.danger').click();
  await second.waitForFunction(() => !document.querySelector('.tile-link[href="https://www.notion.so/"]'));
  assert(true, 'delete propagates to another open tab');
  await page.locator('.toast-action').hover();
  await page.locator('.toast-action').click();
  await root.locator('.tile-link[href="https://www.notion.so/"]').waitFor();
  assert(true, 'undo restores the deleted shortcut');
  await second.close();
  await pause(5500); // let the toast expire before screenshots

  // 10. Screenshots: grid with folders, then an open folder.
  await page.mouse.move(1300, 860, { steps: 8 });
  await pause(800);
  if (shotsDir) await page.screenshot({ path: join(shotsDir, 'newtab-folders-grid.png') });
  await rootTile('工作').locator('.tile-link').hover();
  await rootTile('工作').locator('.tile-link').click();
  await panel.waitFor();
  await page.mouse.move(1300, 860, { steps: 8 });
  await pause(900);
  if (shotsDir) await page.screenshot({ path: join(shotsDir, 'newtab-folder-open.png') });
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });

  // 11. Delete a folder, moving its shortcuts back to the grid.
  await rootTile('學習').locator('.tile-link').click({ button: 'right' });
  await pause(400);
  await page.locator('.context-menu button.danger').click();
  await page.locator('dialog[open] .btn.primary').hover();
  await pause(300);
  await page.locator('dialog[open] .btn.primary').click();
  await pause(600);
  data = await storageData();
  assert(!folderByName(data, '學習') && data.layout.root.includes(byTitle(data, 'MDN')), 'deleting folder 學習 moved its shortcuts back to the grid');
  assert(invariant(data), 'invariant still holds');
  await pause(800);
  console.log('E2E smoke test passed');
} catch (e) {
  await context.pages()[0]?.screenshot({ path: join(tmpdir(), 'alf-e2e-failure.png') }).catch(() => {});
  throw e;
} finally {
  const video = context.pages()[0]?.video();
  await context.close();
  if (video) console.log(`video: ${await video.path()}`);
}
