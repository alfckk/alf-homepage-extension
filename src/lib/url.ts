const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'chrome:', 'chrome-extension:', 'file:', 'edge:', 'about:']);

/** Adds https:// when missing and returns a canonical URL string, or null when the input is not a usable URL. */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  const withScheme = SCHEME_RE.test(raw) && !/^[^/]+:\d+/.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return null;
  if ((url.protocol === 'http:' || url.protocol === 'https:') && !isPlausibleHost(url.hostname)) return null;
  return url.href;
}

function isPlausibleHost(hostname: string): boolean {
  if (hostname === 'localhost') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.startsWith('[')) return true;
  return hostname.includes('.') && !hostname.startsWith('.') && !hostname.endsWith('.');
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** A readable default title derived from the URL, e.g. "github.com" -> "Github". */
export function titleFromUrl(url: string): string {
  const host = hostnameOf(url);
  const parts = host.split('.');
  const main = parts.length > 2 ? parts[parts.length - 2] : parts[0];
  const name = main || host;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** True when the search box input should be opened as a URL rather than searched. */
export function looksLikeUrl(input: string): boolean {
  const s = input.trim();
  if (!s || /\s/.test(s)) return false;
  if (/^(https?|chrome|file):/i.test(s)) return true;
  if (/^localhost(:\d+)?(\/|$)/i.test(s)) return true;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(s) && /\.[a-z]{2,}(:\d+)?(\/|$)/i.test(s);
}

export function buildSearchUrl(template: string, query: string): string {
  const q = encodeURIComponent(query.trim());
  return template.includes('%s') ? template.replace(/%s/g, q) : template + q;
}
