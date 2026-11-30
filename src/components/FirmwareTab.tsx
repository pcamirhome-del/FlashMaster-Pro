import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Download,
  Settings2,
  FolderArchive,
  FilePlus2,
  Trash2,
  X,
  HardDriveDownload,
} from 'lucide-react';
import type {
  BridgeStatus,
  DiagnosticReport,
  FirmwareExtractionResult,
  FirmwareSearchResult,
  RepairSearchResult,
  SavedFirmwareItem,
  UsbHardwareInfo,
} from '../types/flashmaster';
import type { DirectorySummary } from '../hooks/useFileSystem';
import { BridgeRequiredBadge } from './BridgeRequiredBadge';
import {
  getSavedGeminiKey,
  saveGeminiKey,
  searchFirmwareFree,
  searchRootCauseRepairFree,
} from '../services/freeSearchService';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  computeSha256Hex,
  deleteFirmwareItem,
  listFirmwareItems,
  saveFirmwareItem,
} from '../utils/firmwareLibraryStorage';
import { formatBytes, formatDateAr } from '../utils/fileClassification';

interface FirmwareTabProps {
  usbInfo: UsbHardwareInfo;
  bridge: BridgeStatus;
  rootHandle: FileSystemDirectoryHandle | null;
  summary: DirectorySummary | null;
  onRequestWebUsb: () => void;
  onSetManualUsb: (partial: Partial<UsbHardwareInfo>) => void;
  onRunIntegrityScan: () => Promise<DiagnosticReport>;
  onRunBridgeChkdsk: (driveLetter: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
  onRepairVolume: (driveLetter: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
  onExtractFirmware: (params: {
    driveLetter?: string;
    vid?: string;
    pid?: string;
    controller?: string;
  }) => Promise<FirmwareExtractionResult>;
  onFlashFirmware: (params: {
    packagePath?: string;
    expectedSha256?: string;
    fileBase64?: string;
    fileName?: string;
  }) => Promise<{ ok: boolean; message?: string; actualSha256?: string; error?: string }>;
  onOpenBridgeModal: () => void;
  onMountDrive: () => void;
}

export const FirmwareTab: React.FC<FirmwareTabProps> = ({
  usbInfo,
  bridge,
  rootHandle,
  summary,
  onRequestWebUsb,
  onSetManualUsb,
  onRunIntegrityScan,
  onRunBridgeChkdsk,
  onRepairVolume,
  onExtractFirmware,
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

  // Free Search Settings Modal (Optional Gemini key in localStorage)
  const [searchSettingsOpen, setSearchSettingsOpen] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => getSavedGeminiKey());
  const [hasSavedKey, setHasSavedKey] = useState(() => Boolean(getSavedGeminiKey()));

  // Firmware search state
  const [searchingFirmware, setSearchingFirmware] = useState(false);
  const [firmwareResult, setFirmwareResult] = useState<FirmwareSearchResult | null>(null);
  const [searchEngineUsed, setSearchEngineUsed] = useState<string>('');
  const [firmwareSearchError, setFirmwareSearchError] = useState<string | null>(null);

  // Pre-flash safety inputs
  const [packagePath, setPackagePath] = useState('');
  const [expectedSha256, setExpectedSha256] = useState('');
  const [confirmVidMatch, setConfirmVidMatch] = useState(false);
  const [flashStatus, setFlashStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // Firmware Extraction & Saved Library states
  const [extracting, setExtracting] = useState(false);
  const [extractProgressText, setExtractProgressText] = useState<string>('');
  const [extractNotice, setExtractNotice] = useState<{ type: 'info' | 'success' | 'warn'; text: string } | null>(null);
  const [savedLibrary, setSavedLibrary] = useState<SavedFirmwareItem[]>([]);
  const [libraryActionMsg, setLibraryActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    void listFirmwareItems().then(setSavedLibrary);
  }, []);

  const handleSaveManual = () => {
    onSetManualUsb({
      vid: queryVid,
      pid: queryPid,
      controllerId: queryController,
      product: queryProduct,
    });
  };

  const handleSaveSearchSettings = () => {
    saveGeminiKey(geminiKeyInput);
    setHasSavedKey(Boolean(geminiKeyInput.trim()));
    setSearchSettingsOpen(false);
  };

  const handleFirmwareSearch = async () => {
    setSearchingFirmware(true);
    setFirmwareSearchError(null);
    setFirmwareResult(null);
    setSearchEngineUsed('');
    try {
      const { result, engineUsed } = await searchFirmwareFree({
        vid: queryVid,
        pid: queryPid,
        manufacturer: effectiveUsb.manufacturer,
        product: queryProduct,
        controller: queryController,
        serial: effectiveUsb.serialNumber,
      });
      setFirmwareResult(result);
      setSearchEngineUsed(engineUsed);
    } catch (err) {
      setFirmwareSearchError(err instanceof Error ? err.message : 'تعذر إتمام البحث عن السوفت وير.');
    } finally {
      setSearchingFirmware(false);
    }
  };

  const triggerDownloadBuffer = (buffer: ArrayBuffer, fileName: string, mime = 'application/octet-stream') => {
    const blob = new Blob([buffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  };

  const saveBufferToChosenFolderOrDownload = async (buffer: ArrayBuffer, fileName: string) => {
    if (window.showDirectoryPicker) {
      try {
        const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
        const fh = await dir.getFileHandle(fileName, { create: true });
        const writable = await fh.createWritable();
        await writable.write(buffer);
        await writable.close();
        return `تم حفظ الملف في المجلد المختار: ${dir.name}/${fileName}`;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          triggerDownloadBuffer(buffer, fileName);
          return `تم تنزيل الملف مباشرة إلى جهازك: ${fileName}`;
        }
      }
    }
    triggerDownloadBuffer(buffer, fileName);
    return `تم تنزيل الملف مباشرة إلى جهازك: ${fileName}`;
  };

  const handleExtractFirmware = async () => {
    setExtractNotice(null);
    setLibraryActionMsg(null);

    if (!rootHandle && !bridge.connected && !queryVid && !queryPid) {
      setExtractNotice({
        type: 'warn',
        text: 'يرجى اختيار الفلاشة أولاً أو قراءة شريحة USB / تشغيل المساعد المحلي قبل الاستخراج.',
      });
      return;
    }

    if (!bridge.connected) {
      setExtractNotice({
        type: 'warn',
        text: 'استخراج السوفت وير الخام من شريحة المتحكم يتطلب تشغيل المساعد المحلي للكمبيوتر (local-bridge.mjs) على ويندوز. يمكنك تصدير توصيف العتاد الحقيقي (flash-device-info.json) أدناه أو تشغيل المساعد المحلي.',
      });
      return;
    }

    setExtracting(true);
    try {
      setExtractProgressText('1/3 جاري قراءة بيانات المتحكم والتعريفات من ويندوز...');
      const targetLetter =
        selectedBridgeDrive ||
        bridge.drives.find((d) => !d.isSystemDrive)?.driveLetter ||
        '';

      const res = await onExtractFirmware({
        driveLetter: targetLetter,
        vid: queryVid,
        pid: queryPid,
        controller: queryController,
      });

      if (!res.ok || !res.base64Data || !res.fileName) {
        throw new Error(res.error || 'فشل استخراج بيانات السوفت وير من المساعد المحلي.');
      }

      setExtractProgressText('2/3 جاري فك الحزمة وحساب بصمة SHA-256 الحقيقية...');
      const buffer = base64ToArrayBuffer(res.base64Data);
      const clientSha = await computeSha256Hex(buffer);

      if (res.sha256 && res.sha256.toLowerCase() !== clientSha) {
        throw new Error('تعارض في بصمة SHA-256 أثناء التحقق من الملف المستخرج.');
      }

      const item: SavedFirmwareItem = {
        id: `fw-${Date.now()}`,
        fileName: res.fileName,
        vid: res.metadata?.vid || queryVid || 'غير محدد',
        pid: res.metadata?.pid || queryPid || 'غير محدد',
        controller: res.metadata?.controller || queryController || 'غير محدد',
        version: res.metadata?.version || 'غير محدد',
        releaseYear: res.metadata?.releaseYear || 'غير محدد',
        extractedAt: Date.now(),
        sizeBytes: buffer.byteLength,
        sha256: clientSha,
        sourceType: 'extracted',
        fileBuffer: buffer,
      };

      await saveFirmwareItem(item);
      setSavedLibrary(await listFirmwareItems());

      setExtractProgressText('3/3 جاري حفظ الملف على جهازك...');
      const savedLocationMsg = await saveBufferToChosenFolderOrDownload(buffer, res.fileName);

      setExtractNotice({
        type: 'success',
        text: `تم استخراج وحفظ السوفت وير بنجاح (${savedLocationMsg}). ${res.metadata?.notes || ''}`,
      });
    } catch (err) {
      setExtractNotice({
        type: 'warn',
        text: err instanceof Error ? err.message : 'تعذر إتمام عملية استخراج السوفت وير.',
      });
    } finally {
      setExtracting(false);
      setExtractProgressText('');
    }
  };

  const handleExportBrowserHardwareDescriptor = async () => {
    setExtractNotice(null);
    const descriptor = {
      format: 'FlashMaster-Browser-Hardware-Descriptor-v1',
      exportedAt: new Date().toISOString(),
      driveName: summary?.name || 'غير محدد',
      hardware: {
        vid: queryVid || 'غير محدد',
        pid: queryPid || 'غير محدد',
        manufacturer: effectiveUsb.manufacturer || 'غير محدد',
        product: queryProduct || 'غير محدد',
        serialNumber: effectiveUsb.serialNumber || 'غير متاح',
        usbVersion: effectiveUsb.usbVersion || 'غير مقروء',
        controller: queryController || 'غير محدد',
      },
      filesystemSummary: summary
        ? {
            totalFiles: summary.totalFiles,
            totalFolders: summary.totalFolders,
            totalUsedBytes: summary.totalUsedBytes,
            earliestTimestampMs: summary.earliestTimestampMs,
            latestTimestampMs: summary.latestTimestampMs,
          }
        : null,
      note: 'بيانات حقيقية مرصودة عبر المتصفح فقط (بدون بيانات مصنّعة).',
    };

    const encoded = new TextEncoder().encode(JSON.stringify(descriptor, null, 2));
    const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
    const sha256 = await computeSha256Hex(buffer);
    const fileName = 'flash-device-info.json';

    const item: SavedFirmwareItem = {
      id: `desc-${Date.now()}`,
      fileName,
      vid: queryVid || 'غير محدد',
      pid: queryPid || 'غير محدد',
      controller: queryController || 'غير محدد',
      version: effectiveUsb.firmwareRevision || 'غير محدد',
      releaseYear: 'غير محدد',
      extractedAt: Date.now(),
      sizeBytes: buffer.byteLength,
      sha256,
      sourceType: 'descriptor',
      fileBuffer: buffer,
    };

    await saveFirmwareItem(item);
    setSavedLibrary(await listFirmwareItems());
    const savedMsg = await saveBufferToChosenFolderOrDownload(buffer, fileName);
    setExtractNotice({
      type: 'info',
      text: `تم تصدير توصيف الهاردوير الحقيقي وحفظه في المكتبة (${savedMsg}).`,
    });
  };

  const handleImportFirmwareFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setLibraryActionMsg(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(buffer);

      let parsedVid = queryVid || 'غير محدد';
      let parsedPid = queryPid || 'غير محدد';
      let parsedController = queryController || 'غير محدد';
      let parsedVersion = 'غير محدد';
      let parsedYear = 'غير محدد';

      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          const text = new TextDecoder().decode(buffer);
          const json = JSON.parse(text) as {
            hardware?: { vid?: string; pid?: string; controller?: string; firmwareRevision?: string };
            windowsDriver?: { DriverVersion?: string; DriverDate?: string };
          };
          if (json.hardware?.vid) parsedVid = json.hardware.vid;
          if (json.hardware?.pid) parsedPid = json.hardware.pid;
          if (json.hardware?.controller) parsedController = json.hardware.controller;
          if (json.windowsDriver?.DriverVersion) parsedVersion = json.windowsDriver.DriverVersion;
          const ym = String(json.windowsDriver?.DriverDate || '').match(/^(\d{4})/);
          if (ym) parsedYear = ym[1];
        } catch {
          // Non-structured JSON -> keep defaults
        }
      }

      const item: SavedFirmwareItem = {
        id: `imp-${Date.now()}`,
        fileName: file.name,
        vid: parsedVid,
        pid: parsedPid,
        controller: parsedController,
        version: parsedVersion,
        releaseYear: parsedYear,
        extractedAt: Date.now(),
        sizeBytes: buffer.byteLength,
        sha256,
        sourceType: 'imported',
        fileBuffer: buffer,
      };

      await saveFirmwareItem(item);
      setSavedLibrary(await listFirmwareItems());
      setLibraryActionMsg({
        ok: true,
        text: `تم تحميل الملف "${file.name}" وحساب بصمة SHA-256 الحقيقية بنجاح.`,
      });
    } catch (err) {
      setLibraryActionMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'تعذر قراءة الملف المختار.',
      });
    }
  };

  const handleInstallSavedItem = async (item: SavedFirmwareItem) => {
    setLibraryActionMsg(null);

    // 1. Re-verify SHA-256 integrity on actual stored bytes
    const verifiedSha = await computeSha256Hex(item.fileBuffer);
    if (verifiedSha !== item.sha256.toLowerCase()) {
      setLibraryActionMsg({
        ok: false,
        text: `فشل التحقق من سلامة الملف "${item.fileName}": بصمة SHA-256 غير متطابقة!`,
      });
      return;
    }

    // 2. Check VID/PID compatibility if connected drive has known VID/PID
    const itemVidClean = item.vid.replace(/^0x/i, '').toUpperCase();
    const itemPidClean = item.pid.replace(/^0x/i, '').toUpperCase();
    const activeVidClean = queryVid.replace(/^0x/i, '').toUpperCase();
    const activePidClean = queryPid.replace(/^0x/i, '').toUpperCase();

    if (
      activeVidClean &&
      itemVidClean &&
      itemVidClean !== 'غير محدد' &&
      activeVidClean !== itemVidClean
    ) {
      setLibraryActionMsg({
        ok: false,
        text: `تعارض توافق الهاردوير: VID الملف (${item.vid}) لا يطابق الفلاشة المتصلة (${queryVid}). تم منع التثبيت حمايةً للجهاز.`,
      });
      return;
    }
    if (
      activePidClean &&
      itemPidClean &&
      itemPidClean !== 'غير محدد' &&
      activePidClean !== itemPidClean
    ) {
      setLibraryActionMsg({
        ok: false,
        text: `تعارض توافق الهاردوير: PID الملف (${item.pid}) لا يطابق الفلاشة المتصلة (${queryPid}). تم منع التثبيت حمايةً للجهاز.`,
      });
      return;
    }

    // 3. Require Local Bridge for real flashing execution
    if (!bridge.connected) {
      setLibraryActionMsg({
        ok: false,
        text: 'تثبيت السوفت وير الفعلي يتطلب تشغيل المساعد المحلي للكمبيوتر (local-bridge.mjs) أولاً.',
      });
      return;
    }

    const base64 = arrayBufferToBase64(item.fileBuffer);
    const res = await onFlashFirmware({
      fileBase64: base64,
      fileName: item.fileName,
      expectedSha256: verifiedSha,
    });

    setLibraryActionMsg({
      ok: res.ok,
      text: res.ok
        ? res.message || 'تم التحقق من SHA-256 وتشغيل أداة التثبيت بنجاح.'
        : res.error || 'تعذر تنفيذ التثبيت.',
    });
  };

  const handleInstallFirmware = async () => {
    setFlashStatus(null);
    if (!bridge.connected) {
      setFlashStatus({
        ok: false,
        text: 'يتطلب تشغيل المساعد المحلي للكمبيوتر لتنفيذ التثبيت الآمن على شريحة الهاردوير.',
      });
      return;
    }
    if (!confirmVidMatch || !queryVid || !queryPid) {
      setFlashStatus({
        ok: false,
        text: 'تم حظر التثبيت: يجب تأكيد تطابق معرّف VID و PID قبل تشغيل أداة السوفت لتجنب تلف الفلاشة.',
      });
      return;
    }
    if (!packagePath.trim()) {
      setFlashStatus({
        ok: false,
        text: 'يرجى إدخال المسار المحلي لملف أداة السوفت الموثق (.exe / .msi) الذي قمت بتحميله من المصدر.',
      });
      return;
    }
    const res = await onFlashFirmware({
      packagePath: packagePath.trim(),
      expectedSha256: expectedSha256.trim(),
    });
    setFlashStatus({
      ok: res.ok,
      text: res.ok ? res.message || 'تم تشغيل أداة التحديث.' : res.error || 'فشل التحقق قبل التثبيت.',
    });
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
      logs.push('1. جاري تشغيل محرك البحث الجذري المجاني لتحليل الأخطاء المرصودة...');
      setRepairStepLog([...logs]);

      const planData = await searchRootCauseRepairFree({
        errors: diagReport.issues.map((i) => `${i.code}: ${i.titleAr} - ${i.detailAr}`),
        vid: queryVid,
        pid: queryPid,
        controller: queryController,
        product: queryProduct,
      });

      setRepairPlan(planData);
      logs.push('2. تم تجهيز خطة المعالجة الجذرية والمراجع الموثقة.');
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
    } catch (err) {
      logs.push(`تعذر إتمام خطوة المعالجة: ${err instanceof Error ? err.message : 'خطأ غير متوقع'}`);
      setRepairStepLog([...logs]);
    } finally {
      setSearchingRepair(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Section 1: Current Firmware, Hardware IDs, Free Search & Extract Action */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">السوفت وير، الاستخراج، والفحص الجذري للفلاشة</h2>
            <p className="text-xs sm:text-sm text-sky-100/75 mt-0.5">
              بحث مجاني متعدد المصادر بدون أخطاء شبكة، استخراج وحفظ بيانات السوفت وير، وفحص سلامة الفلاشة الحقيقي.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchSettingsOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
            >
              <Settings2 className="h-4 w-4 text-sky-300" />
              إعدادات البحث المجاني (اختياري)
              {hasSavedKey && <span className="text-emerald-300">· مفتاح مفعّل</span>}
            </button>
            <button
              type="button"
              onClick={onRequestWebUsb}
              className="inline-flex items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/20 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500/35 transition cursor-pointer"
            >
              <Usb className="h-4 w-4 text-sky-300" />
              قراءة شريحة الفلاشة (WebUSB)
            </button>
          </div>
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
              onClick={handleExtractFirmware}
              disabled={extracting}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/40 bg-emerald-500/20 px-4 py-2 text-xs sm:text-sm font-bold text-emerald-100 hover:bg-emerald-500/35 disabled:opacity-50 transition cursor-pointer"
            >
              <HardDriveDownload className={`h-4 w-4 ${extracting ? 'animate-bounce' : ''}`} />
              {extracting ? 'جاري استخراج السوفت وير...' : 'استخراج السوفت وير'}
            </button>
            <button
              type="button"
              onClick={handleFirmwareSearch}
              disabled={searchingFirmware}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50 transition cursor-pointer"
            >
              <Search className="h-4 w-4" />
              {searchingFirmware ? 'جاري البحث المجاني...' : 'البحث عن ملف سوفت الفلاشة الأصلي على الإنترنت'}
            </button>
          </div>
        </div>

        {extractProgressText && (
          <div className="rounded-xl border border-sky-300/35 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-100">
            {extractProgressText}
          </div>
        )}

        {extractNotice && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs space-y-2 ${
              extractNotice.type === 'success'
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
                : extractNotice.type === 'info'
                  ? 'border-sky-300/40 bg-sky-500/15 text-sky-100'
                  : 'border-amber-300/40 bg-amber-500/15 text-amber-100'
            }`}
          >
            <p className="leading-relaxed">{extractNotice.text}</p>
            {!bridge.connected && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleExportBrowserHardwareDescriptor}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-300 transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  تصدير توصيف الجهاز الحقيقي (flash-device-info.json)
                </button>
                <button
                  type="button"
                  onClick={onOpenBridgeModal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
                >
                  تشغيل local-bridge.mjs للاستخراج الكامل
                </button>
              </div>
            )}
          </div>
        )}

        {firmwareSearchError && (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-100">
            {firmwareSearchError}
          </div>
        )}
      </div>

      {/* Section 2: Verified Live Firmware Results + Pre-Flash Install */}
      {firmwareResult && (
        <div className="fluent-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-5 w-5 text-sky-300" />
              <h3 className="text-base font-bold text-white">نتيجة البحث الحي عن السوفت وير</h3>
            </div>
            {searchEngineUsed && (
              <span className="text-[11px] font-medium text-sky-200">{searchEngineUsed}</span>
            )}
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
              {flashStatus && (
                <span className={`text-xs ${flashStatus.ok ? 'text-emerald-300' : 'text-amber-200'}`}>
                  {flashStatus.text}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Saved / Extracted Firmware Library ("الملفات المستخرجة والمحفوظة") */}
      <div className="fluent-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <FolderArchive className="h-5 w-5 text-sky-300" />
              الملفات المستخرجة والمحفوظة
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              مكتبة محلية دائمة في المتصفح (IndexedDB) لحفظ حزم السوفت المستخرجة أو المحملة من جهازك والتحقق من بصمتها قبل التثبيت.
            </p>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".exe,.msi,.bin,.rom,.zip,.fmpkg,.json"
              onChange={handleImportFirmwareFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/20 px-4 py-2 text-xs font-bold text-white hover:bg-sky-500/35 transition cursor-pointer"
            >
              <FilePlus2 className="h-4 w-4 text-sky-300" />
              اختيار ملف سوفت محفوظ من الجهاز
            </button>
          </div>
        </div>

        {libraryActionMsg && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              libraryActionMsg.ok
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
                : 'border-amber-300/40 bg-amber-500/15 text-amber-100'
            }`}
          >
            {libraryActionMsg.text}
          </div>
        )}

        {savedLibrary.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-slate-950/35 p-6 text-center text-xs text-slate-300">
            لا توجد ملفات سوفت مستخرجة أو محفوظة بعد. استخدم زر <strong>&quot;استخراج السوفت وير&quot;</strong> أو <strong>&quot;اختيار ملف سوفت محفوظ من الجهاز&quot;</strong>.
          </div>
        ) : (
          <div className="space-y-3">
            {savedLibrary.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-white/15 bg-slate-950/45 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white font-mono-tabular break-all">
                      {item.fileName}
                    </span>
                    <span className="text-[11px] text-sky-200">
                      · {item.sourceType === 'extracted' ? 'مستخرج' : item.sourceType === 'imported' ? 'محمّل من الجهاز' : 'توصيف جهاز'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 tabular-nums">
                    <span>VID/PID: <strong className="font-mono-tabular text-sky-200" dir="ltr">{item.vid} / {item.pid}</strong></span>
                    <span>·</span>
                    <span>الإصدار: <strong className="text-white">{item.version || 'غير محدد'}</strong></span>
                    <span>·</span>
                    <span>السنة: <strong className="text-white">{item.releaseYear || 'غير محدد'}</strong></span>
                    <span>·</span>
                    <span>الحجم: <strong className="font-mono-tabular text-white">{formatBytes(item.sizeBytes)}</strong></span>
                    <span>·</span>
                    <span>التاريخ: <strong className="text-slate-200">{formatDateAr(item.extractedAt)}</strong></span>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-emerald-200/90 break-all" dir="ltr">
                    SHA-256: {item.sha256}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleInstallSavedItem(item)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 transition cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    تثبيت الآن
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDownloadBuffer(item.fileBuffer, item.fileName)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    تنزيل
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteFirmwareItem(item.id);
                      setSavedLibrary(await listFirmwareItems());
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-400/35 bg-rose-500/15 px-2.5 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 transition cursor-pointer"
                    aria-label={`حذف ${item.fileName}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 4: Flash Health Diagnostics & Root-Cause Repair */}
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

      {/* Optional Free Search Settings Modal */}
      {searchSettingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="fluent-modal w-full max-w-md rounded-2xl p-6 text-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h3 className="text-base font-bold text-white">إعدادات البحث المجاني (اختياري)</h3>
              <button
                type="button"
                onClick={() => setSearchSettingsOpen(false)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">
              يعمل البحث مجاناً تماماً بدون أي مفتاح عبر المصادر المفتوحة (GitHub و DuckDuckGo وقاعدة USB). يمكنك اختيارياً حفظ مفتاح Gemini المجاني الخاص بك من Google AI Studio محلياً في المتصفح (<span className="font-mono-tabular">localStorage</span>) للحصول على بحث أعمق عبر Google Search Grounding.
            </p>
            <div>
              <label htmlFor="gemini-free-key" className="block text-xs font-bold text-sky-200 mb-1.5">
                مفتاح Google AI Studio Gemini المجاني (اختياري)
              </label>
              <input
                id="gemini-free-key"
                type="password"
                dir="ltr"
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-xl border border-white/25 bg-slate-950/70 px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setGeminiKeyInput('');
                  saveGeminiKey('');
                  setHasSavedKey(false);
                  setSearchSettingsOpen(false);
                }}
                className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
              >
                مسح المفتاح
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSearchSettingsOpen(false)}
                  className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleSaveSearchSettings}
                  className="rounded-xl bg-sky-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300 cursor-pointer"
                >
                  حفظ الإعدادات
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
