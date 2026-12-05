import Dexie, { type Table } from 'dexie';
import type {
  CardRecord,
  ReviewLogRecord,
  UserSettings,
  VocabEntry,
  WordBook,
} from '../types';

export const DEFAULT_SETTINGS: UserSettings = {
  activeBookId: 'cet4',
  dailyNewLimit: 20,
  dailyReviewLimit: 100,
  accent: 'us',
  autoPlayAudio: true,
  audioMode: 'hybrid',
  theme: 'light',
};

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

  constructor() {
    super('memoflow-db');
    this.version(1).stores({
      books: 'id, isCustom, createdAt',
      vocab: 'key',
      cards: 'word, status, dueAt, updatedAt',
      reviewLogs: '++id, word, dayKey, reviewedAt',
      settings: 'key',
    });
  }
}

export const db = new MemoFlowDB();

const SETTINGS_KEY = 'user_settings';

export async function getSettings(): Promise<UserSettings> {
  const row = await db.settings.get(SETTINGS_KEY);
  if (!row) {
    return { ...DEFAULT_SETTINGS };
  }
  return { ...DEFAULT_SETTINGS, ...row.value };
}

export async function updateSettings(
  partial: Partial<UserSettings>
): Promise<UserSettings> {
  const current = await getSettings();
  const next: UserSettings = { ...current, ...partial };
  await db.settings.put({ key: SETTINGS_KEY, value: next });
  return next;
}
