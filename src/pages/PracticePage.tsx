import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { PenTool, Play, Clock, Grid, Filter } from 'lucide-react';
import { db, DEFAULT_SETTINGS } from '../db/database';
import {
  QUESTION_TYPE_LABELS,
  type ErrorReason,
  type PracticeMode,
  type Question,
  type QuestionType,
  type ReviewCard,
  type ReviewRating,
} from '../types/models';
import {
  createInitialReviewCard,
  recordMistakeFromAttempt,
  recordReviewRating,
} from '../engines/reviewEngine';
import { QuestionCard, type QuestionSubmitPayload } from '../components/QuestionCard';

const MODES: { id: PracticeMode; label: string; desc: string }[] = [
  { id: 'daily_recommend', label: '每日推荐练习', desc: '高频考点 + 错题 + 未做题智能组合' },
  { id: 'real_exam', label: '历年真题练习', desc: '2021–2025 淮河委真题原卷训练' },
  { id: 'high_freq', label: '高频考点专项', desc: '聚焦高命中率核心考点' },
  { id: 'medium_freq', label: '中频考点专项', desc: '巩固常考重点模块' },
  { id: 'low_freq', label: '低频考点专项', desc: '查漏补缺，扩大知识面' },
  { id: 'subject', label: '按科目刷题', desc: '指定某一科目系统突破' },
  { id: 'chapter', label: '按章节刷题', desc: '按章节逐个击破' },
  { id: 'knowledge_point', label: '按知识点刷题', desc: '针对单一知识点集中训练' },
  { id: 'mistake_redo', label: '错题重做', desc: '专攻尚未掌握的历史错题' },
  { id: 'weak_kp', label: '薄弱考点专项', desc: '正确率最低的知识点优先出题' },
  { id: 'unanswered', label: '未做题专项', desc: '只练尚未作答过的新题' },
  { id: 'favorite', label: '收藏题练习', desc: '复习自己标星收藏的重点题' },
  { id: 'random', label: '随机刷题', desc: '全库随机抽题保持题感' },
];

