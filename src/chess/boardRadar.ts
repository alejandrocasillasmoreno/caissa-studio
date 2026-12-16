import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { detectHangingPieces, evaluateBoardWhiteCp, rankMoves } from './engine';
import type { PieceColor } from './types';

const SPANISH_PIECE: Record<PieceSymbol, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};

const CENTER_SQUARES: Square[] = ['d4', 'e4', 'd5', 'e5'];

export interface RadarSquareAlert {
  square: Square;
  piece: PieceSymbol;
  color: PieceColor;
  kind: 'player-hanging' | 'opponent-hanging' | 'king-danger';
  label: string;
}

export interface CandidatePlan {
  rank: number;
  uci: string;
  san: string;
  from: string;
  to: string;
  evalLabel: string;
  evalSideCp: number;
  conceptTag: string;
  plainReason: string;
}

export interface BoardRadarAnalysis {
  alerts: RadarSquareAlert[];
  playerCenterControl: number;
  opponentCenterControl: number;
  playerKingSafe: boolean;
  opponentKingSafe: boolean;
  kingDangerNote: string | null;
  topCandidates: CandidatePlan[];
}

function formatEvalShort(whiteCp: number): string {
  if (Math.abs(whiteCp) > 50000) return whiteCp > 0 ? '+Mate' : '-Mate';
  const pawns = whiteCp / 100;
  return pawns >= 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

function hasCastledOrSafeKing(chess: Chess, color: PieceColor): boolean {
  const board = chess.board();
  let kingSq: Square | null = null;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (sq && sq.type === 'k' && sq.color === color) {
        kingSq = `${'abcdefgh'[c]}${8 - r}` as Square;
      }
    }
  }
  if (!kingSq) return true;
  if (color === 'w' && (kingSq === 'g1' || kingSq === 'c1' || kingSq === 'h1' || kingSq === 'b1')) return true;
  if (color === 'b' && (kingSq === 'g8' || kingSq === 'c8' || kingSq === 'h8' || kingSq === 'b8')) return true;
  return false;
}

function describeCandidatePlainly(chessBefore: Chess, uci: string): {
  conceptTag: string;
  plainReason: string;
} {
  const after = new Chess(chessBefore.fen());
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci.slice(4, 5) : undefined;
  const move = after.move({ from, to, promotion });
  if (!move) {
    return { conceptTag: 'Equilibrio', plainReason: 'Mantiene la coordinación de tus piezas.' };
  }

  const pieceLabel = SPANISH_PIECE[move.piece];
  const centerSet = new Set<string>(CENTER_SQUARES);
  const rankFrom = Number(move.from[1]);
  const rankTo = Number(move.to[1]);
  const isAdvancing = move.color === 'w' ? rankTo > rankFrom : rankTo < rankFrom;
  const fileIdxTo = 'abcdefgh'.indexOf(move.to[0]);
  const wingHint = fileIdxTo <= 2 ? 'el flanco izquierdo' : fileIdxTo >= 5 ? 'el flanco derecho' : 'el centro';

  if (after.isCheckmate()) {
    return {
      conceptTag: 'Jaque mate',
      plainReason: `Remate ganador con tu ${pieceLabel} dejando al rey rival sin escape.`,
    };
  }
  if (move.san === 'O-O' || move.san === 'O-O-O') {
    return {
      conceptTag: 'Rey seguro',
      plainReason: 'Resguarda a tu rey detrás de sus peones y conecta tus torres.',
    };
  }

  const hangingBefore = detectHangingPieces(chessBefore, move.color);
  const hangingAfter = detectHangingPieces(after, move.color);
  if (hangingBefore.length > hangingAfter.length) {
    const saved = SPANISH_PIECE[hangingBefore[0].piece];
    return {
      conceptTag: 'Salva pieza',
      plainReason: `Protege o retira a salvo tu ${saved} que estaba sin defensa.`,
    };
  }

  if (move.captured) {
    return {
      conceptTag: 'Captura táctica',
      plainReason: `Captura el ${SPANISH_PIECE[move.captured]} rival ganando iniciativa o material.`,
    };
  }

  if (after.inCheck()) {
    return {
      conceptTag: 'Jaque activo',
      plainReason: `Presiona de inmediato al rey rival con tu ${pieceLabel}.`,
    };
  }

  if (move.piece === 'k') {
    if (centerSet.has(move.to)) {
      return {
        conceptTag: 'Rey activo',
        plainReason: 'Centraliza tu rey en el final para apoyar a tus peones y bloquear al rival.',
      };
    }
    return isAdvancing
      ? {
          conceptTag: 'Actividad de rey',
          plainReason: `Acerca tu rey hacia ${wingHint} para colaborar en la defensa y el avance.`,
        }
      : {
          conceptTag: 'Seguridad de rey',
          plainReason: `Aparta tu rey hacia ${wingHint} evitando jaques y ataques tácticos.`,
        };
  }

  if (centerSet.has(move.to)) {
    return {
      conceptTag: 'Control del centro',
      plainReason: `Sitúa tu ${pieceLabel} en el centro para ganar espacio y dominar casillas clave.`,
    };
  }

  if (move.piece === 'n' || move.piece === 'b') {
    return {
      conceptTag: 'Desarrollo',
      plainReason: `Activa tu ${pieceLabel} hacia ${wingHint} mejorando la coordinación de tus piezas.`,
    };
  }

  if (move.piece === 'r' || move.piece === 'q') {
    return {
      conceptTag: 'Actividad pesada',
      plainReason: `Coloca tu ${pieceLabel} mirando hacia ${wingHint} para presionar líneas y objetivos.`,
    };
  }

  if (move.piece === 'p') {
    return isAdvancing
      ? {
          conceptTag: 'Ganancia de espacio',
          plainReason: `Avanza tu peón por ${wingHint} para ganar terreno y restringir al rival.`,
        }
      : {
          conceptTag: 'Estructura sólida',
          plainReason: 'Refuerza la cadena de peones sin debilitar tus casillas.',
        };
  }

  return {
    conceptTag: 'Posicional',
    plainReason: `Mejora la coordinación de tu ${pieceLabel} hacia ${wingHint} y prepara el siguiente plan.`,
  };
}

