import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileUp,
  FolderPlus,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import {
  ensureBookInstalled,
  importCustomWordlist,
  type CustomImportResult,
} from '../db/bookLoader';
import type {
  BookCatalogItem,
  CardRecord,
  CardStatus,
  VocabEntry,
  WordBook,
} from '../types';

interface BooksPageProps {
  catalog: BookCatalogItem[];
  installedBooks: WordBook[];
  activeBookIds: string[];
  cardsByWord: Map<string, CardRecord>;
  onToggleBook: (bookId: string) => Promise<void>;
  onAddActiveBook: (bookId: string) => Promise<void>;
  onRemoveBookFromActive: (bookId: string) => Promise<void>;
}

type StatusFilter = 'all' | 'new' | 'learning' | 'mastered';

export function BooksPage({
  catalog,
  installedBooks,
  activeBookIds,
  cardsByWord,
  onToggleBook,
  onAddActiveBook,
  onRemoveBookFromActive,
}: BooksPageProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Import custom wordlist modal
  const [showImport, setShowImport] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<CustomImportResult | null>(
    null
  );

  // Active book word search & filter
  const [inspectScope, setInspectScope] = useState<string>('all_active');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [vocabPreviewMap, setVocabPreviewMap] = useState<Map<string, VocabEntry>>(
    new Map()
  );

  const installedMap = useMemo(() => {
    const m = new Map<string, WordBook>();
    installedBooks.forEach((b) => m.set(b.id, b));
    return m;
  }, [installedBooks]);

  const activeSet = useMemo(() => new Set(activeBookIds), [activeBookIds]);

  const activeBooks = useMemo(
    () =>
      activeBookIds
        .map((id) => installedMap.get(id))
        .filter((b): b is WordBook => Boolean(b)),
    [activeBookIds, installedMap]
  );

  const customBooks = useMemo(
    () =>
      installedBooks
        .filter((b) => b.isCustom)
        .sort((a, b) => b.createdAt - a.createdAt),
    [installedBooks]
  );

  const basicCatalog = useMemo(
    () => catalog.filter((c) => c.category === 'basic'),
    [catalog]
  );
  const examCatalog = useMemo(
    () => catalog.filter((c) => c.category !== 'basic'),
    [catalog]
  );

  const showNotice = (msg: string) => {
    setNoticeMsg(msg);
    window.setTimeout(() => setNoticeMsg(null), 2800);
  };

  const handleBookClick = async (bookId: string) => {
    setErrorMsg(null);
    if (activeSet.has(bookId) && activeBookIds.length <= 1) {
      showNotice('至少保留 1 本在学词书');
      return;
    }

    if (!installedMap.has(bookId)) {
      setDownloadingId(bookId);
      try {
        await ensureBookInstalled(bookId);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '下载词书失败');
        setDownloadingId(null);
        return;
      }
      setDownloadingId(null);
    }
    await onToggleBook(bookId);
  };

  const handleDeleteCustomBook = async (book: WordBook) => {
    await db.books.delete(book.id);
    if (activeSet.has(book.id)) {
      await onRemoveBookFromActive(book.id);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportText(text);
    if (!importTitle.trim()) {
      setImportTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleImportSubmit = async () => {
    setErrorMsg(null);
    setImporting(true);
    try {
      const res = await importCustomWordlist(importTitle, importText);
      setImportResult(res);
      await onAddActiveBook(res.book.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImporting(false);
    }
  };

  const wordsToInspect = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();

    const sourceBooks =
      inspectScope === 'all_active'
        ? activeBooks
        : [installedMap.get(inspectScope)].filter((b): b is WordBook =>
            Boolean(b)
          );

    for (const book of sourceBooks) {
      for (const raw of book.words) {
        const w = raw.trim().toLowerCase();
        if (!w || seen.has(w)) continue;
        seen.add(w);
        out.push(w);
      }
    }
    return out;
  }, [activeBooks, inspectScope, installedMap]);

  // Filtered words in selected scope (show up to 60 matches for snappy mobile scrolling)
  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: { word: string; status: CardStatus }[] = [];

    for (const w of wordsToInspect) {
      if (q && !w.includes(q)) continue;
      const card = cardsByWord.get(w);
      const status: CardStatus = card?.status ?? 'new';

      if (statusFilter === 'new' && status !== 'new') continue;
      if (
        statusFilter === 'learning' &&
        status !== 'learning' &&
        status !== 'review'
      ) {
        continue;
      }
      if (statusFilter === 'mastered' && status !== 'mastered') continue;

      out.push({ word: w, status });
      if (out.length >= 60) break;
    }

    return out;
  }, [wordsToInspect, cardsByWord, searchQuery, statusFilter]);

  useEffect(() => {
    const missing = filteredWords
      .map((x) => x.word)
      .filter((w) => !vocabPreviewMap.has(w));
    if (missing.length === 0) return;

    let cancelled = false;
    void db.vocab.bulkGet(missing).then((rows) => {
      if (cancelled) return;
      setVocabPreviewMap((prev) => {
        const next = new Map(prev);
        rows.forEach((r) => {
          if (r) next.set(r.key, r);
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [filteredWords, vocabPreviewMap]);

  const countLearned = (words: string[]) => {
    let n = 0;
    for (const w of words) {
      if (cardsByWord.has(w)) n += 1;
    }
    return n;
  };

  const renderCatalogCard = (item: BookCatalogItem) => {
    const installed = installedMap.get(item.id);
    const isActive = activeSet.has(item.id);
    const isDownloading = downloadingId === item.id;
    const learned = installed ? countLearned(installed.words) : 0;
    const total = installed ? installed.words.length : item.count;
    const pct = total > 0 ? Math.round((learned / total) * 100) : 0;

    return (
      <button
        key={item.id}
        type="button"
        disabled={isDownloading}
        onClick={() => void handleBookClick(item.id)}
        className={`flex flex-col rounded-2xl border p-4 text-left transition ${
          isActive
            ? 'border-emerald-500 bg-emerald-50/40 dark:border-emerald-500/70 dark:bg-emerald-950/20'
            : 'border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#161B22]'
        }`}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                isActive
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
              }`}
            >
              {isActive && <Check className="h-3.5 w-3.5" strokeWidth={2.8} />}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-50">
                  {item.title}
                </span>
                {isActive && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                    在学中
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {item.subtitle} · {total} 词
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {isDownloading ? (
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            ) : installed ? (
              <span className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                已离线
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Download className="h-3.5 w-3.5" />
                下载
              </span>
            )}
          </div>
        </div>

        {installed && (
          <div className="mt-3 flex items-center gap-2 pl-8">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {learned}/{total}
            </span>
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-5 pb-28 safe-top">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            词库管理
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            可同时勾选多本词书一起背 · 重复词自动去重
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setImportResult(null);
            setImportTitle('');
            setImportText('');
            setShowImport(true);
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>导入词单</span>
        </button>
      </div>

      {/* Selected Summary Chips */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#161B22]">
        <span className="font-medium text-slate-500 dark:text-slate-400">
          已选 {activeBooks.length} 本：
        </span>
        {activeBooks.map((b) => (
          <span
            key={b.id}
            className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
          >
            {b.title}
          </span>
        ))}
      </div>

      {noticeMsg && (
        <div className="rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white dark:bg-slate-100 dark:text-slate-900">
          {noticeMsg}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Custom Books */}
      {customBooks.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            自定义词单
          </h2>
          {customBooks.map((book) => {
            const isActive = activeSet.has(book.id);
            const learned = countLearned(book.words);
            return (
              <div
                key={book.id}
                className={`flex items-center justify-between rounded-2xl border p-4 transition ${
                  isActive
                    ? 'border-emerald-500 bg-emerald-50/40 dark:border-emerald-500/70 dark:bg-emerald-950/20'
                    : 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#161B22]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleBookClick(book.id)}
                  className="flex flex-1 items-center gap-3 text-left"
                >
                  <div
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                      isActive
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                    }`}
                  >
                    {isActive && <Check className="h-3.5 w-3.5" strokeWidth={2.8} />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-50">
                        {book.title}
                      </span>
                      {isActive && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                          在学中
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      已学 {learned} / {book.words.length} 词
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteCustomBook(book)}
                  aria-label="删除词单"
                  className="ml-2 rounded-full p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Basic Vocabulary Books */}
      {basicCatalog.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            基础词汇库
          </h2>
          <div className="grid grid-cols-1 gap-2.5">
            {basicCatalog.map(renderCatalogCard)}
          </div>
        </section>
      )}

      {/* Exam Books */}
      <section className="flex flex-col gap-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          考试进阶词库
        </h2>
        <div className="grid grid-cols-1 gap-2.5">
          {examCatalog.map(renderCatalogCard)}
        </div>
      </section>

      {/* Word Browser */}
      {activeBooks.length > 0 && (
        <section className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
          <div className="flex items-center justify-between gap-2">
            <select
              value={inspectScope}
              onChange={(e) => setInspectScope(e.target.value)}
              className="max-w-[200px] truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all_active">
                全部在学词书（{wordsToInspect.length} 词）
              </option>
              {installedBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}（{b.words.length} 词）
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-400">显示前 60 条</span>
          </div>

          <div className="relative">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="输入英文拼写筛选..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex gap-1.5">
            {(
              [
                ['all', '全部'],
                ['new', '未学'],
                ['learning', '学习中'],
                ['mastered', '已掌握'],
              ] as [StatusFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setStatusFilter(id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  statusFilter === id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {filteredWords.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                没有符合条件的单词
              </p>
            ) : (
              filteredWords.map(({ word, status }) => {
                const entry = vocabPreviewMap.get(word);
                const summary = entry?.t
                  ?.slice(0, 2)
                  .map((t) => `${t.p ? `${t.p}. ` : ''}${t.c}`)
                  .join('；');
                return (
                  <div
                    key={word}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {entry?.w ?? word}
                      </div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {summary || '...'}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        status === 'mastered'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : status === 'new'
                            ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {status === 'mastered'
                        ? '已掌握'
                        : status === 'new'
                          ? '未学'
                          : '学习中'}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Import Custom Wordlist Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl dark:bg-[#161B22]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                导入自定义词单
              </h3>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {importResult ? (
              <div className="mt-4 flex flex-col gap-3">
                <div className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
                  <div className="font-semibold">
                    导入成功：「{importResult.book.title}」
                  </div>
                  <p className="mt-1 text-xs">
                    共识别 {importResult.totalCount} 个单词，其中{' '}
                    {importResult.matchedCount} 个已自动匹配离线完整释义与例句，并已加入在学词书。
                  </p>
                  {importResult.unmatchedWords.length > 0 && (
                    <p className="mt-1 text-xs opacity-80">
                      另有 {importResult.unmatchedWords.length}{' '}
                      个生僻词已创建占位词条，可在背词时手动补充释义。
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-semibold text-white"
                >
                  完成
                </button>
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-3">
                <input
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  placeholder="词单名称（如：墨墨导出高频词）"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />

                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    每行一个英文单词，支持 TXT / CSV / 墨墨导出文本
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200">
                    <FileUp className="h-3.5 w-3.5" />
                    <span>选文件</span>
                    <input
                      type="file"
                      accept=".txt,.csv,.md"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>

                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={6}
                  placeholder={'abandon\nresilient\nephemeral\n...'}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />

                <button
                  type="button"
                  disabled={importing || !importText.trim()}
                  onClick={() => void handleImportSubmit()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 text-sm font-semibold text-white transition disabled:opacity-50 hover:bg-emerald-700"
                >
                  {importing && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{importing ? '正在匹配离线词典...' : '开始导入并加入在学'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
