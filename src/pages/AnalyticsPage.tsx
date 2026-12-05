import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, TrendingUp, Award } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import { db, DEFAULT_SETTINGS } from '../db/database';
import { QUESTION_TYPE_LABELS } from '../types/models';

export const AnalyticsPage: React.FC = () => {
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray()) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];
  const attempts = useLiveQuery(() => db.attempts.toArray()) ?? [];
  const cards = useLiveQuery(() => db.review_cards.toArray()) ?? [];

  const [daysWindow, setDaysWindow] = useState<7 | 30>(7);

  // 1. Daily attempts trend (7 or 30 days)
  const dailyTrend = useMemo(() => {
    const map = new Map<string, { date: string; count: number; correct: number }>();
    for (let i = daysWindow - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      map.set(key, { date: key.slice(5), count: 0, correct: 0 });
    }
    attempts.forEach((a) => {
      const key = a.createdAt.slice(0, 10);
      const entry = map.get(key);
      if (entry) {
        entry.count++;
        if (a.isCorrect) entry.correct++;
      }
    });
    return Array.from(map.values());
  }, [attempts, daysWindow]);

  // 2. Future 7-day review burden forecast
  const forecastData = useMemo(() => {
    const days: { date: string; due: number }[] = [];
    const now = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      const count = cards.filter((c) => {
        const dueStr = (settings.reviewEngine === 'fsrs' ? c.due : c.ebbinghausDue).slice(0, 10);
        return i === 0 ? dueStr <= key : dueStr === key;
      }).length;
      days.push({ date: i === 0 ? '今日(含逾期)' : key.slice(5), due: count });
    }
    return days;
  }, [cards, settings.reviewEngine]);

  // 3. Real Exam Frequency Analysis (strictly separating real exam vs mock/supplement)
  const realYearsAll = useMemo(() => {
    const s = new Set<number>();
    questions.forEach((q) => {
      if (q.isRealExam && q.year) s.add(q.year);
    });
    return Array.from(s).sort();
  }, [questions]);

  const kpFrequencyTable = useMemo(() => {
    const cardMap = new Map(cards.map((c) => [c.questionId, c]));
    const subMap = new Map(subjects.map((s) => [s.id, s.name]));
    const map = new Map<
      string,
      {
        kp: string;
        subject: string;
        realCount: number;
        mockCount: number;
        years: Set<number>;
        types: Set<string>;
        wrongSum: number;
        sources: Set<string>;
      }
    >();

    for (const q of questions) {
      const cur = map.get(q.knowledgePoint) ?? {
        kp: q.knowledgePoint,
        subject: subMap.get(q.subjectId) || q.subjectId,
        realCount: 0,
        mockCount: 0,
        years: new Set<number>(),
        types: new Set<string>(),
        wrongSum: 0,
        sources: new Set<string>(),
      };
      if (q.isRealExam) {
        cur.realCount++;
        if (q.year) cur.years.add(q.year);
      } else {
        cur.mockCount++;
      }
      cur.types.add(QUESTION_TYPE_LABELS[q.type]);
      cur.wrongSum += cardMap.get(q.id)?.wrongCount ?? 0;
      cur.sources.add(q.sourceFile);
      map.set(q.knowledgePoint, cur);
    }

    const totalYears = Math.max(1, realYearsAll.length);
    return Array.from(map.values())
      .map((item) => {
        const sortedYears = Array.from(item.years).sort();
        const coverage = Math.round((sortedYears.length / totalYears) * 100);
        const level =
          item.realCount >= settings.freqHighThreshold
            ? '高频'
            : item.realCount >= settings.freqMediumThreshold
            ? '中频'
            : item.realCount > 0
            ? '低频'
            : '无真题数据';
        // Priority combines real-exam frequency + personal wrong count
        const priority = item.realCount * 2 + item.wrongSum * 4;
        return {
          ...item,
          sortedYears,
          coverage,
          level,
          priority,
        };
      })
      .sort((a, b) => b.realCount - a.realCount || b.wrongSum - a.wrongSum);
  }, [questions, cards, subjects, realYearsAll, settings.freqHighThreshold, settings.freqMediumThreshold]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-sky-600" />
          学习统计与历年真题考频分析
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          真题（{realYearsAll.join('、') || '暂无'}年）与补充/模拟题严格分开统计，所有考频结论均可追溯来源文件。
        </p>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-sm flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-sky-600" /> 每日刷题趋势
            </h2>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs">
              <button
                onClick={() => setDaysWindow(7)}
                className={`px-2.5 py-1 rounded-md ${daysWindow === 7 ? 'bg-white dark:bg-slate-700 font-bold' : ''}`}
              >
                近7天
              </button>
              <button
                onClick={() => setDaysWindow(30)}
                className={`px-2.5 py-1 rounded-md ${daysWindow === 30 ? 'bg-white dark:bg-slate-700 font-bold' : ''}`}
              >
                近30天
              </button>
            </div>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyTrend}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="date" fontSize={11} />
                <YAxis fontSize={11} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" name="总答题数" fill="#0284c7" radius={[4, 4, 0, 0]} />
                <Bar dataKey="correct" name="答对数" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-sm">未来 7 天复习负担预测</h2>
            <span className="text-xs text-slate-400">基于当前 {settings.reviewEngine.toUpperCase()} 调度</span>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecastData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="date" fontSize={11} />
                <YAxis fontSize={11} allowDecimals={false} />
                <Tooltip />
                <Area type="monotone" dataKey="due" name="到期卡片数" stroke="#0d9488" fill="#0d9488" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Real Exam Frequency Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-sm flex items-center gap-1.5">
            <Award className="w-4 h-4 text-amber-500" />
            历年真题考点分级与命题趋势（共 {kpFrequencyTable.length} 个知识点）
          </h2>
          <span className="text-xs text-slate-400">
            分级规则：高频 ≥{settings.freqHighThreshold}次真题 · 中频 ≥{settings.freqMediumThreshold}次真题
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-2">知识点</th>
                <th className="py-2.5 px-2">所属科目</th>
                <th className="py-2.5 px-2">真题次数</th>
                <th className="py-2.5 px-2">年份覆盖</th>
                <th className="py-2.5 px-2">出现年份</th>
                <th className="py-2.5 px-2">补充题</th>
                <th className="py-2.5 px-2">个人错次</th>
                <th className="py-2.5 px-2">分级</th>
              </tr>
            </thead>
            <tbody>
              {kpFrequencyTable.slice(0, 25).map((row) => (
                <tr key={row.kp} className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-2 font-semibold">{row.kp}</td>
                  <td className="py-2.5 px-2 text-slate-500">{row.subject}</td>
                  <td className="py-2.5 px-2 font-bold text-sky-600">{row.realCount}</td>
                  <td className="py-2.5 px-2">{row.coverage}%</td>
                  <td className="py-2.5 px-2 text-slate-500">{row.sortedYears.join(', ') || '-'}</td>
                  <td className="py-2.5 px-2 text-slate-400">{row.mockCount}</td>
                  <td className="py-2.5 px-2">
                    <span className={row.wrongSum > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}>
                      {row.wrongSum}
                    </span>
                  </td>
                  <td className="py-2.5 px-2">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        row.level === '高频'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                          : row.level === '中频'
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {row.level}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
