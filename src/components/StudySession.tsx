import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  RotateCcw,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import { db } from '../db/database';
import { previewNextIntervals, scheduleRating } from '../core/fsrsEngine';
import {
  applySessionRating,
  countClearedUniqueWords,
  type QueueItem,
} from '../core/sessionQueue';
import { speakSentence, speakWord, stopAudio } from '../core/audio';
import { getLocalDayKey } from '../core/stats';
import type {
  CardRecord,
  RatingChoice,
  UserSettings,
  VocabEntry,
} from '../types';

interface StudySessionProps {
  initialQueue: QueueItem[];
  settings: UserSettings;
  onExit: () => void;
  onRequestMoreNew: (extraCount: number) => void;
}

interface UndoSnapshot {
  queue: QueueItem[];
  currentIndex: number;
  word: string;
  prevCard: CardRecord | undefined;
  createdLogId?: number;
}

function maskWordInSentence(sentence: string, word: string): string {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`\\b${escaped}[a-z]*\\b`, 'gi');
  return sentence.replace(regex, '____');
}

function highlightSentence(sentence: string, word: string): React.ReactNode {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(\\b${escaped}[a-z]*\\b)`, 'gi');
  const parts = sentence.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? (
      <span
        key={i}
        className="font-semibold text-emerald-600 underline decoration-emerald-400/50 underline-offset-4 dark:text-emerald-400"
      >
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

export function StudySession({
  initialQueue,
  settings,
  onExit,
  onRequestMoreNew,
}: StudySessionProps) {
  const [queue, setQueue] = useState<QueueItem[]>(initialQueue);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [phase, setPhase] = useState<'recall' | 'reveal'>('recall');
  const [lastRated, setLastRated] = useState<RatingChoice | null>(null);
  const [showHint, setShowHint] = useState(false);

  const [vocabMap, setVocabMap] = useState<Map<string, VocabEntry>>(new Map());
  const [cardsMap, setCardsMap] = useState<Map<string, CardRecord>>(new Map());
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [lastCommittedLogId, setLastCommittedLogId] = useState<number | undefined>();
  const [lastPrevCardSnapshot, setLastPrevCardSnapshot] = useState<CardRecord | undefined>();
  const [sessionStats, setSessionStats] = useState({ reviewed: 0, newLearned: 0 });

  // Custom definition editing
  const [editingWord, setEditingWord] = useState(false);
  const [editMeaningText, setEditMeaningText] = useState('');

  // Load vocab & card states for queue words
  useEffect(() => {
    let cancelled = false;
    async function loadData() {
      const uniqueKeys = Array.from(new Set(initialQueue.map((q) => q.word)));
      const [vocabList, cardList] = await Promise.all([
        db.vocab.bulkGet(uniqueKeys),
        db.cards.bulkGet(uniqueKeys),
      ]);
      if (cancelled) return;
      const vMap = new Map<string, VocabEntry>();
      vocabList.forEach((v) => {
        if (v) vMap.set(v.key, v);
      });
      const cMap = new Map<string, CardRecord>();
      cardList.forEach((c) => {
        if (c) cMap.set(c.word, c);
      });
      setVocabMap(vMap);
      setCardsMap(cMap);
    }
    loadData();
    return () => {
      cancelled = true;
      stopAudio();
    };
  }, [initialQueue]);

  // Reset when a fresh queue is passed (e.g. "再学10个新词")
  useEffect(() => {
    setQueue(initialQueue);
    setCurrentIndex(0);
    setPhase('recall');
    setLastRated(null);
    setShowHint(false);
    setUndoStack([]);
  }, [initialQueue]);

  const currentItem = queue[currentIndex];
  const isFinished = !currentItem;
  const currentVocab = currentItem ? vocabMap.get(currentItem.word) : undefined;
  const currentCard = currentItem ? cardsMap.get(currentItem.word) : undefined;

  const displayWord = currentVocab?.w ?? currentItem?.word ?? '';
  const ukPhonetic = currentVocab?.uk || currentVocab?.us;
  const usPhonetic = currentVocab?.us || currentVocab?.uk;

  // Auto-play audio on recall card arrival
  useEffect(() => {
    if (!currentItem || phase !== 'recall' || !settings.autoPlayAudio) return;
    speakWord(displayWord, settings.accent, settings.audioMode);
  }, [currentIndex, currentItem?.word, phase, displayWord, settings.accent, settings.autoPlayAudio, settings.audioMode]);

  const intervals = useMemo(() => {
    if (!currentItem) return null;
    return previewNextIntervals(currentCard, currentItem.word);
  }, [currentCard, currentItem]);

  const { cleared, totalUnique } = useMemo(
    () => countClearedUniqueWords(queue, currentIndex),
    [queue, currentIndex]
  );

  const handleRate = useCallback(
    async (rating: RatingChoice) => {
      if (!currentItem || phase !== 'recall') return;

      const prevCard = cardsMap.get(currentItem.word);
      const snapshotQueue = [...queue];
      let createdLogId: number | undefined;

      // Anti-inflation: only commit FSRS scheduling on the first pass in this session
      if (!currentItem.fsrsCommittedToday) {
        const now = new Date();
        const nextCard = scheduleRating(prevCard, currentItem.word, rating, now);
        await db.cards.put(nextCard);
        createdLogId = await db.reviewLogs.add({
          word: currentItem.word,
          rating,
          isNew: currentItem.isNew,
          dayKey: getLocalDayKey(now),
          reviewedAt: now.getTime(),
        });
        setCardsMap((prev) => {
          const next = new Map(prev);
          next.set(currentItem.word, nextCard);
          return next;
        });
        setSessionStats((prev) => ({
          reviewed: prev.reviewed + (currentItem.isNew ? 0 : 1),
          newLearned: prev.newLearned + (currentItem.isNew ? 1 : 0),
        }));
      }

      const { nextQueue } = applySessionRating(queue, currentIndex, rating);
      setQueue(nextQueue);
      setLastRated(rating);
      setLastCommittedLogId(createdLogId);
      setLastPrevCardSnapshot(prevCard);
      setUndoStack((prev) => [
        ...prev.slice(-19),
        {
          queue: snapshotQueue,
          currentIndex,
          word: currentItem.word,
          prevCard,
          createdLogId,
        },
      ]);

      // If marked "斩" (easy), skip straight to next card for instant flow
      if (rating === 'easy') {
        setCurrentIndex((idx) => idx + 1);
        setPhase('recall');
        setLastRated(null);
        setShowHint(false);
      } else {
        setPhase('reveal');
      }
    },
    [cardsMap, currentIndex, currentItem, phase, queue]
  );

  const handleNext = useCallback(() => {
    if (phase !== 'reveal') return;
    setCurrentIndex((idx) => idx + 1);
    setPhase('recall');
    setLastRated(null);
    setShowHint(false);
  }, [phase]);

  // Override 'good' -> 'again' directly on Reveal screen ("记错了")
  const handleOverrideToAgain = useCallback(async () => {
    if (!currentItem || phase !== 'reveal' || lastRated !== 'good') return;

    const baseCard = lastPrevCardSnapshot;
    const now = new Date();
    const againCard = scheduleRating(baseCard, currentItem.word, 'again', now);

    await db.cards.put(againCard);
    if (lastCommittedLogId !== undefined) {
      await db.reviewLogs.update(lastCommittedLogId, {
        rating: 'again',
        reviewedAt: now.getTime(),
      });
    }

    setCardsMap((prev) => {
      const next = new Map(prev);
      next.set(currentItem.word, againCard);
      return next;
    });

    // Re-insert current word ~4 items ahead
    setQueue((prev) => {
      const next = [...prev];
      const insertAt = Math.min(next.length, currentIndex + 4);
      next.splice(insertAt, 0, {
        word: currentItem.word,
        isNew: currentItem.isNew,
        pass: currentItem.pass + 1,
        requeueReason: 'again',
        fsrsCommittedToday: true,
      });
      return next;
    });

    setLastRated('again');
  }, [currentIndex, currentItem, lastCommittedLogId, lastPrevCardSnapshot, phase, lastRated]);

  const handleUndo = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;

    if (last.createdLogId !== undefined) {
      await db.reviewLogs.delete(last.createdLogId);
    }
    if (last.prevCard) {
      await db.cards.put(last.prevCard);
    } else if (last.createdLogId !== undefined) {
      await db.cards.delete(last.word);
    }

    setCardsMap((prev) => {
      const next = new Map(prev);
      if (last.prevCard) {
        next.set(last.word, last.prevCard);
      } else if (last.createdLogId !== undefined) {
        next.delete(last.word);
      }
      return next;
    });

    setQueue(last.queue);
    setCurrentIndex(last.currentIndex);
    setPhase('recall');
    setLastRated(null);
    setShowHint(false);
    setUndoStack((prev) => prev.slice(0, -1));
  }, [undoStack]);

  const handleSaveCustomMeaning = async () => {
    if (!currentItem) return;
    const trimmed = editMeaningText.trim();
    if (!trimmed) return;
    const base: VocabEntry = currentVocab ?? {
      key: currentItem.word,
      w: currentItem.word,
      t: [],
      isCustom: true,
    };
    const updated: VocabEntry = {
      ...base,
      t: [{ p: '', c: trimmed }],
      isCustom: true,
    };
    await db.vocab.put(updated);
    setVocabMap((prev) => {
      const next = new Map(prev);
      next.set(updated.key, updated);
      return next;
    });
    setEditingWord(false);
  };

  // Keyboard shortcuts for desktop debugging / usage
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingWord) return;
      if (phase === 'recall') {
        if (e.key === '1') void handleRate('again');
        else if (e.key === '2') void handleRate('hard');
        else if (e.key === '3') void handleRate('good');
      } else if (phase === 'reveal') {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handleNext();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingWord, handleNext, handleRate, phase]);

  // Session Completed View
  if (isFinished) {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col items-center justify-center px-6 text-center safe-top safe-bottom">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400">
          <CheckCircle2 className="h-10 w-10" />
        </div>
        <h2 className="mt-6 text-2xl font-bold text-slate-900 dark:text-slate-50">
          本轮记忆完成
        </h2>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          所有遗忘词已在短时巩固中全部过关
        </p>

        <div className="mt-8 grid w-full grid-cols-2 gap-3">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
            <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {sessionStats.newLearned}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              本轮新学
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
            <div className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {sessionStats.reviewed}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              本轮复习
            </div>
          </div>
        </div>

        <div className="mt-8 flex w-full flex-col gap-3">
          <button
            type="button"
            onClick={() => onRequestMoreNew(10)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-base font-semibold text-white transition active:scale-[0.98] hover:bg-emerald-700"
          >
            <Plus className="h-5 w-5" />
            <span>再学 10 个新词</span>
          </button>
          <button
            type="button"
            onClick={onExit}
            className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-200"
          >
            返回首页
          </button>
        </div>
      </div>
    );
  }

  const progressPct =
    totalUnique > 0 ? Math.min(100, Math.round((cleared / totalUnique) * 100)) : 0;

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col bg-[#F6F7F9] dark:bg-[#0E1116]">
      {/* Slim Top Bar */}
      <header className="flex items-center justify-between gap-3 px-4 pb-2 safe-top">
        <button
          type="button"
          onClick={onExit}
          aria-label="退出学习"
          className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="flex flex-1 flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>
              {currentItem.isNew ? '新词' : '复习'}
              {currentItem.requeueReason && (
                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  本轮重现
                </span>
              )}
            </span>
            <span className="tabular-nums">
              {cleared} / {totalUnique}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleUndo()}
            disabled={undoStack.length === 0}
            title="撤销上一词"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-200/60 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          {phase === 'recall' && (
            <button
              type="button"
              onClick={() => void handleRate('easy')}
              title="太简单，直接斩掉"
              className="flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-emerald-300 hover:text-emerald-600 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-300"
            >
              <Zap className="h-3 w-3" />
              <span>斩</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex flex-1 flex-col overflow-y-auto px-5 pb-36">
        {/* Word Header */}
        <div
          className={`flex flex-col items-center text-center transition-all ${
            phase === 'recall' ? 'my-auto py-8' : 'pt-4 pb-5'
          }`}
        >
          <h1 className="break-words text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {displayWord}
          </h1>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => speakWord(displayWord, 'uk', settings.audioMode)}
              className={`inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-sm shadow-xs ring-1 transition active:scale-95 dark:bg-[#161B22] ${
                settings.accent === 'uk'
                  ? 'text-emerald-700 ring-emerald-400/80 dark:text-emerald-300 dark:ring-emerald-600/80'
                  : 'text-slate-600 ring-slate-200/80 dark:text-slate-300 dark:ring-slate-700'
              }`}
            >
              <Volume2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="font-medium">英</span>
              {ukPhonetic && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  /{ukPhonetic}/
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => speakWord(displayWord, 'us', settings.audioMode)}
              className={`inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-sm shadow-xs ring-1 transition active:scale-95 dark:bg-[#161B22] ${
                settings.accent === 'us'
                  ? 'text-emerald-700 ring-emerald-400/80 dark:text-emerald-300 dark:ring-emerald-600/80'
                  : 'text-slate-600 ring-slate-200/80 dark:text-slate-300 dark:ring-slate-700'
              }`}
            >
              <Volume2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="font-medium">美</span>
              {usPhonetic && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  /{usPhonetic}/
                </span>
              )}
            </button>
          </div>

          {/* Recall Hint Toggle */}
          {phase === 'recall' && currentVocab?.s && currentVocab.s.length > 0 && (
            <div className="mt-8 w-full max-w-sm">
              {showHint ? (
                <div className="rounded-2xl bg-white/80 p-4 text-sm leading-relaxed text-slate-600 ring-1 ring-slate-200/70 dark:bg-[#161B22]/80 dark:text-slate-300 dark:ring-slate-800">
                  {maskWordInSentence(currentVocab.s[0].e, displayWord)}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 transition hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>需要一点例句提示？</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Reveal Details Card */}
        {phase === 'reveal' && (
          <div className="flex flex-col gap-3.5">
            {/* Definitions */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#161B22]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  核心释义
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditMeaningText(
                      currentVocab?.t.map((x) => x.c).join('；') ?? ''
                    );
                    setEditingWord(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400"
                >
                  <Edit3 className="h-3 w-3" />
                  <span>编辑</span>
                </button>
              </div>
              <ul className="flex flex-col gap-2">
                {(currentVocab?.t ?? [{ p: '', c: '暂无释义' }]).map((t, idx) => (
                  <li key={idx} className="text-[15px] leading-snug">
                    <div className="flex items-baseline gap-2">
                      {t.p && (
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {t.p}.
                        </span>
                      )}
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {t.c}
                      </span>
                    </div>
                    {t.e && (
                      <p className="mt-0.5 pl-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {t.e}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {/* Example Sentences */}
            {currentVocab?.s && currentVocab.s.length > 0 && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#161B22]">
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  双语例句
                </h3>
                <div className="flex flex-col gap-3">
                  {currentVocab.s.map((sent, idx) => (
                    <div
                      key={idx}
                      className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5 last:border-0 last:pb-0 dark:border-slate-800"
                    >
                      <div className="text-sm leading-relaxed">
                        <p className="text-slate-800 dark:text-slate-100">
                          {highlightSentence(sent.e, displayWord)}
                        </p>
                        {sent.c && (
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {sent.c}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => speakSentence(sent.e, settings.accent)}
                        aria-label="朗读例句"
                        className="mt-0.5 shrink-0 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-600 dark:hover:bg-slate-800"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Phrases */}
            {currentVocab?.ph && currentVocab.ph.length > 0 && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#161B22]">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  常用短语
                </h3>
                <div className="flex flex-col gap-1.5 text-sm">
                  {currentVocab.ph.map((p, idx) => (
                    <div key={idx} className="flex items-baseline justify-between gap-3">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {p.e}
                      </span>
                      <span className="text-right text-xs text-slate-500 dark:text-slate-400">
                        {p.c}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Mnemonic & Related Words */}
            {(currentVocab?.r || (currentVocab?.rel && currentVocab.rel.length > 0)) && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#161B22]">
                {currentVocab?.r && (
                  <div className="mb-3 last:mb-0">
                    <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>记忆方法</span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {currentVocab.r}
                    </p>
                  </div>
                )}

                {currentVocab?.rel && currentVocab.rel.length > 0 && (
                  <div>
                    <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      同根派生
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {currentVocab.rel.map((rel, idx) => (
                        <span
                          key={idx}
                          className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          <strong className="font-medium">{rel.w}</strong>{' '}
                          <span className="text-slate-400">{rel.p}.</span> {rel.c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </main>

      {/* Fixed Bottom Action Bar */}
      <footer className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-200/80 bg-[#F6F7F9]/95 px-4 pt-3 backdrop-blur-md dark:border-slate-800 dark:bg-[#0E1116]/95">
        <div className="mx-auto max-w-md safe-bottom">
          {phase === 'recall' ? (
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => void handleRate('again')}
                className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/90 py-3.5 text-red-700 transition active:scale-[0.97] hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                <span className="text-base font-bold">忘记</span>
                <span className="mt-0.5 text-[11px] opacity-80">
                  {intervals?.again ?? '本轮重学'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleRate('hard')}
                className="flex flex-col items-center justify-center rounded-2xl border border-amber-200 bg-amber-50/90 py-3.5 text-amber-700 transition active:scale-[0.97] hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
              >
                <span className="text-base font-bold">模糊</span>
                <span className="mt-0.5 text-[11px] opacity-80">
                  {intervals?.hard ?? '较短间隔'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleRate('good')}
                className="flex flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50/90 py-3.5 text-emerald-700 transition active:scale-[0.97] hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                <span className="text-base font-bold">认识</span>
                <span className="mt-0.5 text-[11px] opacity-80">
                  {intervals?.good ?? '科学拉长'}
                </span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              {lastRated === 'good' ? (
                <button
                  type="button"
                  onClick={() => void handleOverrideToAgain()}
                  className="shrink-0 rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-sm font-semibold text-red-600 transition active:scale-[0.97] dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  记错了
                </button>
              ) : (
                <div className="shrink-0 rounded-2xl bg-amber-50 px-3.5 py-4 text-xs font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                  稍后重现
                </div>
              )}

              <button
                type="button"
                onClick={handleNext}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-base font-semibold text-white shadow-sm transition active:scale-[0.98] hover:bg-emerald-700"
              >
                <span>下一个</span>
                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* Edit Custom Meaning Modal */}
      {editingWord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl dark:bg-[#161B22]">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
              编辑「{displayWord}」释义
            </h3>
            <textarea
              value={editMeaningText}
              onChange={(e) => setEditMeaningText(e.target.value)}
              rows={3}
              placeholder="输入中文释义..."
              className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingWord(false)}
                className="rounded-xl px-4 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveCustomMeaning()}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
