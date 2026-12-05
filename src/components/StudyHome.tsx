import { ArrowRight, BookMarked, Flame, Plus, Sparkles } from 'lucide-react';
import type { UserSettings, WordBook } from '../types';

interface StudyHomeProps {
  activeBooks: WordBook[];
  totalWordsInBooks: number;
  loadingBook: boolean;
  dueCount: number;
  newAvailableCount: number;
  reviewedToday: number;
  newToday: number;
  learnedInBooks: number;
  hasPendingRedrills: boolean;
  streak: number;
  settings: UserSettings;
  onStartSession: (extraNewCount?: number) => void;
  onGoToBooks: () => void;
}

export function StudyHome({
  activeBooks,
  totalWordsInBooks,
  loadingBook,
  dueCount,
  newAvailableCount,
  reviewedToday,
  newToday,
  learnedInBooks,
  hasPendingRedrills,
  streak,
  settings,
  onStartSession,
  onGoToBooks,
}: StudyHomeProps) {
  const remainingNewTarget = Math.min(
    newAvailableCount,
    Math.max(0, settings.dailyNewLimit - newToday)
  );
  const remainingDueTarget = Math.min(
    dueCount,
    Math.max(0, settings.dailyReviewLimit - reviewedToday)
  );
  const totalPendingToday = remainingNewTarget + remainingDueTarget;

  const dailyGoal = settings.dailyNewLimit + Math.min(dueCount, settings.dailyReviewLimit);
  const completedToday = reviewedToday + newToday;
  const progressPct =
    totalPendingToday === 0 && completedToday > 0
      ? 100
      : dailyGoal > 0
        ? Math.min(100, Math.round((completedToday / Math.max(1, completedToday + totalPendingToday)) * 100))
        : 0;

  const bookProgressPct =
    totalWordsInBooks > 0
      ? Math.min(100, Math.round((learnedInBooks / totalWordsInBooks) * 100))
      : 0;

  const activeBookLabel = loadingBook
    ? '加载词书中...'
    : activeBooks.length === 0
      ? '选择词书'
      : activeBooks.length === 1
        ? activeBooks[0].title
        : `${activeBooks[0].title} 等 ${activeBooks.length} 本`;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-5 pb-28 safe-top">
      {/* Header & Active Books Pill */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img
            src="/icon-192.png"
            alt="Gemi words"
            className="h-9 w-9 rounded-xl border border-slate-200/70 object-cover shadow-xs dark:border-slate-700 dark:brightness-95"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Gemi words
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              FSRS 间隔重复 · 极简三档记忆
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToBooks}
          className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-emerald-300 dark:border-slate-700 dark:bg-[#161B22] dark:text-slate-200"
        >
          <BookMarked className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="max-w-[130px] truncate">{activeBookLabel}</span>
        </button>
      </div>

      {/* Main Today Progress Card */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#161B22]">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
            今日学习计划
          </span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            已完成 {progressPct}%
          </span>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-2xl bg-slate-50 py-3.5 dark:bg-slate-800/50">
            <div className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {remainingDueTarget}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              待复习
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 py-3.5 dark:bg-slate-800/50">
            <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {remainingNewTarget}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              待学新词
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 py-3.5 dark:bg-slate-800/50">
            <div className="text-2xl font-bold tabular-nums text-slate-800 dark:text-slate-100">
              {completedToday}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              今日已学
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-5">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {dueCount > settings.dailyReviewLimit && (
            <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">
              共 {dueCount} 词到期，已按每日上限 ({settings.dailyReviewLimit}) 启用防积压保护
            </p>
          )}
        </div>

        {/* Primary CTA */}
        <div className="mt-6">
          {loadingBook ? (
            <button
              type="button"
              disabled
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-200 py-4 text-base font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400"
            >
              正在准备离线词库...
            </button>
          ) : totalPendingToday > 0 ? (
            <button
              type="button"
              onClick={() => onStartSession(0)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-base font-semibold text-white shadow-sm shadow-emerald-600/20 transition active:scale-[0.98] hover:bg-emerald-700"
            >
              <span>{hasPendingRedrills ? '继续巩固单词' : '开始背单词'}</span>
              <ArrowRight className="h-5 w-5" />
            </button>
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-50 py-3 text-sm font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                <Sparkles className="h-4 w-4" />
                <span>今日任务已全部完成</span>
              </div>
              {newAvailableCount > 0 && (
                <button
                  type="button"
                  onClick={() => onStartSession(10)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-emerald-200 bg-white py-3.5 text-sm font-semibold text-emerald-700 transition active:scale-[0.98] hover:bg-emerald-50 dark:border-emerald-800 dark:bg-transparent dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                >
                  <Plus className="h-4 w-4" />
                  <span>再学 10 个新词</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Book Progress + Streak Strip */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Flame className="h-4 w-4 text-orange-500" />
            <span>连续打卡</span>
          </div>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {streak}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">天</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToBooks}
          className="rounded-2xl border border-slate-200/80 bg-white p-4 text-left transition hover:border-emerald-300 dark:border-slate-800 dark:bg-[#161B22]"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {activeBooks.length > 1 ? '在学词书总进度' : '当前词书进度'}
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {learnedInBooks}
              <span className="text-xs font-normal text-slate-400">
                /{totalWordsInBooks}
              </span>
            </span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {bookProgressPct}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${bookProgressPct}%` }}
            />
          </div>
        </button>
      </div>
    </div>
  );
}
