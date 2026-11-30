import React from 'react';
import { X, Download, RefreshCw, Terminal, CheckCircle2, AlertCircle, FileCode2 } from 'lucide-react';
import type { BridgeStatus } from '../types/flashmaster';
import { downloadLocalBridgeScript, downloadStartBridgeBat } from '../utils/localBridgeSource';

interface LocalBridgeModalProps {
  open: boolean;
  onClose: () => void;
  bridge: BridgeStatus;
  onCheckConnection: () => void;
}

export const LocalBridgeModal: React.FC<LocalBridgeModalProps> = ({
  open,
  onClose,
  bridge,
  onCheckConnection,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="fluent-modal w-full max-w-2xl rounded-2xl p-6 text-slate-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/15 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-300/30 text-sky-300">
              <Terminal className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">المساعد المحلي للكمبيوتر (Local Windows Bridge)</h2>
              <p className="text-xs text-sky-200/80">
                يمنح التطبيق صلاحيات النظام الكاملة على ويندوز (قراءة البارتيشنات، chkdsk، Explorer، الفورمات الكامل)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* Status Box */}
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
              bridge.connected
                ? 'border-emerald-400/35 bg-emerald-500/15'
                : 'border-amber-300/35 bg-amber-500/10'
            }`}
          >
            <div className="flex items-center gap-3">
              {bridge.connected ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-300 shrink-0" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-300 shrink-0" />
              )}
              <div>
                <div className="text-sm font-bold text-white">
                  {bridge.connected
                    ? 'وضع النظام الكامل - متصل بالمساعد'
                    : 'غير متصل بالمساعد المحلي (وضع المتصفح نشط)'}
                </div>
                <div className="text-xs text-slate-200/80 font-mono-tabular">
                  {bridge.connected
                    ? `${bridge.hostname} · ${bridge.osPlatform} · Node ${bridge.nodeVersion} · ${bridge.drives.length} بارتيشن`
                    : `العنوان المستهدف: ${bridge.url}`}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onCheckConnection}
              disabled={bridge.checking}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500/25 border border-sky-300/35 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500/40 disabled:opacity-50 transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${bridge.checking ? 'animate-spin' : ''}`} />
              {bridge.checking ? 'جاري الفحص...' : 'اختبار الاتصال الآن'}
            </button>
          </div>

          {/* Step 1: Download */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-sky-200">1. تحميل ملفات المساعد المحلي (مجاني وبدون مكتبات خارجية)</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              يعمل السكربت عبر Node.js المدمج بدون أي حزم إضافية، ويظل محلياً على جهازك فقط (<span className="font-mono-tabular">127.0.0.1:4789</span>) مع حظر فورمات قرص النظام <span className="font-mono-tabular">C:</span> بشكل صارم.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={downloadLocalBridgeScript}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                تحميل local-bridge.mjs
              </button>
              <button
                type="button"
                onClick={downloadStartBridgeBat}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileCode2 className="h-4 w-4" />
                تحميل مشغل ويندوز start-bridge.bat
              </button>
            </div>
          </div>

          {/* Step 2: Run */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-sky-200">2. خطوات التشغيل على Windows</h3>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-200/90 leading-relaxed">
              <li>تأكد من تثبيت Node.js (الإصدار 18 أو أحدث) على جهازك.</li>
              <li>ضع الملفين <span className="font-mono-tabular text-sky-200">local-bridge.mjs</span> و <span className="font-mono-tabular text-sky-200">start-bridge.bat</span> في نفس المجلد.</li>
              <li>انقر مرتين على <span className="font-mono-tabular text-sky-200">start-bridge.bat</span> (أو شغّل كمسؤول لعمليات <span className="font-mono-tabular">chkdsk</span> والفورمات)، أو اكتب الأمر التالي في موجه الأوامر:</li>
            </ol>
            <div className="rounded-xl border border-white/15 bg-slate-950/70 p-3 font-mono-tabular text-xs text-sky-300" dir="ltr">
              node local-bridge.mjs
            </div>
            <p className="text-xs text-slate-300">
              3. بعد ظهور رسالة التشغيل في النافذة السوداء، اضغط على زر <strong>&quot;اختبار الاتصال الآن&quot;</strong> بالأعلى.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
