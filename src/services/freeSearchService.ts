import type {
  FirmwareSearchResult,
  GroundingSource,
  RepairSearchResult,
} from '../types/flashmaster';
import { safeFetchJson } from '../utils/safeFetch';

export const GEMINI_KEY_STORAGE_KEY = 'flashmaster_gemini_key';

export function getSavedGeminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveGeminiKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) localStorage.setItem(GEMINI_KEY_STORAGE_KEY, clean);
    else localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
  } catch {
    // ignore storage quota errors
  }
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractJsonObject(text: string): Record<string, unknown> | null {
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

let cachedBackendStatus: { checked: boolean; available: boolean } = {
  checked: false,
  available: false,
};

async function isVerifiedBackendAvailable(): Promise<boolean> {
  if (cachedBackendStatus.checked) return cachedBackendStatus.available;
  const res = await safeFetchJson<{ ok?: boolean; geminiConfigured?: boolean }>('/api/health', {
    timeoutMs: 2500,
  });
  const ok = Boolean(
    res.ok &&
      res.contentType.includes('application/json') &&
      res.data?.ok === true &&
      res.data?.geminiConfigured === true
  );
  cachedBackendStatus = { checked: true, available: ok };
  return ok;
}

function normalizeUnconfirmed(val: unknown): string {
  if (typeof val !== 'string') return 'غير مؤكد';
  const trimmed = val.trim();
  if (
    !trimmed ||
    trimmed === 'غير محدد' ||
    trimmed === 'غير محدد بدقة' ||
    trimmed.toLowerCase() === 'unknown' ||
    trimmed.toLowerCase() === 'n/a'
  ) {
    return 'غير مؤكد';
  }
  return trimmed;
}

function buildDirectQueryString(params: {
  vid?: string;
  pid?: string;
  controller?: string;
  product?: string;
  manufacturer?: string;
}): string {
  return [
    params.vid ? `VID ${params.vid.replace(/^0x/i, '')}` : '',
    params.pid ? `PID ${params.pid.replace(/^0x/i, '')}` : '',
    params.controller || '',
    params.product || '',
    params.manufacturer || '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
}

async function queryGeminiDirect(
  apiKey: string,
  prompt: string,
  systemInstruction: string
): Promise<{ ok: boolean; text: string; sources: GroundingSource[]; error: string | null }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;
  const res = await safeFetchJson<{
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      };
    }>;
  }>(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
    }),
    timeoutMs: 20000,
  });

  if (!res.ok || !res.data) {
    return {
      ok: false,
      text: '',
      sources: [],
      error: res.error || 'تعذر الاتصال بخدمة Gemini المباشرة.',
    };
  }

  const candidate = res.data.candidates?.[0];
  const text =
    candidate?.content?.parts
      ?.map((p) => p.text || '')
      .join('\n')
      .trim() || '';

  const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const c of chunks) {
    const uri = c?.web?.uri;
    if (isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: c.web?.title || uri, uri });
    }
  }

  return { ok: true, text, sources, error: null };
}

