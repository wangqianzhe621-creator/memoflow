import { BookOpen, Layers, User } from 'lucide-react';

export type NavTab = 'home' | 'books' | 'stats';

interface BottomNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
}

export function BottomNav({ activeTab, onChange }: BottomNavProps) {
  const items: { id: NavTab; label: string; Icon: typeof BookOpen }[] = [
    { id: 'home', label: '背词', Icon: BookOpen },
    { id: 'books', label: '词库', Icon: Layers },
    { id: 'stats', label: '我的', Icon: User },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#161B22]/95">
      <div className="mx-auto flex max-w-md items-center justify-around safe-bottom pt-1.5 pb-1">
        {items.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={`flex flex-1 flex-col items-center gap-0.5 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.8} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
