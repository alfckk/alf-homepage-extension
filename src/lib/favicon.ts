import { hostnameOf } from './url';

/** Chrome's built-in favicon cache (requires the "favicon" permission); never contacts external services. */
export function chromeFaviconUrl(pageUrl: string, size = 64): string | null {
  if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) return null;
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', pageUrl);
  url.searchParams.set('size', String(size));
  return url.toString();
}

export function letterFor(title: string, url: string): string {
  const source = title.trim() || hostnameOf(url);
  // Skips punctuation such as the "[" of an IPv6 host.
  const chars = Array.from(source);
  const ch = chars.find((c) => /[\p{L}\p{N}]/u.test(c)) ?? chars[0] ?? '?';
  return ch.toUpperCase();
}

export function colorFor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 55% 45%)`;
}

function samplePixels(img: HTMLImageElement): Uint8ClampedArray | null {
  try {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }
}

let defaultPixels: Promise<Uint8ClampedArray | null> | undefined;

/** Pixels of the generic globe Chrome serves for pages it has no icon for. */
function getDefaultPixels(): Promise<Uint8ClampedArray | null> {
  defaultPixels ??= new Promise((resolve) => {
    const src = chromeFaviconUrl('https://alf-newtab-unvisited.invalid/');
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(samplePixels(img));
    img.onerror = () => resolve(null);
    img.src = src;
  });
  return defaultPixels;
}

/** True when Chrome only had its generic placeholder icon, so a letter tile looks better. */
export async function isGenericFavicon(img: HTMLImageElement): Promise<boolean> {
  const [def, mine] = [await getDefaultPixels(), samplePixels(img)];
  if (!def || !mine || def.length !== mine.length) return false;
  let diff = 0;
  for (let i = 0; i < def.length; i++) diff += Math.abs(def[i] - mine[i]);
  // Small tolerance for resampling differences between icon sizes.
  return diff / def.length < 3;
}

/** Resizes a user-uploaded image to a square PNG data URL so it stays small in chrome.storage.local. */
export async function fileToIconDataUrl(file: File, size = 64): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = Math.min(size / bitmap.width, size / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  return canvas.toDataURL('image/png');
}
