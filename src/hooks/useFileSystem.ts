import { useCallback, useState } from 'react';
import type {
  BackupCategoryConfig,
  BackupProgressState,
  DiagnosticIssue,
  DiagnosticReport,
  FormatLogEntry,
  ScannedEntry,
} from '../types/flashmaster';
import { buildZipArchiveBlob, classifyFile, getExtension } from '../utils/fileClassification';

export interface DirectorySummary {
  name: string;
  totalEntries: number;
  totalFiles: number;
  totalFolders: number;
  totalUsedBytes: number;
  earliestTimestampMs: number | null;
  latestTimestampMs: number | null;
  storageQuotaBytes: number | null;
  storageUsageBytes: number | null;
}

const INITIAL_BACKUP_PROGRESS: BackupProgressState = {
  active: false,
  totalFiles: 0,
  completedFiles: 0,
  totalBytes: 0,
  copiedBytes: 0,
  currentFileName: '',
  speedMBps: 0,
  errorCount: 0,
  finished: false,
  cancelled: false,
  mode: null,
  lastBackupPath: null,
};

const SYSTEM_SKIP_NAMES = new Set(['System Volume Information', '$RECYCLE.BIN', 'desktop.ini']);

export function useFileSystem() {
  const [rootHandle, setRootHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [entries, setEntries] = useState<ScannedEntry[]>([]);
  const [summary, setSummary] = useState<DirectorySummary | null>(null);
  const [scanning, setScanning] = useState(false);
  const [fsError, setFsError] = useState<string | null>(null);
  const [backupProgress, setBackupProgress] = useState<BackupProgressState>(INITIAL_BACKUP_PROGRESS);

  const isDirectoryPickerSupported = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

  const scanDirectory = useCallback(async (dirHandle: FileSystemDirectoryHandle) => {
    setScanning(true);
    setFsError(null);
    const collected: ScannedEntry[] = [];
    let totalFiles = 0;
    let totalFolders = 0;
    let totalUsedBytes = 0;
    let earliest: number | null = null;
    let latest: number | null = null;

    async function walk(currentHandle: FileSystemDirectoryHandle, currentPath: string) {
      for await (const [name, handle] of currentHandle.entries()) {
        if (SYSTEM_SKIP_NAMES.has(name)) continue;
        const fullPath = currentPath ? `${currentPath}/${name}` : name;

        if (handle.kind === 'directory') {
          totalFolders++;
          const dirSub = handle as FileSystemDirectoryHandle;
          collected.push({
            id: `dir:${fullPath}`,
            name,
            path: fullPath,
            parentPath: currentPath || '/',
            kind: 'directory',
            size: 0,
            lastModified: 0,
            category: 'folders',
            extension: '',
            handle: dirSub,
            parentHandle: currentHandle,
          });
          await walk(dirSub, fullPath);
        } else {
          const fileHandle = handle as FileSystemFileHandle;
          try {
            const file = await fileHandle.getFile();
            totalFiles++;
            totalUsedBytes += file.size;
            if (file.lastModified > 0) {
              if (earliest === null || file.lastModified < earliest) earliest = file.lastModified;
              if (latest === null || file.lastModified > latest) latest = file.lastModified;
            }
            collected.push({
              id: `file:${fullPath}`,
              name,
              path: fullPath,
              parentPath: currentPath || '/',
              kind: 'file',
              size: file.size,
              lastModified: file.lastModified,
              category: classifyFile(name, 'file'),
              extension: getExtension(name),
              handle: fileHandle,
              parentHandle: currentHandle,
            });
          } catch {
            // Skip unreadable system-locked files
          }
        }
      }
    }

    try {
      await walk(dirHandle, '');
      let storageQuotaBytes: number | null = null;
      let storageUsageBytes: number | null = null;
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate().catch(() => null);
        if (est) {
          storageQuotaBytes = est.quota ?? null;
          storageUsageBytes = est.usage ?? null;
        }
      }

      setEntries(collected);
      setSummary({
        name: dirHandle.name,
        totalEntries: collected.length,
        totalFiles,
        totalFolders,
        totalUsedBytes,
        earliestTimestampMs: earliest,
        latestTimestampMs: latest,
        storageQuotaBytes,
        storageUsageBytes,
      });
    } catch (err) {
      setFsError(err instanceof Error ? err.message : 'تعذر قراءة محتويات الفلاشة.');
    } finally {
      setScanning(false);
    }
  }, []);

  const mountDirectory = useCallback(async (): Promise<FileSystemDirectoryHandle | null> => {
    setFsError(null);
    if (!window.showDirectoryPicker) {
      setFsError('متصفح هذا الجهاز لا يدعم showDirectoryPicker. على الجوال يمكنك استخدام وضع التحميل المباشر أو Chrome للكمبيوتر.');
      return null;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      if (handle.requestPermission) {
        const perm = await handle.requestPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          setFsError('لم يتم منح صلاحية القراءة والكتابة للمجلد/الفلاشة.');
          return null;
        }
      }
      setRootHandle(handle);
      await scanDirectory(handle);
      return handle;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      setFsError(err instanceof Error ? err.message : 'فشل فتح الفلاشة أو المجلد.');
      return null;
    }
  }, [scanDirectory]);

  const rescanCurrent = useCallback(async () => {
    if (rootHandle) {
      await scanDirectory(rootHandle);
    }
  }, [rootHandle, scanDirectory]);

  const deleteEntries = useCallback(
    async (targets: ScannedEntry[]) => {
      let deletedCount = 0;
      const errors: string[] = [];
      // Sort deepest paths first so child deletions happen safely before parent folders
      const sorted = [...targets].sort((a, b) => b.path.split('/').length - a.path.split('/').length);
      for (const item of sorted) {
        try {
          await item.parentHandle.removeEntry(item.name, { recursive: item.kind === 'directory' });
          deletedCount++;
        } catch (err) {
          errors.push(`${item.name}: ${err instanceof Error ? err.message : 'فشل الحذف'}`);
        }
      }
      if (rootHandle) {
        await scanDirectory(rootHandle);
      }
      return { deletedCount, errors };
    },
    [rootHandle, scanDirectory]
  );

  const runBackup = useCallback(
    async (
      config: BackupCategoryConfig,
      destDirHandle: FileSystemDirectoryHandle | null,
      abortSignal: AbortSignal
    ) => {
      const selectedFiles = entries.filter((entry) => {
        if (entry.kind === 'directory') return false;
        if (config.all) return true;
        return config[entry.category];
      });

      const totalBytes = selectedFiles.reduce((acc, f) => acc + f.size, 0);
      const startTime = performance.now();

      if (selectedFiles.length === 0) {
        setBackupProgress({
          ...INITIAL_BACKUP_PROGRESS,
          finished: true,
          mode: destDirHandle ? 'directory' : 'zip',
        });
        return;
      }

      setBackupProgress({
        active: true,
        totalFiles: selectedFiles.length,
        completedFiles: 0,
        totalBytes,
        copiedBytes: 0,
        currentFileName: selectedFiles[0].name,
        speedMBps: 0,
        errorCount: 0,
        finished: false,
        cancelled: false,
        mode: destDirHandle ? 'directory' : 'zip',
        lastBackupPath: destDirHandle ? destDirHandle.name : 'FlashMaster_Backup.zip',
      });

      // Mobile / fallback mode: create real structured ZIP archive
      if (!destDirHandle) {
        try {
          let copiedBytes = 0;
          const blob = await buildZipArchiveBlob(
            selectedFiles,
            (completed, total, currentName, bytesAdded) => {
              copiedBytes += bytesAdded;
              const elapsed = Math.max(0.05, (performance.now() - startTime) / 1000);
              setBackupProgress((prev) => ({
                ...prev,
                completedFiles: completed,
                totalFiles: total,
                copiedBytes,
                currentFileName: currentName,
                speedMBps: Number((copiedBytes / (1024 * 1024) / elapsed).toFixed(2)),
              }));
            },
            abortSignal
          );

          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `FlashMaster_Backup_${new Date().toISOString().slice(0, 10)}.zip`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 3000);

          setBackupProgress((prev) => ({
            ...prev,
            active: false,
            finished: true,
          }));
        } catch (err) {
          const cancelled = err instanceof DOMException && err.name === 'AbortError';
          setBackupProgress((prev) => ({
            ...prev,
            active: false,
            cancelled,
            finished: !cancelled,
          }));
        }
        return;
      }

      // Desktop mode: real File System Access API streaming copy
      const dirCache = new Map<string, FileSystemDirectoryHandle>();
      dirCache.set('', destDirHandle);

      async function ensureSubDir(relDir: string): Promise<FileSystemDirectoryHandle> {
        if (!relDir || !config.folders) return destDirHandle!;
        const cached = dirCache.get(relDir);
        if (cached) return cached;
        const segments = relDir.split('/').filter(Boolean);
        let current = destDirHandle!;
        let built = '';
        for (const seg of segments) {
          built = built ? `${built}/${seg}` : seg;
          let next = dirCache.get(built);
          if (!next) {
            next = await current.getDirectoryHandle(seg, { create: true });
            dirCache.set(built, next);
          }
          current = next;
        }
        return current;
      }

      let completedFiles = 0;
      let copiedBytes = 0;
      let errorCount = 0;

      for (const entry of selectedFiles) {
        if (abortSignal.aborted) {
          setBackupProgress((prev) => ({ ...prev, active: false, cancelled: true }));
          return;
        }

        setBackupProgress((prev) => ({ ...prev, currentFileName: entry.name }));
        try {
          const relDir = entry.parentPath === '/' ? '' : entry.parentPath;
          const targetDir = await ensureSubDir(relDir);
          const srcFile = await (entry.handle as FileSystemFileHandle).getFile();
          const destFileHandle = await targetDir.getFileHandle(entry.name, { create: true });
          const writable = await destFileHandle.createWritable();
          await srcFile.stream().pipeTo(writable, { signal: abortSignal });
          copiedBytes += srcFile.size;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            setBackupProgress((prev) => ({ ...prev, active: false, cancelled: true }));
            return;
          }
          errorCount++;
        }

        completedFiles++;
        const elapsed = Math.max(0.05, (performance.now() - startTime) / 1000);
        setBackupProgress((prev) => ({
          ...prev,
          completedFiles,
          copiedBytes,
          errorCount,
          speedMBps: Number((copiedBytes / (1024 * 1024) / elapsed).toFixed(2)),
        }));
      }

      setBackupProgress((prev) => ({
        ...prev,
        active: false,
        finished: true,
      }));
    },
    [entries]
  );

  const resetBackupProgress = useCallback(() => {
    setBackupProgress(INITIAL_BACKUP_PROGRESS);
  }, []);

  // Real integrity diagnostic scan on mounted directory (write -> SHA-256 verify -> cleanup)
  const runIntegrityScan = useCallback(
    async (targetDir?: FileSystemDirectoryHandle): Promise<DiagnosticReport> => {
      const dir = targetDir ?? rootHandle;
      if (!dir) {
        throw new Error('لم يتم اختيار فلاشة أو مجلد للفحص.');
      }
      const issues: DiagnosticIssue[] = [];
      const blockCount = 4;
      const blockSize = 128 * 1024; // 128 KB per verification block
      let passedChecks = 0;
      let totalWriteMs = 0;
      let totalReadMs = 0;
      const createdTempFiles: string[] = [];

      for (let i = 0; i < blockCount; i++) {
        const tempName = `.flashmaster_diag_blk_${Date.now()}_${i}.bin`;
        const payload = new Uint8Array(blockSize);
        // Fill in 64KB chunks (crypto.getRandomValues limit is 65536 bytes)
        for (let off = 0; off < blockSize; off += 65536) {
          crypto.getRandomValues(payload.subarray(off, off + 65536));
        }

        const expectedHashBuf = await crypto.subtle.digest('SHA-256', payload);
        const expectedHex = Array.from(new Uint8Array(expectedHashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

        try {
          const wStart = performance.now();
          const fh = await dir.getFileHandle(tempName, { create: true });
          createdTempFiles.push(tempName);
          const writable = await fh.createWritable();
          await writable.write(payload);
          await writable.close();
          totalWriteMs += performance.now() - wStart;

          const rStart = performance.now();
          const readFile = await fh.getFile();
          const readBuf = await readFile.arrayBuffer();
          totalReadMs += performance.now() - rStart;

          if (readBuf.byteLength !== blockSize) {
            issues.push({
              code: 'ERR_SIZE_MISMATCH',
              severity: 'error',
              titleAr: `تضارب في حجم الكتلة #${i + 1}`,
              detailAr: `تمت كتابة ${blockSize} بايت لكن القراءة أعادت ${readBuf.byteLength} بايت (مؤشر على سعة وهمية أو قطاع تالف).`,
            });
            continue;
          }

          const actualHashBuf = await crypto.subtle.digest('SHA-256', readBuf);
          const actualHex = Array.from(new Uint8Array(actualHashBuf))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');

          if (actualHex !== expectedHex) {
            issues.push({
              code: 'ERR_CHECKSUM_CORRUPTION',
              severity: 'error',
              titleAr: `تلف بيانات في القطاع الاختباري #${i + 1}`,
              detailAr: `بصمة SHA-256 غير متطابقة بعد إعادة القراءة (${actualHex.slice(0, 10)} != ${expectedHex.slice(0, 10)}).`,
            });
            continue;
          }

          passedChecks++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'خطأ إدخال/إخراج';
          issues.push({
            code: 'ERR_IO_WRITE_READ',
            severity: 'error',
            titleAr: `فشل القراءة/الكتابة في الاختبار #${i + 1}`,
            detailAr: msg,
          });
        }
      }

      // Check for leftover orphaned diagnostic files as an additional health check
      for (const tempName of createdTempFiles) {
        try {
          await dir.removeEntry(tempName);
        } catch {
          issues.push({
            code: 'ERR_CLEANUP_LOCKED',
            severity: 'warning',
            titleAr: `تعذر حذف ملف الاختبار المؤقت ${tempName}`,
            detailAr: 'الملف مقفل أو وحدة التخزين في وضع القراءة فقط (Write-Protected).',
          });
        }
      }

      const totalBytesTested = blockCount * blockSize;
      const writeSpeedMBps = totalWriteMs > 0 ? Number((totalBytesTested / (1024 * 1024) / (totalWriteMs / 1000)).toFixed(2)) : 0;
      const readSpeedMBps = totalReadMs > 0 ? Number((totalBytesTested / (1024 * 1024) / (totalReadMs / 1000)).toFixed(2)) : 0;
      const avgLatencyMs = Number(((totalWriteMs + totalReadMs) / (blockCount * 2)).toFixed(1));

      return {
        scannedAt: Date.now(),
        totalChecks: blockCount,
        passedChecks,
        readSpeedMBps,
        writeSpeedMBps,
        avgLatencyMs,
        issues,
      };
    },
    [rootHandle]
  );

  // Quick Format on mounted FileSystemDirectoryHandle
  const quickFormatHandle = useCallback(
    async (
      targetDir: FileSystemDirectoryHandle,
      onLog: (entry: FormatLogEntry) => void,
      signal: AbortSignal
    ) => {
      const topEntries: Array<[string, FileSystemHandle]> = [];
      for await (const pair of targetDir.entries()) {
        if (SYSTEM_SKIP_NAMES.has(pair[0])) continue;
        topEntries.push(pair);
      }

      for (const [name, handle] of topEntries) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        await targetDir.removeEntry(name, { recursive: handle.kind === 'directory' });
        onLog({
          id: `${Date.now()}-${name}`,
          path: name,
          status: handle.kind === 'directory' ? 'تم حذف المجلد بالكامل' : 'تم الحذف السريع',
          timestamp: Date.now(),
        });
      }
      if (targetDir === rootHandle) {
        await scanDirectory(targetDir);
      }
    },
    [rootHandle, scanDirectory]
  );

  // Deep 3-pass unrecoverable secure wipe (0x00 -> 0xFF -> crypto random) before unlink
  const secureWipeHandle = useCallback(
    async (
      targetDir: FileSystemDirectoryHandle,
      onLog: (entry: FormatLogEntry) => void,
      signal: AbortSignal
    ) => {
      async function wipeDir(dir: FileSystemDirectoryHandle, relPrefix: string) {
        const list: Array<[string, FileSystemHandle]> = [];
        for await (const pair of dir.entries()) {
          if (SYSTEM_SKIP_NAMES.has(pair[0])) continue;
          list.push(pair);
        }

        for (const [name, handle] of list) {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const relPath = relPrefix ? `${relPrefix}/${name}` : name;

          if (handle.kind === 'directory') {
            await wipeDir(handle as FileSystemDirectoryHandle, relPath);
            await dir.removeEntry(name, { recursive: true });
            onLog({
              id: `${Date.now()}-${relPath}`,
              path: relPath,
              status: 'تم إتلاف وحذف المجلد',
              timestamp: Date.now(),
            });
          } else {
            const fh = handle as FileSystemFileHandle;
            const file = await fh.getFile();
            const fileSize = file.size;

            if (fileSize > 0) {
              const chunkCap = Math.min(fileSize, 65536);
              const zeros = new Uint8Array(chunkCap);
              const ones = new Uint8Array(chunkCap).fill(0xff);
              const rand = new Uint8Array(chunkCap);

              for (let pass = 1; pass <= 3; pass++) {
                if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
                const writable = await fh.createWritable({ keepExistingData: false });
                let written = 0;
                while (written < fileSize) {
                  const len = Math.min(chunkCap, fileSize - written);
                  let slice: Uint8Array;
                  if (pass === 1) {
                    slice = zeros.subarray(0, len);
                  } else if (pass === 2) {
                    slice = ones.subarray(0, len);
                  } else {
                    crypto.getRandomValues(rand.subarray(0, len));
                    slice = rand.subarray(0, len);
                  }
                  await writable.write(slice as unknown as BufferSource);
                  written += len;
                }
                await writable.close();
              }
            }

            await dir.removeEntry(name);
            onLog({
              id: `${Date.now()}-${relPath}`,
              path: relPath,
              status: 'إتلاف 3 تمريرات + حذف نهائي',
              timestamp: Date.now(),
            });
          }
        }
      }

      await wipeDir(targetDir, '');
      if (targetDir === rootHandle) {
        await scanDirectory(targetDir);
      }
    },
    [rootHandle, scanDirectory]
  );

  // High-speed 50,000+ micro-image injection using Web Worker + parallel async FS writes
  const injectDecoysHandle = useCallback(
    async (
      targetDir: FileSystemDirectoryHandle,
      totalCount: number,
      onProgress: (injected: number, total: number, rate: number, elapsedSec: number) => void,
      signal: AbortSignal
    ) => {
      // Attempt to fetch lightweight base asset from same-origin /pwa-192x192.png (online/cached)
      let seedBytes: Uint8Array | undefined;
      try {
        const resp = await fetch('/pwa-192x192.png', { signal });
        if (resp.ok) {
          seedBytes = new Uint8Array(await resp.arrayBuffer()).slice(0, 256);
        }
      } catch {
        // Offline or unreachable -> Web Worker generates deterministic cryptographic PNGs directly
      }

      const worker = new Worker(new URL('../workers/decoyGenerator.worker.ts', import.meta.url), {
        type: 'module',
      });

      const generateBatch = (startIndex: number, count: number): Promise<ArrayBuffer[]> =>
        new Promise((resolve, reject) => {
          const onMsg = (e: MessageEvent<{ startIndex: number; buffers: ArrayBuffer[] }>) => {
            if (e.data.startIndex === startIndex) {
              worker.removeEventListener('message', onMsg);
              worker.removeEventListener('error', onErr);
              resolve(e.data.buffers);
            }
          };
          const onErr = (err: ErrorEvent) => {
            worker.removeEventListener('message', onMsg);
            worker.removeEventListener('error', onErr);
            reject(new Error(err.message));
          };
          worker.addEventListener('message', onMsg);
          worker.addEventListener('error', onErr);
          worker.postMessage({ startIndex, count, seedBytes });
        });

      const perFolder = 1000;
      const folderCount = Math.ceil(totalCount / perFolder);
      const startMs = performance.now();
      let injected = 0;

      try {
        for (let fIdx = 0; fIdx < folderCount; fIdx++) {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const folderName = `_inj_${String(fIdx + 1).padStart(3, '0')}`;
          const subDir = await targetDir.getDirectoryHandle(folderName, { create: true });
          const folderTarget = Math.min(perFolder, totalCount - injected);

          // Generate 250 buffers per worker batch and write 25 files concurrently
          for (let offset = 0; offset < folderTarget; offset += 250) {
            if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
            const batchLen = Math.min(250, folderTarget - offset);
            const batchStart = injected + 1;
            const buffers = await generateBatch(batchStart, batchLen);

            for (let w = 0; w < buffers.length; w += 25) {
              if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
              const slice = buffers.slice(w, w + 25);
              await Promise.all(
                slice.map(async (buf, idx) => {
                  const globalNum = batchStart + w + idx;
                  const fname = `img_${String(globalNum).padStart(5, '0')}.png`;
                  const fh = await subDir.getFileHandle(fname, { create: true });
                  const writable = await fh.createWritable();
                  await writable.write(buf);
                  await writable.close();
                })
              );
              injected += slice.length;
              const elapsedSec = Math.max(0.1, (performance.now() - startMs) / 1000);
              onProgress(injected, totalCount, Math.round(injected / elapsedSec), Number(elapsedSec.toFixed(1)));
            }
          }
        }
      } finally {
        worker.terminate();
      }

      if (targetDir === rootHandle) {
        await scanDirectory(targetDir);
      }
    },
    [rootHandle, scanDirectory]
  );

  return {
    rootHandle,
    entries,
    summary,
    scanning,
    fsError,
    backupProgress,
    isDirectoryPickerSupported,
    mountDirectory,
    rescanCurrent,
    deleteEntries,
    runBackup,
    resetBackupProgress,
    runIntegrityScan,
    quickFormatHandle,
    secureWipeHandle,
    injectDecoysHandle,
  };
}
