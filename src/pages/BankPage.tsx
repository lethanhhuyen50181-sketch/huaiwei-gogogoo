import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Database,
  Upload,
  Download,
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { db } from '../db/database';
import {
  QUESTION_TYPE_LABELS,
  type FrequencyLevel,
  type Question,
  type QuestionType,
} from '../types/models';
import { importStructuredRows, parseImportFile, type ImportReport } from '../engines/importEngine';
import { downloadTextFile, exportQuestionsToCsv } from '../engines/backupEngine';

export const BankPage: React.FC = () => {
  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray()) ?? [];
  const chapters = useLiveQuery(() => db.chapters.orderBy('order').toArray()) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray()) ?? [];

  const [search, setSearch] = useState('');
  const [subFilter, setSubFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [realFilter, setRealFilter] = useState<'all' | 'real' | 'mock'>('all');

  // Import state
  const [importOpen, setImportOpen] = useState(false);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [importErr, setImportErr] = useState('');

  // Edit / Create modal state
  const [editing, setEditing] = useState<Question | null>(null);

  const subMap = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return questions.filter((q) => {
      if (subFilter && q.subjectId !== subFilter) return false;
      if (typeFilter && q.type !== typeFilter) return false;
      if (realFilter === 'real' && !q.isRealExam) return false;
      if (realFilter === 'mock' && q.isRealExam) return false;
      if (kw && !q.stem.toLowerCase().includes(kw) && !q.knowledgePoint.toLowerCase().includes(kw) && !q.id.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [questions, search, subFilter, typeFilter, realFilter]);

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportErr('');
    setImportReport(null);
    try {
      const rows = await parseImportFile(file);
      const report = await importStructuredRows(rows, file.name);
      setImportReport(report);
    } catch (err) {
      setImportErr((err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const handleDelete = async (q: Question) => {
    if (!window.confirm(`确定删除题目「${q.id}」吗？\n注意：为保护同知识点题目不被误删，请确认后再删除。`)) return;
    await db.questions.delete(q.id);
  };

  const openNewQuestion = () => {
    const firstSub = subjects[0]?.id || 'sub-hydrology';
    const firstCh = chapters.find((c) => c.subjectId === firstSub)?.id || 'ch-hydro-1';
    setEditing({
      id: `custom-${Date.now()}`,
      subjectId: firstSub,
      chapterId: firstCh,
      knowledgePointId: 'kp-custom',
      knowledgePoint: '自定义考点',
      type: 'single',
      stem: '',
      options: [
        { key: 'A', text: '' },
        { key: 'B', text: '' },
        { key: 'C', text: '' },
        { key: 'D', text: '' },
      ],
      answer: 'A',
      explanation: '',
      difficulty: 2,
      frequencyLevel: 'medium',
      isRealExam: false,
      year: 2026,
      sourceFile: '人工录入',
      originalNumber: '自定义',
      pitfall: '',
      mnemonic: '',
      tags: ['自定义'],
      verifiedStatus: 'verified',
    });
  };

  const saveEditing = async () => {
    if (!editing || !editing.stem.trim()) {
      alert('题干不能为空');
      return;
    }
    await db.questions.put({ ...editing, updatedAt: new Date().toISOString() });
    setEditing(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Database className="w-6 h-6 text-sky-600" />
            题库管理与批量导入
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            当前共 {questions.length} 道题 · 支持 Excel / CSV / JSON 批量导入（自动字段校验与去重，不覆盖学习记录）
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold"
          >
            <Upload className="w-4 h-4" /> 批量导入题库
          </button>
          <button
            onClick={openNewQuestion}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-semibold"
          >
            <Plus className="w-4 h-4" /> 新增题目
          </button>
          <button
            onClick={() => downloadTextFile(`huaiwei-questions-${Date.now()}.csv`, exportQuestionsToCsv(filtered), 'text/csv;charset=utf-8')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs sm:text-sm font-semibold"
          >
            <Download className="w-4 h-4" /> 导出 CSV
          </button>
        </div>
      </div>

      {/* Import Drawer */}
      {importOpen && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border-2 border-sky-500/40 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-sky-600" />
              结构化题库批量导入（.xlsx / .csv / .json）
            </h2>
            <button onClick={() => setImportOpen(false)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            支持 Excel/CSV/JSON 批量导入，导入时自动执行<strong>字段检查、答案格式校验、重复题干识别</strong>并生成详细报告；同一题目 ID 更新时严格保留你的 FSRS 记忆卡片和答题历史。
            <br />
            <em>说明：Word、PDF、扫描图片请先通过线下解析脚本或人工审核转为结构化表格后导入，避免自动解析引入错漏答案。</em>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold">
              <Upload className="w-4 h-4" />
              选择本地文件导入
              <input type="file" accept=".json,.csv,.xlsx,.xls" onChange={handleFileImport} className="hidden" />
            </label>
            <a
              href="/templates/question-import-template.csv"
              download
              className="text-xs text-sky-600 hover:underline font-medium"
            >
              下载 CSV 导入模板
            </a>
            <a
              href="/templates/question-import-template.json"
              download
              className="text-xs text-sky-600 hover:underline font-medium"
            >
              下载 JSON 导入模板
            </a>
          </div>

          {importErr && (
            <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" /> {importErr}
            </div>
          )}

          {importReport && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                导入完成报告：共扫描 {importReport.totalRows} 行 · 新增 {importReport.imported} 题 · 更新 {importReport.updated} 题 · 跳过重复 {importReport.duplicatesSkipped} 题 · 校验失败 {importReport.errors.length} 条
              </div>
              {importReport.errors.length > 0 && (
                <ul className="list-disc pl-5 text-rose-600 dark:text-rose-400 max-h-32 overflow-y-auto">
                  {importReport.errors.map((er, i) => (
                    <li key={i}>第 {er.row} 行：{er.reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-3 text-sm">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索题干、知识点或题目ID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
        <select
          value={subFilter}
          onChange={(e) => setSubFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
        >
          <option value="">全部科目</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <div className="flex gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-sm"
          >
            <option value="">全部题型</option>
            {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
              <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>
            ))}
          </select>
          <select
            value={realFilter}
            onChange={(e) => setRealFilter(e.target.value as 'all' | 'real' | 'mock')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-sm"
          >
            <option value="all">真题+模拟</option>
            <option value="real">仅真题</option>
            <option value="mock">仅补充/模拟</option>
          </select>
        </div>
      </div>

      {/* Question List */}
      <div className="space-y-2.5">
        <div className="text-xs text-slate-500 px-1">
          共筛选出 <strong>{filtered.length}</strong> 道题（当前展示前 60 条，可通过关键词缩小范围）
        </div>
        {filtered.slice(0, 60).map((q) => (
          <div
            key={q.id}
            className="bg-white dark:bg-slate-900 rounded-xl p-4 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
          >
            <div className="space-y-1.5 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300 font-semibold">
                  {QUESTION_TYPE_LABELS[q.type]}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {subMap.get(q.subjectId) || q.subjectId}
                </span>
                {q.isRealExam && q.year && (
                  <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                    {q.year}年真题
                  </span>
                )}
                <span className="text-slate-400">{q.knowledgePoint} · {q.id}</span>
              </div>
              <div className="text-sm font-medium line-clamp-2">{q.stem}</div>
              <div className="text-xs text-slate-500">
                答案：<strong className="text-emerald-700 dark:text-emerald-400">{Array.isArray(q.answer) ? q.answer.join('') : q.answer.slice(0, 60)}</strong>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => setEditing(q)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="编辑题目"
              >
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleDelete(q)}
                className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                title="删除题目"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Edit / Create Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setEditing(null)}>
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full max-h-[88vh] overflow-y-auto p-5 space-y-3.5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-base">编辑 / 新增题目（ID: {editing.id}）</h3>
              <button onClick={() => setEditing(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">科目</label>
                <select
                  value={editing.subjectId}
                  onChange={(e) => setEditing({ ...editing, subjectId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                >
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">题型</label>
                <select
                  value={editing.type}
                  onChange={(e) => setEditing({ ...editing, type: e.target.value as QuestionType })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                >
                  {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                    <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">知识点</label>
                <input
                  value={editing.knowledgePoint}
                  onChange={(e) => setEditing({ ...editing, knowledgePoint: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">考频等级</label>
                <select
                  value={editing.frequencyLevel}
                  onChange={(e) => setEditing({ ...editing, frequencyLevel: e.target.value as FrequencyLevel })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                >
                  <option value="high">高频</option>
                  <option value="medium">中频</option>
                  <option value="low">低频</option>
                </select>
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-500 mb-1">题干（支持 $LaTeX$ 公式）</label>
              <textarea
                rows={3}
                value={editing.stem}
                onChange={(e) => setEditing({ ...editing, stem: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-sm"
              />
            </div>

            {(editing.type === 'single' || editing.type === 'multiple') && (
              <div className="space-y-1.5 text-xs">
                <label className="block text-slate-500">选项（A–D）</label>
                {editing.options.map((o, idx) => (
                  <div key={o.key} className="flex items-center gap-2">
                    <span className="font-bold w-5">{o.key}.</span>
                    <input
                      value={o.text}
                      onChange={(e) => {
                        const next = [...editing.options];
                        next[idx] = { ...o, text: e.target.value };
                        setEditing({ ...editing, options: next });
                      }}
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-1.5"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="text-xs">
              <label className="block text-slate-500 mb-1">正确答案（多选直接写如 ABCD）</label>
              <input
                value={Array.isArray(editing.answer) ? editing.answer.join('') : editing.answer}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    answer: editing.type === 'multiple' ? e.target.value.toUpperCase().replace(/[^A-E]/g, '').split('') : e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
              />
            </div>

            <div className="text-xs">
              <label className="block text-slate-500 mb-1">答案解析</label>
              <textarea
                rows={3}
                value={editing.explanation}
                onChange={(e) => setEditing({ ...editing, explanation: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">易错点</label>
                <input
                  value={editing.pitfall}
                  onChange={(e) => setEditing({ ...editing, pitfall: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">记忆口诀</label>
                <input
                  value={editing.mnemonic}
                  onChange={(e) => setEditing({ ...editing, mnemonic: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
                取消
              </button>
              <button onClick={saveEditing} className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold">
                保存题目
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
