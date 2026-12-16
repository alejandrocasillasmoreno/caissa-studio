import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol } from 'chess.js';
import {
  ArrowLeftRight,
  Box,
  Flag,
  Grid2x2,
  Lightbulb,
  Radar,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { analyzeBoardRadar } from '../chess/boardRadar';
import { buildEngineDeepExplanation, type DetailedCoachExplanation } from '../chess/coachContext';
import { getAvailableCastles } from '../chess/castling';
import { computeMaterialBalance } from '../chess/material';
import {
  buildPersonalHabitAlert,
  computePostGameEvolutionImpact,
  type PostGameEvolutionImpact,
} from '../chess/personalCoach';
import {
  buildFenHistoryFromSans,
  deriveLastMoveFromHistory,
  resolveReviewDisplayState,
} from '../chess/reviewHelpers';
import {
  AI_PERSONALITY_LABELS,
  analyzePlayerMove,
  chooseAdaptiveMove,
  detectHangingPieces,
  evaluateBoardWhiteCp,
  getCoachHint,
  summarizeGameForMemory,
} from '../chess/engine';
import { detectOpening } from '../chess/openings';
import type {
  ActiveGameSnapshot,
  AiPersonality,
  CoachHint,
  CompactGameSummary,
  MoveAnalysis,
  MoveArrow,
  PieceColor,
  SkillCategory,
  UserLearningProfile,
} from '../chess/types';
import { BOARD_FINISHES, probeWebGLCapabilities, type BoardFinishId } from '../three/boardHelpers';
import { fetchApiJson, safeParseJsonResponse } from '../utils/apiClient';
import { getStoredBoardPrefs, setStoredBoardPrefs } from '../utils/gameStorage';
import { applyCompletedGameLocally } from '../utils/localCoachMemory';
import { playChessSound } from '../utils/sound';
import { ChessBoard, QuickCastleBar } from './ChessBoard';
import { ChessBoard3D } from './ChessBoard3D';
import { ChessPieceSvg } from './ChessPieces';
import { GameSummaryModal } from './GameSummaryModal';
import { MoveHistoryPanel } from './MoveHistoryPanel';
import { RealTimeCoachPanel, type AiExplanationState } from './RealTimeCoachPanel';

class Board3DErrorBoundary extends React.Component<
  { fallback: React.ReactNode; onErrorDetected?: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; onErrorDetected?: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(): void {
    this.props.onErrorDetected?.();
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

interface PlayViewProps {
  profile: UserLearningProfile;
  existingGames?: CompactGameSummary[];
  initialFen?: string;
  initialSanHistory?: string[];
  initialOpeningName?: string;
  initialPlayerColor?: PieceColor;
  gameRevision: number;
  restoredGame?: ActiveGameSnapshot | null;
  onActiveGameChange?: (snapshot: ActiveGameSnapshot | null) => void;
  onGameSaved: (summary: CompactGameSummary, updatedProfile: UserLearningProfile, games: CompactGameSummary[]) => void;
  onGoToAcademy: (focusCategory?: SkillCategory) => void;
}

function formatEvalLabel(cp: number): string {
  if (Math.abs(cp) > 50000) {
    return cp > 0 ? '+Mate' : '-Mate';
  }
  const pawns = cp / 100;
  return pawns >= 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

function evalToWhitePercent(cp: number): number {
  if (cp > 50000) return 96;
  if (cp < -50000) return 4;
  // Smooth logistic curve clamped to 6%..94%
  const pct = 50 + 44 * Math.tanh(cp / 450);
  return Math.max(6, Math.min(94, Math.round(pct)));
}

export const PlayView: React.FC<PlayViewProps> = ({
  profile,
  existingGames = [],
  initialFen,
  initialSanHistory,
  initialOpeningName,
  initialPlayerColor = 'w',
  gameRevision,
  restoredGame = null,
  onActiveGameChange,
  onGameSaved,
  onGoToAcademy,
}) => {
  const initialPrefs = useMemo(() => getStoredBoardPrefs(), []);
  const initialWebgl = useMemo(() => probeWebGLCapabilities().supported, []);
  const activeHydration = restoredGame;

  const [playerColor, setPlayerColor] = useState<PieceColor>(
    () => activeHydration?.playerColor ?? initialPlayerColor
  );
  const [orientation, setOrientation] = useState<PieceColor>(
    () => activeHydration?.orientation ?? initialPlayerColor
  );
  const [fen, setFen] = useState<string>(
    () => activeHydration?.fen || initialFen || new Chess().fen()
  );
  const [sanHistory, setSanHistory] = useState<string[]>(
    () => activeHydration?.sanHistory || initialSanHistory || []
  );
  const [fenHistory, setFenHistory] = useState<string[]>(() => {
    if (activeHydration?.fenHistory && activeHydration.fenHistory.length > 0) {
      return activeHydration.fenHistory;
    }
    if (initialSanHistory && initialSanHistory.length > 0) {
      const rebuilt = buildFenHistoryFromSans(initialSanHistory);
      if (rebuilt.length === initialSanHistory.length + 1) {
        return rebuilt;
      }
    }
    return [initialFen || new Chess().fen()];
  });
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(() => {
    if (activeHydration?.lastMove !== undefined) {
      return activeHydration.lastMove;
    }
    if (initialSanHistory && initialSanHistory.length > 0) {
      const rebuilt = buildFenHistoryFromSans(initialSanHistory);
      return deriveLastMoveFromHistory(rebuilt, initialSanHistory);
    }
    return null;
  });
  const [playerAnalyses, setPlayerAnalyses] = useState<MoveAnalysis[]>(
    () => activeHydration?.playerAnalyses ?? []
  );
  const [selectedReviewPly, setSelectedReviewPly] = useState<number | null>(null);
  const [aiMode, setAiMode] = useState<'adaptive' | number>(
    () => activeHydration?.aiMode ?? initialPrefs.aiMode ?? 'adaptive'
  );
  const [aiPersonality, setAiPersonality] = useState<AiPersonality>(
    () => activeHydration?.aiPersonality ?? initialPrefs.aiPersonality ?? 'equilibrado'
  );
  const [radarEnabled, setRadarEnabled] = useState<boolean>(false);
  const [selectedCandidateUci, setSelectedCandidateUci] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [muted, setMuted] = useState<boolean>(() => initialPrefs.muted ?? false);
  const [webglSupported, setWebglSupported] = useState<boolean>(initialWebgl);
  const [boardViewMode, setBoardViewMode] = useState<'3d' | '2d'>(() => {
    if (!initialWebgl) return '2d';
    const preferred = activeHydration?.boardViewMode ?? initialPrefs.boardViewMode;
    return preferred === '2d' ? '2d' : '3d';
  });
  const [perspective25D, setPerspective25D] = useState<boolean>(() => {
    if (!initialWebgl) {
      return activeHydration?.perspective25D ?? initialPrefs.perspective25D ?? true;
    }
    return false;
  });
  const [boardFinishId, setBoardFinishId] = useState<BoardFinishId>(() => {
    const candidate = activeHydration?.boardFinishId ?? initialPrefs.boardFinishId;
    return candidate && candidate in BOARD_FINISHES
      ? (candidate as BoardFinishId)
      : 'nogal-clasico';
  });
  const [isFullscreen3D, setIsFullscreen3D] = useState(false);
  const [guidedCorrectionMode, setGuidedCorrectionMode] = useState<boolean>(
    () => activeHydration?.guidedCorrectionMode ?? initialPrefs.guidedCorrectionMode ?? true
  );
  const [pendingCorrection, setPendingCorrection] = useState<{
    analysis: MoveAnalysis;
    beforeFen: string;
    beforeSanHistory: string[];
    beforeFenHistory: string[];
  } | null>(null);
  const [liveHint, setLiveHint] = useState<CoachHint | null>(null);
  const [evalWhiteCp, setEvalWhiteCp] = useState<number>(() => {
    const startPos = activeHydration?.fen || initialFen || new Chess().fen();
    try {
      return evaluateBoardWhiteCp(new Chess(startPos));
    } catch {
      return 0;
    }
  });
  const [aiExplanation, setAiExplanation] = useState<AiExplanationState>({
    loading: false,
    error: null,
    data: null,
  });
  const [explainFocus, setExplainFocus] = useState<'current_position' | 'last_move'>('current_position');
  const [showAiArrows, setShowAiArrows] = useState<boolean>(true);
  const [gameModal, setGameModal] = useState<{
    open: boolean;
    saving: boolean;
    error: string | null;
    summary: CompactGameSummary | null;
    evolutionImpact: PostGameEvolutionImpact | null;
  }>({ open: false, saving: false, error: null, summary: null, evolutionImpact: null });

  const aiTimerRef = useRef<number | null>(null);
  const gameIdRef = useRef<string>(activeHydration?.gameId || `game-${Date.now()}`);
  const hasSavedCurrentRef = useRef(false);
  const lastHandledRevisionRef = useRef<number>(gameRevision);

  const effectiveAiElo = aiMode === 'adaptive' ? profile.currentElo : aiMode;
  const studentWeakness: SkillCategory = useMemo(() => {
    const entries = Object.entries(profile.skillRatings) as [SkillCategory, number][];
    entries.sort((a, b) => a[1] - b[1]);
    return entries[0]?.[0] ?? 'tactics';
  }, [profile.skillRatings]);

  useEffect(() => {
    setSelectedCandidateUci(null);
  }, [fen, selectedReviewPly]);

  // Reset board ONLY when parent explicitly increments gameRevision (Nueva Partida / Aperturas)
  useEffect(() => {
    if (gameRevision === lastHandledRevisionRef.current) return;
    lastHandledRevisionRef.current = gameRevision;

    if (aiTimerRef.current) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    const startFen = initialFen || new Chess().fen();
    const nextSans = initialSanHistory || [];
    const rebuiltFens =
      nextSans.length > 0 ? buildFenHistoryFromSans(nextSans) : [];
    const nextFenHistory =
      rebuiltFens.length === nextSans.length + 1 ? rebuiltFens : [startFen];

    setPlayerColor(initialPlayerColor);
    setOrientation(initialPlayerColor);
    setFen(startFen);
    setSanHistory(nextSans);
    setFenHistory(nextFenHistory);
    setLastMove(deriveLastMoveFromHistory(nextFenHistory, nextSans));
    setPlayerAnalyses([]);
    setSelectedReviewPly(null);
    setLiveHint(null);
    setSelectedCandidateUci(null);
    setPendingCorrection(null);
    setAiThinking(false);
    setAiExplanation({ loading: false, error: null, data: null });
    setGameModal({ open: false, saving: false, error: null, summary: null, evolutionImpact: null });
    gameIdRef.current = `game-${Date.now()}`;
    hasSavedCurrentRef.current = false;
    setEvalWhiteCp(evaluateBoardWhiteCp(new Chess(startFen)));
  }, [gameRevision, initialFen, initialSanHistory, initialPlayerColor]);

  // Persist user board preferences locally
  useEffect(() => {
    setStoredBoardPrefs({
      boardViewMode,
      perspective25D,
      boardFinishId,
      guidedCorrectionMode,
      aiMode,
      aiPersonality,
      muted,
    });
  }, [boardViewMode, perspective25D, boardFinishId, guidedCorrectionMode, aiMode, aiPersonality, muted]);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const isGameOver = chess.isGameOver();
  const currentTurn = chess.turn();
  const isPlayerTurn =
    !isGameOver && currentTurn === playerColor && selectedReviewPly === null && pendingCorrection === null;

  const detectedOpening = useMemo(() => {
    if (initialOpeningName && sanHistory.length <= (initialSanHistory?.length ?? 0)) {
      return { openingName: initialOpeningName, eco: '' };
    }
    return detectOpening(sanHistory);
  }, [sanHistory, initialOpeningName, initialSanHistory]);

  const latestAnalysis = playerAnalyses.length > 0 ? playerAnalyses[playerAnalyses.length - 1] : null;

  const personalHabitAlert = useMemo(() => {
    if (isGameOver || pendingCorrection || selectedReviewPly !== null) return null;
    const baseAlert = buildPersonalHabitAlert({
      profile,
      fen,
      sanHistory,
      playerColor,
      latestAnalysis: latestAnalysis ?? undefined,
    });
    if (baseAlert) return baseAlert;

    if (isPlayerTurn) {
      const hanging = detectHangingPieces(chess, playerColor);
      const hasBlunderWeakness = profile.recurringWeaknesses.some(
        (w) => w.category === 'blunderControl' || w.category === 'tactics'
      );
      if (hanging.length > 0 && hasBlunderWeakness) {
        return {
          id: `hanging-habit-${sanHistory.length}`,
          category: 'blunderControl' as SkillCategory,
          severity: 'warning' as const,
          title: 'Alerta adaptada a tu perfil',
          message: 'Tienes una pieza sin defensa ahora mismo. Protégela o retírala antes de atacar.',
        };
      }
    }
    return null;
  }, [
    isGameOver,
    pendingCorrection,
    selectedReviewPly,
    profile,
    fen,
    sanHistory,
    playerColor,
    latestAnalysis,
    isPlayerTurn,
    chess,
  ]);

  const persistCompletedGame = useCallback(
    async (
      result: 'win' | 'loss' | 'draw',
      termination: string,
      finalSanHistory: string[],
      finalAnalyses: MoveAnalysis[]
    ) => {
      if (hasSavedCurrentRef.current) return;
      hasSavedCurrentRef.current = true;
      const profileBeforeFinish = profile;
      setGameModal({ open: true, saving: true, error: null, summary: null, evolutionImpact: null });

      try {
        const data = await fetchApiJson<{
          summary: CompactGameSummary;
          profile: UserLearningProfile;
          games: CompactGameSummary[];
        }>(
          '/api/games/analyze',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              profileId: profile.profileId,
              gameId: gameIdRef.current,
              playerColor,
              opponentElo: effectiveAiElo,
              result,
              termination,
              sanHistory: finalSanHistory,
              playerMoveAnalyses: finalAnalyses,
            }),
          },
          'No se pudo guardar la partida analizada.'
        );
        const evolutionImpact = computePostGameEvolutionImpact(
          data.summary,
          profileBeforeFinish,
          data.profile
        );
        setGameModal({
          open: true,
          saving: false,
          error: null,
          summary: data.summary,
          evolutionImpact,
        });
        onActiveGameChange?.(null);
        onGameSaved(data.summary, data.profile, data.games);
      } catch {
        // Fallback: compute compact summary and update profile locally in browser storage
        const summary = summarizeGameForMemory({
          gameId: gameIdRef.current,
          playerColor,
          opponentElo: effectiveAiElo,
          eloBefore: profile.currentElo,
          result,
          termination,
          sanHistory: finalSanHistory,
          playerMoveAnalyses: finalAnalyses,
        });
        const updated = applyCompletedGameLocally(profile, existingGames, summary);
        const evolutionImpact = computePostGameEvolutionImpact(
          summary,
          profileBeforeFinish,
          updated.profile
        );
        setGameModal({
          open: true,
          saving: false,
          error: null,
          summary,
          evolutionImpact,
        });
        onActiveGameChange?.(null);
        onGameSaved(summary, updated.profile, updated.games);
      }
    },
    [profile, existingGames, playerColor, effectiveAiElo, onGameSaved, onActiveGameChange]
  );

  // Continuously persist active in-progress game so refreshing or switching tabs never loses moves
  useEffect(() => {
    if (!onActiveGameChange) return;
    if (hasSavedCurrentRef.current || isGameOver) return;
    if (sanHistory.length === 0 && playerColor === 'w') {
      return;
    }
    onActiveGameChange({
      gameId: gameIdRef.current,
      profileId: profile.profileId,
      playerColor,
      orientation,
      fen,
      sanHistory,
      fenHistory,
      lastMove,
      playerAnalyses,
      openingName: detectedOpening.openingName,
      aiMode,
      aiPersonality,
      guidedCorrectionMode,
      boardViewMode,
      perspective25D,
      boardFinishId,
      updatedAt: new Date().toISOString(),
    });
  }, [
    onActiveGameChange,
    profile.profileId,
    playerColor,
    orientation,
    fen,
    sanHistory,
    fenHistory,
    lastMove,
    playerAnalyses,
    detectedOpening.openingName,
    aiMode,
    aiPersonality,
    guidedCorrectionMode,
    boardViewMode,
    perspective25D,
    boardFinishId,
    isGameOver,
  ]);

  // Trigger AI move automatically whenever it is AI's turn (and not paused for live correction)
  useEffect(() => {
    const c = new Chess(fen);
    if (c.isGameOver() || c.turn() === playerColor || selectedReviewPly !== null || pendingCorrection !== null) {
      setAiThinking(false);
      return;
    }

    let cancelled = false;
    setAiThinking(true);
    aiTimerRef.current = window.setTimeout(async () => {
      try {
        let moveData: { san: string; from: string; to: string; fenAfter: string; evalWhiteCp: number } | null = null;
        try {
          const res = await fetch('/api/engine/move', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fen,
              targetElo: effectiveAiElo,
              personality: aiPersonality,
              studentWeakness,
            }),
          });
          if (res.ok) {
            const parsed = await safeParseJsonResponse<{
              san: string;
              from: string;
              to: string;
              fenAfter: string;
              evalWhiteCp: number;
            }>(res);
            if (!parsed.isHtml && parsed.data && parsed.data.fenAfter) {
              moveData = parsed.data;
            }
          }
        } catch {
          // Network glitch falls through cleanly to local engine
        }

        if (cancelled) return;

        if (!moveData) {
          // Local deterministic engine fallback if server request interrupted or returned non-JSON
          const localChoice = chooseAdaptiveMove(fen, effectiveAiElo, Math.random, {
            personality: aiPersonality,
            studentWeakness,
          });
          if (localChoice) {
            const nextChess = new Chess(fen);
            nextChess.move(localChoice.move);
            moveData = {
              san: localChoice.move.san,
              from: localChoice.move.from,
              to: localChoice.move.to,
              fenAfter: nextChess.fen(),
              evalWhiteCp: localChoice.evalWhiteCp,
            };
          }
        }

        if (cancelled) return;

        if (moveData) {
          const nextBoard = new Chess(moveData.fenAfter);
          const nextSan = [...sanHistory, moveData.san];
          setFen(moveData.fenAfter);
          setSanHistory(nextSan);
          setFenHistory((prev) => [...prev, moveData.fenAfter]);
          setLastMove({ from: moveData.from, to: moveData.to });
          setEvalWhiteCp(moveData.evalWhiteCp);
          setLiveHint(null);

          if (nextBoard.isCheckmate()) {
            playChessSound('win', muted);
            const winner = nextBoard.turn() === 'w' ? 'b' : 'w';
            const resOutcome = winner === playerColor ? 'win' : 'loss';
            persistCompletedGame(resOutcome, 'Jaque mate', nextSan, playerAnalyses);
          } else if (nextBoard.isDraw() || nextBoard.isStalemate()) {
            playChessSound('move', muted);
            persistCompletedGame('draw', 'Tablas', nextSan, playerAnalyses);
          } else if (nextBoard.inCheck()) {
            playChessSound('check', muted);
          } else if (moveData.san.includes('x')) {
            playChessSound('capture', muted);
          } else {
            playChessSound('move', muted);
          }
        }
      } finally {
        if (!cancelled) {
          setAiThinking(false);
        }
      }
    }, 420);

    return () => {
      cancelled = true;
      if (aiTimerRef.current) {
        window.clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
      setAiThinking(false);
    };
  }, [
    fen,
    playerColor,
    effectiveAiElo,
    aiPersonality,
    studentWeakness,
    sanHistory,
    muted,
    selectedReviewPly,
    pendingCorrection,
    playerAnalyses,
    persistCompletedGame,
  ]);

  const handlePlayerMove = (from: string, to: string, promotion?: PieceSymbol) => {
    if (!isPlayerTurn || aiThinking) return false;
    const beforeFen = fen;
    const c = new Chess(beforeFen);
    let played;
    try {
      played = c.move({ from, to, promotion });
    } catch {
      return false;
    }
    if (!played) return false;

    const ply = sanHistory.length + 1;
    const nextFen = c.fen();
    const nextSan = [...sanHistory, played.san];
    const moveUci = `${played.from}${played.to}${played.promotion ?? ''}`;

    // Real-time deterministic tactical analysis
    const analysis = analyzePlayerMove(beforeFen, { from, to, promotion: played.promotion }, ply);
    const updatedAnalyses = analysis ? [...playerAnalyses, analysis] : playerAnalyses;

    const beforeSanHistory = [...sanHistory];
    const beforeFenHistory = [...fenHistory];

    setFen(nextFen);
    setSanHistory(nextSan);
    setFenHistory((prev) => [...prev, nextFen]);
    setLastMove({ from: played.from, to: played.to });
    setPlayerAnalyses(updatedAnalyses);
    setLiveHint(null);
    setAiExplanation({ loading: false, error: null, data: null });
    if (analysis) {
      setEvalWhiteCp(analysis.evalAfterCp);
    } else {
      setEvalWhiteCp(evaluateBoardWhiteCp(c));
    }

    if (analysis && ['Imprecisión', 'Error', 'Error grave'].includes(analysis.quality)) {
      setExplainFocus('last_move');
    } else {
      setExplainFocus('current_position');
    }

    const isSeriousMistake =
      analysis && (analysis.quality === 'Error' || analysis.quality === 'Error grave') && !c.isGameOver();

    if (guidedCorrectionMode && isSeriousMistake) {
      setPendingCorrection({
        analysis,
        beforeFen,
        beforeSanHistory,
        beforeFenHistory,
      });
    }

    if (c.isCheckmate()) {
      playChessSound('win', muted);
      persistCompletedGame('win', 'Jaque mate', nextSan, updatedAnalyses);
    } else if (c.isDraw() || c.isStalemate()) {
      playChessSound('move', muted);
      persistCompletedGame('draw', 'Tablas', nextSan, updatedAnalyses);
    } else if (c.inCheck()) {
      playChessSound('check', muted);
    } else if (played.captured) {
      playChessSound('capture', muted);
    } else {
      playChessSound('move', muted);
    }

    void moveUci;
    return true;
  };

  const handleRetryMistakeInPlace = () => {
    if (!pendingCorrection) return;
    const retryBeforeFen = pendingCorrection.beforeFen;
    const retryHint = getCoachHint(retryBeforeFen);
    setFen(retryBeforeFen);
    setSanHistory(pendingCorrection.beforeSanHistory);
    setFenHistory(pendingCorrection.beforeFenHistory);
    setLastMove(
      deriveLastMoveFromHistory(
        pendingCorrection.beforeFenHistory,
        pendingCorrection.beforeSanHistory
      )
    );
    setSelectedReviewPly(null);
    setPlayerAnalyses((prev) => prev.filter((a) => a.ply < pendingCorrection.analysis.ply));
    setEvalWhiteCp(pendingCorrection.analysis.evalBeforeCp);
    setPendingCorrection(null);
    if (retryHint) {
      setLiveHint(retryHint);
    }
  };

  const handleAcceptMistakeAndContinue = () => {
    setPendingCorrection(null);
  };

  const handleRequestHint = () => {
    if (isGameOver || aiThinking || selectedReviewPly !== null) return;
    if (pendingCorrection) {
      handleRetryMistakeInPlace();
      return;
    }
    const hint = getCoachHint(fen);
    if (hint) {
      setLiveHint(hint);
    }
  };

  const handleExplainWithAi = async (
    provider: 'gemini' | 'engine' = 'gemini',
    focusOverride?: 'current_position' | 'last_move'
  ) => {
    if (focusOverride && selectedReviewPly === null) {
      setExplainFocus(focusOverride);
    }
    const effectiveFocus = focusOverride ?? explainFocus;
    const isReviewing = selectedReviewPly !== null && Boolean(fenHistory[selectedReviewPly]);
    const reviewedMove = isReviewing
      ? playerAnalyses.find((a) => a.ply === selectedReviewPly)
      : undefined;

    const useLastMove = !isReviewing && effectiveFocus === 'last_move' && Boolean(latestAnalysis);
    const targetMove = isReviewing ? reviewedMove : useLastMove ? latestAnalysis : undefined;

    const targetFen = isReviewing
      ? reviewedMove
        ? reviewedMove.fenBefore
        : fenHistory[selectedReviewPly!]
      : useLastMove && latestAnalysis
        ? latestAnalysis.fenBefore
        : fen;

    const activeHint = liveHint ?? getCoachHint(targetFen);
    const recommendedSan = targetMove ? targetMove.bestMoveSan : activeHint?.recommendedSan ?? '';
    const tacticalContext = targetMove
      ? `${targetMove.summary} ${targetMove.detailedReason}${targetMove.betterMoveReason ? ` ${targetMove.betterMoveReason}` : ''}`
      : activeHint?.strategicReason ?? 'Posición de partida';
    const mode = isReviewing ? 'review_move' : useLastMove ? 'last_move' : 'current_position';

    setAiExplanation((prev) => ({ loading: true, error: null, data: prev.data }));
    setShowAiArrows(true);

    const effectiveSanHistory = isReviewing ? sanHistory.slice(0, selectedReviewPly!) : sanHistory;
    const endpoint = provider === 'engine' ? '/api/engine/deep-analysis' : '/api/coach/explain-move';

    try {
      const data = await fetchApiJson<DetailedCoachExplanation>(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.profileId,
            fen: targetFen,
            playedSan: targetMove?.san,
            playedUci: targetMove?.uci,
            recommendedSan,
            quality: targetMove?.quality,
            tacticalContext,
            sanHistory: effectiveSanHistory,
            playerColor,
            mode,
          }),
        },
        'No se pudo obtener la explicación del entrenador.'
      );
      setAiExplanation({
        loading: false,
        error: null,
        data: { ...data, analyzedFen: targetFen, analyzedPly: targetMove?.ply },
      });
    } catch (err) {
      if (provider === 'engine') {
        const localDeep = buildEngineDeepExplanation({
          fen: targetFen,
          playedUci: targetMove?.uci,
          playedSan: targetMove?.san,
          playedQuality: targetMove?.quality,
          sanHistory: effectiveSanHistory,
          playerColor,
          profile,
        });
        setAiExplanation({
          loading: false,
          error: null,
          data: { ...localDeep, analyzedFen: targetFen, analyzedPly: targetMove?.ply },
        });
        return;
      }
      setAiExplanation({
        loading: false,
        error: err instanceof Error ? err.message : 'Error de conexión con el entrenador IA.',
        data: null,
      });
    }
  };

  const handleUndoTurn = () => {
    if (aiThinking || fenHistory.length < 2) return;
    if (pendingCorrection) {
      handleRetryMistakeInPlace();
      return;
    }
    // Undo back to player's previous turn (2 plies if AI already moved, or 1 if it's AI's turn)
    const stepsBack = currentTurn === playerColor && fenHistory.length >= 3 ? 2 : 1;
    const newFens = fenHistory.slice(0, fenHistory.length - stepsBack);
    const newSans = sanHistory.slice(0, sanHistory.length - stepsBack);
    const targetFen = newFens[newFens.length - 1];

    setFenHistory(newFens);
    setSanHistory(newSans);
    setFen(targetFen);
    setLastMove(deriveLastMoveFromHistory(newFens, newSans));
    setSelectedReviewPly(null);
    setLiveHint(null);
    setPendingCorrection(null);
    setPlayerAnalyses((prev) => prev.filter((a) => a.ply <= newSans.length));
    setEvalWhiteCp(evaluateBoardWhiteCp(new Chess(targetFen)));
  };

  const handleFinishAndAnalyze = () => {
    if (sanHistory.length < 2) return;
    const result: 'win' | 'loss' | 'draw' =
      evalWhiteCp * (playerColor === 'w' ? 1 : -1) > 150
        ? 'win'
        : evalWhiteCp * (playerColor === 'w' ? 1 : -1) < -150
          ? 'loss'
          : 'draw';
    persistCompletedGame(result, 'Análisis solicitado', sanHistory, playerAnalyses);
  };

  const handleResetBoard = (newColor: PieceColor = playerColor) => {
    if (aiTimerRef.current) window.clearTimeout(aiTimerRef.current);
    const startFen = new Chess().fen();
    setPlayerColor(newColor);
    setOrientation(newColor);
    setFen(startFen);
    setSanHistory([]);
    setFenHistory([startFen]);
    setLastMove(null);
    setPlayerAnalyses([]);
    setSelectedReviewPly(null);
    setLiveHint(null);
    setPendingCorrection(null);
    setAiThinking(false);
    setAiExplanation({ loading: false, error: null, data: null });
    setGameModal({ open: false, saving: false, error: null, summary: null, evolutionImpact: null });
    gameIdRef.current = `game-${Date.now()}`;
    hasSavedCurrentRef.current = false;
    setEvalWhiteCp(0);
    onActiveGameChange?.(null);
  };

  const reviewDisplay = useMemo(
    () =>
      resolveReviewDisplayState({
        fen,
        fenHistory,
        sanHistory,
        playerAnalyses,
        selectedReviewPly,
        liveEvalCp: evalWhiteCp,
        liveLastMove: lastMove,
      }),
    [fen, fenHistory, sanHistory, playerAnalyses, selectedReviewPly, evalWhiteCp, lastMove]
  );

  const displayedFen = reviewDisplay.displayedFen;
  const displayedEvalCp = reviewDisplay.displayedEvalCp;
  const activePanelAnalysis = reviewDisplay.displayedAnalysis;
  const displayedLastMove = reviewDisplay.displayedLastMove;

  const analysisByPly = useMemo(() => {
    const map = new Map<number, MoveAnalysis>();
    for (const item of playerAnalyses) {
      map.set(item.ply, item);
    }
    return map;
  }, [playerAnalyses]);

  // Allow keyboard ArrowLeft / ArrowRight / Escape to step cleanly through move history
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (gameModal.open || sanHistory.length === 0) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSelectedReviewPly((prev) => {
          const cur = prev === null ? sanHistory.length : prev;
          return Math.max(0, cur - 1);
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSelectedReviewPly((prev) => {
          if (prev === null) return null;
          const next = prev + 1;
          return next >= sanHistory.length ? null : next;
        });
      } else if (e.key === 'Escape' && selectedReviewPly !== null) {
        setSelectedReviewPly(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameModal.open, sanHistory.length, selectedReviewPly]);

  const materialBalance = useMemo(() => computeMaterialBalance(displayedFen), [displayedFen]);
  const opponentColor: PieceColor = playerColor === 'w' ? 'b' : 'w';
  const playerCapturedPieces =
    playerColor === 'w' ? materialBalance.capturedByWhite : materialBalance.capturedByBlack;
  const opponentCapturedPieces =
    opponentColor === 'w' ? materialBalance.capturedByWhite : materialBalance.capturedByBlack;
  const playerMaterialDiff =
    playerColor === 'w' ? materialBalance.advantageForWhite : -materialBalance.advantageForWhite;
  const opponentMaterialDiff = -playerMaterialDiff;

  const explanationMatchesBoard = Boolean(
    aiExplanation.data &&
      (aiExplanation.data.analyzedFen === displayedFen ||
        (aiExplanation.data.analyzedPly !== undefined &&
          activePanelAnalysis?.ply === aiExplanation.data.analyzedPly &&
          (selectedReviewPly !== null || explainFocus === 'last_move')))
  );

  const radarAnalysis = useMemo(() => {
    if (!radarEnabled && liveHint === null && selectedReviewPly === null && !aiExplanation.data) {
      return null;
    }
    return analyzeBoardRadar(displayedFen, playerColor);
  }, [radarEnabled, liveHint, selectedReviewPly, aiExplanation.data, displayedFen, playerColor]);

  const boardArrows: MoveArrow[] = useMemo(() => {
    const arr: MoveArrow[] = [];
    if (selectedCandidateUci && selectedCandidateUci.length >= 4) {
      arr.push({
        from: selectedCandidateUci.slice(0, 2),
        to: selectedCandidateUci.slice(2, 4),
        kind: 'recommended',
      });
      return arr;
    }
    if (showAiArrows && aiExplanation.data && explanationMatchesBoard) {
      arr.push(aiExplanation.data.grounding.recommendedArrow);
      if (aiExplanation.data.grounding.playedArrow) {
        arr.push(aiExplanation.data.grounding.playedArrow);
      }
      return arr;
    }
    if (liveHint) {
      arr.push({ from: liveHint.from, to: liveHint.to, kind: 'recommended' });
    } else if (
      activePanelAnalysis &&
      ['Imprecisión', 'Error', 'Error grave'].includes(activePanelAnalysis.quality) &&
      (selectedReviewPly === null || activePanelAnalysis.ply === selectedReviewPly)
    ) {
      arr.push({
        from: activePanelAnalysis.bestMoveFrom,
        to: activePanelAnalysis.bestMoveTo,
        kind: 'best',
      });
    }
    return arr;
  }, [
    selectedCandidateUci,
    showAiArrows,
    aiExplanation.data,
    explanationMatchesBoard,
    liveHint,
    activePanelAnalysis,
    selectedReviewPly,
  ]);

  const whiteBarPct = evalToWhitePercent(displayedEvalCp);

  const movePairs = useMemo(() => {
    const pairs: { moveNumber: number; white?: string; black?: string; whitePly: number; blackPly: number }[] = [];
    for (let i = 0; i < sanHistory.length; i += 2) {
      pairs.push({
        moveNumber: i / 2 + 1,
        white: sanHistory[i],
        black: sanHistory[i + 1],
        whitePly: i + 1,
        blackPly: i + 2,
      });
    }
    return pairs;
  }, [sanHistory]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Center Stage: Eval Bar + Chessboard + Board Controls */}
        <div className="lg:col-span-7 flex flex-col gap-3 w-full max-w-[632px] mx-auto lg:mx-0">
          {/* Opponent Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 bg-white rounded-xl border border-[#18201C]/10">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-[#18201C] text-white flex items-center justify-center font-mono-num text-xs font-semibold shrink-0">
                IA
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#18201C] truncate">
                    Entrenador IA · Nivel {effectiveAiElo} ELO
                  </p>
                  {(opponentCapturedPieces.length > 0 || opponentMaterialDiff > 0) && (
                    <div
                      data-testid="opponent-material-strip"
                      aria-label={`Piezas capturadas por la IA${opponentMaterialDiff > 0 ? `, ventaja +${opponentMaterialDiff}` : ''}`}
                      className="inline-flex items-center text-[11px] font-mono-num font-semibold text-[#525E57]"
                    >
                      <span className="inline-flex items-center">
                        {opponentCapturedPieces.map((p, i) => (
                          <span
                            key={`${p}-${i}`}
                            className={`w-3.5 h-3.5 inline-block opacity-90 ${i > 0 && opponentCapturedPieces[i - 1] === p ? '-ml-1' : 'ml-0.5 first:ml-0'}`}
                          >
                            <ChessPieceSvg type={p} color={playerColor} />
                          </span>
                        ))}
                      </span>
                      {opponentMaterialDiff > 0 && (
                        <span className="ml-1.5 text-[#18201C]">+{opponentMaterialDiff}</span>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-[#525E57] truncate">
                  {pendingCorrection
                    ? 'En pausa · Corrección pendiente'
                    : aiThinking
                      ? 'Calculando respuesta adaptativa...'
                      : currentTurn !== playerColor && !isGameOver
                        ? 'Turno de la IA'
                        : aiMode === 'adaptive'
                          ? 'Ajuste automático a tu progreso'
                          : 'Dificultad manual'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 min-w-0 max-w-full flex-wrap sm:justify-end">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F6F7F4] border border-[#18201C]/15">
                {webglSupported ? (
                  <button
                    type="button"
                    onClick={() => setBoardViewMode('3d')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      boardViewMode === '3d' ? 'bg-[#1B4332] text-white' : 'text-[#525E57] hover:text-[#18201C]'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" aria-hidden="true" />
                    3D
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setBoardViewMode('2d');
                      setPerspective25D(true);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      perspective25D ? 'bg-[#1B4332] text-white' : 'text-[#525E57] hover:text-[#18201C]'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" aria-hidden="true" />
                    Relieve
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsFullscreen3D(false);
                    setBoardViewMode('2d');
                    if (!webglSupported) setPerspective25D(false);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    boardViewMode === '2d' && (webglSupported || !perspective25D)
                      ? 'bg-[#1B4332] text-white'
                      : 'text-[#525E57] hover:text-[#18201C]'
                  }`}
                >
                  <Grid2x2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {webglSupported ? '2D' : 'Plano'}
                </button>
              </div>

              {(boardViewMode === '2d' || !webglSupported) && (
                <select
                  aria-label="Acabado del tablero"
                  value={boardFinishId}
                  onChange={(e) => setBoardFinishId(e.target.value as BoardFinishId)}
                  className="text-xs font-medium bg-[#F6F7F4] border border-[#18201C]/15 rounded-lg px-2 py-1.5 text-[#18201C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                >
                  {(Object.keys(BOARD_FINISHES) as BoardFinishId[]).map((id) => (
                    <option key={id} value={id}>
                      {BOARD_FINISHES[id].label}
                    </option>
                  ))}
                </select>
              )}

              <label htmlFor="ai-difficulty-select" className="sr-only">
                Nivel de IA
              </label>
              <select
                id="ai-difficulty-select"
                value={aiMode === 'adaptive' ? 'adaptive' : String(aiMode)}
                onChange={(e) => {
                  const v = e.target.value;
                  setAiMode(v === 'adaptive' ? 'adaptive' : Number(v));
                }}
                className="text-xs font-medium bg-[#F6F7F4] border border-[#18201C]/15 rounded-lg px-2.5 py-1.5 text-[#18201C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              >
                <option value="adaptive">Auto ({profile.currentElo} ELO)</option>
                <option value="500">Principiante (500)</option>
                <option value="850">Aprendiz (850)</option>
                <option value="1250">Intermedio (1250)</option>
                <option value="1600">Avanzado (1600)</option>
              </select>

              <label htmlFor="ai-personality-select" className="sr-only">
                Estilo del rival IA
              </label>
              <select
                id="ai-personality-select"
                value={aiPersonality}
                onChange={(e) => setAiPersonality(e.target.value as AiPersonality)}
                title={AI_PERSONALITY_LABELS[aiPersonality].description}
                className="text-xs font-medium bg-[#F6F7F4] border border-[#18201C]/15 rounded-lg px-2.5 py-1.5 text-[#18201C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              >
                {(Object.keys(AI_PERSONALITY_LABELS) as AiPersonality[]).map((pKey) => (
                  <option key={pKey} value={pKey}>
                    Estilo: {AI_PERSONALITY_LABELS[pKey].shortLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Guided Correction Intervention Banner (directly above board so always visible) */}
          {pendingCorrection && (
            <div
              data-testid="live-correction-banner"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/35 p-3.5 space-y-2.5 shadow-xs"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#991B1B]">
                    Corrección inmediata · {pendingCorrection.analysis.quality}
                  </p>
                  <p className="text-xs text-[#2E3833] leading-relaxed">
                    {pendingCorrection.analysis.summary} {pendingCorrection.analysis.detailedReason}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="retry-mistake-btn"
                  onClick={handleRetryMistakeInPlace}
                  className="px-3 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold transition-colors"
                >
                  Corregir esta jugada ahora
                </button>
                <button
                  type="button"
                  data-testid="accept-mistake-btn"
                  onClick={handleAcceptMistakeAndContinue}
                  className="px-3 py-1.5 rounded-lg border border-[#18201C]/15 bg-white hover:bg-[#F6F7F4] text-[#18201C] text-xs font-medium transition-colors"
                >
                  Mantener jugada y continuar
                </button>
                <button
                  type="button"
                  onClick={() => handleExplainWithAi('gemini', 'last_move')}
                  disabled={aiExplanation.loading}
                  className="px-2.5 py-1.5 rounded-lg border border-[#1B4332]/25 bg-white hover:bg-[#EBF3EE] text-[#1B4332] text-xs font-semibold transition-colors"
                >
                  Explicar fallo con IA
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGuidedCorrectionMode(false);
                    setPendingCorrection(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#991B1B] hover:bg-[#FEE2E2] transition-colors"
                >
                  Desactivar pausas y continuar
                </button>
              </div>
            </div>
          )}

          {/* Post-Game Banner when modal was dismissed */}
          {isGameOver && !gameModal.open && (
            <div
              data-testid="post-game-banner"
              className="rounded-xl bg-[#EBF3EE] border border-[#1B4332]/25 p-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#143527]">
                  {chess.isCheckmate()
                    ? chess.turn() !== playerColor
                      ? 'Victoria por jaque mate'
                      : 'Derrota por jaque mate'
                    : 'Partida finalizada en tablas'}
                  {gameModal.summary ? ` · Precisión ${gameModal.summary.accuracy}%` : ''}
                </p>
                <p className="text-xs text-[#2E3833]">
                  Puedes recorrer las jugadas en el registro o entrenar los momentos críticos en la Academia.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {gameModal.summary && (
                  <button
                    type="button"
                    onClick={() => setGameModal((prev) => ({ ...prev, open: true }))}
                    className="px-3 py-1.5 rounded-lg border border-[#1B4332]/25 bg-white hover:bg-[#F6F7F4] text-xs font-semibold text-[#1B4332]"
                  >
                    Ver resumen
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleResetBoard(playerColor)}
                  className="px-3 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold"
                >
                  Nueva partida
                </button>
              </div>
            </div>
          )}

          {/* Eval Bar + Interactive Chessboard */}
          <div className="flex gap-2.5 items-stretch">
            {/* Vertical Advantage Bar */}
            <div
              className="relative w-6 sm:w-7 rounded-lg overflow-hidden border border-[#18201C]/15 bg-[#1E2421] flex flex-col justify-end shrink-0 select-none"
              aria-label={`Evaluación de la posición: ${formatEvalLabel(displayedEvalCp)}`}
              title={`Ventaja: ${formatEvalLabel(displayedEvalCp)}`}
            >
              <div
                className="w-full bg-[#FCFBF7] transition-all duration-300"
                style={{ height: `${orientation === 'w' ? whiteBarPct : 100 - whiteBarPct}%` }}
              />
              {((orientation === 'w' && displayedEvalCp >= 0) || (orientation === 'b' && displayedEvalCp < 0)) ? (
                <span className="absolute bottom-1 left-0 right-0 text-center text-[9px] font-mono-num font-bold text-[#18201C] pointer-events-none leading-none">
                  {formatEvalLabel(displayedEvalCp).replace(/^\+/, '')}
                </span>
              ) : (
                <span className="absolute top-1 left-0 right-0 text-center text-[9px] font-mono-num font-bold text-[#FCFBF7] pointer-events-none leading-none">
                  {formatEvalLabel(displayedEvalCp).replace(/^\+/, '')}
                </span>
              )}
            </div>

            <div className="flex-1 min-w-0 max-w-[600px]">
              {boardViewMode === '3d' && webglSupported ? (
                <Board3DErrorBoundary
                  onErrorDetected={() => {
                    setWebglSupported(false);
                    setBoardViewMode('2d');
                    setPerspective25D(true);
                    setIsFullscreen3D(false);
                  }}
                  fallback={
                    <ChessBoard
                      fen={displayedFen}
                      orientation={orientation}
                      interactive={isPlayerTurn && !aiThinking}
                      playerColor={playerColor}
                      lastMove={displayedLastMove}
                      arrows={boardArrows}
                      radarAlerts={radarEnabled ? (radarAnalysis?.alerts ?? []) : []}
                      onMove={handlePlayerMove}
                      showQuickCastleBar={false}
                      finishId={boardFinishId}
                      perspective25D={true}
                    />
                  }
                >
                  <ChessBoard3D
                    fen={displayedFen}
                    orientation={orientation}
                    interactive={isPlayerTurn && !aiThinking}
                    playerColor={playerColor}
                    lastMove={displayedLastMove}
                    arrows={boardArrows}
                    onMove={handlePlayerMove}
                    finishId={boardFinishId}
                    onChangeFinish={setBoardFinishId}
                    onRequestHint={handleRequestHint}
                    coachHeadline={activePanelAnalysis?.summary ?? liveHint?.tacticalSummary}
                    isFullscreen={isFullscreen3D}
                    onToggleFullscreen={() => setIsFullscreen3D((v) => !v)}
                    onWebGLUnavailable={() => {
                      setWebglSupported(false);
                      setBoardViewMode('2d');
                      setPerspective25D(true);
                      setIsFullscreen3D(false);
                    }}
                  />
                </Board3DErrorBoundary>
              ) : (
                <ChessBoard
                  fen={displayedFen}
                  orientation={orientation}
                  interactive={isPlayerTurn && !aiThinking}
                  playerColor={playerColor}
                  lastMove={displayedLastMove}
                  arrows={boardArrows}
                  radarAlerts={radarEnabled ? (radarAnalysis?.alerts ?? []) : []}
                  onMove={handlePlayerMove}
                  showQuickCastleBar={false}
                  finishId={boardFinishId}
                  perspective25D={perspective25D}
                />
              )}
            </div>
          </div>

          {boardArrows.length > 0 && (
            <div
              data-testid="board-arrows-legend"
              className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525E57] px-1"
            >
              {boardArrows.some((a) => a.kind === 'recommended') && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#059669]" />
                  Plan recomendado
                </span>
              )}
              {boardArrows.some((a) => a.kind === 'best') && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
                  Alternativa más sólida
                </span>
              )}
              {boardArrows.some((a) => a.kind === 'threat') && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" />
                  Jugada analizada / amenaza
                </span>
              )}
            </div>
          )}

          <QuickCastleBar
            castles={getAvailableCastles(displayedFen, isPlayerTurn && !aiThinking, playerColor)}
            onCastle={(from, to) => handlePlayerMove(from, to)}
          />

          {/* Player Info + Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 bg-white rounded-xl border border-[#18201C]/10">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-[#1B4332] text-white flex items-center justify-center font-mono-num text-xs font-semibold shrink-0">
                TÚ
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#18201C] truncate">
                    {profile.displayName} · <span className="font-mono-num">{profile.currentElo} ELO</span>
                  </p>
                  {(playerCapturedPieces.length > 0 || playerMaterialDiff > 0) && (
                    <div
                      data-testid="player-material-strip"
                      aria-label={`Piezas capturadas por ti${playerMaterialDiff > 0 ? `, ventaja +${playerMaterialDiff}` : ''}`}
                      className="inline-flex items-center text-[11px] font-mono-num font-semibold text-[#1B4332]"
                    >
                      <span className="inline-flex items-center">
                        {playerCapturedPieces.map((p, i) => (
                          <span
                            key={`${p}-${i}`}
                            className={`w-3.5 h-3.5 inline-block opacity-90 ${i > 0 && playerCapturedPieces[i - 1] === p ? '-ml-1' : 'ml-0.5 first:ml-0'}`}
                          >
                            <ChessPieceSvg type={p} color={opponentColor} />
                          </span>
                        ))}
                      </span>
                      {playerMaterialDiff > 0 && <span className="ml-1.5">+{playerMaterialDiff}</span>}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-[#525E57] truncate">
                    {selectedReviewPly !== null
                      ? `Revisando jugada #${Math.max(1, Math.ceil(selectedReviewPly / 2))} (tablero solo lectura)`
                      : isGameOver
                        ? chess.isCheckmate()
                          ? 'Partida finalizada: Jaque mate'
                          : 'Partida finalizada: Tablas'
                        : pendingCorrection
                          ? 'Pausa por error grave · Pulsa «Corregir esta jugada ahora» o «Mantener jugada» arriba'
                          : currentTurn === playerColor
                            ? 'Tu turno · Mueve una pieza'
                            : 'Esperando jugada del rival'}
                  </p>
                  {selectedReviewPly !== null && (
                    <button
                      type="button"
                      onClick={() => setSelectedReviewPly(null)}
                      className="text-xs font-semibold text-[#1B4332] hover:underline whitespace-nowrap"
                    >
                      Volver al presente
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleRequestHint}
                disabled={isGameOver || aiThinking || selectedReviewPly !== null}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] disabled:opacity-45 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                Pedir consejo
              </button>

              <button
                type="button"
                data-testid="toggle-radar-btn"
                aria-pressed={radarEnabled}
                onClick={() => setRadarEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  radarEnabled
                    ? 'border-[#1B4332] bg-[#EBF3EE] text-[#143527]'
                    : 'border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E8ECE6] text-[#18201C]'
                }`}
              >
                <Radar className="w-3.5 h-3.5" aria-hidden="true" />
                Mapa táctico
              </button>

              <button
                type="button"
                onClick={handleUndoTurn}
                disabled={aiThinking || fenHistory.length < 2}
                aria-label="Deshacer última jugada"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E8ECE6] disabled:opacity-40 text-xs font-medium text-[#18201C] transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Deshacer
              </button>

              <button
                type="button"
                onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                aria-label="Voltear tablero"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E8ECE6] text-xs font-medium text-[#18201C] transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                Voltear
              </button>

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
                className="p-2 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E8ECE6] text-[#18201C] transition-colors shrink-0"
              >
                {muted ? <VolumeX className="w-4 h-4" aria-hidden="true" /> : <Volume2 className="w-4 h-4" aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={handleFinishAndAnalyze}
                disabled={sanHistory.length < 2}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1B4332]/30 bg-white hover:bg-[#E9F0EC] disabled:opacity-40 text-xs font-semibold text-[#1B4332] transition-colors whitespace-nowrap shrink-0"
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                Finalizar y Analizar
              </button>
            </div>
          </div>
        </div>

        {/* Right Panel: Real-Time Tactical Coach + AI Explanation + Notation */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <RealTimeCoachPanel
            openingName={detectedOpening.openingName}
            evalLabel={formatEvalLabel(displayedEvalCp)}
            guidedCorrectionMode={guidedCorrectionMode}
            onToggleGuidedCorrection={() => {
              setGuidedCorrectionMode((v) => {
                const next = !v;
                if (!next) setPendingCorrection(null);
                return next;
              });
            }}
            playerColor={playerColor}
            onSwitchPlayerColor={() => handleResetBoard(playerColor === 'w' ? 'b' : 'w')}
            personalHabitAlert={personalHabitAlert}
            liveHint={liveHint}
            activePanelAnalysis={activePanelAnalysis}
            selectedReviewPly={selectedReviewPly}
            latestAnalysis={latestAnalysis}
            explainFocus={explainFocus}
            onChangeExplainFocus={setExplainFocus}
            aiExplanation={aiExplanation}
            isGameOver={isGameOver}
            explanationMatchesBoard={explanationMatchesBoard}
            showAiArrows={showAiArrows}
            onToggleAiArrows={() => setShowAiArrows((v) => !v)}
            onExplainWithAi={handleExplainWithAi}
            onTrainCategoryFromMistake={onGoToAcademy}
            radarEnabled={radarEnabled}
            radarAnalysis={radarAnalysis}
            showCandidates={Boolean(liveHint || selectedReviewPly !== null || radarEnabled || aiExplanation.data)}
            selectedCandidateUci={selectedCandidateUci}
            onSelectCandidate={setSelectedCandidateUci}
          />

          <MoveHistoryPanel
            sanHistory={sanHistory}
            movePairs={movePairs}
            analysisByPly={analysisByPly}
            selectedReviewPly={selectedReviewPly}
            onSelectReviewPly={setSelectedReviewPly}
          />
        </div>
      </div>

      <GameSummaryModal
        open={gameModal.open}
        saving={gameModal.saving}
        error={gameModal.error}
        summary={gameModal.summary}
        evolutionImpact={gameModal.evolutionImpact}
        onClose={() => setGameModal((prev) => ({ ...prev, open: false }))}
        onTrainMistakes={(focusCat) => {
          setGameModal((prev) => ({ ...prev, open: false }));
          onGoToAcademy(focusCat);
        }}
        onPlayAnother={() => handleResetBoard(playerColor)}
      />
    </div>
  );
};
