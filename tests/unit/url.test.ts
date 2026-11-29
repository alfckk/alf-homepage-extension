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
    ['localhost:3000', 'https://localhost:3000/'],
    ['192.168.1.1', 'https://192.168.1.1/'],
    ['chrome://settings', 'chrome://settings'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  });

  it.each(['', 'not a url', 'javascript:alert(1)', 'data:text/html,hi', 'foo', 'https://'])('rejects %j', (input) => {
    expect(normalizeUrl(input)).toBeNull();
  });
});

describe('url helpers', () => {
  it('derives hostnames and titles', () => {
    expect(hostnameOf('https://www.youtube.com/watch')).toBe('youtube.com');
    expect(titleFromUrl('https://mail.google.com/')).toBe('Google');
    expect(titleFromUrl('https://github.com/')).toBe('Github');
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
    expect(colorFor('a.com')).toBe(colorFor('a.com'));
  });
});
