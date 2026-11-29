import { useEffect, useState } from 'preact/hooks';
import type { Settings } from '../storage/schema';
import { buildSearchUrl, looksLikeUrl, normalizeUrl } from '../lib/url';
import { currentLang, t } from '../lib/i18n';
import { Icon } from './common';

export function greetingKey(hour: number) {
  if (hour >= 5 && hour < 12) return 'goodMorning' as const;
  if (hour >= 12 && hour < 18) return 'goodAfternoon' as const;
  if (hour >= 18 && hour < 23) return 'goodEvening' as const;
  return 'goodNight' as const;
}

export function formatTime(date: Date, format: '12h' | '24h', showSeconds: boolean) {
  const h = date.getHours();
  const hh = format === '12h' ? String(h % 12 || 12) : String(h).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return { time: showSeconds ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`, suffix: format === '12h' ? (h < 12 ? 'AM' : 'PM') : '' };
}

export function Clock({ settings }: { settings: Settings }) {
  const [now, setNow] = useState(() => new Date());
  const { format, showSeconds, showGreeting } = settings.clock;
  useEffect(() => {
    const tick = () => setNow(new Date());
    const interval = setInterval(tick, showSeconds ? 1000 : 5000);
    return () => clearInterval(interval);
  }, [showSeconds]);
  const { time, suffix } = formatTime(now, format, showSeconds);
  const name = settings.greetingName.trim();
  const greeting = t(greetingKey(now.getHours()));
  const dateText = now.toLocaleDateString(currentLang.value === 'zh_TW' ? 'zh-TW' : 'en', { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div class="clock-block">
      <div class="clock" aria-live="off">
        {time}
        {suffix && <span class="clock-suffix">{suffix}</span>}
      </div>
      <div class="date">{dateText}</div>
      {showGreeting && <div class="greeting">{name ? `${greeting}${currentLang.value === 'zh_TW' ? '，' : ', '}${name}` : greeting}</div>}
    </div>
  );
}

export const SEARCH_ENGINES = {
  google: 'https://www.google.com/search?q=%s',
  bing: 'https://www.bing.com/search?q=%s',
  duckduckgo: 'https://duckduckgo.com/?q=%s',
} as const;

export function searchTarget(query: string, search: Settings['search']): string | null {
  const q = query.trim();
  if (!q) return null;
  if (looksLikeUrl(q)) {
    const u = normalizeUrl(q);
    if (u) return u;
  }
  const template = search.engine === 'custom' ? search.customUrl || SEARCH_ENGINES.google : SEARCH_ENGINES[search.engine];
  return buildSearchUrl(template, q);
}

export function SearchBar({ settings }: { settings: Settings }) {
  const [q, setQ] = useState('');
  return (
    <form
      class="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const target = searchTarget(q, settings.search);
        if (target) window.location.href = target;
      }}
    >
      <Icon name="search" />
      <input type="search" name="q" aria-label={t('searchPlaceholder')} placeholder={t('searchPlaceholder')} value={q} onInput={(e) => setQ(e.currentTarget.value)} />
    </form>
  );
}
