import React from 'react';
import { Download, AlertTriangle } from 'lucide-react';
import { downloadLocalBridgeScript } from '../utils/localBridgeSource';

interface BridgeRequiredBadgeProps {
  onOpenBridgeModal?: () => void;
  compact?: boolean;
}

export const BridgeRequiredBadge: React.FC<BridgeRequiredBadgeProps> = ({
  onOpenBridgeModal,
  compact = false,
}) => {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/35 bg-amber-500/15 px-3.5 py-2.5 text-amber-100 ${
        compact ? 'text-xs' : 'text-sm'
      }`}
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
        <span className="font-semibold">يتطلب تشغيل المساعد المحلي للكمبيوتر</span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={downloadLocalBridgeScript}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-100 border border-amber-300/40 hover:bg-amber-400/30 transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          تحميل local-bridge.mjs
        </button>
        {onOpenBridgeModal && (
          <button
            type="button"
            onClick={onOpenBridgeModal}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            تعليمات التشغيل
          </button>
        )}
      </div>
    </div>
  );
};
