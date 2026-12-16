import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { detectOpening } from './openings';
import type {
  AiPersonality,
  CoachHint,
  CompactGameSummary,
  CompactTurningPoint,
  MoveAnalysis,
  MoveQuality,
  PieceColor,
  SkillCategory,
  TacticalMotif,
} from './types';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-Square Tables from White's perspective (rank 8 at index 0 -> rank 1 at index 7)
const PAWN_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 27, 27, 10, 5, 5],
  [0, 0, 0, 24, 24, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -22, -22, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const KNIGHT_PST = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-30, 0, 12, 16, 16, 12, 0, -30],
  [-30, 5, 16, 22, 22, 16, 5, -30],
  [-30, 0, 16, 22, 22, 16, 0, -30],
  [-30, 5, 12, 16, 16, 12, 5, -30],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];

const BISHOP_PST = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 8, 12, 12, 8, 0, -10],
  [-10, 6, 6, 12, 12, 6, 6, -10],
  [-10, 0, 12, 12, 12, 12, 0, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 6, 0, 0, 0, 0, 6, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const ROOK_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [8, 12, 12, 12, 12, 12, 12, 8],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 4, 8, 8, 4, 0, 0],
];

const QUEEN_PST = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 5, 5, 5, 0, -10],
  [-5, 0, 5, 5, 5, 5, 0, -5],
  [0, 0, 5, 5, 5, 5, 0, -5],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20],
];

const KING_MID_PST = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 30, 10, 0, 0, 10, 30, 20],
];

const KING_END_PST = [
  [-50, -40, -30, -20, -20, -30, -40, -50],
  [-30, -20, -10, 0, 0, -10, -20, -30],
  [-30, -10, 20, 30, 30, 20, -10, -30],
  [-30, -10, 30, 40, 40, 30, -10, -30],
  [-30, -10, 30, 40, 40, 30, -10, -30],
  [-30, -10, 20, 30, 30, 20, -10, -30],
  [-30, -30, 0, 0, 0, 0, -30, -30],
  [-50, -30, -30, -30, -30, -30, -30, -50],
];

const SPANISH_PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};

const CENTER_SQUARES = new Set(['e4', 'd4', 'e5', 'd5']);

function getPstBonus(
  type: PieceSymbol,
  color: PieceColor,
  row: number,
  col: number,
  isEndgame: boolean
): number {
  const r = color === 'w' ? row : 7 - row;
  switch (type) {
    case 'p':
      return PAWN_PST[r][col];
    case 'n':
      return KNIGHT_PST[r][col];
    case 'b':
      return BISHOP_PST[r][col];
    case 'r':
      return ROOK_PST[r][col];
    case 'q':
      return QUEEN_PST[r][col];
    case 'k':
      return isEndgame ? KING_END_PST[r][col] : KING_MID_PST[r][col];
  }
}

export function evaluateBoardWhiteCp(chess: Chess): number {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99000 : 99000;
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition()) {
    return 0;
  }

  const board = chess.board();
  let nonPawnMaterial = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sq = board[row][col];
      if (!sq || sq.type === 'k' || sq.type === 'p') continue;
      nonPawnMaterial += PIECE_VALUES[sq.type];
    }
  }
  const isEndgame = nonPawnMaterial <= 2600;

  let score = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sq = board[row][col];
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] + getPstBonus(sq.type, sq.color, row, col, isEndgame);
      score += sq.color === 'w' ? val : -val;
    }
  }

  return score;
}

function scoreMoveOrdering(move: Move): number {
  let score = 0;
  if (move.captured) {
    score += 10 * PIECE_VALUES[move.captured] - PIECE_VALUES[move.piece];
  }
  if (move.promotion) {
    score += PIECE_VALUES[move.promotion];
  }
  if (move.san.includes('+')) {
    score += 65;
  }
  if (CENTER_SQUARES.has(move.to)) {
    score += 25;
  }
  if (move.san === 'O-O' || move.san === 'O-O-O') {
    score += 45;
  }
  return score;
}

function orderedMoves(chess: Chess): Move[] {
  const moves = chess.moves({ verbose: true });
  moves.sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));
  return moves;
}

interface SearchCounter {
  nodes: number;
  maxNodes: number;
}