export function analyzeBoardRadar(fen: string, viewerColor: PieceColor = 'w'): BoardRadarAnalysis {
  const chess = new Chess(fen);
  const oppColor: PieceColor = viewerColor === 'w' ? 'b' : 'w';

  const alerts: RadarSquareAlert[] = [];
  const playerHanging = detectHangingPieces(chess, viewerColor);
  for (const h of playerHanging) {
    alerts.push({
      square: h.square,
      piece: h.piece,
      color: viewerColor,
      kind: 'player-hanging',
      label: `Tu ${SPANISH_PIECE[h.piece]} en peligro sin defensa`,
    });
  }

  const oppHanging = detectHangingPieces(chess, oppColor);
  for (const h of oppHanging) {
    alerts.push({
      square: h.square,
      piece: h.piece,
      color: oppColor,
      kind: 'opponent-hanging',
      label: `${SPANISH_PIECE[h.piece]} rival vulnerable sin defensa`,
    });
  }

  let playerCenterControl = 0;
  let opponentCenterControl = 0;
  for (const sq of CENTER_SQUARES) {
    if (chess.isAttacked(sq, viewerColor)) playerCenterControl += 1;
    if (chess.isAttacked(sq, oppColor)) opponentCenterControl += 1;
  }

  const playerKingSafe = hasCastledOrSafeKing(chess, viewerColor) && !chess.inCheck();
  const opponentKingSafe = hasCastledOrSafeKing(chess, oppColor);

  let kingDangerNote: string | null = null;
  if (chess.inCheck() && chess.turn() === viewerColor) {
    kingDangerNote = 'Tu rey está en jaque en este turno.';
  } else if (!playerKingSafe) {
    kingDangerNote = 'Tu rey sigue expuesto en el centro; vigila posibles jaques.';
  }

  let topCandidates: CandidatePlan[] = [];
  if (!chess.isGameOver()) {
    const ranked = rankMoves(fen, 2, 1350).slice(0, 3);
    const seenDescriptions = new Set<string>();
    topCandidates = ranked.map((cand, idx) => {
      const desc = describeCandidatePlainly(chess, cand.uci);
      let plainReason = desc.plainReason;
      if (seenDescriptions.has(plainReason)) {
        const altSuffix =
          idx === 1
            ? ' Opción equilibrada manteniendo tus piezas defendidas.'
            : ' Alternativa prudente para cambiar de ruta sin ceder ventaja.';
        plainReason = `${plainReason}${altSuffix}`;
      }
      seenDescriptions.add(plainReason);
      return {
        rank: idx + 1,
        uci: cand.uci,
        san: cand.move.san,
        from: cand.move.from,
        to: cand.move.to,
        evalLabel: formatEvalShort(cand.evalWhiteCp),
        evalSideCp: cand.evalSideCp,
        conceptTag: desc.conceptTag,
        plainReason,
      };
    });
  } else {
    void evaluateBoardWhiteCp(chess);
  }

  return {
    alerts,
    playerCenterControl,
    opponentCenterControl,
    playerKingSafe,
    opponentKingSafe,
    kingDangerNote,
    topCandidates,
  };
}