async function queryPublicFreeSources(query: string): Promise<{
  sources: GroundingSource[];
  detectedFileName: string;
  detectedVersion: string;
  detectedYear: string;
  notes: string[];
}> {
  const sources: GroundingSource[] = [];
  const seen = new Set<string>();
  const notes: string[] = [];
  let detectedFileName = 'غير مؤكد';
  let detectedVersion = 'غير مؤكد';
  let detectedYear = 'غير مؤكد';

  const addSource = (title: string, uri: string) => {
    if (isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title, uri });
    }
  };

  // 1. GitHub Public Repositories Search (free, CORS-enabled, real tools & releases)
  const ghQuery = encodeURIComponent(`${query} usb firmware OR mptool OR flash`);
  const ghRes = await safeFetchJson<{
    items?: Array<{
      full_name?: string;
      html_url?: string;
      description?: string;
      updated_at?: string;
    }>;
  }>(`https://api.github.com/search/repositories?q=${ghQuery}&per_page=5`, {
    headers: { Accept: 'application/vnd.github+json' },
    timeoutMs: 8000,
  });

  if (ghRes.ok && Array.isArray(ghRes.data?.items) && ghRes.data.items.length > 0) {
    for (const repo of ghRes.data.items) {
      if (repo.html_url) {
        addSource(`GitHub: ${repo.full_name || repo.html_url}`, repo.html_url);
      }
      if (repo.description) {
        notes.push(`${repo.full_name}: ${repo.description}`);
      }
    }
    const topRepo = ghRes.data.items[0];
    if (topRepo?.updated_at) {
      const yearMatch = topRepo.updated_at.match(/^(\d{4})/);
      if (yearMatch) detectedYear = yearMatch[1];
    }
  }

  // 2. DuckDuckGo Instant Answer API (100% free JSON API, zero key)
  const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const ddgRes = await safeFetchJson<{
    Heading?: string;
    AbstractText?: string;
    AbstractURL?: string;
    RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
  }>(ddgUrl, { timeoutMs: 7000 });

  if (ddgRes.ok && ddgRes.data) {
    if (ddgRes.data.AbstractURL) {
      addSource(ddgRes.data.Heading || 'مرجع DuckDuckGo الموثق', ddgRes.data.AbstractURL);
    }
    if (ddgRes.data.AbstractText) {
      notes.push(ddgRes.data.AbstractText);
    }
    for (const topic of (ddgRes.data.RelatedTopics || []).slice(0, 4)) {
      if (topic.FirstURL) {
        addSource(topic.Text?.slice(0, 90) || topic.FirstURL, topic.FirstURL);
      }
    }
  }

  // 3. Direct real hardware database & search links (never fabricated filenames)
  const cleanSearch = encodeURIComponent(query);
  addSource(`بحث GitHub المفتوح: ${query}`, `https://github.com/search?q=${cleanSearch}&type=repositories`);
  addSource(`قاعدة بيانات أجهزة USB (USBDev): ${query}`, `https://www.usbdev.ru/?s=${cleanSearch}`);
  addSource(`بحث الويب المباشر (DuckDuckGo): ${query}`, `https://duckduckgo.com/?q=${cleanSearch}`);

  return {
    sources,
    detectedFileName,
    detectedVersion,
    detectedYear,
    notes,
  };
}

export interface FreeFirmwareSearchParams {
  vid: string;
  pid: string;
  manufacturer: string;
  product: string;
  controller: string;
  serial: string;
}