function quiescence(
  chess: Chess,
  alpha: number,
  beta: number,
  colorFactor: number,
  counter: SearchCounter,
  qDepth = 3
): number {
  counter.nodes++;
  const standPat = evaluateBoardWhiteCp(chess) * colorFactor;
  if (chess.isGameOver() || qDepth <= 0 || counter.nodes >= counter.maxNodes) {
    return standPat;
  }
  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;

  const captures = chess
    .moves({ verbose: true })
    .filter((m) => Boolean(m.captured) || Boolean(m.promotion))
    .sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  for (const move of captures.slice(0, 6)) {
    // Delta pruning: skip hopeless captures only when far behind alpha
    const gain = (move.captured ? PIECE_VALUES[move.captured] : 0) + (move.promotion ? PIECE_VALUES[move.promotion] : 0);
    if (standPat + gain + 200 < alpha) {
      continue;
    }
    chess.move(move);
    const score = -quiescence(chess, -beta, -alpha, -colorFactor, counter, qDepth - 1);
    chess.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  colorFactor: number,
  counter: SearchCounter,
  lastWasCapture: boolean
): number {
  counter.nodes++;
  if (chess.isGameOver() || counter.nodes >= counter.maxNodes) {
    const evalScore = evaluateBoardWhiteCp(chess) * colorFactor;
    if (chess.isCheckmate()) {
      return evalScore - (10 - depth);
    }
    return evalScore;
  }
  if (depth <= 0) {
    return quiescence(chess, alpha, beta, colorFactor, counter, lastWasCapture ? 3 : 2);
  }

  const moves = orderedMoves(chess);
  let best = -Infinity;

  for (const move of moves) {
    chess.move(move);
    const score = -negamax(
      chess,
      depth - 1,
      -beta,
      -alpha,
      -colorFactor,
      counter,
      Boolean(move.captured)
    );
    chess.undo();

    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

export interface ScoredCandidate {
  move: Move;
  uci: string;
  evalSideCp: number;
  evalWhiteCp: number;
}

export function rankMoves(fen: string, depth = 2, maxNodes = 1800): ScoredCandidate[] {
  const chess = new Chess(fen);
  const turn = chess.turn();
  const colorFactor = turn === 'w' ? 1 : -1;
  const moves = orderedMoves(chess);
  const results: ScoredCandidate[] = [];
  const budgetPerRoot = Math.max(40, Math.floor(maxNodes / Math.max(1, moves.length)));

  for (const move of moves) {
    const counter: SearchCounter = { nodes: 0, maxNodes: budgetPerRoot };
    chess.move(move);
    const score = -negamax(
      chess,
      depth - 1,
      -120000,
      120000,
      -colorFactor,
      counter,
      Boolean(move.captured)
    );
    chess.undo();
    results.push({
      move,
      uci: `${move.from}${move.to}${move.promotion ?? ''}`,
      evalSideCp: score,
      evalWhiteCp: score * colorFactor,
    });
  }

  results.sort((a, b) => b.evalSideCp - a.evalSideCp);
  return results;
}

export interface AdaptiveMoveOptions {
  personality?: AiPersonality;
  studentWeakness?: SkillCategory;
}

export const AI_PERSONALITY_LABELS: Record<
  AiPersonality,
  { label: string; shortLabel: string; description: string }
> = {
  equilibrado: {
    label: 'Club Equilibrado (Maia)',
    shortLabel: 'Equilibrado',
    description: 'Juega jugadas humanas naturales calibradas a tu ELO.',
  },
  agresivo: {
    label: 'Atacante Táctico',
    shortLabel: 'Atacante',
    description: 'Busca jaques, iniciativa rápida y ataques al rey.',
  },
  solido: {
    label: 'Posicional Sólido',
    shortLabel: 'Posicional',
    description: 'Prioriza enroque temprano, estructura y control central.',
  },
  cazador: {
    label: 'Presión sobre Tu Debilidad',
    shortLabel: 'Adaptado a ti',
    description: 'Te reta creando posiciones donde debes superar tu punto débil.',
  },
};

function scoreHumanPlausibilityAndStyle(
  fen: string,
  candidate: ScoredCandidate,
  personality: AiPersonality,
  studentWeakness?: SkillCategory
): number {
  const m = candidate.move;
  let score = 0;

  // Universal human naturalness priors (Maia-style tendencies)
  if (m.captured) score += 28;
  if (m.san.includes('+')) score += 30;
  if (m.san === 'O-O' || m.san === 'O-O-O') score += 38;
  if (CENTER_SQUARES.has(m.to)) score += 24;
  if (m.piece === 'n' || m.piece === 'b') score += 12;
  if (m.piece === 'n' && (m.to[0] === 'a' || m.to[0] === 'h') && !m.captured) {
    score -= 22;
  }

  // Personality adjustments
  if (personality === 'agresivo') {
    if (m.san.includes('+')) score += 45;
    if (m.captured) score += 32;
    if (m.piece === 'q' || m.piece === 'b' || m.piece === 'n') {
      const rank = Number(m.to[1]);
      const advancing = m.color === 'w' ? rank >= 5 : rank <= 4;
      if (advancing) score += 24;
    }
    if (m.piece === 'k' && m.san !== 'O-O' && m.san !== 'O-O-O') score -= 30;
  } else if (personality === 'solido') {
    if (m.san === 'O-O' || m.san === 'O-O-O') score += 55;
    if (CENTER_SQUARES.has(m.to)) score += 30;
    if (m.piece === 'n' || m.piece === 'b') score += 18;
    if (m.piece === 'q' && !m.captured) score -= 24;
  } else if (personality === 'cazador') {
    const afterChess = new Chess(fen);
    try {
      afterChess.move(m);
      const multiTargets = getAttackedEnemyTargets(afterChess, m.to, m.color).length;
      if (multiTargets >= 2) score += 52;
    } catch {
      // ignore invalid move probe
    }

    if (studentWeakness === 'kingSafety') {
      if (m.san.includes('+')) score += 50;
      if (m.piece === 'q' || m.piece === 'b') score += 20;
    } else if (studentWeakness === 'tactics' || studentWeakness === 'blunderControl') {
      if (m.captured) score += 34;
      if (m.san.includes('+')) score += 36;
    } else if (studentWeakness === 'centerControl' || studentWeakness === 'opening') {
      if (CENTER_SQUARES.has(m.to)) score += 42;
    } else if (studentWeakness === 'endgame') {
      if (m.piece === 'k' || m.piece === 'p') score += 34;
    }
  }

  return score;
}

export function chooseAdaptiveMove(
  fen: string,
  targetElo: number,
  rng: () => number = Math.random,
  options: AdaptiveMoveOptions = {}
): { move: Move; uci: string; evalWhiteCp: number } | null {
  const depth = targetElo >= 1450 ? 3 : 2;
  const maxNodes = targetElo >= 1450 ? 2000 : 950;
  const candidates = rankMoves(fen, depth, maxNodes);
  if (candidates.length === 0) return null;

  const best = candidates[0];

  // If forced mate or only 1 legal move, always play best
  if (candidates.length === 1 || best.evalSideCp > 50000) {
    return { move: best.move, uci: best.uci, evalWhiteCp: best.evalWhiteCp };
  }

  const personality: AiPersonality = options.personality ?? 'equilibrado';

  // Calibrated ELO softmax bands combining engine eval + Maia-inspired human prior
  let maxDropCp: number;
  let temperature: number;
  let humanWeight: number;

  if (targetElo < 650) {
    maxDropCp = 230;
    temperature = 135;
    humanWeight = 0.62;
  } else if (targetElo < 1050) {
    maxDropCp = 115;
    temperature = 72;
    humanWeight = 0.42;
  } else if (targetElo < 1400) {
    maxDropCp = 52;
    temperature = 36;
    humanWeight = 0.24;
  } else {
    maxDropCp = 20;
    temperature = 14;
    humanWeight = 0.1;
  }

  const pool = candidates
    .filter((c) => best.evalSideCp - c.evalSideCp <= maxDropCp && c.evalSideCp > -40000)
    .slice(0, targetElo < 650 ? 5 : 4);

  if (pool.length <= 1) {
    return { move: best.move, uci: best.uci, evalWhiteCp: best.evalWhiteCp };
  }

  const compositeScores = pool.map((c) => {
    const humanScore = scoreHumanPlausibilityAndStyle(
      fen,
      c,
      personality,
      options.studentWeakness
    );
    return c.evalSideCp + humanScore * humanWeight * 2.2;
  });

  const maxComposite = Math.max(...compositeScores);
  const weights = compositeScores.map((s) => Math.exp((s - maxComposite) / temperature));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let threshold = rng() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    threshold -= weights[i];
    if (threshold <= 0) {
      const picked = pool[i];
      return { move: picked.move, uci: picked.uci, evalWhiteCp: picked.evalWhiteCp };
    }
  }

  const fallback = pool[0];
  return { move: fallback.move, uci: fallback.uci, evalWhiteCp: fallback.evalWhiteCp };
}

export function detectHangingPieces(chess: Chess, color: PieceColor): { square: Square; piece: PieceSymbol; value: number }[] {
  const opp: PieceColor = color === 'w' ? 'b' : 'w';
  const board = chess.board();
  const hanging: { square: Square; piece: PieceSymbol; value: number }[] = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sqPiece = board[r][c];
      if (!sqPiece || sqPiece.color !== color || sqPiece.type === 'k' || sqPiece.type === 'p') continue;
      const square = `${'abcdefgh'[c]}${8 - r}` as Square;
      const attacked = chess.isAttacked(square, opp);
      const defended = chess.isAttacked(square, color);
      if (attacked && !defended) {
        hanging.push({ square, piece: sqPiece.type, value: PIECE_VALUES[sqPiece.type] });
      }
    }
  }
  return hanging.sort((a, b) => b.value - a.value);
}

