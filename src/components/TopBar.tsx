import React, { useState } from 'react';
import { HardDrive, Download, Cpu, Link2, CheckCircle2, X } from 'lucide-react';
import type { BridgeStatus } from '../types/flashmaster';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface TopBarProps {
  driveName: string | null;
  bridge: BridgeStatus;
  scanning: boolean;
  onSelectDrive: () => void;
  onOpenBridgeModal: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  driveName,
  bridge,
  scanning,
  onSelectDrive,
  onOpenBridgeModal,
}) => {
  const { canPromptNatively, isInstalled, isIOS, install } = usePWAInstall();
  const [showInstallHint, setShowInstallHint] = useState(false);

  const handleInstallClick = async () => {
    if (canPromptNatively) {
      const outcome = await install();
      if (outcome !== 'accepted') {
        setShowInstallHint(true);
      }
    } else {
      setShowInstallHint(true);
    }
  };

  return (
    <>
      <header className="fluent-glass rounded-2xl px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Brand Title */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-300/30 to-blue-600/50 border border-white/25 text-white shadow-inner shrink-0">
              <HardDrive className="h-5 w-5 text-sky-200" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                FlashMaster Pro
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-sky-100/80">
                <span>مدير الفلاشات والبارتيشنات</span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-sky-200">
                  {driveName ? `الجهاز المتصل: ${driveName}` : 'لم يتم اختيار فلاشة بعد'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={bridge.connected ? 'text-emerald-300 font-semibold' : 'text-sky-200/90'}>
                  {bridge.connected ? 'وضع النظام الكامل - متصل بالمساعد' : 'وضع المتصفح'}
                </span>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onSelectDrive}
              disabled={scanning}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 shadow-md hover:bg-sky-300 disabled:opacity-60 transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cpu className="h-4 w-4" />
              {scanning ? 'جاري الفحص...' : 'اختيار الفلاشة'}
            </button>

            <button
              type="button"
              onClick={onOpenBridgeModal}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                bridge.connected
                  ? 'border-emerald-300/40 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30'
                  : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {bridge.connected ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <Link2 className="h-4 w-4 text-sky-200" />}
              {bridge.connected ? 'المساعد المحلي متصل' : 'تشغيل المساعد المحلي'}
            </button>

            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-2 rounded-xl border border-sky-300/40 bg-blue-600/45 px-3.5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-blue-500/60 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                تثبيت التطبيق على الكمبيوتر
              </button>
            )}
          </div>
        </div>
      </header>

      {showInstallHint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="fluent-modal w-full max-w-md rounded-2xl p-6 text-slate-100">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h3 className="text-base font-bold text-white">تثبيت التطبيق على جهازك (PWA)</h3>
              <button
                type="button"
                onClick={() => setShowInstallHint(false)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5 text-sm text-slate-200 leading-relaxed">
              {isIOS ? (
                <>
                  <p>لتثبيت التطبيق على iPhone / iPad:</p>
                  <p>1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.</p>
                  <p>2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</p>
                </>
              ) : (
                <>
                  <p>لتثبيت التطبيق كتطبيق مستقل على Windows أو Android:</p>
                  <p>
                    1. في Chrome أو Edge على الكمبيوتر: اضغط على أيقونة <strong>التثبيت (+)</strong> الموجودة في شريط العنوان بالأعلى، أو افتح قائمة المتصفح واختر <strong>التطبيقات ← تثبيت FlashMaster Pro</strong>.
                  </p>
                  <p className="text-xs text-sky-200/80">
                    ملاحظة: إذا كنت تتصفح التطبيق داخل إطار معاينة (iFrame)، افتحه في نافذة متصفح مستقلة ليظهر خيار التثبيت الفوري.
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowInstallHint(false)}
              className="mt-5 w-full rounded-xl bg-sky-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300 transition cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
