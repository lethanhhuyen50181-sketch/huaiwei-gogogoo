import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { HuaiweiDB, DEFAULT_SETTINGS } from '../db/database';
import {
  createInitialReviewCard,
  gradeObjectiveAnswer,
  recordMistakeFromAttempt,
  recordReviewRating,
  scheduleNextReview,
  buildDailyReviewQueue,
} from '../engines/reviewEngine';
import { importStructuredRows } from '../engines/importEngine';
import { exportFullBackup, restoreFullBackup } from '../engines/backupEngine';
import type { Question } from '../types/models';

const sampleSingle: Question = {
  id: 't-single-1',
  subjectId: 'sub-hydrology',
  chapterId: 'ch-hydro-1',
  knowledgePointId: 'kp-1',
  knowledgePoint: '《水文条例》核心规定',
  type: 'single',
  stem: '水文事业是国民经济和社会发展的（ ）。',
  options: [
    { key: 'A', text: '基础性公益事业' },
    { key: 'B', text: '经营性事业' },
  ],
  answer: 'A',
  explanation: '依据《水文条例》第三条。',
  difficulty: 2,
  frequencyLevel: 'high',
  isRealExam: true,
  year: 2025,
  sourceFile: 'test.json',
  originalNumber: '1',
  pitfall: '',
  mnemonic: '',
  tags: ['测试'],
  verifiedStatus: 'verified',
};

const sampleMulti: Question = {
  ...sampleSingle,
  id: 't-multi-1',
  type: 'multiple',
  stem: '十六字治水思路包括（ ）。',
  options: [
    { key: 'A', text: '节水优先' },
    { key: 'B', text: '空间均衡' },
    { key: 'C', text: '系统治理' },
    { key: 'D', text: '两手发力' },
    { key: 'E', text: '生态优先' },
  ],
  answer: ['A', 'B', 'C', 'D'],
};

