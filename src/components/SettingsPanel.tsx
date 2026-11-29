import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppData, Settings } from '../storage/schema';
import { appData, commit, hasBackup, restore, restoreBackup, saveBackup, showToast, syncStatus } from '../store';
import { updateSettings } from '../storage/ops';
import { exportFileName, mergeData, parseExportFile, toExportFile } from '../storage/importExport';
import { MAX_BG_BYTES, saveBackgroundImage } from '../lib/bgImage';
import { Icon, Modal } from './common';
import { t } from '../lib/i18n';

export const GRADIENT_PRESETS = [
  'linear-gradient(135deg, #355c7d 0%, #6c5b7b 50%, #c06c84 100%)',
  'linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)',
  'linear-gradient(135deg, #f6d365 0%, #fda085 100%)',
  'linear-gradient(135deg, #a1c4fd 0%, #c2e9fb 100%)',
  'linear-gradient(135deg, #43cea2 0%, #185a9d 100%)',
  'linear-gradient(160deg, #1d2b64 0%, #f8cdda 100%)',
];

function set(patch: Partial<Settings>) {
  commit((d) => updateSettings(d, patch));
}

function Section(props: { title: string; children: ComponentChildren }) {
  return (
    <section class="settings-section">
      <h3>{props.title}</h3>
      {props.children}
    </section>
  );
}

function Row(props: { label: string; children: ComponentChildren; htmlFor?: string }) {
  return (
    <div class="settings-row">
      <label for={props.htmlFor}>{props.label}</label>
      <div class="settings-control">{props.children}</div>
    </div>
  );
}

