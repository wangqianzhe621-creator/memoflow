import Dexie, { type Table } from 'dexie';
import type {
  AudioCacheRecord,
  CardRecord,
  ReviewLogRecord,
  UserSettings,
  VocabEntry,
  WordBook,
} from '../types';

export const DEFAULT_SETTINGS: UserSettings = {
  activeBookIds: ['cet4'],
  activeBookId: 'cet4',
  dailyNewLimit: 20,
  dailyReviewLimit: 100,
  accent: 'us',
  autoPlayAudio: true,
  audioMode: 'hybrid',
  theme: 'light',
};

export function normalizeSettings(
  raw?: Partial<UserSettings> | null
): UserSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(raw ?? {}) };
  const rawList = Array.isArray(raw?.activeBookIds) ? raw.activeBookIds : [];
  const legacySingle =
    typeof raw?.activeBookId === 'string' && raw.activeBookId.trim()
      ? [raw.activeBookId.trim()]
      : [];

  const sourceList = rawList.length > 0 ? rawList : legacySingle;
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const id of sourceList) {
    if (typeof id !== 'string') continue;
    const clean = id.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    deduped.push(clean);
  }

  const activeBookIds =
    deduped.length > 0 ? deduped : [...DEFAULT_SETTINGS.activeBookIds];

  return {
    ...merged,
    activeBookIds,
    activeBookId: activeBookIds[0],
  };
}

interface SettingRow {
  key: string;
  value: UserSettings;
}

export class MemoFlowDB extends Dexie {
  books!: Table<WordBook, string>;
  vocab!: Table<VocabEntry, string>;
  cards!: Table<CardRecord, string>;
  reviewLogs!: Table<ReviewLogRecord, number>;
  settings!: Table<SettingRow, string>;
  audioCache!: Table<AudioCacheRecord, string>;

  constructor() {
    super('memoflow-db');
    this.version(1).stores({
      books: 'id, isCustom, createdAt',
      vocab: 'key',
      cards: 'word, status, dueAt, updatedAt',
      reviewLogs: '++id, word, dayKey, reviewedAt',
      settings: 'key',
    });
    this.version(2).stores({
      books: 'id, isCustom, createdAt',
      vocab: 'key',
      cards: 'word, status, dueAt, updatedAt',
      reviewLogs: '++id, word, dayKey, reviewedAt',
      settings: 'key',
      audioCache: 'key, createdAt',
    });
  }
}

export const db = new MemoFlowDB();

const SETTINGS_KEY = 'user_settings';

export async function getSettings(): Promise<UserSettings> {
  const row = await db.settings.get(SETTINGS_KEY);
  return normalizeSettings(row?.value);
}

export async function updateSettings(
  partial: Partial<UserSettings>
): Promise<UserSettings> {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...partial });
  await db.settings.put({ key: SETTINGS_KEY, value: next });
  return next;
}

export async function getAudioCacheStats(): Promise<{
  count: number;
  totalBytes: number;
}> {
  const rows = await db.audioCache.toArray();
  let totalBytes = 0;
  for (const r of rows) {
    totalBytes += r.size || r.blob?.size || 0;
  }
  return { count: rows.length, totalBytes };
}

export async function clearAudioCache(): Promise<void> {
  await db.audioCache.clear();
}
