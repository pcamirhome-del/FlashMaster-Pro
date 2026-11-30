import React from 'react';
import { Info, ArchiveRestore, Wrench, Cpu, Monitor } from 'lucide-react';
import type { TabId } from '../types/flashmaster';

interface TabNavProps {
  activeTab: TabId;
  onChangeTab: (tab: TabId) => void;
}

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'details', label: 'تفاصيل الجهاز', icon: Info },
  { id: 'backup', label: 'النسخ الاحتياطي', icon: ArchiveRestore },
  { id: 'firmware', label: 'سوفت', icon: Cpu },
  { id: 'tools', label: 'أدوات', icon: Wrench },
  { id: 'pc', label: 'PC', icon: Monitor },
];

export const TabNav: React.FC<TabNavProps> = ({ activeTab, onChangeTab }) => {
  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="fluent-glass rounded-2xl p-1.5"
    >
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-sky-400 text-slate-950 shadow-md'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
