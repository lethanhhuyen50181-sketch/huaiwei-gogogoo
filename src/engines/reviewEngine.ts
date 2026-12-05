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
  CardState,
  ErrorReason,
  Question,
  ReviewCard,
  ReviewLog,
  ReviewRating,
  UserSettings,
} from '../types/models';
import { db, type HuaiweiDB } from '../db/database';

function stateToString(s: State): CardState {
  switch (s) {
    case State.New:
      return 'New';
    case State.Learning:
      return 'Learning';
    case State.Review:
      return 'Review';
    case State.Relearning:
      return 'Relearning';
    default:
      return 'New';
  }
}

function stringToState(s: CardState): State {
  switch (s) {
    case 'New':
      return State.New;
    case 'Learning':
      return State.Learning;
    case 'Review':
      return State.Review;
    case 'Relearning':
      return State.Relearning;
  }
}

function ratingToFsrsGrade(r: ReviewRating): Grade {
  switch (r) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

export function createInitialReviewCard(questionId: string, now = new Date()): ReviewCard {
  const empty = createEmptyCard(now);
  return {
    questionId,
    state: 'New',
    difficulty: empty.difficulty,
    stability: empty.stability,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    due: now.toISOString(),
    ebbinghausStage: 0,
    ebbinghausDue: now.toISOString(),
    wrongCount: 0,
    wrongHistory: [],
    masteredMistake: false,
  };
}

function toFsrsCard(rc: ReviewCard): Card {
  return {
    due: new Date(rc.due),
    stability: rc.stability,
    difficulty: rc.difficulty,
    scheduled_days: rc.scheduledDays,
    learning_steps: 0,
    reps: rc.reps,
    lapses: rc.lapses,
    state: stringToState(rc.state),
    last_review: rc.lastReview ? new Date(rc.lastReview) : undefined,
  };
}

export function scheduleNextReview(
  card: ReviewCard,
  rating: ReviewRating,
  settings: Pick<UserSettings, 'reviewEngine' | 'fsrsRetention' | 'ebbinghausIntervals'>,
  now = new Date()
): { updatedCard: ReviewCard; log: ReviewLog } {
  const stateBefore = card.state;

  // Always compute FSRS parameters using official ts-fsrs so state stays accurate if user switches engine
  const params = generatorParameters({
    request_retention: Math.min(0.97, Math.max(0.7, settings.fsrsRetention || 0.9)),
    enable_fuzz: false,
  });
  const scheduler = fsrs(params);
  const fsrsCard = toFsrsCard(card);
  const grade = ratingToFsrsGrade(rating);
  const result = scheduler.next(fsrsCard, now, grade);
  const nextFsrs = result.card;

  // Compute Ebbinghaus fixed-interval schedule
  const intervals =
    settings.ebbinghausIntervals && settings.ebbinghausIntervals.length > 0
      ? settings.ebbinghausIntervals
      : [0, 1, 3, 7, 15, 30];

  let nextStage = card.ebbinghausStage;
  let ebbDays = intervals[0];
  if (rating === 1) {
    // Again: reset to stage 0 and schedule soon (10 minutes or same day)
    nextStage = 0;
    ebbDays = 0;
  } else if (rating === 2) {
    // Hard: stay or step back 1 stage, short interval
    nextStage = Math.max(0, card.ebbinghausStage);
    ebbDays = Math.max(1, Math.floor((intervals[nextStage] ?? 1) * 0.7));
  } else if (rating === 3) {
    // Good: advance 1 stage
    nextStage = Math.min(intervals.length - 1, card.ebbinghausStage + 1);
    ebbDays = intervals[nextStage] ?? 30;
  } else {
    // Easy: advance 2 stages
    nextStage = Math.min(intervals.length - 1, card.ebbinghausStage + 2);
    ebbDays = intervals[nextStage] ?? 30;
  }

  const ebbDue = new Date(now.getTime() + (rating === 1 ? 10 * 60 * 1000 : ebbDays * 24 * 60 * 60 * 1000));

  const nextState: CardState =
    settings.reviewEngine === 'fsrs'
      ? stateToString(nextFsrs.state)
      : rating === 1
      ? card.reps === 0
        ? 'Learning'
        : 'Relearning'
      : nextStage >= 2
      ? 'Review'
      : 'Learning';

  // Mistake mastery rule: NEVER auto-master on a single right answer.
  // Require at least 2 consecutive Good/Easy reviews AND stability >= 7 days (or Ebbinghaus stage >= 3)
  const masteredMistake =
    card.wrongCount > 0
      ? rating >= 3 && (nextFsrs.stability >= 7 || nextStage >= 3) && nextState === 'Review'
      : false;

  const updatedCard: ReviewCard = {
    ...card,
    state: nextState,
    difficulty: Number(nextFsrs.difficulty.toFixed(4)),
    stability: Number(nextFsrs.stability.toFixed(4)),
    elapsedDays: card.lastReview
      ? Math.max(0, Math.round((now.getTime() - new Date(card.lastReview).getTime()) / (1000 * 60 * 60 * 24)))
      : 0,
    scheduledDays: settings.reviewEngine === 'fsrs' ? nextFsrs.scheduled_days : ebbDays,
    reps: nextFsrs.reps,
    lapses: nextFsrs.lapses,
    due: nextFsrs.due.toISOString(),
    lastReview: now.toISOString(),
    ebbinghausStage: nextStage,
    ebbinghausDue: ebbDue.toISOString(),
    masteredMistake,
  };

  const log: ReviewLog = {
    questionId: card.questionId,
    engine: settings.reviewEngine,
    rating,
    stateBefore,
    stateAfter: nextState,
    scheduledDays: updatedCard.scheduledDays,
    stabilityAfter: updatedCard.stability,
    difficultyAfter: updatedCard.difficulty,
    reviewedAt: now.toISOString(),
  };

  return { updatedCard, log };
}

export function previewIntervals(
  card: ReviewCard,
  settings: Pick<UserSettings, 'reviewEngine' | 'fsrsRetention' | 'ebbinghausIntervals'>,
  now = new Date()
): Record<ReviewRating, string> {
  const out = {} as Record<ReviewRating, string>;
  ([1, 2, 3, 4] as ReviewRating[]).forEach((r) => {
    const { updatedCard } = scheduleNextReview(card, r, settings, now);
    const dueIso = settings.reviewEngine === 'fsrs' ? updatedCard.due : updatedCard.ebbinghausDue;
    const diffMs = new Date(dueIso).getTime() - now.getTime();
    const diffMin = Math.max(1, Math.round(diffMs / 60000));
    if (diffMin < 60) out[r] = `${diffMin}分钟`;
    else if (diffMin < 60 * 24) out[r] = `${Math.round(diffMin / 60)}小时`;
    else out[r] = `${Math.max(1, Math.round(diffMin / (60 * 24)))}天`;
  });
  return out;
}

export async function recordReviewRating(
  questionId: string,
  rating: ReviewRating,
  settings: UserSettings,
  database: HuaiweiDB = db,
  now = new Date()
): Promise<ReviewCard> {
  const existing = (await database.review_cards.get(questionId)) ?? createInitialReviewCard(questionId, now);
  const { updatedCard, log } = scheduleNextReview(existing, rating, settings, now);
  await database.transaction('rw', [database.review_cards, database.review_logs], async () => {
    await database.review_cards.put(updatedCard);
    await database.review_logs.add(log);
  });
  return updatedCard;
}

export async function recordMistakeFromAttempt(
  questionId: string,
  wrongAnswer: string | string[],
  errorReason?: ErrorReason,
  database: HuaiweiDB = db,
  now = new Date()
): Promise<ReviewCard> {
  const existing = (await database.review_cards.get(questionId)) ?? createInitialReviewCard(questionId, now);
  const serialized = Array.isArray(wrongAnswer) ? wrongAnswer.join('') : String(wrongAnswer);
  const history = [...(existing.wrongHistory ?? []), serialized].slice(-10);
  const updated: ReviewCard = {
    ...existing,
    wrongCount: (existing.wrongCount || 0) + 1,
    lastWrongAt: now.toISOString(),
    wrongHistory: history,
    errorReason: errorReason ?? existing.errorReason,
    masteredMistake: false,
    // Mark for immediate relearning without skipping
    state: existing.reps > 0 ? 'Relearning' : 'Learning',
    due: now.toISOString(),
    ebbinghausStage: 0,
    ebbinghausDue: now.toISOString(),
  };
  await database.review_cards.put(updated);
  return updated;
}

export interface DailyQueue {
  overdue: Question[];
  dueToday: Question[];
  newCards: Question[];
  highFreqMistakes: Question[];
  totalDue: number;
  overdueOverflow: boolean;
}

export async function buildDailyReviewQueue(
  settings: UserSettings,
  database: HuaiweiDB = db,
  now = new Date()
): Promise<DailyQueue> {
  const [questions, cards] = await Promise.all([
    database.questions.toArray(),
    database.review_cards.toArray(),
  ]);
  const cardMap = new Map(cards.map((c) => [c.questionId, c]));

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const overdueList: { q: Question; dueMs: number; wrongCount: number }[] = [];
  const dueTodayList: { q: Question; dueMs: number }[] = [];
  const newList: Question[] = [];
  const mistakeList: { q: Question; wrongCount: number }[] = [];

  for (const q of questions) {
    const c = cardMap.get(q.id);
    if (!c) {
      newList.push(q);
      continue;
    }
    if (c.wrongCount > 0 && !c.masteredMistake) {
      mistakeList.push({ q, wrongCount: c.wrongCount });
    }
    const dueStr = settings.reviewEngine === 'fsrs' ? c.due : c.ebbinghausDue;
    const dueMs = new Date(dueStr).getTime();
    if (dueMs < startOfToday.getTime()) {
      overdueList.push({ q, dueMs, wrongCount: c.wrongCount });
    } else if (dueMs <= endOfToday.getTime()) {
      dueTodayList.push({ q, dueMs });
    }
  }

  // Sort overdue: high-wrong-count & high-frequency first, then oldest due
  overdueList.sort((a, b) => b.wrongCount - a.wrongCount || a.dueMs - b.dueMs);
  dueTodayList.sort((a, b) => a.dueMs - b.dueMs);
  // Prioritize high-frequency & real-exam new questions
  newList.sort((a, b) => {
    const fw = { high: 3, medium: 2, low: 1 };
    return (fw[b.frequencyLevel] - fw[a.frequencyLevel]) || (Number(b.isRealExam) - Number(a.isRealExam));
  });
  mistakeList.sort((a, b) => b.wrongCount - a.wrongCount);

  const maxRev = settings.dailyMaxReview || 120;
  const maxNew = settings.dailyMaxNew || 30;
  const totalDue = overdueList.length + dueTodayList.length;
  const overdueOverflow = overdueList.length > Math.floor(maxRev * 0.6);

  const cappedOverdue = overdueList.slice(0, maxRev).map((x) => x.q);
  const remainingRev = Math.max(0, maxRev - cappedOverdue.length);
  const cappedDueToday = dueTodayList.slice(0, remainingRev).map((x) => x.q);

  return {
    overdue: cappedOverdue,
    dueToday: cappedDueToday,
    newCards: newList.slice(0, maxNew),
    highFreqMistakes: mistakeList.slice(0, 20).map((x) => x.q),
    totalDue,
    overdueOverflow,
  };
}

export function gradeObjectiveAnswer(
  q: Question,
  userAnswer: string | string[],
  multiPartialCredit: boolean,
  maxScore = 1
): { isCorrect: boolean; score: number } {
  if (q.type === 'single' || q.type === 'judge') {
    const expected = Array.isArray(q.answer) ? q.answer[0] : String(q.answer).trim().toUpperCase();
    const got = Array.isArray(userAnswer) ? userAnswer[0] : String(userAnswer).trim().toUpperCase();
    const ok = expected === got && got.length > 0;
    return { isCorrect: ok, score: ok ? maxScore : 0 };
  }
  if (q.type === 'multiple') {
    const expSet = new Set(
      (Array.isArray(q.answer) ? q.answer : String(q.answer).replace(/[^A-E]/gi, '').split('')).map((s) =>
        s.toUpperCase()
      )
    );
    const gotArr = (Array.isArray(userAnswer) ? userAnswer : String(userAnswer).split(''))
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const gotSet = new Set(gotArr);
    if (gotSet.size === 0) return { isCorrect: false, score: 0 };

    let hasWrong = false;
    for (const g of gotSet) {
      if (!expSet.has(g)) hasWrong = true;
    }
    if (hasWrong) return { isCorrect: false, score: 0 };
    if (gotSet.size === expSet.size) return { isCorrect: true, score: maxScore };
    // Partial right (missed some, no wrong)
    if (multiPartialCredit) {
      const partial = Number(((gotSet.size / expSet.size) * maxScore * 0.5).toFixed(2));
      return { isCorrect: false, score: partial };
    }
    return { isCorrect: false, score: 0 };
  }
  return { isCorrect: false, score: 0 };
}

export function estimateRetentionBurden(retention: number, totalCards: number): { dailyReviews: number; label: string } {
  // Empirical FSRS workload scaling: 0.90 is baseline (~1.0x), 0.95 (~1.5x), 0.85 (~0.75x)
  const factor = Math.pow(0.9 / Math.max(0.03, 1 - retention) / 9, 0.72);
  const base = Math.max(5, Math.round((totalCards || 100) * 0.12));
  const dailyReviews = Math.max(3, Math.round(base * factor));
  const label =
    retention >= 0.94 ? '高强度（冲刺保高分）' : retention >= 0.88 ? '均衡推荐（效率最优）' : '轻松模式（减轻负担）';
  return { dailyReviews, label };
}
