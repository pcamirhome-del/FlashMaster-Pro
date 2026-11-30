import React, { useRef, useState } from 'react';
import {
  Zap,
  ShieldAlert,
  Syringe,
  Terminal,
  Ban,
  HardDrive,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { BridgeStatus, FormatLogEntry } from '../types/flashmaster';
import { formatBytes } from '../utils/fileClassification';

interface ToolsTabProps {
  rootHandle: FileSystemDirectoryHandle | null;
  rootName: string | null;
  bridge: BridgeStatus;
  onMountDrive: () => void;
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

type ActiveToolOp = 'none' | 'quick' | 'secure' | 'inject';

export const ToolsTab: React.FC<ToolsTabProps> = ({
  rootHandle,
  rootName,
  bridge,
  onMountDrive,
  onQuickFormatHandle,
  onSecureWipeHandle,
  onInjectDecoysHandle,
  onBridgeQuickFormat,
  onStreamBridgeNdjson,
}) => {
  const [activeOp, setActiveOp] = useState<ActiveToolOp>('none');
  const [quickLogs, setQuickLogs] = useState<FormatLogEntry[]>([]);
  // Strict rolling-10 array for secure wipe
  const [rollingTenLogs, setRollingTenLogs] = useState<FormatLogEntry[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Injection progress state
  const [injectCountTarget, setInjectCountTarget] = useState<number>(50000);
  const [injectProgress, setInjectProgress] = useState<{
    injected: number;
    total: number;
    rate: number;
    elapsedSec: number;
    done: boolean;
  }>({ injected: 0, total: 50000, rate: 0, elapsedSec: 0, done: false });

  // Optional Windows bridge target drive for native format/cipher/injection
  const [bridgeDriveLetter, setBridgeDriveLetter] = useState<string>('');
  const [bridgeFsType, setBridgeFsType] = useState<'EXFAT' | 'FAT32' | 'NTFS'>('EXFAT');

  // Confirmation modal before destructive format
  const [pendingFormatType, setPendingFormatType] = useState<'quick' | 'secure' | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const removableDrives = bridge.drives.filter((d) => !d.isSystemDrive);

  const handleCancelOp = () => {
    abortRef.current?.abort();
    setActiveOp('none');
    setStatusMessage('تم إيقاف العملية بواسطة المستخدم.');
  };

  const executeQuickFormat = async () => {
    setPendingFormatType(null);
    setErrorMessage(null);
    setQuickLogs([]);
    setRollingTenLogs([]);
    setInjectProgress({ injected: 0, total: injectCountTarget, rate: 0, elapsedSec: 0, done: false });

    const controller = new AbortController();
    abortRef.current = controller;
    setActiveOp('quick');
    setStatusMessage('جاري تنفيذ الفورمات السريع...');

    try {
      if (bridge.connected && bridgeDriveLetter) {
        const res = await onBridgeQuickFormat(bridgeDriveLetter, bridgeFsType);
        if (!res.ok) throw new Error(res.error || 'فشل فورمات القرص عبر المساعد المحلي');
        setQuickLogs([
          {
            id: `${Date.now()}-bridge`,
            path: `${bridgeDriveLetter}:\\ (${bridgeFsType})`,
            status: 'تم تنفيذ الفورمات السريع على نظام الملفات',
            timestamp: Date.now(),
          },
        ]);
        setStatusMessage('تم الفورمات');
      } else {
        if (!rootHandle) throw new Error('يرجى اختيار الفلاشة أولاً.');
        await onQuickFormatHandle(
          rootHandle,
          (entry) => {
            setQuickLogs((prev) => [...prev, entry]);
          },
          controller.signal
        );
        setStatusMessage('تم الفورمات');
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMessage(err instanceof Error ? err.message : 'فشل تنفيذ الفورمات.');
      }
    } finally {
      setActiveOp('none');
    }
  };

  const executeSecureWipe = async () => {
    setPendingFormatType(null);
    setErrorMessage(null);
    setQuickLogs([]);
    setRollingTenLogs([]);
    setInjectProgress({ injected: 0, total: injectCountTarget, rate: 0, elapsedSec: 0, done: false });

    const controller = new AbortController();
    abortRef.current = controller;
    setActiveOp('secure');
    setStatusMessage('جاري تنفيذ الفورمات القوي (3 تمريرات إتلاف عشوائي) لمنع الاسترجاع...');

    const pushRollingTen = (entry: FormatLogEntry) => {
      setRollingTenLogs((prev) => [...prev, entry].slice(-10));
    };

    try {
      if (bridge.connected && bridgeDriveLetter) {
        await onStreamBridgeNdjson(
          '/format-secure',
          { targetPath: `${bridgeDriveLetter}:\\`, confirmToken: 'CONFIRM_FORMAT' },
          (msg) => {
            if (msg.type === 'progress' || msg.type === 'error') {
              pushRollingTen({
                id: `${Date.now()}-${Math.random()}`,
                path: String(msg.path || ''),
                status: String(msg.status || 'تم الإتلاف'),
                timestamp: Date.now(),
              });
            } else if (msg.type === 'status') {
              setStatusMessage(String(msg.status || ''));
            } else if (msg.type === 'done') {
              setStatusMessage(String(msg.message || 'تم الفورمات القوي وإتلاف البيانات نهائياً'));
            }
          },
          controller.signal
        );
      } else {
        if (!rootHandle) throw new Error('يرجى اختيار الفلاشة أولاً.');
        await onSecureWipeHandle(rootHandle, pushRollingTen, controller.signal);
        setStatusMessage('تم الفورمات القوي وإتلاف البيانات نهائياً');
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMessage(err instanceof Error ? err.message : 'فشل تنفيذ الفورمات القوي.');
      }
    } finally {
      setActiveOp('none');
    }
  };

  const executeInjection = async () => {
    setErrorMessage(null);
    setQuickLogs([]);
    setRollingTenLogs([]);
    setInjectProgress({ injected: 0, total: injectCountTarget, rate: 0, elapsedSec: 0, done: false });

    const controller = new AbortController();
    abortRef.current = controller;
    setActiveOp('inject');
    setStatusMessage(`جاري حقن ${injectCountTarget.toLocaleString('en-US')} صورة مجهرية متفرقة لمنع استعادة الملفات القديمة...`);

    try {
      if (bridge.connected && bridgeDriveLetter) {
        await onStreamBridgeNdjson(
          '/inject-decoys',
          { targetPath: `${bridgeDriveLetter}:\\`, count: injectCountTarget },
          (msg) => {
            if (msg.type === 'progress') {
              setInjectProgress({
                injected: Number(msg.injected || 0),
                total: Number(msg.total || injectCountTarget),
                rate: Number(msg.rate || 0),
                elapsedSec: Number(msg.elapsedSec || 0),
                done: false,
              });
            } else if (msg.type === 'done') {
              setInjectProgress((prev) => ({
                ...prev,
                injected: Number(msg.injected || prev.total),
                done: true,
              }));
              setStatusMessage('تم الحقن');
            }
          },
          controller.signal
        );
      } else {
        if (!rootHandle) throw new Error('يرجى اختيار الفلاشة أولاً.');
        await onInjectDecoysHandle(
          rootHandle,
          injectCountTarget,
          (injected, total, rate, elapsedSec) => {
            setInjectProgress({ injected, total, rate, elapsedSec, done: injected >= total });
          },
          controller.signal
        );
        setInjectProgress((prev) => ({ ...prev, done: true }));
        setStatusMessage('تم الحقن');
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMessage(err instanceof Error ? err.message : 'فشل عملية الحقن.');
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
      {/* Target Summary Bar */}
      <div className="fluent-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">أدوات الفورمات والحماية ضد الاسترجاع</h2>
          <p className="text-xs sm:text-sm text-sky-100/75 mt-0.5">
            الهدف النشط:{' '}
            <span className="font-bold text-sky-200">
              {bridgeDriveLetter ? `قرص الويندوز (${bridgeDriveLetter}:)` : rootName || 'غير محدد'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {bridge.connected && removableDrives.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bridgeDriveLetter}
                onChange={(e) => setBridgeDriveLetter(e.target.value)}
                className="rounded-xl border border-white/25 bg-slate-900/80 px-3 py-2 text-sm text-white"
              >
                <option value="">استخدام الفلاشة المختارة بالمتصفح</option>
                {removableDrives.map((d) => (
                  <option key={d.driveLetter} value={d.driveLetter}>
                    {d.driveLetter}: ({d.label}) · {formatBytes(d.totalBytes)}
                  </option>
                ))}
              </select>
              {bridgeDriveLetter && (
                <select
                  value={bridgeFsType}
                  onChange={(e) => setBridgeFsType(e.target.value as 'EXFAT' | 'FAT32' | 'NTFS')}
                  className="rounded-xl border border-white/25 bg-slate-900/80 px-3 py-2 text-sm font-mono-tabular text-white"
                >
                  <option value="EXFAT">exFAT</option>
                  <option value="FAT32">FAT32</option>
                  <option value="NTFS">NTFS</option>
                </select>
              )}
            </div>
          )}

          {!rootHandle && !bridgeDriveLetter && (
            <button
              type="button"
              onClick={onMountDrive}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:bg-sky-300 transition cursor-pointer"
            >
              <HardDrive className="h-4 w-4" />
              اختيار الفلاشة
            </button>
          )}
        </div>
      </div>

      {/* 3 Side-by-Side Glass Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Quick Format */}
        <section className="fluent-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">فورمات سريع</h3>
              <Zap className="h-5 w-5 text-sky-300" />
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              حذف سريع ومتسلسل لجميع الملفات والمجلدات الموجودة على الفلاشة مع عرض كل ملف يتم حذفه لحظياً.
            </p>
          </div>
          <button
            type="button"
            disabled={activeOp !== 'none' || (!rootHandle && !bridgeDriveLetter)}
            onClick={() => setPendingFormatType('quick')}
            className="w-full rounded-xl bg-sky-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-40 transition cursor-pointer"
          >
            فورمات
          </button>
        </section>

        {/* Card 2: Deep Unrecoverable Secure Wipe */}
        <section className="fluent-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">فورمات قوي (غير قابل للاسترجاع)</h3>
              <ShieldAlert className="h-5 w-5 text-rose-300" />
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              الكتابة فوق كل ملف بـ 3 تمريرات (0x00 ثم 0xFF ثم بايتات عشوائية مشفرة) قبل الحذف لمنع برامج الاستعادة المدفوعة والمجانية.
            </p>
          </div>
          <button
            type="button"
            disabled={activeOp !== 'none' || (!rootHandle && !bridgeDriveLetter)}
            onClick={() => setPendingFormatType('secure')}
            className="w-full rounded-xl bg-rose-500 py-2.5 text-sm font-bold text-white hover:bg-rose-400 disabled:opacity-40 transition cursor-pointer"
          >
            فورمات قوي
          </button>
        </section>

        {/* Card 3: 50,000+ Micro-Image Decoy Injection */}
        <section className="fluent-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">حقن الفلاشه (50,000+ صورة)</h3>
              <Syringe className="h-5 w-5 text-emerald-300" />
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              حقن عشرات الآلاف من الصور المجهرية الفريدة داخل مجلدات منظمة (<span className="font-mono-tabular">_inj_001..050</span>) بتقنية Web Workers لتعبئة القطاعات ومنع استعادة أي بيانات سابقة.
            </p>
            <div className="pt-1">
              <label htmlFor="inject-count" className="text-[11px] text-sky-200 block mb-1">
                عدد الصور المستهدف:
              </label>
              <select
                id="inject-count"
                value={injectCountTarget}
                disabled={activeOp !== 'none'}
                onChange={(e) => setInjectCountTarget(Number(e.target.value))}
                className="w-full rounded-xl border border-white/25 bg-slate-900/80 px-3 py-1.5 text-sm font-mono-tabular text-white"
              >
                <option value={50000}>50,000 صورة (القياسي الموصى به)</option>
                <option value={65000}>65,000 صورة (تغطية موسعة)</option>
                <option value={10000}>10,000 صورة (اختبار سريع)</option>
              </select>
            </div>
          </div>
          <button
            type="button"
            disabled={activeOp !== 'none' || (!rootHandle && !bridgeDriveLetter)}
            onClick={executeInjection}
            className="w-full rounded-xl bg-emerald-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40 transition cursor-pointer"
          >
            حقن الفلاشه
          </button>
        </section>
      </div>

      {/* Live Terminal / Activity Monitor */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-3">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-sky-300" />
            <h3 className="text-sm font-bold text-white">شاشة المتابعة والنشاط الفوري</h3>
          </div>
          {activeOp !== 'none' && (
            <button
              type="button"
              onClick={handleCancelOp}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/85 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500 cursor-pointer"
            >
              <Ban className="h-3.5 w-3.5" />
              إيقاف العملية
            </button>
          )}
        </div>

        {errorMessage && (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-100">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div className="flex items-center gap-2 text-sm font-bold text-sky-200">
            {(statusMessage === 'تم الفورمات' ||
              statusMessage === 'تم الحقن' ||
              statusMessage.includes('نهائياً')) && <CheckCircle2 className="h-5 w-5 text-emerald-300 shrink-0" />}
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Injection Live Progress */}
        {(activeOp === 'inject' || injectProgress.injected > 0) && (
          <div className="rounded-xl border border-white/15 bg-slate-950/55 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <span className="text-emerald-200 tabular-nums">
                تم حقن {injectProgress.injected.toLocaleString('en-US')} / {injectProgress.total.toLocaleString('en-US')} صورة
              </span>
              <span className="font-mono-tabular text-sky-300">
                {injectPct}% · {injectProgress.rate.toLocaleString('en-US')} ملف/ثانية · {injectProgress.elapsedSec}ث
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-900 border border-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-l from-emerald-300 to-sky-400 transition-all duration-150"
                style={{ width: `${injectPct}%` }}
              />
            </div>
            {injectProgress.done && (
              <div className="text-sm font-bold text-emerald-300">تم الحقن</div>
            )}
          </div>
        )}

        {/* Rolling-10 Log for Secure Wipe */}
        {rollingTenLogs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-rose-200">
              سجل الإتلاف المتجدد (يعرض أحدث 10 ملفات فقط لحماية الأداء):
            </div>
            <div className="rounded-xl border border-white/15 bg-slate-950/70 divide-y divide-white/10">
              {rollingTenLogs.slice(-10).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs font-mono-tabular"
                >
                  <span className="text-slate-100 truncate" dir="ltr">
                    {item.path}
                  </span>
                  <span className="text-rose-300 shrink-0">{item.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Format Sequential Log */}
        {quickLogs.length > 0 && (
          <div className="rounded-xl border border-white/15 bg-slate-950/70 max-h-60 overflow-y-auto divide-y divide-white/10">
            {quickLogs.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs font-mono-tabular"
              >
                <span className="text-slate-100 truncate" dir="ltr">
                  {item.path}
                </span>
                <span className="text-sky-300 shrink-0">{item.status}</span>
              </div>
            ))}
          </div>
        )}

        {!statusMessage && quickLogs.length === 0 && rollingTenLogs.length === 0 && injectProgress.injected === 0 && (
          <div className="text-xs text-slate-300 py-4 text-center">
            في انتظار اختيار إحدى الأدوات بالأعلى لبدء التنفيذ الفوري.
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {pendingFormatType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="fluent-modal w-full max-w-md rounded-2xl p-6 text-slate-100 space-y-4">
            <div className="flex items-center gap-3 text-amber-300">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h3 className="text-base font-bold text-white">
                {pendingFormatType === 'secure' ? 'تأكيد الفورمات القوي النهائي' : 'تأكيد الفورمات السريع'}
              </h3>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed">
              سيتم مسح جميع الملفات والمجلدات داخل{' '}
              <strong className="text-white">
                {bridgeDriveLetter ? `${bridgeDriveLetter}:\\` : rootName}
              </strong>
              {pendingFormatType === 'secure'
                ? ' مع إتلاف البيانات بـ 3 تمريرات عشوائية بحيث يستحيل استرجاعها نهائياً.'
                : '.'}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingFormatType(null)}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={pendingFormatType === 'secure' ? executeSecureWipe : executeQuickFormat}
                className={`rounded-xl px-5 py-2 text-xs font-bold text-white cursor-pointer ${
                  pendingFormatType === 'secure' ? 'bg-rose-500 hover:bg-rose-400' : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                }`}
              >
                متابعة التنفيذ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
