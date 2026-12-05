import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ClipboardCheck,
  Clock,
  Play,
  Send,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  History,
} from 'lucide-react';
import { db, DEFAULT_SETTINGS } from '../db/database';
import {
  OBJECTIVE_TYPES,
  QUESTION_TYPE_LABELS,
  type Exam,
  type ExamAnswer,
  type Question,
} from '../types/models';
import { gradeObjectiveAnswer, recordMistakeFromAttempt } from '../engines/reviewEngine';
import { MathText } from '../components/MathText';

export const ExamPage: React.FC = () => {
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray()) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];
  const exams = useLiveQuery(() => db.exams.orderBy('startedAt').reverse().toArray()) ?? [];

  // Exam generator config
  const [title, setTitle] = useState('淮河委招聘全真模拟卷');
  const [durationMin, setDurationMin] = useState(90);
  const [singleCount, setSingleCount] = useState(20);
  const [multiCount, setMultiCount] = useState(8);
  const [judgeCount, setJudgeCount] = useState(8);
  const [subjCount, setSubjCount] = useState(2);
  const [onlyReal, setOnlyReal] = useState(true);
  const [allowEarly, setAllowEarly] = useState(true);
  const [partialCredit, setPartialCredit] = useState(settings.multiPartialCredit);

  // Active exam state
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [viewingReportId, setViewingReportId] = useState<string | null>(null);
  const [qIdx, setQIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);

  const activeExam = useLiveQuery(() => (activeExamId ? db.exams.get(activeExamId) : undefined), [activeExamId]);
  const activeAnswers =
    useLiveQuery(() => (activeExamId ? db.exam_answers.where('examId').equals(activeExamId).toArray() : []), [
      activeExamId,
    ]) ?? [];

  const reportExam = useLiveQuery(() => (viewingReportId ? db.exams.get(viewingReportId) : undefined), [viewingReportId]);
  const reportAnswers =
    useLiveQuery(() => (viewingReportId ? db.exam_answers.where('examId').equals(viewingReportId).toArray() : []), [
      viewingReportId,
    ]) ?? [];

  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const subMap = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);

  // Restore any in-progress exam automatically on page refresh
  useEffect(() => {
    if (!activeExamId && !viewingReportId) {
      const ongoing = exams.find((e) => e.status === 'in_progress');
      if (ongoing) {
        const elapsed = Math.floor((Date.now() - new Date(ongoing.startedAt).getTime()) / 1000);
        const rem = Math.max(0, ongoing.durationMinutes * 60 - elapsed);
        setActiveExamId(ongoing.id);
        setRemainingSec(rem);
      }
    }
  }, [exams.length]);

  // Countdown timer with auto-submit
  useEffect(() => {
    if (!activeExam || activeExam.status !== 'in_progress') return;
    const t = setInterval(() => {
      setRemainingSec((s) => {
        if (s <= 1) {
          clearInterval(t);
          handleSubmitExam(activeExam);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [activeExam?.id, activeExam?.status]);

  const pickRandom = (arr: Question[], count: number) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, count);
  };

  const createExam = async () => {
    const pool = onlyReal ? questions.filter((q) => q.isRealExam) : questions;
    const picked = [
      ...pickRandom(pool.filter((q) => q.type === 'single'), singleCount),
      ...pickRandom(pool.filter((q) => q.type === 'multiple'), multiCount),
      ...pickRandom(pool.filter((q) => q.type === 'judge'), judgeCount),
      ...pickRandom(pool.filter((q) => !OBJECTIVE_TYPES.includes(q.type)), subjCount),
    ];
    if (picked.length === 0) {
      alert('当前筛选条件下没有可用题目');
      return;
    }

    const maxScore = picked.reduce((acc, q) => {
      if (q.type === 'single' || q.type === 'judge') return acc + 1;
      if (q.type === 'multiple') return acc + 2;
      if (q.type === 'essay') return acc + 15;
      if (q.type === 'case') return acc + 25;
      return acc + 10;
    }, 0);

    const examId = `exam-${Date.now()}`;
    const newExam: Exam = {
      id: examId,
      title: `${title} (${new Date().toLocaleDateString()})`,
      subjectIds: [],
      questionIds: picked.map((q) => q.id),
      durationMinutes: durationMin,
      allowEarlySubmit: allowEarly,
      multiPartialCredit: partialCredit,
      onlyRealExam: onlyReal,
      status: 'in_progress',
      startedAt: new Date().toISOString(),
      totalScore: 0,
      maxScore,
      objectiveScore: 0,
      subjectiveScore: 0,
      timeSpentSec: 0,
    };
    await db.exams.put(newExam);
    setActiveExamId(examId);
    setViewingReportId(null);
    setQIdx(0);
    setRemainingSec(durationMin * 60);
  };

  const saveExamAnswer = async (exam: Exam, q: Question, val: string | string[]) => {
    const existing = await db.exam_answers
      .where('[examId+questionId]')
      .equals([exam.id, q.id])
      .first();
    const maxScore =
      q.type === 'single' || q.type === 'judge' ? 1 : q.type === 'multiple' ? 2 : q.type === 'essay' ? 15 : q.type === 'case' ? 25 : 10;
    const record: ExamAnswer = {
      id: existing?.id,
      examId: exam.id,
      questionId: q.id,
      userAnswer: val,
      isCorrect: null,
      score: 0,
      maxScore,
      updatedAt: new Date().toISOString(),
    };
    await db.exam_answers.put(record);
  };

  const handleSubmitExam = async (exam: Exam) => {
    const ansList = await db.exam_answers.where('examId').equals(exam.id).toArray();
    const ansMap = new Map(ansList.map((a) => [a.questionId, a]));

    let objScore = 0;
    let subjScore = 0;

    await db.transaction('rw', [db.exams, db.exam_answers], async () => {
      for (const qId of exam.questionIds) {
        const q = qMap.get(qId);
        if (!q) continue;
        const maxScore =
          q.type === 'single' || q.type === 'judge' ? 1 : q.type === 'multiple' ? 2 : q.type === 'essay' ? 15 : q.type === 'case' ? 25 : 10;
        const existing = ansMap.get(qId);
        const userVal = existing?.userAnswer ?? (q.type === 'multiple' ? [] : '');

        if (OBJECTIVE_TYPES.includes(q.type)) {
          const graded = gradeObjectiveAnswer(q, userVal, exam.multiPartialCredit, maxScore);
          objScore += graded.score;
          await db.exam_answers.put({
            id: existing?.id,
            examId: exam.id,
            questionId: qId,
            userAnswer: userVal,
            isCorrect: graded.isCorrect,
            score: graded.score,
            maxScore,
            updatedAt: new Date().toISOString(),
          });
        } else {
          // Subjective stays ungraded (0 until user self-evaluates in report; never faked as objective score)
          await db.exam_answers.put({
            id: existing?.id,
            examId: exam.id,
            questionId: qId,
            userAnswer: userVal,
            isCorrect: null,
            score: existing?.score ?? 0,
            maxScore,
            selfGraded: existing?.selfGraded ?? false,
            updatedAt: new Date().toISOString(),
          });
          subjScore += existing?.score ?? 0;
        }
      }

      const spent = Math.max(1, Math.floor((Date.now() - new Date(exam.startedAt).getTime()) / 1000));
      await db.exams.update(exam.id, {
        status: 'submitted',
        submittedAt: new Date().toISOString(),
        objectiveScore: Number(objScore.toFixed(2)),
        subjectiveScore: Number(subjScore.toFixed(2)),
        totalScore: Number((objScore + subjScore).toFixed(2)),
        timeSpentSec: spent,
      });
    });

    setActiveExamId(null);
    setViewingReportId(exam.id);
  };

  const updateSubjectiveSelfScore = async (exam: Exam, ans: ExamAnswer, score: number) => {
    const clamped = Math.max(0, Math.min(ans.maxScore, score));
    await db.exam_answers.update(ans.id!, {
      score: clamped,
      selfGraded: true,
      isCorrect: clamped >= ans.maxScore * 0.6,
    });
    const all = await db.exam_answers.where('examId').equals(exam.id).toArray();
    const subjSum = all
      .filter((a) => !OBJECTIVE_TYPES.includes(qMap.get(a.questionId)?.type || 'single'))
      .reduce((s, a) => s + a.score, 0);
    await db.exams.update(exam.id, {
      subjectiveScore: Number(subjSum.toFixed(2)),
      totalScore: Number((exam.objectiveScore + subjSum).toFixed(2)),
    });
  };

  const fmtSec = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  // 1. Active Exam View
  if (activeExam && activeExam.status === 'in_progress') {
    const ansMap = new Map(activeAnswers.map((a) => [a.questionId, a]));
    const curQId = activeExam.questionIds[qIdx];
    const curQ = qMap.get(curQId);
    const curAns = ansMap.get(curQId)?.userAnswer;
    const answeredCount = activeAnswers.filter((a) =>
      Array.isArray(a.userAnswer) ? a.userAnswer.length > 0 : String(a.userAnswer || '').trim().length > 0
    ).length;

    return (
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-bold text-sm">{activeExam.title}</div>
            <div className="text-xs text-slate-500">
              已答 {answeredCount}/{activeExam.questionIds.length} · 模拟考记录与 FSRS 隔离，进度自动保存
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 font-mono font-bold text-sm">
              <Clock className="w-4 h-4" /> {fmtSec(remainingSec)}
            </span>
            <button
              disabled={!activeExam.allowEarlySubmit && remainingSec > 0}
              onClick={() => {
                if (window.confirm(`当前已答 ${answeredCount}/${activeExam.questionIds.length} 题，确定交卷吗？`)) {
                  handleSubmitExam(activeExam);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-bold"
            >
              <Send className="w-3.5 h-3.5" /> 交卷评分
            </button>
          </div>
        </div>

        {/* Question Card */}
        {curQ && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-sky-600">第 {qIdx + 1} / {activeExam.questionIds.length} 题</span>
              <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                {QUESTION_TYPE_LABELS[curQ.type]}
              </span>
            </div>
            <MathText text={curQ.stem} className="question-stem font-medium" />

            {OBJECTIVE_TYPES.includes(curQ.type) ? (
              <div className="space-y-2">
                {curQ.options.map((opt) => {
                  const chosen = Array.isArray(curAns) ? curAns.includes(opt.key) : curAns === opt.key;
                  return (
                    <button
                      key={opt.key}
                      onClick={() => {
                        if (curQ.type === 'multiple') {
                          const prev = Array.isArray(curAns) ? curAns : [];
                          const next = prev.includes(opt.key) ? prev.filter((k) => k !== opt.key) : [...prev, opt.key].sort();
                          saveExamAnswer(activeExam, curQ, next);
                        } else {
                          saveExamAnswer(activeExam, curQ, opt.key);
                        }
                      }}
                      className={`w-full text-left px-4 py-3 rounded-xl border flex items-start gap-3 transition-colors ${
                        chosen
                          ? 'border-sky-600 bg-sky-50 dark:bg-sky-900/30'
                          : 'border-slate-200 dark:border-slate-700 hover:border-sky-400'
                      }`}
                    >
                      <span className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${chosen ? 'bg-sky-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                        {opt.key}
                      </span>
                      <span className="text-sm"><MathText text={opt.text} /></span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <textarea
                rows={6}
                value={typeof curAns === 'string' ? curAns : ''}
                onChange={(e) => saveExamAnswer(activeExam, curQ, e.target.value)}
                placeholder="请输入主观题作答内容（实时自动保存）..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm"
              />
            )}

            <div className="flex justify-between pt-2">
              <button
                disabled={qIdx === 0}
                onClick={() => setQIdx((i) => i - 1)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-medium disabled:opacity-40"
              >
                上一题
              </button>
              <button
                disabled={qIdx + 1 >= activeExam.questionIds.length}
                onClick={() => setQIdx((i) => i + 1)}
                className="px-4 py-2 rounded-xl bg-sky-600 text-white text-sm font-medium disabled:opacity-40"
              >
                下一题
              </button>
            </div>
          </div>
        )}

        {/* Answer Sheet */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 mb-2">答题卡（蓝色为已答）：</div>
          <div className="grid grid-cols-8 sm:grid-cols-12 gap-1.5">
            {activeExam.questionIds.map((id, i) => {
              const a = ansMap.get(id)?.userAnswer;
              const filled = Array.isArray(a) ? a.length > 0 : String(a || '').trim().length > 0;
              return (
                <button
                  key={id}
                  onClick={() => setQIdx(i)}
                  className={`h-8 rounded-lg text-xs font-semibold ${
                    i === qIdx
                      ? 'bg-sky-700 text-white ring-2 ring-sky-300'
                      : filled
                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                  }`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 2. Exam Report View
  if (reportExam) {
    const objAns = reportAnswers.filter((a) => OBJECTIVE_TYPES.includes(qMap.get(a.questionId)?.type || 'single'));
    const subjAns = reportAnswers.filter((a) => !OBJECTIVE_TYPES.includes(qMap.get(a.questionId)?.type || 'single'));
    const objAcc = objAns.length > 0 ? Math.round((objAns.filter((a) => a.isCorrect).length / objAns.length) * 100) : 0;

    // Subject weakness breakdown
    const subStats = new Map<string, { right: number; total: number }>();
    objAns.forEach((a) => {
      const q = qMap.get(a.questionId);
      if (!q) return;
      const prev = subStats.get(q.subjectId) ?? { right: 0, total: 0 };
      prev.total++;
      if (a.isCorrect) prev.right++;
      subStats.set(q.subjectId, prev);
    });

    const wrongObj = objAns.filter((a) => !a.isCorrect);

    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">成绩分析报告：{reportExam.title}</h1>
          <button
            onClick={() => setViewingReportId(null)}
            className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
          >
            返回模考列表
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">当前总分</div>
            <div className="text-2xl font-extrabold text-sky-600 mt-1">
              {reportExam.totalScore} <span className="text-xs font-normal text-slate-400">/ {reportExam.maxScore}</span>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">客观题得分 / 正确率</div>
            <div className="text-2xl font-extrabold text-emerald-600 mt-1">
              {reportExam.objectiveScore}分 <span className="text-xs font-normal">({objAcc}%)</span>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">主观题自评得分</div>
            <div className="text-2xl font-extrabold text-indigo-600 mt-1">{reportExam.subjectiveScore}分</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">答题用时</div>
            <div className="text-2xl font-extrabold mt-1">{fmtSec(reportExam.timeSpentSec)}</div>
          </div>
        </div>

        {/* Weakness by Subject */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm">各科目薄弱情况分析</h2>
            {wrongObj.length > 0 && (
              <button
                onClick={async () => {
                  for (const w of wrongObj) {
                    await recordMistakeFromAttempt(w.questionId, w.userAnswer);
                  }
                  alert(`已将本次模考的 ${wrongObj.length} 道错题加入错题本与复习队列！`);
                }}
                className="text-xs px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold"
              >
                一键将 {wrongObj.length} 道模考错题加入错题本
              </button>
            )}
          </div>
          {Array.from(subStats.entries()).map(([sid, st]) => {
            const p = Math.round((st.right / st.total) * 100);
            return (
              <div key={sid} className="text-xs flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span>{subMap.get(sid) || sid}</span>
                <span className={p < 60 ? 'text-rose-600 font-bold' : 'text-emerald-600 font-semibold'}>
                  对 {st.right}/{st.total} 题（{p}%）
                </span>
              </div>
            );
          })}
        </div>

        {/* Subjective Self-Evaluation */}
        {subjAns.length > 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-bold text-sm">主观题人工自评（不伪装为客观自动分）</h2>
            {subjAns.map((a) => {
              const q = qMap.get(a.questionId);
              if (!q) return null;
              return (
                <div key={a.questionId} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2.5 text-xs">
                  <div className="font-bold text-sm">{q.stem.slice(0, 120)}...</div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <strong>你的作答：</strong> {String(a.userAnswer || '（未作答）')}
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-900/20">
                    <strong>参考答案：</strong>
                    <MathText text={Array.isArray(q.answer) ? q.answer.join('、') : q.answer} />
                  </div>
                  <div className="flex items-center gap-2">
                    <span>人工自评打分（满分 {a.maxScore} 分）：</span>
                    <input
                      type="number"
                      min={0}
                      max={a.maxScore}
                      value={a.score}
                      onChange={(e) => updateSubjectiveSelfScore(reportExam, a, Number(e.target.value))}
                      className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-bold"
                    />
                    <span className="text-slate-400">分</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Wrong Objective Review */}
        {wrongObj.length > 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="font-bold text-sm flex items-center gap-1.5 text-rose-600">
              <AlertTriangle className="w-4 h-4" /> 客观错题解析（{wrongObj.length} 题）
            </h2>
            {wrongObj.map((a) => {
              const q = qMap.get(a.questionId);
              if (!q) return null;
              return (
                <div key={a.questionId} className="p-3.5 rounded-xl bg-rose-50/40 dark:bg-rose-900/10 border border-rose-200/70 dark:border-rose-900/40 text-xs space-y-1">
                  <div className="font-semibold text-sm">{q.stem}</div>
                  <div className="flex gap-4">
                    <span className="text-rose-600 inline-flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5" /> 你的选择：{Array.isArray(a.userAnswer) ? a.userAnswer.join('') || '未答' : a.userAnswer || '未答'}
                    </span>
                    <span className="text-emerald-700 inline-flex items-center gap-1 font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> 正确答案：{Array.isArray(q.answer) ? q.answer.join('') : q.answer}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">解析：{q.explanation}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // 3. Exam Builder & History
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2">
          <ClipboardCheck className="w-6 h-6 text-sky-600" />
          全真模拟考试中心
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          模拟考试数据与 FSRS 记忆卡片严格隔离，避免猜题污染算法；支持断网续考与交卷多维成绩分析。
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <h2 className="font-bold text-sm">创建新模拟试卷</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block text-slate-500 mb-1">试卷名称</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">考试时长（分钟）</label>
            <input
              type="number"
              min={10}
              max={180}
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">单选题数（1分/题）</label>
            <input type="number" min={0} max={50} value={singleCount} onChange={(e) => setSingleCount(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">多选题数（2分/题）</label>
            <input type="number" min={0} max={30} value={multiCount} onChange={(e) => setMultiCount(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">判断题数（1分/题）</label>
            <input type="number" min={0} max={30} value={judgeCount} onChange={(e) => setJudgeCount(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">主观题数（公文/案例等）</label>
            <input type="number" min={0} max={10} value={subjCount} onChange={(e) => setSubjCount(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={onlyReal} onChange={(e) => setOnlyReal(e.target.checked)} className="accent-sky-600" />
              优先抽取历年真题
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={allowEarly} onChange={(e) => setAllowEarly(e.target.checked)} className="accent-sky-600" />
              允许提前交卷
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={partialCredit} onChange={(e) => setPartialCredit(e.target.checked)} className="accent-sky-600" />
              多选少选部分得分（不勾选则按淮委严格0分）
            </label>
          </div>
          <button
            onClick={createExam}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold shadow-sm"
          >
            <Play className="w-4 h-4" /> 生成试卷并开考
          </button>
        </div>
      </div>

      {/* Exam History */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="font-bold text-sm flex items-center gap-1.5">
          <History className="w-4 h-4 text-sky-600" /> 历史模拟考试记录（{exams.length} 场）
        </h2>
        {exams.length === 0 ? (
          <div className="text-xs text-slate-400 py-4 text-center">暂无模考记录，点击上方按钮开始你的第一场全真模拟！</div>
        ) : (
          <div className="space-y-2">
            {exams.map((ex) => (
              <div key={ex.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-sm">{ex.title}</div>
                  <div className="text-slate-500 mt-0.5">
                    {new Date(ex.startedAt).toLocaleString()} · 共 {ex.questionIds.length} 题 · 用时 {fmtSec(ex.timeSpentSec)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-sky-600 text-sm">
                    {ex.status === 'submitted' ? `${ex.totalScore} / ${ex.maxScore} 分` : '进行中'}
                  </span>
                  <button
                    onClick={() => (ex.status === 'submitted' ? setViewingReportId(ex.id) : setActiveExamId(ex.id))}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-semibold"
                  >
                    {ex.status === 'submitted' ? '查看报告' : '继续答题'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