export function getAttackedEnemyTargets(
  chess: Chess,
  fromSquare: Square,
  moverColor: PieceColor
): { square: Square; piece: PieceSymbol; value: number; defended: boolean }[] {
  const board = chess.board();
  const fileIdx = 'abcdefgh'.indexOf(fromSquare[0]);
  const rankIdx = 8 - Number(fromSquare[1]);
  if (fileIdx < 0 || rankIdx < 0 || rankIdx > 7) return [];
  const mover = board[rankIdx][fileIdx];
  if (!mover || mover.color !== moverColor) return [];

  const oppColor: PieceColor = moverColor === 'w' ? 'b' : 'w';
  const targets: { square: Square; piece: PieceSymbol; value: number; defended: boolean }[] = [];

  const pushIfEnemy = (r: number, c: number) => {
    if (r < 0 || r > 7 || c < 0 || c > 7) return;
    const sqPiece = board[r][c];
    if (!sqPiece || sqPiece.color !== oppColor) return;
    const sqName = `${'abcdefgh'[c]}${8 - r}` as Square;
    targets.push({
      square: sqName,
      piece: sqPiece.type,
      value: PIECE_VALUES[sqPiece.type],
      defended: chess.isAttacked(sqName, oppColor),
    });
  };

  if (mover.type === 'p') {
    const dr = moverColor === 'w' ? -1 : 1;
    pushIfEnemy(rankIdx + dr, fileIdx - 1);
    pushIfEnemy(rankIdx + dr, fileIdx + 1);
  } else if (mover.type === 'n') {
    const jumps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of jumps) pushIfEnemy(rankIdx + dr, fileIdx + dc);
  } else if (mover.type === 'k') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr !== 0 || dc !== 0) pushIfEnemy(rankIdx + dr, fileIdx + dc);
      }
    }
  } else {
    const dirs: [number, number][] = [];
    if (mover.type === 'b' || mover.type === 'q') {
      dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    }
    if (mover.type === 'r' || mover.type === 'q') {
      dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    }
    for (const [dr, dc] of dirs) {
      let r = rankIdx + dr;
      let c = fileIdx + dc;
      while (r >= 0 && r <= 7 && c >= 0 && c <= 7) {
        const occ = board[r][c];
        if (occ) {
          if (occ.color === oppColor) pushIfEnemy(r, c);
          break;
        }
        r += dr;
        c += dc;
      }
    }
  }

  return targets.sort((a, b) => b.value - a.value);
}

function findLowestCapturerOnSquare(chessAfter: Chess, targetSquare: Square): Move | null {
  const recaptures = chessAfter
    .moves({ verbose: true })
    .filter((m) => m.to === targetSquare && Boolean(m.captured));
  if (recaptures.length === 0) return null;
  recaptures.sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece]);
  return recaptures[0];
}

function classifyQuality(cpLoss: number, isBestMove: boolean, isCheckmate: boolean): MoveQuality {
  if (isCheckmate) return 'Brillante';
  if (isBestMove || cpLoss <= 12) return 'Excelente';
  if (cpLoss <= 45) return 'Buena';
  if (cpLoss <= 115) return 'Imprecisión';
  if (cpLoss <= 260) return 'Error';
  return 'Error grave';
}

