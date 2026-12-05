import { describe, expect, it } from 'vitest';
import {
  createInitialCardRecord,
  previewNextIntervals,
  scheduleRating,
} from '../fsrsEngine';
import {
  applySessionRating,
  buildDailyQueue,
  countClearedUniqueWords,
} from '../sessionQueue';
import {
  buildForecastData,
  buildHeatmapData,
  computeAccuracyRate,
  computeStreak,
  getLocalDayKey,
} from '../stats';
import { parseWordlistText } from '../wordlistParser';
import { base64ToAudioBlob } from '../audio';
import { normalizeSettings } from '../../db/database';
import type { CardRecord } from '../../types';

describe('fsrsEngine', () => {
  it('serializes dates cleanly and advances intervals on Good rating', () => {
    const now = new Date('2026-12-05T08:00:00.000Z');
    const initial = createInitialCardRecord('abandon', now);
    expect(initial.status).toBe('new');
    expect(initial.dueAt).toBe(now.getTime());

    const afterGood = scheduleRating(initial, 'abandon', 'good', now);
    expect(afterGood.totalReviews).toBe(1);
    expect(afterGood.dueAt).toBeGreaterThan(now.getTime());
    expect(typeof afterGood.fsrs.due).toBe('string');
    expect(Number.isNaN(afterGood.dueAt)).toBe(false);

    const afterEasy = scheduleRating(initial, 'abandon', 'easy', now);
    expect(afterEasy.status).toBe('mastered');
  });

  it('produces readable Chinese interval previews', () => {
    const now = new Date('2026-12-05T08:00:00.000Z');
    const previews = previewNextIntervals(undefined, 'resilient', now);
    const previewsRepeat = previewNextIntervals(undefined, 'resilient', now);
    expect(previews.again).toBe('本轮重学');
    expect(previews.easy).toBe('已掌握');
    expect(previews.good).toMatch(/天后|周后|个月后|年后/);
    expect(previewsRepeat).toEqual(previews);
  });
});

describe('sessionQueue', () => {
  it('caps due reviews and new words according to daily limits and excludes mastered words', () => {
    const now = new Date('2026-12-05T10:00:00.000Z').getTime();
    const cardsByWord = new Map<string, CardRecord>();

    // 2 due cards (one older than the other), 1 future card, 1 mastered card
    const c1 = createInitialCardRecord('due_oldest', new Date(now - 3 * 86400000));
    c1.status = 'review';
    c1.dueAt = now - 2 * 86400000;

    const c2 = createInitialCardRecord('due_newer', new Date(now - 2 * 86400000));
    c2.status = 'review';
    c2.dueAt = now - 3600000;

    const cFuture = createInitialCardRecord('future_word', new Date(now));
    cFuture.status = 'review';
    cFuture.dueAt = now + 5 * 86400000;

    const cMastered = createInitialCardRecord('mastered_word', new Date(now - 86400000));
    cMastered.status = 'mastered';
    cMastered.dueAt = now - 86400000;

    cardsByWord.set('due_oldest', c1);
    cardsByWord.set('due_newer', c2);
    cardsByWord.set('future_word', cFuture);
    cardsByWord.set('mastered_word', cMastered);

    const { queue, dueTotal, newTotal } = buildDailyQueue({
      bookWords: [
        'due_newer',
        'due_oldest',
        'future_word',
        'mastered_word',
        'new_1',
        'new_2',
        'new_3',
      ],
      cardsByWord,
      reviewedTodayCount: 1,
      newLearnedTodayCount: 0,
      dailyReviewLimit: 2, // 2 - 1 = 1 remaining review
      dailyNewLimit: 2,
      now,
      shuffleBuckets: false,
    });

    expect(dueTotal).toBe(2);
    expect(newTotal).toBe(3);
    expect(queue.map((q) => q.word)).toEqual(['due_oldest', 'new_1', 'new_2']);
  });

  it('requeues Again 4 cards ahead and prevents double FSRS commit via fsrsCommittedToday', () => {
    const initialQueue = [
      { word: 'w1', isNew: true, pass: 0, fsrsCommittedToday: false },
      { word: 'w2', isNew: true, pass: 0, fsrsCommittedToday: false },
      { word: 'w3', isNew: true, pass: 0, fsrsCommittedToday: false },
      { word: 'w4', isNew: true, pass: 0, fsrsCommittedToday: false },
      { word: 'w5', isNew: true, pass: 0, fsrsCommittedToday: false },
    ];

    const { nextQueue, requeued } = applySessionRating(initialQueue, 0, 'again');
    expect(requeued).toBe(true);
    expect(nextQueue.length).toBe(6);
    expect(nextQueue[4]).toMatchObject({
      word: 'w1',
      pass: 1,
      requeueReason: 'again',
      fsrsCommittedToday: true,
    });

    // Hard on pass 0 requeues once, Hard on pass 1 clears without requeue
    const hardFirst = applySessionRating(initialQueue, 0, 'hard');
    expect(hardFirst.requeued).toBe(true);
    const requeuedIdx = hardFirst.nextQueue.findIndex(
      (q, i) => i > 0 && q.word === 'w1'
    );
    expect(requeuedIdx).toBeGreaterThan(0);

    const hardSecond = applySessionRating(hardFirst.nextQueue, requeuedIdx, 'hard');
    expect(hardSecond.requeued).toBe(false);
  });

  it('tracks unique cleared words accurately despite requeues', () => {
    const q = [
      { word: 'a', isNew: true, pass: 0, fsrsCommittedToday: true },
      { word: 'b', isNew: true, pass: 0, fsrsCommittedToday: false },
      { word: 'a', isNew: true, pass: 1, fsrsCommittedToday: true },
    ];
    // At index 1, 'a' still appears at index 2 so cleared unique words is 0
    expect(countClearedUniqueWords(q, 1)).toEqual({ cleared: 0, totalUnique: 2 });
    // At index 3, both 'a' and 'b' are cleared
    expect(countClearedUniqueWords(q, 3)).toEqual({ cleared: 2, totalUnique: 2 });
  });
});

