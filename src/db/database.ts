import Dexie, { type Table } from 'dexie';
import type {
  Subject,
  Chapter,
  KnowledgePoint,
  Question,
  QuestionSource,
  Attempt,
  ReviewCard,
  ReviewLog,
  Exam,
  ExamAnswer,
  StudyPlan,
  UserSettings,
} from '../types/models';

export class HuaiweiDB extends Dexie {
  subjects!: Table<Subject, string>;
  chapters!: Table<Chapter, string>;
  knowledge_points!: Table<KnowledgePoint, string>;
  questions!: Table<Question, string>;
  question_sources!: Table<QuestionSource, string>;
  attempts!: Table<Attempt, number>;
  review_cards!: Table<ReviewCard, string>;
  review_logs!: Table<ReviewLog, number>;
  exams!: Table<Exam, string>;
  exam_answers!: Table<ExamAnswer, number>;
  study_plans!: Table<StudyPlan, string>;
  user_settings!: Table<UserSettings, string>;

  constructor(dbName = 'HuaiweiGogogooDB') {
    super(dbName);
    this.version(1).stores({
      subjects: 'id, order, name',
      chapters: 'id, subjectId, order, [subjectId+order]',
      knowledge_points: 'id, subjectId, chapterId, name',
      questions:
        'id, subjectId, chapterId, knowledgePointId, type, difficulty, frequencyLevel, isRealExam, year, verifiedStatus, favorite',
      question_sources: 'id, type, year, importedAt',
      attempts: '++id, &attemptUid, questionId, mode, isCorrect, createdAt',
      review_cards:
        'questionId, state, due, ebbinghausDue, wrongCount, lastWrongAt, masteredMistake',
      review_logs: '++id, questionId, engine, rating, reviewedAt',
      exams: 'id, status, startedAt, submittedAt',
      exam_answers: '++id, [examId+questionId], examId, questionId',
      study_plans: 'id, examDate, updatedAt',
      user_settings: 'id',
    });
  }
}

export const db = new HuaiweiDB();

export const DEFAULT_SETTINGS: UserSettings = {
  id: 'default',
  theme: 'light',
  fontSize: 'md',
  reviewEngine: 'fsrs',
  fsrsRetention: 0.9,
  ebbinghausIntervals: [0, 1, 3, 7, 15, 30],
  dailyMaxNew: 30,
  dailyMaxReview: 120,
  multiPartialCredit: false,
  instantExplanation: true,
  notificationsEnabled: false,
  freqHighThreshold: 3,
  freqMediumThreshold: 2,
  aiProxyUrl: '/api/ai-assist',
  supabaseUrl: '',
  supabaseAnonKey: '',
  syncEnabled: false,
  updatedAt: new Date().toISOString(),
};

export function createDefaultStudyPlan(): StudyPlan {
  const target = new Date();
  target.setDate(target.getDate() + 14);
  const examDate = target.toISOString().slice(0, 10);
  return {
    id: 'default-plan',
    examDate,
    dailyMinutes: 180,
    dailyNewTarget: 30,
    dailyReviewTarget: 60,
    focusSubjectIds: ['sub-hydrology', 'sub-waterlaw', 'sub-huaihe', 'sub-hr-doc'],
    customTasks: [
      { id: 't-1', title: '精读《中华人民共和国水文条例》高频条款', done: false },
      { id: 't-2', title: '背诵淮委机构概况、流域核心数据与水行政许可期限', done: false },
      { id: 't-3', title: '限时完成近5年淮河委真题客观题并整理错题本', done: false },
      { id: 't-4', title: '手写练习4大公文（报告/请示/通知/函）+ 案例分析三问模板', done: false },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export interface SeedPayload {
  version: string;
  subjects: Subject[];
  chapters: Chapter[];
  knowledgePoints: KnowledgePoint[];
  sources: QuestionSource[];
  questions: Question[];
}

export async function ensureInitialized(database: HuaiweiDB = db): Promise<{ seeded: boolean; questionCount: number }> {
  // 1. Ensure default settings & plan exist
  const existingSettings = await database.user_settings.get('default');
  if (!existingSettings) {
    await database.user_settings.put({ ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() });
  } else if (!existingSettings.aiProxyUrl) {
    await database.user_settings.update('default', { aiProxyUrl: '/api/ai-assist', updatedAt: new Date().toISOString() });
  }
  const existingPlan = await database.study_plans.get('default-plan');
  if (!existingPlan) {
    await database.study_plans.put(createDefaultStudyPlan());
  }

  // 2. Check if question bank is already populated
  const qCount = await database.questions.count();
  if (qCount > 0) {
    return { seeded: false, questionCount: qCount };
  }

  // 3. Load built-in Huaihe River Commission seed question bank
  try {
    const resp = await fetch('/data/huaiwei-seed.json');
    if (!resp.ok) throw new Error(`Seed HTTP ${resp.status}`);
    const seed: SeedPayload = await resp.json();
    await importSeedPayload(seed, database);
    const finalCount = await database.questions.count();
    return { seeded: true, questionCount: finalCount };
  } catch (err) {
    console.warn('Built-in seed fetch skipped or failed:', err);
    return { seeded: false, questionCount: 0 };
  }
}

export async function importSeedPayload(seed: SeedPayload, database: HuaiweiDB = db): Promise<void> {
  await database.transaction(
    'rw',
    [database.subjects, database.chapters, database.knowledge_points, database.question_sources, database.questions],
    async () => {
      await database.subjects.bulkPut(seed.subjects);
      await database.chapters.bulkPut(seed.chapters);
      await database.knowledge_points.bulkPut(seed.knowledgePoints);
      await database.question_sources.bulkPut(seed.sources);

      const now = new Date().toISOString();
      for (const q of seed.questions) {
        const prev = await database.questions.get(q.id);
        await database.questions.put({
          ...q,
          favorite: prev?.favorite ?? q.favorite ?? false,
          aiNotes: prev?.aiNotes ?? q.aiNotes,
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
        });
      }
    }
  );
}
