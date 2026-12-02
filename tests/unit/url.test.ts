import { describe, expect, it } from 'vitest';
import { buildSearchUrl, hostnameOf, looksLikeUrl, normalizeUrl, titleFromUrl } from '../../src/lib/url';
import { searchTarget } from '../../src/components/Widgets';
import { moveItem } from '../../src/lib/misc';
import { colorFor, letterFor, chromeFaviconUrl } from '../../src/lib/favicon';

describe('normalizeUrl', () => {
  it.each([
    ['example.com', 'https://example.com/'],
    ['  github.com/user/repo ', 'https://github.com/user/repo'],
    ['http://intranet.local:8080/x', 'http://intranet.local:8080/x'],
    ['localhost', 'http://localhost/'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['localhost:3000/admin?x=1', 'http://localhost:3000/admin?x=1'],
    ['app.localhost:8080', 'http://app.localhost:8080/'],
    ['192.168.1.1', 'http://192.168.1.1/'],
    ['192.168.1.10:8080', 'http://192.168.1.10:8080/'],
    ['[::1]:8080', 'http://[::1]:8080/'],
    ['nas', 'http://nas/'],
    ['nas:5000', 'http://nas:5000/'],
    ['router/admin', 'http://router/admin'],
    ['http://nas:5000', 'http://nas:5000/'],
    ['https://nas:5001/photo', 'https://nas:5001/photo'],
    ['http://localhost:3000', 'http://localhost:3000/'],
    ['https://192.168.1.10', 'https://192.168.1.10/'],
    ['http://[::1]:8080/x', 'http://[::1]:8080/x'],
    ['intranet.corp:8443', 'https://intranet.corp:8443/'],
    ['file:///Users/me/notes.html', 'file:///Users/me/notes.html'],
    ['chrome://settings', 'chrome://settings'],
    ['chrome-extension://abc/page.html', 'chrome-extension://abc/page.html'],
    ['ftp://files.example.com', 'ftp://files.example.com/'],
    ['about:blank', 'about:blank'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  });

  it.each(['', 'not a url', 'javascript:alert(1)', 'data:text/html,hi', 'https://', 'http://a..b', 'nas:99999', '999.1.1.1', 'http://[zz]'])('rejects %j', (input) => {
    expect(normalizeUrl(input)).toBeNull();
  });
});

describe('url helpers', () => {
  it('derives hostnames and titles', () => {
    expect(hostnameOf('https://www.youtube.com/watch')).toBe('youtube.com');
    expect(titleFromUrl('https://mail.google.com/')).toBe('Google');
    expect(titleFromUrl('https://github.com/')).toBe('Github');
    expect(titleFromUrl('http://localhost:3000/')).toBe('Localhost');
    expect(titleFromUrl('http://nas:5000/')).toBe('Nas');
    expect(titleFromUrl('http://192.168.1.10:8080/')).toBe('192.168.1.10:8080');
    expect(titleFromUrl('http://[::1]:8080/')).toBe('[::1]:8080');
    expect(titleFromUrl('file:///Users/me/notes.html')).toBe('notes.html');
  });

  it('treats local-server addresses in the search box as URLs', () => {
    for (const s of ['localhost', 'localhost:3000', 'nas:5000', 'nas/', '192.168.1.10', '192.168.1.10:8080/x', '[::1]:8080', 'http://nas', 'file:///tmp/a.html', 'chrome://flags'])
      expect(looksLikeUrl(s), s).toBe(true);
    for (const s of ['nas', 'rice', 'foo:bar', 'c++', '3.14'])
      expect(looksLikeUrl(s), s).toBe(false);
    const search = { enabled: true, engine: 'google', customUrl: '' } as const;
    expect(searchTarget('nas:5000', search)).toBe('http://nas:5000/');
    expect(searchTarget('192.168.1.10:8080', search)).toBe('http://192.168.1.10:8080/');
    expect(searchTarget('nas', search)).toBe('https://www.google.com/search?q=nas');
  });

  it('detects URL-like search input', () => {
    expect(looksLikeUrl('github.com')).toBe(true);
    expect(looksLikeUrl('https://x.y')).toBe(true);
    expect(looksLikeUrl('localhost:5173')).toBe(true);
    expect(looksLikeUrl('how to cook rice')).toBe(false);
    expect(looksLikeUrl('node.js')).toBe(true);
    expect(looksLikeUrl('v1.2')).toBe(false);
  });

  it('builds search URLs', () => {
    expect(buildSearchUrl('https://s.com/?q=%s', 'a b&c')).toBe('https://s.com/?q=a%20b%26c');
    expect(searchTarget('cats', { enabled: true, engine: 'duckduckgo', customUrl: '' })).toBe('https://duckduckgo.com/?q=cats');
    expect(searchTarget('example.com', { enabled: true, engine: 'google', customUrl: '' })).toBe('https://example.com/');
    expect(searchTarget('x', { enabled: true, engine: 'custom', customUrl: 'https://k.com/s?term=%s' })).toBe('https://k.com/s?term=x');
    expect(searchTarget('   ', { enabled: true, engine: 'google', customUrl: '' })).toBeNull();
  });
});

describe('misc', () => {
  it('moves array items', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });

  it('builds favicon URLs only from the local _favicon API', () => {
    const url = chromeFaviconUrl('https://example.com/', 64)!;
    expect(url.startsWith('chrome-extension://test-id/_favicon/?')).toBe(true);
    expect(new URL(url).searchParams.get('pageUrl')).toBe('https://example.com/');
    expect(letterFor('', 'https://zeta.io')).toBe('Z');
    expect(letterFor('臉書', 'https://facebook.com')).toBe('臉');
    expect(letterFor('', 'http://[::1]:8080/')).toBe('1');
    expect(letterFor('', 'http://nas:5000/')).toBe('N');
    expect(new URL(chromeFaviconUrl('http://nas:5000/')!).searchParams.get('pageUrl')).toBe('http://nas:5000/');
    expect(colorFor('a.com')).toBe(colorFor('a.com'));
  });
});