export async function searchFirmwareFree(
  params: FreeFirmwareSearchParams
): Promise<{ result: FirmwareSearchResult; engineUsed: string }> {
  const queryStr = buildDirectQueryString(params);
  if (!queryStr) {
    throw new Error('يرجى إدخال معرف VID/PID أو اسم المتحكم أو الموديل لإجراء البحث الحقيقي.');
  }

  const userKey = getSavedGeminiKey();
  const prompt = `ابحث في الويب عن ملف السوفت وير / أداة الصيانة الأصلية (MPTool / Firmware) المطابقة لبيانات الفلاشة التالية:
VID: ${params.vid || 'غير محدد'}, PID: ${params.pid || 'غير محدد'}, Manufacturer: ${params.manufacturer || 'غير محدد'}, Product: ${params.product || 'غير محدد'}, Controller: ${params.controller || 'غير محدد'}.

قواعد صارمة:
- إذا لم تجد اسم ملف سوفت وير أو رقم إصدار أو سنة إصدار مؤكدة بشكل صريح في نتائج البحث الحية، اكتب القيمة الحرفية: "غير مؤكد" بدون أي تخمين.
- أرجع JSON داخل كتلة \`\`\`json:
{
  "firmwareFileName": "اسم الملف الدقيق أو غير مؤكد",
  "version": "الإصدار الدقيق أو غير مؤكد",
  "releaseYear": "سنة الإصدار أو غير مؤكد",
  "controllerNotes": "معلومات المتحكم المؤكدة",
  "summaryAr": "ملخص تقني واضح بالعربية"
}`;
  const sysPrompt =
    'You are a storage firmware researcher. NEVER fabricate firmware filenames, versions, or years. Use Google Search results strictly. If unconfirmed, output "غير مؤكد".';

  // Step A1: User-supplied free Gemini API key in localStorage
  if (userKey) {
    const gem = await queryGeminiDirect(userKey, prompt, sysPrompt);
    if (gem.ok) {
      const parsed = extractJsonObject(gem.text);
      return {
        engineUsed: 'Gemini Search Grounding (مفتاحك المجاني)',
        result: {
          firmwareFileName: normalizeUnconfirmed(parsed?.firmwareFileName),
          version: normalizeUnconfirmed(parsed?.version),
          releaseYear: normalizeUnconfirmed(parsed?.releaseYear),
          controllerNotes:
            typeof parsed?.controllerNotes === 'string' && parsed.controllerNotes.trim()
              ? parsed.controllerNotes.trim()
              : 'معلومات مأخوذة من نتائج البحث الحية.',
          summaryAr:
            typeof parsed?.summaryAr === 'string' && parsed.summaryAr.trim()
              ? parsed.summaryAr.trim()
              : gem.text.slice(0, 600) || 'تم البحث المباشر عبر Gemini وGoogle Search.',
          sources: gem.sources,
        },
      };
    }
  }

  // Step A2: Verified server-side backend ONLY if /api/health confirmed JSON + Gemini
  if (await isVerifiedBackendAvailable()) {
    const apiRes = await safeFetchJson<FirmwareSearchResult>('/api/firmware-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      timeoutMs: 20000,
    });
    if (apiRes.ok && apiRes.data) {
      return {
        engineUsed: 'خادم البحث المتكامل (Gemini Grounding)',
        result: {
          ...apiRes.data,
          firmwareFileName: normalizeUnconfirmed(apiRes.data.firmwareFileName),
          version: normalizeUnconfirmed(apiRes.data.version),
          releaseYear: normalizeUnconfirmed(apiRes.data.releaseYear),
        },
      };
    }
  }

  // Step B: 100% Free Multi-Source Client Search Fallback (Zero API Key Required)
  const free = await queryPublicFreeSources(queryStr);
  return {
    engineUsed: 'البحث المجاني متعدد المصادر (GitHub + DuckDuckGo + مراجع USB)',
    result: {
      firmwareFileName: free.detectedFileName,
      version: free.detectedVersion,
      releaseYear: free.detectedYear,
      controllerNotes:
        free.notes.length > 0
          ? free.notes.slice(0, 2).join(' — ')
          : `تم البحث باستخدام المعرفات (${queryStr}) في المصادر العامة المفتوحة.`,
      summaryAr:
        free.notes.length > 0
          ? `تم العثور على مصادر ومستودعات حقيقية مطابقة لـ (${queryStr}). نظراً لعدم تأكيد اسم ملف تنفيذي واحد بشكل قاطع من المصادر المجانية المفتوحة، تم وضع الحقول غير المؤكدة كـ "غير مؤكد" مع إرفاق الروابط الحقيقية للمراجعة المباشرة.`
          : `تم تجهيز روابط البحث المباشرة والحقيقية لبيانات الفلاشة (${queryStr}). يمكنك فتح الروابط بالأسفل أو إضافة مفتاح Gemini مجاني في إعدادات البحث للحصول على تحليل أعمق.`,
      sources: free.sources,
    },
  };
}

