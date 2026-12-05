import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Brain,
  PenTool,
  ClipboardCheck,
  AlertTriangle,
  Database,
  Flame,
  Calendar,
  ArrowRight,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import { db, DEFAULT_SETTINGS } from '../db/database';
import { buildDailyReviewQueue, type DailyQueue } from '../engines/reviewEngine';

export const HomePage: React.FC = () => {
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const plan = useLiveQuery(() => db.study_plans.get('default-plan'));
  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray()) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];
  const attempts = useLiveQuery(() => db.attempts.toArray()) ?? [];
  const cards = useLiveQuery(() => db.review_cards.toArray()) ?? [];

  const [queue, setQueue] = useState<DailyQueue | null>(null);

  useEffect(() => {
    buildDailyReviewQueue(settings).then(setQueue);
  }, [settings, questions.length, cards.length]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayAttempts = attempts.filter((a) => a.createdAt.slice(0, 10) === todayStr);
  const objAttempts = attempts.filter((a) => a.isCorrect !== null);
  const accuracy =
    objAttempts.length > 0
      ? Math.round((objAttempts.filter((a) => a.isCorrect).length / objAttempts.length) * 100)
      : 0;

  // Streak days
  const uniqueDays = Array.from(new Set(attempts.map((a) => a.createdAt.slice(0, 10)))).sort().reverse();
  let streak = 0;
  const cur = new Date();
  for (let d = 0; d < 365; d++) {
    const ds = cur.toISOString().slice(0, 10);
    if (uniqueDays.includes(ds)) {
      streak++;
      cur.setDate(cur.getDate() - 1);
    } else if (d === 0) {
      // Allow today not started yet if yesterday was active
      cur.setDate(cur.getDate() - 1);
    } else {
      break;
    }
  }

  // Countdown days
  const daysLeft = plan?.examDate
    ? Math.max(0, Math.ceil((new Date(plan.examDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : 14;

  const activeMistakes = cards.filter((c) => c.wrongCount > 0 && !c.masteredMistake).length;
  const cardMap = new Map(cards.map((c) => [c.questionId, c]));

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-sky-600 via-sky-700 to-teal-600 text-white p-5 sm:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs bg-white/15 backdrop-blur px-2.5 py-1 rounded-full mb-2">
              <Calendar className="w-3.5 h-3.5" />
              距离目标考试还有 <strong className="text-amber-200 text-sm mx-0.5">{daysLeft}</strong> 天
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              欢迎回来，淮委学习gogogoo！
            </h1>
            <p className="text-sky-100 text-sm mt-1">
              当前复习引擎：{settings.reviewEngine === 'fsrs' ? `FSRS 自适应（目标记忆保持率 ${Math.round(settings.fsrsRetention * 100)}%）` : '艾宾浩斯固定间隔'} · 题库共 {questions.length} 题
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              to="/review"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-sky-700 font-bold text-sm shadow-sm hover:bg-sky-50 transition-colors"
            >
              <Brain className="w-4 h-4" />
              开始今日复习 ({queue?.totalDue ?? 0})
            </Link>
            <Link
              to="/practice"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500/40 hover:bg-sky-500/60 border border-white/25 text-white font-semibold text-sm transition-colors"
            >
              <PenTool className="w-4 h-4" />
              专项刷题
            </Link>
          </div>
        </div>
      </section>

      {/* Core Metric Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>今日待复习</span>
            <Brain className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-bold mt-1.5 text-slate-900 dark:text-white">
            {queue?.totalDue ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            逾期 {queue?.overdue.length ?? 0} · 新题配额 {queue?.newCards.length ?? 0}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>今日刷题 / 连续</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold mt-1.5 text-slate-900 dark:text-white">
            {todayAttempts.length} <span className="text-sm font-normal text-slate-400">题</span>
          </div>
          <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
            已连续坚持 {streak} 天
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>客观题正确率</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold mt-1.5 text-slate-900 dark:text-white">
            {accuracy}%
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            累计作答 {attempts.length} 次
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>待攻克错题</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold mt-1.5 text-slate-900 dark:text-white">
            {activeMistakes}
          </div>
          <div className="text-[11px] text-rose-500 mt-1">
            <Link to="/mistakes" className="hover:underline">前往错题本攻坚 →</Link>
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { to: '/practice?mode=real_exam', title: '历年真题刷题', desc: '2021–2025 淮委真题', icon: BookOpen, color: 'text-teal-600 bg-teal-50 dark:bg-teal-900/30' },
          { to: '/exam', title: '全真模拟考试', desc: '限时组卷·自动评分', icon: ClipboardCheck, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30' },
          { to: '/bank', title: '题库管理与导入', desc: 'Excel / CSV / JSON', icon: Database, color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30' },
          { to: '/mistakes', title: '错题与易错点', desc: '一错再错专项突破', icon: AlertTriangle, color: 'text-rose-600 bg-rose-50 dark:bg-rose-900/30' },
        ].map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="group bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 hover:border-sky-400 dark:hover:border-sky-600 transition-all"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${item.color}`}>
              <item.icon className="w-5 h-5" />
            </div>
            <div className="font-semibold text-sm flex items-center justify-between">
              <span>{item.title}</span>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{item.desc}</div>
          </Link>
        ))}
      </section>

      {/* Subject Mastery Progress */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-base">各科目复习进度</h2>
          <Link to="/analytics" className="text-xs text-sky-600 hover:underline font-medium">
            查看考频趋势与详细统计 →
          </Link>
        </div>
        <div className="space-y-3.5">
          {subjects.map((sub) => {
            const subQs = questions.filter((q) => q.subjectId === sub.id);
            const reviewed = subQs.filter((q) => {
              const c = cardMap.get(q.id);
              return c && c.reps > 0;
            }).length;
            const pct = subQs.length > 0 ? Math.round((reviewed / subQs.length) * 100) : 0;
            return (
              <div key={sub.id}>
                <div className="flex items-center justify-between text-xs sm:text-sm mb-1">
                  <Link to={`/practice?mode=subject&subjectId=${sub.id}`} className="font-medium hover:text-sky-600">
                    {sub.name}
                  </Link>
                  <span className="text-slate-500 dark:text-slate-400">
                    已学 {reviewed} / {subQs.length} 题（{pct}%）
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-teal-500 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
