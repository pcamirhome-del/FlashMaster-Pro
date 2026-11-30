import React, { useMemo, useState } from 'react';
import { CalendarClock, HardDrive, Cpu, Usb, RefreshCw } from 'lucide-react';
import type { BridgeStatus, UsbHardwareInfo, VolumePartitionInfo } from '../types/flashmaster';
import type { DirectorySummary } from '../hooks/useFileSystem';
import { formatBytes, formatDateAr } from '../utils/fileClassification';
import { BridgeRequiredBadge } from './BridgeRequiredBadge';

interface DeviceDetailsTabProps {
  summary: DirectorySummary | null;
  usbInfo: UsbHardwareInfo;
  usbError: string | null;
  isWebUsbSupported: boolean;
  onRequestWebUsb: () => void;
  bridge: BridgeStatus;
  onMountDrive: () => void;
  onRescan: () => void;
  onOpenBridgeModal: () => void;
  scanning: boolean;
}

export const DeviceDetailsTab: React.FC<DeviceDetailsTabProps> = ({
  summary,
  usbInfo,
  usbError,
  isWebUsbSupported,
  onRequestWebUsb,
  bridge,
  onMountDrive,
  onRescan,
  onOpenBridgeModal,
  scanning,
}) => {
  const [selectedVolumeLetter, setSelectedVolumeLetter] = useState<string>('');

  // Pick removable drive automatically when Bridge is connected, or user-selected drive
  const matchedVolume: VolumePartitionInfo | null = useMemo(() => {
    if (!bridge.connected || bridge.drives.length === 0) return null;
    if (selectedVolumeLetter) {
      return bridge.drives.find((d) => d.driveLetter === selectedVolumeLetter) ?? null;
    }
    const removable = bridge.drives.find((d) => d.driveType.toLowerCase().includes('removable'));
    return removable ?? bridge.drives.find((d) => !d.isSystemDrive) ?? bridge.drives[0] ?? null;
  }, [bridge.connected, bridge.drives, selectedVolumeLetter]);

  const activeUsb: UsbHardwareInfo = useMemo(() => {
    if (usbInfo.source !== 'none') return usbInfo;
    if (bridge.connected && bridge.usbDevices.length > 0) {
      return bridge.usbDevices[0];
    }
    return usbInfo;
  }, [usbInfo, bridge.connected, bridge.usbDevices]);

  // Real capacity numbers
  const totalBytes = matchedVolume ? matchedVolume.totalBytes : 0;
  const usedBytes = matchedVolume ? matchedVolume.usedBytes : (summary?.totalUsedBytes ?? 0);
  const freeBytes = matchedVolume ? matchedVolume.freeBytes : 0;
  const usedPercent =
    totalBytes > 0 ? Math.min(100, Math.max(0, Number(((usedBytes / totalBytes) * 100).toFixed(1)))) : 0;

  return (
    <div className="space-y-5">
      {/* Action / Source Header */}
      <div className="fluent-glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">تفاصيل الفلاشة والعتاد الحقيقي</h2>
            <p className="text-xs sm:text-sm text-sky-100/75 mt-1">
              قراءة مباشرة من نظام الملفات المختار ومنفذ USB بدون أي بيانات تقديرية أو افتراضية.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {isWebUsbSupported && (
              <button
                type="button"
                onClick={onRequestWebUsb}
                className="inline-flex items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/20 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-500/35 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Usb className="h-4 w-4 text-sky-300" />
                قراءة شريحة USB (WebUSB)
              </button>
            )}
            {summary ? (
              <button
                type="button"
                onClick={onRescan}
                disabled={scanning}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-50 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
                إعادة فحص البيانات
              </button>
            ) : (
              <button
                type="button"
                onClick={onMountDrive}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:bg-sky-300 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <HardDrive className="h-4 w-4" />
                اختيار الفلاشة للبدء
              </button>
            )}
          </div>
        </div>

        {usbError && (
          <div className="mt-3 rounded-xl border border-amber-300/35 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-100">
            {usbError}
          </div>
        )}

        {bridge.connected && bridge.drives.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/15 pt-4">
            <label htmlFor="volume-select" className="text-xs font-semibold text-sky-200">
              قرص الويندوز المكتشف عبر المساعد المحلي:
            </label>
            <select
              id="volume-select"
              value={matchedVolume?.driveLetter ?? ''}
              onChange={(e) => setSelectedVolumeLetter(e.target.value)}
              className="rounded-xl border border-white/25 bg-slate-900/70 px-3 py-1.5 text-sm text-white focus:border-sky-400 focus:outline-none"
            >
              {bridge.drives.map((d) => (
                <option key={d.driveLetter} value={d.driveLetter}>
                  {d.driveLetter}: ({d.label}) · {d.fileSystem} · {formatBytes(d.totalBytes)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 3 Primary Detail Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: Creation / Manufacture Date */}
        <section className="fluent-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-sky-200">تاريخ بدء الفلاشة / التصنيع</h3>
              <p className="text-xs text-slate-300/80 mt-0.5">أقدم بصمة زمنية مسجلة في نظام الملفات أو الشريحة</p>
            </div>
            <CalendarClock className="h-5 w-5 text-sky-300 shrink-0" />
          </div>

          <div className="space-y-3 border-t border-white/10 pt-3">
            <div>
              <div className="text-xs text-slate-300">تاريخ أقدم ملف مسجل</div>
              <div className="mt-1 text-sm font-bold text-white tabular-nums">
                {summary?.earliestTimestampMs
                  ? formatDateAr(summary.earliestTimestampMs)
                  : 'غير متاح من شريحة الهاردوير'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-300">آخر تعديل مرصود</div>
              <div className="mt-1 text-sm font-semibold text-sky-100 tabular-nums">
                {summary?.latestTimestampMs
                  ? formatDateAr(summary.latestTimestampMs)
                  : 'غير متاح من شريحة الهاردوير'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-300">تاريخ تصنيع شريحة الكنترولر</div>
              <div className="mt-1 text-xs font-medium text-slate-200">
                غير متاح من شريحة الهاردوير
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Flash Capacity */}
        <section className="fluent-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-sky-200">سعة الفلاشة والمساحة</h3>
              <p className="text-xs text-slate-300/80 mt-0.5">
                {matchedVolume
                  ? `قراءة فعلية من ويندوز (${matchedVolume.driveLetter}:)`
                  : 'حجم الملفات الممسوحة عبر المتصفح'}
              </p>
            </div>
            <HardDrive className="h-5 w-5 text-sky-300 shrink-0" />
          </div>

          <div className="space-y-3 border-t border-white/10 pt-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <div className="text-[11px] text-slate-300">السعة الكلية</div>
                <div className="mt-1 text-xs sm:text-sm font-bold text-white font-mono-tabular">
                  {totalBytes > 0 ? formatBytes(totalBytes) : 'غير متاح'}
                </div>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <div className="text-[11px] text-slate-300">المستخدم</div>
                <div className="mt-1 text-xs sm:text-sm font-bold text-sky-300 font-mono-tabular">
                  {summary || matchedVolume ? formatBytes(usedBytes) : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <div className="text-[11px] text-slate-300">المتاح</div>
                <div className="mt-1 text-xs sm:text-sm font-bold text-emerald-300 font-mono-tabular">
                  {matchedVolume ? formatBytes(freeBytes) : 'غير متاح'}
                </div>
              </div>
            </div>

            {/* Animated Royal Blue Glass Capacity Bar */}
            <div>
              <div className="flex items-center justify-between text-xs text-slate-200 mb-1.5">
                <span>نسبة الامتلاء</span>
                <span className="font-mono-tabular font-bold">
                  {totalBytes > 0 ? `${usedPercent}%` : summary ? `${summary.totalFiles} ملف · ${summary.totalFolders} مجلد` : '0%'}
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-950/60 border border-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-sky-300 via-blue-400 to-blue-600 transition-all duration-500"
                  style={{ width: `${totalBytes > 0 ? usedPercent : summary && summary.totalUsedBytes > 0 ? 100 : 0}%` }}
                />
              </div>
            </div>

            {!bridge.connected && (
              <BridgeRequiredBadge compact onOpenBridgeModal={onOpenBridgeModal} />
            )}
          </div>
        </section>

        {/* Card 3: Memory Type, FileSystem & USB Interface */}
        <section className="fluent-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-sky-200">نوع الذاكرة والواجهة</h3>
              <p className="text-xs text-slate-300/80 mt-0.5">بيانات نظام الملفات ومعرّفات USB الفعلية</p>
            </div>
            <Cpu className="h-5 w-5 text-sky-300 shrink-0" />
          </div>

          <div className="space-y-2.5 border-t border-white/10 pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">نظام الملفات (FileSystem)</span>
              <span className="font-mono-tabular font-bold text-white">
                {matchedVolume ? matchedVolume.fileSystem : 'يتطلب المساعد المحلي'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">بروتوكول USB</span>
              <span className="font-mono-tabular font-semibold text-sky-200">
                {activeUsb.usbVersion || 'غير مقروء'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">معرف البائع / المنتج (VID / PID)</span>
              <span className="font-mono-tabular font-bold text-sky-300" dir="ltr">
                {activeUsb.vid || activeUsb.pid
                  ? `${activeUsb.vid || '----'} : ${activeUsb.pid || '----'}`
                  : 'غير مقروء'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">الشركة المصنعة / الموديل</span>
              <span className="font-semibold text-white truncate max-w-[180px]" title={`${activeUsb.manufacturer} ${activeUsb.product}`}>
                {activeUsb.product || activeUsb.manufacturer || 'غير متاح من شريحة الهاردوير'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">الرقم التسلسلي (Serial)</span>
              <span className="font-mono-tabular text-slate-100 truncate max-w-[180px]" dir="ltr">
                {activeUsb.serialNumber || 'غير متاح'}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