describe('淮委学习gogogoo 核心引擎自动化测试', () => {
  let testDb: HuaiweiDB;

  beforeEach(async () => {
    testDb = new HuaiweiDB(`TestDB_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await testDb.subjects.put({ id: 'sub-hydrology', name: '水文监测与水文条例', order: 1 });
    await testDb.chapters.put({ id: 'ch-hydro-1', subjectId: 'sub-hydrology', name: '水文条例与监测规范', order: 1 });
    await testDb.questions.bulkPut([sampleSingle, sampleMulti]);
  });

  it('1. 单选与多选题评分（含严格0分与部分得分配置）', () => {
    expect(gradeObjectiveAnswer(sampleSingle, 'A', false, 1)).toEqual({ isCorrect: true, score: 1 });
    expect(gradeObjectiveAnswer(sampleSingle, 'B', false, 1)).toEqual({ isCorrect: false, score: 0 });

    // Multi strict: missing one option => 0
    expect(gradeObjectiveAnswer(sampleMulti, ['A', 'B'], false, 2)).toEqual({ isCorrect: false, score: 0 });
    // Multi partial: missing one option with no wrong => partial score > 0
    const partial = gradeObjectiveAnswer(sampleMulti, ['A', 'B'], true, 2);
    expect(partial.isCorrect).toBe(false);
    expect(partial.score).toBeGreaterThan(0);
    // Multi with wrong option => always 0
    expect(gradeObjectiveAnswer(sampleMulti, ['A', 'E'], true, 2)).toEqual({ isCorrect: false, score: 0 });
    // Multi exact match => full score
    expect(gradeObjectiveAnswer(sampleMulti, ['A', 'B', 'C', 'D'], false, 2)).toEqual({ isCorrect: true, score: 2 });
  });

  it('2. FSRS 复习日期计算与稳定性递进', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    const card = createInitialReviewCard('t-single-1', now);
    const { updatedCard: afterGood, log } = scheduleNextReview(
      card,
      3,
      { reviewEngine: 'fsrs', fsrsRetention: 0.9, ebbinghausIntervals: [0, 1, 3, 7, 15, 30] },
      now
    );
    expect(afterGood.reps).toBe(1);
    expect(afterGood.stability).toBeGreaterThan(0);
    expect(new Date(afterGood.due).getTime()).toBeGreaterThan(now.getTime());
    expect(log.engine).toBe('fsrs');
    expect(log.rating).toBe(3);

    // Easy should schedule further out than Hard
    const { updatedCard: afterHard } = scheduleNextReview(
      card,
      2,
      { reviewEngine: 'fsrs', fsrsRetention: 0.9, ebbinghausIntervals: [0, 1, 3, 7, 15, 30] },
      now
    );
    const { updatedCard: afterEasy } = scheduleNextReview(
      card,
      4,
      { reviewEngine: 'fsrs', fsrsRetention: 0.9, ebbinghausIntervals: [0, 1, 3, 7, 15, 30] },
      now
    );
    expect(new Date(afterEasy.due).getTime()).toBeGreaterThan(new Date(afterHard.due).getTime());
  });

  it('3. 固定间隔（艾宾浩斯）复习与答错重置机制', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    const card = createInitialReviewCard('t-single-1', now);
    const cfg = { reviewEngine: 'ebbinghaus' as const, fsrsRetention: 0.9, ebbinghausIntervals: [0, 1, 3, 7, 15, 30] };

    const step1 = scheduleNextReview(card, 3, cfg, now).updatedCard;
    expect(step1.ebbinghausStage).toBe(1);
    expect(step1.scheduledDays).toBe(1);

    const step2 = scheduleNextReview(step1, 3, cfg, now).updatedCard;
    expect(step2.ebbinghausStage).toBe(2);
    expect(step2.scheduledDays).toBe(3);

    // Again must reset stage to 0 and NOT skip
    const reset = scheduleNextReview(step2, 1, cfg, now).updatedCard;
    expect(reset.ebbinghausStage).toBe(0);
    expect(reset.scheduledDays).toBe(0);
  });

  it('4. 错题记录与“不得单次答对即永久移除”保护规则', async () => {
    const now = new Date('2026-12-05T10:00:00Z');
    const c1 = await recordMistakeFromAttempt('t-single-1', 'B', 'concept_mix', testDb, now);
    expect(c1.wrongCount).toBe(1);
    expect(c1.wrongHistory).toContain('B');
    expect(c1.masteredMistake).toBe(false);

    // First Good review should NOT immediately mark mistake as mastered if stability < 7
    const c2 = await recordReviewRating('t-single-1', 3, DEFAULT_SETTINGS, testDb, now);
    expect(c2.wrongCount).toBe(1);
    expect(c2.masteredMistake).toBe(false);

    // Queue should include this card
    const queue = await buildDailyReviewQueue(DEFAULT_SETTINGS, testDb, new Date('2026-12-20T10:00:00Z'));
    expect(queue.totalDue).toBeGreaterThanOrEqual(1);
  });

  it('5. 批量导入校验、重复题干去重与保留原学习记录测试', async () => {
    await recordMistakeFromAttempt('t-single-1', 'B', 'careless', testDb);

    const rows = [
      // Duplicate stem with different id -> should skip
      {
        id: 'new-dup-1',
        subject: '水文监测与水文条例',
        chapter: '水文条例与监测规范',
        type: 'single',
        stem: '水文事业是国民经济和社会发展的（ ）。',
        optionA: '基础性公益事业',
        optionB: '经营性事业',
        answer: 'A',
      },
      // Same ID update -> should update stem/explanation WITHOUT erasing review_cards
      {
        id: 't-single-1',
        type: 'single',
        stem: '水文事业是国民经济和社会发展的（ ）。（修订版）',
        optionA: '基础性公益事业',
        optionB: '经营性事业',
        answer: 'A',
        explanation: '更新后的解析',
      },
      // Invalid row missing answer -> should report error
      {
        id: 'bad-row',
        type: 'single',
        stem: '缺少答案的题',
        optionA: 'A',
        optionB: 'B',
        answer: '',
      },
      // Valid new question -> should import
      {
        id: 'new-ok-1',
        subject: '水文监测与水文条例',
        chapter: '水文条例与监测规范',
        knowledgePoint: '水文站网',
        type: 'judge',
        stem: '水文站网建设应当坚持区域服从流域原则。',
        answer: '√',
      },
    ];

    const report = await importStructuredRows(rows, 'batch.csv', { skipDuplicateStem: true, updateExistingById: true }, testDb);
    expect(report.duplicatesSkipped).toBe(1);
    expect(report.updated).toBe(1);
    expect(report.errors.length).toBe(1);
    expect(report.imported).toBe(1);

    // Verify existing review_card was preserved!
    const preservedCard = await testDb.review_cards.get('t-single-1');
    expect(preservedCard?.wrongCount).toBe(1);
    expect(preservedCard?.errorReason).toBe('careless');
  });

  it('6. 全量数据备份导出与恢复测试（含合并与覆盖）', async () => {
    await recordMistakeFromAttempt('t-single-1', 'B', 'weak_memory', testDb);
    const backup = await exportFullBackup(testDb);
    expect(backup.app).toBe('huaiwei-gogogoo');
    expect(backup.tables.questions.length).toBe(2);
    expect(backup.tables.review_cards.length).toBe(1);

    // Restore into a brand-new database
    const freshDb = new HuaiweiDB(`FreshDB_${Date.now()}`);
    const res = await restoreFullBackup(backup, 'replace', freshDb);
    expect(res.restoredQuestions).toBe(2);
    expect(res.restoredCards).toBe(1);
    const restoredCard = await freshDb.review_cards.get('t-single-1');
    expect(restoredCard?.wrongCount).toBe(1);
    expect(restoredCard?.errorReason).toBe('weak_memory');
  });
});
