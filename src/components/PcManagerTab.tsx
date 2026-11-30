import React, { useMemo, useRef, useState } from 'react';
import {
  Monitor,
  FolderPlus,
  HardDrive,
  Lock,
  Zap,
  ShieldAlert,
  Syringe,
  Ban,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import type { BridgeStatus, FormatLogEntry, VolumePartitionInfo } from '../types/flashmaster';
import { formatBytes } from '../utils/fileClassification';
import { BridgeRequiredBadge } from './BridgeRequiredBadge';

interface MountedPcFolder {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
}

interface PcManagerTabProps {
  bridge: BridgeStatus;
  onRefreshBridge: () => void;
  onOpenBridgeModal: () => void;
  onQuickFormatHandle: (
    targetDir: FileSystemDirectoryHandle,
    onLog: (entry: FormatLogEntry) => void,
    signal: AbortSignal
  ) => Promise<void>;
  onSecureWipeHandle: (
    targetDir: FileSystemDirectoryHandle,
    onLog: (entry: FormatLogEntry) => void,
    signal: AbortSignal
  ) => Promise<void>;
  onInjectDecoysHandle: (
    targetDir: FileSystemDirectoryHandle,
    totalCount: number,
    onProgress: (injected: number, total: number, rate: number, elapsedSec: number) => void,
    signal: AbortSignal
  ) => Promise<void>;
  onBridgeQuickFormat: (driveLetter: string, fs: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onStreamBridgeNdjson: (
    endpoint: string,
    payload: Record<string, unknown>,
    onLine: (msg: Record<string, unknown>) => void,
    signal?: AbortSignal
  ) => Promise<void>;
}

export const PcManagerTab: React.FC<PcManagerTabProps> = ({
  bridge,
  onRefreshBridge,
  onOpenBridgeModal,
  onQuickFormatHandle,
  onSecureWipeHandle,
  onInjectDecoysHandle,
  onBridgeQuickFormat,
  onStreamBridgeNdjson,
}) => {
  const [pcFolders, setPcFolders] = useState<MountedPcFolder[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<
    | { kind: 'partition'; partition: VolumePartitionInfo }
    | { kind: 'folder'; folder: MountedPcFolder }
    | null
  >(null);

  const [fsType, setFsType] = useState<'NTFS' | 'EXFAT' | 'FAT32'>('NTFS');
  const [activeOp, setActiveOp] = useState<'none' | 'quick' | 'secure' | 'inject'>('none');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quickLogs, setQuickLogs] = useState<FormatLogEntry[]>([]);
  const [rollingTenLogs, setRollingTenLogs] = useState<FormatLogEntry[]>([]);
  const [injectProgress, setInjectProgress] = useState({
    injected: 0,
    total: 50000,
    rate: 0,
    elapsedSec: 0,
    done: false,
  });

  // Typed confirmation modal ("تأكيد") required for PC partitions/folders
  const [confirmOp, setConfirmOp] = useState<'quick' | 'secure' | null>(null);
  const [typedConfirm, setTypedConfirm] = useState('');

  const abortRef = useRef<AbortController | null>(null);

  const handleMountPcFolder = async () => {
    setErrorMessage(null);
    if (!window.showDirectoryPicker) {
      setErrorMessage('متصفحك الحالي لا يدعم اختيار مجلدات الكمبيوتر مباشرة.');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const item: MountedPcFolder = {
        id: `${Date.now()}-${handle.name}`,
        name: handle.name,
        handle,
      };
      setPcFolders((prev) => [item, ...prev.filter((f) => f.name !== handle.name)]);
      setSelectedTarget({ kind: 'folder', folder: item });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMessage(err instanceof Error ? err.message : 'تعذر فتح المجلد.');
      }
    }
  };

  const isTargetLockedSystemDrive = useMemo(() => {
    if (!selectedTarget || selectedTarget.kind !== 'partition') return false;
    return selectedTarget.partition.isSystemDrive || selectedTarget.partition.driveLetter.toUpperCase() === 'C';
  }, [selectedTarget]);

  const executePcAction = async (op: 'quick' | 'secure' | 'inject') => {
    if (!selectedTarget) return;
    if (isTargetLockedSystemDrive && op !== 'inject') {
      setErrorMessage('محظور أمنياً: لا يمكن عمل فورمات أو مسح لبارتيشن نظام التشغيل (C:) لحماية النظام.');
      return;
    }

    setConfirmOp(null);
    setTypedConfirm('');
    setErrorMessage(null);
    setQuickLogs([]);
    setRollingTenLogs([]);
    setInjectProgress({ injected: 0, total: 50000, rate: 0, elapsedSec: 0, done: false });

    const controller = new AbortController();
    abortRef.current = controller;
    setActiveOp(op);

    const pushRollingTen = (entry: FormatLogEntry) => {
      setRollingTenLogs((prev) => [...prev, entry].slice(-10));
    };

    try {
      if (selectedTarget.kind === 'partition') {
        const letter = selectedTarget.partition.driveLetter;
        if (op === 'quick') {
          setStatusMessage(`جاري فورمات البارتيشن (${letter}:)...`);
          const res = await onBridgeQuickFormat(letter, fsType);
          if (!res.ok) throw new Error(res.error || 'فشل فورمات البارتيشن');
          setQuickLogs([
            {
              id: `${Date.now()}-pc-fmt`,
              path: `${letter}:\\ (${fsType})`,
              status: 'تم فورمات البارتيشن',
              timestamp: Date.now(),
            },
          ]);
          setStatusMessage('تم الفورمات');
        } else if (op === 'secure') {
          setStatusMessage(`جاري الفورمات القوي للبارتيشن (${letter}:) بـ 3 تمريرات...`);
          await onStreamBridgeNdjson(
            '/format-secure',
            { targetPath: `${letter}:\\`, confirmToken: 'CONFIRM_FORMAT' },
            (msg) => {
              if (msg.type === 'progress' || msg.type === 'error') {
                pushRollingTen({
                  id: `${Date.now()}-${Math.random()}`,
                  path: String(msg.path || ''),
                  status: String(msg.status || ''),
                  timestamp: Date.now(),
                });
              } else if (msg.type === 'done') {
                setStatusMessage(String(msg.message || 'تم الفورمات القوي'));
              }
            },
            controller.signal
          );
        } else if (op === 'inject') {
          if (isTargetLockedSystemDrive) {
            throw new Error('لأمان نظام التشغيل، اختر بارتيشن ثانوي أو مجلد فرعي مخصص للحقن بدلاً من جذر C:.');
          }
          setStatusMessage(`جاري حقن 50,000 صورة في البارتيشن (${letter}:)...`);
          await onStreamBridgeNdjson(
            '/inject-decoys',
            { targetPath: `${letter}:\\`, count: 50000 },
            (msg) => {
              if (msg.type === 'progress') {
                setInjectProgress({
                  injected: Number(msg.injected || 0),
                  total: Number(msg.total || 50000),
                  rate: Number(msg.rate || 0),
                  elapsedSec: Number(msg.elapsedSec || 0),
                  done: false,
                });
              } else if (msg.type === 'done') {
                setInjectProgress((prev) => ({ ...prev, injected: Number(msg.injected || 50000), done: true }));
                setStatusMessage('تم الحقن');
              }
            },
            controller.signal
          );
        }
      } else {
        const folderHandle = selectedTarget.folder.handle;
        if (op === 'quick') {
          setStatusMessage(`جاري فورمات المجلد (${folderHandle.name})...`);
          await onQuickFormatHandle(
            folderHandle,
            (entry) => setQuickLogs((prev) => [...prev, entry]),
            controller.signal
          );
          setStatusMessage('تم الفورمات');
        } else if (op === 'secure') {
          setStatusMessage(`جاري الإتلاف القوي للمجلد (${folderHandle.name})...`);
          await onSecureWipeHandle(folderHandle, pushRollingTen, controller.signal);
          setStatusMessage('تم الفورمات القوي وإتلاف الملفات نهائياً');
        } else if (op === 'inject') {
          setStatusMessage(`جاري حقن 50,000 صورة داخل (${folderHandle.name})...`);
          await onInjectDecoysHandle(
            folderHandle,
            50000,
            (injected, total, rate, elapsedSec) =>
              setInjectProgress({ injected, total, rate, elapsedSec, done: injected >= total }),
            controller.signal
          );
          setInjectProgress((prev) => ({ ...prev, done: true }));
          setStatusMessage('تم الحقن');
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMessage(err instanceof Error ? err.message : 'حدث خطأ أثناء التنفيذ.');
      }
    } finally {
      setActiveOp('none');
    }
  };

  const injectPct =
    injectProgress.total > 0
      ? Math.min(100, Math.round((injectProgress.injected / injectProgress.total) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="fluent-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Monitor className="h-5 w-5 text-sky-300" />
            إدارة فولدرات وبارتيشنات الكمبيوتر (PC)
          </h2>
          <p className="text-xs sm:text-sm text-sky-100/75 mt-0.5">
            قراءة بارتيشنات ويندوز الفعلية مع قفل أمني صارم لحماية قرص النظام <span className="font-mono-tabular">C:</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleMountPcFolder}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:bg-sky-300 transition cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
            إضافة مجلد من الكمبيوتر
          </button>
          <button
            type="button"
            onClick={onRefreshBridge}
            className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 transition cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${bridge.checking ? 'animate-spin' : ''}`} />
            تحديث البارتيشنات
          </button>
        </div>
      </div>

      {/* Section 1: PC Folders */}
      <div className="fluent-glass rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-sky-200">فولدرات الكمبيوتر المضافة</h3>
        {pcFolders.length === 0 ? (
          <p className="text-xs text-slate-300">
            لم تقم بإضافة مجلدات بعد. اضغط على <strong>&quot;إضافة مجلد من الكمبيوتر&quot;</strong> للوصول السريع وإجراء الفورمات أو الحقن على مجلد محدد.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pcFolders.map((folder) => {
              const selected =
                selectedTarget?.kind === 'folder' && selectedTarget.folder.id === folder.id;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => setSelectedTarget({ kind: 'folder', folder })}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-right transition cursor-pointer ${
                    selected
                      ? 'border-sky-300 bg-sky-500/25 text-white'
                      : 'border-white/15 bg-slate-950/40 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{folder.name}</div>
                    <div className="text-[11px] text-sky-200/80">مجلد محلي (File System API)</div>
                  </div>
                  <FolderPlus className="h-5 w-5 text-amber-300 shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: PC Partitions */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-sky-200">بارتيشنات الكمبيوتر (Windows Partitions)</h3>
          {bridge.connected && (
            <span className="text-xs text-emerald-300 font-semibold">
              تم رصد {bridge.drives.length} بارتيشن فعلي من ويندوز
            </span>
          )}
        </div>

        {!bridge.connected ? (
          <BridgeRequiredBadge onOpenBridgeModal={onOpenBridgeModal} />
        ) : bridge.drives.length === 0 ? (
          <div className="text-xs text-slate-300">لم يتم العثور على بارتيشنات.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {bridge.drives.map((drive) => {
              const isSelected =
                selectedTarget?.kind === 'partition' &&
                selectedTarget.partition.driveLetter === drive.driveLetter;
              const pct =
                drive.totalBytes > 0
                  ? Math.min(100, Math.round((drive.usedBytes / drive.totalBytes) * 100))
                  : 0;

              return (
                <button
                  key={drive.driveLetter}
                  type="button"
                  onClick={() => setSelectedTarget({ kind: 'partition', partition: drive })}
                  className={`rounded-2xl border p-4 text-right space-y-3 transition cursor-pointer ${
                    isSelected
                      ? 'border-sky-300 bg-sky-500/25'
                      : 'border-white/15 bg-slate-950/45 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <HardDrive className="h-5 w-5 text-sky-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">
                          <span className="font-mono-tabular" dir="ltr">{drive.driveLetter}:</span> {drive.label}
                        </div>
                        <div className="text-[11px] text-slate-300 font-mono-tabular">
                          {drive.fileSystem} · {drive.driveType} · {drive.healthStatus}
                        </div>
                      </div>
                    </div>

                    {drive.isSystemDrive && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 shrink-0">
                        <Lock className="h-3.5 w-3.5" />
                        محمي
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-200 mb-1">
                      <span>المستخدم: {formatBytes(drive.usedBytes)}</span>
                      <span>الحر: {formatBytes(drive.freeBytes)}</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 border border-white/15">
                      <div
                        className={`h-full rounded-full ${
                          drive.isSystemDrive ? 'bg-amber-400' : 'bg-sky-400'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 3: PC Partition/Folder Actions */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">أدوات البارتيشن / المجلد المحدد</h3>
            <p className="text-xs text-sky-200 mt-0.5">
              الهدف المحدد حالياً:{' '}
              <strong>
                {selectedTarget
                  ? selectedTarget.kind === 'partition'
                    ? `${selectedTarget.partition.driveLetter}: (${selectedTarget.partition.label})`
                    : selectedTarget.folder.name
                  : 'لم يتم تحديد بارتيشن أو مجلد بعد'}
              </strong>
            </p>
          </div>

          {selectedTarget?.kind === 'partition' && !isTargetLockedSystemDrive && (
            <select
              value={fsType}
              onChange={(e) => setFsType(e.target.value as 'NTFS' | 'EXFAT' | 'FAT32')}
              className="rounded-xl border border-white/25 bg-slate-900/80 px-3 py-1.5 text-sm font-mono-tabular text-white"
            >
              <option value="NTFS">NTFS</option>
              <option value="EXFAT">exFAT</option>
              <option value="FAT32">FAT32</option>
            </select>
          )}
        </div>

        {isTargetLockedSystemDrive && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-300/40 bg-amber-500/15 px-4 py-3 text-xs font-bold text-amber-100">
            <Lock className="h-4 w-4 text-amber-300 shrink-0" />
            <span>
              حماية نظام التشغيل: تم قفل وتعطيل أزرار الفورمات والمسح القوي على بارتيشن الويندوز الأساسي (C:) لمنع تلف النظام.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            disabled={!selectedTarget || isTargetLockedSystemDrive || activeOp !== 'none'}
            onClick={() => setConfirmOp('quick')}
            className="flex items-center justify-center gap-2 rounded-xl bg-sky-400 py-3 px-4 text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-35 transition cursor-pointer"
          >
            <Zap className="h-4 w-4" />
            فورمات
          </button>

          <button
            type="button"
            disabled={!selectedTarget || isTargetLockedSystemDrive || activeOp !== 'none'}
            onClick={() => setConfirmOp('secure')}
            className="flex items-center justify-center gap-2 rounded-xl bg-rose-500 py-3 px-4 text-sm font-bold text-white hover:bg-rose-400 disabled:opacity-35 transition cursor-pointer"
          >
            <ShieldAlert className="h-4 w-4" />
            فورمات قوي
          </button>

          <button
            type="button"
            disabled={!selectedTarget || isTargetLockedSystemDrive || activeOp !== 'none'}
            onClick={() => executePcAction('inject')}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-400 py-3 px-4 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-35 transition cursor-pointer"
          >
            <Syringe className="h-4 w-4" />
            حقن البارتيشن
          </button>
        </div>

        {activeOp !== 'none' && (
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setActiveOp('none');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            <Ban className="h-3.5 w-3.5" /> إيقاف العملية
          </button>
        )}

        {errorMessage && (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-100">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div className="flex items-center gap-2 text-sm font-bold text-sky-200">
            {(statusMessage === 'تم الفورمات' || statusMessage === 'تم الحقن') && (
              <CheckCircle2 className="h-5 w-5 text-emerald-300" />
            )}
            <span>{statusMessage}</span>
          </div>
        )}

        {(activeOp === 'inject' || injectProgress.injected > 0) && (
          <div className="rounded-xl border border-white/15 bg-slate-950/55 p-3.5 space-y-2">
            <div className="flex justify-between text-xs font-mono-tabular">
              <span className="text-emerald-200">
                تم حقن {injectProgress.injected.toLocaleString('en-US')} / 50,000 صورة
              </span>
              <span className="text-sky-300">{injectPct}% · {injectProgress.rate} ملف/ث</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900">
              <div className="h-full bg-emerald-400" style={{ width: `${injectPct}%` }} />
            </div>
          </div>
        )}

        {rollingTenLogs.length > 0 && (
          <div className="rounded-xl border border-white/15 bg-slate-950/70 divide-y divide-white/10">
            {rollingTenLogs.slice(-10).map((item) => (
              <div key={item.id} className="flex justify-between gap-2 px-3 py-2 text-xs font-mono-tabular">
                <span className="truncate text-slate-100" dir="ltr">{item.path}</span>
                <span className="text-rose-300 shrink-0">{item.status}</span>
              </div>
            ))}
          </div>
        )}

        {quickLogs.length > 0 && (
          <div className="rounded-xl border border-white/15 bg-slate-950/70 max-h-48 overflow-y-auto divide-y divide-white/10">
            {quickLogs.map((item) => (
              <div key={item.id} className="flex justify-between gap-2 px-3 py-2 text-xs font-mono-tabular">
                <span className="truncate text-slate-100" dir="ltr">{item.path}</span>
                <span className="text-sky-300 shrink-0">{item.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mandatory Typed Confirmation Modal ("تأكيد") */}
      {confirmOp && selectedTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="fluent-modal w-full max-w-md rounded-2xl p-6 text-slate-100 space-y-4">
            <h3 className="text-base font-bold text-rose-200">
              تحذير: تأكيد العملية الحرجة على الكمبيوتر
            </h3>
            <p className="text-sm text-slate-200 leading-relaxed">
              أنت على وشك تنفيذ{' '}
              <strong>{confirmOp === 'secure' ? 'فورمات قوي غير قابل للاسترجاع' : 'فورمات سريع'}</strong>{' '}
              على{' '}
              <strong className="text-white">
                {selectedTarget.kind === 'partition'
                  ? `البارتيشن ${selectedTarget.partition.driveLetter}:`
                  : `المجلد ${selectedTarget.folder.name}`}
              </strong>
              . لحماية بياناتك، اكتب كلمة <strong>تأكيد</strong> بالأسفل للمتابعة:
            </p>
            <input
              type="text"
              value={typedConfirm}
              onChange={(e) => setTypedConfirm(e.target.value)}
              placeholder="اكتب: تأكيد"
              className="w-full rounded-xl border border-white/25 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-rose-400 focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmOp(null);
                  setTypedConfirm('');
                }}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={typedConfirm.trim() !== 'تأكيد'}
                onClick={() => executePcAction(confirmOp)}
                className="rounded-xl bg-rose-500 px-5 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-40 cursor-pointer"
              >
                تنفيذ الآن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
