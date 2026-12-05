import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Settings, Download, Upload, Bell, Cloud, ShieldCheck, RefreshCw } from 'lucide-react';
import { db, DEFAULT_SETTINGS, ensureInitialized } from '../db/database';
import { downloadTextFile, exportFullBackup, restoreFullBackup } from '../engines/backupEngine';

export const SettingsPage: React.FC = () => {
  const settings = useLiveQuery(() => db.user_settings.get('default')) ?? DEFAULT_SETTINGS;
  const [statusMsg, setStatusMsg] = useState('');
  const [intervalsText, setIntervalsText] = useState(settings.ebbinghausIntervals.join(','));

  const save = async (patch: Partial<typeof settings>) => {
    await db.user_settings.put({ ...settings, ...patch, updatedAt: new Date().toISOString() });
    setStatusMsg('设置已自动保存到本地数据库');
    setTimeout(() => setStatusMsg(''), 2500);
  };

  const handleExportBackup = async () => {
    const data = await exportFullBackup();
    downloadTextFile(
      `huaiwei-gogogoo-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(data, null, 2)
    );
    setStatusMsg('完整学习数据与题库备份已导出！');
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>, mode: 'merge' | 'replace') => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      const res = await restoreFullBackup(payload, mode);
      setStatusMsg(`恢复成功（${mode === 'merge' ? '合并' : '覆盖'}模式）：题库 ${res.restoredQuestions} 题，记忆卡 ${res.restoredCards} 张，答题记录 ${res.restoredAttempts} 条`);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const requestNotification = async () => {
    if (!('Notification' in window)) {
      alert('当前浏览器不支持桌面通知，系统仍会在首页明确展示到期复习任务。');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      await save({ notificationsEnabled: true });
      new Notification('淮委学习gogogoo', { body: '复习提醒已开启！记得每日优先完成到期卡片。' });
    } else {
      alert('通知权限未授予，可在浏览器地址栏左侧重新开启。');
    }
  };

  const testCloudSync = async () => {
    if (!settings.supabaseUrl || !settings.supabaseAnonKey) {
      alert('请先填写 Supabase Project URL 和 Anon Key。未配置云端时，所有数据安全保存在本地 IndexedDB。');
      return;
    }
    try {
      const resp = await fetch(`${settings.supabaseUrl.replace(/\/$/, '')}/rest/v1/`, {
        headers: { apikey: settings.supabaseAnonKey },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      await save({ syncEnabled: true, lastSyncAt: new Date().toISOString() });
      setStatusMsg('云端端点连通正常（请确保已在 Supabase 中启用 RLS 用户数据隔离）');
    } catch (err) {
      alert(`同步连接失败：${(err as Error).message}。请检查网络与密钥配置，系统绝不伪造同步成功。`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Settings className="w-6 h-6 text-sky-600" />
            个人设置、备份恢复与同步
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            离线优先架构，所有学习记录、错题和 FSRS 进度持久化保存在本地 IndexedDB。
          </p>
        </div>
        {statusMsg && (
          <span className="text-xs px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 font-medium">
            {statusMsg}
          </span>
        )}
      </div>

      {/* Display & Practice */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4 text-sm">
        <h2 className="font-bold">界面与刷题偏好</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">外观主题</label>
            <select
              value={settings.theme}
              onChange={(e) => save({ theme: e.target.value as 'light' | 'dark' | 'system' })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
            >
              <option value="light">浅色模式</option>
              <option value="dark">深色模式</option>
              <option value="system">跟随系统</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">题目字体大小</label>
            <select
              value={settings.fontSize}
              onChange={(e) => save({ fontSize: e.target.value as 'sm' | 'md' | 'lg' | 'xl' })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
            >
              <option value="sm">紧凑 (14px)</option>
              <option value="md">标准 (16px)</option>
              <option value="lg">大号 (18px)</option>
              <option value="xl">特大 (20px)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">每日最大新题量 / 最大复习量</label>
            <div className="flex gap-2">
              <input
                type="number"
                value={settings.dailyMaxNew}
                onChange={(e) => save({ dailyMaxNew: Number(e.target.value) })}
                className="w-1/2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
              />
              <input
                type="number"
                value={settings.dailyMaxReview}
                onChange={(e) => save({ dailyMaxReview: Number(e.target.value) })}
                className="w-1/2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-slate-500 mb-1">固定间隔复习节点（天数，逗号分隔）</label>
            <div className="flex gap-2">
              <input
                value={intervalsText}
                onChange={(e) => setIntervalsText(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
              />
              <button
                onClick={() => {
                  const arr = intervalsText
                    .split(/[,，]/)
                    .map((s) => Number(s.trim()))
                    .filter((n) => !Number.isNaN(n) && n >= 0);
                  if (arr.length >= 2) save({ ebbinghausIntervals: arr });
                }}
                className="px-3 py-1.5 rounded-xl bg-sky-600 text-white font-semibold"
              >
                应用
              </button>
            </div>
          </div>
          <div className="flex flex-col justify-center gap-2">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.multiPartialCredit}
                onChange={(e) => save({ multiPartialCredit: e.target.checked })}
                className="accent-sky-600"
              />
              多选题少选给予部分得分（默认关闭，遵循淮委严格0分规则）
            </label>
            <button
              onClick={requestNotification}
              className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium"
            >
              <Bell className="w-3.5 h-3.5 text-sky-600" />
              {settings.notificationsEnabled ? '浏览器复习提醒已开启' : '开启浏览器复习提醒'}
            </button>
          </div>
        </div>
      </div>

      {/* Backup & Restore */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="font-bold text-sm flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          数据备份、迁移与恢复（含 12 张完整数据表）
        </h2>
        <div className="flex flex-wrap gap-2.5 text-xs">
          <button
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold"
          >
            <Download className="w-4 h-4" /> 导出全量 JSON 备份
          </button>
          <label className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
            <Upload className="w-4 h-4" /> 合并恢复备份（推荐）
            <input type="file" accept=".json" onChange={(e) => handleRestoreBackup(e, 'merge')} className="hidden" />
          </label>
          <label className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold">
            <Upload className="w-4 h-4" /> 覆盖恢复备份
            <input type="file" accept=".json" onChange={(e) => handleRestoreBackup(e, 'replace')} className="hidden" />
          </label>
          <button
            onClick={async () => {
              const res = await ensureInitialized();
              setStatusMsg(`已检查并校验内置淮委题库，当前共 ${res.questionCount} 题`);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold"
          >
            <RefreshCw className="w-4 h-4" /> 校验内置题库
          </button>
        </div>
      </div>

      {/* Optional AI Proxy & Cloud Sync */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
        <h2 className="font-bold text-sm flex items-center gap-1.5">
          <Cloud className="w-4 h-4 text-indigo-600" />
          可选扩展：安全 AI 服务端代理 & Supabase 跨设备同步
        </h2>
        <div className="space-y-2">
          <label className="block text-slate-500">
            AI 助教后端代理接口（部署到 Vercel 后只需填 <code className="text-sky-600 font-bold">/api/ai-assist</code>，API Key 安全存放在 Vercel 环境变量中；留空时自动使用本地离线辅助）
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              value={settings.aiProxyUrl}
              onChange={(e) => save({ aiProxyUrl: e.target.value })}
              placeholder="/api/ai-assist"
              className="flex-1 min-w-[200px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
            <button
              onClick={() => save({ aiProxyUrl: '/api/ai-assist' })}
              className="px-3 py-2 rounded-xl bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-900/40 dark:text-sky-300 font-semibold"
            >
              一键填入 /api/ai-assist
            </button>
            <button
              onClick={async () => {
                const url = settings.aiProxyUrl?.trim() || '/api/ai-assist';
                try {
                  const r = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ task: 'ping' }),
                  });
                  const d = await r.json().catch(() => ({}));
                  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
                  setStatusMsg(`AI 代理连通成功！当前模型：${d.model || '已就绪'}`);
                } catch (err) {
                  alert(`AI 代理测试失败：${(err as Error).message}`);
                }
              }}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-semibold"
            >
              测试 AI 连通
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-slate-500 mb-1">Supabase URL（可选）</label>
            <input
              value={settings.supabaseUrl}
              onChange={(e) => save({ supabaseUrl: e.target.value })}
              placeholder="https://xxxx.supabase.co"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Supabase Anon Key（可选）</label>
            <input
              type="password"
              value={settings.supabaseAnonKey}
              onChange={(e) => save({ supabaseAnonKey: e.target.value })}
              placeholder="eyJhbGci..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
        </div>
        <button
          onClick={testCloudSync}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
        >
          测试云端连接状态
        </button>
      </div>
    </div>
  );
};
