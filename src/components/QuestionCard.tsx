import React, { useEffect, useRef, useState } from 'react';
import {
  Star,
  CheckCircle2,
  XCircle,
  Sparkles,
  BookOpen,
  Lightbulb,
  AlertCircle,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  ERROR_REASON_LABELS,
  OBJECTIVE_TYPES,
  QUESTION_TYPE_LABELS,
  type ErrorReason,
  type Question,
  type ReviewCard,
  type ReviewRating,
  type UserSettings,
} from '../types/models';
import { gradeObjectiveAnswer, previewIntervals } from '../engines/reviewEngine';
import { requestAiAssist, type AiTaskType } from '../engines/backupEngine';
import { MathText } from './MathText';

export interface QuestionSubmitPayload {
  userAnswer: string | string[];
  isCorrect: boolean | null;
  selfScore?: number;
  durationSec: number;
  errorReason?: ErrorReason;
}

interface QuestionCardProps {
  question: Question;
  reviewCard?: ReviewCard;
  settings: UserSettings;
  index?: number;
  total?: number;
  instantExplanation?: boolean;
  showRatingBar?: boolean;
  onSubmitAnswer?: (payload: QuestionSubmitPayload) => Promise<void> | void;
  onRateReview?: (rating: ReviewRating) => Promise<void> | void;
  onToggleFavorite?: (q: Question) => void;
  onSelectErrorReason?: (reason: ErrorReason) => void;
  onPrev?: () => void;
  onNext?: () => void;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  reviewCard,
  settings,
  index,
  total,
  instantExplanation = true,
  showRatingBar = false,
  onSubmitAnswer,
  onRateReview,
  onToggleFavorite,
  onSelectErrorReason,
  onPrev,
  onNext,
}) => {
  const isObj = OBJECTIVE_TYPES.includes(question.type);
  const [selected, setSelected] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [showRefAnswer, setShowRefAnswer] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [errorReason, setErrorReason] = useState<ErrorReason | undefined>(reviewCard?.errorReason);
  const [submittingLock, setSubmittingLock] = useState(false);
  const [rated, setRated] = useState(false);

  // AI Assistant state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{ source: string; content: string } | null>(null);

  const startTimeRef = useRef<number>(Date.now());
  const touchStartX = useRef<number | null>(null);

  // Reset per question
  useEffect(() => {
    setSelected([]);
    const savedDraft = localStorage.getItem(`hw_draft_${question.id}`) || '';
    setDraft(savedDraft);
    setSubmitted(false);
    setShowRefAnswer(false);
    setIsCorrect(null);
    setErrorReason(reviewCard?.errorReason);
    setSubmittingLock(false);
    setRated(false);
    setAiOpen(false);
    setAiResult(null);
    startTimeRef.current = Date.now();
  }, [question.id]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.key === 'ArrowLeft' && onPrev) onPrev();
      if (e.key === 'ArrowRight' && onNext) onNext();
      if (!submitted && isObj) {
        const upper = e.key.toUpperCase();
        const opt = question.options.find((o) => o.key === upper);
        if (opt) handleOptionClick(opt.key);
        if (e.key === 'Enter' && selected.length > 0) handleSubmitObjective();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const handleOptionClick = (key: string) => {
    if (submitted) return;
    if (question.type === 'multiple') {
      setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key].sort()));
    } else {
      setSelected([key]);
    }
  };

  const handleSubmitObjective = async () => {
    if (submitted || submittingLock || selected.length === 0) return;
    setSubmittingLock(true);
    const ans = question.type === 'multiple' ? selected : selected[0];
    const graded = gradeObjectiveAnswer(question, ans, settings.multiPartialCredit, 1);
    const durationSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    setIsCorrect(graded.isCorrect);
    setSubmitted(true);
    setShowRefAnswer(instantExplanation);
    try {
      await onSubmitAnswer?.({
        userAnswer: ans,
        isCorrect: graded.isCorrect,
        durationSec,
        errorReason,
      });
    } finally {
      setSubmittingLock(false);
    }
  };

  const handleSelfGradeSubjective = async (passed: boolean, score: number) => {
    if (submittingLock) return;
    setSubmittingLock(true);
    const durationSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    setIsCorrect(passed);
    setSubmitted(true);
    setShowRefAnswer(true);
    try {
      await onSubmitAnswer?.({
        userAnswer: draft || '（未输入草稿，仅自评）',
        isCorrect: passed,
        selfScore: score,
        durationSec,
      });
    } finally {
      setSubmittingLock(false);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    localStorage.setItem(`hw_draft_${question.id}`, val);
  };

  const handleAi = async (task: AiTaskType) => {
    setAiOpen(true);
    setAiLoading(true);
    try {
      const res = await requestAiAssist(question, task, settings, draft);
      setAiResult(res);
    } finally {
      setAiLoading(false);
    }
  };

  const intervals =
    showRatingBar && reviewCard ? previewIntervals(reviewCard, settings) : null;

  const expectedSet = new Set(
    Array.isArray(question.answer)
      ? question.answer.map((s) => s.toUpperCase())
      : [String(question.answer).toUpperCase()]
  );

  return (
    <div
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchStartX.current;
        touchStartX.current = null;
        if (dx > 80 && onPrev) onPrev();
        if (dx < -80 && onNext) onNext();
      }}
    >
      {/* Top Meta Bar */}
      <div className="px-4 sm:px-6 py-3 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {index !== undefined && total !== undefined && (
            <span className="font-bold text-sky-700 dark:text-sky-300">
              {index + 1} / {total}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200 font-medium">
            {QUESTION_TYPE_LABELS[question.type]}
          </span>
          {question.isRealExam && question.year && (
            <span className="px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200 font-medium">
              {question.year}年真题
            </span>
          )}
          <span
            className={`px-2 py-0.5 rounded-md font-medium ${
              question.frequencyLevel === 'high'
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                : question.frequencyLevel === 'medium'
                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
            }`}
          >
            {question.frequencyLevel === 'high' ? '高频考点' : question.frequencyLevel === 'medium' ? '中频考点' : '低频考点'}
          </span>
          <span className="text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
            {question.knowledgePoint}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onToggleFavorite && (
            <button
              onClick={() => onToggleFavorite(question)}
              className={`p-1.5 rounded-lg transition-colors ${
                question.favorite
                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-900/30'
                  : 'text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-700'
              }`}
              title={question.favorite ? '取消收藏' : '收藏题目'}
            >
              <Star className="w-4 h-4" fill={question.favorite ? 'currentColor' : 'none'} />
            </button>
          )}
          <button
            onClick={() => handleAi('explain')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/40 dark:text-indigo-300 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI 助教
          </button>
        </div>
      </div>

      {/* Stem */}
      <div className="p-4 sm:p-6">
        <MathText text={question.stem} className="question-stem font-medium text-slate-900 dark:text-slate-100" />
        {question.imageUrl && (
          <img
            src={question.imageUrl}
            alt="题目配图"
            className="mt-3 max-h-64 rounded-xl border border-slate-200 dark:border-slate-700"
          />
        )}

        {/* Objective Options */}
        {isObj ? (
          <div className="mt-5 space-y-2.5">
            {question.options.map((opt) => {
              const isChosen = selected.includes(opt.key);
              const isRightOpt = expectedSet.has(opt.key.toUpperCase());
              let style =
                'border-slate-200 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500 bg-white dark:bg-slate-900';
              if (!submitted && isChosen) {
                style = 'border-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:border-sky-400 ring-1 ring-sky-500/30';
              } else if (submitted && showRefAnswer) {
                if (isRightOpt) {
                  style = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-900 dark:text-emerald-100';
                } else if (isChosen && !isRightOpt) {
                  style = 'border-rose-500 bg-rose-50 dark:bg-rose-900/30 text-rose-900 dark:text-rose-100';
                }
              }

              return (
                <button
                  key={opt.key}
                  disabled={submitted}
                  onClick={() => handleOptionClick(opt.key)}
                  className={`w-full text-left px-4 py-3 rounded-xl border transition-all flex items-start gap-3 ${style}`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                      isChosen
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.key}
                  </span>
                  <span className="flex-1 text-sm sm:text-base leading-relaxed">
                    <MathText text={opt.text} />
                  </span>
                  {submitted && showRefAnswer && isRightOpt && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  )}
                  {submitted && showRefAnswer && isChosen && !isRightOpt && (
                    <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}

            {!submitted && (
              <div className="pt-2 flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  {question.type === 'multiple' ? '多选题：可选择多项后点击确认提交' : '快捷键 A-D 选择，Enter 提交'}
                </span>
                <button
                  disabled={selected.length === 0 || submittingLock}
                  onClick={handleSubmitObjective}
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-sm font-semibold shadow-sm transition-colors"
                >
                  确认提交
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Subjective Answer Area */
          <div className="mt-5 space-y-3">
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              作答草稿区（自动本地保存，防止刷新丢失）：
            </label>
            <textarea
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              rows={5}
              placeholder="在此输入你的作答要点、公文正文或计算步骤..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowRefAnswer((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium transition-colors"
              >
                <BookOpen className="w-4 h-4" />
                {showRefAnswer ? '隐藏参考答案' : '查看参考答案'}
              </button>
              <button
                onClick={() => handleAi('evaluate_subjective')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-sm font-medium transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                AI 辅助评估要点
              </button>
              <button
                onClick={() => handleAi('framework')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors"
              >
                答题框架
              </button>
            </div>

            {showRefAnswer && !submitted && (
              <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/60">
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 mb-2">
                  请对照下方参考答案手动自评（仅查看答案不会自动判定掌握）：
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleSelfGradeSubjective(false, 30)}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    未掌握（计入错题）
                  </button>
                  <button
                    onClick={() => handleSelfGradeSubjective(false, 60)}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                  >
                    部分覆盖（需复习）
                  </button>
                  <button
                    onClick={() => handleSelfGradeSubjective(true, 90)}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    要点完整（已掌握）
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Answer Result & Error Reason Tagging */}
        {submitted && isObj && (
          <div
            className={`mt-4 p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
              isCorrect
                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-800 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50/80 border-rose-200 text-rose-800 dark:bg-rose-900/20 dark:border-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              {isCorrect ? <CheckCircle2 className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
              <span>
                {isCorrect
                  ? '回答正确！'
                  : `回答有误 · 正确答案：${Array.isArray(question.answer) ? question.answer.join('') : question.answer}`}
              </span>
            </div>
            {!isCorrect && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs opacity-80">标记错因：</span>
                {(Object.keys(ERROR_REASON_LABELS) as ErrorReason[]).map((r) => (
                  <button
                    key={r}
                    onClick={() => {
                      setErrorReason(r);
                      onSelectErrorReason?.(r);
                    }}
                    className={`px-2 py-0.5 rounded-md text-xs transition-colors ${
                      errorReason === r
                        ? 'bg-rose-600 text-white font-semibold'
                        : 'bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-rose-100'
                    }`}
                  >
                    {ERROR_REASON_LABELS[r]}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Official Verified Answer & Explanation */}
        {showRefAnswer && (
          <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-sky-600" />
                标准答案与解析
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                {question.verifiedStatus === 'verified' ? '已核实标准答案' : '待核实'}
              </span>
            </div>
            {!isObj && (
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <MathText text={Array.isArray(question.answer) ? question.answer.join('、') : question.answer} />
              </div>
            )}
            <div className="text-slate-700 dark:text-slate-300 leading-relaxed">
              <MathText text={question.explanation} />
            </div>
            {question.pitfall && (
              <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 p-2.5 rounded-lg">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  <strong>易错点：</strong>
                  {question.pitfall}
                </span>
              </div>
            )}
            {question.mnemonic && (
              <div className="flex items-start gap-2 text-xs text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-900/20 p-2.5 rounded-lg">
                <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  <strong>记忆口诀：</strong>
                  {question.mnemonic}
                </span>
              </div>
            )}
            <div className="text-[11px] text-slate-400 pt-1">
              来源：{question.sourceFile} · {question.originalNumber} · ID: {question.id}
            </div>
          </div>
        )}

        {/* AI Assistant Drawer (strictly separated from verified answers) */}
        {aiOpen && (
          <div className="mt-4 p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                AI 智能学习助手（辅助参考，不覆盖标准答案）
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['explain', '核心考点'],
                    ['mnemonic', '记忆口诀'],
                    ['confusing', '易混辨析'],
                    ['framework', '答题框架'],
                  ] as [AiTaskType, string][]
                ).map(([t, label]) => (
                  <button
                    key={t}
                    onClick={() => handleAi(t)}
                    className="px-2 py-0.5 rounded-md text-xs bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 hover:bg-indigo-100"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {aiLoading ? (
              <div className="text-xs text-indigo-600 animate-pulse py-2">正在分析知识点...</div>
            ) : (
              aiResult && (
                <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed bg-white/80 dark:bg-slate-900/70 p-3 rounded-lg">
                  {aiResult.content}
                </div>
              )
            )}
          </div>
        )}

        {/* FSRS / Ebbinghaus 4-Level Recall Rating Bar */}
        {showRatingBar && (submitted || showRefAnswer) && onRateReview && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                请评价本题回忆熟练度（{settings.reviewEngine === 'fsrs' ? 'FSRS 自适应算法' : '固定间隔艾宾浩斯'}）：
              </span>
              {rated && (
                <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 已安排下次复习
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  [1, 'Again 忘记', 'bg-rose-600 hover:bg-rose-700'],
                  [2, 'Hard 困难', 'bg-amber-500 hover:bg-amber-600'],
                  [3, 'Good 记得', 'bg-sky-600 hover:bg-sky-700'],
                  [4, 'Easy 简单', 'bg-emerald-600 hover:bg-emerald-700'],
                ] as [ReviewRating, string, string][]
              ).map(([rating, label, cls]) => (
                <button
                  key={rating}
                  disabled={rated}
                  onClick={async () => {
                    setRated(true);
                    await onRateReview(rating);
                  }}
                  className={`${cls} disabled:opacity-50 text-white rounded-xl py-2.5 px-2 flex flex-col items-center justify-center transition-colors shadow-sm`}
                >
                  <span className="text-xs sm:text-sm font-bold">{label}</span>
                  {intervals && <span className="text-[11px] opacity-90 mt-0.5">{intervals[rating]}后</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Prev / Next Bar */}
      {(onPrev || onNext) && (
        <div className="px-4 sm:px-6 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <button
            disabled={!onPrev}
            onClick={onPrev}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" /> 上一题
          </button>
          {submitted && !showRatingBar && (
            <button
              onClick={() => {
                setSubmitted(false);
                setSelected([]);
                setShowRefAnswer(false);
              }}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-sky-600"
            >
              <RotateCcw className="w-3.5 h-3.5" /> 重做本题
            </button>
          )}
          <button
            disabled={!onNext}
            onClick={onNext}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-35 transition-colors"
          >
            下一题 <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
