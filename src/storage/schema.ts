import { z } from 'zod';

export const SCHEMA_VERSION = 2;

export const IconSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('auto') }),
  z.object({ type: z.literal('url'), value: z.string() }),
  z.object({ type: z.literal('upload'), value: z.string() }),
  z.object({ type: z.literal('letter'), color: z.string().optional() }),
]);

export const ShortcutSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  url: z.string().min(1),
  icon: IconSchema.default({ type: 'auto' }),
  createdAt: z.number().default(0),
  updatedAt: z.number().default(0),
});

export const FolderSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  shortcutIds: z.array(z.string()).default([]),
  updatedAt: z.number().default(0),
});

/** `root` lists the home grid in order; each id is either a shortcut or a folder. */
export const LayoutSchema = z.object({
  root: z.array(z.string()).default([]),
});

export const SettingsSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  language: z.enum(['auto', 'zh_TW', 'en']).default('auto'),
  gridColumns: z.number().int().min(3).max(12).default(8),
  tileSize: z.enum(['s', 'm', 'l']).default('m'),
  openIn: z.enum(['same-tab', 'new-tab']).default('same-tab'),
  showTitles: z.boolean().default(true),
  greetingName: z.string().default(''),
  clock: z
    .object({
      enabled: z.boolean().default(true),
      format: z.enum(['12h', '24h']).default('24h'),
      showSeconds: z.boolean().default(false),
      showGreeting: z.boolean().default(true),
    })
    .prefault({}),
  search: z
    .object({
      enabled: z.boolean().default(true),
      engine: z.enum(['google', 'bing', 'duckduckgo', 'custom']).default('google'),
      customUrl: z.string().default(''),
    })
    .prefault({}),
  background: z
    .object({
      type: z.enum(['color', 'gradient', 'image']).default('gradient'),
      color: z.string().default('#2b3a55'),
      gradient: z.string().default('linear-gradient(135deg, #355c7d 0%, #6c5b7b 50%, #c06c84 100%)'),
      blur: z.number().min(0).max(20).default(0),
      dim: z.number().min(0).max(80).default(15),
      // Bumped whenever the IndexedDB image changes so other open tabs reload it.
      imageVersion: z.number().default(0),
    })
    .prefault({}),
  syncEnabled: z.boolean().default(true),
});

export const AppDataSchema = z.object({
  schemaVersion: z.number().int(),
  updatedAt: z.number().default(0),
  settings: SettingsSchema.prefault({}),
  layout: LayoutSchema.prefault({}),
  folders: z.record(z.string(), FolderSchema).default({}),
  shortcuts: z.record(z.string(), ShortcutSchema).default({}),
});

export const ExportFileSchema = z.object({
  app: z.literal('alf-newtab'),
  schemaVersion: z.number().int(),
  exportedAt: z.string(),
  settings: z.unknown(),
  layout: z.unknown(),
  folders: z.array(z.unknown()).optional(),
  groups: z.array(z.unknown()).optional(),
  shortcuts: z.array(z.unknown()),
});

export type Icon = z.infer<typeof IconSchema>;
export type Shortcut = z.infer<typeof ShortcutSchema>;
export type Folder = z.infer<typeof FolderSchema>;
export type Layout = z.infer<typeof LayoutSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type AppData = z.infer<typeof AppDataSchema>;
export type ExportFile = {
  app: 'alf-newtab';
  schemaVersion: number;
  exportedAt: string;
  settings: Settings;
  layout: Layout;
  folders: Folder[];
  shortcuts: Shortcut[];
};

export function defaultSettings(): Settings {
  return SettingsSchema.parse({});
}
