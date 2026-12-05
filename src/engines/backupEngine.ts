import { db, type HuaiweiDB } from '../db/database';
import type { Question, UserSettings } from '../types/models';

export interface FullBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  app: 'huaiwei-gogogoo';
  tables: {
    subjects: unknown[];
    chapters: unknown[];
    knowledge_points: unknown[];
    questions: unknown[];
    question_sources: unknown[];
    attempts: unknown[];
    review_cards: unknown[];
    review_logs: unknown[];
    exams: unknown[];
    exam_answers: unknown[];
    study_plans: unknown[];
    user_settings: unknown[];
  };
}

export async function exportFullBackup(database: HuaiweiDB = db): Promise<FullBackupPayload> {
  const [
    subjects,
    chapters,
    knowledge_points,
    questions,
    question_sources,
    attempts,
    review_cards,
    review_logs,
    exams,
    exam_answers,
    study_plans,
    user_settings,
  ] = await Promise.all([
    database.subjects.toArray(),
    database.chapters.toArray(),
    database.knowledge_points.toArray(),
    database.questions.toArray(),
    database.question_sources.toArray(),
    database.attempts.toArray(),
    database.review_cards.toArray(),
    database.review_logs.toArray(),
    database.exams.toArray(),
    database.exam_answers.toArray(),
    database.study_plans.toArray(),
    database.user_settings.toArray(),
  ]);

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'huaiwei-gogogoo',
    tables: {
      subjects,
      chapters,
      knowledge_points,
      questions,
      question_sources,
      attempts,
      review_cards,
      review_logs,
      exams,
      exam_answers,
      study_plans,
      user_settings,
    },
  };
}

export async function restoreFullBackup(
  payload: FullBackupPayload,
  mode: 'merge' | 'replace' = 'merge',
  database: HuaiweiDB = db
): Promise<{ restoredQuestions: number; restoredCards: number; restoredAttempts: number }> {
  if (!payload || payload.app !== 'huaiwei-gogogoo' || !payload.tables) {
    throw new Error('备份文件格式无效，请选择由「淮委学习gogogoo」导出的 JSON 备份文件。');
  }

  const t = payload.tables;
  await database.transaction(
    'rw',
    [
      database.subjects,
      database.chapters,
      database.knowledge_points,
      database.questions,
      database.question_sources,
      database.attempts,
      database.review_cards,
      database.review_logs,
      database.exams,
      database.exam_answers,
      database.study_plans,
      database.user_settings,
    ],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          database.subjects.clear(),
          database.chapters.clear(),
          database.knowledge_points.clear(),
          database.questions.clear(),
          database.question_sources.clear(),
          database.attempts.clear(),
          database.review_cards.clear(),
          database.review_logs.clear(),
          database.exams.clear(),
          database.exam_answers.clear(),
          database.study_plans.clear(),
          database.user_settings.clear(),
        ]);
      }

      if (t.subjects?.length) await database.subjects.bulkPut(t.subjects as never[]);
      if (t.chapters?.length) await database.chapters.bulkPut(t.chapters as never[]);
      if (t.knowledge_points?.length) await database.knowledge_points.bulkPut(t.knowledge_points as never[]);
      if (t.questions?.length) await database.questions.bulkPut(t.questions as never[]);
      if (t.question_sources?.length) await database.question_sources.bulkPut(t.question_sources as never[]);
      if (t.review_cards?.length) await database.review_cards.bulkPut(t.review_cards as never[]);
      if (t.exams?.length) await database.exams.bulkPut(t.exams as never[]);
      if (t.study_plans?.length) await database.study_plans.bulkPut(t.study_plans as never[]);
      if (t.user_settings?.length) await database.user_settings.bulkPut(t.user_settings as never[]);

      // For auto-increment tables, avoid duplicate attemptUid on merge
      if (t.attempts?.length) {
        for (const a of t.attempts as { attemptUid?: string }[]) {
          if (mode === 'merge' && a.attemptUid) {
            const exists = await database.attempts.where('attemptUid').equals(a.attemptUid).first();
            if (exists) continue;
          }
          const copy = { ...(a as Record<string, unknown>) };
          delete copy.id;
          await database.attempts.add(copy as never);
        }
      }
      if (t.review_logs?.length && mode === 'replace') {
        await database.review_logs.bulkAdd(
          (t.review_logs as Record<string, unknown>[]).map(({ id: _id, ...rest }) => rest as never)
        );
      }
      if (t.exam_answers?.length && mode === 'replace') {
        await database.exam_answers.bulkAdd(
          (t.exam_answers as Record<string, unknown>[]).map(({ id: _id, ...rest }) => rest as never)
        );
      }
    }
  );

  return {
    restoredQuestions: t.questions?.length ?? 0,
    restoredCards: t.review_cards?.length ?? 0,
    restoredAttempts: t.attempts?.length ?? 0,
  };
}

