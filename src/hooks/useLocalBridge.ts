import { useCallback, useEffect, useState } from 'react';
import type { BridgeStatus, UsbHardwareInfo, VolumePartitionInfo } from '../types/flashmaster';
import { LOCAL_BRIDGE_URL } from '../utils/localBridgeSource';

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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    try {
      const healthRes = await fetch(`${LOCAL_BRIDGE_URL}/health`, {
        signal: controller.signal,
        mode: 'cors',
      });
      if (!healthRes.ok) throw new Error(`HTTP ${healthRes.status}`);
      const health = (await healthRes.json()) as {
        ok: boolean;
        platform: string;
        nodeVersion: string;
        hostname: string;
      };

      const drivesRes = await fetch(`${LOCAL_BRIDGE_URL}/drives`, { mode: 'cors' });
      const drivesData = (await drivesRes.json()) as {
        drives?: VolumePartitionInfo[];
        usbDevices?: UsbHardwareInfo[];
      };

      setBridge({
        connected: true,
        checking: false,
        url: LOCAL_BRIDGE_URL,
        osPlatform: health.platform || 'win32',
        nodeVersion: health.nodeVersion || '',
        hostname: health.hostname || '',
        drives: Array.isArray(drivesData.drives) ? drivesData.drives : [],
        usbDevices: Array.isArray(drivesData.usbDevices) ? drivesData.usbDevices : [],
        lastError: null,
      });
      return true;
    } catch {
      setBridge((prev) => ({
        ...INITIAL_STATUS,
        checking: false,
        lastError: silent ? prev.lastError : 'المساعد المحلي غير متصل على المنفذ 4789',
      }));
      return false;
    } finally {
      clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    void checkBridge(true);
  }, [checkBridge]);

  const openInExplorer = useCallback(async (filePath: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch(`${LOCAL_BRIDGE_URL}/open-explorer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || 'تعذر فتح المجلد' };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'فشل الاتصال بالمساعد المحلي' };
    }
  }, []);

  const runChkdsk = useCallback(async (driveLetter: string): Promise<{ ok: boolean; output?: string; error?: string }> => {
    try {
      const res = await fetch(`${LOCAL_BRIDGE_URL}/chkdsk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driveLetter }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || 'فشل تشغيل فحص القرص' };
      return { ok: true, output: data.output };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'فشل الاتصال بالمساعد المحلي' };
    }
  }, []);

  const repairVolume = useCallback(async (driveLetter: string): Promise<{ ok: boolean; output?: string; error?: string }> => {
    try {
      const res = await fetch(`${LOCAL_BRIDGE_URL}/repair-volume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driveLetter }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || 'فشل تنفيذ الإصلاح' };
      return { ok: true, output: data.output };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'فشل الاتصال بالمساعد المحلي' };
    }
  }, []);

  const quickFormatPartition = useCallback(
    async (driveLetter: string, fileSystem: string): Promise<{ ok: boolean; message?: string; error?: string }> => {
      try {
        const res = await fetch(`${LOCAL_BRIDGE_URL}/format-quick`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ driveLetter, fileSystem, confirmToken: 'CONFIRM_FORMAT' }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || 'فشل الفورمات' };
        await checkBridge(true);
        return { ok: true, message: data.message };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'فشل الاتصال بالمساعد المحلي' };
      }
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
        const errData = await res.json().catch(() => ({}));
        throw new Error((errData as { error?: string }).error || `HTTP ${res.status}`);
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

  const flashFirmwareViaBridge = useCallback(
    async (packagePath: string, expectedSha256: string): Promise<{ ok: boolean; message?: string; actualSha256?: string; error?: string }> => {
      try {
        const res = await fetch(`${LOCAL_BRIDGE_URL}/flash-firmware`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packagePath, expectedSha256 }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error, actualSha256: data.actualSha256 };
        return { ok: true, message: data.message, actualSha256: data.actualSha256 };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'فشل الاتصال بالمساعد المحلي' };
      }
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
    flashFirmwareViaBridge,
  };
}
