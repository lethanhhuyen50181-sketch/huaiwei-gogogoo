import * as XLSX from 'xlsx';
import type { FrequencyLevel, Question, QuestionOption, QuestionType, VerifiedStatus } from '../types/models';
import { db, type HuaiweiDB } from '../db/database';

export interface ImportRowError {
  row: number;
  id?: string;
  reason: string;
}

export interface ImportReport {
  totalRows: number;
  imported: number;
  updated: number;
  duplicatesSkipped: number;
  errors: ImportRowError[];
}

const VALID_TYPES: QuestionType[] = [
  'single',
  'multiple',
  'judge',
  'fill',
  'term',
  'short',
  'essay',
  'calculation',
  'case',
];

const TYPE_ALIAS: Record<string, QuestionType> = {
  单选: 'single',
  单选题: 'single',
  single: 'single',
  多选: 'multiple',
  多选题: 'multiple',
  multiple: 'multiple',
  判断: 'judge',
  判断题: 'judge',
  judge: 'judge',
  填空: 'fill',
  填空题: 'fill',
  fill: 'fill',
  名词解释: 'term',
  term: 'term',
  简答: 'short',
  简答题: 'short',
  short: 'short',
  论述: 'essay',
  论述题: 'essay',
  公文写作: 'essay',
  essay: 'essay',
  计算: 'calculation',
  计算题: 'calculation',
  calculation: 'calculation',
  案例: 'case',
  案例分析: 'case',
  案例分析题: 'case',
  case: 'case',
};

function normalizeStem(stem: string): string {
  return stem.replace(/\s+/g, '').replace(/[（()）\.,，。；;：:？?]/g, '').toLowerCase();
}

