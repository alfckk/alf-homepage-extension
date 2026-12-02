const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
/** `host:port...` looks like a scheme to the URL parser, so it must be recognised before scheme detection. */
const HOST_PORT_RE = /^[^/?#:@[\]]+:\d+(?:[/?#]|$)/;
/** Schemes that run script or embed content; never stored as shortcuts. */
const BLOCKED_PROTOCOLS = new Set(['javascript:', 'data:', 'vbscript:', 'blob:']);
const KNOWN_SCHEMES = ['http', 'https', 'file', 'ftp', 'chrome', 'chrome-extension', 'edge', 'about', 'view-source'];
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const LABEL_RE = /^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?$/i;

function hasExplicitScheme(raw: string): boolean {
  return SCHEME_RE.test(raw) && !HOST_PORT_RE.test(raw);
}

/** Hosts reached over plain http by default: loopback, IP literals and single-label intranet names. */
function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h.endsWith('.localhost') || IPV4_RE.test(h) || h.startsWith('[') || !h.includes('.');
}

function isValidHost(hostname: string): boolean {
  if (!hostname) return false;
  if (hostname.startsWith('[')) return true;
  if (IPV4_RE.test(hostname)) return hostname.split('.').every((n) => Number(n) <= 255);
  // The URL parser punycodes IDNs, so labels are ASCII here.
  return hostname.split('.').every((label) => LABEL_RE.test(label));
}

/**
 * Returns a canonical URL string, or null when the input is not a usable URL.
 * Bare input gets http:// for localhost, IPs and single-label hosts (e.g. `nas:5000`) and https:// otherwise.
 */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  const explicit = hasExplicitScheme(raw);
  let url: URL;
  try {
    url = new URL(explicit ? raw : `http://${raw}`);
  } catch {
    return null;
  }
  if (BLOCKED_PROTOCOLS.has(url.protocol)) return null;
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (!isValidHost(url.hostname)) return null;
    if (!explicit && !isLocalHost(url.hostname)) url.protocol = 'https:';
  }
  return url.href;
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
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    /* fall through to the hostname heuristic */
  }
  if (parsed) {
    if (IPV4_RE.test(parsed.hostname) || parsed.hostname.startsWith('[')) return parsed.host;
    if (!parsed.hostname) {
      const last = parsed.pathname.split('/').filter(Boolean).pop() ?? '';
      let segment = last;
      try {
        segment = decodeURIComponent(last);
      } catch {
        /* keep the encoded segment */
      }
      return segment || parsed.protocol.replace(/:$/, '');
    }
  }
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
  if (new RegExp(`^(${KNOWN_SCHEMES.join('|')}):`, 'i').test(s)) return true;
  if (/^([\w-]+\.)*localhost(:\d+)?([/?#]|$)/i.test(s)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(s)) return true;
  if (/^\[[0-9a-f:.]+\](:\d+)?([/?#]|$)/i.test(s)) return true;
  // Single-label intranet host, but only with a port or path so plain words are still searched.
  if (/^[\w-]+(:\d+([/?#]|$)|\/)/.test(s)) return true;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(s) && /\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(s);
}

export function buildSearchUrl(template: string, query: string): string {
  const q = encodeURIComponent(query.trim());
  return template.includes('%s') ? template.replace(/%s/g, q) : template + q;
}
