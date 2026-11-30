import React, { useMemo, useState } from 'react';
import {
  ArchiveRestore,
  FolderOpen,
  Trash2,
  Image as ImageIcon,
  Film,
  Music,
  Folder,
  FileText,
  Package,
  HardDrive,
  Search,
  AlertTriangle,
} from 'lucide-react';
import type {
  BackupCategoryConfig,
  BackupProgressState,
  BridgeStatus,
  FileCategory,
  ScannedEntry,
} from '../types/flashmaster';
import { formatBytes, formatDateAr, getCategoryLabelAr } from '../utils/fileClassification';
import { BackupModal } from './BackupModal';
import { MediaViewerModal } from './MediaViewerModal';
import { FolderTreeModal } from './FolderTreeModal';

interface BackupTabProps {
  rootName: string | null;
  entries: ScannedEntry[];
  scanning: boolean;
  isDirectoryPickerSupported: boolean;
  backupProgress: BackupProgressState;
  bridge: BridgeStatus;
  onMountDrive: () => void;
  onStartBackup: (
    config: BackupCategoryConfig,
    destDirHandle: FileSystemDirectoryHandle | null,
    signal: AbortSignal
  ) => Promise<void>;
  onResetBackupProgress: () => void;
  onDeleteEntries: (targets: ScannedEntry[]) => Promise<{ deletedCount: number; errors: string[] }>;
  onOpenExplorer: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
}

const FILTER_OPTIONS: Array<FileCategory | 'all'> = [
  'all',
  'images',
  'videos',
  'audio',
  'folders',
  'other',
  'programs',
];

function CategoryIcon({ category }: { category: FileCategory }) {
  switch (category) {
    case 'images': return <ImageIcon className="h-4 w-4 text-sky-300 shrink-0" />;
    case 'videos': return <Film className="h-4 w-4 text-indigo-300 shrink-0" />;
    case 'audio': return <Music className="h-4 w-4 text-emerald-300 shrink-0" />;
    case 'folders': return <Folder className="h-4 w-4 text-amber-300 shrink-0" />;
    case 'programs': return <Package className="h-4 w-4 text-cyan-300 shrink-0" />;
    default: return <FileText className="h-4 w-4 text-slate-300 shrink-0" />;
  }
}

