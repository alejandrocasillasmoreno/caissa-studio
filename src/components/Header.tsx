import React from 'react';

export type AppTab = 'play' | 'openings' | 'academy' | 'progress';

interface HeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onNewGame: () => void;
}

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'play', label: 'Tablero' },
  { id: 'openings', label: 'Aperturas' },
  { id: 'academy', label: 'Academia' },
  { id: 'progress', label: 'Progreso' },
];

export const Header: React.FC<HeaderProps> = ({ activeTab, onSelectTab, onNewGame }) => {
  return (
    <header className="bg-white border-b border-[#18201C]/10 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 md:py-0 md:h-16 flex flex-wrap md:flex-nowrap items-center justify-between gap-x-4 gap-y-2 md:gap-8">
        {/* Zone 1: Single-line Wordmark */}
        <a
          href="#tablero"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('play');
          }}
          className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#18201C] whitespace-nowrap shrink-0 order-1"
        >
          Caissa Studio
        </a>

        {/* Zone 2: 4 Clean Single-Line Navigation Links */}
        <nav
          className="order-3 md:order-2 w-full md:w-auto flex items-center justify-between md:justify-center gap-4 sm:gap-6 pt-1.5 md:pt-0 border-t md:border-t-0 border-[#18201C]/10"
          aria-label="Navegación principal"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-1 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  isActive
                    ? 'border-[#1B4332] text-[#1B4332] font-semibold'
                    : 'border-transparent text-[#525E57] hover:text-[#18201C]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action CTA */}
        <div className="shrink-0 order-2 md:order-3">
          <button
            type="button"
            onClick={onNewGame}
            className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
          >
            Nueva Partida
          </button>
        </div>
      </div>
    </header>
  );
};
