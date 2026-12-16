import React from 'react';
import { AlertTriangle, Eye, EyeOff, Radar, Sparkles } from 'lucide-react';
import type { BoardRadarAnalysis } from '../chess/boardRadar';
import type { DetailedCoachExplanation } from '../chess/coachContext';
import type { PersonalHabitAlert } from '../chess/personalCoach';
import type { CoachHint, MoveAnalysis, MoveQuality, PieceColor, SkillCategory } from '../chess/types';

export interface AiExplanationState {
  loading: boolean;
  error: string | null;
  data: (DetailedCoachExplanation & { analyzedFen: string; analyzedPly?: number }) | null;
}

const QUALITY_TEXT_COLORS: Record<MoveQuality, string> = {
  Brillante: 'text-[#047857]',
  Excelente: 'text-[#1B4332]',
  Buena: 'text-[#2D6A4F]',
  Imprecisión: 'text-[#B45309]',
  Error: 'text-[#C2410C]',
  'Error grave': 'text-[#B91C1C]',
};

interface RealTimeCoachPanelProps {
  openingName: string;
  evalLabel: string;
  guidedCorrectionMode: boolean;
  onToggleGuidedCorrection: () => void;
  playerColor: PieceColor;
  onSwitchPlayerColor: () => void;
  personalHabitAlert: PersonalHabitAlert | null;
  liveHint: CoachHint | null;
  activePanelAnalysis: MoveAnalysis | null;
  selectedReviewPly: number | null;
  latestAnalysis: MoveAnalysis | null;
  explainFocus: 'current_position' | 'last_move';
  onChangeExplainFocus: (focus: 'current_position' | 'last_move') => void;
  aiExplanation: AiExplanationState;
  isGameOver: boolean;
  explanationMatchesBoard: boolean;
  showAiArrows: boolean;
  onToggleAiArrows: () => void;
  onExplainWithAi: (provider: 'gemini' | 'engine', focusOverride?: 'current_position' | 'last_move') => void;
  onTrainCategoryFromMistake?: (category: SkillCategory) => void;
  radarEnabled?: boolean;
  radarAnalysis?: BoardRadarAnalysis | null;
  showCandidates?: boolean;
  selectedCandidateUci?: string | null;
  onSelectCandidate?: (uci: string | null) => void;
}

