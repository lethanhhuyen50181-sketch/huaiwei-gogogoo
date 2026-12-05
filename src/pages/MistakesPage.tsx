import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Flame, Play, CheckCircle2 } from 'lucide-react';
import { db, DEFAULT_SETTINGS } from '../db/database';
import {
  ERROR_REASON_LABELS,
  QUESTION_TYPE_LABELS,
  type ErrorReason,
  type Question,
  type ReviewCard,
  type ReviewRating,
} from '../types/models';
import { recordMistakeFromAttempt, recordReviewRating } from '../engines/reviewEngine';
import { QuestionCard, type QuestionSubmitPayload } from '../components/QuestionCard';

export const MistakesPage: React.FC = () => {
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];
  const cards = useLiveQuery(() => db.review_cards.toArray()) ?? [];

  const [sortBy, setSortBy] = useState<'wrongCount' | 'recent' | 'freq'>('wrongCount');
  const [reasonFilter, setReasonFilter] = useState<ErrorReason | 'all'>('all');
  const [onlyRepeated, setOnlyRepeated] = useState(false);
  const [showMastered, setShowMastered] = useState(false);

  const [trainingList, setTrainingList] = useState<{ q: Question; card: ReviewCard }[]>([]);
  const [idx, setIdx] = useState(0);

  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const mistakeEntries = useMemo(() => {
    const list: { q: Question; card: ReviewCard }[] = [];
    for (const c of cards) {
      if (c.wrongCount <= 0) continue;
      if (!showMastered && c.masteredMistake) continue;
      if (onlyRepeated && c.wrongCount < 2) continue;
      if (reasonFilter !== 'all' && c.errorReason !== reasonFilter) continue;
      const q = qMap.get(c.questionId);
      if (q) list.push({ q, card: c });
    }
    const fw = { high: 3, medium: 2, low: 1 };
    list.sort((a, b) => {
      if (sortBy === 'wrongCount') return b.card.wrongCount - a.card.wrongCount;
      if (sortBy === 'recent') return (b.card.lastWrongAt || '').localeCompare(a.card.lastWrongAt || '');
      return fw[b.q.frequencyLevel] - fw[a.q.frequencyLevel] || b.card.wrongCount - a.card.wrongCount;
    });
    return list;
  }, [cards, qMap, sortBy, reasonFilter, onlyRepeated, showMastered]);

  const repeatedCount = cards.filter((c) => c.wrongCount >= 2 && !c.masteredMistake).length;

  const updateReason = async (qId: string, reason: ErrorReason) => {
    await db.review_cards.update(qId, { errorReason: reason });
  };

  const handleAnswer = async (payload: QuestionSubmitPayload) => {
    const entry = trainingList[idx];
    if (!entry) return;
    await db.attempts.add({
      attemptUid: `mis-${entry.q.id}-${Date.now()}`,
      questionId: entry.q.id,
      userAnswer: payload.userAnswer,
      isCorrect: payload.isCorrect,
      selfScore: payload.selfScore,
      durationSec: payload.durationSec,
      mode: 'mistake_redo',
      errorReason: payload.errorReason,
      createdAt: new Date().toISOString(),
    });
    if (payload.isCorrect === false) {
      await recordMistakeFromAttempt(entry.q.id, payload.userAnswer, payload.errorReason);
    }
  };

  const handleRate = async (rating: ReviewRating) => {
    const entry = trainingList[idx];
    if (!entry) return;
    await recordReviewRating(entry.q.id, rating, settings);
    if (idx + 1 < trainingList.length) setIdx((i) => i + 1);
    else setTrainingList([]);
  };

  if (trainingList.length > 0 && trainingList[idx]) {
    const cur = trainingList[idx];
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between bg-white dark:bg-slate-900 rounded-xl px-4 py-3 border border-slate-200 dark:border-slate-800">
          <span className="text-sm font-bold text-rose-600 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            错题专项攻坚（已错 {cur.card.wrongCount} 次 · 历史错选：{cur.card.wrongHistory?.join('、') || '无'}）
          </span>
          <button
            onClick={() => setTrainingList([])}
            className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
          >
            返回错题本
          </button>
        </div>
        <QuestionCard
          question={cur.q}
          reviewCard={cur.card}
          settings={settings}
          index={idx}
          total={trainingList.length}
          instantExplanation={true}
          showRatingBar={true}
          onSubmitAnswer={handleAnswer}
          onRateReview={handleRate}
          onSelectErrorReason={(r) => updateReason(cur.q.id, r)}
          onPrev={idx > 0 ? () => setIdx((i) => i - 1) : undefined}
          onNext={idx + 1 < trainingList.length ? () => setIdx((i) => i + 1) : undefined}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <AlertTriangle className="w-6 h-6 text-rose-500" />
            错题本与易错点分析
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            答错自动入库，需经 FSRS 稳定复习后才转入“已掌握”，绝不会因偶然答对一次而误删。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={repeatedCount === 0}
            onClick={() => {
              const rep = mistakeEntries.filter((e) => e.card.wrongCount >= 2);
              setTrainingList(rep);
              setIdx(0);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs sm:text-sm font-bold"
          >
            <Flame className="w-4 h-4" /> 一错再错专项 ({repeatedCount})
          </button>
          <button
            disabled={mistakeEntries.length === 0}
            onClick={() => {
              setTrainingList(mistakeEntries);
              setIdx(0);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs sm:text-sm font-bold"
          >
            <Play className="w-4 h-4" /> 重做当前筛选 ({mistakeEntries.length})
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'wrongCount' | 'recent' | 'freq')}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5"
        >
          <option value="wrongCount">按错误次数排序</option>
          <option value="recent">按最近错误时间排序</option>
          <option value="freq">按考频重要程度排序</option>
        </select>

        <select
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value as ErrorReason | 'all')}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5"
        >
          <option value="all">全部错误原因</option>
          {(Object.keys(ERROR_REASON_LABELS) as ErrorReason[]).map((r) => (
            <option key={r} value={r}>{ERROR_REASON_LABELS[r]}</option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={onlyRepeated} onChange={(e) => setOnlyRepeated(e.target.checked)} className="accent-rose-600" />
          仅看“一错再错”（≥2次）
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={showMastered} onChange={(e) => setShowMastered(e.target.checked)} className="accent-emerald-600" />
          包含已掌握错题
        </label>
      </div>

      {/* Mistake List */}
      {mistakeEntries.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <div className="font-bold text-slate-700 dark:text-slate-200">当前筛选下暂无待攻克错题</div>
          <div className="text-xs text-slate-400">去专项练习或历年真题中刷题，答错的题目会自动收录于此。</div>
        </div>
      ) : (
        <div className="space-y-3">
          {mistakeEntries.map(({ q, card }) => (
            <div
              key={q.id}
              className="bg-white dark:bg-slate-900 rounded-xl p-4 border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 font-bold">
                    错 {card.wrongCount} 次
                  </span>
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                    {QUESTION_TYPE_LABELS[q.type]}
                  </span>
                  <span className="text-slate-500">{q.knowledgePoint}</span>
                  {card.masteredMistake && (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700">已稳定掌握</span>
                  )}
                </div>
                <span className="text-slate-400">
                  历史错选：{card.wrongHistory?.join('、') || '-'} · 稳定性 {card.stability.toFixed(1)}天
                </span>
              </div>

              <div className="text-sm font-medium">{q.stem}</div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1">
                  {(Object.keys(ERROR_REASON_LABELS) as ErrorReason[]).map((r) => (
                    <button
                      key={r}
                      onClick={() => updateReason(q.id, r)}
                      className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                        card.errorReason === r
                          ? 'bg-rose-600 text-white font-semibold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-50'
                      }`}
                    >
                      {ERROR_REASON_LABELS[r]}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => {
                    setTrainingList([{ q, card }]);
                    setIdx(0);
                  }}
                  className="text-xs px-3 py-1 rounded-lg bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-900/30 dark:text-sky-300 font-semibold"
                >
                  立即重做
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