function extractMotifsForMove(
  chessBefore: Chess,
  chessAfter: Chess,
  played: Move,
  bestMove: Move,
  cpLoss: number,
  ply: number
): TacticalMotif[] {
  const motifs: TacticalMotif[] = [];
  const playerColor = played.color;
  const oppColor: PieceColor = playerColor === 'w' ? 'b' : 'w';

  if (chessAfter.isCheckmate()) {
    motifs.push({
      id: 'checkmate',
      label: 'Jaque mate',
      category: 'tactics',
      severity: 'positive',
      detail: 'Remataste la partida con un jaque mate preciso sin defensa posible.',
    });
    return motifs;
  }

  if (played.san === 'O-O' || played.san === 'O-O-O') {
    motifs.push({
      id: 'castling',
      label: 'Rey seguro (Enroque)',
      category: 'kingSafety',
      severity: 'positive',
      detail: 'Protegiste a tu rey detrás de sus peones y activaste la torre hacia el centro.',
    });
  }

  // Check if move loses material on capture (e.g. Queen takes defended pawn)
  const capturerOnTo = findLowestCapturerOnSquare(chessAfter, played.to);
  if (played.captured && capturerOnTo && cpLoss >= 90 && PIECE_VALUES[played.piece] > PIECE_VALUES[played.captured]) {
    motifs.push({
      id: 'bad-capture',
      label: `Captura desfavorable con ${SPANISH_PIECE_NAMES[played.piece]}`,
      category: 'tactics',
      severity: 'critical',
      detail: `Capturaste un ${SPANISH_PIECE_NAMES[played.captured]} rival que estaba defendido por su ${SPANISH_PIECE_NAMES[capturerOnTo.piece]}, saliendo perdiendo en el intercambio.`,
    });
  }

  // Check if moved piece created a double attack / fork cleanly
  const targetsAttacked = getAttackedEnemyTargets(chessAfter, played.to, playerColor).filter(
    (t) => t.piece === 'k' || !t.defended || t.value > PIECE_VALUES[played.piece]
  );
  if (targetsAttacked.length >= 2 && cpLoss <= 35) {
    motifs.push({
      id: 'double-attack',
      label: 'Ataque doble',
      category: 'tactics',
      severity: 'positive',
      detail: `Tu ${SPANISH_PIECE_NAMES[played.piece]} ataca a la vez al ${SPANISH_PIECE_NAMES[targetsAttacked[0].piece]} y al ${SPANISH_PIECE_NAMES[targetsAttacked[1].piece]} rivales.`,
    });
  }

  if (CENTER_SQUARES.has(played.to) && (played.piece === 'p' || played.piece === 'n' || played.piece === 'b') && cpLoss <= 55) {
    motifs.push({
      id: 'center-control',
      label: 'Control del centro',
      category: 'centerControl',
      severity: 'positive',
      detail: `Colocaste tu ${SPANISH_PIECE_NAMES[played.piece]} dominando el centro del tablero.`,
    });
  }

  const isRimSquare = played.to[0] === 'a' || played.to[0] === 'h';

  if (ply <= 12 && played.piece === 'n' && isRimSquare && !played.captured && cpLoss >= 20) {
    motifs.push({
      id: 'knight-rim',
      label: 'Fallo en el posicionamiento del caballo',
      category: 'opening',
      severity: 'warning',
      detail:
        'Colocar el caballo en el borde del tablero reduce a la mitad sus posibles saltos; es mucho mejor desarrollarlo hacia el centro.',
    });
  } else if (
    ply <= 12 &&
    (played.piece === 'n' || played.piece === 'b') &&
    !played.captured &&
    cpLoss <= 25 &&
    !(played.piece === 'n' && isRimSquare)
  ) {
    motifs.push({
      id: 'development',
      label: 'Buen desarrollo',
      category: 'opening',
      severity: 'positive',
      detail: `Posicionaste bien tu ${SPANISH_PIECE_NAMES[played.piece]} sacándolo al juego activo en la apertura.`,
    });
  } else if (ply <= 12 && (played.piece === 'n' || played.piece === 'b') && cpLoss > 45) {
    motifs.push({
      id: 'minor-piece-placement',
      label: `Fallo en el posicionamiento de ${SPANISH_PIECE_NAMES[played.piece]}`,
      category: 'opening',
      severity: 'warning',
      detail: `Ese movimiento deja a tu ${SPANISH_PIECE_NAMES[played.piece]} mal coordinado o fuera de la lucha por el centro.`,
    });
  }

  if (ply <= 8 && played.piece === 'q' && cpLoss > 35) {
    motifs.push({
      id: 'early-queen',
      label: 'Dama adelantada muy pronto',
      category: 'opening',
      severity: 'warning',
      detail: 'Sacar la dama tan pronto permite que el rival la persiga mientras desarrolla sus propias piezas.',
    });
  }

  if (played.captured && cpLoss <= 30) {
    motifs.push({
      id: 'clean-capture',
      label: 'Captura favorable',
      category: 'tactics',
      severity: 'positive',
      detail: `Capturaste un ${SPANISH_PIECE_NAMES[played.captured]} rival ganando o manteniendo ventaja limpia.`,
    });
  }

  // Distinguish moved piece left vulnerable vs moving a defender away from another piece
  const hangingBefore = detectHangingPieces(chessBefore, playerColor);
  const hangingAfter = detectHangingPieces(chessAfter, playerColor);
  const movedHanging = hangingAfter.find((h) => h.square === played.to);
  const newlyLeftBehind = hangingAfter.find(
    (h) => h.square !== played.to && !hangingBefore.some((hb) => hb.square === h.square)
  );

  if (movedHanging && cpLoss >= 70 && !motifs.some((m) => m.id === 'bad-capture')) {
    motifs.push({
      id: 'hanging-piece',
      label: `Pieza vulnerable (${SPANISH_PIECE_NAMES[movedHanging.piece]} sin defensa)`,
      category: 'blunderControl',
      severity: 'critical',
      detail: capturerOnTo
        ? `Colocaste tu ${SPANISH_PIECE_NAMES[movedHanging.piece]} bajo el ataque de su ${SPANISH_PIECE_NAMES[capturerOnTo.piece]} y sin ninguna pieza que lo proteja.`
        : `Dejaste tu ${SPANISH_PIECE_NAMES[movedHanging.piece]} en una casilla vulnerable sin defensa.`,
    });
  } else if (newlyLeftBehind && cpLoss >= 70) {
    motifs.push({
      id: 'abandoned-defender',
      label: `Desprotegiste tu ${SPANISH_PIECE_NAMES[newlyLeftBehind.piece]}`,
      category: 'blunderControl',
      severity: 'critical',
      detail: `Al mover tu ${SPANISH_PIECE_NAMES[played.piece]}, dejaste de defender a tu ${SPANISH_PIECE_NAMES[newlyLeftBehind.piece]}, que ahora queda sin protección.`,
    });
  } else if (
    capturerOnTo &&
    PIECE_VALUES[played.piece] > PIECE_VALUES[capturerOnTo.piece] &&
    cpLoss >= 75 &&
    !motifs.some((m) => m.id === 'bad-capture')
  ) {
    motifs.push({
      id: 'attacked-by-cheaper',
      label: `Casilla vigilada por ${SPANISH_PIECE_NAMES[capturerOnTo.piece]}`,
      category: 'blunderControl',
      severity: 'critical',
      detail: `Tu ${SPANISH_PIECE_NAMES[played.piece]} cayó en una casilla controlada por un ${SPANISH_PIECE_NAMES[capturerOnTo.piece]} rival de menor valor.`,
    });
  } else if (hangingAfter.length > 0 && cpLoss >= 90 && !motifs.some((m) => m.id === 'bad-capture')) {
    const h = hangingAfter[0];
    motifs.push({
      id: 'hanging-piece',
      label: `Fallo de posicionamiento (${SPANISH_PIECE_NAMES[h.piece]} sin defensa)`,
      category: 'blunderControl',
      severity: 'critical',
      detail: `Tu ${SPANISH_PIECE_NAMES[h.piece]} sigue atacado y sin defensa tras este movimiento.`,
    });
  }

  // Check if player saved an endangered piece or solved a hanging problem
  if (hangingBefore.length > hangingAfter.length && cpLoss <= 30) {
    motifs.push({
      id: 'piece-saved',
      label: 'Defensa oportuna',
      category: 'blunderControl',
      severity: 'positive',
      detail: `Protegiste o retiraste a tiempo tu ${SPANISH_PIECE_NAMES[hangingBefore[0].piece]} amenazado.`,
    });
  }

  // Check if player missed capturing an undefended opponent piece or missed a mate
  const afterBest = new Chess(chessBefore.fen());
  try {
    afterBest.move(bestMove);
  } catch {
    // ignore
  }
  if (afterBest.isCheckmate() && cpLoss >= 120) {
    motifs.push({
      id: 'missed-mate',
      label: 'Jaque mate desaprovechado',
      category: 'tactics',
      severity: 'critical',
      detail: 'Tenías jaque mate en una sola jugada y dejaste escapar al rey enemigo.',
    });
  } else {
    const oppHangingBefore = detectHangingPieces(chessBefore, oppColor);
    if (oppHangingBefore.length > 0 && bestMove.captured && !played.captured && cpLoss >= 90) {
      motifs.push({
        id: 'missed-capture',
        label: 'Captura clara desaprovechada',
        category: 'tactics',
        severity: 'warning',
        detail: `El rival tenía un ${SPANISH_PIECE_NAMES[oppHangingBefore[0].piece]} sin defensa que podías capturar gratis.`,
      });
    }
  }

  if (chessAfter.inCheck() && cpLoss <= 35) {
    motifs.push({
      id: 'active-check',
      label: 'Jaque con iniciativa',
      category: 'tactics',
      severity: 'positive',
      detail: 'Diste jaque obligando al rey enemigo a responder de inmediato.',
    });
  }

  // Endgame conversion check
  const pieceCount = chessBefore.board().flat().filter(Boolean).length;
  if (pieceCount <= 12) {
    motifs.push({
      id: 'endgame-phase',
      label: cpLoss <= 45 ? 'Buena técnica de final' : 'Imprecisión en el final',
      category: 'endgame',
      severity: cpLoss <= 45 ? 'positive' : 'warning',
      detail:
        cpLoss <= 45
          ? 'Mantuviste la precisión en la fase final con pocas piezas.'
          : 'En los finales es clave acercar el rey al centro y apoyar tus peones avanzados.',
    });
  }

  if (motifs.length === 0) {
    motifs.push({
      id: cpLoss <= 45 ? 'solid-move' : 'positional-slip',
      label: cpLoss <= 45 ? 'Jugada sólida' : `Fallo en posicionamiento de ${SPANISH_PIECE_NAMES[played.piece]}`,
      category: ply <= 14 ? 'opening' : 'blunderControl',
      severity: cpLoss <= 45 ? 'positive' : 'warning',
      detail:
        cpLoss <= 45
          ? 'Tu movimiento mantiene tus piezas coordinadas y bien protegidas.'
          : describeAlternativePlan(chessBefore, bestMove),
    });
  }

  return motifs.slice(0, 3);
}

