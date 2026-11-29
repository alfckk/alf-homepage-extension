import { useState } from 'preact/hooks';
import type { AppData, Icon as IconData, Shortcut } from '../storage/schema';
import type { ContainerId } from '../storage/ops';
import { normalizeUrl, titleFromUrl, hostnameOf } from '../lib/url';
import { colorFor, fileToIconDataUrl } from '../lib/favicon';
import { Modal } from './common';
import { TileIcon } from './ShortcutTile';
import { t } from '../lib/i18n';

export interface ShortcutDraft {
  url: string;
  title: string;
  icon: IconData;
  container: ContainerId;
}

export function ShortcutEditor(props: {
  data: AppData;
  shortcut?: Shortcut;
  container: ContainerId;
  onSave: (draft: ShortcutDraft) => void;
  onClose: () => void;
}) {
  const { data, shortcut } = props;
  const [url, setUrl] = useState(shortcut?.url ?? '');
  const [title, setTitle] = useState(shortcut?.title ?? '');
  const [container, setContainer] = useState<ContainerId>(props.container);
  const [icon, setIcon] = useState<IconData>(shortcut?.icon ?? { type: 'auto' });
  const [iconUrl, setIconUrl] = useState(shortcut?.icon.type === 'url' ? shortcut.icon.value : '');
  const [error, setError] = useState('');

  const normalized = normalizeUrl(url);
  const previewUrl = normalized ?? 'https://example.com/';
  const preview: Shortcut = {
    id: 'preview',
    url: previewUrl,
    title: title.trim() || (normalized ? titleFromUrl(normalized) : '?'),
    icon: icon.type === 'url' ? { type: 'url', value: iconUrl } : icon,
    createdAt: 0,
    updatedAt: 0,
  };

  const submit = (e: Event) => {
    e.preventDefault();
    if (!normalized) {
      setError(t('invalidUrl'));
      return;
    }
    let finalIcon = icon;
    if (icon.type === 'url') {
      const u = normalizeUrl(iconUrl);
      finalIcon = u ? { type: 'url', value: u } : { type: 'auto' };
    } else if (icon.type === 'upload' && !icon.value) {
      finalIcon = { type: 'auto' };
    }
    props.onSave({ url: normalized, title: title.trim() || titleFromUrl(normalized), icon: finalIcon, container });
  };

  const onUpload = async (e: Event) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    setIcon({ type: 'upload', value: await fileToIconDataUrl(file) });
  };

  return (
    <Modal title={shortcut ? t('editShortcut') : t('addShortcut')} onClose={props.onClose}>
      <form class="form" onSubmit={submit} noValidate>
        <div class="editor-preview">
          <span class="tile-icon">
            <TileIcon shortcut={preview} />
          </span>
        </div>
        <label>
          <span>{t('url')}</span>
          <input
            name="url"
            type="text"
            inputMode="url"
            autoFocus
            required
            value={url}
            placeholder={t('urlPlaceholder')}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'url-error' : undefined}
            onInput={(e) => {
              setUrl(e.currentTarget.value);
              setError('');
            }}
          />
          {error && (
            <span id="url-error" class="field-error" role="alert">
              {error}
            </span>
          )}
        </label>
        <label>
          <span>{t('name')}</span>
          <input name="title" type="text" value={title} placeholder={t('namePlaceholder')} onInput={(e) => setTitle(e.currentTarget.value)} />
        </label>
        <label>
          <span>{t('location')}</span>
          <select name="location" value={container ?? ''} onChange={(e) => setContainer(e.currentTarget.value || null)}>
            <option value="">{t('homeGrid')}</option>
            {data.layout.root
              .filter((id) => data.folders[id])
              .map((fid) => (
                <option key={fid} value={fid}>
                  {t('folder')}: {data.folders[fid].name}
                </option>
              ))}
          </select>
        </label>
        <fieldset class="icon-choice">
          <legend>{t('icon')}</legend>
          {(['auto', 'url', 'upload', 'letter'] as const).map((type) => (
            <label key={type} class="radio">
              <input
                type="radio"
                name="icon"
                checked={icon.type === type}
                onChange={() =>
                  setIcon(
                    type === 'letter'
                      ? { type, color: colorFor(hostnameOf(previewUrl)) }
                      : type === 'url'
                        ? { type, value: iconUrl }
                        : type === 'upload'
                          ? { type, value: shortcut?.icon.type === 'upload' ? shortcut.icon.value : '' }
                          : { type },
                  )
                }
              />
              {t(({ auto: 'iconAuto', url: 'iconUrl', upload: 'iconUpload', letter: 'iconLetter' } as const)[type])}
            </label>
          ))}
          {icon.type === 'url' && (
            <input type="text" inputMode="url" placeholder="https://…/icon.png" value={iconUrl} onInput={(e) => setIconUrl(e.currentTarget.value)} />
          )}
          {icon.type === 'upload' && <input type="file" accept="image/*" aria-label={t('chooseFile')} onChange={onUpload} />}
          {icon.type === 'letter' && (
            <label class="inline">
              <span>{t('color')}</span>
              <input type="color" value={toHex(icon.color)} onInput={(e) => setIcon({ type: 'letter', color: e.currentTarget.value })} />
            </label>
          )}
        </fieldset>
        <div class="form-actions">
          <button type="button" class="btn" onClick={props.onClose}>
            {t('cancel')}
          </button>
          <button type="submit" class="btn primary">
            {t('save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function toHex(color?: string): string {
  if (color && /^#[0-9a-f]{6}$/i.test(color)) return color;
  if (typeof document === 'undefined' || !color) return '#4466aa';
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return '#4466aa';
  ctx.fillStyle = color;
  return /^#[0-9a-f]{6}$/i.test(ctx.fillStyle) ? ctx.fillStyle : '#4466aa';
}
