import { AppDataSchema, SCHEMA_VERSION, type AppData } from './schema';
import { normalize } from './ops';

type Raw = Record<string, unknown>;
type RawGroup = { id: string; name?: string; shortcutIds?: string[]; updatedAt?: number };

const toRecord = (v: unknown) => (Array.isArray(v) ? Object.fromEntries(v.map((x: { id: string }) => [x.id, x])) : (v ?? {}));

/** migrations[n] upgrades raw data from schema version n to n + 1. */
export const migrations: Record<number, (raw: Raw) => Raw> = {
  // v0 was the pre-release shape: groups/shortcuts as arrays and no defaultGroupId.
  0: (raw) => ({ ...raw, groups: toRecord(raw.groups), shortcuts: toRecord(raw.shortcuts), layout: { ...((raw.layout ?? {}) as Raw) } }),

  // v1 had groups (Sections/Tabs); v2 has one home grid plus folders. The default group's shortcuts
  // become the grid, every other group becomes a folder appended to the grid in group order.
  1: (raw) => {
    const groups = toRecord(raw.groups) as Record<string, RawGroup>;
    const layout = (raw.layout ?? {}) as { groupOrder?: string[]; defaultGroupId?: string };
    const order = (layout.groupOrder ?? []).filter((id) => groups[id]);
    for (const id of Object.keys(groups)) if (!order.includes(id)) order.push(id);
    const defaultId = layout.defaultGroupId && groups[layout.defaultGroupId] ? layout.defaultGroupId : order[0];
    const root: string[] = [...(groups[defaultId]?.shortcutIds ?? [])];
    const folders: Record<string, RawGroup> = {};
    for (const id of order) {
      if (id === defaultId) continue;
      const g = groups[id];
      folders[id] = { id, name: g.name ?? '', shortcutIds: g.shortcutIds ?? [], updatedAt: g.updatedAt ?? 0 };
      root.push(id);
    }
    const { groups: _g, ...rest } = raw;
    const settings = { ...((raw.settings ?? {}) as Raw) };
    delete settings.groupDisplay;
    return { ...rest, settings, folders, layout: { root } };
  },
};

export class MigrationError extends Error {}

export function migrate(input: unknown): AppData {
  if (!input || typeof input !== 'object') throw new MigrationError('Data is not an object');
  let raw = { ...(input as Raw) };
  let version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (version > SCHEMA_VERSION) throw new MigrationError(`Data is from a newer version (${version})`);
  while (version < SCHEMA_VERSION) {
    const step = migrations[version];
    if (!step) throw new MigrationError(`No migration from version ${version}`);
    raw = step(raw);
    version += 1;
    raw.schemaVersion = version;
  }
  return normalize(AppDataSchema.parse(raw));
}