function describePlayedAction(move: Move): string {
  if (move.san === 'O-O' || move.san === 'O-O-O') return 'el enroque';
  const piece = SPANISH_PIECE_NAMES[move.piece];
  if (move.captured) return `esta captura con tu ${piece}`;
  return `este movimiento de ${piece}`;
}

function describeAlternativePlan(chessBefore: Chess, bestMove: Move): string {
  const afterBest = new Chess(chessBefore.fen());
  try {
    afterBest.move(bestMove);
  } catch {
    // ignore
  }
  if (afterBest.isCheckmate()) {
    return 'La jugada marcada con la flecha daba jaque mate directo.';
  }
  if (bestMove.san === 'O-O' || bestMove.san === 'O-O-O') {
    return 'Era mejor poner a salvo a tu rey haciendo el enroque y conectando tus torres.';
  }

  const piece = SPANISH_PIECE_NAMES[bestMove.piece];
  const hangingBefore = detectHangingPieces(chessBefore, bestMove.color);
  const hangingAfterBest = detectHangingPieces(afterBest, bestMove.color);
  if (hangingBefore.length > hangingAfterBest.length) {
    return `La flecha resolvía la amenaza sobre tu ${SPANISH_PIECE_NAMES[hangingBefore[0].piece]} sin defensa.`;
  }

  const forked = getAttackedEnemyTargets(afterBest, bestMove.to, bestMove.color).filter(
    (t) => t.piece === 'k' || !t.defended || t.value > PIECE_VALUES[bestMove.piece]
  );
  if (forked.length >= 2) {
    return `La alternativa lanzaba un ataque doble sobre su ${SPANISH_PIECE_NAMES[forked[0].piece]} y su ${SPANISH_PIECE_NAMES[forked[1].piece]}.`;
  }

  if (bestMove.captured) {
    return `Conviene aprovechar la captura de su ${SPANISH_PIECE_NAMES[bestMove.captured]} con tu ${piece}.`;
  }
  if (afterBest.inCheck()) {
    return `Era más fuerte dar jaque con tu ${piece} para tomar la iniciativa.`;
  }
  if (CENTER_SQUARES.has(bestMove.to)) {
    return `Era mejor llevar tu ${piece} hacia el centro para ganar espacio y control.`;
  }
  if (bestMove.piece === 'n' || bestMove.piece === 'b') {
    return `Era preferible colocar mejor tu ${piece} en la casilla señalada para darle mayor actividad.`;
  }
  if (bestMove.piece === 'p') {
    return 'Conviene avanzar un peón en la línea indicada para abrir paso a tus piezas o frenar al rival.';
  }
  return `Era más preciso reposicionar tu ${piece} según la flecha para coordinar mejor ataque y defensa.`;
}