function parseRawRow(raw: Record<string, unknown>, rowIndex: number, defaultSource: string): {
  question?: Partial<Question> & { subjectName: string; chapterName: string };
  error?: ImportRowError;
} {
  const getStr = (...keys: string[]) => {
    for (const k of keys) {
      const v = raw[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  };

  const stem = getStr('stem', '题干', '题目');
  if (!stem) return { error: { row: rowIndex, reason: '缺少必填字段：题干(stem)' } };

  const rawType = getStr('type', '题型').toLowerCase();
  const type = TYPE_ALIAS[rawType] ?? (VALID_TYPES.includes(rawType as QuestionType) ? (rawType as QuestionType) : null);
  if (!type) return { error: { row: rowIndex, reason: `无效题型: "${rawType || '空'}"` } };

  const rawAnswer = raw['answer'] ?? raw['正确答案'] ?? raw['答案'];
  const answerStr = Array.isArray(rawAnswer) ? rawAnswer.join('') : String(rawAnswer ?? '').trim();
  if (!answerStr) return { error: { row: rowIndex, reason: '缺少必填字段：正确答案(answer)' } };

  // Options
  let options: QuestionOption[] = [];
  if (Array.isArray(raw['options'])) {
    options = (raw['options'] as QuestionOption[]).filter((o) => o && o.key && o.text);
  } else {
    (['A', 'B', 'C', 'D', 'E'] as const).forEach((k) => {
      const txt = getStr(`option${k}`, `选项${k}`, k);
      if (txt) options.push({ key: k, text: txt });
    });
  }
  if (type === 'judge' && options.length === 0) {
    options = [
      { key: 'T', text: '正确（√）' },
      { key: 'F', text: '错误（×）' },
    ];
  }
  if ((type === 'single' || type === 'multiple') && options.length < 2) {
    return { error: { row: rowIndex, reason: `${type === 'single' ? '单选' : '多选'}题至少需要2个选项` } };
  }

  let parsedAnswer: string | string[] = answerStr;
  if (type === 'single') {
    const a = answerStr.toUpperCase().replace(/[^A-E]/g, '');
    if (a.length !== 1) return { error: { row: rowIndex, reason: `单选题答案格式错误: "${answerStr}"` } };
    parsedAnswer = a;
  } else if (type === 'multiple') {
    const arr = Array.from(new Set(answerStr.toUpperCase().replace(/[^A-E]/g, '').split(''))).sort();
    if (arr.length < 1) return { error: { row: rowIndex, reason: `多选题答案格式错误: "${answerStr}"` } };
    parsedAnswer = arr;
  } else if (type === 'judge') {
    const u = answerStr.toUpperCase();
    if (['T', 'TRUE', '√', '对', '正确', '1'].includes(u)) parsedAnswer = 'T';
    else if (['F', 'FALSE', '×', '错', '错误', '0'].includes(u)) parsedAnswer = 'F';
    else return { error: { row: rowIndex, reason: `判断题答案格式错误: "${answerStr}"` } };
  }

  const id = getStr('id', '题目ID') || `imp-${Date.now()}-${rowIndex}`;
  const subjectName = getStr('subject', '所属科目', '科目') || '未分类科目';
  const chapterName = getStr('chapter', '所属章节', '章节') || '默认章节';
  const knowledgePoint = getStr('knowledgePoint', '所属知识点', '知识点') || '通用考点';
  const explanation = getStr('explanation', '答案解析', '解析') || '暂无解析';
  const diffNum = Number(getStr('difficulty', '难度')) || 2;
  const difficulty = Math.min(5, Math.max(1, Math.round(diffNum))) as 1 | 2 | 3 | 4 | 5;
  const freqRaw = getStr('frequencyLevel', '考频等级', '考频').toLowerCase();
  const frequencyLevel: FrequencyLevel =
    freqRaw === 'high' || freqRaw === '高'
      ? 'high'
      : freqRaw === 'low' || freqRaw === '低'
      ? 'low'
      : 'medium';

  const realRaw = getStr('isRealExam', '是否真题', '真题标识').toLowerCase();
  const isRealExam = ['true', '1', '是', '真题', 'yes'].includes(realRaw);
  const yearNum = Number(getStr('year', '出现年份', '年份'));
  const year = yearNum >= 1990 && yearNum <= 2100 ? yearNum : null;
  const sourceFile = getStr('sourceFile', '来源文件') || defaultSource;
  const originalNumber = getStr('originalNumber', '原始题目编号') || `第${rowIndex}题`;
  const pitfall = getStr('pitfall', '易错点');
  const mnemonic = getStr('mnemonic', '记忆口诀');
  const tagsRaw = raw['tags'] ?? raw['标签'];
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.map(String)
    : String(tagsRaw ?? '')
        .split(/[|,，、]/)
        .map((s) => s.trim())
        .filter(Boolean);

  const verRaw = getStr('verifiedStatus', '答案核实状态').toLowerCase();
  const verifiedStatus: VerifiedStatus =
    verRaw === 'pending' || verRaw === '待核实'
      ? 'pending'
      : verRaw === 'ai_draft'
      ? 'ai_draft'
      : 'verified';

  return {
    question: {
      id,
      subjectId: getStr('subjectId'),
      chapterId: getStr('chapterId'),
      subjectName,
      chapterName,
      knowledgePoint,
      type,
      stem,
      options,
      answer: parsedAnswer,
      explanation,
      difficulty,
      frequencyLevel,
      isRealExam,
      year,
      sourceFile,
      originalNumber,
      pitfall,
      mnemonic,
      tags,
      verifiedStatus,
    },
  };
}

export async function importStructuredRows(
  rows: Record<string, unknown>[],
  sourceName: string,
  options: { skipDuplicateStem: boolean; updateExistingById: boolean } = {
    skipDuplicateStem: true,
    updateExistingById: true,
  },
  database: HuaiweiDB = db
): Promise<ImportReport> {
  const report: ImportReport = {
    totalRows: rows.length,
    imported: 0,
    updated: 0,
    duplicatesSkipped: 0,
    errors: [],
  };

  const [existingQuestions, existingSubjects, existingChapters, existingKPs] = await Promise.all([
    database.questions.toArray(),
    database.subjects.toArray(),
    database.chapters.toArray(),
    database.knowledge_points.toArray(),
  ]);

  const stemSet = new Set(existingQuestions.map((q) => normalizeStem(q.stem)));
  const idMap = new Map(existingQuestions.map((q) => [q.id, q]));
  const subjectByName = new Map(existingSubjects.map((s) => [s.name, s]));
  const subjectById = new Map(existingSubjects.map((s) => [s.id, s]));
  const chapterByKey = new Map(existingChapters.map((c) => [`${c.subjectId}::${c.name}`, c]));
  const chapterById = new Map(existingChapters.map((c) => [c.id, c]));
  const kpByKey = new Map(existingKPs.map((k) => [`${k.chapterId}::${k.name}`, k]));

  const now = new Date().toISOString();

  await database.transaction(
    'rw',
    [database.subjects, database.chapters, database.knowledge_points, database.question_sources, database.questions],
    async () => {
      for (let i = 0; i < rows.length; i++) {
        const parsed = parseRawRow(rows[i], i + 1, sourceName);
        if (parsed.error || !parsed.question) {
          report.errors.push(parsed.error ?? { row: i + 1, reason: '解析失败' });
          continue;
        }
        const pq = parsed.question;
        const normStem = normalizeStem(pq.stem!);

        const existingById = idMap.get(pq.id!);
        if (existingById) {
          if (!options.updateExistingById) {
            report.duplicatesSkipped++;
            continue;
          }
          // Preserve existing ID, favorite, aiNotes, and never touch review_cards/attempts
          await database.questions.put({
            ...existingById,
            stem: pq.stem!,
            options: pq.options!,
            answer: pq.answer!,
            explanation: pq.explanation!,
            difficulty: pq.difficulty!,
            frequencyLevel: pq.frequencyLevel!,
            pitfall: pq.pitfall || existingById.pitfall,
            mnemonic: pq.mnemonic || existingById.mnemonic,
            tags: pq.tags?.length ? pq.tags : existingById.tags,
            updatedAt: now,
          });
          report.updated++;
          continue;
        }

        if (options.skipDuplicateStem && stemSet.has(normStem)) {
          report.duplicatesSkipped++;
          continue;
        }

        // Resolve or create subject
        let subId = pq.subjectId && subjectById.has(pq.subjectId) ? pq.subjectId : subjectByName.get(pq.subjectName)?.id;
        if (!subId) {
          subId = `sub-custom-${subjectByName.size + 1}-${Date.now().toString(36).slice(-3)}`;
          const newSub = { id: subId, name: pq.subjectName, order: subjectByName.size + 1 };
          await database.subjects.put(newSub);
          subjectByName.set(newSub.name, newSub);
          subjectById.set(newSub.id, newSub);
        }

        // Resolve or create chapter
        let chId =
          pq.chapterId && chapterById.has(pq.chapterId)
            ? pq.chapterId
            : chapterByKey.get(`${subId}::${pq.chapterName}`)?.id;
        if (!chId) {
          chId = `ch-custom-${chapterByKey.size + 1}-${Date.now().toString(36).slice(-3)}`;
          const newCh = { id: chId, subjectId: subId, name: pq.chapterName, order: chapterByKey.size + 1 };
          await database.chapters.put(newCh);
          chapterByKey.set(`${subId}::${newCh.name}`, newCh);
          chapterById.set(newCh.id, newCh);
        }

        // Resolve or create knowledge point
        let kpId = kpByKey.get(`${chId}::${pq.knowledgePoint!}`)?.id;
        if (!kpId) {
          kpId = `kp-custom-${kpByKey.size + 1}-${Date.now().toString(36).slice(-3)}`;
          const newKp = { id: kpId, subjectId: subId, chapterId: chId, name: pq.knowledgePoint! };
          await database.knowledge_points.put(newKp);
          kpByKey.set(`${chId}::${newKp.name}`, newKp);
        }

        const finalQ: Question = {
          id: pq.id!,
          subjectId: subId,
          chapterId: chId,
          knowledgePointId: kpId,
          knowledgePoint: pq.knowledgePoint!,
          type: pq.type!,
          stem: pq.stem!,
          options: pq.options!,
          answer: pq.answer!,
          explanation: pq.explanation!,
          difficulty: pq.difficulty!,
          frequencyLevel: pq.frequencyLevel!,
          isRealExam: pq.isRealExam!,
          year: pq.year ?? null,
          sourceFile: pq.sourceFile!,
          originalNumber: pq.originalNumber!,
          pitfall: pq.pitfall || '',
          mnemonic: pq.mnemonic || '',
          tags: pq.tags || [],
          verifiedStatus: pq.verifiedStatus || 'verified',
          favorite: false,
          createdAt: now,
          updatedAt: now,
        };

        await database.questions.put(finalQ);
        stemSet.add(normStem);
        idMap.set(finalQ.id, finalQ);
        report.imported++;
      }

      if (report.imported > 0 || report.updated > 0) {
        await database.question_sources.put({
          id: `src-imp-${Date.now()}`,
          name: sourceName,
          type: 'user_import',
          questionCount: report.imported + report.updated,
          importedAt: now,
        });
      }
    }
  );

  return report;
}

export async function parseImportFile(file: File): Promise<Record<string, unknown>[]> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'json') {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.questions)) return parsed.questions;
    throw new Error('JSON 文件必须为题目数组或包含 questions 数组的对象');
  }
  if (ext === 'csv' || ext === 'xlsx' || ext === 'xls') {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
  }
  throw new Error('仅支持 .json / .csv / .xlsx / .xls 结构化题库。Word/PDF/扫描件请先通过线下解析审核后转为结构化表格导入。');
}
