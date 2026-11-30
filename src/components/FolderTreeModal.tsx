import React, { useMemo, useState } from 'react';
import { X, Folder, File, Copy, Download, Check } from 'lucide-react';
import type { ScannedEntry } from '../types/flashmaster';
import { formatBytes } from '../utils/fileClassification';

interface FolderTreeModalProps {
  open: boolean;
  onClose: () => void;
  targetEntry: ScannedEntry | null;
  allEntries: ScannedEntry[];
  rootName: string;
}

export const FolderTreeModal: React.FC<FolderTreeModalProps> = ({
  open,
  onClose,
  targetEntry,
  allEntries,
  rootName,
}) => {
  const [copied, setCopied] = useState(false);

  const siblings = useMemo(() => {
    if (!targetEntry) return [];
    return allEntries.filter((e) => e.parentPath === targetEntry.parentPath);
  }, [allEntries, targetEntry]);

  if (!open || !targetEntry) return null;

  const displayFullPath = `${rootName}/${targetEntry.path}`;

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(displayFullPath);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleDownloadFile = async () => {
    if (targetEntry.kind !== 'file') return;
    const file = await (targetEntry.handle as FileSystemFileHandle).getFile();
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = targetEntry.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="fluent-modal w-full max-w-lg rounded-2xl p-6 text-slate-100">
        <div className="flex items-center justify-between border-b border-white/15 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Folder className="h-5 w-5 text-sky-300" />
            <div>
              <h3 className="text-base font-bold text-white">عارض شجرة المجلد الداخلي</h3>
              <p className="text-xs text-sky-200/80 font-mono-tabular truncate max-w-[300px]" dir="ltr">
                {targetEntry.parentPath === '/' ? rootName : `${rootName}/${targetEntry.parentPath}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-slate-950/50 p-3">
          <span className="text-xs font-mono-tabular text-sky-200 truncate max-w-[280px]" dir="ltr">
            {displayFullPath}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPath}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'تم النسخ' : 'نسخ المسار'}
            </button>
            {targetEntry.kind === 'file' && (
              <button
                type="button"
                onClick={handleDownloadFile}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-300 transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                حفظ نسخة
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 max-h-64 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/35 divide-y divide-white/5">
          {siblings.map((item) => {
            const isTarget = item.id === targetEntry.id;
            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                  isTarget ? 'bg-sky-500/25 text-white font-bold' : 'text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.kind === 'directory' ? (
                    <Folder className="h-4 w-4 text-amber-300 shrink-0" />
                  ) : (
                    <File className="h-4 w-4 text-sky-300 shrink-0" />
                  )}
                  <span className="truncate">{item.name}</span>
                </div>
                <span className="font-mono-tabular text-slate-300 shrink-0">
                  {item.kind === 'directory' ? 'مجلد' : formatBytes(item.size)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