export const RealTimeCoachPanel: React.FC<RealTimeCoachPanelProps> = ({
  openingName,
  evalLabel,
  guidedCorrectionMode,
  onToggleGuidedCorrection,
  playerColor,
  onSwitchPlayerColor,
  personalHabitAlert,
  liveHint,
  activePanelAnalysis,
  selectedReviewPly,
  latestAnalysis,
  explainFocus,
  onChangeExplainFocus,
  aiExplanation,
  isGameOver,
  explanationMatchesBoard,
  showAiArrows,
  onToggleAiArrows,
  onExplainWithAi,
  onTrainCategoryFromMistake,
  radarEnabled = false,
  radarAnalysis = null,
  showCandidates = false,
  selectedCandidateUci = null,
  onSelectCandidate,
}) => {
  const activeIsMistake = Boolean(
    activePanelAnalysis &&
      ['Imprecisión', 'Error', 'Error grave'].includes(activePanelAnalysis.quality)
  );
  const activeMistakeCategory = activePanelAnalysis?.motifs[0]?.category ?? 'blunderControl';
  const explainDisabled = aiExplanation.loading || (isGameOver && selectedReviewPly === null);

  return (
    <section
      aria-label="Entrenador en tiempo real"
      className="bg-white rounded-xl border border-[#18201C]/10 p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#18201C]/10 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-[#18201C]">Entrenador en Tiempo Real</h2>
          <p className="text-xs text-[#525E57]">
            {openingName} · Eval{' '}
            <span className="font-mono-num font-semibold text-[#18201C]">{evalLabel}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onToggleGuidedCorrection}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
              guidedCorrectionMode
                ? 'bg-[#EBF3EE] border-[#1B4332]/25 text-[#1B4332]'
                : 'bg-[#F6F7F4] border-[#18201C]/10 text-[#525E57]'
            }`}
            title="Pausa la IA cuando cometas un error grave para dejarte corregirlo al instante"
          >
            Corrección en vivo: {guidedCorrectionMode ? 'Sí' : 'No'}
          </button>
          <button
            type="button"
            onClick={onSwitchPlayerColor}
            className="text-xs font-medium text-[#1B4332] hover:underline whitespace-nowrap shrink-0"
          >
            Jugar con {playerColor === 'w' ? 'Negras' : 'Blancas'}
          </button>
        </div>
      </div>

      {personalHabitAlert && (
        <div
          data-testid="personal-habit-alert"
          className={`rounded-lg border px-3 py-2.5 text-xs flex items-start gap-2 ${
            personalHabitAlert.severity === 'critical'
              ? 'bg-[#FEF2F2] border-[#DC2626]/30 text-[#991B1B]'
              : personalHabitAlert.severity === 'warning'
                ? 'bg-[#FEF7EC] border-[#D97706]/30 text-[#92400E]'
                : 'bg-[#EBF3EE] border-[#1B4332]/25 text-[#143527]'
          }`}
        >
          <AlertTriangle
            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
              personalHabitAlert.severity === 'critical'
                ? 'text-[#DC2626]'
                : personalHabitAlert.severity === 'warning'
                  ? 'text-[#D97706]'
                  : 'text-[#1B4332]'
            }`}
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <p className="font-semibold">{personalHabitAlert.title}</p>
            <p className="leading-relaxed">{personalHabitAlert.message}</p>
          </div>
        </div>
      )}

      {radarEnabled && radarAnalysis && (
        <div
          data-testid="tactical-radar-summary"
          className="rounded-lg bg-[#F6F7F4] border border-[#18201C]/15 p-3 space-y-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#1B4332] inline-flex items-center gap-1.5">
              <Radar className="w-3.5 h-3.5" aria-hidden="true" />
              Mapa Táctico Activo
            </span>
            <span className="font-mono-num text-[#525E57]">
              Centro: Tú {radarAnalysis.playerCenterControl} · Rival {radarAnalysis.opponentCenterControl}
            </span>
          </div>
          {radarAnalysis.alerts.length === 0 ? (
            <p className="text-[#2E3833]">
              Ninguna pieza colgada en este momento.{' '}
              {radarAnalysis.kingDangerNote ?? 'Tu estructura está equilibrada.'}
            </p>
          ) : (
            <ul className="space-y-1">
              {radarAnalysis.alerts.slice(0, 3).map((al, idx) => (
                <li
                  key={`${al.square}-${idx}`}
                  className={
                    al.kind === 'player-hanging'
                      ? 'text-[#991B1B] font-medium'
                      : 'text-[#92400E] font-medium'
                  }
                >
                  {al.kind === 'player-hanging' ? '▲ En peligro: ' : '● Objetivo rival: '}
                  {al.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {liveHint && (
        <div className="rounded-lg bg-[#EBF3EE] border border-[#1B4332]/20 p-3.5 flex flex-col gap-2">
          <span className="text-xs font-semibold text-[#1B4332]">
            Consejo del entrenador · {liveHint.tacticalSummary}
          </span>
          <p className="text-sm text-[#18201C] leading-relaxed">{liveHint.strategicReason}</p>
          {liveHint.threatsToWatch.length > 0 && (
            <ul className="text-xs text-[#9A3412] space-y-1 pt-1">
              {liveHint.threatsToWatch.map((t, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          )}
          {liveHint.learningRule && (
            <p className="text-[11px] text-[#143527] bg-white/75 border border-[#1B4332]/15 rounded-md px-2.5 py-1.5 leading-relaxed">
              <span className="font-semibold">Regla clave: </span>
              {liveHint.learningRule}
            </p>
          )}
        </div>
      )}

      {showCandidates && radarAnalysis && radarAnalysis.topCandidates.length > 0 && (
        <div
          data-testid="top-candidates-panel"
          className="rounded-lg bg-[#F6F7F4] border border-[#18201C]/12 p-3 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#18201C]">
              Comparador de los 3 mejores planes (pulsa para ver flecha)
            </span>
          </div>
          <div className="space-y-1.5">
            {radarAnalysis.topCandidates.map((cand) => {
              const isSelected = selectedCandidateUci === cand.uci;
              return (
                <button
                  key={cand.uci}
                  type="button"
                  onClick={() => onSelectCandidate?.(isSelected ? null : cand.uci)}
                  className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                    isSelected
                      ? 'bg-white border-[#1B4332] ring-1 ring-[#1B4332]'
                      : 'bg-white border-[#18201C]/10 hover:border-[#1B4332]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1B4332]">
                      Plan {cand.rank} · {cand.conceptTag}
                    </span>
                    <span className="font-mono-num font-semibold text-[#525E57]">
                      Eval {cand.evalLabel}
                    </span>
                  </div>
                  <p className="text-[#2E3833] mt-0.5 leading-relaxed">{cand.plainReason}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activePanelAnalysis ? (
        <div className="flex flex-col gap-2.5" data-testid="move-analysis-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-semibold text-[#18201C]">
                {selectedReviewPly !== null
                  ? `Jugada #${Math.max(1, Math.ceil(activePanelAnalysis.ply / 2))}`
                  : 'Última jugada'}
              </span>
              <span aria-hidden="true" className="text-[#525E57]">
                ·
              </span>
              <span className={`font-semibold ${QUALITY_TEXT_COLORS[activePanelAnalysis.quality]}`}>
                {activePanelAnalysis.quality}
              </span>
            </div>
            {activeIsMistake && onTrainCategoryFromMistake && (
              <button
                type="button"
                onClick={() => onTrainCategoryFromMistake(activeMistakeCategory)}
                className="text-xs font-semibold text-[#1B4332] hover:underline whitespace-nowrap"
              >
                Entrenar este tema →
              </button>
            )}
          </div>

          <p className="text-sm font-medium text-[#18201C]">{activePanelAnalysis.summary}</p>
          <p className="text-xs text-[#2E3833] leading-relaxed">{activePanelAnalysis.detailedReason}</p>

          {(activePanelAnalysis.betterMoveReason || activePanelAnalysis.opponentThreat) && (
            <div
              data-testid="move-cause-effect"
              className="rounded-lg bg-[#F6F7F4] border border-[#18201C]/10 p-3 space-y-1.5 text-xs"
            >
              {activePanelAnalysis.betterMoveReason && (
                <p className="text-[#143527] leading-relaxed">
                  <span className="font-semibold">
                    {activeIsMistake ? 'Mejor alternativa (flecha): ' : 'Matiz para mejorar: '}
                  </span>
                  {activePanelAnalysis.betterMoveReason}
                </p>
              )}
              {activePanelAnalysis.opponentThreat && (
                <p className="text-[#92400E] leading-relaxed">
                  <span className="font-semibold">Amenaza a vigilar: </span>
                  {activePanelAnalysis.opponentThreat}
                </p>
              )}
              {activePanelAnalysis.learningRule && activeIsMistake && (
                <p className="text-[#525E57] leading-relaxed pt-1 border-t border-[#18201C]/10">
                  <span className="font-semibold text-[#18201C]">Para recordar: </span>
                  {activePanelAnalysis.learningRule}
                </p>
              )}
            </div>
          )}

          {activePanelAnalysis.motifs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#525E57]">
                {activePanelAnalysis.motifs.map((m, idx) => (
                  <span key={`${m.id}-${idx}`} className="inline-flex items-center gap-1">
                    <span
                      className={
                        m.severity === 'positive'
                          ? 'text-[#059669]'
                          : m.severity === 'critical'
                            ? 'text-[#DC2626]'
                            : 'text-[#D97706]'
                      }
                    >
                      {m.severity === 'positive' ? '●' : '▲'}
                    </span>
                    <span>{m.label}</span>
                  </span>
                ))}
              </div>
              {activeIsMistake && !aiExplanation.loading && (
                <button
                  type="button"
                  data-testid="quick-explain-mistake-btn"
                  onClick={() => onExplainWithAi('gemini', selectedReviewPly === null ? 'last_move' : undefined)}
                  className="text-xs font-semibold text-[#1B4332] hover:underline whitespace-nowrap"
                >
                  ¿Por qué fue mejor la flecha?
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="py-2 text-sm text-[#525E57] leading-relaxed">
          Realiza tu primera jugada en el tablero. Analizaré cada movimiento al instante para avisarte de piezas sin defensa, amenazas del rival y mejores planes.
        </div>
      )}

      <div className="pt-2 border-t border-[#18201C]/10 flex flex-col gap-3">
        {selectedReviewPly === null && latestAnalysis && (
          <div className="flex items-center gap-1.5 bg-[#F6F7F4] p-1 rounded-lg border border-[#18201C]/10">
            <button
              type="button"
              onClick={() => onChangeExplainFocus('current_position')}
              className={`flex-1 py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                explainFocus === 'current_position'
                  ? 'bg-white text-[#1B4332] shadow-xs border border-[#18201C]/10'
                  : 'text-[#525E57] hover:text-[#18201C]'
              }`}
            >
              Plan para este turno
            </button>
            <button
              type="button"
              onClick={() => onChangeExplainFocus('last_move')}
              className={`flex-1 py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                explainFocus === 'last_move'
                  ? 'bg-white text-[#1B4332] shadow-xs border border-[#18201C]/10'
                  : 'text-[#525E57] hover:text-[#18201C]'
              }`}
            >
              Mi última jugada
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onExplainWithAi('gemini')}
          disabled={explainDisabled}
          data-testid="explain-ai-btn"
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-[#1B4332]/25 bg-[#F6F7F4] hover:bg-[#E7EFEA] disabled:opacity-45 text-sm font-semibold text-[#1B4332] transition-colors"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          {aiExplanation.loading
            ? 'Analizando posición en detalle...'
            : selectedReviewPly !== null
              ? `Explicar jugada #${Math.max(1, Math.ceil(selectedReviewPly / 2))} con Entrenador IA`
              : explainFocus === 'last_move' && latestAnalysis
                ? 'Explicar mi última jugada con Entrenador IA'
                : 'Explicación detallada del Entrenador IA'}
        </button>

        {aiExplanation.error && (
          <div
            data-testid="ai-explanation-error"
            className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 p-3.5 space-y-2.5 text-xs text-[#991B1B]"
          >
            <p className="leading-relaxed">{aiExplanation.error}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onExplainWithAi('engine')}
                disabled={aiExplanation.loading}
                data-testid="engine-deep-analysis-btn"
                className="px-3 py-1.5 rounded-md bg-[#1B4332] hover:bg-[#143527] text-white font-semibold transition-colors"
              >
                Ver análisis táctico del motor local
              </button>
              <button
                type="button"
                onClick={() => onExplainWithAi('gemini')}
                disabled={aiExplanation.loading}
                className="px-3 py-1.5 rounded-md border border-[#DC2626]/25 bg-white hover:bg-[#FFF5F5] text-[#991B1B] font-medium transition-colors"
              >
                Reintentar IA
              </button>
            </div>
          </div>
        )}

        {aiExplanation.data && (
          <div
            data-testid="ai-explanation-card"
            className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/15 p-4 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18201C]/10 pb-2">
              <span className="text-[11px] font-semibold text-[#1B4332]">
                {aiExplanation.data.source === 'gemini'
                  ? 'Entrenador IA'
                  : aiExplanation.data.source === 'stockfish' || aiExplanation.data.source === 'engine'
                    ? 'Motor de Análisis'
                    : 'Motor Táctico Local'} ·{' '}
                {aiExplanation.data.grounding.phase} · {aiExplanation.data.grounding.materialSummary}
              </span>
              {explanationMatchesBoard && (
                <button
                  type="button"
                  onClick={onToggleAiArrows}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B4332] hover:underline"
                >
                  {showAiArrows ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      Ocultar flecha
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Mostrar flecha
                    </>
                  )}
                </button>
              )}
            </div>

            {explanationMatchesBoard && showAiArrows && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E57]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#059669]" />
                  Flecha verde: mejor jugada
                </span>
                {aiExplanation.data.grounding.playedArrow && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
                    Flecha roja: jugada analizada
                  </span>
                )}
              </div>
            )}

            <p className="font-semibold text-sm text-[#18201C] leading-snug">
              {aiExplanation.data.headline}
            </p>

            <p className="text-[#2E3833] leading-relaxed">{aiExplanation.data.explanation}</p>

            <div className="rounded-lg bg-white border border-[#18201C]/10 p-3 space-y-2">
              {aiExplanation.data.playedComparison && (
                <p className="text-[#18201C] leading-relaxed pb-1.5 border-b border-[#18201C]/10">
                  <span className="font-semibold">Efecto de la jugada: </span>
                  {aiExplanation.data.playedComparison}
                </p>
              )}
              <p className="text-[#1B4332] leading-relaxed">
                <span className="font-semibold">Por qué funciona mejor: </span>
                {aiExplanation.data.whyBestWorks}
              </p>
              <p className="text-[#92400E] leading-relaxed">
                <span className="font-semibold">Qué amenaza el rival: </span>
                {aiExplanation.data.opponentThreat}
              </p>
            </div>

            {aiExplanation.data.stepByStepPlan.length > 0 && (
              <div className="space-y-1">
                <p className="font-semibold text-[#18201C]">Plan paso a paso:</p>
                <ol className="list-decimal pl-4 space-y-1 text-[#2E3833] leading-relaxed">
                  {aiExplanation.data.stepByStepPlan.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {aiExplanation.data.rememberRule && (
              <div
                data-testid="ai-remember-rule"
                className="rounded-lg bg-[#EBF3EE] border border-[#1B4332]/20 px-3 py-2 text-[#143527] leading-relaxed"
              >
                <span className="font-semibold">Regla para recordar: </span>
                {aiExplanation.data.rememberRule}
              </div>
            )}

            <p className="text-[#525E57] leading-relaxed pt-1 border-t border-[#18201C]/10">
              <span className="font-semibold text-[#18201C]">Para tu perfil: </span>
              {aiExplanation.data.personalTip}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
