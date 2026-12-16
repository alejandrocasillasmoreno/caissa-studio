import { Chess } from 'chess.js';
import { evaluateBoardWhiteCp } from './engine';
import type { MoveAnalysis, MoveQuality } from './types';

export interface ReviewDisplayState {
  isReviewing: boolean;
  displayedFen: string;
  displayedEvalCp: number;
  displayedAnalysis: MoveAnalysis | null;
  displayedLastMove: { from: string; to: string } | null;
}

export function getMoveNotationBadge(quality: MoveQuality): {
  symbol: string;
  colorClass: string;
  title: string;
} | null {
  switch (quality) {
    case 'Brillante':
      return { symbol: '!!', colorClass: 'text-[#047857]', title: 'Jugada brillante' };
    case 'Imprecisión':
      return { symbol: '?!', colorClass: 'text-[#B45309]', title: 'Imprecisión' };
    case 'Error':
      return { symbol: '?', colorClass: 'text-[#C2410C]', title: 'Error' };
    case 'Error grave':
      return { symbol: '??', colorClass: 'text-[#B91C1C]', title: 'Error grave' };
    default:
      return null;
  }
}

/**
 * Resolves the board FEN, evaluation bar value, move highlight, and coach analysis
 * for either live play or any historical ply selected in Registro de la Partida.
 */
export function resolveReviewDisplayState(params: {
  fen: string;
  fenHistory: string[];
  sanHistory: string[];
  playerAnalyses: MoveAnalysis[];
  selectedReviewPly: number | null;
  liveEvalCp: number;
  liveLastMove: { from: string; to: string } | null;
}): ReviewDisplayState {
  const {
    fen,
    fenHistory,
    sanHistory,
    playerAnalyses,
    selectedReviewPly,
    liveEvalCp,
    liveLastMove,
  } = params;

  const isReviewing =
    selectedReviewPly !== null &&
    selectedReviewPly >= 0 &&
    selectedReviewPly < fenHistory.length &&
    Boolean(fenHistory[selectedReviewPly]);

  if (!isReviewing || selectedReviewPly === null) {
    return {
      isReviewing: false,
      displayedFen: fen,
      displayedEvalCp: liveEvalCp,
      displayedAnalysis:
        playerAnalyses.length > 0 ? playerAnalyses[playerAnalyses.length - 1] : null,
      displayedLastMove: liveLastMove,
    };
  }

  const displayedFen = fenHistory[selectedReviewPly];

  // Find analysis matching this ply, or the latest player analysis at or before this ply
  const exactAnalysis = playerAnalyses.find((a) => a.ply === selectedReviewPly) ?? null;
  const latestUpToPly =
    exactAnalysis ??
    [...playerAnalyses]
      .filter((a) => a.ply <= selectedReviewPly)
      .sort((a, b) => b.ply - a.ply)[0] ??
    null;

  let displayedEvalCp = liveEvalCp;
  if (exactAnalysis) {
    displayedEvalCp = exactAnalysis.evalAfterCp;
  } else {
    try {
      displayedEvalCp = evaluateBoardWhiteCp(new Chess(displayedFen));
    } catch {
      displayedEvalCp = 0;
    }
  }

  let displayedLastMove: { from: string; to: string } | null = null;
  if (selectedReviewPly > 0) {
    if (exactAnalysis) {
      displayedLastMove = {
        from: exactAnalysis.uci.slice(0, 2),
        to: exactAnalysis.uci.slice(2, 4),
      };
    } else {
      const prevFen = fenHistory[selectedReviewPly - 1];
      const san = sanHistory[selectedReviewPly - 1];
      if (prevFen && san) {
        try {
          const c = new Chess(prevFen);
          const m = c.move(san);
          if (m) {
            displayedLastMove = { from: m.from, to: m.to };
          }
        } catch {
          displayedLastMove = null;
        }
      }
    }
  }

  return {
    isReviewing: true,
    displayedFen,
    displayedEvalCp,
    displayedAnalysis: latestUpToPly,
    displayedLastMove,
  };
}

export function buildFenHistoryFromSans(sanHistory: string[], initialFen?: string): string[] {
  const chess = initialFen ? new Chess(initialFen) : new Chess();
  const history = [chess.fen()];
  for (const san of sanHistory) {
    try {
      const move = chess.move(san);
      if (!move) break;
      history.push(chess.fen());
    } catch {
      break;
    }
  }
  return history;
}

export function deriveLastMoveFromHistory(
  fenHistory: string[],
  sanHistory: string[]
): { from: string; to: string } | null {
  if (sanHistory.length === 0 || fenHistory.length < sanHistory.length) {
    return null;
  }
  const prevFen = fenHistory[sanHistory.length - 1];
  const lastSan = sanHistory[sanHistory.length - 1];
  if (!prevFen || !lastSan) return null;
  try {
    const chess = new Chess(prevFen);
    const move = chess.move(lastSan);
    return move ? { from: move.from, to: move.to } : null;
  } catch {
    return null;
  }
}

