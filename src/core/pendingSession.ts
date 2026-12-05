export interface PendingRedrill {
  word: string;
  isNew: boolean;
  requeueReason: 'again' | 'hard';
}

const STORAGE_KEY = 'gemi_pending_redrills_v1';

interface StoredPayload {
  dayKey: string;
  items: PendingRedrill[];
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function loadPendingRedrills(dayKey: string): PendingRedrill[] {
  const store = getStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredPayload>;
    if (parsed.dayKey !== dayKey || !Array.isArray(parsed.items)) {
      store.removeItem(STORAGE_KEY);
      return [];
    }
    return parsed.items.filter(
      (x): x is PendingRedrill =>
        Boolean(x && typeof x.word === 'string' && x.word.trim())
    );
  } catch {
    return [];
  }
}

export function savePendingRedrills(
  dayKey: string,
  items: PendingRedrill[]
): PendingRedrill[] {
  const deduped: PendingRedrill[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const w = item.word.trim().toLowerCase();
    if (!w || seen.has(w)) continue;
    seen.add(w);
    deduped.push({ ...item, word: w });
  }

  const store = getStorage();
  if (store) {
    try {
      if (deduped.length === 0) {
        store.removeItem(STORAGE_KEY);
      } else {
        store.setItem(
          STORAGE_KEY,
          JSON.stringify({ dayKey, items: deduped } satisfies StoredPayload)
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }
  return deduped;
}

export function upsertPendingRedrill(
  dayKey: string,
  item: PendingRedrill
): PendingRedrill[] {
  const current = loadPendingRedrills(dayKey);
  const w = item.word.trim().toLowerCase();
  const filtered = current.filter((x) => x.word !== w);
  return savePendingRedrills(dayKey, [...filtered, { ...item, word: w }]);
}

export function removePendingRedrill(
  dayKey: string,
  word: string
): PendingRedrill[] {
  const w = word.trim().toLowerCase();
  const current = loadPendingRedrills(dayKey);
  return savePendingRedrills(
    dayKey,
    current.filter((x) => x.word !== w)
  );
}