export async function searchRootCauseRepairFree(params: {
  errors: string[];
  vid: string;
  pid: string;
  controller: string;
  product: string;
  filesystem?: string;
}): Promise<RepairSearchResult> {
  const userKey = getSavedGeminiKey();
  const prompt = `تم رصد الأخطاء التالية أثناء فحص الفلاشة:
${params.errors.join(' | ')}
الهاردوير: VID=${params.vid || 'غير محدد'}, PID=${params.pid || 'غير محدد'}, Controller=${params.controller || 'غير محدد'}, Product=${params.product || 'غير محدد'}.

أرجع JSON داخل كتلة \`\`\`json:
{
  "diagnosisAr": "التشخيص الجذري للأخطاء بالعربية",
  "stepsAr": ["خطوة 1", "خطوة 2"],
  "recommendedTools": ["أداة موثقة أو أمر إصلاح"]
}`;

  if (userKey) {
    const gem = await queryGeminiDirect(
      userKey,
      prompt,
      'You are a storage diagnostics engineer. Use Google Search to provide real root-cause troubleshooting steps.'
    );
    if (gem.ok) {
      const parsed = extractJsonObject(gem.text);
      const steps = Array.isArray(parsed?.stepsAr)
        ? parsed.stepsAr.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
      const tools = Array.isArray(parsed?.recommendedTools)
        ? parsed.recommendedTools.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
      return {
        diagnosisAr:
          typeof parsed?.diagnosisAr === 'string' && parsed.diagnosisAr.trim()
            ? parsed.diagnosisAr.trim()
            : gem.text.slice(0, 600) || 'تم تحليل الأخطاء عبر البحث الحي.',
        stepsAr:
          steps.length > 0
            ? steps
            : ['تشغيل فحص chkdsk عبر المساعد المحلي وإزالة أي ملفات مؤقتة تالفة ثم إعادة الفحص.'],
        recommendedTools: tools,
        sources: gem.sources,
      };
    }
  }

  if (await isVerifiedBackendAvailable()) {
    const apiRes = await safeFetchJson<RepairSearchResult>('/api/repair-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      timeoutMs: 20000,
    });
    if (apiRes.ok && apiRes.data) {
      return apiRes.data;
    }
  }

  // 100% Free Multi-Source Root-Cause Diagnostic Engine
  const errSummary = params.errors.join(' ');
  const queryTerm = [params.controller, params.vid, params.pid, 'usb flash repair']
    .filter(Boolean)
    .join(' ');
  const free = await queryPublicFreeSources(queryTerm || 'usb flash drive bad sector repair');

  const stepsAr: string[] = [];
  if (errSummary.includes('ERR_SIZE_MISMATCH')) {
    stepsAr.push('تم رصد تضارب في حجم الكتلة المكتوبة (مؤشر محتمل على سعة وهمية أو تلف في جدول التخصيص FAT/exFAT).');
    stepsAr.push('قم بأخذ نسخة احتياطية فوراً عبر تبويب "النسخ الاحتياطي" ثم أعد تهيئة الفلاشة بنظام exFAT/FAT32.');
  }
  if (errSummary.includes('ERR_CHECKSUM_CORRUPTION')) {
    stepsAr.push('تم رصد عدم تطابق بصمة SHA-256 بعد إعادة القراءة (قطاعات ذاكرة NAND تالفة أو عدم استقرار في منفذ USB).');
    stepsAr.push('انقل الفلاشة لمنفذ USB خلفي مباشر (USB 2.0/3.0) وتجنب الموزعات الخارجية.');
  }
  if (errSummary.includes('ERR_IO_WRITE_READ') || errSummary.includes('ERR_CLEANUP_LOCKED')) {
    stepsAr.push('فشل الكتابة أو الحذف يشير إلى وضع الحماية من الكتابة (Write-Protection) أو قفل النظام.');
    stepsAr.push('شغّل المساعد المحلي (local-bridge.mjs) لتنفيذ فحص وإصلاح نظام الملفات (Repair-Volume / chkdsk).');
  }
  if (stepsAr.length === 0) {
    stepsAr.push('تنظيف ملفات الفحص المؤقتة وإجراء فحص سلامة وحدة التخزين ثم إعادة التحقق من القطاعات.');
  }

  return {
    diagnosisAr:
      free.notes.length > 0
        ? `تم تحليل الأعطال المرصودة (${params.errors.length}) مع جلب مراجع مفتوحة المصدر: ${free.notes[0]}`
        : `تم تحليل الأعطال المرصودة (${params.errors.length}) بناءً على رموز الفحص الحقيقية لنظام الملفات ومنفذ USB.`,
    stepsAr,
    recommendedTools: ['chkdsk /scan', 'PowerShell Repair-Volume', 'أداة الكنترولر المطابقة لمعرف VID/PID'],
    sources: free.sources,
  };
}
