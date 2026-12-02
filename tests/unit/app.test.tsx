import { describe, expect, it, beforeAll } from 'vitest';
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/preact';
import { App } from '../../src/components/App';
import { appData, initStore } from '../../src/store';
import { LOCAL_DATA_KEY } from '../../src/storage/sync';
import { setLanguage } from '../../src/lib/i18n';
import { renameFolder, updateSettings, updateShortcut } from '../../src/storage/ops';
import type { AppData } from '../../src/storage/schema';

beforeAll(() => {
  // jsdom lacks <dialog>.showModal and matchMedia
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
});

async function mount() {
  setLanguage('en');
  appData.value = null;
  await initStore();
  await act(() => {
    appData.value = updateSettings(appData.value!, { language: 'en' });
  });
  return render(<App />);
}

const rootGrid = () => document.querySelector<HTMLElement>('.grid[data-container="root"]')!;
const folderTile = (name: RegExp) => within(rootGrid()).getByRole('button', { name });
const panel = () => document.querySelector<HTMLElement>('.folder-panel');
const rootFolders = (d: AppData) => d.layout.root.filter((id) => d.folders[id]).map((id) => d.folders[id]);

describe('App', () => {
  it('seeds a single grid with shortcuts and folder tiles showing previews', async () => {
    await mount();
    expect(within(rootGrid()).getByRole('link', { name: /YouTube/ })).toBeTruthy();
    const work = folderTile(/^Folder Work, 4/);
    expect(work.querySelectorAll('.mini')).toHaveLength(4);
    expect(within(rootGrid()).queryByRole('link', { name: /Gmail/ })).toBeNull();
    const stored = (chrome.storage.local as unknown as { store: Record<string, AppData> }).store[LOCAL_DATA_KEY];
    expect(stored.updatedAt).toBe(0);
    expect(stored.schemaVersion).toBe(2);
  });

  it('opens a folder overlay, renames it inline and closes with Escape', async () => {
    await mount();
    fireEvent.click(folderTile(/^Folder Work/));
    const dialog = await screen.findByRole('dialog', { name: 'Work' });
    expect(within(dialog).getByRole('link', { name: /Gmail/ })).toBeTruthy();
    const name = within(dialog).getByLabelText('Folder name');
    fireEvent.input(name, { target: { value: 'Office' } });
    fireEvent.blur(name);
    expect(rootFolders(appData.value!).map((f) => f.name)).toContain('Office');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(panel()).toBeNull());
  });

  it('validates and adds a shortcut inside an open folder', async () => {
    await mount();
    fireEvent.click(folderTile(/^Folder Learning/));
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Add shortcut' }));
    const dialog = document.querySelector<HTMLElement>('dialog[open]')!;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/valid URL/);
    expect((within(dialog).getByLabelText('Location') as HTMLSelectElement).selectedOptions[0].textContent).toMatch(/Learning/);
    fireEvent.input(within(dialog).getByLabelText(/^URL/), { target: { value: 'news.ycombinator.com' } });
    fireEvent.input(within(dialog).getByLabelText('Name'), { target: { value: 'HN' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const link = await within(panel()!).findByRole('link', { name: /HN/ });
    expect(link.getAttribute('href')).toBe('https://news.ycombinator.com/');
  });

  it('saves a local-server shortcut without a TLD', async () => {
    await mount();
    fireEvent.click(within(rootGrid()).getByRole('button', { name: 'Add shortcut' }));
    const dialog = document.querySelector<HTMLElement>('dialog[open]')!;
    fireEvent.input(within(dialog).getByLabelText(/^URL/), { target: { value: 'nas:5000' } });
    fireEvent.input(within(dialog).getByLabelText('Name'), { target: { value: 'Synology' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const link = await within(rootGrid()).findByRole('link', { name: /Synology/ });
    expect(link.getAttribute('href')).toBe('http://nas:5000/');
  });

  it('shows full long names with a tooltip, in the grid and inside folders', async () => {
    await mount();
    const long = 'Company Intranet Expense Reports Dashboard';
    const ytId = Object.values(appData.value!.shortcuts).find((s) => s.title === 'YouTube')!.id;
    const work = rootFolders(appData.value!).find((f) => f.name === 'Work')!;
    const inFolderId = work.shortcutIds[0];
    await act(() => {
      let d = updateShortcut(appData.value!, ytId, { title: long });
      d = updateShortcut(d, inFolderId, { title: `${long} 2` });
      appData.value = renameFolder(d, work.id, `${long} Folder`);
    });
    const link = within(rootGrid()).getByRole('link', { name: new RegExp(long) });
    expect(link.querySelector('.tile-title')!.textContent).toBe(long);
    expect(link.getAttribute('title')).toMatch(new RegExp(`^${long}\\n`));
    const folder = folderTile(new RegExp(`^Folder ${long} Folder`));
    expect(folder.getAttribute('title')).toBe(`${long} Folder`);
    expect(folder.querySelector('.tile-title')!.textContent).toBe(`${long} Folder`);
    fireEvent.click(folder);
    const inner = await within(panel()!).findByRole('link', { name: new RegExp(`${long} 2`) });
    expect(inner.querySelector('.tile-title')!.textContent).toBe(`${long} 2`);
    expect(inner.getAttribute('title')).toMatch(new RegExp(`^${long} 2\\n`));
  });

  it('deletes a shortcut via the context menu and undoes it', async () => {
    await mount();
    fireEvent.contextMenu(screen.getByRole('link', { name: /YouTube/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(screen.queryByRole('link', { name: /YouTube/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('link', { name: /YouTube/ })).toBeTruthy();
  });

  it('moves a shortcut into a folder, into a new folder, and back out', async () => {
    await mount();
    fireEvent.contextMenu(screen.getByRole('link', { name: /GitHub/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Work' }));
    expect(within(rootGrid()).queryByRole('link', { name: /GitHub/ })).toBeNull();
    expect(folderTile(/^Folder Work, 5/)).toBeTruthy();

    fireEvent.contextMenu(screen.getByRole('link', { name: /YouTube/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /New folder/ }));
    expect(folderTile(/^Folder New folder, 1/)).toBeTruthy();

    fireEvent.click(folderTile(/^Folder Work/));
    fireEvent.contextMenu(within(panel()!).getByRole('link', { name: /GitHub/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move out of folder' }));
    expect(within(rootGrid()).getByRole('link', { name: /GitHub/ })).toBeTruthy();
  });

  it('deletes a folder, moving its shortcuts back to the grid, and undoes it', async () => {
    await mount();
    fireEvent.click(within(rootGrid()).getByRole('button', { name: 'More actions: Work' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete folder' }));
    fireEvent.click(await screen.findByRole('button', { name: /Move shortcuts back/ }));
    await waitFor(() => expect(within(rootGrid()).getByRole('link', { name: /Gmail/ })).toBeTruthy());
    expect(rootFolders(appData.value!).map((f) => f.name)).toEqual(['Learning']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await within(rootGrid()).findByRole('button', { name: /^Folder Work/ })).toBeTruthy();
  });

  it('deletes a folder together with its shortcuts', async () => {
    await mount();
    fireEvent.contextMenu(folderTile(/^Folder Learning/));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete folder' }));
    fireEvent.click(await screen.findByRole('button', { name: /Delete folder and its shortcuts/ }));
    await waitFor(() => expect(Object.values(appData.value!.shortcuts).map((s) => s.title)).not.toContain('MDN'));
  });

  it('picks up changes written by another tab', async () => {
    await mount();
    const data = appData.value!;
    const work = rootFolders(data).find((f) => f.name === 'Work')!;
    const next = renameFolder(data, work.id, 'Start');
    await act(async () => {
      await chrome.storage.local.set({ [LOCAL_DATA_KEY]: { ...next, updatedAt: data.updatedAt + 10 } });
    });
    expect(await within(rootGrid()).findByText('Start')).toBeTruthy();
  });
});