export function exportQuestionsToCsv(questions: Question[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const header = [
    'id',
    'subjectId',
    'chapterId',
    'knowledgePoint',
    'type',
    'stem',
    'optionA',
    'optionB',
    'optionC',
    'optionD',
    'optionE',
    'answer',
    'explanation',
    'difficulty',
    'frequencyLevel',
    'isRealExam',
    'year',
    'sourceFile',
    'pitfall',
    'mnemonic',
    'tags',
    'verifiedStatus',
  ];
  const lines = [header.join(',')];
  for (const q of questions) {
    const optMap = new Map(q.options.map((o) => [o.key, o.text]));
    lines.push(
      [
        q.id,
        q.subjectId,
        q.chapterId,
        q.knowledgePoint,
        q.type,
        q.stem,
        optMap.get('A') ?? '',
        optMap.get('B') ?? '',
        optMap.get('C') ?? '',
        optMap.get('D') ?? '',
        optMap.get('E') ?? '',
        Array.isArray(q.answer) ? q.answer.join('') : q.answer,
        q.explanation,
        q.difficulty,
        q.frequencyLevel,
        q.isRealExam,
        q.year ?? '',
        q.sourceFile,
        q.pitfall,
        q.mnemonic,
        q.tags.join('|'),
        q.verifiedStatus,
      ]
        .map(esc)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Optional AI Assistant client: strictly calls user's secure backend proxy (never stores API key in frontend).
// Provides structured offline heuristic assistance when no proxy is configured.
export type AiTaskType = 'explain' | 'mnemonic' | 'confusing' | 'framework' | 'evaluate_subjective';

export async function requestAiAssist(
  q: Question,
  task: AiTaskType,
  settings: UserSettings,
  userDraft?: string
): Promise<{ source: 'remote_ai' | 'offline_assistant'; content: string }> {
  const proxy = settings.aiProxyUrl?.trim();
  if (proxy && (proxy.startsWith('http') || proxy.startsWith('/'))) {
    try {
      const resp = await fetch(proxy, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task,
          question: {
            stem: q.stem,
            options: q.options,
            answer: q.answer,
            explanation: q.explanation,
            knowledgePoint: q.knowledgePoint,
            type: q.type,
          },
          userDraft,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || `AI 代理返回状态 ${resp.status}`);
      return {
        source: 'remote_ai',
        content: String(data.content || data.text || JSON.stringify(data)),
      };
    } catch (err) {
      return {
        source: 'offline_assistant',
        content: `【远程AI代理调用失败：${(err as Error).message}，已自动切换本地辅助分析】\n\n` + buildOfflineAiHelp(q, task, userDraft),
      };
    }
  }
  return {
    source: 'offline_assistant',
    content: buildOfflineAiHelp(q, task, userDraft),
  };
}

function buildOfflineAiHelp(q: Question, task: AiTaskType, userDraft?: string): string {
  const ansText = Array.isArray(q.answer) ? q.answer.join('、') : q.answer;
  if (task === 'explain') {
    return `【核心考点】${q.knowledgePoint}（考频：${q.frequencyLevel === 'high' ? '高频' : q.frequencyLevel === 'medium' ? '中频' : '低频'}）\n【标准答案】${ansText}\n【要点拆解】${q.explanation}\n【避坑提示】${q.pitfall || '注意审清题干关键词（如“不包括”“首要”“负责总责”等限定词）。'}`;
  }
  if (task === 'mnemonic') {
    if (q.mnemonic) return `【考前速记口诀】${q.mnemonic}\n【关联考点】${q.knowledgePoint}`;
    const keywords = q.explanation
      .replace(/[，。；：、“”（）()《》]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && w.length <= 6)
      .slice(0, 4);
    return `【速记关键词提炼】${keywords.join(' → ') || q.knowledgePoint}\n建议用首字串联法记忆本题核心逻辑：先记“${q.knowledgePoint}”，再对应正确答案「${ansText}」。`;
  }
  if (task === 'confusing') {
    return `【易混淆概念辨析】\n1. 正确定位：${q.knowledgePoint}\n2. 常见干扰陷阱：${q.pitfall || '命题常将“流域管理机构职责”与“国务院水利部/地方政府职责”混淆，或将“报告”与“请示”规则互换。'}\n3. 核实建议：将本题与同知识点下的历年真题对比记忆。`;
  }
  if (task === 'framework') {
    return `【主观题高分答题框架（辅助参考）】\n一、总领定性：明确核心主题（${q.knowledgePoint}）与适用依据。\n二、分条展开：采用“1/2/3 + 动词开头”的条理化写法，紧扣材料关键词。\n三、规范收尾：公文类严守“标题+主送+正文+落款+日期”；案例类落实“定性引法 → 执法措施 → 长效监管”。`;
  }
  // evaluate_subjective
  if (!userDraft || !userDraft.trim()) {
    return '【辅助评估】请先在作答区输入你的答案草稿，再点击评估以对比核心采分关键词。';
  }
  const refTokens = Array.from(
    new Set(
      (ansText + ' ' + q.explanation)
        .replace(/[，。；：、“”（）()《》\n\r\d\.]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
    )
  ).slice(0, 12);
  const hit = refTokens.filter((t) => userDraft.includes(t));
  const missed = refTokens.filter((t) => !userDraft.includes(t)).slice(0, 6);
  const ratio = refTokens.length > 0 ? Math.round((hit.length / refTokens.length) * 100) : 50;
  return `【主观题辅助评估（非正式评分，仅供参考）】\n• 关键词覆盖参考度：约 ${ratio}%（命中 ${hit.length}/${refTokens.length} 个核心词）\n• 已覆盖要点：${hit.join('、') || '暂无直接命中，请核对专业术语表达'}\n• 建议补充要点：${missed.join('、') || '核心术语覆盖较完整'}\n• 提示：请结合下方已核实参考答案进行人工自评打分。`;
}
