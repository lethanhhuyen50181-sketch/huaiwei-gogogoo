import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, Plus, Trash2, CheckCircle2, Circle, Sparkles } from 'lucide-react';
import { createDefaultStudyPlan, db } from '../db/database';

export const PlanPage: React.FC = () => {
  const plan = useLiveQuery(() => db.study_plans.get('default-plan')) ?? createDefaultStudyPlan();
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];
  const cards = useLiveQuery(() => db.review_cards.toArray()) ?? [];

  const [newTask, setNewTask] = useState('');

  const daysLeft = Math.max(
    1,
    Math.ceil((new Date(plan.examDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  );
  const unlearned = Math.max(0, questions.length - cards.filter((c) => c.reps > 0).length);
  const suggestedDailyNew = Math.min(60, Math.max(10, Math.ceil(unlearned / Math.max(1, daysLeft - 2))));
  const activeMistakes = cards.filter((c) => c.wrongCount > 0 && !c.masteredMistake).length;

  const updatePlan = async (patch: Partial<typeof plan>) => {
    await db.study_plans.put({ ...plan, ...patch, updatedAt: new Date().toISOString() });
  };

  const addTask = async () => {
    if (!newTask.trim()) return;
    await updatePlan({
      customTasks: [
        ...plan.customTasks,
        { id: `t-${Date.now()}`, title: newTask.trim(), done: false },
      ],
    });
    setNewTask('');
  };

  const toggleTask = async (id: string) => {
    await updatePlan({
      customTasks: plan.customTasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    });
  };

  const deleteTask = async (id: string) => {
    await updatePlan({
      customTasks: plan.customTasks.filter((t) => t.id !== id),
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2">
          <CalendarDays className="w-6 h-6 text-sky-600" />
          个性化备考计划与倒计时
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          结合剩余备考天数、未学题量与错题数自动推荐节奏，支持随时手动修改。
        </p>
      </div>

      {/* Auto Recommendation Banner */}
      <div className="bg-gradient-to-r from-sky-50 to-teal-50 dark:from-sky-950/50 dark:to-teal-950/40 rounded-2xl p-5 border border-sky-200 dark:border-sky-800 space-y-2">
        <div className="font-bold text-sm text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4" /> 系统智能排程建议（距考试 {daysLeft} 天）
        </div>
        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          当前题库还有 <strong>{unlearned} 题</strong>未首轮学完、<strong>{activeMistakes} 道</strong>待攻克错题。
          为留出考前 2 天全真模考缓冲期，建议每日学习 <strong>{suggestedDailyNew} 道新题</strong> + 优先清空当日 FSRS 到期复习队列，并重点主攻<strong>《水文条例》、淮委院情、水利核心法规、公文写作与案例分析</strong>。
        </p>
        <button
          onClick={() => updatePlan({ dailyNewTarget: suggestedDailyNew })}
          className="text-xs px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold"
        >
          一键采纳每日 {suggestedDailyNew} 题新题目标
        </button>
      </div>

      {/* Plan Settings */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div>
          <label className="block text-slate-500 mb-1">目标考试日期</label>
          <input
            type="date"
            value={plan.examDate}
            onChange={(e) => updatePlan({ examDate: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-slate-500 mb-1">每日可用学习时长（分钟）</label>
          <input
            type="number"
            min={30}
            max={600}
            value={plan.dailyMinutes}
            onChange={(e) => updatePlan({ dailyMinutes: Number(e.target.value) })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-slate-500 mb-1">每日新题目标（题）</label>
          <input
            type="number"
            min={5}
            max={150}
            value={plan.dailyNewTarget}
            onChange={(e) => updatePlan({ dailyNewTarget: Number(e.target.value) })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* Custom Checklist */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="font-bold text-sm">备考任务清单（支持手动增删勾选）</h2>
        <div className="flex gap-2">
          <input
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addTask()}
            placeholder="输入新的备考任务，例如：完成2024年真题案例分析手写..."
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm"
          />
          <button
            onClick={addTask}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> 添加
          </button>
        </div>

        <div className="space-y-2 pt-1">
          {plan.customTasks.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60"
            >
              <button
                onClick={() => toggleTask(t.id)}
                className="flex items-center gap-2.5 text-left flex-1 text-sm"
              >
                {t.done ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <Circle className="w-5 h-5 text-slate-400 shrink-0" />
                )}
                <span className={t.done ? 'line-through text-slate-400' : ''}>{t.title}</span>
              </button>
              <button onClick={() => deleteTask(t.id)} className="p-1.5 text-slate-400 hover:text-rose-500">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
