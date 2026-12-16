import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { getMoveNotationBadge } from '../chess/reviewHelpers';
import type { MoveAnalysis } from '../chess/types';

interface MovePair {
  moveNumber: number;
  white?: string;
  black?: string;
  whitePly: number;
  blackPly: number;
}

interface MoveHistoryPanelProps {
  sanHistory: string[];
  movePairs: MovePair[];
  analysisByPly: Map<number, MoveAnalysis>;
  selectedReviewPly: number | null;
  onSelectReviewPly: (ply: number | null) => void;
}

export const MoveHistoryPanel: React.FC<MoveHistoryPanelProps> = ({
  sanHistory,
  movePairs,
  analysisByPly,
  selectedReviewPly,
  onSelectReviewPly,
}) => {
  const historyContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = historyContainerRef.current;
    if (!container) return;
    if (selectedReviewPly === null) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    const activeBtn = container.querySelector<HTMLElement>(`[data-ply="${selectedReviewPly}"]`);
    if (activeBtn) {
      activeBtn.scrollIntoView({ block: 'nearest' });
    }
  }, [sanHistory.length, selectedReviewPly]);

  return (
    <section
      aria-label="Historial de jugadas"
      className="bg-white rounded-xl border border-[#18201C]/10 p-5 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#18201C]">Registro de la Partida</h3>
        {sanHistory.length > 0 && (
          <div className="flex items-center gap-1 bg-[#F6F7F4] rounded-lg p-0.5 border border-[#18201C]/10">
            <button
              type="button"
              aria-label="Ir al inicio de la partida"
              disabled={selectedReviewPly === 0}
              onClick={() => onSelectReviewPly(0)}
              className="p-1.5 rounded hover:bg-white disabled:opacity-35 text-[#18201C]"
            >
              <ChevronsLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Jugada anterior en historial"
              disabled={selectedReviewPly === 0}
              onClick={() => {
                const cur = selectedReviewPly === null ? sanHistory.length : selectedReviewPly;
                onSelectReviewPly(Math.max(0, cur - 1));
              }}
              className="p-1.5 rounded hover:bg-white disabled:opacity-35 text-[#18201C]"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Jugada siguiente en historial"
              disabled={selectedReviewPly === null}
              onClick={() => {
                if (selectedReviewPly === null) return;
                onSelectReviewPly(selectedReviewPly + 1 >= sanHistory.length ? null : selectedReviewPly + 1);
              }}
              className="p-1.5 rounded hover:bg-white disabled:opacity-35 text-[#18201C]"
            >
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Volver a la jugada actual"
              disabled={selectedReviewPly === null}
              onClick={() => onSelectReviewPly(null)}
              className="p-1.5 rounded hover:bg-white disabled:opacity-35 text-[#18201C]"
            >
              <ChevronsRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {movePairs.length === 0 ? (
        <p className="text-xs text-[#525E57]">Aún no hay jugadas registradas.</p>
      ) : (
        <div
          ref={historyContainerRef}
          className="max-h-48 overflow-y-auto divide-y divide-[#18201C]/5 text-xs font-mono-num"
        >
          {movePairs.map((pair) => {
            const whiteAnalysis = analysisByPly.get(pair.whitePly);
            const blackAnalysis = analysisByPly.get(pair.blackPly);
            const whiteBadge = whiteAnalysis ? getMoveNotationBadge(whiteAnalysis.quality) : null;
            const blackBadge = blackAnalysis ? getMoveNotationBadge(blackAnalysis.quality) : null;

            return (
              <div key={pair.moveNumber} className="grid grid-cols-[2.25rem_1fr_1fr] gap-1 py-1 items-center">
                <span className="text-[#525E57] pl-1">{pair.moveNumber}.</span>
                <button
                  type="button"
                  data-ply={pair.whitePly}
                  onClick={() =>
                    onSelectReviewPly(pair.whitePly === sanHistory.length ? null : pair.whitePly)
                  }
                  title={whiteBadge?.title}
                  className={`text-left px-2 py-1 rounded flex items-center justify-between gap-1 ${
                    selectedReviewPly === pair.whitePly
                      ? 'bg-[#1B4332] text-white'
                      : 'hover:bg-[#F6F7F4] text-[#18201C]'
                  }`}
                >
                  <span>{pair.white}</span>
                  {whiteBadge && (
                    <span
                      className={`text-[10px] font-bold ${
                        selectedReviewPly === pair.whitePly ? 'text-white' : whiteBadge.colorClass
                      }`}
                    >
                      {whiteBadge.symbol}
                    </span>
                  )}
                </button>
                {pair.black ? (
                  <button
                    type="button"
                    data-ply={pair.blackPly}
                    onClick={() =>
                      onSelectReviewPly(pair.blackPly === sanHistory.length ? null : pair.blackPly)
                    }
                    title={blackBadge?.title}
                    className={`text-left px-2 py-1 rounded flex items-center justify-between gap-1 ${
                      selectedReviewPly === pair.blackPly
                        ? 'bg-[#1B4332] text-white'
                        : 'hover:bg-[#F6F7F4] text-[#18201C]'
                    }`}
                  >
                    <span>{pair.black}</span>
                    {blackBadge && (
                      <span
                        className={`text-[10px] font-bold ${
                          selectedReviewPly === pair.blackPly ? 'text-white' : blackBadge.colorClass
                        }`}
                      >
                        {blackBadge.symbol}
                      </span>
                    )}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