export const BackupTab: React.FC<BackupTabProps> = ({
  rootName,
  entries,
  scanning,
  isDirectoryPickerSupported,
  backupProgress,
  bridge,
  onMountDrive,
  onStartBackup,
  onResetBackupProgress,
  onDeleteEntries,
  onOpenExplorer,
}) => {
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FileCategory | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewerEntry, setViewerEntry] = useState<ScannedEntry | null>(null);
  const [folderTreeEntry, setFolderTreeEntry] = useState<ScannedEntry | null>(null);
  const [confirmDeleteTargets, setConfirmDeleteTargets] = useState<ScannedEntry[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [windowsDrivePrefix, setWindowsDrivePrefix] = useState<string>('');

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return entries.filter((entry) => {
      if (activeFilter !== 'all' && entry.category !== activeFilter) return false;
      if (q && !entry.name.toLowerCase().includes(q) && !entry.path.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [entries, activeFilter, searchTerm]);

  const filteredTotalSize = useMemo(
    () => filteredEntries.reduce((sum, e) => sum + e.size, 0),
    [filteredEntries]
  );

  const allFilteredSelected =
    filteredEntries.length > 0 && filteredEntries.every((e) => selectedIds.has(e.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const e of filteredEntries) next.delete(e.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const e of filteredEntries) next.add(e.id);
        return next;
      });
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTargets || confirmDeleteTargets.length === 0) return;
    setDeleting(true);
    setActionNotice(null);
    const res = await onDeleteEntries(confirmDeleteTargets);
    setDeleting(false);
    setConfirmDeleteTargets(null);
    setSelectedIds(new Set());
    if (res.errors.length > 0) {
      setActionNotice(`تم حذف ${res.deletedCount} عنصر. أخطاء: ${res.errors[0]}`);
    } else {
      setActionNotice(`تم حذف ${res.deletedCount} عنصر من الفلاشة بنجاح.`);
    }
  };

  const handleFolderButton = async (entry: ScannedEntry) => {
    setActionNotice(null);
    if (bridge.connected && windowsDrivePrefix) {
      const winPath = `${windowsDrivePrefix.replace(/\\+$/, '')}\\${entry.path.replace(/\//g, '\\')}`;
      const res = await onOpenExplorer(winPath);
      if (res.ok) return;
      setActionNotice(res.error || 'تعذر فتح مستكشف ويندوز، سيتم عرض الشجرة الداخلية.');
    }
    setFolderTreeEntry(entry);
  };

  const selectedList = useMemo(
    () => entries.filter((e) => selectedIds.has(e.id)),
    [entries, selectedIds]
  );

  const isPlayableMedia = (e: ScannedEntry) =>
    e.kind === 'file' && (e.category === 'images' || e.category === 'videos' || e.category === 'audio');

  return (
    <div className="space-y-5">
      {/* Top Action Header */}
      <div className="fluent-glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">النسخ الاحتياطي وإدارة الوسائط</h2>
            <p className="text-xs sm:text-sm text-sky-100/75 mt-1">
              نسخ انتقائي حقيقي لملفات الفلاشة، تصفية فورية، معاينة وتشغيل احترافي للوسائط، وحذف آمن.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!rootName ? (
              <button
                type="button"
                onClick={onMountDrive}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300 transition whitespace-nowrap cursor-pointer"
              >
                <HardDrive className="h-4 w-4" />
                اختيار الفلاشة أولاً
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg hover:bg-sky-300 transition whitespace-nowrap cursor-pointer"
              >
                <ArchiveRestore className="h-4 w-4" />
                نسخ بيانات الفلاشة
              </button>
            )}
          </div>
        </div>

        {bridge.connected && bridge.drives.length > 0 && rootName && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/15 pt-3.5 text-xs">
            <label htmlFor="explorer-drive-map" className="font-semibold text-sky-200">
              ربط مسار زر الفولدر بقرص ويندوز (Explorer):
            </label>
            <select
              id="explorer-drive-map"
              value={windowsDrivePrefix}
              onChange={(e) => setWindowsDrivePrefix(e.target.value)}
              className="rounded-xl border border-white/25 bg-slate-900/80 px-3 py-1.5 text-sm text-white focus:outline-none"
            >
              <option value="">عارض المجلد الداخلي (وضع المتصفح)</option>
              {bridge.drives.map((d) => (
                <option key={d.driveLetter} value={`${d.driveLetter}:\\`}>
                  فتح في Windows Explorer ({d.driveLetter}:\ — {d.label})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Empty State if no drive selected */}
      {!rootName && (
        <div className="fluent-glass rounded-2xl p-10 text-center space-y-3">
          <HardDrive className="h-10 w-10 text-sky-300 mx-auto" />
          <h3 className="text-base font-bold text-white">لم يتم تحميل محتويات الفلاشة بعد</h3>
          <p className="text-xs sm:text-sm text-slate-300 max-w-md mx-auto">
            اضغط على <strong>&quot;اختيار الفلاشة&quot;</strong> لتحديد محرك الفلاشة أو المجلد، وسيتم فحص وتصنيف جميع الصور والفيديوهات والصوتيات والبرامج تلقائياً.
          </p>
        </div>
      )}

      {rootName && (
        <div className="space-y-3">
          {/* Separate Top Category Filter Bar directly above the table */}
          <div className="fluent-glass rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_OPTIONS.map((cat) => {
                const isActive = activeFilter === cat;
                const count =
                  cat === 'all'
                    ? entries.length
                    : entries.filter((e) => e.category === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveFilter(cat)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold border transition whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'border-sky-300 bg-sky-400 text-slate-950 shadow'
                        : 'border-white/20 bg-white/10 text-slate-100 hover:bg-white/20'
                    }`}
                  >
                    <span>{getCategoryLabelAr(cat)}</span>
                    <span className={`font-mono-tabular text-[11px] ${isActive ? 'text-slate-900' : 'text-sky-200'}`}>
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="font-mono-tabular text-sky-200">
                المعروض: {filteredEntries.length} عنصر · {formatBytes(filteredTotalSize)}
              </span>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-300 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="بحث بالاسم..."
                  className="rounded-xl border border-white/20 bg-slate-950/50 pr-8 pl-3 py-1.5 text-sm text-white placeholder:text-slate-400 focus:border-sky-400 focus:outline-none w-44 sm:w-52"
                />
              </div>
            </div>
          </div>

          {actionNotice && (
            <div className="rounded-xl border border-sky-300/35 bg-sky-500/15 px-4 py-2.5 text-xs text-sky-100">
              {actionNotice}
            </div>
          )}

          {/* Table Card */}
          <div className="fluent-glass rounded-2xl overflow-hidden">
            {/* Bulk Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 px-4 py-3 bg-slate-950/30">
              <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-bold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  className="h-4 w-4 accent-sky-400 rounded cursor-pointer"
                />
                <span>تحديد الكل ({filteredEntries.length})</span>
              </label>

              {selectedList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTargets(selectedList)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/90 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-500 transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف المحدد ({selectedList.length})
                </button>
              )}
            </div>

            {scanning ? (
              <div className="p-8 text-center text-sm text-sky-200">جاري قراءة وفهرسة الملفات...</div>
            ) : filteredEntries.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-300">
                لا توجد ملفات مطابقة لهذا التصنيف في الفلاشة.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-white/15 text-[11px] sm:text-xs text-sky-200/90 bg-slate-950/25">
                      <th className="py-3 px-3 w-10"></th>
                      <th className="py-3 px-3 font-bold">الاسم والمسار</th>
                      <th className="py-3 px-3 font-bold whitespace-nowrap">التصنيف</th>
                      <th className="py-3 px-3 font-bold whitespace-nowrap">الحجم</th>
                      <th className="py-3 px-3 font-bold whitespace-nowrap hidden md:table-cell">آخر تعديل</th>
                      <th className="py-3 px-3 font-bold whitespace-nowrap text-left">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 text-xs sm:text-sm">
                    {filteredEntries.map((entry) => {
                      const playable = isPlayableMedia(entry);
                      return (
                        <tr
                          key={entry.id}
                          className="hover:bg-white/10 transition-colors"
                        >
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(entry.id)}
                              onChange={() => toggleRow(entry.id)}
                              aria-label={`تحديد ${entry.name}`}
                              className="h-4 w-4 accent-sky-400 rounded cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 max-w-[260px] sm:max-w-md">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CategoryIcon category={entry.category} />
                              <div className="min-w-0">
                                {playable ? (
                                  <button
                                    type="button"
                                    onClick={() => setViewerEntry(entry)}
                                    className="font-bold text-sky-200 hover:text-white hover:underline truncate block max-w-full text-right cursor-pointer"
                                  >
                                    {entry.name}
                                  </button>
                                ) : (
                                  <span className="font-semibold text-white truncate block">
                                    {entry.name}
                                  </span>
                                )}
                                <span className="text-[11px] text-slate-300/80 font-mono-tabular truncate block" dir="ltr">
                                  {entry.path}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-200">
                            {getCategoryLabelAr(entry.category)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-sky-100">
                            {entry.kind === 'directory' ? '—' : formatBytes(entry.size)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-xs text-slate-300 hidden md:table-cell">
                            {entry.lastModified > 0 ? formatDateAr(entry.lastModified) : '—'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleFolderButton(entry)}
                                title="فتح المجلد المحتوي"
                                className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500/30 transition cursor-pointer"
                              >
                                <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
                                <span className="hidden sm:inline">فولدر</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTargets([entry])}
                                title="حذف من الفلاشة"
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 transition cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">حذف</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      <BackupModal
        open={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        entries={entries}
        isDirectoryPickerSupported={isDirectoryPickerSupported}
        progress={backupProgress}
        onStartBackup={onStartBackup}
        onResetProgress={onResetBackupProgress}
      />

      <MediaViewerModal
        entry={viewerEntry}
        onClose={() => setViewerEntry(null)}
      />

      <FolderTreeModal
        open={!!folderTreeEntry}
        onClose={() => setFolderTreeEntry(null)}
        targetEntry={folderTreeEntry}
        allEntries={entries}
        rootName={rootName || ''}
      />

      {/* Delete Confirmation Modal */}
      {confirmDeleteTargets && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="fluent-modal w-full max-w-md rounded-2xl p-6 text-slate-100 space-y-4">
            <div className="flex items-center gap-3 text-rose-300">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h3 className="text-base font-bold text-white">تأكيد الحذف النهائي</h3>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed">
              هل أنت متأكد من حذف{' '}
              <strong>
                {confirmDeleteTargets.length === 1
                  ? confirmDeleteTargets[0].name
                  : `${confirmDeleteTargets.length} عنصر محدد`}
              </strong>{' '}
              مباشرة من الفلاشة؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTargets(null)}
                disabled={deleting}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="rounded-xl bg-rose-500 px-5 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'جاري الحذف...' : 'نعم، احذف الآن'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