function deriveLearningRuleForMotifs(motifs: TacticalMotif[], bestMove: Move): string {
  const ids = new Set(motifs.map((m) => m.id));
  if (ids.has('bad-capture')) {
    return 'Antes de capturar con una pieza valiosa, comprueba si el objetivo está defendido por un peón o pieza menor.';
  }
  if (ids.has('hanging-piece') || ids.has('attacked-by-cheaper')) {
    return 'Antes de soltar tu pieza, revisa si la casilla destino está atacada por un peón o pieza rival.';
  }
  if (ids.has('abandoned-defender')) {
    return 'Antes de mover una pieza, verifica qué piezas propias estaba protegiendo para no dejarlas colgadas.';
  }
  if (ids.has('knight-rim')) {
    return 'Un caballo en el lateral domina la mitad de casillas; llévalo siempre hacia el centro.';
  }
  if (ids.has('early-queen')) {
    return 'No saques la dama demasiado pronto: primero desarrolla caballos, alfiles y pon a salvo al rey.';
  }
  if (ids.has('missed-mate') || ids.has('missed-capture')) {
    return 'En cada turno busca primero jaques forzados y piezas rivales sin defensa antes de jugar tranquilo.';
  }
  if (bestMove.san === 'O-O' || bestMove.san === 'O-O-O' || ids.has('castling')) {
    return 'Pon a salvo a tu rey con el enroque temprano antes de abrir líneas en el centro.';
  }
  if (ids.has('double-attack')) {
    return 'Busca jugadas que ataquen dos objetivos a la vez para ganar material inevitablemente.';
  }
  return 'Comprueba jaques, capturas y amenazas del rival antes de decidir tu movimiento.';
}

function detectImmediateOpponentThreat(chessAfter: Chess, cpLoss: number): string | undefined {
  if (cpLoss < 40 || chessAfter.isGameOver()) return undefined;
  const oppReplies = rankMoves(chessAfter.fen(), 1, 450);
  const top = oppReplies[0];
  if (!top) return undefined;

  const afterOpp = new Chess(chessAfter.fen());
  try {
    afterOpp.move(top.move);
  } catch {
    return undefined;
  }

  const oppPiece = SPANISH_PIECE_NAMES[top.move.piece];
  if (afterOpp.isCheckmate()) {
    return `Peligro inmediato: el rival puede darte jaque mate en el próximo turno con su ${oppPiece}.`;
  }
  if (top.move.captured) {
    return `El rival ahora amenaza capturar tu ${SPANISH_PIECE_NAMES[top.move.captured]} con su ${oppPiece}.`;
  }
  if (top.move.san.includes('+')) {
    return `Con esto permites que el rival dé jaque usando su ${oppPiece} y gane tiempo.`;
  }
  return undefined;
}

/** Referencia de mejor jugada proporcionada por un motor externo (p. ej. Stockfish). */
export interface ExternalEngineReference {
  bestMoveUci: string;
  evalBeforeWhiteCp?: number;
  evalAfterPlayedWhiteCp?: number;
}