describe('stats & wordlistParser', () => {
  it('computes streak, accuracy, heatmap, and 7-day forecast', () => {
    const now = new Date('2026-12-05T12:00:00');
    const d0 = getLocalDayKey(now);
    const d1 = getLocalDayKey(new Date(now.getTime() - 86400000));
    const d2 = getLocalDayKey(new Date(now.getTime() - 2 * 86400000));

    const logs = [
      { dayKey: d0, rating: 'good' as const },
      { dayKey: d1, rating: 'again' as const },
      { dayKey: d2, rating: 'easy' as const },
    ];

    expect(computeStreak(logs, now)).toBe(3);
    expect(computeAccuracyRate(logs)).toBe(67);

    const heat = buildHeatmapData(logs, 7, now);
    expect(heat).toHaveLength(7);
    expect(heat[6].count).toBe(1);

    const forecast = buildForecastData(
      [
        { status: 'review', dueAt: now.getTime() },
        { status: 'review', dueAt: now.getTime() + 86400000 },
        { status: 'mastered', dueAt: now.getTime() },
      ],
      7,
      now
    );
    expect(forecast[0].count).toBe(1);
    expect(forecast[1].count).toBe(1);
  });

  it('parses messy wordlist formats, deduplicates, and ignores comments', () => {
    const raw = `
      # My MaiMemo export
      1. Abandon, 放弃
      resilient\t有韧性的
      abandon
      2) Ephemeral
      中文注释行
      well-being
    `;
    expect(parseWordlistText(raw)).toEqual([
      'abandon',
      'resilient',
      'ephemeral',
      'well-being',
    ]);
  });

  it('normalizes legacy single activeBookId into activeBookIds and deduplicates', () => {
    const migrated = normalizeSettings({ activeBookId: 'gaozhong' });
    expect(migrated.activeBookIds).toEqual(['gaozhong']);
    expect(migrated.activeBookId).toBe('gaozhong');

    const deduped = normalizeSettings({
      activeBookIds: ['primary', 'cet4', 'primary', ''],
    });
    expect(deduped.activeBookIds).toEqual(['primary', 'cet4']);

    const fallback = normalizeSettings({ activeBookIds: [], activeBookId: '' });
    expect(fallback.activeBookIds).toEqual(['cet4']);
  });

  it('deduplicates overlapping words when building queue from multiple books', () => {
    const { queue, newTotal } = buildDailyQueue({
      bookWords: ['apple', 'book', 'apple', 'cat', 'book'],
      cardsByWord: new Map(),
      reviewedTodayCount: 0,
      newLearnedTodayCount: 0,
      dailyReviewLimit: 50,
      dailyNewLimit: 10,
      shuffleBuckets: false,
    });
    expect(newTotal).toBe(3);
    expect(queue.map((q) => q.word)).toEqual(['apple', 'book', 'cat']);
  });

  it('prepends pendingRedrills without duplicating words from bookWords', () => {
    const { queue } = buildDailyQueue({
      bookWords: ['apple', 'banana', 'cherry'],
      cardsByWord: new Map(),
      reviewedTodayCount: 0,
      newLearnedTodayCount: 0,
      dailyReviewLimit: 50,
      dailyNewLimit: 10,
      shuffleBuckets: false,
      pendingRedrills: [
        { word: 'banana', isNew: true, requeueReason: 'again' },
      ],
    });
    expect(queue.map((q) => q.word)).toEqual(['banana', 'apple', 'cherry']);
    expect(queue[0]).toMatchObject({
      word: 'banana',
      pass: 1,
      requeueReason: 'again',
      fsrsCommittedToday: true,
    });
  });

  it('decodes base64 audio payloads cleanly into audio/mpeg Blobs', async () => {
    const sample = btoa('ID3-test-audio');
    const blob = base64ToAudioBlob(sample);
    expect(blob.type).toBe('audio/mpeg');
    expect(blob.size).toBe(14);
    expect(await blob.text()).toBe('ID3-test-audio');
  });
});