export const PracticePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray()) ?? [];
  const chapters = useLiveQuery(() => db.chapters.orderBy('order').toArray()) ?? [];
  const kps = useLiveQuery(() => db.knowledge_points.toArray()) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];
  const cards = useLiveQuery(() => db.review_cards.toArray()) ?? [];
  const attempts = useLiveQuery(() => db.attempts.toArray()) ?? [];

  const [mode, setMode] = useState<PracticeMode>((searchParams.get('mode') as PracticeMode) || 'daily_recommend');
  const [subjectId, setSubjectId] = useState<string>(searchParams.get('subjectId') || '');
  const [chapterId, setChapterId] = useState<string>('');
  const [kpId, setKpId] = useState<string>('');
  const [yearFilter, setYearFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<QuestionType | 'all'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<number>(0);
  const [limit, setLimit] = useState<number>(20);
  const [instantExp, setInstantExp] = useState<boolean>(settings.instantExplanation);
  const [timed, setTimed] = useState<boolean>(true);

  const [inSession, setInSession] = useState(false);
  const [sessionQs, setSessionQs] = useState<Question[]>([]);
  const [idx, setIdx] = useState(0);
  const [answeredMap, setAnsweredMap] = useState<Record<string, boolean | null>>({});
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [currentCard, setCurrentCard] = useState<ReviewCard | undefined>(undefined);

  useEffect(() => {
    const m = searchParams.get('mode') as PracticeMode | null;
    const s = searchParams.get('subjectId');
    if (m) setMode(m);
    if (s) setSubjectId(s);
  }, [searchParams]);

  useEffect(() => {
    if (!inSession || !timed) return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [inSession, timed]);

  const currentQ = sessionQs[idx];

  useEffect(() => {
    if (!currentQ) return;
    db.review_cards.get(currentQ.id).then((c) => setCurrentCard(c ?? createInitialReviewCard(currentQ.id)));
  }, [currentQ?.id]);

  const filteredPool = useMemo(() => {
    const cardMap = new Map(cards.map((c) => [c.questionId, c]));
    const answeredIds = new Set(attempts.map((a) => a.questionId));

    let pool = [...questions];

    if (mode === 'subject' && subjectId) pool = pool.filter((q) => q.subjectId === subjectId);
    if (mode === 'chapter' && chapterId) pool = pool.filter((q) => q.chapterId === chapterId);
    if (mode === 'knowledge_point' && kpId) pool = pool.filter((q) => q.knowledgePointId === kpId);
    if (mode === 'high_freq') pool = pool.filter((q) => q.frequencyLevel === 'high');
    if (mode === 'medium_freq') pool = pool.filter((q) => q.frequencyLevel === 'medium');
    if (mode === 'low_freq') pool = pool.filter((q) => q.frequencyLevel === 'low');
    if (mode === 'real_exam') {
      pool = pool.filter((q) => q.isRealExam && (!yearFilter || String(q.year) === yearFilter));
    }
    if (mode === 'mistake_redo') {
      pool = pool.filter((q) => {
        const c = cardMap.get(q.id);
        return c && c.wrongCount > 0 && !c.masteredMistake;
      });
    }
    if (mode === 'favorite') pool = pool.filter((q) => q.favorite);
    if (mode === 'unanswered') pool = pool.filter((q) => !answeredIds.has(q.id));
    if (mode === 'weak_kp') {
      const kpWrong = new Map<string, number>();
      cards.forEach((c) => {
        const q = questions.find((x) => x.id === c.questionId);
        if (q && c.wrongCount > 0) kpWrong.set(q.knowledgePointId, (kpWrong.get(q.knowledgePointId) ?? 0) + c.wrongCount);
      });
      pool.sort((a, b) => (kpWrong.get(b.knowledgePointId) ?? 0) - (kpWrong.get(a.knowledgePointId) ?? 0));
    }
    if (mode === 'daily_recommend') {
      pool.sort((a, b) => {
        const score = (q: Question) => {
          const c = cardMap.get(q.id);
          return (c?.wrongCount ?? 0) * 5 + (q.frequencyLevel === 'high' ? 3 : 1) + (answeredIds.has(q.id) ? 0 : 2);
        };
        return score(b) - score(a);
      });
    }

    if (typeFilter !== 'all') pool = pool.filter((q) => q.type === typeFilter);
    if (difficultyFilter > 0) pool = pool.filter((q) => q.difficulty === difficultyFilter);

    return pool;
  }, [questions, cards, attempts, mode, subjectId, chapterId, kpId, yearFilter, typeFilter, difficultyFilter]);

  const startPractice = () => {
    let list = [...filteredPool];
    if (mode === 'random') {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    list = list.slice(0, limit);
    setSessionQs(list);
    setIdx(0);
    setAnsweredMap({});
    setElapsedSec(0);
    setInSession(list.length > 0);
  };

  const handleAnswer = async (payload: QuestionSubmitPayload) => {
    if (!currentQ) return;
    setAnsweredMap((prev) => ({ ...prev, [currentQ.id]: payload.isCorrect }));
    await db.attempts.add({
      attemptUid: `prac-${currentQ.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      questionId: currentQ.id,
      userAnswer: payload.userAnswer,
      isCorrect: payload.isCorrect,
      selfScore: payload.selfScore,
      durationSec: payload.durationSec,
      mode,
      errorReason: payload.errorReason,
      createdAt: new Date().toISOString(),
    });
    if (payload.isCorrect === false) {
      const updated = await recordMistakeFromAttempt(currentQ.id, payload.userAnswer, payload.errorReason);
      setCurrentCard(updated);
    }
  };

  const handleRate = async (rating: ReviewRating) => {
    if (!currentQ) return;
    const updated = await recordReviewRating(currentQ.id, rating, settings);
    setCurrentCard(updated);
  };

  const handleToggleFav = async (q: Question) => {
    await db.questions.update(q.id, { favorite: !q.favorite });
    setSessionQs((prev) => prev.map((x) => (x.id === q.id ? { ...x, favorite: !x.favorite } : x)));
  };

  const handleErrorReason = async (reason: ErrorReason) => {
    if (!currentQ) return;
    await db.review_cards.update(currentQ.id, { errorReason: reason });
  };

  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  if (inSession && currentQ) {
    const doneCount = Object.keys(answeredMap).length;
    const rightCount = Object.values(answeredMap).filter((v) => v === true).length;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-4 py-3 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-bold text-sky-700 dark:text-sky-300">
              {MODES.find((m) => m.id === mode)?.label}
            </span>
            {timed && (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Clock className="w-3.5 h-3.5" /> {fmtTime(elapsedSec)}
              </span>
            )}
            <span className="text-xs text-slate-500">
              已答 {doneCount}/{sessionQs.length} · 正确 {rightCount}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSheetOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 font-medium"
            >
              <Grid className="w-3.5 h-3.5" /> 答题卡
            </button>
            <button
              onClick={() => setInSession(false)}
              className="text-xs px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-900/30 dark:text-rose-300 font-medium"
            >
              结束练习
            </button>
          </div>
        </div>

        {sheetOpen && (
          <div className="bg-white dark:bg-slate-900 rounded-xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 mb-2">点击题号快速跳转：</div>
            <div className="grid grid-cols-8 sm:grid-cols-12 gap-1.5">
              {sessionQs.map((q, i) => {
                const st = answeredMap[q.id];
                const cls =
                  i === idx
                    ? 'bg-sky-600 text-white ring-2 ring-sky-300'
                    : st === true
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                    : st === false
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
                return (
                  <button
                    key={q.id}
                    onClick={() => {
                      setIdx(i);
                      setSheetOpen(false);
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold ${cls}`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <QuestionCard
          question={currentQ}
          reviewCard={currentCard}
          settings={settings}
          index={idx}
          total={sessionQs.length}
          instantExplanation={instantExp}
          showRatingBar={true}
          onSubmitAnswer={handleAnswer}
          onRateReview={handleRate}
          onToggleFavorite={handleToggleFav}
          onSelectErrorReason={handleErrorReason}
          onPrev={idx > 0 ? () => setIdx((i) => i - 1) : undefined}
          onNext={idx + 1 < sessionQs.length ? () => setIdx((i) => i + 1) : undefined}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2">
          <PenTool className="w-6 h-6 text-sky-600" />
          专项刷题与自由组练
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          覆盖全部 13 种练习模式，支持自定义题量、题型、难度、计时与即时解析开关。
        </p>
      </div>

      {/* Mode Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={`text-left p-3.5 rounded-xl border transition-all ${
              mode === m.id
                ? 'border-sky-600 bg-sky-50/80 dark:bg-sky-900/30 ring-1 ring-sky-500/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-sky-300'
            }`}
          >
            <div className="font-semibold text-sm">{m.label}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{m.desc}</div>
          </button>
        ))}
      </div>

      {/* Filters & Launch Panel */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="font-bold text-sm flex items-center gap-1.5">
          <Filter className="w-4 h-4 text-sky-600" />
          练习参数配置
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-sm">
          {mode === 'subject' && (
            <div>
              <label className="block text-xs text-slate-500 mb-1">选择科目</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              >
                <option value="">全部科目</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          )}

          {mode === 'chapter' && (
            <div>
              <label className="block text-xs text-slate-500 mb-1">选择章节</label>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              >
                <option value="">全部章节</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          {mode === 'knowledge_point' && (
            <div>
              <label className="block text-xs text-slate-500 mb-1">选择知识点</label>
              <select
                value={kpId}
                onChange={(e) => setKpId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              >
                <option value="">全部知识点</option>
                {kps.map((k) => (
                  <option key={k.id} value={k.id}>{k.name}</option>
                ))}
              </select>
            </div>
          )}

          {mode === 'real_exam' && (
            <div>
              <label className="block text-xs text-slate-500 mb-1">真题年份</label>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              >
                <option value="">2021–2025 全部年份</option>
                {[2025, 2024, 2023, 2022, 2021].map((y) => (
                  <option key={y} value={String(y)}>{y}年淮委真题</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-500 mb-1">题型筛选</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as QuestionType | 'all')}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            >
              <option value="all">全部题型</option>
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">难度筛选</label>
            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            >
              <option value={0}>全部难度</option>
              {[1, 2, 3, 4, 5].map((d) => (
                <option key={d} value={d}>{d} 星难度</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">本次题量</label>
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            >
              {[10, 20, 30, 50, 100].map((n) => (
                <option key={n} value={n}>{n} 题</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={instantExp} onChange={(e) => setInstantExp(e.target.checked)} className="accent-sky-600" />
              答题后即时显示解析
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} className="accent-sky-600" />
              开启练习计时
            </label>
          </div>

          <button
            disabled={filteredPool.length === 0}
            onClick={startPractice}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-sm font-bold shadow-sm transition-colors"
          >
            <Play className="w-4 h-4" />
            开始练习（匹配 {filteredPool.length} 题）
          </button>
        </div>
      </div>
    </div>
  );
};
