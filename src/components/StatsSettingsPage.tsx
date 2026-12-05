import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { clearAudioCache, db, getAudioCacheStats } from '../db/database';
import { exportBackup, validateAndImportBackup } from '../db/backup';
import {
  buildForecastData,
  buildHeatmapData,
  computeAccuracyRate,
  computeStreak,
} from '../core/stats';
import type {
  CardRecord,
  ReviewLogRecord,
  ThemeMode,
  UserSettings,
} from '../types';

interface StatsSettingsPageProps {
  cards: CardRecord[];
  logs: ReviewLogRecord[];
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<void>;
}

export function StatsSettingsPage({
  cards,
  logs,
  settings,
  onUpdateSettings,
}: StatsSettingsPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [cacheStats, setCacheStats] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });

  useEffect(() => {
    let cancelled = false;
    void getAudioCacheStats().then((s) => {
      if (!cancelled) setCacheStats(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const streak = useMemo(() => computeStreak(logs), [logs]);
  const accuracy = useMemo(() => computeAccuracyRate(logs), [logs]);
  const heatmap = useMemo(() => buildHeatmapData(logs, 84), [logs]);
  const forecast = useMemo(() => buildForecastData(cards, 7), [cards]);
  const maxForecast = useMemo(
    () => Math.max(1, ...forecast.map((f) => f.count)),
    [forecast]
  );

  const masteryBreakdown = useMemo(() => {
    let mastered = 0;
    let review = 0;
    let learning = 0;
    for (const c of cards) {
      if (c.status === 'mastered') mastered += 1;
      else if (c.status === 'review') review += 1;
      else learning += 1;
    }
    const total = Math.max(1, cards.length);
    return {
      mastered,
      review,
      learning,
      masteredPct: Math.round((mastered / total) * 100),
      reviewPct: Math.round((review / total) * 100),
      learningPct: Math.round((learning / total) * 100),
    };
  }, [cards]);

  const showToast = (msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => setStatusToast(null), 3500);
  };

  const handleExport = async () => {
    await exportBackup();
    showToast('已导出学习记录与词单备份 JSON');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await validateAndImportBackup(text, importMode);
      showToast(
        `恢复完成：${res.importedCards} 张卡片、${res.importedLogs} 条复习记录`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败');
    }
  };

  const handleClearAudioCache = async () => {
    await clearAudioCache();
    setCacheStats({ count: 0, totalBytes: 0 });
    showToast('已清理离线音频缓存');
  };

  const handleResetAll = async () => {
    await db.transaction('rw', [db.cards, db.reviewLogs], async () => {
      await db.cards.clear();
      await db.reviewLogs.clear();
    });
    setConfirmReset(false);
    showToast('已清空所有学习进度');
  };

  const levelColor = (level: 0 | 1 | 2 | 3 | 4) => {
    switch (level) {
      case 0:
        return 'bg-slate-100 dark:bg-slate-800';
      case 1:
        return 'bg-emerald-200 dark:bg-emerald-900/70';
      case 2:
        return 'bg-emerald-400 dark:bg-emerald-700';
      case 3:
        return 'bg-emerald-500 dark:bg-emerald-500';
      case 4:
        return 'bg-emerald-700 dark:bg-emerald-400';
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-5 pb-28 safe-top">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-50">
          数据与设置
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          所有学习记录保存在本机 · 支持随时导出备份
        </p>
      </div>

      {statusToast && (
        <div className="rounded-2xl bg-emerald-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm">
          {statusToast}
        </div>
      )}

      {/* 4 Summary Metric Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            累计已学词数
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {cards.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            连续打卡天数
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {streak}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            累计复习次数
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {logs.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            总体记忆正确率
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {accuracy}%
          </div>
        </div>
      </div>

      {/* Mastery Breakdown */}
      {cards.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              词汇掌握分布
            </h2>
            <span className="text-xs text-slate-400">共 {cards.length} 词</span>
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            {masteryBreakdown.mastered > 0 && (
              <div
                className="bg-emerald-500"
                style={{ width: `${masteryBreakdown.masteredPct}%` }}
              />
            )}
            {masteryBreakdown.review > 0 && (
              <div
                className="bg-sky-500"
                style={{ width: `${masteryBreakdown.reviewPct}%` }}
              />
            )}
            {masteryBreakdown.learning > 0 && (
              <div
                className="bg-amber-400"
                style={{ width: `${masteryBreakdown.learningPct}%` }}
              />
            )}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              已掌握 {masteryBreakdown.mastered}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              复习巩固 {masteryBreakdown.review}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              初学中 {masteryBreakdown.learning}
            </span>
          </div>
        </section>
      )}

      {/* 12-Week Study Heatmap */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            近 12 周学习热力图
          </h2>
          <span className="text-[11px] text-slate-400">共 84 天</span>
        </div>
        <div className="grid grid-flow-col grid-rows-7 gap-1.5">
          {heatmap.map((cell) => (
            <div
              key={cell.dayKey}
              title={`${cell.dayKey}: ${cell.count} 次`}
              className={`h-3.5 w-full rounded-[3px] ${levelColor(cell.level)}`}
            />
          ))}
        </div>
      </section>

      {/* 7-Day Review Forecast */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-50">
          未来 7 天复习压力预测
        </h2>
        <div className="flex h-28 items-end justify-between gap-2 pt-4">
          {forecast.map((day) => {
            const heightPct =
              day.count === 0
                ? 6
                : Math.max(12, Math.round((day.count / maxForecast) * 100));
            return (
              <div
                key={day.dayKey}
                className="flex flex-1 flex-col items-center gap-1.5"
              >
                <span className="text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  {day.count}
                </span>
                <div className="flex h-16 w-full items-end justify-center">
                  <div
                    className={`w-5 rounded-t-md ${
                      day.count === 0
                        ? 'bg-slate-200 dark:bg-slate-800'
                        : 'bg-emerald-500/85 dark:bg-emerald-400/80'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Study Preferences */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
          学习与界面设置
        </h2>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              每日新词上限
            </div>
            <div className="text-xs text-slate-400">建议 15~30 词</div>
          </div>
          <select
            value={settings.dailyNewLimit}
            onChange={(e) =>
              void onUpdateSettings({ dailyNewLimit: Number(e.target.value) })
            }
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {[10, 15, 20, 30, 40, 50, 80].map((n) => (
              <option key={n} value={n}>
                {n} 词/天
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              每日复习上限（防积压）
            </div>
            <div className="text-xs text-slate-400">超出将按遗忘风险顺延</div>
          </div>
          <select
            value={settings.dailyReviewLimit}
            onChange={(e) =>
              void onUpdateSettings({
                dailyReviewLimit: Number(e.target.value),
              })
            }
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {[50, 80, 100, 150, 200, 300].map((n) => (
              <option key={n} value={n}>
                {n} 词/天
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              自动朗读默认口音
            </div>
            <div className="text-xs text-slate-400">
              刷词页同时支持点击切换英音 / 美音
            </div>
          </div>
          <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                ['uk', '英音 UK'],
                ['us', '美音 US'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => void onUpdateSettings({ accent: val })}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  settings.accent === val
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#161B22] dark:text-slate-100'
                    : 'text-slate-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
            切词自动发音
          </span>
          <button
            type="button"
            onClick={() =>
              void onUpdateSettings({ autoPlayAudio: !settings.autoPlayAudio })
            }
            className={`h-6 w-11 rounded-full transition ${
              settings.autoPlayAudio
                ? 'bg-emerald-600'
                : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <div
              className={`h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                settings.autoPlayAudio ? 'translate-x-5.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              发音引擎
            </div>
            <div className="text-xs text-slate-400">无网环境自动切换本地 TTS</div>
          </div>
          <select
            value={settings.audioMode}
            onChange={(e) =>
              void onUpdateSettings({
                audioMode: e.target.value as UserSettings['audioMode'],
              })
            }
            className="max-w-[185px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="hybrid">在线高清优先（离线回退）</option>
            <option value="online_only">仅在线/已缓存（禁用机械音）</option>
            <option value="tts">纯本地离线 TTS</option>
          </select>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
            外观主题
          </span>
          <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                ['light', '浅色', Sun],
                ['dark', '深色', Moon],
                ['system', '系统', null],
              ] as [ThemeMode, string, typeof Sun | null][]
            ).map(([val, label, Icon]) => (
              <button
                key={val}
                type="button"
                onClick={() => void onUpdateSettings({ theme: val })}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  settings.theme === val
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#161B22] dark:text-slate-100'
                    : 'text-slate-500'
                }`}
              >
                {Icon && <Icon className="h-3 w-3" />}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Backup & Reset */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
          备份与迁移
        </h2>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-4 w-4" />
            <span>导出 JSON 备份</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Upload className="h-4 w-4" />
            <span>导入恢复备份</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>导入模式：</span>
          <div className="flex gap-3">
            <label className="flex items-center gap-1">
              <input
                type="radio"
                checked={importMode === 'merge'}
                onChange={() => setImportMode('merge')}
              />
              <span>智能合并</span>
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                checked={importMode === 'replace'}
                onChange={() => setImportMode('replace')}
              />
              <span>完全覆盖</span>
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
              离线音频缓存
            </div>
            <div className="text-[11px] text-slate-400">
              {cacheStats.count} 条 ·{' '}
              {(cacheStats.totalBytes / (1024 * 1024)).toFixed(2)} MB
            </div>
          </div>
          <button
            type="button"
            disabled={cacheStats.count === 0}
            onClick={() => void handleClearAudioCache()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>清理缓存</span>
          </button>
        </div>

        <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
          {confirmReset ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-red-600">确定清空全部记忆进度？</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-slate-500"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleResetAll()}
                  className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white"
                >
                  确认清空
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重置所有学习进度</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
