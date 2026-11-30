import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeField(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, maxLen);
}

function isSafeHttpUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractGroundingSources(
  response: unknown
): Array<{ title: string; uri: string }> {
  const res = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = res?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: Array<{ title: string; uri: string }> = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({
        title: sanitizeField(title || uri, 180),
        uri,
      });
    }
  }
  return sources;
}

function extractJsonBlock(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, geminiConfigured: !!getGeminiClient() });
  });

  app.post('/api/firmware-search', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح Gemini API غير مُعد على الخادم. يرجى إضافته في Settings > Secrets.',
      });
      return;
    }

    const vid = sanitizeField(req.body?.vid, 16);
    const pid = sanitizeField(req.body?.pid, 16);
    const manufacturer = sanitizeField(req.body?.manufacturer, 80);
    const product = sanitizeField(req.body?.product, 80);
    const controller = sanitizeField(req.body?.controller, 80);
    const serial = sanitizeField(req.body?.serial, 80);

    if (!vid && !pid && !controller && !product && !manufacturer) {
      res.status(400).json({
        error: 'يرجى إدخال معرف VID/PID أو اسم المتحكم أو الموديل لإجراء البحث الحقيقي.',
      });
      return;
    }

    const queryDetails = [
      vid ? `VID: ${vid}` : '',
      pid ? `PID: ${pid}` : '',
      manufacturer ? `Manufacturer: ${manufacturer}` : '',
      product ? `Product: ${product}` : '',
      controller ? `Controller: ${controller}` : '',
      serial ? `Serial: ${serial}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `ابحث في الويب عن ملف السوفت وير / أداة الصيانة الأصلية (MPTool / Firmware) المطابقة لبيانات الفلاشة التالية:
${queryDetails}

التزم الصرامة المطلقة في التحقق:
- إذا لم تجد اسم ملف سوفت وير أو رقم إصدار أو سنة إصدار مؤكدة بشكل صريح في نتائج البحث الحية، يجب كتابة القيمة الحرفية: "غير محدد بدقة" بدون أي تخمين أو تأليف.
- أرجع الإجابة بصيغة JSON داخل كتلة \`\`\`json فقط بالهيكل التالي:
{
  "firmwareFileName": "اسم الملف الدقيق من نتائج البحث أو غير محدد بدقة",
  "version": "رقم الإصدار الدقيق من نتائج البحث أو غير محدد بدقة",
  "releaseYear": "سنة الإصدار الدقيقة من نتائج البحث أو غير محدد بدقة",
  "controllerNotes": "معلومات المتحكم أو الشركة المصنعة المؤكدة من البحث",
  "summaryAr": "ملخص تقني واضح بالعربية لما تم العثور عليه في المصادر الحية"
}`,
        config: {
          systemInstruction:
            'You are a hardware storage firmware researcher. NEVER fabricate, guess, or extrapolate firmware filenames, versions, or years. Use Google Search results strictly. If a field is not explicitly present in the live search results, output exactly "غير محدد بدقة". Respond with valid JSON inside ```json``` block.',
          tools: [{ googleSearch: {} }],
        },
      });

      const rawText = response.text ?? '';
      const parsed = extractJsonBlock(rawText);
      const sources = extractGroundingSources(response);

      const safeString = (val: unknown, fallback = 'غير محدد بدقة') =>
        typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;

      res.json({
        firmwareFileName: safeString(parsed?.firmwareFileName),
        version: safeString(parsed?.version),
        releaseYear: safeString(parsed?.releaseYear),
        controllerNotes: safeString(parsed?.controllerNotes, 'لا توجد ملاحظات إضافية من المصادر.'),
        summaryAr: safeString(parsed?.summaryAr, rawText.slice(0, 600) || 'اكتمل البحث الحي عبر الإنترنت.'),
        sources,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل الاتصال بمحرك البحث';
      res.status(502).json({
        error: `تعذر إتمام البحث الحي عن السوفت وير: ${message}`,
      });
    }
  });

  app.post('/api/repair-search', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح Gemini API غير مُعد على الخادم. يرجى إضافته في Settings > Secrets.',
      });
      return;
    }

    const errors = Array.isArray(req.body?.errors)
      ? req.body.errors.slice(0, 10).map((e: unknown) => sanitizeField(e, 200)).filter(Boolean)
      : [];
    const vid = sanitizeField(req.body?.vid, 16);
    const pid = sanitizeField(req.body?.pid, 16);
    const controller = sanitizeField(req.body?.controller, 80);
    const product = sanitizeField(req.body?.product, 80);
    const filesystem = sanitizeField(req.body?.filesystem, 32);

    if (errors.length === 0) {
      res.status(400).json({ error: 'لا توجد أخطاء مرصودة للبحث عن حلها.' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `تم رصد الأخطاء التالية أثناء الفحص الحقيقي لوحدة التخزين / الفلاشة:
الأخطاء: ${errors.join(' | ')}
بيانات الهاردوير: VID=${vid || 'غير معروف'}, PID=${pid || 'غير معروف'}, Controller=${controller || 'غير معروف'}, Product=${product || 'غير معروف'}, FileSystem=${filesystem || 'غير معروف'}.

ابحث في الويب عن السبب الجذري لهذه الأخطاء وخطوات المعالجة الحقيقية والأدوات الرسمية الموثوقة لإصلاحها.
أرجع الإجابة بصيغة JSON داخل كتلة \`\`\`json فقط بالهيكل التالي:
{
  "diagnosisAr": "التشخيص الجذري للأخطاء باللغة العربية",
  "stepsAr": ["خطوة عملية 1", "خطوة عملية 2", "خطوة عملية 3"],
  "recommendedTools": ["اسم أداة أو أمر إصلاح موثق من البحث فقط"]
}`,
        config: {
          systemInstruction:
            'You are a storage diagnostics and root-cause repair engineer. Use Google Search to find real verified troubleshooting and repair procedures for the exact storage errors and USB controller. Never invent tool names or fake fixes. Respond with valid JSON inside ```json``` block.',
          tools: [{ googleSearch: {} }],
        },
      });

      const rawText = response.text ?? '';
      const parsed = extractJsonBlock(rawText);
      const sources = extractGroundingSources(response);

      const stepsAr = Array.isArray(parsed?.stepsAr)
        ? parsed.stepsAr.map((s) => sanitizeField(s, 300)).filter(Boolean)
        : [];
      const recommendedTools = Array.isArray(parsed?.recommendedTools)
        ? parsed.recommendedTools.map((t) => sanitizeField(t, 120)).filter(Boolean)
        : [];

      res.json({
        diagnosisAr:
          typeof parsed?.diagnosisAr === 'string' && parsed.diagnosisAr.trim()
            ? parsed.diagnosisAr.trim()
            : rawText.slice(0, 600) || 'تم تحليل نتائج الفحص عبر المصادر الحية.',
        stepsAr:
          stepsAr.length > 0
            ? stepsAr
            : ['تشغيل فحص سلامة نظام الملفات (chkdsk) عبر المساعد المحلي للكمبيوتر.', 'إزالة ملفات الفحص المؤقتة وإعادة التحقق من القراءة والكتابة.'],
        recommendedTools,
        sources,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل البحث عن المعالجة';
      res.status(502).json({
        error: `تعذر إتمام البحث عن خطوات المعالجة: ${message}`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FlashMaster Pro server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
