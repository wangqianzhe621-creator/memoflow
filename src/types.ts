export type AccentType = 'us' | 'uk';
export type AudioMode = 'hybrid' | 'online_only' | 'tts';
export type ThemeMode = 'light' | 'dark' | 'system';
export type RatingChoice = 'again' | 'hard' | 'good' | 'easy';
export type CardStatus = 'new' | 'learning' | 'review' | 'mastered';

export interface CompactTrans {
  p: string;
  c: string;
  e?: string;
}

export interface CompactSentence {
  e: string;
  c: string;
}

export interface CompactPhrase {
  e: string;
  c: string;
}

export interface CompactRelWord {
  p: string;
  w: string;
  c: string;
}

export interface CompactVocabEntry {
  w: string;
  us?: string;
  uk?: string;
  t: CompactTrans[];
  s?: CompactSentence[];
  ph?: CompactPhrase[];
  r?: string;
  rel?: CompactRelWord[];
}

export interface VocabEntry extends CompactVocabEntry {
  /** Lowercased normalized lookup key */
  key: string;
  isCustom?: boolean;
}

export interface AudioCacheRecord {
  key: string;
  blob: Blob;
  size: number;
  createdAt: number;
}

export interface BookCatalogItem {
  id: string;
  category?: 'basic' | 'exam';
  title: string;
  subtitle: string;
  count: number;
  file: string;
}

export interface WordBook {
  id: string;
  title: string;
  subtitle: string;
  words: string[];
  isCustom: boolean;
  createdAt: number;
}

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export interface CardRecord {
  /** Lowercase word key */
  word: string;
  status: CardStatus;
  fsrs: SerializedFsrsCard;
  /** Numeric epoch ms for fast IndexedDB due range queries */
  dueAt: number;
  updatedAt: number;
  totalReviews: number;
  lastRating?: RatingChoice;
}

export interface ReviewLogRecord {
  id?: number;
  word: string;
  rating: RatingChoice;
  isNew: boolean;
  /** Local calendar date YYYY-MM-DD */
  dayKey: string;
  reviewedAt: number;
}

export interface UserSettings {
  activeBookIds: string[];
  activeBookId?: string;
  dailyNewLimit: number;
  dailyReviewLimit: number;
  accent: AccentType;
  autoPlayAudio: boolean;
  audioMode: AudioMode;
  theme: ThemeMode;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  settings: UserSettings;
  customBooks: WordBook[];
  cards: CardRecord[];
  reviewLogs: ReviewLogRecord[];
  customVocab: VocabEntry[];
}
