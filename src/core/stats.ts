import type { CardRecord, ReviewLogRecord } from '../types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getLocalDayKey(date: Date | number = new Date()): string {
  const d = typeof date === 'number' ? new Date(date) : date;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getEndOfTodayMs(now: Date | number = new Date()): number {
  const d = typeof now === 'number' ? new Date(now) : new Date(now.getTime());
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export function getStartOfDayMs(date: Date | number = new Date()): number {
  const d = typeof date === 'number' ? new Date(date) : new Date(date.getTime());
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function computeStreak(
  logs: Pick<ReviewLogRecord, 'dayKey'>[],
  now: Date | number = new Date()
): number {
  if (logs.length === 0) return 0;
  const activeDays = new Set(logs.map((l) => l.dayKey));
  const todayStart = getStartOfDayMs(now);
  const todayKey = getLocalDayKey(todayStart);
  const yesterdayKey = getLocalDayKey(todayStart - MS_PER_DAY);

  // Streak counts if studied today or yesterday (so morning users don't lose streak before studying)
  let cursorMs: number;
  if (activeDays.has(todayKey)) {
    cursorMs = todayStart;
  } else if (activeDays.has(yesterdayKey)) {
    cursorMs = todayStart - MS_PER_DAY;
  } else {
    return 0;
  }

  let streak = 0;
  while (activeDays.has(getLocalDayKey(cursorMs))) {
    streak += 1;
    cursorMs -= MS_PER_DAY;
  }
  return streak;
}

export interface HeatmapCell {
  dayKey: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function buildHeatmapData(
  logs: Pick<ReviewLogRecord, 'dayKey'>[],
  days = 84,
  now: Date | number = new Date()
): HeatmapCell[] {
  const counts = new Map<string, number>();
  for (const log of logs) {
    counts.set(log.dayKey, (counts.get(log.dayKey) ?? 0) + 1);
  }

  const todayStart = getStartOfDayMs(now);
  const cells: HeatmapCell[] = [];

  for (let i = days - 1; i >= 0; i--) {
    const dayKey = getLocalDayKey(todayStart - i * MS_PER_DAY);
    const count = counts.get(dayKey) ?? 0;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (count >= 80) level = 4;
    else if (count >= 40) level = 3;
    else if (count >= 15) level = 2;
    else if (count >= 1) level = 1;
    cells.push({ dayKey, count, level });
  }

  return cells;
}

export interface ForecastDay {
  dayKey: string;
  label: string;
  count: number;
}

export function buildForecastData(
  cards: Pick<CardRecord, 'status' | 'dueAt'>[],
  days = 7,
  now: Date | number = new Date()
): ForecastDay[] {
  const todayStart = getStartOfDayMs(now);
  const result: ForecastDay[] = [];

  for (let i = 0; i < days; i++) {
    const dayStart = todayStart + i * MS_PER_DAY;
    const dayEnd = dayStart + MS_PER_DAY - 1;
    const dayKey = getLocalDayKey(dayStart);
    const label =
      i === 0
        ? '今天'
        : i === 1
          ? '明天'
          : `${new Date(dayStart).getMonth() + 1}/${new Date(dayStart).getDate()}`;

    let count = 0;
    for (const c of cards) {
      if (c.status === 'mastered') continue;
      if (i === 0) {
        if (c.dueAt <= dayEnd) count += 1;
      } else {
        if (c.dueAt >= dayStart && c.dueAt <= dayEnd) count += 1;
      }
    }
    result.push({ dayKey, label, count });
  }

  return result;
}

export function computeAccuracyRate(
  logs: Pick<ReviewLogRecord, 'rating'>[]
): number {
  if (logs.length === 0) return 0;
  const passed = logs.filter(
    (l) => l.rating === 'good' || l.rating === 'easy'
  ).length;
  return Math.round((passed / logs.length) * 100);
}
