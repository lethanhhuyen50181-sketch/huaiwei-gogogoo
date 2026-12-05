# 淮委学习gogogoo · 智能刷题与 FSRS 记忆复习平台

融合 **粉笔类刷题 + Anki FSRS 间隔重复 + 历年真题考频分析 + 模拟考试 + AI 助教** 的离线优先 PWA 个人智能备考平台，已预置从你的本地资料中提取的 **266 道真实淮河委备考题库**（含 2021–2025 年 5 套完整真题 260 题 + 6 道水文条例/事业单位人事管理/计算公式补充题）。

## 一、技术栈与项目结构
- **前端**：React 19 + TypeScript + Vite + Tailwind CSS v4 + Lucide Icons + Recharts + KaTeX
- **离线数据库**：IndexedDB（Dexie.js），包含 12 张规范化数据表（`subjects`, `chapters`, `knowledge_points`, `questions`, `question_sources`, `attempts`, `review_cards`, `review_logs`, `exams`, `exam_answers`, `study_plans`, `user_settings`）
- **间隔重复算法**：官方开源 `ts-fsrs`（FSRS 自适应算法）+ 可自定义节点的艾宾浩斯固定间隔算法
- **PWA 离线能力**：`vite-plugin-pwa` + Workbox Service Worker，支持 Windows / Android / iPhone Safari 离线刷题与桌面安装
- **题库导入导出**：SheetJS（`.xlsx` / `.csv`）+ JSON 全量备份与恢复

```text
huaiwei-gogogoo/
├── public/
│   ├── data/huaiwei-seed.json               # 预置 266 道淮河委真题与补充题库
│   ├── templates/                           # CSV / JSON 题库批量导入模板
│   └── pwa-icon.svg                         # PWA 应用图标
├── src/
│   ├── types/models.ts                      # 12 张数据表类型定义
│   ├── db/database.ts                       # Dexie IndexedDB 数据库与初始化
│   ├── engines/
│   │   ├── reviewEngine.ts                  # FSRS + 艾宾浩斯 + 每日队列 + 客观题评分
│   │   ├── importEngine.ts                  # Excel/CSV/JSON 导入校验与去重
│   │   └── backupEngine.ts                  # 全量备份恢复 + CSV导出 + 安全AI代理
│   ├── components/                          # Layout / QuestionCard / MathText
│   ├── pages/                               # 首页/复习/刷题/题库/模考/错题/统计/计划/设置
│   └── tests/core.test.ts                   # Vitest 自动化核心测试
└── vite.config.ts                           # Vite + Tailwind + PWA 配置
```

## 二、本地运行说明
```powershell
cd "D:\My computer\Desktop\长江科学院\淮河水利委员会考试资料\huaiwei-gogogoo"
npm install
npm run dev
```
打开终端提示的地址（默认 `http://localhost:5173`）即可使用；手机与电脑在同一 Wi-Fi 下，可执行 `npm run dev -- --host` 后用手机访问电脑局域网 IP。

运行自动化测试与生产构建：
```powershell
npx vitest run
npm run build
```

## 三、线上部署说明（手机随时访问）
推荐免费静态托管平台（自动提供 HTTPS，支持 PWA 安装与离线缓存）：
1. **Vercel / Netlify / Cloudflare Pages**：
   - 将 `huaiwei-gogogoo` 目录推送到 GitHub 仓库（或直接拖拽 `dist/` 目录到 Netlify Drop）。
   - Build Command：`npm run build`
   - Output Directory：`dist`
   - 配置 SPA 路由回退（所有路径重定向到 `/index.html`）。

## 四、手机添加桌面快捷方式（PWA 安装）
- **iPhone Safari**：用 Safari 打开部署后的网址 → 点击底部「分享」图标（向上箭头）→ 选择「**添加到主屏幕**」→ 即可像原生 App 一样全屏离线刷题。
- **Android Chrome / Edge**：打开网址 → 点击右上角菜单「⋮」→ 选择「**安装应用**」或「**添加到主屏幕**」。
- **Windows Edge / Chrome**：地址栏右侧点击「安装应用」图标即可创建桌面独立窗口。

## 五、备份与恢复说明
- 进入左侧/底部导航栏的 **「个人设置」** → 点击 **「导出全量 JSON 备份」**，可将全部 12 张表（含自建题库、FSRS 记忆卡片、错题本、模考记录、学习计划）打包保存。
- 换手机或重装浏览器时，点击 **「合并恢复备份」**（保留现有记录并合并）或 **「覆盖恢复备份」** 即可完整恢复。
