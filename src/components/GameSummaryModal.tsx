import React, { useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { PostGameEvolutionImpact } from '../chess/personalCoach';
import type { CompactGameSummary, SkillCategory } from '../chess/types';

interface GameSummaryModalProps {
  open: boolean;
  saving: boolean;
  error: string | null;
  summary: CompactGameSummary | null;
  evolutionImpact: PostGameEvolutionImpact | null;
  onClose: () => void;
  onTrainMistakes: (focusCategory?: SkillCategory) => void;
  onPlayAnother: () => void;
}

export const GameSummaryModal: React.FC<GameSummaryModalProps> = ({
  open,
  saving,
  error,
  summary,
  evolutionImpact,
  onClose,
  onTrainMistakes,
  onPlayAnother,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18201C]/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Resumen de partida analizada"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-white rounded-2xl border border-[#18201C]/15 max-w-lg w-full p-6 shadow-xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#18201C]">Partida Memorizada</h2>
            <p className="text-xs text-[#525E57]">
              Resumen compacto guardado en tu historial del entrenador
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-[#525E57] hover:text-[#18201C] px-2 py-1 rounded"
          >
            Cerrar
          </button>
        </div>

        {saving && (
          <p className="text-sm text-[#525E57] py-4">
            Extrayendo errores clave, aciertos y actualizando tu nivel adaptativo...
          </p>
        )}

        {error && (
          <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs text-[#991B1B]">
            {error}
          </div>
        )}

        {summary && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 bg-[#F6F7F4] rounded-xl p-3.5 text-center">
              <div>
                <p className="text-xs text-[#525E57]">Precisión</p>
                <p className="text-xl font-bold font-mono-num text-[#18201C]">
                  {summary.accuracy}%
                </p>
                {evolutionImpact && (
                  <p
                    className={`text-[11px] font-mono-num font-semibold ${
                      evolutionImpact.accuracyDeltaFromAvg >= 0
                        ? 'text-[#059669]'
                        : 'text-[#B91C1C]'
                    }`}
                  >
                    {evolutionImpact.accuracyDeltaFromAvg >= 0 ? '+' : ''}
                    {evolutionImpact.accuracyDeltaFromAvg}% vs tu media
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-[#525E57]">Nuevo ELO</p>
                <p className="text-xl font-bold font-mono-num text-[#1B4332]">
                  {summary.eloAfter}
                </p>
                {evolutionImpact && (
                  <p
                    className={`text-[11px] font-mono-num font-semibold ${
                      evolutionImpact.eloDelta >= 0 ? 'text-[#059669]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {evolutionImpact.eloDelta >= 0 ? '+' : ''}
                    {evolutionImpact.eloDelta} ELO
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-[#525E57]">Apertura</p>
                <p className="text-xs font-semibold text-[#18201C] mt-1 truncate">
                  {summary.openingName}
                </p>
              </div>
            </div>

            {evolutionImpact && evolutionImpact.skillChanges.length > 0 && (
              <div
                data-testid="post-game-evolution-impact"
                className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3 space-y-1.5"
              >
                <p className="text-[11px] font-semibold text-[#525E57]">
                  Impacto directo en tus áreas de ajedrez
                </p>
                <div className="flex flex-wrap gap-2 text-xs">
                  {evolutionImpact.skillChanges.slice(0, 4).map((sc) => (
                    <span
                      key={sc.category}
                      className={`font-mono-num font-semibold px-2 py-0.5 rounded bg-white border border-[#18201C]/10 ${
                        sc.delta > 0 ? 'text-[#059669]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {sc.label}: {sc.delta > 0 ? `+${sc.delta}` : sc.delta}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {summary.learnedMistakes.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#B91C1C]">Fallos aprendidos para entrenar:</p>
                <ul className="space-y-1.5 text-xs text-[#2E3833]">
                  {summary.learnedMistakes.map((m, i) => (
                    <li key={i} className="bg-[#FEF2F2] rounded-lg px-3 py-2">
                      {m.lesson}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary.learnedStrengths.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#1B4332]">Aciertos destacados:</p>
                <ul className="space-y-1.5 text-xs text-[#2E3833]">
                  {summary.learnedStrengths.map((s, i) => (
                    <li key={i} className="bg-[#EBF3EE] rounded-lg px-3 py-2 flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#1B4332] mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{s.lesson}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => onTrainMistakes(summary.learnedMistakes[0]?.category)}
                className="px-4 py-2 rounded-lg border border-[#1B4332]/25 text-xs font-semibold text-[#1B4332] hover:bg-[#EBF3EE] transition-colors"
              >
                Entrenar fallos de esta partida
              </button>
              <button
                type="button"
                onClick={onPlayAnother}
                className="px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold transition-colors"
              >
                Jugar Otra Partida
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
