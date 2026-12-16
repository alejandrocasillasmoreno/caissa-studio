import { Chess, type PieceSymbol } from 'chess.js';

export type CapturablePiece = Exclude<PieceSymbol, 'k'>;

export interface MaterialBalance {
  capturedByWhite: CapturablePiece[];
  capturedByBlack: CapturablePiece[];
  advantageForWhite: number;
}

const STARTING_COUNTS: Record<CapturablePiece, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const PIECE_VALUES: Record<CapturablePiece, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

const DISPLAY_ORDER: CapturablePiece[] = ['q', 'r', 'b', 'n', 'p'];

/**
 * Computes captured pieces and net material advantage from any FEN string.
 * Handles promotions cleanly (clamping negative captured counts at 0).
 */
export function computeMaterialBalance(fen: string): MaterialBalance {
  const whiteCounts: Record<CapturablePiece, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const blackCounts: Record<CapturablePiece, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { capturedByWhite: [], capturedByBlack: [], advantageForWhite: 0 };
  }

  let whitePoints = 0;
  let blackPoints = 0;

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      const type = cell.type as CapturablePiece;
      if (cell.color === 'w') {
        whiteCounts[type] += 1;
        whitePoints += PIECE_VALUES[type];
      } else {
        blackCounts[type] += 1;
        blackPoints += PIECE_VALUES[type];
      }
    }
  }

  const capturedByWhite: CapturablePiece[] = [];
  const capturedByBlack: CapturablePiece[] = [];

  for (const piece of DISPLAY_ORDER) {
    const blackLost = Math.max(0, STARTING_COUNTS[piece] - blackCounts[piece]);
    for (let i = 0; i < blackLost; i++) {
      capturedByWhite.push(piece);
    }

    const whiteLost = Math.max(0, STARTING_COUNTS[piece] - whiteCounts[piece]);
    for (let i = 0; i < whiteLost; i++) {
      capturedByBlack.push(piece);
    }
  }

  return {
    capturedByWhite,
    capturedByBlack,
    advantageForWhite: whitePoints - blackPoints,
  };
}
