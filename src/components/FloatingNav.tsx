import { PieChart, SlidersHorizontal, Wallet } from 'lucide-react';

export type NavTab = 'home' | 'stats' | 'settings';

interface FloatingNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof Wallet }[] = [
  { id: 'home', label: '首页', icon: Wallet },
  { id: 'stats', label: '统计', icon: PieChart },
  { id: 'settings', label: '设置', icon: SlidersHorizontal },
];

export function FloatingNav({ activeTab, onChange }: FloatingNavProps) {
  return (
    <nav
      aria-label="底部导航"
      className="fixed left-1/2 -translate-x-1/2 z-40 bottom-[calc(env(safe-area-inset-bottom)+14px)]"
    >
      <div className="w-[252px] h-[60px] bg-[#1A1C1E]/90 backdrop-blur-xl border border-white/12 shadow-[0_12px_32px_rgba(0,0,0,0.22)] rounded-full p-1.5 grid grid-cols-3 gap-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onChange(id)}
              className={`h-full rounded-full flex items-center justify-center transition-all duration-200 active:scale-95 ${
                isActive
                  ? 'bg-[#0B0C0D] text-white shadow-inner'
                  : 'text-white/65 hover:text-white/90'
              }`}
            >
              <Icon className="w-[21px] h-[21px]" strokeWidth={isActive ? 2.1 : 1.8} />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
