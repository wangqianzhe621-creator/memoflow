import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  db,
  getSettings,
  normalizeSettings,
  updateSettings,
} from './db/database';
import { ensureBookInstalled, fetchCatalog } from './db/bookLoader';
import { buildDailyQueue, type QueueItem } from './core/sessionQueue';
import {
  loadPendingRedrills,
  type PendingRedrill,
} from './core/pendingSession';
import { computeStreak, getEndOfTodayMs, getLocalDayKey } from './core/stats';
import { BottomNav, type NavTab } from './components/BottomNav';
import { StudyHome } from './components/StudyHome';
import { StudySession } from './components/StudySession';
import { BooksPage } from './components/BooksPage';
import { StatsSettingsPage } from './components/StatsSettingsPage';
import type {
  BookCatalogItem,
  CardRecord,
  UserSettings,
  WordBook,
} from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [catalog, setCatalog] = useState<BookCatalogItem[]>([]);
  const [loadingBook, setLoadingBook] = useState(true);
  const [sessionQueue, setSessionQueue] = useState<QueueItem[] | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  const todayKey = getLocalDayKey();
  const [pendingRedrills, setPendingRedrills] = useState<PendingRedrill[]>(() =>
    loadPendingRedrills(todayKey)
  );

  const settingsRow = useLiveQuery(() => db.settings.get('user_settings'));
  const settings: UserSettings = useMemo(
    () => normalizeSettings(settingsRow?.value),
    [settingsRow]
  );

  const books = useLiveQuery(() => db.books.toArray(), [], []);
  const cards = useLiveQuery(() => db.cards.toArray(), [], []);
  const logs = useLiveQuery(() => db.reviewLogs.toArray(), [], []);

  // Apply theme class to <html> and sync native status bar icons
  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => {
      root.classList.toggle('dark', dark);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', dark ? '#0E1116' : '#F6F7F9');
      }
      if (Capacitor.isNativePlatform()) {
        void StatusBar.setStyle({
          style: dark ? Style.Dark : Style.Light,
        }).catch(() => {});
        void StatusBar.setBackgroundColor({
          color: dark ? '#0E1116' : '#F6F7F9',
        }).catch(() => {});
      }
    };

    if (settings.theme === 'dark') {
      apply(true);
      return;
    }
    if (settings.theme === 'light') {
      apply(false);
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    apply(mq.matches);
    const handler = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme]);

  // Initial bootstrap: load catalog and ensure all active books are installed locally
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setLoadingBook(true);
      try {
        const [cat, curSettings] = await Promise.all([
          fetchCatalog(),
          getSettings(),
        ]);
        if (cancelled) return;
        setCatalog(cat);
        for (const bookId of curSettings.activeBookIds) {
          if (!bookId.startsWith('custom_')) {
            await ensureBookInstalled(bookId);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : '初始化词库失败');
        }
      } finally {
        if (!cancelled) {
          setLoadingBook(false);
        }
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const booksById = useMemo(() => {
    const m = new Map<string, WordBook>();
    books.forEach((b) => m.set(b.id, b));
    return m;
  }, [books]);

  const activeBooks = useMemo(
    () =>
      settings.activeBookIds
        .map((id) => booksById.get(id))
        .filter((b): b is WordBook => Boolean(b)),
    [booksById, settings.activeBookIds]
  );

  const mergedActiveWords = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const book of activeBooks) {
      for (const raw of book.words) {
        const w = raw.trim().toLowerCase();
        if (!w || seen.has(w)) continue;
        seen.add(w);
        out.push(w);
      }
    }
    return out;
  }, [activeBooks]);

  const cardsByWord = useMemo(() => {
    const map = new Map<string, CardRecord>();
    cards.forEach((c) => map.set(c.word, c));
    return map;
  }, [cards]);

  const pendingWordSet = useMemo(
    () => new Set(pendingRedrills.map((p) => p.word)),
    [pendingRedrills]
  );

  const { reviewedToday, newToday } = useMemo(() => {
    let rev = 0;
    let nw = 0;
    for (const log of logs) {
      if (log.dayKey === todayKey) {
        if (pendingWordSet.has(log.word)) continue;
        if (log.isNew) nw += 1;
        else rev += 1;
      }
    }
    return { reviewedToday: rev, newToday: nw };
  }, [logs, pendingWordSet, todayKey]);

  const { dueCount, newAvailableCount, learnedInBooks } = useMemo(() => {
    if (mergedActiveWords.length === 0) {
      return {
        dueCount: pendingRedrills.length,
        newAvailableCount: 0,
        learnedInBooks: 0,
      };
    }
    const endOfToday = getEndOfTodayMs();
    let due = pendingRedrills.length;
    let unlearned = 0;
    let learned = 0;
    for (const w of mergedActiveWords) {
      if (pendingWordSet.has(w)) {
        learned += 1;
        continue;
      }
      const card = cardsByWord.get(w);
      if (!card) {
        unlearned += 1;
      } else {
        learned += 1;
        if (card.status !== 'mastered' && card.dueAt <= endOfToday) {
          due += 1;
        }
      }
    }
    return { dueCount: due, newAvailableCount: unlearned, learnedInBooks: learned };
  }, [mergedActiveWords, cardsByWord, pendingRedrills.length, pendingWordSet]);

  const streak = useMemo(() => computeStreak(logs), [logs]);

  const handleStartSession = (extraNewCount = 0) => {
    if (mergedActiveWords.length === 0 && pendingRedrills.length === 0) return;
    const latestPending = loadPendingRedrills(getLocalDayKey());
    const { queue } = buildDailyQueue({
      bookWords: mergedActiveWords,
      cardsByWord,
      reviewedTodayCount: reviewedToday,
      newLearnedTodayCount: newToday,
      dailyReviewLimit: settings.dailyReviewLimit,
      dailyNewLimit: settings.dailyNewLimit,
      extraNewCount,
      shuffleBuckets: true,
      pendingRedrills: latestPending,
    });
    setSessionQueue(queue);
  };

  const handleExitSession = () => {
    setPendingRedrills(loadPendingRedrills(getLocalDayKey()));
    setSessionQueue(null);
  };

  const handleToggleBook = async (bookId: string) => {
    const exists = settings.activeBookIds.includes(bookId);
    if (exists) {
      if (settings.activeBookIds.length <= 1) return;
      await updateSettings({
        activeBookIds: settings.activeBookIds.filter((id) => id !== bookId),
      });
      return;
    }

    setLoadingBook(true);
    try {
      await ensureBookInstalled(bookId);
      await updateSettings({
        activeBookIds: [...settings.activeBookIds, bookId],
      });
    } finally {
      setLoadingBook(false);
    }
  };

  const handleAddActiveBook = async (bookId: string) => {
    if (settings.activeBookIds.includes(bookId)) return;
    await updateSettings({
      activeBookIds: [...settings.activeBookIds, bookId],
    });
  };

  const handleRemoveBookFromActive = async (bookId: string) => {
    const remaining = settings.activeBookIds.filter((id) => id !== bookId);
    if (remaining.length === 0) {
      await ensureBookInstalled('cet4');
      await updateSettings({ activeBookIds: ['cet4'] });
    } else {
      await updateSettings({ activeBookIds: remaining });
    }
  };

  const handleUpdateSettings = async (partial: Partial<UserSettings>) => {
    await updateSettings(partial);
  };

  if (sessionQueue !== null) {
    return (
      <StudySession
        initialQueue={sessionQueue}
        settings={settings}
        onExit={handleExitSession}
        onRequestMoreNew={(extra) => handleStartSession(extra)}
      />
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#F6F7F9] dark:bg-[#0E1116]">
      {initError && (
        <div className="mx-auto max-w-md px-4 pt-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
            {initError}
          </div>
        </div>
      )}

      {activeTab === 'home' && (
        <StudyHome
          activeBooks={activeBooks}
          totalWordsInBooks={mergedActiveWords.length}
          loadingBook={loadingBook}
          dueCount={dueCount}
          newAvailableCount={newAvailableCount}
          reviewedToday={reviewedToday}
          newToday={newToday}
          learnedInBooks={learnedInBooks}
          hasPendingRedrills={pendingRedrills.length > 0}
          streak={streak}
          settings={settings}
          onStartSession={handleStartSession}
          onGoToBooks={() => setActiveTab('books')}
        />
      )}

      {activeTab === 'books' && (
        <BooksPage
          catalog={catalog}
          installedBooks={books}
          activeBookIds={settings.activeBookIds}
          cardsByWord={cardsByWord}
          settings={settings}
          onToggleBook={handleToggleBook}
          onAddActiveBook={handleAddActiveBook}
          onRemoveBookFromActive={handleRemoveBookFromActive}
        />
      )}

      {activeTab === 'stats' && (
        <StatsSettingsPage
          cards={cards}
          logs={logs}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
        />
      )}

      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </div>
  );
}

export default App;
