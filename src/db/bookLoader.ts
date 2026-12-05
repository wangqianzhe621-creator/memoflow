import { db } from './database';
import { parseWordlistText } from '../core/wordlistParser';
import type {
  BookCatalogItem,
  CompactVocabEntry,
  VocabEntry,
  WordBook,
} from '../types';

let lookupCache: Record<string, CompactVocabEntry> | null = null;
let lookupPromise: Promise<Record<string, CompactVocabEntry>> | null = null;

let catalogCache: BookCatalogItem[] | null = null;
let catalogPromise: Promise<BookCatalogItem[]> | null = null;

const bookInstallPromises = new Map<string, Promise<WordBook>>();

function toVocabEntry(
  key: string,
  compact: CompactVocabEntry,
  isCustom = false
): VocabEntry {
  return {
    key,
    w: compact.w,
    us: compact.us,
    uk: compact.uk,
    t: compact.t,
    s: compact.s,
    ph: compact.ph,
    r: compact.r,
    rel: compact.rel,
    isCustom,
  };
}

export async function fetchCatalog(): Promise<BookCatalogItem[]> {
  if (catalogCache) {
    return catalogCache;
  }
  if (catalogPromise) {
    return catalogPromise;
  }

  catalogPromise = (async () => {
    const resp = await fetch('/dicts/catalog.json');
    if (!resp.ok) {
      throw new Error(`无法加载词书目录 (${resp.status})`);
    }
    const data = (await resp.json()) as BookCatalogItem[];
    catalogCache = data;
    return data;
  })().finally(() => {
    catalogPromise = null;
  });

  return catalogPromise;
}

async function fetchLookupDict(): Promise<Record<string, CompactVocabEntry>> {
  if (lookupCache) {
    return lookupCache;
  }
  if (lookupPromise) {
    return lookupPromise;
  }

  lookupPromise = (async () => {
    const resp = await fetch('/dicts/lookup.json');
    if (!resp.ok) {
      throw new Error(`无法加载离线词典 (${resp.status})`);
    }
    const data = (await resp.json()) as Record<string, CompactVocabEntry>;
    lookupCache = data;
    return data;
  })().finally(() => {
    lookupPromise = null;
  });

  return lookupPromise;
}

export async function ensureBookInstalled(bookId: string): Promise<WordBook> {
  const existing = await db.books.get(bookId);
  if (existing) {
    return existing;
  }

  const inflight = bookInstallPromises.get(bookId);
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    const again = await db.books.get(bookId);
    if (again) {
      return again;
    }

    const catalog = await fetchCatalog();
    const meta = catalog.find((item) => item.id === bookId);
    if (!meta) {
      throw new Error(`未找到词书: ${bookId}`);
    }

    const resp = await fetch(`/dicts/${meta.file}`);
    if (!resp.ok) {
      throw new Error(`下载词书 ${meta.title} 失败 (${resp.status})`);
    }
    const entries = (await resp.json()) as CompactVocabEntry[];

    const words: string[] = [];
    const vocabItems: VocabEntry[] = [];
    for (const item of entries) {
      const key = item.w.trim().toLowerCase();
      if (!key) continue;
      words.push(key);
      vocabItems.push(toVocabEntry(key, item, false));
    }

    const CHUNK_SIZE = 1000;
    for (let i = 0; i < vocabItems.length; i += CHUNK_SIZE) {
      await db.vocab.bulkPut(vocabItems.slice(i, i + CHUNK_SIZE));
    }

    const book: WordBook = {
      id: meta.id,
      title: meta.title,
      subtitle: meta.subtitle,
      words,
      isCustom: false,
      createdAt: Date.now(),
    };
    await db.books.put(book);
    return book;
  })().finally(() => {
    bookInstallPromises.delete(bookId);
  });

  bookInstallPromises.set(bookId, task);
  return task;
}

export interface CustomImportResult {
  book: WordBook;
  totalCount: number;
  matchedCount: number;
  unmatchedWords: string[];
}

export async function importCustomWordlist(
  title: string,
  rawText: string
): Promise<CustomImportResult> {
  const cleanTitle = title.trim() || `自定义词单 ${new Date().toLocaleDateString()}`;
  const words = parseWordlistText(rawText);
  if (words.length === 0) {
    throw new Error('未识别到有效的英文单词，请检查输入格式');
  }

  const existingVocab = await db.vocab.bulkGet(words);
  const missingKeys: string[] = [];
  words.forEach((key, idx) => {
    if (!existingVocab[idx]) {
      missingKeys.push(key);
    }
  });

  let lookup: Record<string, CompactVocabEntry> = {};
  if (missingKeys.length > 0) {
    try {
      lookup = await fetchLookupDict();
    } catch {
      lookup = {};
    }
  }

  const toPut: VocabEntry[] = [];
  const unmatchedWords: string[] = [];
  let matchedCount = words.length - missingKeys.length;

  for (const key of missingKeys) {
    const found = lookup[key];
    if (found) {
      matchedCount += 1;
      toPut.push(toVocabEntry(key, found, false));
    } else {
      unmatchedWords.push(key);
      toPut.push({
        key,
        w: key,
        t: [{ p: '', c: '自定义生词（点击编辑释义）' }],
        isCustom: true,
      });
    }
  }

  if (toPut.length > 0) {
    const CHUNK_SIZE = 1000;
    for (let i = 0; i < toPut.length; i += CHUNK_SIZE) {
      await db.vocab.bulkPut(toPut.slice(i, i + CHUNK_SIZE));
    }
  }

  const book: WordBook = {
    id: `custom_${Date.now()}`,
    title: cleanTitle,
    subtitle: `自定义词单 · ${words.length} 词`,
    words,
    isCustom: true,
    createdAt: Date.now(),
  };
  await db.books.put(book);

  return {
    book,
    totalCount: words.length,
    matchedCount,
    unmatchedWords,
  };
}
