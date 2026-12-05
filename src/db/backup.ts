import { db, getSettings, normalizeSettings } from './database';
import { ensureBookInstalled } from './bookLoader';
import { getLocalDayKey } from '../core/stats';
import type { BackupPayload, CardRecord, VocabEntry, WordBook } from '../types';

export { parseWordlistText } from '../core/wordlistParser';

export async function buildBackupPayload(): Promise<BackupPayload> {
  const [settings, books, cards, reviewLogs, customVocab] = await Promise.all([
    getSettings(),
    db.books.toArray(),
    db.cards.toArray(),
    db.reviewLogs.toArray(),
    db.vocab.filter((v) => v.isCustom === true).toArray(),
  ]);

  const customBooks = books.filter((b) => b.isCustom);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    customBooks,
    cards,
    reviewLogs,
    customVocab,
  };
}

export async function exportBackup(): Promise<void> {
  const payload = await buildBackupPayload();
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gemi-words-backup-${getLocalDayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function validateBackupPayload(raw: unknown): BackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('备份文件格式无效');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error('不支持的备份文件版本');
  }
  if (!Array.isArray(obj.cards) || !Array.isArray(obj.reviewLogs)) {
    throw new Error('备份文件缺少学习记录数据');
  }
  if (!Array.isArray(obj.customBooks) || !Array.isArray(obj.customVocab)) {
    throw new Error('备份文件缺少词单数据');
  }

  const rawSettings =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : {};

  return {
    version: 1,
    exportedAt:
      typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    settings: normalizeSettings(rawSettings as Partial<BackupPayload['settings']>),
    customBooks: obj.customBooks as WordBook[],
    cards: obj.cards as CardRecord[],
    reviewLogs: obj.reviewLogs as BackupPayload['reviewLogs'],
    customVocab: obj.customVocab as VocabEntry[],
  };
}

export async function validateAndImportBackup(
  jsonString: string,
  mode: 'replace' | 'merge'
): Promise<{ importedCards: number; importedLogs: number; importedBooks: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('JSON 解析失败，请确认文件未损坏');
  }

  const payload = validateBackupPayload(parsed);

  await db.transaction(
    'rw',
    [db.books, db.vocab, db.cards, db.reviewLogs, db.settings],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          db.cards.clear(),
          db.reviewLogs.clear(),
          db.books.filter((b) => b.isCustom).delete(),
          db.vocab.filter((v) => v.isCustom === true).delete(),
        ]);

        if (payload.customVocab.length > 0) {
          await db.vocab.bulkPut(payload.customVocab);
        }
        if (payload.customBooks.length > 0) {
          await db.books.bulkPut(payload.customBooks);
        }
        if (payload.cards.length > 0) {
          await db.cards.bulkPut(payload.cards);
        }
        if (payload.reviewLogs.length > 0) {
          const logsWithoutId = payload.reviewLogs.map(({ id: _id, ...rest }) => rest);
          await db.reviewLogs.bulkAdd(logsWithoutId);
        }
        await db.settings.put({ key: 'user_settings', value: payload.settings });
      } else {
        if (payload.customVocab.length > 0) {
          await db.vocab.bulkPut(payload.customVocab);
        }
        if (payload.customBooks.length > 0) {
          await db.books.bulkPut(payload.customBooks);
        }
        // Merge cards: keep the newer updatedAt record per word
        if (payload.cards.length > 0) {
          const existingCards = await db.cards.bulkGet(
            payload.cards.map((c) => c.word)
          );
          const toPut: CardRecord[] = [];
          payload.cards.forEach((incoming, idx) => {
            const cur = existingCards[idx];
            if (!cur || incoming.updatedAt >= cur.updatedAt) {
              toPut.push(incoming);
            }
          });
          if (toPut.length > 0) {
            await db.cards.bulkPut(toPut);
          }
        }
        // Merge logs: deduplicate by word + reviewedAt
        if (payload.reviewLogs.length > 0) {
          const existingLogs = await db.reviewLogs.toArray();
          const sigSet = new Set(
            existingLogs.map((l) => `${l.word}::${l.reviewedAt}`)
          );
          const freshLogs = payload.reviewLogs
            .filter((l) => !sigSet.has(`${l.word}::${l.reviewedAt}`))
            .map(({ id: _id, ...rest }) => rest);
          if (freshLogs.length > 0) {
            await db.reviewLogs.bulkAdd(freshLogs);
          }
        }
      }
    }
  );

  // Ensure all non-custom active books are installed
  try {
    const settings = await getSettings();
    for (const id of settings.activeBookIds) {
      if (!id.startsWith('custom_')) {
        await ensureBookInstalled(id);
      }
    }
  } catch {
    // Offline or custom book missing — safe to ignore during restore
  }

  return {
    importedCards: payload.cards.length,
    importedLogs: payload.reviewLogs.length,
    importedBooks: payload.customBooks.length,
  };
}