export function analyzePlayerMove(
  fenBefore: string,
  moveInput: string | { from: string; to: string; promotion?: string },
  ply: number,
  external?: ExternalEngineReference
): MoveAnalysis | null {
  const chessBefore = new Chess(fenBefore);
  const candidates = rankMoves(fenBefore, 2, 1600);
  if (candidates.length === 0) return null;

  const localBest = candidates[0];
  const chessAfter = new Chess(fenBefore);
  let played: Move;
  try {
    played = chessAfter.move(moveInput);
  } catch {
    return null;
  }

  const playerColor = played.color;
  const colorFactor = playerColor === 'w' ? 1 : -1;
  const playedUci = `${played.from}${played.to}${played.promotion ?? ''}`;

  // Prioriza la mejor jugada del motor externo (Stockfish); si no coincide con una
  // jugada legal local, cae al candidato del motor negamax local.
  const externalBestIndex = external ? candidates.findIndex((c) => c.uci === external.bestMoveUci) : -1;
  const useExternal = external !== undefined && externalBestIndex >= 0;
  const best = useExternal ? candidates[externalBestIndex] : localBest;
  const isBest = playedUci === best.uci;

  const evalBeforeCp = useExternal && external?.evalBeforeWhiteCp !== undefined
    ? external.evalBeforeWhiteCp
    : best.evalWhiteCp;
  const playedCandidate = candidates.find((c) => c.uci === playedUci);
  const evalAfterCp =
    useExternal && isBest && external?.evalBeforeWhiteCp !== undefined
      ? external.evalBeforeWhiteCp
      : useExternal && external?.evalAfterPlayedWhiteCp !== undefined
        ? external.evalAfterPlayedWhiteCp
        : isBest
          ? best.evalWhiteCp
          : playedCandidate
            ? playedCandidate.evalWhiteCp
            : evaluateBoardWhiteCp(chessAfter);

  const rawLoss = (evalBeforeCp - evalAfterCp) * colorFactor;
  const cpLoss = isBest ? 0 : Math.max(0, Math.round(rawLoss));
  const rawQuality = classifyQuality(cpLoss, isBest, chessAfter.isCheckmate());
  const motifs = extractMotifsForMove(chessBefore, chessAfter, played, best.move, cpLoss, ply);
  const hasKnightRimFlaw = motifs.some((m) => m.id === 'knight-rim');
  const quality: MoveQuality = hasKnightRimFlaw && rawQuality === 'Buena' ? 'Imprecisión' : rawQuality;

  const pieceLabel = SPANISH_PIECE_NAMES[played.piece];
  const actionLabel = describePlayedAction(played);
  const alternativeText = describeAlternativePlan(chessBefore, best.move);
  const opponentThreat = detectImmediateOpponentThreat(chessAfter, cpLoss);
  const learningRule = deriveLearningRuleForMotifs(motifs, best.move);

  let summary = '';
  let detailedReason = '';
  let betterMoveReason: string | undefined;

  if (quality === 'Brillante') {
    summary = '¡Jaque mate! Remataste la partida con precisión.';
    detailedReason = 'Combinación decisiva que culmina la partida sin defensa posible.';
  } else if (quality === 'Excelente') {
    summary = `Muy bien jugado con tu ${pieceLabel}: elegiste la mejor idea de la posición.`;
    detailedReason = motifs[0]?.detail ?? 'Aprovecha al máximo la coordinación de tus piezas.';
  } else if (quality === 'Buena') {
    summary = `Buen movimiento de ${pieceLabel}; mantiene una posición firme.`;
    detailedReason = motifs[0]?.detail ?? 'Mantiene el equilibrio y la coordinación de tus piezas.';
    if (!isBest && cpLoss >= 20) {
      betterMoveReason = alternativeText;
    }
  } else if (quality === 'Imprecisión') {
    summary = `Ligera imprecisión en el posicionamiento de tu ${pieceLabel}.`;
    detailedReason = motifs[0]?.detail ?? 'Deja escapar parte de la iniciativa disponible.';
    betterMoveReason = alternativeText;
  } else if (quality === 'Error') {
    summary = `Error con ${actionLabel}: pierdes ventaja o dejas huecos en tu posición.`;
    detailedReason = motifs[0]?.detail ?? 'Cede iniciativa y facilita el contrajuego del rival.';
    betterMoveReason = alternativeText;
  } else {
    summary = `Fallo grave con ${actionLabel}: compromete material o la seguridad de tu rey.`;
    detailedReason = motifs[0]?.detail ?? 'Esta jugada pierde material o expone gravemente tu posición.';
    betterMoveReason = alternativeText;
  }

  return {
    ply,
    san: played.san,
    uci: playedUci,
    color: playerColor,
    fenBefore,
    fenAfter: chessAfter.fen(),
    evalBeforeCp,
    evalAfterCp,
    cpLoss,
    quality,
    bestMoveSan: best.move.san,
    bestMoveUci: best.uci,
    bestMoveFrom: best.move.from,
    bestMoveTo: best.move.to,
    summary,
    detailedReason: detailedReason.trim(),
    betterMoveReason,
    opponentThreat,
    learningRule,
    motifs,
  };
}

export function getCoachHint(fen: string): CoachHint | null {
  const chess = new Chess(fen);
  const candidates = rankMoves(fen, 2, 1600);
  if (candidates.length === 0) return null;

  const best = candidates[0];
  const turn = chess.turn();
  const afterBest = new Chess(fen);
  afterBest.move(best.move);

  const motifs = extractMotifsForMove(chess, afterBest, best.move, best.move, 0, Math.max(1, chess.moveNumber() * 2));
  const threats: string[] = [];

  const hanging = detectHangingPieces(chess, turn);
  for (const h of hanging.slice(0, 2)) {
    threats.push(`Tu ${SPANISH_PIECE_NAMES[h.piece]} está siendo atacado y no tiene ninguna pieza que lo proteja.`);
  }
  if (chess.inCheck()) {
    threats.unshift('Tu rey está en jaque: debes protegerlo o moverlo de inmediato.');
  }
  const oppHanging = detectHangingPieces(chess, turn === 'w' ? 'b' : 'w');
  if (oppHanging.length > 0 && best.move.to === oppHanging[0].square) {
    threats.push(`El rival dejó un ${SPANISH_PIECE_NAMES[oppHanging[0].piece]} sin protección que puedes capturar.`);
  }

  const pieceLabel = SPANISH_PIECE_NAMES[best.move.piece];
  const forked = getAttackedEnemyTargets(afterBest, best.move.to, turn).filter(
    (t) => t.piece === 'k' || !t.defended || t.value > PIECE_VALUES[best.move.piece]
  );

  let tacticalSummary = `Te recomiendo mover tu ${pieceLabel} como indica la flecha verde`;
  let strategicReason = '';

  if (afterBest.isCheckmate()) {
    tacticalSummary = `¡Jaque mate en 1 con tu ${pieceLabel}!`;
    strategicReason = `Sigue la flecha verde para encerrar al rey enemigo y ganar la partida de inmediato.`;
  } else if (forked.length >= 2) {
    tacticalSummary = `Lanza un ataque doble con tu ${pieceLabel}`;
    strategicReason = `Desde esa casilla amenazas a la vez al ${SPANISH_PIECE_NAMES[forked[0].piece]} y al ${SPANISH_PIECE_NAMES[forked[1].piece]} rivales.`;
  } else if (hanging.length > 0 && detectHangingPieces(afterBest, turn).length < hanging.length) {
    tacticalSummary = `Salva a tu ${SPANISH_PIECE_NAMES[hanging[0].piece]} amenazado`;
    strategicReason = `Tu ${SPANISH_PIECE_NAMES[hanging[0].piece]} estaba sin defensa; la jugada señalada lo protege o lo retira a salvo.`;
  } else if (best.move.captured) {
    tacticalSummary = `Captura el ${SPANISH_PIECE_NAMES[best.move.captured]} rival con tu ${pieceLabel}`;
    strategicReason = `Aprovecha para capturar el ${SPANISH_PIECE_NAMES[best.move.captured]} sin protección o eliminar una pieza clave del rival.`;
  } else if (best.move.san === 'O-O' || best.move.san === 'O-O-O') {
    tacticalSummary = 'Protege a tu rey realizando el enroque';
    strategicReason = 'Es el momento ideal para resguardar a tu rey detrás de sus peones y activar tu torre.';
  } else if (CENTER_SQUARES.has(best.move.to)) {
    tacticalSummary = `Refuerza el centro con tu ${pieceLabel}`;
    strategicReason = `Llevar tu ${pieceLabel} al centro (como señala la flecha) te da más espacio y mejores diagonales o saltos.`;
  } else {
    strategicReason = `Colocar tu ${pieceLabel} en la casilla señalada mejora la coordinación de tus piezas y evita puntos débiles.`;
  }

  return {
    recommendedSan: best.move.san,
    recommendedUci: best.uci,
    from: best.move.from,
    to: best.move.to,
    evalCp: best.evalWhiteCp,
    tacticalSummary,
    strategicReason: strategicReason.trim(),
    threatsToWatch: threats,
    learningRule: deriveLearningRuleForMotifs(motifs, best.move),
    motifs,
  };
}

