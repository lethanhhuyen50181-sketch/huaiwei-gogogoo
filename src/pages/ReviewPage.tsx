import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Brain, AlertTriangle, Sparkles, CheckCircle2, Layers, RefreshCw } from 'lucide-react';
import { db, DEFAULT_SETTINGS } from '../db/database';
import {
  buildDailyReviewQueue,
  createInitialReviewCard,
  estimateRetentionBurden,
  recordMistakeFromAttempt,
  recordReviewRating,
  type DailyQueue,
} from '../engines/reviewEngine';
import type { ErrorReason, Question, ReviewCard, ReviewRating } from '../types/models';
import { QuestionCard, type QuestionSubmitPayload } from '../components/QuestionCard';

type QueueTab = 'due' | 'new' | 'mistakes';

export const ReviewPage: React.FC = () => {
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const totalCards = useLiveQuery(() => db.review_cards.count()) ?? 0;

  const [queue, setQueue] = useState<DailyQueue | null>(null);
  const [activeTab, setActiveTab] = useState<QueueTab>('due');
  const [sessionList, setSessionList] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [currentCard, setCurrentCard] = useState<ReviewCard | undefined>(undefined);
  const [inSession, setInSession] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);

  const loadQueue = async () => {
    const q = await buildDailyReviewQueue(settings);
    setQueue(q);
  };

  useEffect(() => {
    loadQueue();
  }, [settings.reviewEngine, settings.fsrsRetention, settings.dailyMaxNew, settings.dailyMaxReview]);

  const currentQuestion = sessionList[currentIdx];

  useEffect(() => {
    if (!currentQuestion) {
      setCurrentCard(undefined);
      return;
    }
    db.review_cards.get(currentQuestion.id).then((c) => {
      setCurrentCard(c ?? createInitialReviewCard(currentQuestion.id));
    });
  }, [currentQuestion?.id]);

  const startSession = (tab: QueueTab, batchLimit?: number) => {
    if (!queue) return;
    setActiveTab(tab);
    let list: Question[] = [];
    if (tab === 'due') {
      list = [...queue.overdue, ...queue.dueToday];
    } else if (tab === 'new') {
      list = [...queue.newCards];
    } else {
      list = [...queue.highFreqMistakes];
    }
    if (batchLimit) list = list.slice(0, batchLimit);
    setSessionList(list);
    setCurrentIdx(0);
    setCompletedCount(0);
    setInSession(list.length > 0);
  };

  const switchEngine = async (engine: 'fsrs' | 'ebbinghaus') => {
    await db.user_settings.put({ ...settings, reviewEngine: engine, updatedAt: new Date().toISOString() });
  };

  const handleAnswerSubmit = async (payload: QuestionSubmitPayload) => {
    if (!currentQuestion) return;
    await db.attempts.add({
      attemptUid: `rev-${currentQuestion.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      questionId: currentQuestion.id,
      userAnswer: payload.userAnswer,
      isCorrect: payload.isCorrect,
      selfScore: payload.selfScore,
      durationSec: payload.durationSec,
      mode: settings.reviewEngine === 'fsrs' ? 'review_fsrs' : 'review_ebbinghaus',
      errorReason: payload.errorReason,
      createdAt: new Date().toISOString(),
    });
    if (payload.isCorrect === false) {
      const updated = await recordMistakeFromAttempt(currentQuestion.id, payload.userAnswer, payload.errorReason);
      setCurrentCard(updated);
    }
  };

  const handleRate = async (rating: ReviewRating) => {
    if (!currentQuestion) return;
    const updated = await recordReviewRating(currentQuestion.id, rating, settings);
    setCurrentCard(updated);
    setCompletedCount((c) => c + 1);
    setTimeout(() => {
      if (currentIdx + 1 < sessionList.length) {
        setCurrentIdx((i) => i + 1);
      } else {
        setInSession(false);
        loadQueue();
      }
    }, 350);
  };

  const handleToggleFav = async (q: Question) => {
    await db.questions.update(q.id, { favorite: !q.favorite });
    setSessionList((prev) => prev.map((x) => (x.id === q.id ? { ...x, favorite: !x.favorite } : x)));
  };

  const handleErrorReason = async (reason: ErrorReason) => {
    if (!currentQuestion) return;
    await db.review_cards.update(currentQuestion.id, { errorReason: reason });
  };

  const burden = estimateRetentionBurden(settings.fsrsRetention, totalCards);

  if (inSession && currentQuestion) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-4 py-3 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm">
            <Brain className="w-4 h-4 text-sky-600" />
            <span className="font-bold">
              {activeTab === 'due' ? '到期复习队列' : activeTab === 'new' ? '今日新题学习' : '高频错题强化'}
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              状态：{currentCard?.state ?? 'New'} · 稳定性 {currentCard?.stability?.toFixed(1) ?? '0.0'}天 · 遗忘 {currentCard?.lapses ?? 0}次
            </span>
          </div>
          <button
            onClick={() => {
              setInSession(false);
              loadQueue();
            }}
            className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 font-medium"
          >
            退出队列（已完成 {completedCount} 题）
          </button>
        </div>

        <QuestionCard
          question={currentQuestion}
          reviewCard={currentCard}
          settings={settings}
          index={currentIdx}
          total={sessionList.length}
          instantExplanation={true}
          showRatingBar={true}
          onSubmitAnswer={handleAnswerSubmit}
          onRateReview={handleRate}
          onToggleFavorite={handleToggleFav}
          onSelectErrorReason={handleErrorReason}
          onPrev={currentIdx > 0 ? () => setCurrentIdx((i) => i - 1) : undefined}
          onNext={currentIdx + 1 < sessionList.length ? () => setCurrentIdx((i) => i + 1) : undefined}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Brain className="w-6 h-6 text-sky-600" />
            智能间隔重复复习中心
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            默认优先完成到期复习，再学习新题；客观题与主观回忆熟练度分离记录。
          </p>
        </div>

        {/* Engine Switcher */}
        <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1 text-xs font-semibold">
          <button
            onClick={() => switchEngine('fsrs')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              settings.reviewEngine === 'fsrs'
                ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            FSRS 自适应算法
          </button>
          <button
            onClick={() => switchEngine('ebbinghaus')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              settings.reviewEngine === 'ebbinghaus'
                ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            固定间隔（艾宾浩斯）
          </button>
        </div>
      </div>

      {/* Overdue Overflow Batch Clean Banner */}
      {queue?.overdueOverflow && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <strong>检测到逾期任务较多（{queue.overdue.length} 题）：</strong>
              系统已按“高错误次数 + 高频考点”优先排序，建议分批清理（每批 20 题），避免任务堆积导致放弃。
            </div>
          </div>
          <button
            onClick={() => startSession('due', 20)}
            className="shrink-0 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
          >
            先清理 20 题优先批次
          </button>
        </div>
      )}

      {/* 3 Daily Queue Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border-2 border-sky-500/50 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                优先级 1 · 必做
              </span>
              <RefreshCw className="w-4 h-4 text-sky-600" />
            </div>
            <h2 className="text-lg font-bold mt-3">当日到期 + 已逾期</h2>
            <div className="text-3xl font-extrabold text-sky-600 dark:text-sky-400 my-2">
              {(queue?.overdue.length ?? 0) + (queue?.dueToday.length ?? 0)}
              <span className="text-sm font-normal text-slate-400 ml-1">题</span>
            </div>
            <p className="text-xs text-slate-500">
              已逾期 {queue?.overdue.length ?? 0} 题 · 今日到期 {queue?.dueToday.length ?? 0} 题（上限 {settings.dailyMaxReview} 题/日）
            </p>
          </div>
          <button
            disabled={!queue || queue.overdue.length + queue.dueToday.length === 0}
            onClick={() => startSession('due')}
            className="mt-4 w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-sm font-bold transition-colors"
          >
            {queue && queue.overdue.length + queue.dueToday.length > 0 ? '开始到期复习' : '今日到期已清空'}
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-700 dark:bg-teal-900/50 dark:text-teal-300">
                优先级 2 · 扩充
              </span>
              <Sparkles className="w-4 h-4 text-teal-600" />
            </div>
            <h2 className="text-lg font-bold mt-3">新题学习任务</h2>
            <div className="text-3xl font-extrabold text-teal-600 dark:text-teal-400 my-2">
              {queue?.newCards.length ?? 0}
              <span className="text-sm font-normal text-slate-400 ml-1">题</span>
            </div>
            <p className="text-xs text-slate-500">
              优先推送高频考点与历年真题新卡（每日上限 {settings.dailyMaxNew} 题）
            </p>
          </div>
          <button
            disabled={!queue || queue.newCards.length === 0}
            onClick={() => startSession('new')}
            className="mt-4 w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-sm font-bold transition-colors"
          >
            学习新题卡片
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300">
                优先级 3 · 攻坚
              </span>
              <Layers className="w-4 h-4 text-rose-600" />
            </div>
            <h2 className="text-lg font-bold mt-3">高频错题强化</h2>
            <div className="text-3xl font-extrabold text-rose-600 dark:text-rose-400 my-2">
              {queue?.highFreqMistakes.length ?? 0}
              <span className="text-sm font-normal text-slate-400 ml-1">题</span>
            </div>
            <p className="text-xs text-slate-500">
              仅筛选尚未达到稳定掌握标准的错题，防止遗忘反弹
            </p>
          </div>
          <button
            disabled={!queue || queue.highFreqMistakes.length === 0}
            onClick={() => startSession('mistakes')}
            className="mt-4 w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-sm font-bold transition-colors"
          >
            强化错题记忆
          </button>
        </div>
      </div>

      {/* Retention & Workload Panel */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-sky-600" />
            算法参数与每日复习负担预估
          </h3>
          <span className="text-xs text-slate-500">
            {settings.reviewEngine === 'fsrs'
              ? `当前目标记忆保持率：${Math.round(settings.fsrsRetention * 100)}%（${burden.label}）`
              : `当前固定间隔节点：${settings.ebbinghausIntervals.join('天 → ')}天`}
          </span>
        </div>

        {settings.reviewEngine === 'fsrs' && (
          <div className="space-y-2">
            <input
              type="range"
              min={75}
              max={96}
              value={Math.round(settings.fsrsRetention * 100)}
              onChange={async (e) => {
                const v = Number(e.target.value) / 100;
                await db.user_settings.put({ ...settings, fsrsRetention: v, updatedAt: new Date().toISOString() });
              }}
              className="w-full accent-sky-600"
            />
            <div className="flex justify-between text-xs text-slate-500">
              <span>75%（轻松）</span>
              <span>预计日均复习负担：约 <strong className="text-sky-600">{burden.dailyReviews} 题/天</strong></span>
              <span>96%（极限保分）</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