function Toggle(props: { id: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <input id={props.id} type="checkbox" role="switch" class="switch" checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />;
}

function Segmented<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={props.value === v} class={props.value === v ? 'active' : ''} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function SyncStatusLine() {
  const s = syncStatus.value;
  const enabled = appData.value?.settings.syncEnabled;
  if (!enabled) return <p class="muted">{t('syncStatusDisabled')}</p>;
  if (!s || s.state === 'disabled') return <p class="muted">{t('syncStatusPending')}</p>;
  const usage = s.bytesInUse !== undefined ? ` · ${t('syncUsage', (s.bytesInUse / 1024).toFixed(1))}` : '';
  const when = s.lastSyncedAt ? ` · ${new Date(s.lastSyncedAt).toLocaleTimeString()}` : '';
  if (s.state === 'ok') return <p class="muted sync-ok">✓ {t('syncStatusOk')}{when}{usage}</p>;
  if (s.state === 'quota') return <p class="field-error">{t('syncStatusQuota')}{usage}</p>;
  return <p class="field-error">{t('syncStatusError')}: {s.message}</p>;
}

export function SettingsPanel({ data, onClose }: { data: AppData; onClose: () => void }) {
  const s = data.settings;
  const ref = useRef<HTMLElement>(null);
  const [pendingImport, setPendingImport] = useState<AppData | null>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button, input, select')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onExport = () => {
    const blob = new Blob([JSON.stringify(toExportFile(data), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = exportFileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const onImportFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      setPendingImport(parseExportFile(await file.text()));
    } catch (err) {
      showToast(t('importFailed', err instanceof Error ? err.message.slice(0, 120) : String(err)));
    }
  };

  const applyImport = async (mode: 'replace' | 'merge') => {
    const incoming = pendingImport!;
    setPendingImport(null);
    await saveBackup();
    if (mode === 'replace') restore({ ...incoming, settings: { ...incoming.settings, syncEnabled: s.syncEnabled } });
    else restore(mergeData(data, incoming));
    showToast(t('imported'));
  };

  const onBgImage = async (e: Event) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > MAX_BG_BYTES) {
      showToast(t('imageTooLarge'));
      return;
    }
    await saveBackgroundImage(file);
    set({ background: { ...s.background, type: 'image', imageVersion: Date.now() } });
  };

  const bg = s.background;

  return (
    <aside class="settings-panel" ref={ref} aria-label={t('settings')}>
      <header class="settings-header">
        <h2>{t('settings')}</h2>
        <button class="icon-btn" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>

      <Section title={t('appearance')}>
        <Row label={t('theme')}>
          <Segmented label={t('theme')} value={s.theme} options={[['system', t('themeSystem')], ['light', t('themeLight')], ['dark', t('themeDark')]]} onChange={(theme) => set({ theme })} />
        </Row>
        <Row label={t('language')} htmlFor="set-lang">
          <select id="set-lang" value={s.language} onChange={(e) => set({ language: e.currentTarget.value as Settings['language'] })}>
            <option value="auto">{t('languageAuto')}</option>
            <option value="zh_TW">繁體中文</option>
            <option value="en">English</option>
          </select>
        </Row>
      </Section>

      <Section title={t('shortcutsAndFolders')}>
        <p class="muted small">{t('folderHint')}</p>
        <Row label={`${t('columns')} (${s.gridColumns})`} htmlFor="set-cols">
          <input id="set-cols" type="range" min={3} max={12} value={s.gridColumns} onInput={(e) => set({ gridColumns: Number(e.currentTarget.value) })} />
        </Row>
        <Row label={t('tileSize')}>
          <Segmented label={t('tileSize')} value={s.tileSize} options={[['s', t('sizeS')], ['m', t('sizeM')], ['l', t('sizeL')]]} onChange={(tileSize) => set({ tileSize })} />
        </Row>
        <Row label={t('showTitles')} htmlFor="set-titles">
          <Toggle id="set-titles" checked={s.showTitles} onChange={(showTitles) => set({ showTitles })} />
        </Row>
        <Row label={t('openIn')}>
          <Segmented label={t('openIn')} value={s.openIn} options={[['same-tab', t('sameTab')], ['new-tab', t('newTab')]]} onChange={(openIn) => set({ openIn })} />
        </Row>
      </Section>

      <Section title={t('clock')}>
        <Row label={t('showClock')} htmlFor="set-clock">
          <Toggle id="set-clock" checked={s.clock.enabled} onChange={(enabled) => set({ clock: { ...s.clock, enabled } })} />
        </Row>
        <Row label={t('format24h')} htmlFor="set-24h">
          <Toggle id="set-24h" checked={s.clock.format === '24h'} onChange={(v) => set({ clock: { ...s.clock, format: v ? '24h' : '12h' } })} />
        </Row>
        <Row label={t('showSeconds')} htmlFor="set-secs">
          <Toggle id="set-secs" checked={s.clock.showSeconds} onChange={(showSeconds) => set({ clock: { ...s.clock, showSeconds } })} />
        </Row>
        <Row label={t('showGreeting')} htmlFor="set-greet">
          <Toggle id="set-greet" checked={s.clock.showGreeting} onChange={(showGreeting) => set({ clock: { ...s.clock, showGreeting } })} />
        </Row>
        <Row label={t('yourName')} htmlFor="set-name">
          <input id="set-name" type="text" value={s.greetingName} onChange={(e) => set({ greetingName: e.currentTarget.value })} />
        </Row>
      </Section>

      <Section title={t('search')}>
        <Row label={t('showSearch')} htmlFor="set-search">
          <Toggle id="set-search" checked={s.search.enabled} onChange={(enabled) => set({ search: { ...s.search, enabled } })} />
        </Row>
        <Row label={t('engine')} htmlFor="set-engine">
          <select id="set-engine" value={s.search.engine} onChange={(e) => set({ search: { ...s.search, engine: e.currentTarget.value as Settings['search']['engine'] } })}>
            <option value="google">Google</option>
            <option value="bing">Bing</option>
            <option value="duckduckgo">DuckDuckGo</option>
            <option value="custom">Custom</option>
          </select>
        </Row>
        {s.search.engine === 'custom' && (
          <Row label={t('customUrl')} htmlFor="set-custom">
            <input id="set-custom" type="text" placeholder="https://example.com/search?q=%s" value={s.search.customUrl} onChange={(e) => set({ search: { ...s.search, customUrl: e.currentTarget.value } })} />
          </Row>
        )}
      </Section>

      <Section title={t('background')}>
        <Segmented
          label={t('background')}
          value={bg.type}
          options={[['color', t('bgColor')], ['gradient', t('bgGradient')], ['image', t('bgImage')]]}
          onChange={(type) => set({ background: { ...bg, type } })}
        />
        {bg.type === 'color' && (
          <Row label={t('color')} htmlFor="set-bgcolor">
            <input id="set-bgcolor" type="color" value={bg.color} onInput={(e) => set({ background: { ...bg, color: e.currentTarget.value } })} />
          </Row>
        )}
        {bg.type === 'gradient' && (
          <div class="gradient-presets" role="radiogroup" aria-label={t('gradientPreset')}>
            {GRADIENT_PRESETS.map((g, i) => (
              <button key={g} type="button" role="radio" aria-checked={bg.gradient === g} aria-label={`${t('gradientPreset')} ${i + 1}`} class={bg.gradient === g ? 'active' : ''} style={{ background: g }} onClick={() => set({ background: { ...bg, gradient: g } })} />
            ))}
          </div>
        )}
        {bg.type === 'image' && (
          <label class="file-btn btn">
            {t('chooseImage')}
            <input type="file" accept="image/*" onChange={onBgImage} hidden />
          </label>
        )}
        <Row label={`${t('blur')} (${bg.blur}px)`} htmlFor="set-blur">
          <input id="set-blur" type="range" min={0} max={20} value={bg.blur} onInput={(e) => set({ background: { ...bg, blur: Number(e.currentTarget.value) } })} />
        </Row>
        <Row label={`${t('dim')} (${bg.dim}%)`} htmlFor="set-dim">
          <input id="set-dim" type="range" min={0} max={80} value={bg.dim} onInput={(e) => set({ background: { ...bg, dim: Number(e.currentTarget.value) } })} />
        </Row>
      </Section>

      <Section title={t('syncAndBackup')}>
        <Row label={t('syncEnabled')} htmlFor="set-sync">
          <Toggle id="set-sync" checked={s.syncEnabled} onChange={(syncEnabled) => set({ syncEnabled })} />
        </Row>
        <p class="muted small">{t('syncHint')}</p>
        <SyncStatusLine />
        <div class="button-row">
          <button class="btn" onClick={onExport}>
            {t('exportJson')}
          </button>
          <label class="btn file-btn">
            {t('importJson')}
            <input type="file" accept="application/json,.json" onChange={onImportFile} hidden />
          </label>
        </div>
        {hasBackup.value && (
          <button class="btn link" onClick={async () => (await restoreBackup()) && showToast(t('restored'))}>
            {t('restoreBackup')}
          </button>
        )}
      </Section>

      <Section title={t('about')}>
        <p class="muted small">{t('aboutText', `v${chrome.runtime?.getManifest?.().version ?? ''}`)}</p>
      </Section>

      {pendingImport && (
        <Modal title={t('importJson')} onClose={() => setPendingImport(null)}>
          <p>{t('importQuestion', Object.keys(pendingImport.folders).length, Object.keys(pendingImport.shortcuts).length)}</p>
          <div class="form-actions">
            <button class="btn" onClick={() => setPendingImport(null)}>
              {t('cancel')}
            </button>
            <button class="btn" onClick={() => applyImport('merge')}>
              {t('importMerge')}
            </button>
            <button class="btn primary" onClick={() => applyImport('replace')}>
              {t('importReplace')}
            </button>
          </div>
        </Modal>
      )}
    </aside>
  );
}
