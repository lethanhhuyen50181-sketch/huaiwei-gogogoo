// Vercel Serverless Function: /api/ai-assist
// 安全读取服务端环境变量，绝不将 API Key 暴露给前端浏览器。
// 支持所有 OpenAI 兼容接口（DeepSeek / 通义千问 / Kimi / 智谱 / OpenAI / Gemini 兼容端点）。

interface ReqBody {
  task?: string;
  question?: {
    stem?: string;
    options?: { key: string; text: string }[];
    answer?: string | string[];
    explanation?: string;
    knowledgePoint?: string;
    type?: string;
  };
  userDraft?: string;
}

const TASK_PROMPTS: Record<string, string> = {
  explain: '请用简洁、条理清晰的备考口吻，解析这道淮河水利委员会考试题的核心考点、正确答案依据，以及为什么其他干扰项容易选错。',
  mnemonic: '请为这道题提炼 1–2 句朗朗上口、考前 3 秒就能想起来的记忆口诀，并说明口诀对应的关键得分词。',
  confusing: '请对比辨析这道题涉及的易混淆概念（例如不同水利法规、淮委与地方职责、报告与请示的区别等），列出清晰的对比要点。',
  framework: '请将这道主观题/案例题整理为可直接背诵套用的高分答题框架（分点标号，突出专业水利法规术语与得分结构）。',
  evaluate_subjective: '请对照标准答案，客观评估用户草稿覆盖了哪些关键得分点、遗漏了哪些要点，并给出具体的修改建议（声明此为AI辅助评估，非正式考试评分）。',
};

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: '仅支持 POST 请求' });
  }

  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: '服务端尚未配置 AI_API_KEY 环境变量，请在 Vercel 项目 Settings -> Environment Variables 中添加。',
    });
  }

  const baseUrl = (process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/$/, '');
  const model = process.env.AI_MODEL || 'deepseek-chat';

  try {
    const body: ReqBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const task = body.task || 'explain';

    if (task === 'ping') {
      return res.status(200).json({ ok: true, model, baseUrl });
    }

    const q = body.question || {};
    const optStr = (q.options || []).map((o) => `${o.key}. ${o.text}`).join('\n');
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
      return res.status(upstream.status).json({
        error: `上游模型接口错误 (${upstream.status}): ${errText.slice(0, 200)}`,
      });
    }

    const data = await upstream.json();
    const content = data?.choices?.[0]?.message?.content || '模型未返回有效内容';
    return res.status(200).json({ content, model });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'AI 代理处理异常' });
  }
}
