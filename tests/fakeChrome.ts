type Listener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void;

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export class FakeStorageArea {
  store: Record<string, unknown> = {};
  setCalls = 0;
  failNextSet: Error | null = null;
  constructor(
    private area: string,
    private emit: (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void,
  ) {}
  async get(keys?: string | string[] | null) {
    if (keys == null) return clone(this.store);
    const list = Array.isArray(keys) ? keys : [keys];
    const out: Record<string, unknown> = {};
    for (const k of list) if (k in this.store) out[k] = clone(this.store[k]);
    return out;
  }
  async set(items: Record<string, unknown>) {
    if (this.failNextSet) {
      const e = this.failNextSet;
      this.failNextSet = null;
      throw e;
    }
    this.setCalls++;
    const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
    for (const [k, v] of Object.entries(items)) {
      changes[k] = { oldValue: this.store[k], newValue: clone(v) };
      this.store[k] = clone(v);
    }
    this.emit(changes, this.area);
  }
  async remove(keys: string | string[]) {
    const changes: Record<string, { oldValue?: unknown }> = {};
    for (const k of Array.isArray(keys) ? keys : [keys]) {
      changes[k] = { oldValue: this.store[k] };
      delete this.store[k];
    }
    this.emit(changes, this.area);
  }
  async getBytesInUse() {
    return Object.entries(this.store).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
  }
}

export function installFakeChrome() {
  const listeners = new Set<Listener>();
  const emit: Listener = (changes, area) => listeners.forEach((l) => l(changes, area));
  const local = new FakeStorageArea('local', emit);
  const sync = new FakeStorageArea('sync', emit);
  const fake = {
    storage: {
      local,
      sync,
      onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
    },
    runtime: {
      getURL: (p: string) => `chrome-extension://test-id${p.startsWith('/') ? p : `/${p}`}`,
      getManifest: () => ({ version: '0.1.0' }),
    },
    tabs: { create: async () => ({}), update: async () => ({}) },
  };
  (globalThis as unknown as { chrome: unknown }).chrome = fake;
  return fake;
}
