import { Chess, type Square } from 'chess.js';
import type { PieceColor } from './types';

export interface CastleOption {
  side: 'k' | 'q';
  san: 'O-O' | 'O-O-O';
  label: 'Enroque corto' | 'Enroque largo';
  kingSquare: Square;
  targetSquare: Square;
  rookSquare: Square;
}

export function getAvailableCastles(
  fen: string,
  interactive = true,
  playerColor?: PieceColor
): CastleOption[] {
  if (!interactive) return [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }

  const turn = chess.turn();
  if (playerColor && turn !== playerColor) return [];

  const moves = chess.moves({ verbose: true });
  const options: CastleOption[] = [];
  const rank = turn === 'w' ? '1' : '8';

  for (const m of moves) {
    if (m.san === 'O-O') {
      options.push({
        side: 'k',
        san: 'O-O',
        label: 'Enroque corto',
        kingSquare: `e${rank}` as Square,
        targetSquare: `g${rank}` as Square,
        rookSquare: `h${rank}` as Square,
      });
    } else if (m.san === 'O-O-O') {
      options.push({
        side: 'q',
        san: 'O-O-O',
        label: 'Enroque largo',
        kingSquare: `e${rank}` as Square,
        targetSquare: `c${rank}` as Square,
        rookSquare: `a${rank}` as Square,
      });
    }
  }

  return options;
}

/**
 * Translates beginner-friendly castling gestures (e.g. clicking/dragging King onto Rook
 * or Rook onto King) into the canonical chess.js king move (e1->g1, e1->c1, e8->g8, e8->c8).
 */
export function resolveCastlingMove(
  fen: string,
  from: Square,
  to: Square
): { from: Square; to: Square } | null {
  const castles = getAvailableCastles(fen, true);
  for (const c of castles) {
    if (from === c.kingSquare && (to === c.targetSquare || to === c.rookSquare)) {
      return { from: c.kingSquare, to: c.targetSquare };
    }
    if (from === c.rookSquare && to === c.kingSquare) {
      return { from: c.kingSquare, to: c.targetSquare };
    }
  }
  return null;
}
