import { useCallback, useEffect, useState } from 'react';
import type {
  BridgeStatus,
  FirmwareExtractionResult,
  UsbHardwareInfo,
  VolumePartitionInfo,
} from '../types/flashmaster';
import { LOCAL_BRIDGE_URL } from '../utils/localBridgeSource';
import { safeFetchJson } from '../utils/safeFetch';

const INITIAL_STATUS: BridgeStatus = {
  connected: false,
  checking: false,
  url: LOCAL_BRIDGE_URL,
  osPlatform: '',
  nodeVersion: '',
  hostname: '',
  drives: [],
  usbDevices: [],
  lastError: null,
};

export function useLocalBridge() {
  const [bridge, setBridge] = useState<BridgeStatus>(INITIAL_STATUS);

  const checkBridge = useCallback(async (silent = false) => {
    if (!silent) {
      setBridge((prev) => ({ ...prev, checking: true, lastError: null }));
    }

    const healthRes = await safeFetchJson<{
      ok?: boolean;
      platform?: string;
      nodeVersion?: string;
      hostname?: string;
    }>(`${LOCAL_BRIDGE_URL}/health`, { mode: 'cors', timeoutMs: 2200 });

    if (!healthRes.ok || !healthRes.data?.ok) {
      setBridge((prev) => ({
        ...INITIAL_STATUS,
        checking: false,
        lastError: silent ? prev.lastError : 'المساعد المحلي غير متصل على المنفذ 4789',
      }));
      return false;
    }

    const drivesRes = await safeFetchJson<{
      drives?: VolumePartitionInfo[];
      usbDevices?: UsbHardwareInfo[];
    }>(`${LOCAL_BRIDGE_URL}/drives`, { mode: 'cors', timeoutMs: 5000 });

    setBridge({
      connected: true,
      checking: false,
      url: LOCAL_BRIDGE_URL,
      osPlatform: healthRes.data.platform || 'win32',
      nodeVersion: healthRes.data.nodeVersion || '',
      hostname: healthRes.data.hostname || '',
      drives: drivesRes.ok && Array.isArray(drivesRes.data?.drives) ? drivesRes.data.drives : [],
      usbDevices: drivesRes.ok && Array.isArray(drivesRes.data?.usbDevices) ? drivesRes.data.usbDevices : [],
      lastError: null,
    });
    return true;
  }, []);

  useEffect(() => {
    void checkBridge(true);
  }, [checkBridge]);

  const openInExplorer = useCallback(async (filePath: string): Promise<{ ok: boolean; error?: string }> => {
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(`${LOCAL_BRIDGE_URL}/open-explorer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath }),
    });
    if (!res.ok) return { ok: false, error: res.error || 'تعذر فتح المجلد' };
    return { ok: true };
  }, []);

  const runChkdsk = useCallback(async (driveLetter: string): Promise<{ ok: boolean; output?: string; error?: string }> => {
    const res = await safeFetchJson<{ ok?: boolean; output?: string; error?: string }>(`${LOCAL_BRIDGE_URL}/chkdsk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driveLetter }),
      timeoutMs: 60000,
    });
    if (!res.ok) return { ok: false, error: res.error || 'فشل تشغيل فحص القرص' };
    return { ok: true, output: res.data?.output };
  }, []);

  const repairVolume = useCallback(async (driveLetter: string): Promise<{ ok: boolean; output?: string; error?: string }> => {
    const res = await safeFetchJson<{ ok?: boolean; output?: string; error?: string }>(`${LOCAL_BRIDGE_URL}/repair-volume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driveLetter }),
      timeoutMs: 60000,
    });
    if (!res.ok) return { ok: false, error: res.error || 'فشل تنفيذ الإصلاح' };
    return { ok: true, output: res.data?.output };
  }, []);

  const quickFormatPartition = useCallback(
    async (driveLetter: string, fileSystem: string): Promise<{ ok: boolean; message?: string; error?: string }> => {
      const res = await safeFetchJson<{ ok?: boolean; message?: string; error?: string }>(`${LOCAL_BRIDGE_URL}/format-quick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driveLetter, fileSystem, confirmToken: 'CONFIRM_FORMAT' }),
        timeoutMs: 60000,
      });
      if (!res.ok) return { ok: false, error: res.error || 'فشل الفورمات' };
      await checkBridge(true);
      return { ok: true, message: res.data?.message };
    },
    [checkBridge]
  );

  const streamBridgeNdjson = useCallback(
    async (
      endpoint: string,
      payload: Record<string, unknown>,
      onLine: (msg: Record<string, unknown>) => void,
      signal?: AbortSignal
    ) => {
      const res = await fetch(`${LOCAL_BRIDGE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let errMsg = `HTTP ${res.status}`;
        try {
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed.error) errMsg = parsed.error;
        } catch {
          // ignore non-json error body
        }
        throw new Error(errMsg);
      }
      if (!res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            onLine(JSON.parse(trimmed) as Record<string, unknown>);
          } catch {
            // ignore partial non-json line
          }
        }
      }
      await checkBridge(true);
    },
    [checkBridge]
  );

  const extractFirmwareViaBridge = useCallback(
    async (params: {
      driveLetter?: string;
      vid?: string;
      pid?: string;
      controller?: string;
    }): Promise<FirmwareExtractionResult> => {
      const res = await safeFetchJson<FirmwareExtractionResult>(`${LOCAL_BRIDGE_URL}/extract-firmware`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeoutMs: 30000,
      });
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error || 'تعذر استخراج السوفت وير عبر المساعد المحلي.' };
      }
      return res.data;
    },
    []
  );

  const flashFirmwareViaBridge = useCallback(
    async (params: {
      packagePath?: string;
      expectedSha256?: string;
      fileBase64?: string;
      fileName?: string;
    }): Promise<{ ok: boolean; message?: string; actualSha256?: string; error?: string }> => {
      const res = await safeFetchJson<{
        ok?: boolean;
        message?: string;
        actualSha256?: string;
        error?: string;
      }>(`${LOCAL_BRIDGE_URL}/flash-firmware`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        timeoutMs: 30000,
      });
      if (!res.ok) {
        return {
          ok: false,
          error: res.error || res.data?.error || 'فشل التحقق أو التثبيت عبر المساعد المحلي.',
          actualSha256: res.data?.actualSha256,
        };
      }
      return {
        ok: true,
        message: res.data?.message,
        actualSha256: res.data?.actualSha256,
      };
    },
    []
  );

  return {
    bridge,
    checkBridge,
    openInExplorer,
    runChkdsk,
    repairVolume,
    quickFormatPartition,
    streamBridgeNdjson,
    extractFirmwareViaBridge,
    flashFirmwareViaBridge,
  };
}
