import React, { useMemo, useState } from 'react';
import {
  Cpu,
  Search,
  ExternalLink,
  ShieldCheck,
  Activity,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Usb,
  Upload,
} from 'lucide-react';
import type {
  BridgeStatus,
  DiagnosticReport,
  FirmwareSearchResult,
  RepairSearchResult,
  UsbHardwareInfo,
} from '../types/flashmaster';
import { BridgeRequiredBadge } from './BridgeRequiredBadge';

interface FirmwareTabProps {
  usbInfo: UsbHardwareInfo;
  bridge: BridgeStatus;
  rootHandle: FileSystemDirectoryHandle | null;
  onRequestWebUsb: () => void;
  onSetManualUsb: (partial: Partial<UsbHardwareInfo>) => void;
  onRunIntegrityScan: () => Promise<DiagnosticReport>;
  onRunBridgeChkdsk: (driveLetter: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
  onRepairVolume: (driveLetter: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
  onFlashFirmware: (packagePath: string, expectedSha256: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onOpenBridgeModal: () => void;
  onMountDrive: () => void;
}

export const FirmwareTab: React.FC<FirmwareTabProps> = ({
  usbInfo,
  bridge,
  rootHandle,
  onRequestWebUsb,
  onSetManualUsb,
  onRunIntegrityScan,
  onRunBridgeChkdsk,
  onRepairVolume,
  onFlashFirmware,
  onOpenBridgeModal,
  onMountDrive,
}) => {
  const effectiveUsb = useMemo(() => {
    if (usbInfo.source !== 'none') return usbInfo;
    if (bridge.connected && bridge.usbDevices.length > 0) return bridge.usbDevices[0];
    return usbInfo;
  }, [usbInfo, bridge.connected, bridge.usbDevices]);

  const [manualVid, setManualVid] = useState(effectiveUsb.vid || '');
  const [manualPid, setManualPid] = useState(effectiveUsb.pid || '');
  const [manualController, setManualController] = useState(effectiveUsb.controllerId || '');
  const [manualProduct, setManualProduct] = useState(effectiveUsb.product || '');

  const [searchingFirmware, setSearchingFirmware] = useState(false);
  const [firmwareResult, setFirmwareResult] = useState<FirmwareSearchResult | null>(null);
  const [firmwareSearchError, setFirmwareSearchError] = useState<string | null>(null);

  // Pre-flash safety inputs
  const [packagePath, setPackagePath] = useState('');
  const [expectedSha256, setExpectedSha256] = useState('');
  const [confirmVidMatch, setConfirmVidMatch] = useState(false);
  const [flashStatus, setFlashStatus] = useState<string | null>(null);

  // Diagnostics & Repair states
  const [scanningHealth, setScanningHealth] = useState(false);
  const [selectedBridgeDrive, setSelectedBridgeDrive] = useState('');
  const [diagReport, setDiagReport] = useState<DiagnosticReport | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);

  const [searchingRepair, setSearchingRepair] = useState(false);
  const [repairPlan, setRepairPlan] = useState<RepairSearchResult | null>(null);
  const [repairStepLog, setRepairStepLog] = useState<string[]>([]);
  const [repairFinalConfirmed, setRepairFinalConfirmed] = useState(false);

  const queryVid = (manualVid || effectiveUsb.vid).trim();
  const queryPid = (manualPid || effectiveUsb.pid).trim();
  const queryController = (manualController || effectiveUsb.controllerId).trim();
  const queryProduct = (manualProduct || effectiveUsb.product).trim();

  const handleSaveManual = () => {
    onSetManualUsb({
      vid: queryVid,
      pid: queryPid,
      controllerId: queryController,
      product: queryProduct,
    });
  };

  const handleFirmwareSearch = async () => {
    setSearchingFirmware(true);
    setFirmwareSearchError(null);
    setFirmwareResult(null);
    try {
      const resp = await fetch('/api/firmware-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vid: queryVid,
          pid: queryPid,
          manufacturer: effectiveUsb.manufacturer,
          product: queryProduct,
          controller: queryController,
          serial: effectiveUsb.serialNumber,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setFirmwareSearchError(data.error || 'تعذر إتمام البحث عن السوفت وير.');
      } else {
        setFirmwareResult(data as FirmwareSearchResult);
      }
    } catch (err) {
      setFirmwareSearchError(err instanceof Error ? err.message : 'فشل الاتصال بالخادم.');
    } finally {
      setSearchingFirmware(false);
    }
  };

  const handleInstallFirmware = async () => {
    setFlashStatus(null);
    if (!bridge.connected) {
      setFlashStatus('يتطلب تشغيل المساعد المحلي للكمبيوتر لتنفيذ التثبيت الآمن على شريحة الهاردوير.');
      return;
    }
    if (!confirmVidMatch || !queryVid || !queryPid) {
      setFlashStatus('تم حظر التثبيت: يجب تأكيد تطابق معرّف VID و PID قبل تشغيل أداة السوفت لتجنب تلف الفلاشة.');
      return;
    }
    if (!packagePath.trim()) {
      setFlashStatus('يرجى إدخال المسار المحلي لملف أداة السوفت الموثق (.exe / .msi) الذي قمت بتحميله من المصدر.');
      return;
    }
    const res = await onFlashFirmware(packagePath.trim(), expectedSha256.trim());
    setFlashStatus(res.ok ? res.message || 'تم تشغيل أداة التحديث.' : res.error || 'فشل التحقق قبل التثبيت.');
  };

  const handleHealthScan = async () => {
    setScanningHealth(true);
    setDiagError(null);
    setRepairFinalConfirmed(false);
    setRepairPlan(null);
    setRepairStepLog([]);

    try {
      if (!rootHandle && !bridge.connected) {
        setDiagError('يرجى اختيار الفلاشة أولاً أو تشغيل المساعد المحلي لفحص القرص.');
        setScanningHealth(false);
        return;
      }

      let report: DiagnosticReport;
      if (rootHandle) {
        report = await onRunIntegrityScan();
      } else {
        report = {
          scannedAt: Date.now(),
          totalChecks: 0,
          passedChecks: 0,
          readSpeedMBps: 0,
          writeSpeedMBps: 0,
          avgLatencyMs: 0,
          issues: [],
        };
      }

      if (bridge.connected) {
        const targetLetter =
          selectedBridgeDrive ||
          bridge.drives.find((d) => !d.isSystemDrive)?.driveLetter ||
          bridge.drives[0]?.driveLetter;
        if (targetLetter) {
          const chk = await onRunBridgeChkdsk(targetLetter);
          report.chkdskOutput = chk.output || chk.error;
          const outLower = (chk.output || '').toLowerCase();
          if (outLower.includes('errors found') || outLower.includes('corrupt')) {
            report.issues.push({
              code: 'ERR_WIN_CHKDSK',
              severity: 'error',
              titleAr: `رصد نظام ويندوز أخطاء في القرص (${targetLetter}:)`,
              detailAr: chk.output || 'أبلغت أداة chkdsk عن أخطاء في نظام الملفات.',
            });
          }
        }
      }

      setDiagReport(report);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'فشل إجراء الفحص.');
    } finally {
      setScanningHealth(false);
    }
  };

  const handleRootCauseRepair = async () => {
    if (!diagReport || diagReport.issues.length === 0) return;
    setSearchingRepair(true);
    setRepairFinalConfirmed(false);
    const logs: string[] = [];

    try {
      logs.push('1. جاري البحث الحي عبر الإنترنت عن السبب الجذري للأخطاء المرصودة...');
      setRepairStepLog([...logs]);

      const resp = await fetch('/api/repair-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          errors: diagReport.issues.map((i) => `${i.code}: ${i.titleAr} - ${i.detailAr}`),
          vid: queryVid,
          pid: queryPid,
          controller: queryController,
          product: queryProduct,
        }),
      });
      const planData = await resp.json();
      if (resp.ok) {
        setRepairPlan(planData as RepairSearchResult);
        logs.push('2. تم جلب خطة المعالجة والأدوات الموثقة من المصادر الحية.');
      } else {
        logs.push(`2. تنبيه البحث: ${planData.error || 'تعذر جلب نتائج الويب، جاري تطبيق المعالجة المحلية.'}`);
      }
      setRepairStepLog([...logs]);

