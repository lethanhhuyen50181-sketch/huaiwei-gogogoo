import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function localAiProxyPlugin(env: Record<string, string>): Plugin {
  const TASK_PROMPTS: Record<string, string> = {
    explain: '请用简洁、条理清晰的备考口吻，解析这道淮河水利委员会考试题的核心考点、正确答案依据，以及为什么其他干扰项容易选错。',
    mnemonic: '请为这道题提炼 1–2 句朗朗上口、考前 3 秒就能想起来的记忆口诀，并说明口诀对应的关键得分词。',
    confusing: '请对比辨析这道题涉及的易混淆概念（例如不同水利法规、淮委与地方职责、报告与请示的区别等），列出清晰的对比要点。',
    framework: '请将这道主观题/案例题整理为可直接背诵套用的高分答题框架（分点标号，突出专业水利法规术语与得分结构）。',
    evaluate_subjective: '请对照标准答案，客观评估用户草稿覆盖了哪些关键得分点、遗漏了哪些要点，并给出具体的修改建议（声明此为AI辅助评估，非正式考试评分）。',
  };

  return {
    name: 'local-ai-proxy',
    configureServer(server) {
      server.middlewares.use('/api/ai-assist', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (req.method === 'OPTIONS') {
          res.statusCode = 200;
          res.end();
          return;
        }
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: '仅支持 POST 请求' }));
          return;
        }
        const apiKey = env.AI_API_KEY || process.env.AI_API_KEY;
        const baseUrl = (env.AI_BASE_URL || process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/$/, '');
        const model = env.AI_MODEL || process.env.AI_MODEL || 'deepseek-chat';
        if (!apiKey) {
          res.statusCode = 503;
          res.end(JSON.stringify({ error: '未配置服务端 AI_API_KEY（请检查 .env.local）' }));
          return;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');
          const task = body.task || 'explain';
          if (task === 'ping') {
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, model, baseUrl }));
            return;
          }

          const q = body.question || {};
          const optStr = (q.options || []).map((o: { key: string; text: string }) => `${o.key}. ${o.text}`).join('\n');
          const ansStr = Array.isArray(q.answer) ? q.answer.join('、') : q.answer || '';
          const userPrompt = [
            TASK_PROMPTS[task] || TASK_PROMPTS.explain,
            '',
            `【知识点】${q.knowledgePoint || '未知'}`,
            `【题干】${q.stem || ''}`,
            optStr ? `【选项】\n${optStr}` : '',
            `【已核实标准答案】${ansStr}`,
            q.explanation ? `【参考解析】${q.explanation}` : '',
            body.userDraft ? `【用户作答草稿】\n${body.userDraft}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          const upstream = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.3,
              messages: [
                {
                  role: 'system',
                  content:
                    '你是「淮委学习gogogoo」的智能备考助教，熟悉中国水利法律法规（水法、防洪法、水文条例等）、淮河水利委员会院情与流域概况、党政机关公文写作及事业单位人事管理。你的回答仅作为辅助学习参考，不得否定或篡改已核实的标准答案。',
                },
                { role: 'user', content: userPrompt },
              ],
            }),
          });

          if (!upstream.ok) {
            const errText = await upstream.text();
            res.statusCode = upstream.status;
            res.end(JSON.stringify({ error: `上游模型接口错误 (${upstream.status}): ${errText.slice(0, 200)}` }));
            return;
          }
          const data = (await upstream.json()) as any;
          const content = data?.choices?.[0]?.message?.content || '模型未返回有效内容';
          res.statusCode = 200;
          res.end(JSON.stringify({ content, model }));
        } catch (err: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: err?.message || '本地 AI 代理异常' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      tailwindcss(),
      localAiProxyPlugin(env),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'pwa-icon.svg',
          'data/huaiwei-seed.json',
          'templates/question-import-template.csv',
          'templates/question-import-template.json',
        ],
        manifest: {
          name: '淮委学习gogogoo - 智能刷题与记忆复习平台',
          short_name: '淮委gogogoo',
          description: '淮河水利委员会备考智能刷题、FSRS间隔重复、错题本、历年真题考频分析与模拟考试离线优先PWA平台',
          theme_color: '#0284c7',
          background_color: '#f8fafc',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: 'pwa-icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,json,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /\/data\/.*\.json$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'huaiwei-seed-data',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
          ],
        },
      }),
    ],
  };
});
