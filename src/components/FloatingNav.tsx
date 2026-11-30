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
  const activeIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === activeTab),
  );

  return (
    <nav
      aria-label="底部导航"
      className="fixed left-1/2 -translate-x-1/2 z-40 bottom-[max(12px,calc(env(safe-area-inset-bottom)-12px))]"
    >
      <div className="relative w-[228px] h-[52px] rounded-full p-[3px] bg-[#111315]/[0.06] backdrop-blur-2xl backdrop-saturate-150 ring-1 ring-[#111315]/[0.08] shadow-[0_8px_24px_rgba(17,19,21,0.08)] grid grid-cols-3">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/3)] rounded-full bg-white/85 shadow-[0_2px_8px_rgba(17,19,21,0.08)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(${activeIndex * 100}%)` }}
        />

        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onChange(id)}
              className={`relative z-10 h-full rounded-full flex items-center justify-center transition-[color,transform] duration-200 active:scale-95 ${
                isActive
                  ? 'text-[#111315]'
                  : 'text-[#111315]/45 hover:text-[#111315]/70'
              }`}
            >
              <Icon className="w-[22px] h-[22px]" strokeWidth={2.1} />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
