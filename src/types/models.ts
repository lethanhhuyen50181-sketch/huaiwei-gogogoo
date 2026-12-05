export type QuestionType =
  | 'single'      // 单选题
  | 'multiple'    // 多选题
  | 'judge'       // 判断题
  | 'fill'        // 填空题
  | 'term'        // 名词解释
  | 'short'       // 简答题
  | 'essay'       // 论述/公文写作题
  | 'calculation' // 计算题
  | 'case';       // 案例分析题

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  fill: '填空题',
  term: '名词解释',
  short: '简答题',
  essay: '论述/公文题',
  calculation: '计算题',
  case: '案例分析题',
};

export const OBJECTIVE_TYPES: QuestionType[] = ['single', 'multiple', 'judge'];
export const SUBJECTIVE_TYPES: QuestionType[] = ['fill', 'term', 'short', 'essay', 'calculation', 'case'];

export type FrequencyLevel = 'high' | 'medium' | 'low';
export type VerifiedStatus = 'verified' | 'pending' | 'ai_draft';
export type ErrorReason =
  | 'knowledge_gap'   // 知识点不会
  | 'concept_mix'     // 概念混淆
  | 'careless'        // 粗心失误
  | 'weak_memory'     // 记忆不牢
  | 'calculation_err' // 计算错误
  | 'misread';        // 审题错误

export const ERROR_REASON_LABELS: Record<ErrorReason, string> = {
  knowledge_gap: '知识点不会',
  concept_mix: '概念混淆',
  careless: '粗心失误',
  weak_memory: '记忆不牢',
  calculation_err: '计算错误',
  misread: '审题错误',
};

export interface QuestionOption {
  key: string;
  text: string;
}

// 1. subjects
export interface Subject {
  id: string;
  name: string;
  order: number;
  description?: string;
}

// 2. chapters
export interface Chapter {
  id: string;
  subjectId: string;
  name: string;
  order: number;
}

// 3. knowledge_points
export interface KnowledgePoint {
  id: string;
  subjectId: string;
  chapterId: string;
  name: string;
  frequencyOverride?: FrequencyLevel;
}

// 4. questions
export interface Question {
  id: string;
  subjectId: string;
  chapterId: string;
  knowledgePointId: string;
  knowledgePoint: string;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  answer: string | string[]; // single/judge/subjective -> string; multiple -> string[]
  explanation: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  frequencyLevel: FrequencyLevel;
  isRealExam: boolean;
  year: number | null;
  sourceFile: string;
  originalNumber: string;
  pitfall: string;
  mnemonic: string;
  tags: string[];
  verifiedStatus: VerifiedStatus;
  imageUrl?: string;
  favorite?: boolean;
  aiNotes?: {
    coreConcept?: string;
    optionAnalysis?: string;
    mnemonic?: string;
    confusingDiff?: string;
    framework?: string;
    updatedAt: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

// 5. question_sources
export interface QuestionSource {
  id: string;
  name: string;
  type: 'real_exam' | 'mock' | 'supplement' | 'user_import' | 'ai_generated';
  year?: number | null;
  questionCount?: number;
  importedAt: string;
}

// 6. attempts (答题记录)
export type PracticeMode =
  | 'subject'
  | 'chapter'
  | 'knowledge_point'
  | 'high_freq'
  | 'medium_freq'
  | 'low_freq'
  | 'real_exam'
  | 'mistake_redo'
  | 'favorite'
  | 'random'
  | 'unanswered'
  | 'weak_kp'
  | 'daily_recommend'
  | 'review_fsrs'
  | 'review_ebbinghaus'
  | 'mock_exam';

export interface Attempt {
  id?: number;
  attemptUid: string; // idempotency key to prevent duplicate clicks
  questionId: string;
  userAnswer: string | string[];
  isCorrect: boolean | null; // null if self-graded partial or ungraded
  selfScore?: number; // 0-100 for subjective self-eval
  durationSec: number;
  mode: PracticeMode;
  errorReason?: ErrorReason;
  createdAt: string; // ISO string
}

// 7. review_cards (FSRS + 固定间隔记忆卡片)
export type CardState = 'New' | 'Learning' | 'Review' | 'Relearning';
export type ReviewRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export interface ReviewCard {
  questionId: string; // primary key (1 card per question)
  state: CardState;
  difficulty: number;
  stability: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  due: string; // ISO string
  lastReview?: string; // ISO string
  // Fixed-interval (Ebbinghaus) fields
  ebbinghausStage: number; // 0..N
  ebbinghausDue: string; // ISO string
  // Mistake tracking fields
  wrongCount: number;
  lastWrongAt?: string;
  wrongHistory?: string[]; // serialized wrong options
  errorReason?: ErrorReason;
  masteredMistake?: boolean; // only true when reviewed & stable, never auto-deleted on 1st try
}

// 8. review_logs (完整复习日志)
export interface ReviewLog {
  id?: number;
  questionId: string;
  engine: 'fsrs' | 'ebbinghaus';
  rating: ReviewRating;
  stateBefore: CardState;
  stateAfter: CardState;
  scheduledDays: number;
  stabilityAfter: number;
  difficultyAfter: number;
  reviewedAt: string;
}

// 9. exams (模拟考试)
export interface Exam {
  id: string;
  title: string;
  subjectIds: string[];
  questionIds: string[];
  durationMinutes: number;
  allowEarlySubmit: boolean;
  multiPartialCredit: boolean;
  onlyRealExam: boolean;
  status: 'in_progress' | 'submitted';
  startedAt: string;
  submittedAt?: string;
  totalScore: number;
  maxScore: number;
  objectiveScore: number;
  subjectiveScore: number;
  timeSpentSec: number;
}

// 10. exam_answers (模拟考试作答，与间隔重复严格隔离)
export interface ExamAnswer {
  id?: number;
  examId: string;
  questionId: string;
  userAnswer: string | string[];
  isCorrect: boolean | null;
  score: number;
  maxScore: number;
  selfGraded?: boolean;
  draftNote?: string;
  updatedAt: string;
}

// 11. study_plans (学习计划)
export interface StudyPlan {
  id: string;
  examDate: string; // YYYY-MM-DD
  dailyMinutes: number;
  dailyNewTarget: number;
  dailyReviewTarget: number;
  focusSubjectIds: string[];
  customTasks: {
    id: string;
    title: string;
    done: boolean;
    targetDate?: string;
  }[];
  updatedAt: string;
}

// 12. user_settings (个人设置)
export interface UserSettings {
  id: 'default';
  theme: 'light' | 'dark' | 'system';
  fontSize: 'sm' | 'md' | 'lg' | 'xl';
  reviewEngine: 'fsrs' | 'ebbinghaus';
  fsrsRetention: number; // 0.70 - 0.97, default 0.90
  ebbinghausIntervals: number[]; // default [0, 1, 3, 7, 15, 30]
  dailyMaxNew: number;
  dailyMaxReview: number;
  multiPartialCredit: boolean; // false = 淮委严格规则(多选少选错选均0分)
  instantExplanation: boolean;
  notificationsEnabled: boolean;
  freqHighThreshold: number; // default 3 appearances
  freqMediumThreshold: number; // default 2 appearances
  aiProxyUrl: string; // Optional backend proxy URL (never store raw API key in frontend)
  supabaseUrl: string; // Optional cloud sync
  supabaseAnonKey: string;
  syncEnabled: boolean;
  lastSyncAt?: string;
  updatedAt: string;
}
