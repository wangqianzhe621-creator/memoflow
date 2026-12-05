import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_SETTINGS, getSettings, updateSettings } from './db/database';
import { ensureBookInstalled, fetchCatalog } from './db/bookLoader';
import { buildDailyQueue, type QueueItem } from './core/sessionQueue';
import { computeStreak, getEndOfTodayMs, getLocalDayKey } from './core/stats';
import { BottomNav, type NavTab } from './components/BottomNav';
import { StudyHome } from './components/StudyHome';
import { StudySession } from './components/StudySession';
import { BooksPage } from './components/BooksPage';
import { StatsSettingsPage } from './components/StatsSettingsPage';
import type { BookCatalogItem, CardRecord, UserSettings } from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [catalog, setCatalog] = useState<BookCatalogItem[]>([]);
  const [loadingBook, setLoadingBook] = useState(true);
  const [sessionQueue, setSessionQueue] = useState<QueueItem[] | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  const settingsRow = useLiveQuery(() => db.settings.get('user_settings'));
  const settings: UserSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...(settingsRow?.value ?? {}) }),
    [settingsRow]
  );

  const books = useLiveQuery(() => db.books.toArray(), [], []);
  const cards = useLiveQuery(() => db.cards.toArray(), [], []);
  const logs = useLiveQuery(() => db.reviewLogs.toArray(), [], []);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => {
      root.classList.toggle('dark', dark);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', dark ? '#0E1116' : '#F6F7F9');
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

  // Initial bootstrap: load catalog and ensure active book is installed locally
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
        await ensureBookInstalled(curSettings.activeBookId);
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

  const activeBook = useMemo(
    () => books.find((b) => b.id === settings.activeBookId),
    [books, settings.activeBookId]
  );

  const cardsByWord = useMemo(() => {
    const map = new Map<string, CardRecord>();
    cards.forEach((c) => map.set(c.word, c));
    return map;
  }, [cards]);

  const todayKey = getLocalDayKey();
  const { reviewedToday, newToday } = useMemo(() => {
    let rev = 0;
    let nw = 0;
    for (const log of logs) {
      if (log.dayKey === todayKey) {
        if (log.isNew) nw += 1;
        else rev += 1;
      }
    }
    return { reviewedToday: rev, newToday: nw };
  }, [logs, todayKey]);

  const { dueCount, newAvailableCount, learnedInBook } = useMemo(() => {
    if (!activeBook) {
      return { dueCount: 0, newAvailableCount: 0, learnedInBook: 0 };
    }
    const endOfToday = getEndOfTodayMs();
    let due = 0;
    let unlearned = 0;
    let learned = 0;
    const seen = new Set<string>();
    for (const raw of activeBook.words) {
      const w = raw.trim().toLowerCase();
      if (!w || seen.has(w)) continue;
      seen.add(w);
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
    return { dueCount: due, newAvailableCount: unlearned, learnedInBook: learned };
  }, [activeBook, cardsByWord]);

  const streak = useMemo(() => computeStreak(logs), [logs]);

  const handleStartSession = (extraNewCount = 0) => {
    if (!activeBook) return;
    const { queue } = buildDailyQueue({
      bookWords: activeBook.words,
      cardsByWord,
      reviewedTodayCount: reviewedToday,
      newLearnedTodayCount: newToday,
      dailyReviewLimit: settings.dailyReviewLimit,
      dailyNewLimit: settings.dailyNewLimit,
      extraNewCount,
      shuffleBuckets: true,
    });
    setSessionQueue(queue);
  };

  const handleSelectBook = async (bookId: string) => {
    setLoadingBook(true);
    try {
      await ensureBookInstalled(bookId);
      await updateSettings({ activeBookId: bookId });
    } finally {
      setLoadingBook(false);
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
        onExit={() => setSessionQueue(null)}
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
          activeBook={activeBook}
          loadingBook={loadingBook}
          dueCount={dueCount}
          newAvailableCount={newAvailableCount}
          reviewedToday={reviewedToday}
          newToday={newToday}
          learnedInBook={learnedInBook}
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
          activeBookId={settings.activeBookId}
          cardsByWord={cardsByWord}
          onSelectBook={handleSelectBook}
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
