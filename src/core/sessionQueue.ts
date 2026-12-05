import type { CardRecord, RatingChoice } from '../types';
import type { PendingRedrill } from './pendingSession';
import { getEndOfTodayMs } from './stats';

export interface QueueItem {
  word: string;
  isNew: boolean;
  pass: number;
  requeueReason?: 'again' | 'hard';
  fsrsCommittedToday: boolean;
}

export interface BuildDailyQueueParams {
  bookWords: string[];
  cardsByWord: Map<string, CardRecord>;
  reviewedTodayCount: number;
  newLearnedTodayCount: number;
  dailyReviewLimit: number;
  dailyNewLimit: number;
  now?: number;
  extraNewCount?: number;
  shuffleBuckets?: boolean;
  pendingRedrills?: PendingRedrill[];
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function lightBucketShuffle<T>(arr: T[], bucketSize = 6): T[] {
  const out: T[] = [];
  for (let i = 0; i < arr.length; i += bucketSize) {
    out.push(...shuffleArray(arr.slice(i, i + bucketSize)));
  }
  return out;
}

export function buildDailyQueue(params: BuildDailyQueueParams): {
  queue: QueueItem[];
  dueTotal: number;
  newTotal: number;
} {
  const {
    bookWords,
    cardsByWord,
    reviewedTodayCount,
    newLearnedTodayCount,
    dailyReviewLimit,
    dailyNewLimit,
    now = Date.now(),
    extraNewCount = 0,
    shuffleBuckets = true,
    pendingRedrills = [],
  } = params;

  const endOfToday = getEndOfTodayMs(now);

  const pendingItems: QueueItem[] = [];
  const pendingSet = new Set<string>();
  for (const p of pendingRedrills) {
    const w = p.word.trim().toLowerCase();
    if (!w || pendingSet.has(w)) continue;
    pendingSet.add(w);
    pendingItems.push({
      word: w,
      isNew: p.isNew,
      pass: 1,
      requeueReason: p.requeueReason,
      fsrsCommittedToday: true,
    });
  }

  // Deduplicate book words preserving order
  const uniqueBookWords: string[] = [];
  const bookSet = new Set<string>();
  for (const w of bookWords) {
    const key = w.trim().toLowerCase();
    if (!key || bookSet.has(key)) continue;
    bookSet.add(key);
    uniqueBookWords.push(key);
  }

  // Due reviews from current active book (or overdue cards in general belonging to active book)
  const dueCandidates: { word: string; dueAt: number }[] = [];
  const newCandidates: string[] = [];

  for (const word of uniqueBookWords) {
    if (pendingSet.has(word)) continue;
    const card = cardsByWord.get(word);
    if (!card) {
      newCandidates.push(word);
    } else if (card.status !== 'mastered' && card.dueAt <= endOfToday) {
      dueCandidates.push({ word, dueAt: card.dueAt });
    }
  }

  // Sort by most overdue first
  dueCandidates.sort((a, b) => a.dueAt - b.dueAt);

  const remainingReviewCap = Math.max(0, dailyReviewLimit - reviewedTodayCount);
  const selectedDue = dueCandidates
    .slice(0, remainingReviewCap)
    .map<QueueItem>((d) => ({
      word: d.word,
      isNew: false,
      pass: 0,
      fsrsCommittedToday: false,
    }));

  const remainingNewCap =
    Math.max(0, dailyNewLimit - newLearnedTodayCount) + Math.max(0, extraNewCount);
  const selectedNew = newCandidates
    .slice(0, remainingNewCap)
    .map<QueueItem>((word) => ({
      word,
      isNew: true,
      pass: 0,
      fsrsCommittedToday: false,
    }));

  const reviewList = shuffleBuckets ? lightBucketShuffle(selectedDue, 6) : selectedDue;
  const newList = shuffleBuckets ? lightBucketShuffle(selectedNew, 5) : selectedNew;

  // Interleave 2 reviews : 1 new word, preceded by any unfinished pending re-drills
  const queue: QueueItem[] = [...pendingItems];
  let rIdx = 0;
  let nIdx = 0;
  while (rIdx < reviewList.length || nIdx < newList.length) {
    for (let k = 0; k < 2 && rIdx < reviewList.length; k++) {
      queue.push(reviewList[rIdx++]);
    }
    if (nIdx < newList.length) {
      queue.push(newList[nIdx++]);
    }
  }

  return {
    queue,
    dueTotal: dueCandidates.length + pendingItems.length,
    newTotal: newCandidates.length,
  };
}

export function applySessionRating(
  queue: QueueItem[],
  currentIndex: number,
  rating: RatingChoice
): {
  nextQueue: QueueItem[];
  requeued: boolean;
} {
  const item = queue[currentIndex];
  if (!item) {
    return { nextQueue: queue, requeued: false };
  }

  const nextQueue = [...queue];
  // Mark current item as having committed FSRS today so any rollback/inspect sees truth
  nextQueue[currentIndex] = {
    ...item,
    fsrsCommittedToday: true,
  };

  if (rating === 'again') {
    const insertAt = Math.min(nextQueue.length, currentIndex + 4);
    nextQueue.splice(insertAt, 0, {
      word: item.word,
      isNew: item.isNew,
      pass: item.pass + 1,
      requeueReason: 'again',
      fsrsCommittedToday: true,
    });
    return { nextQueue, requeued: true };
  }

  if (rating === 'hard' && item.pass === 0) {
    const insertAt = Math.min(nextQueue.length, currentIndex + 8);
    nextQueue.splice(insertAt, 0, {
      word: item.word,
      isNew: item.isNew,
      pass: item.pass + 1,
      requeueReason: 'hard',
      fsrsCommittedToday: true,
    });
    return { nextQueue, requeued: true };
  }

  return { nextQueue, requeued: false };
}

export function countClearedUniqueWords(
  queue: QueueItem[],
  currentIndex: number
): { cleared: number; totalUnique: number } {
  const allWords = new Set(queue.map((q) => q.word));
  const remainingWords = new Set(queue.slice(currentIndex).map((q) => q.word));
  return {
    cleared: Math.max(0, allWords.size - remainingWords.size),
    totalUnique: allWords.size,
  };
}
