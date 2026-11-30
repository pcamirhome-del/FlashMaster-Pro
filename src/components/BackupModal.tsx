import React, { useMemo, useRef, useState } from 'react';
import { X, FolderOutput, Play, Ban, CheckCircle2 } from 'lucide-react';
import type { BackupCategoryConfig, BackupProgressState, ScannedEntry } from '../types/flashmaster';
import { formatBytes } from '../utils/fileClassification';

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
  entries: ScannedEntry[];
  isDirectoryPickerSupported: boolean;
  progress: BackupProgressState;
  onStartBackup: (
    config: BackupCategoryConfig,
    destDirHandle: FileSystemDirectoryHandle | null,
    signal: AbortSignal
  ) => Promise<void>;
  onResetProgress: () => void;
}

const DEFAULT_CONFIG: BackupCategoryConfig = {
  images: true,
  videos: true,
  audio: true,
  programs: true,
  other: true,
  folders: true,
  all: true,
};

export const BackupModal: React.FC<BackupModalProps> = ({
  open,
  onClose,
  entries,
  isDirectoryPickerSupported,
  progress,
  onStartBackup,
  onResetProgress,
}) => {
  const [config, setConfig] = useState<BackupCategoryConfig>(DEFAULT_CONFIG);
  const [destDirHandle, setDestDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [destError, setDestError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const selectedStats = useMemo(() => {
    let count = 0;
    let bytes = 0;
    for (const e of entries) {
      if (e.kind === 'directory') continue;
      if (config.all || config[e.category]) {
        count++;
        bytes += e.size;
      }
    }
    return { count, bytes };
  }, [entries, config]);

  if (!open) return null;

  const toggleCategory = (key: keyof BackupCategoryConfig) => {
    if (key === 'all') {
      const next = !config.all;
      setConfig({
        images: next,
        videos: next,
        audio: next,
        programs: next,
        other: next,
        folders: next,
        all: next,
      });
      return;
    }

    setConfig((prev) => {
      const updated = { ...prev, [key]: !prev[key] };
      const allOn =
        updated.images &&
        updated.videos &&
        updated.audio &&
        updated.programs &&
        updated.other &&
        updated.folders;
      return { ...updated, all: allOn };
    });
  };

  const handleChooseDestination = async () => {
    setDestError(null);
    if (!window.showDirectoryPicker) {
      setDestError('على هذا المتصفح سيتم تجهيز ملف مضغوط (.zip) قابل للتحميل مباشرة إلى جهازك.');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      if (handle.requestPermission) {
        const perm = await handle.requestPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          setDestError('لم يتم منح صلاحية الكتابة إلى المجلد الهدف.');
          return;
        }
      }
      setDestDirHandle(handle);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setDestError(err instanceof Error ? err.message : 'تعذر اختيار مجلد الحفظ.');
    }
  };

  const handleStart = async () => {
    setDestError(null);
    if (isDirectoryPickerSupported && !destDirHandle) {
      setDestError('يرجى اختيار مكان الحفظ على جهازك أولاً (أو المتابعة بالضغط على تحميل أرشيف ZIP).');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    await onStartBackup(config, destDirHandle, controller.signal);
  };

  const handleStartZipFallback = async () => {
    setDestError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    await onStartBackup(config, null, controller.signal);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const toggleItems: Array<{ key: keyof BackupCategoryConfig; label: string; hint: string }> = [
    { key: 'images', label: 'نسخ الصور', hint: '.jpg, .png, .webp, .gif, .heic, .raw' },
    { key: 'videos', label: 'نسخ الفيديوهات', hint: '.mp4, .mkv, .avi, .mov, .webm' },
    { key: 'audio', label: 'نسخ الصوتيات', hint: '.mp3, .wav, .aac, .flac, .m4a' },
    { key: 'programs', label: 'نسخ البرامج', hint: '.exe, .msi, .apk, .zip, .rar, .7z' },
    { key: 'other', label: 'نسخ ملفات أخرى', hint: 'PDF, Word, Excel, مستندات' },
    { key: 'folders', label: 'نسخ فولدرات', hint: 'الحفاظ على هيكل المجلدات المتداخل بالكامل' },
    { key: 'all', label: 'نسخ الكل', hint: 'تفعيل أو إيقاف جميع التصنيفات دفعة واحدة' },
  ];

  const pct =
    progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.copiedBytes / progress.totalBytes) * 100))
      : progress.totalFiles > 0
        ? Math.round((progress.completedFiles / progress.totalFiles) * 100)
        : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="fluent-modal w-full max-w-xl rounded-2xl p-6 text-slate-100 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/15 pb-4">
          <div>
            <h2 className="text-lg font-bold text-white">إعدادات نسخ بيانات الفلاشة</h2>
            <p className="text-xs text-sky-200/80 mt-0.5 tabular-nums">
              المحدد للنسخ: {selectedStats.count} ملف · الحجم الإجمالي {formatBytes(selectedStats.bytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!progress.active) {
                onResetProgress();
                onClose();
              }
            }}
            disabled={progress.active}
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Category Toggle Switches */}
        <div className="mt-4 divide-y divide-white/10 rounded-xl border border-white/15 bg-slate-950/35 px-4">
          {toggleItems.map((item) => {
            const active = config[item.key];
            return (
              <div key={item.key} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <div className="text-sm font-bold text-white">{item.label}</div>
                  <div className="text-[11px] text-slate-300/80 font-mono-tabular">{item.hint}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  disabled={progress.active}
                  onClick={() => toggleCategory(item.key)}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'border-sky-300 bg-sky-400'
                      : 'border-white/25 bg-slate-800/90'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      active ? '-translate-x-1' : '-translate-x-6'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        {/* Destination Picker */}
        <div className="mt-4 space-y-2">
          <label className="block text-xs font-bold text-sky-200">اختيار مكان الحفظ</label>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex-1 min-w-[200px] rounded-xl border border-white/20 bg-slate-950/50 px-3.5 py-2.5 text-sm text-slate-100 truncate">
              {destDirHandle
                ? `المجلد المحدد: ${destDirHandle.name}`
                : isDirectoryPickerSupported
                  ? 'لم يتم اختيار مجلد حفظ بعد...'
                  : 'وضع الجوال: تحميل أرشيف ZIP منظم'}
            </div>
            {isDirectoryPickerSupported && (
              <button
                type="button"
                onClick={handleChooseDestination}
                disabled={progress.active}
                className="inline-flex items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/20 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-sky-500/35 disabled:opacity-50 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderOutput className="h-4 w-4 text-sky-300" />
                تحديد مجلد الحفظ
              </button>
            )}
          </div>
          {destError && (
            <p className="text-xs text-amber-200">{destError}</p>
          )}
        </div>

        {/* Live Copy Progress */}
        {(progress.active || progress.finished || progress.cancelled) && (
          <div className="mt-4 rounded-xl border border-white/15 bg-slate-950/55 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white truncate max-w-[260px]">
                {progress.active
                  ? `جاري نسخ: ${progress.currentFileName}`
                  : progress.cancelled
                    ? 'تم إلغاء النسخ الاحتياطي'
                    : 'اكتمل النسخ الاحتياطي بنجاح'}
              </span>
              <span className="font-mono-tabular font-bold text-sky-300">{pct}%</span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 border border-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-l from-sky-300 to-blue-500 transition-all duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 font-mono-tabular">
              <span>
                {progress.completedFiles} / {progress.totalFiles} ملف ({formatBytes(progress.copiedBytes)})
              </span>
              <span>السرعة: {progress.speedMBps} MB/s</span>
            </div>

            {progress.finished && !progress.cancelled && (
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300 pt-1">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  تم حفظ النسخة الاحتياطية في {progress.lastBackupPath}
                  {progress.errorCount > 0 ? ` (تعذر نسخ ${progress.errorCount} ملف)` : ''}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Bottom Start / Cancel Controls */}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-white/15 pt-4">
          {progress.active ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-400 transition cursor-pointer"
            >
              <Ban className="h-4 w-4" />
              إلغاء النسخ
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStartZipFallback}
                disabled={selectedStats.count === 0}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-40 transition whitespace-nowrap cursor-pointer"
              >
                تحميل كملف ZIP
              </button>
              <button
                type="button"
                onClick={handleStart}
                disabled={selectedStats.count === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-40 transition whitespace-nowrap cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                ابدأ
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