export function calculateMoveAccuracy(cpLoss: number): number {
  // Lichess-inspired smooth accuracy curve from centipawn loss
  const clamped = Math.max(0, Math.min(800, cpLoss));
  const acc = 103.1668 * Math.exp(-0.0042 * clamped) - 3.1668;
  return Math.max(5, Math.min(100, Math.round(acc)));
}

export function summarizeGameForMemory(params: {
  gameId: string;
  playerColor: PieceColor;
  opponentElo: number;
  eloBefore: number;
  result: 'win' | 'loss' | 'draw';
  termination: string;
  sanHistory: string[];
  playerMoveAnalyses: MoveAnalysis[];
}): CompactGameSummary {
  const { gameId, playerColor, opponentElo, eloBefore, result, termination, sanHistory, playerMoveAnalyses } = params;
  const opening = detectOpening(sanHistory);

  let brilliantOrGood = 0;
  let inaccuracies = 0;
  let mistakes = 0;
  let blunders = 0;

  const categoryTotals: Record<SkillCategory, { sum: number; count: number }> = {
    opening: { sum: 0, count: 0 },
    tactics: { sum: 0, count: 0 },
    kingSafety: { sum: 0, count: 0 },
    centerControl: { sum: 0, count: 0 },
    endgame: { sum: 0, count: 0 },
    blunderControl: { sum: 0, count: 0 },
  };

  let accSum = 0;
  for (const m of playerMoveAnalyses) {
    const moveAcc = calculateMoveAccuracy(m.cpLoss);
    accSum += moveAcc;

    if (m.quality === 'Brillante' || m.quality === 'Excelente' || m.quality === 'Buena') {
      brilliantOrGood++;
    } else if (m.quality === 'Imprecisión') {
      inaccuracies++;
    } else if (m.quality === 'Error') {
      mistakes++;
    } else {
      blunders++;
    }

    for (const motif of m.motifs) {
      categoryTotals[motif.category].sum += moveAcc;
      categoryTotals[motif.category].count += 1;
    }
    if (m.ply <= 14) {
      categoryTotals.opening.sum += moveAcc;
      categoryTotals.opening.count += 1;
    }
    categoryTotals.blunderControl.sum += moveAcc;
    categoryTotals.blunderControl.count += 1;
  }

  const accuracy = playerMoveAnalyses.length > 0 ? Math.round(accSum / playerMoveAnalyses.length) : 75;

  const categoryScores = {} as Record<SkillCategory, number>;
  (Object.keys(categoryTotals) as SkillCategory[]).forEach((cat) => {
    const entry = categoryTotals[cat];
    categoryScores[cat] = entry.count > 0 ? Math.round(entry.sum / entry.count) : accuracy;
  });

  // Top 3 mistakes (highest cpLoss) -> compact turning points only
  const learnedMistakes: CompactTurningPoint[] = [...playerMoveAnalyses]
    .filter((m) => m.cpLoss >= 80)
    .sort((a, b) => b.cpLoss - a.cpLoss)
    .slice(0, 3)
    .map((m) => ({
      ply: m.ply,
      playedSan: m.san,
      bestSan: m.bestMoveSan,
      quality: m.quality,
      fen: m.fenBefore,
      category: m.motifs[0]?.category ?? 'blunderControl',
      lesson: [m.detailedReason || m.summary, m.betterMoveReason].filter(Boolean).join(' '),
    }));

  // Top 2 strengths -> compact turning points only
  const learnedStrengths: CompactTurningPoint[] = [...playerMoveAnalyses]
    .filter((m) => m.quality === 'Brillante' || m.quality === 'Excelente')
    .sort((a, b) => a.cpLoss - b.cpLoss)
    .slice(0, 2)
    .map((m) => ({
      ply: m.ply,
      playedSan: m.san,
      bestSan: m.bestMoveSan,
      quality: m.quality,
      fen: m.fenBefore,
      category: m.motifs[0]?.category ?? 'tactics',
      lesson: m.motifs[0]?.detail || m.summary,
    }));

  // Adaptive ELO calculation with faster calibration for strong accuracy or decisive wins
  const expectedScore = 1 / (1 + Math.pow(10, (opponentElo - eloBefore) / 400));
  const actualScore = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const kFactor = actualScore === 1 && accuracy >= 78 ? 48 : 36;
  const accuracyBonus = accuracy >= 85 ? 12 : accuracy >= 78 ? 6 : accuracy <= 52 ? -8 : 0;
  const rawDelta = Math.round(kFactor * (actualScore - expectedScore) + accuracyBonus);
  const eloAfter = Math.max(350, Math.min(2100, eloBefore + rawDelta));

  return {
    gameId,
    playedAt: new Date().toISOString(),
    playerColor,
    opponentElo,
    result,
    termination,
    openingId: opening.openingId,
    openingName: opening.openingName,
    totalMoves: sanHistory.length,
    accuracy,
    eloBefore,
    eloAfter,
    counts: {
      brilliantOrGood,
      inaccuracies,
      mistakes,
      blunders,
    },
    learnedMistakes,
    learnedStrengths,
    categoryScores,
  };
}
