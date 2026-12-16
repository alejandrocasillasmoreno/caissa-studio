import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Lightbulb, Play, RotateCcw } from 'lucide-react';
import {
  buildOpeningBoardStates,
  evaluateOpeningPracticeMove,
  OPENINGS_LIBRARY,
} from '../chess/openings';
import { recommendOpeningForProfile } from '../chess/trainingPlan';
import type { MoveArrow, OpeningEntry, PieceColor, UserLearningProfile } from '../chess/types';
import { BOARD_FINISHES, type BoardFinishId } from '../three/boardHelpers';
import { ApiHtmlResponseError, fetchApiJson } from '../utils/apiClient';
import { getStoredBoardPrefs } from '../utils/gameStorage';
import { applyOpeningDrillLocally } from '../utils/localCoachMemory';
import { playChessSound } from '../utils/sound';
import { ChessBoard } from './ChessBoard';

interface OpeningsViewProps {
  profile: UserLearningProfile;
  onPracticeOpening: (fen: string, sanHistory: string[], openingName: string, side: PieceColor) => void;
  onProfileUpdated?: (profile: UserLearningProfile) => void;
}

export const OpeningsView: React.FC<OpeningsViewProps> = ({
  profile,
  onPracticeOpening,
  onProfileUpdated,
}) => {
  const [sideFilter, setSideFilter] = useState<'all' | 'w' | 'b'>('all');
  const [selectedId, setSelectedId] = useState<string>(OPENINGS_LIBRARY[0].id);
  const [stepIdx, setStepIdx] = useState<number>(4);
  const [mode, setMode] = useState<'explore' | 'drill'>('explore');
  const [drillFeedback, setDrillFeedback] = useState<{
    kind: 'info' | 'correct' | 'wrong' | 'complete';
    text: string;
    hintArrow?: MoveArrow | null;
  } | null>(null);
  const replyTimerRef = useRef<number | null>(null);
  const drillErrorsRef = useRef<number>(0);

  const recommended = useMemo(() => recommendOpeningForProfile(profile), [profile]);

  const filteredOpenings = useMemo(() => {
    return OPENINGS_LIBRARY.filter((op) => sideFilter === 'all' || op.side === sideFilter);
  }, [sideFilter]);

  useEffect(() => {
    if (filteredOpenings.length > 0 && !filteredOpenings.some((op) => op.id === selectedId)) {
      setSelectedId(filteredOpenings[0].id);
      setMode('explore');
      setDrillFeedback(null);
      setStepIdx(Math.min(4, filteredOpenings[0].moves.length));
    }
  }, [filteredOpenings, selectedId]);

  const activeOpening: OpeningEntry = useMemo(() => {
    return OPENINGS_LIBRARY.find((o) => o.id === selectedId) ?? OPENINGS_LIBRARY[0];
  }, [selectedId]);

  const boardStates = useMemo(() => buildOpeningBoardStates(activeOpening), [activeOpening]);
  const clampedStep = Math.min(stepIdx, boardStates.length - 1);
  const currentState = boardStates[clampedStep];

  const prefs = useMemo(() => getStoredBoardPrefs(), []);
  const boardFinishId: BoardFinishId =
    prefs.boardFinishId && prefs.boardFinishId in BOARD_FINISHES
      ? (prefs.boardFinishId as BoardFinishId)
      : 'torneo-esmeralda';
  const isMuted = Boolean(prefs.muted);

  const clearReplyTimer = () => {
    if (replyTimerRef.current) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  };

  useEffect(() => () => clearReplyTimer(), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mode !== 'explore') return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((s) => Math.max(0, s - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStepIdx((s) => Math.min(boardStates.length - 1, s + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [boardStates.length, mode]);

  const persistOpeningDrillCompletion = async (openingId: string) => {
    const accuracy = Math.max(40, 100 - drillErrorsRef.current * 15);
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile }>(
        '/api/openings/complete',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.profileId,
            openingId,
            accuracy,
          }),
        },
        'No se pudo guardar el ensayo de apertura.'
      );
      onProfileUpdated?.(data.profile);
    } catch (err) {
      if (err instanceof ApiHtmlResponseError || err instanceof TypeError) {
        const localUpdated = applyOpeningDrillLocally(profile, openingId, accuracy);
        onProfileUpdated?.(localUpdated);
      }
    }
    return accuracy;
  };

  const startGuidedDrill = (opening: OpeningEntry, states: ReturnType<typeof buildOpeningBoardStates>) => {
    clearReplyTimer();
    drillErrorsRef.current = 0;
    setMode('drill');
    if (opening.side === 'b' && states.length > 1) {
      // Opponent (White) plays the opening first move automatically
      setStepIdx(1);
      setDrillFeedback({
        kind: 'info',
        text: `Las blancas abren con ${states[1].san}. Juega tu respuesta de la ${opening.name}.`,
      });
    } else {
      setStepIdx(0);
      setDrillFeedback({
        kind: 'info',
        text: `Empiezas con blancas. Realiza la primera jugada de la ${opening.name}.`,
      });
    }
  };

  const handleSelectOpening = (opening: OpeningEntry) => {
    clearReplyTimer();
    setSelectedId(opening.id);
    const states = buildOpeningBoardStates(opening);
    if (mode === 'drill') {
      startGuidedDrill(opening, states);
    } else {
      setStepIdx(Math.min(4, states.length - 1));
      setDrillFeedback(null);
    }
  };

  const handleSwitchMode = (nextMode: 'explore' | 'drill') => {
    if (nextMode === mode) return;
    if (nextMode === 'drill') {
      startGuidedDrill(activeOpening, boardStates);
    } else {
      clearReplyTimer();
      setMode('explore');
      setDrillFeedback(null);
      setStepIdx(Math.min(4, boardStates.length - 1));
    }
  };

  const handleDrillBoardMove = (from: string, to: string) => {
    if (mode !== 'drill') return false;
    const evaluation = evaluateOpeningPracticeMove(boardStates, clampedStep, from, to);
    if (!evaluation) return false;

    if (!evaluation.matched) {
      drillErrorsRef.current += 1;
      playChessSound('error', isMuted);
      setDrillFeedback({
        kind: 'wrong',
        text: `Esa no sigue la línea principal de la ${activeOpening.name}. Prueba la jugada marcada con la flecha verde.`,
        hintArrow: {
          from: evaluation.expectedFrom,
          to: evaluation.expectedTo,
          kind: 'recommended',
        },
      });
      return false;
    }

    playChessSound('move', isMuted);
    const nextIdx = evaluation.nextStepIdx;
    setStepIdx(nextIdx);

    if (nextIdx >= boardStates.length - 1) {
      playChessSound('win', isMuted);
      const accuracy = Math.max(40, 100 - drillErrorsRef.current * 15);
      setDrillFeedback({
        kind: 'complete',
        text: `¡Secuencia completada (${accuracy}% acierto)! Dominas el esquema base de la ${activeOpening.name}.`,
      });
      void persistOpeningDrillCompletion(activeOpening.id);
      return true;
    }

    setDrillFeedback({
      kind: 'correct',
      text: `Correcto: ${evaluation.explanation}`,
    });

    // Auto-play the book reply if the next ply belongs to the opponent
    const nextTurnColor: PieceColor = nextIdx % 2 === 0 ? 'w' : 'b';
    if (nextTurnColor !== activeOpening.side && nextIdx + 1 < boardStates.length) {
      replyTimerRef.current = window.setTimeout(() => {
        const afterReplyIdx = nextIdx + 1;
        setStepIdx(afterReplyIdx);
        playChessSound('move', isMuted);
        if (afterReplyIdx >= boardStates.length - 1) {
          playChessSound('win', isMuted);
          const accuracy = Math.max(40, 100 - drillErrorsRef.current * 15);
          setDrillFeedback({
            kind: 'complete',
            text: `¡Secuencia completada (${accuracy}% acierto)! Dominas el esquema base de la ${activeOpening.name}.`,
          });
          void persistOpeningDrillCompletion(activeOpening.id);
        } else {
          setDrillFeedback({
            kind: 'info',
            text: `El rival responde ${boardStates[afterReplyIdx].san}. Tu turno de continuar la línea.`,
          });
        }
      }, 320);
    }

    return true;
  };

  const handleLaunchPractice = () => {
    const practicedSans = activeOpening.moves.slice(0, clampedStep).map((m) => m.san);
    onPracticeOpening(currentState.fen, practicedSans, activeOpening.name, activeOpening.side);
  };

  const handleShowDrillHint = () => {
    if (mode !== 'drill' || !isPlayerStepInDrill) return;
    const expectedStep = boardStates[clampedStep + 1];
    if (!expectedStep?.from || !expectedStep?.to) return;
    drillErrorsRef.current += 1;
    setDrillFeedback({
      kind: 'info',
      text: `Pista (-15%): ${expectedStep.explanation}`,
      hintArrow: {
        from: expectedStep.from,
        to: expectedStep.to,
        kind: 'recommended',
      },
    });
  };

  const lastMoveHighlight =
    currentState.from && currentState.to
      ? { from: currentState.from, to: currentState.to }
      : null;

  const isPlayerStepInDrill =
    mode === 'drill' &&
    clampedStep < boardStates.length - 1 &&
    (clampedStep % 2 === 0 ? 'w' : 'b') === activeOpening.side;

  const drillArrows: MoveArrow[] =
    mode === 'drill' && drillFeedback?.hintArrow ? [drillFeedback.hintArrow] : [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#18201C]">Biblioteca de Aperturas</h1>
          <p className="text-sm text-[#525E57] mt-1">
            Explora planes esenciales jugada a jugada, ensaya la secuencia en el tablero o lánzala contra la IA adaptativa.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#18201C]/10 rounded-lg self-start">
          {[
            { id: 'all', label: 'Todas' },
            { id: 'w', label: 'Con Blancas' },
            { id: 'b', label: 'Con Negras' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSideFilter(f.id as 'all' | 'w' | 'b')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                sideFilter === f.id
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#525E57] hover:text-[#18201C]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Catalog List */}
        <div className="lg:col-span-5 grid grid-cols-1 gap-3">
          {filteredOpenings.map((op) => {
            const isSelected = op.id === activeOpening.id;
            const stats = profile.practicedOpenings[op.id];
            const isRecommended = op.id === recommended.openingId;
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => handleSelectOpening(op)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-white border-[#1B4332] ring-1 ring-[#1B4332]'
                    : 'bg-white border-[#18201C]/10 hover:border-[#18201C]/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#18201C]">{op.name}</h2>
                    {isRecommended && (
                      <span
                        data-testid="recommended-opening-label"
                        className="text-[11px] font-semibold text-[#1B4332]"
                      >
                        · Para ti
                      </span>
                    )}
                  </div>
                  <span className="font-mono-num text-xs text-[#525E57]">{op.eco}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#525E57] mt-1">
                  <span>{op.side === 'w' ? 'Blancas' : 'Negras'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{op.difficulty}</span>
                  {stats && stats.attempts > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#1B4332] font-medium font-mono-num">
                        {stats.attempts} part. ({stats.lastAccuracy}% prec.)
                      </span>
                    </>
                  )}
                  {stats?.drillsCompleted && stats.drillsCompleted > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#059669] font-semibold font-mono-num">
                        Ensayo {stats.bestDrillAccuracy ?? 100}%
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs text-[#525E57] mt-2 line-clamp-2 leading-relaxed">
                  {isRecommended ? `${recommended.reason}. ${op.summary}` : op.summary}
                </p>
              </button>
            );
          })}
        </div>

        {/* Interactive Explorer & Guided Sequence Drill */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#18201C]/10 pb-4">
            <div>
              <p className="text-xs text-[#525E57] font-mono-num">
                {activeOpening.eco} · {activeOpening.side === 'w' ? 'Repertorio Blancas' : 'Defensa Negras'}
              </p>
              <h2 className="font-display text-2xl font-bold text-[#18201C]">{activeOpening.name}</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-[#F6F7F4] rounded-lg border border-[#18201C]/10">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('explore')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    mode === 'explore' ? 'bg-white text-[#1B4332] shadow-xs' : 'text-[#525E57] hover:text-[#18201C]'
                  }`}
                >
                  Explorar
                </button>
                <button
                  type="button"
                  data-testid="opening-drill-mode-btn"
                  onClick={() => handleSwitchMode('drill')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    mode === 'drill' ? 'bg-white text-[#1B4332] shadow-xs' : 'text-[#525E57] hover:text-[#18201C]'
                  }`}
                >
                  Ensayar secuencia
                </button>
              </div>

              <button
                type="button"
                onClick={handleLaunchPractice}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Practicar vs IA
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            <div className="md:col-span-6 space-y-3">
              <ChessBoard
                fen={currentState.fen}
                orientation={activeOpening.side}
                interactive={isPlayerStepInDrill}
                playerColor={activeOpening.side}
                lastMove={lastMoveHighlight}
                arrows={drillArrows}
                onMove={handleDrillBoardMove}
                boardTestId="opening-preview-board"
                finishId={boardFinishId}
              />

              {mode === 'explore' ? (
                <div className="flex items-center justify-between gap-2 bg-[#F6F7F4] rounded-lg p-1.5 border border-[#18201C]/10">
                  <button
                    type="button"
                    aria-label="Primera posición"
                    onClick={() => setStepIdx(0)}
                    disabled={clampedStep === 0}
                    className="p-2 rounded-md hover:bg-white disabled:opacity-35 text-[#18201C]"
                  >
                    <ChevronsLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Jugada anterior"
                    onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
                    disabled={clampedStep === 0}
                    className="p-2 rounded-md hover:bg-white disabled:opacity-35 text-[#18201C]"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="text-xs font-mono-num font-semibold text-[#18201C]">
                    Paso {clampedStep} / {boardStates.length - 1}
                  </span>
                  <button
                    type="button"
                    aria-label="Jugada siguiente"
                    onClick={() => setStepIdx((s) => Math.min(boardStates.length - 1, s + 1))}
                    disabled={clampedStep >= boardStates.length - 1}
                    className="p-2 rounded-md hover:bg-white disabled:opacity-35 text-[#18201C]"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Última posición"
                    onClick={() => setStepIdx(boardStates.length - 1)}
                    disabled={clampedStep >= boardStates.length - 1}
                    className="p-2 rounded-md hover:bg-white disabled:opacity-35 text-[#18201C]"
                  >
                    <ChevronsRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F6F7F4] rounded-lg px-3 py-2 border border-[#18201C]/10">
                  <span className="text-xs font-mono-num font-semibold text-[#18201C]">
                    Progreso: {clampedStep} / {boardStates.length - 1}
                  </span>
                  <div className="flex items-center gap-3">
                    {isPlayerStepInDrill && (
                      <button
                        type="button"
                        data-testid="opening-drill-hint-btn"
                        onClick={handleShowDrillHint}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309] hover:underline"
                      >
                        <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                        Pista (-15%)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startGuidedDrill(activeOpening, boardStates)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] hover:underline"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Reiniciar ensayo
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-6 space-y-4">
              {mode === 'drill' && drillFeedback && (
                <div
                  data-testid="opening-drill-feedback"
                  className={`rounded-xl p-3.5 border text-xs leading-relaxed ${
                    drillFeedback.kind === 'wrong'
                      ? 'bg-[#FEF2F2] border-[#DC2626]/30 text-[#991B1B]'
                      : drillFeedback.kind === 'complete' || drillFeedback.kind === 'correct'
                        ? 'bg-[#EBF3EE] border-[#059669]/30 text-[#143527]'
                        : 'bg-[#F6F7F4] border-[#18201C]/15 text-[#18201C]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {drillFeedback.kind === 'complete' && (
                      <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <p>{drillFeedback.text}</p>
                  </div>
                </div>
              )}

              {/* Step Sequence Buttons */}
              <div>
                <p className="text-xs font-semibold text-[#525E57] mb-2">
                  {mode === 'drill' ? 'Movimientos descubiertos' : 'Secuencia principal'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {boardStates.slice(1).map((st, idx) => {
                    const realIdx = idx + 1;
                    const moveNum = Math.floor(idx / 2) + 1;
                    const prefix = idx % 2 === 0 ? `${moveNum}.` : '';
                    const hiddenInDrill = mode === 'drill' && realIdx > clampedStep;
                    return (
                      <button
                        key={realIdx}
                        type="button"
                        disabled={mode === 'drill'}
                        onClick={() => setStepIdx(realIdx)}
                        className={`px-2 py-1 rounded text-xs font-mono-num ${
                          clampedStep === realIdx
                            ? 'bg-[#1B4332] text-white font-semibold'
                            : hiddenInDrill
                              ? 'bg-[#F6F7F4] text-[#525E57]/50'
                              : 'bg-[#F6F7F4] hover:bg-[#E7EFEA] text-[#18201C]'
                        }`}
                      >
                        {prefix}
                        {hiddenInDrill ? '?' : st.san}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Move Explanation */}
              {mode === 'explore' && (
                <div className="bg-[#F6F7F4] rounded-xl p-3.5 border border-[#18201C]/10 space-y-1">
                  <p className="text-xs font-semibold text-[#1B4332] font-mono-num">
                    {clampedStep === 0 ? 'Idea general' : `Jugada ${currentState.san}`}
                  </p>
                  <p className="text-sm text-[#18201C] leading-relaxed">{currentState.explanation}</p>
                </div>
              )}

              {/* Strategic Plans */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-[#18201C]">Planes estratégicos clave</h3>
                <ul className="space-y-1.5 text-xs text-[#2E3833] list-disc pl-4">
                  {activeOpening.strategicIdeas.map((idea, i) => (
                    <li key={i}>{idea}</li>
                  ))}
                </ul>
              </div>

              {/* Trap Warning */}
              <div className="bg-[#FEF7EC] rounded-lg p-3 border border-[#D97706]/25 text-xs text-[#92400E]">
                <span className="font-semibold">Error típico a evitar: </span>
                {activeOpening.commonTrap}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