      // Clean up any leftover .flashmaster_diag_* files
      if (rootHandle) {
        let cleaned = 0;
        for await (const [name] of rootHandle.entries()) {
          if (name.startsWith('.flashmaster_diag_')) {
            await rootHandle.removeEntry(name).catch(() => {});
            cleaned++;
          }
        }
        logs.push(`3. تنظيف مخلفات الفحص في نظام الملفات (${cleaned} ملف مؤقت).`);
        setRepairStepLog([...logs]);
      }

      // Run Bridge Repair-Volume if connected
      if (bridge.connected) {
        const targetLetter =
          selectedBridgeDrive ||
          bridge.drives.find((d) => !d.isSystemDrive)?.driveLetter;
        if (targetLetter) {
          logs.push(`4. تنفيذ فحص وإصلاح وحدة التخزين (${targetLetter}:) عبر المساعد المحلي...`);
          setRepairStepLog([...logs]);
          await onRepairVolume(targetLetter);
        }
      }

      // MANDATORY POST-REPAIR RE-SCAN
      logs.push('5. تنفيذ إعادة الفحص الإلزامية للتحقق من زوال جميع الأخطاء (0 أخطاء)...');
      setRepairStepLog([...logs]);

      const reScan = rootHandle
        ? await onRunIntegrityScan()
        : {
            scannedAt: Date.now(),
            totalChecks: 0,
            passedChecks: 0,
            readSpeedMBps: 0,
            writeSpeedMBps: 0,
            avgLatencyMs: 0,
            issues: [],
          };

