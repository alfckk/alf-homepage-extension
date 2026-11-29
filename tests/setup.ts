import 'fake-indexeddb/auto';
import { afterEach, beforeEach } from 'vitest';
import { installFakeChrome } from './fakeChrome';

beforeEach(() => {
  installFakeChrome();
});

afterEach(() => {
  document.body.innerHTML = '';
});
