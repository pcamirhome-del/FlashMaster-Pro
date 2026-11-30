export interface SafeFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  contentType: string;
  error: string | null;
}

export async function safeFetchText(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<{ ok: boolean; status: number; text: string; contentType: string; error: string | null }> {
  const timeoutMs = init?.timeoutMs ?? 15000;
  const controller = new AbortController();
  const existingSignal = init?.signal;

  const onAbort = () => controller.abort();
  if (existingSignal) {
    if (existingSignal.aborted) controller.abort();
    else existingSignal.addEventListener('abort', onAbort, { once: true });
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        text,
        contentType,
        error: `استجاب الخادم برمز حالة ${res.status}`,
      };
    }

    return {
      ok: true,
      status: res.status,
      text,
      contentType,
      error: null,
    };
  } catch (err) {
    const msg =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'انتهت مهلة الاتصال بالشبكة.'
        : err instanceof Error
          ? err.message
          : 'تعذر إتمام الاتصال بالشبكة.';
    return {
      ok: false,
      status: 0,
      text: '',
      contentType: '',
      error: msg,
    };
  } finally {
    clearTimeout(timer);
    if (existingSignal) {
      existingSignal.removeEventListener('abort', onAbort);
    }
  }
}

export async function safeFetchJson<T = unknown>(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<SafeFetchResult<T>> {
  const res = await safeFetchText(url, init);
  const trimmed = res.text.trim();
  const looksLikeHtml =
    trimmed.startsWith('<!') ||
    trimmed.startsWith('<html') ||
    res.contentType.includes('text/html');

  if (!trimmed) {
    return {
      ok: false,
      status: res.status,
      data: null,
      rawText: res.text,
      contentType: res.contentType,
      error: res.error || 'استجابة فارغة من الخادم.',
    };
  }

  if (looksLikeHtml) {
    return {
      ok: false,
      status: res.status,
      data: null,
      rawText: res.text,
      contentType: res.contentType,
      error: 'أعاد المسار صفحة HTML بدلاً من بيانات JSON صالحة.',
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    if (!res.ok) {
      const errObj = parsed as { error?: { message?: string } | string; message?: string };
      const extractedErr =
        typeof errObj?.error === 'string'
          ? errObj.error
          : typeof errObj?.error === 'object' && errObj?.error?.message
            ? errObj.error.message
            : errObj?.message || res.error;
      return {
        ok: false,
        status: res.status,
        data: parsed,
        rawText: res.text,
        contentType: res.contentType,
        error: extractedErr || `خطأ HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
      rawText: res.text,
      contentType: res.contentType,
      error: null,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      rawText: res.text,
      contentType: res.contentType,
      error: res.error || 'تعذر تحليل الاستجابة كبيانات JSON صالحة.',
    };
  }
}
