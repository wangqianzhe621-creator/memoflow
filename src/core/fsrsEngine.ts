import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type {
  CardRecord,
  CardStatus,
  RatingChoice,
  SerializedFsrsCard,
} from '../types';

const scheduler = fsrs(
  generatorParameters({
    enable_fuzz: true,
    enable_short_term: false,
  })
);

const previewScheduler = fsrs(
  generatorParameters({
    enable_fuzz: false,
    enable_short_term: false,
  })
);

const RATING_MAP: Record<RatingChoice, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

export function serializeFsrsCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due instanceof Date ? card.due.toISOString() : String(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review
      ? card.last_review instanceof Date
        ? card.last_review.toISOString()
        : String(card.last_review)
      : undefined,
  };
}

export function hydrateFsrsCard(serialized: SerializedFsrsCard): Card {
  return {
    due: new Date(serialized.due),
    stability: serialized.stability,
    difficulty: serialized.difficulty,
    elapsed_days: serialized.elapsed_days,
    scheduled_days: serialized.scheduled_days,
    reps: serialized.reps,
    lapses: serialized.lapses,
    state: serialized.state as State,
    last_review: serialized.last_review
      ? new Date(serialized.last_review)
      : undefined,
  };
}

export function createInitialCardRecord(
  word: string,
  now: Date = new Date()
): CardRecord {
  const empty = createEmptyCard(now);
  return {
    word: word.trim().toLowerCase(),
    status: 'new',
    fsrs: serializeFsrsCard(empty),
    dueAt: empty.due.getTime(),
    updatedAt: now.getTime(),
    totalReviews: 0,
  };
}

function deriveCardStatus(nextCard: Card, rating: RatingChoice): CardStatus {
  if (rating === 'easy') {
    return 'mastered';
  }
  if (nextCard.state === State.Review) {
    return 'review';
  }
  return 'learning';
}

export function scheduleRating(
  cardRecord: CardRecord | undefined,
  word: string,
  rating: RatingChoice,
  now: Date = new Date()
): CardRecord {
  const base = cardRecord ?? createInitialCardRecord(word, now);
  const hydrated = hydrateFsrsCard(base.fsrs);
  const outcomes = scheduler.repeat(hydrated, now);
  const grade = RATING_MAP[rating];
  const nextCard = outcomes[grade].card;

  return {
    word: base.word,
    status: deriveCardStatus(nextCard, rating),
    fsrs: serializeFsrsCard(nextCard),
    dueAt: nextCard.due.getTime(),
    updatedAt: now.getTime(),
    totalReviews: base.totalReviews + 1,
    lastRating: rating,
  };
}

export function formatIntervalLabel(due: Date, now: Date): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const diffHours = diffMs / (1000 * 60 * 60);
  const diffDays = Math.round(diffHours / 24);

  if (diffHours < 1) {
    return '本轮重学';
  }
  if (diffDays <= 1) {
    return '1 天后';
  }
  if (diffDays < 14) {
    return `${diffDays} 天后`;
  }
  if (diffDays < 60) {
    const weeks = Math.round(diffDays / 7);
    return `${weeks} 周后`;
  }
  if (diffDays < 365) {
    const months = Math.round(diffDays / 30);
    return `${months} 个月后`;
  }
  const years = (diffDays / 365).toFixed(1).replace(/\.0$/, '');
  return `${years} 年后`;
}

export function previewNextIntervals(
  cardRecord: CardRecord | undefined,
  word: string,
  now: Date = new Date()
): Record<RatingChoice, string> {
  const base = cardRecord ?? createInitialCardRecord(word, now);
  const hydrated = hydrateFsrsCard(base.fsrs);
  const outcomes = previewScheduler.repeat(hydrated, now);

  return {
    again: '本轮重学',
    hard: formatIntervalLabel(outcomes[Rating.Hard].card.due, now),
    good: formatIntervalLabel(outcomes[Rating.Good].card.due, now),
    easy: '已掌握',
  };
}
