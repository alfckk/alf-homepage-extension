import { useState } from 'preact/hooks';
import type { Settings, Shortcut } from '../storage/schema';
import { chromeFaviconUrl, colorFor, isGenericFavicon, letterFor } from '../lib/favicon';
import { hostnameOf } from '../lib/url';
import { Icon } from './common';
import { t } from '../lib/i18n';

export function TileIcon({ shortcut }: { shortcut: Shortcut }) {
  const { icon, url, title } = shortcut;
  // Keyed by URL + icon so a stale result never applies to a changed shortcut, without a reset
  // effect that could race a cached image's load event.
  const key = `${url}|${JSON.stringify(icon)}`;
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const failed = failedKey === key;

  const letter = (
    <span class="tile-letter" style={{ background: (icon.type === 'letter' && icon.color) || colorFor(hostnameOf(url)) }}>
      {letterFor(title, url)}
    </span>
  );
  if (icon.type === 'letter' || failed) return letter;

  const src = icon.type === 'auto' ? chromeFaviconUrl(url, 64) : icon.value;
  if (!src) return letter;
  return (
    <img
      class="tile-img"
      src={src}
      alt=""
      draggable={false}
      onLoad={(e) => {
        if (icon.type !== 'auto') return;
        const img = e.currentTarget as HTMLImageElement;
        void isGenericFavicon(img).then((generic) => generic && setFailedKey(key));
      }}
      onError={() => setFailedKey(key)}
    />
  );
}

/** Pages like chrome://settings can't be opened from a plain link on an extension page. */
function needsTabsApi(url: string) {
  return !/^https?:/i.test(url);
}

export function ShortcutTile(props: {
  shortcut: Shortcut;
  settings: Settings;
  onMenu: (shortcut: Shortcut, x: number, y: number) => void;
  onNudge: (id: string, dir: 'left' | 'right') => void;
  onPointerDown?: (e: PointerEvent, el: HTMLElement) => void;
  className?: string;
}) {
  const { shortcut, settings } = props;
  const newTab = settings.openIn === 'new-tab';

  const onClick = (e: MouseEvent) => {
    if (!needsTabsApi(shortcut.url)) return;
    e.preventDefault();
    if (newTab || e.ctrlKey || e.metaKey) void chrome.tabs.create({ url: shortcut.url });
    else void chrome.tabs.update({ url: shortcut.url });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      props.onNudge(shortcut.id, e.key === 'ArrowLeft' ? 'left' : 'right');
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      props.onMenu(shortcut, r.left, r.bottom);
    }
  };

  return (
    <div
      class={`tile ${props.className ?? ''}`}
      data-id={shortcut.id}
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('.tile-more')) props.onPointerDown?.(e, e.currentTarget as HTMLElement);
      }}
    >
      <a
        class="tile-link"
        href={shortcut.url}
        target={newTab ? '_blank' : undefined}
        rel="noreferrer"
        title={`${shortcut.title}\n${shortcut.url}`}
        draggable={false}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => {
          e.preventDefault();
          props.onMenu(shortcut, e.clientX, e.clientY);
        }}
      >
        <span class="tile-icon">
          <TileIcon shortcut={shortcut} />
        </span>
        {settings.showTitles && <span class="tile-title">{shortcut.title}</span>}
      </a>
      <button
        class="tile-more icon-btn"
        aria-label={`${t('more')}: ${shortcut.title}`}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          props.onMenu(shortcut, r.left, r.bottom + 4);
        }}
      >
        <Icon name="dots" />
      </button>
    </div>
  );
}