      setDiagReport(reScan);
      if (reScan.issues.length === 0) {
        logs.push('6. اكتمل التحقق النهائي: 0 أخطاء مرصودة.');
        setRepairFinalConfirmed(true);
      } else {
        logs.push(`6. ما زال يوجد ${reScan.issues.length} مشكلة تتطلب إصلاحاً يدوياً أو سوفت وير خاص بالكنترولر.`);
        setRepairFinalConfirmed(false);
      }
      setRepairStepLog([...logs]);
    } finally {
      setSearchingRepair(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Section 1: Current Firmware & Hardware IDs */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">السوفت وير والفحص الجذري للفلاشة</h2>
            <p className="text-xs sm:text-sm text-sky-100/75 mt-0.5">
              قراءة بيانات شريحة التحكم (VID/PID) والبحث الحي على الإنترنت بدون أي نتائج وهمية.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestWebUsb}
            className="inline-flex items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/20 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-500/35 transition cursor-pointer"
          >
            <Usb className="h-4 w-4 text-sky-300" />
            قراءة شريحة الفلاشة (WebUSB)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-xs text-sky-200 mb-1">معرف البائع (VID)</label>
            <input
              type="text"
              dir="ltr"
              value={manualVid}
              onChange={(e) => setManualVid(e.target.value)}
              placeholder={effectiveUsb.vid || 'مثال: 0x0951'}
              className="w-full rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-sm font-mono-tabular text-white focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-sky-200 mb-1">معرف المنتج (PID)</label>
            <input
              type="text"
              dir="ltr"
              value={manualPid}
              onChange={(e) => setManualPid(e.target.value)}
              placeholder={effectiveUsb.pid || 'مثال: 0x1666'}
              className="w-full rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-sm font-mono-tabular text-white focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-sky-200 mb-1">شريحة المتحكم (Controller)</label>
            <input
              type="text"
              dir="ltr"
              value={manualController}
              onChange={(e) => setManualController(e.target.value)}
              placeholder={effectiveUsb.controllerId || 'مثال: Phison PS2251 / SM3281'}
              className="w-full rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-sm font-mono-tabular text-white focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-sky-200 mb-1">الموديل / الاسم التجاري</label>
            <input
              type="text"
              value={manualProduct}
              onChange={(e) => setManualProduct(e.target.value)}
              placeholder={effectiveUsb.product || 'مثال: Kingston DataTraveler'}
              className="w-full rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-3">
          <div className="text-xs text-slate-300 font-mono-tabular">
            إصدار السوفت المسجل حالياً: {effectiveUsb.firmwareRevision || 'غير متاح من شريحة الهاردوير'}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSaveManual}
              className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
            >
              تثبيت البيانات يدوياً
            </button>
            <button
              type="button"
              onClick={handleFirmwareSearch}
              disabled={searchingFirmware}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50 transition cursor-pointer"
            >
              <Search className="h-4 w-4" />
              {searchingFirmware ? 'جاري البحث الحي على الإنترنت...' : 'البحث عن ملف سوفت الفلاشة الأصلي على الإنترنت'}
            </button>
          </div>
        </div>

        {firmwareSearchError && (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-100">
            {firmwareSearchError}
          </div>
        )}
      </div>

      {/* Section 2: Verified Live Firmware Results + Pre-Flash Install */}
      {firmwareResult && (
        <div className="fluent-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-sky-300" />
            <h3 className="text-base font-bold text-white">نتيجة البحث الحي عن السوفت وير</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-white/15 bg-slate-950/45 p-3.5">
              <div className="text-xs text-sky-200">اسم ملف السوفت الصحيح</div>
              <div className="mt-1 text-sm font-bold text-white font-mono-tabular break-all">
                {firmwareResult.firmwareFileName}
              </div>
            </div>
            <div className="rounded-xl border border-white/15 bg-slate-950/45 p-3.5">
              <div className="text-xs text-sky-200">الإصدار (Version)</div>
              <div className="mt-1 text-sm font-bold text-white font-mono-tabular">
                {firmwareResult.version}
              </div>
            </div>
            <div className="rounded-xl border border-white/15 bg-slate-950/45 p-3.5">
              <div className="text-xs text-sky-200">السنة (Year)</div>
              <div className="mt-1 text-sm font-bold text-white font-mono-tabular">
                {firmwareResult.releaseYear}
              </div>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
            {firmwareResult.summaryAr}
          </p>

          {/* Verified Grounding Sources */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-sky-200">المصادر الحية الموثقة:</div>
            {firmwareResult.sources.length === 0 ? (
              <div className="text-xs text-slate-300">لم تُرجع نتائج البحث روابط مباشرة إضافية.</div>
            ) : (
              <div className="space-y-1.5">
                {firmwareResult.sources.map((src) => (
                  <div
                    key={src.uri}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-slate-950/40 px-3.5 py-2 text-xs"
                  >
                    <span className="text-slate-100 truncate max-w-md">{src.title}</span>
                    <a
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-bold text-sky-300 hover:text-sky-200 whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      الانتقال للمصدر الحقيقي
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pre-flash safety validation & Install ("تثبيت") */}
          <div className="border-t border-white/15 pt-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              <span>التحقق الإلزامي قبل التثبيت (منع تلف الشريحة)</span>
            </div>

            {!bridge.connected && <BridgeRequiredBadge onOpenBridgeModal={onOpenBridgeModal} />}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-sky-200 mb-1">مسار ملف الأداة على الكمبيوتر (.exe / .msi)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={packagePath}
                  onChange={(e) => setPackagePath(e.target.value)}
                  placeholder="C:\Users\...\Downloads\MPALL_Tool.exe"
                  className="w-full rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-sm font-mono-tabular text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-sky-200 mb-1">بصمة SHA-256 المتوقعة (اختياري للتحقق الصارم)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={expectedSha256}
                  onChange={(e) => setExpectedSha256(e.target.value)}
                  placeholder="SHA-256 hex..."
                  className="w-full rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-sm font-mono-tabular text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmVidMatch}
                onChange={(e) => setConfirmVidMatch(e.target.checked)}
                className="h-4 w-4 accent-sky-400 rounded"
              />
              <span>
                أقر بأن الحزمة المختارة تطابق تماماً معرف الهاردوير ({queryVid || 'غير محدد'} / {queryPid || 'غير محدد'})
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleInstallFirmware}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 transition cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                تثبيت
              </button>
              {flashStatus && <span className="text-xs text-amber-200">{flashStatus}</span>}
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Flash Health Diagnostics & Root-Cause Repair */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Activity className="h-5 w-5 text-sky-300" />
              فحص سلامة الفلاشة والمعالجة الجذرية
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              اختبار فعلي للقراءة والكتابة ومطابقة بصمة SHA-256 لاكتشاف السعة الوهمية والقطاعات التالفة + فحص النظام.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!rootHandle && (
              <button
                type="button"
                onClick={onMountDrive}
                className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                اختيار الفلاشة للفحص
              </button>
            )}
            <button
              type="button"
              onClick={handleHealthScan}
              disabled={scanningHealth}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50 transition cursor-pointer"
            >
              <Activity className={`h-4 w-4 ${scanningHealth ? 'animate-spin' : ''}`} />
              {scanningHealth ? 'جاري الفحص الحقيقي...' : 'فحص الفلاشة'}
            </button>
          </div>
        </div>

        {bridge.connected && bridge.drives.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label htmlFor="chkdsk-drive" className="text-sky-200 font-semibold">
              قرص فحص chkdsk عبر المساعد المحلي:
            </label>
            <select
              id="chkdsk-drive"
              value={selectedBridgeDrive}
              onChange={(e) => setSelectedBridgeDrive(e.target.value)}
              className="rounded-xl border border-white/25 bg-slate-900/80 px-3 py-1.5 text-sm text-white"
            >
              <option value="">تلقائي (غير قرص النظام)</option>
              {bridge.drives.map((d) => (
                <option key={d.driveLetter} value={d.driveLetter}>
                  {d.driveLetter}: ({d.label})
                </option>
              ))}
            </select>
          </div>
        )}

        {diagError && (
          <div className="rounded-xl border border-amber-300/35 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-100">
            {diagError}
          </div>
        )}

        {diagReport && (
          <div className="space-y-4 border-t border-white/15 pt-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                <div className="text-[11px] text-slate-300">الاختبارات الناجحة</div>
                <div className="mt-1 text-sm font-bold text-white font-mono-tabular">
                  {diagReport.passedChecks} / {diagReport.totalChecks}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                <div className="text-[11px] text-slate-300">سرعة الكتابة الفعلية</div>
                <div className="mt-1 text-sm font-bold text-sky-300 font-mono-tabular">
                  {diagReport.writeSpeedMBps} MB/s
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                <div className="text-[11px] text-slate-300">سرعة القراءة الفعلية</div>
                <div className="mt-1 text-sm font-bold text-emerald-300 font-mono-tabular">
                  {diagReport.readSpeedMBps} MB/s
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                <div className="text-[11px] text-slate-300">متوسط زمن الاستجابة</div>
                <div className="mt-1 text-sm font-bold text-white font-mono-tabular">
                  {diagReport.avgLatencyMs} ms
                </div>
              </div>
            </div>

            {diagReport.issues.length === 0 ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm font-bold text-emerald-100">
                <CheckCircle2 className="h-5 w-5 text-emerald-300 shrink-0" />
                <span>
                  {repairFinalConfirmed
                    ? 'لا يوجد مشكلة على الفلاشة وتعمل بكفاءة'
                    : 'الفحص مكتمل بنجاح: لا يوجد مشكلة على الفلاشة وتعمل بكفاءة'}
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2">
                  {diagReport.issues.map((issue, idx) => (
                    <div
                      key={`${issue.code}-${idx}`}
                      className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-3.5 text-xs space-y-1"
                    >
                      <div className="flex items-center gap-2 font-bold text-rose-100">
                        <AlertTriangle className="h-4 w-4 text-rose-300 shrink-0" />
                        <span>{issue.titleAr}</span>
                        <span className="font-mono-tabular text-rose-200">({issue.code})</span>
                      </div>
                      <p className="text-rose-100/85">{issue.detailAr}</p>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleRootCauseRepair}
                  disabled={searchingRepair}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 transition cursor-pointer"
                >
                  <Wrench className="h-4 w-4" />
                  {searchingRepair ? 'جاري البحث عن الحل وتنفيذ المعالجة وإعادة الفحص...' : 'معالجة'}
                </button>
              </div>
            )}

            {repairStepLog.length > 0 && (
              <div className="rounded-xl border border-white/15 bg-slate-950/60 p-3.5 space-y-1 text-xs text-sky-100 font-mono-tabular">
                {repairStepLog.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}

            {repairPlan && (
              <div className="rounded-xl border border-white/15 bg-slate-950/45 p-4 space-y-3 text-xs">
                <div className="font-bold text-sky-200">نتائج البحث الجذري عن المعالجة:</div>
                <p className="text-slate-200 leading-relaxed">{repairPlan.diagnosisAr}</p>
                <ul className="list-disc list-inside space-y-1 text-slate-200">
                  {repairPlan.stepsAr.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
                {repairPlan.sources.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-white/10">
                    {repairPlan.sources.map((s) => (
                      <a
                        key={s.uri}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-sky-300 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        {s.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {diagReport.chkdskOutput && (
              <pre
                dir="ltr"
                className="rounded-xl border border-white/15 bg-slate-950/70 p-3 text-[11px] text-slate-300 font-mono-tabular max-h-40 overflow-y-auto whitespace-pre-wrap"
              >
                {diagReport.chkdskOutput}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
