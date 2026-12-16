import { Chess, type Move, type PieceSymbol } from 'chess.js';
import { getAvailableCastles } from './castling';
import {
  analyzePlayerMove,
  detectHangingPieces,
  evaluateBoardWhiteCp,
  getAttackedEnemyTargets,
  rankMoves,
  type ScoredCandidate,
} from './engine';
import { detectOpening } from './openings';
import type { MoveArrow, MoveQuality, PieceColor, UserLearningProfile } from './types';

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CENTER_SQUARES = new Set(['e4', 'd4', 'e5', 'd5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

export interface CoachPositionGrounding {
  fen: string;
  turn: PieceColor;
  phase: 'Apertura' | 'Medio juego' | 'Final';
  openingName: string;
  materialSummary: string;
  kingSafetyStatus: string;
  bestMoveSan: string;
  bestMoveFrom: string;
  bestMoveTo: string;
  bestMovePlain: string;
  bestWhyConcrete: string;
  secondBestPlain?: string;
  opponentThreatPlain: string;
  playedMovePlain?: string;
  playedFlawPlain?: string;
  rememberRuleCandidate: string;
  playedArrow?: MoveArrow;
  recommendedArrow: MoveArrow;
  threatsToWatch: string[];
  stepByStepHints: string[];
  evalLabel: string;
  engineDigestForPrompt: string;
  /** Candidatos ordenados por preferencia del motor (incluye overrides de Stockfish). */
  candidates: ScoredCandidate[];
  /** Línea principal (PV) sugerida por el motor en UCI, si está disponible. */
  enginePvLine?: string[];
}

export interface DetailedCoachExplanation {
  source: 'stockfish' | 'engine' | 'local' | 'gemini';
  headline: string;
  explanation: string;
  playedComparison?: string;
  whyBestWorks: string;
  opponentThreat: string;
  stepByStepPlan: string[];
  rememberRule?: string;
  personalTip: string;
  grounding: {
    phase: 'Apertura' | 'Medio juego' | 'Final';
    openingName: string;
    materialSummary: string;
    recommendedArrow: MoveArrow;
    playedArrow?: MoveArrow;
    threatsToWatch: string[];
  };
}

export function sanitizeAlgebraicNotation(text: string): string {
  if (!text) return '';
  let out = text;

  // Replace castling tokens first
  out = out.replace(/(?<![A-Za-zÀ-ÿ])O-O-O(?![A-Za-zÀ-ÿ])/g, 'el enroque largo');
  out = out.replace(/(?<![A-Za-zÀ-ÿ])O-O(?![A-Za-zÀ-ÿ])/g, 'el enroque corto');

  // Replace English/Spanish piece+square algebraic moves (e.g. Ng5, Cf3, Bxf7+, Qxd5#, Rd1)
  out = out.replace(
    /(?<![A-Za-zÀ-ÿ])([KQRBNCTD])([a-h]?[1-8]?)(x?)([a-h][1-8])(=[QRBNDT])?([+#])?(?![A-Za-zÀ-ÿ])/g,
    (_match, pieceChar: string, _disambig: string, captureChar: string) => {
      const map: Record<string, string> = {
        K: 'rey',
        Q: 'dama',
        D: 'dama',
        R: 'torre',
        T: 'torre',
        B: 'alfil',
        N: 'caballo',
        C: 'caballo',
      };
      const pieceName = map[pieceChar] || 'pieza';
      return captureChar ? `la captura con tu ${pieceName}` : `ese movimiento de ${pieceName}`;
    }
  );

  // Replace pawn captures like exd5, gxf3+
  out = out.replace(
    /(?<![A-Za-zÀ-ÿ])([a-h])x([a-h][1-8])(=[QRBNDT])?([+#])?(?![A-Za-zÀ-ÿ])/g,
    'la captura con tu peón'
  );

  // Replace standalone square-like move citations preceded by move numbers (e.g. "1. e4", "2... d5")
  out = out.replace(/\b\d+\.{1,3}\s*[a-h][1-8][+#]?\b/g, 'la jugada inicial de peón');

  // Clean double spaces
  return out.replace(/\s{2,}/g, ' ').trim();
}

function describeSquareZone(square: string, color: PieceColor): string {
  if (CENTER_SQUARES.has(square)) return 'el centro del tablero';
  const file = square[0];
  const rank = Number(square[1]);
  if (EXTENDED_CENTER.has(square)) {
    if (file === 'f' || file === 'e') return 'el flanco de rey cerca del centro';
    if (file === 'c' || file === 'd') return 'el flanco de dama cerca del centro';
    return 'las casillas próximas al centro';
  }
  if (file === 'a' || file === 'h') return 'el borde lateral del tablero';
  if ((color === 'w' && rank >= 6) || (color === 'b' && rank <= 3)) {
    return 'campo rival';
  }
  if (file === 'f' || file === 'g' || file === 'h') return 'el flanco de rey';
  if (file === 'a' || file === 'b' || file === 'c') return 'el flanco de dama';
  return 'una casilla más activa';
}

export function describeMovePlainSpanish(
  _chess: Chess,
  move: Move,
  perspective: 'player' | 'opponent' = 'player'
): string {
  const poss = perspective === 'player' ? 'tu' : 'su';
  const possKing = perspective === 'player' ? 'tu rey' : 'su rey';
  const targetOwner = perspective === 'player' ? 'rival' : 'tuyo';

  if (move.san === 'O-O') {
    return `realizar el enroque corto para poner a salvo a ${possKing} y activar la torre`;
  }
  if (move.san === 'O-O-O') {
    return `realizar el enroque largo para resguardar a ${possKing} y conectar las torres`;
  }

  const piece = PIECE_NAMES[move.piece];
  const zone = describeSquareZone(move.to, move.color);

  if (move.captured) {
    const capPiece = PIECE_NAMES[move.captured];
    if (move.san.includes('+')) {
      return `capturar el ${capPiece} ${targetOwner} con ${poss} ${piece} dando jaque`;
    }
    return `capturar el ${capPiece} ${targetOwner} con ${poss} ${piece}`;
  }

  if (move.san.includes('#')) {
    return `rematar la partida dando jaque mate con ${poss} ${piece}`;
  }
  if (move.san.includes('+')) {
    return `dar jaque con ${poss} ${piece} hacia ${zone} para ganar iniciativa`;
  }
  if (move.promotion) {
    return `coronar ${poss} peón avanzando hasta el final para transformarlo en ${PIECE_NAMES[move.promotion]}`;
  }
  if (move.piece === 'n' && (move.to[0] === 'a' || move.to[0] === 'h')) {
    return `llevar ${poss} caballo al borde lateral (donde pierde movilidad)`;
  }
  if (move.piece === 'p') {
    return CENTER_SQUARES.has(move.to)
      ? `avanzar un peón para disputar el centro del tablero`
      : `avanzar un peón hacia ${zone} para ganar espacio o abrir líneas`;
  }
  if (move.piece === 'n' || move.piece === 'b') {
    return `desarrollar ${poss} ${piece} hacia ${zone} para darle más actividad`;
  }
  if (move.piece === 'r') {
    return `colocar ${poss} torre en ${zone} buscando columnas abiertas`;
  }
  if (move.piece === 'q') {
    return `mover ${poss} dama hacia ${zone} coordinando ataque y defensa`;
  }
  return `mover ${possKing} hacia ${zone} buscando mayor seguridad`;
}

function computeMaterialSummary(chess: Chess, perspective: PieceColor): string {
  const board = chess.board();
  let whiteMat = 0;
  let blackMat = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      if (sq.color === 'w') whiteMat += PIECE_VALUES[sq.type];
      else blackMat += PIECE_VALUES[sq.type];
    }
  }
  const diff = perspective === 'w' ? whiteMat - blackMat : blackMat - whiteMat;
  if (diff === 0) return 'Material igualado';
  if (diff > 0) return `Ventaja material de +${diff} ${diff === 1 ? 'punto' : 'puntos'} a tu favor`;
  const absDiff = Math.abs(diff);
  return `Desventaja material de -${absDiff} ${absDiff === 1 ? 'punto' : 'puntos'}`;
}

function detectPhase(chess: Chess, sanHistory: string[]): 'Apertura' | 'Medio juego' | 'Final' {
  const pieces = chess.board().flat().filter(Boolean).length;
  if (pieces <= 12) return 'Final';
  if (sanHistory.length <= 14 && pieces >= 24) return 'Apertura';
  return 'Medio juego';
}

function deriveBestMoveConcreteReason(
  chess: Chess,
  best: { move: Move },
  turn: PieceColor,
  ownHanging: { square: string; piece: PieceSymbol }[],
  oppHanging: { square: string; piece: PieceSymbol }[],
  secondBestPlain?: string
): { whyConcrete: string; rememberRule: string } {
  const afterBest = new Chess(chess.fen());
  afterBest.move(best.move);

  const pieceLabel = PIECE_NAMES[best.move.piece];
  const hangingAfterBest = detectHangingPieces(afterBest, turn);
  const forked = getAttackedEnemyTargets(afterBest, best.move.to, turn).filter(
    (t) => t.piece === 'k' || !t.defended || t.value > PIECE_VALUES[best.move.piece]
  );

  let whyConcrete = '';
  let rememberRule = 'Comprueba siempre qué piezas quedan sin defensa y qué amenazas tiene el rival antes de mover.';

  if (afterBest.isCheckmate()) {
    whyConcrete = `Esta jugada con tu ${pieceLabel} cierra todas las casillas de escape del rey enemigo y consigue jaque mate inmediato.`;
    rememberRule = 'Cuando el rey rival esté encerrado o en la última fila, busca primero jugadas de jaque forzado.';
  } else if (forked.length >= 2) {
    whyConcrete = `Al llegar a esa casilla, tu ${pieceLabel} lanza un ataque doble simultáneo sobre el ${PIECE_NAMES[forked[0].piece]} y el ${PIECE_NAMES[forked[1].piece]} rivales.`;
    rememberRule = 'Busca casillas desde donde una sola pieza ataque dos objetivos rivales a la vez.';
  } else if (ownHanging.length > 0 && hangingAfterBest.length < ownHanging.length) {
    whyConcrete = `Tu ${PIECE_NAMES[ownHanging[0].piece]} estaba sin defensa; con esta jugada lo salvas o lo proteges a tiempo mientras mantienes la coordinación.`;
    rememberRule = 'Antes de lanzar cualquier ataque, asegúrate de que ninguna pieza propia quede sin protección.';
  } else if (best.move.captured) {
    const capTarget = oppHanging.find((h) => h.square === best.move.to);
    whyConcrete = capTarget
      ? `El rival dejó su ${PIECE_NAMES[best.move.captured]} sin defensa y capturarlo con tu ${pieceLabel} suma ventaja limpia de material.`
      : `Capturar el ${PIECE_NAMES[best.move.captured]} enemigo simplifica la posición a tu favor y debilita la estructura rival.`;
    rememberRule = 'Revisa en cada turno si el rival dejó alguna pieza sin defensa que puedas capturar gratis.';
  } else if (best.move.san === 'O-O' || best.move.san === 'O-O-O') {
    whyConcrete = 'Poner a salvo a tu rey con el enroque evita ataques por el centro y conecta tus torres para jugar con más seguridad.';
    rememberRule = 'Enroca pronto antes de abrir líneas en el centro o lanzar ataques con la dama.';
  } else if (afterBest.inCheck()) {
    whyConcrete = `Dar jaque con tu ${pieceLabel} obliga al rival a defender a su rey y te permite ganar un tiempo valioso de ataque.`;
    rememberRule = 'Los jaques útiles obligan a responder al rival y pueden abrir tácticas decisivas.';
  } else if (CENTER_SQUARES.has(best.move.to)) {
    whyConcrete = `Colocar tu ${pieceLabel} en el centro le da el máximo alcance posible hacia ambos flancos y frena la expansión rival.`;
    rememberRule = 'Las piezas situadas cerca del centro controlan muchas más casillas que en los bordes.';
  } else {
    whyConcrete = `Esta jugada activa tu ${pieceLabel}, mejora la coordinación entre tus piezas y evita dejar debilidades en tu campo.`;
  }

  if (secondBestPlain) {
    whyConcrete += ` Como alternativa sólida también podías considerar ${secondBestPlain}.`;
  }

  return { whyConcrete, rememberRule };
}

/** Línea principal sugerida por un motor externo (Stockfish) para enriquecer el análisis. */
export interface ExternalEngineGrounding {
  bestMoveUci: string;
  evalWhiteCp: number;
  /** PV en UCI (mejor línea calculada por el motor) */
  pvUci?: string[];
  /** Alias legible de la línea principal en UCI */
  pvLine?: string[];
  /** Jugadas alternativas en UCI ordenadas por preferencia del motor */
  alternativeUcis?: string[];
}

function uciFromMove(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

/**
 * Deriva un grounding de motor a partir del buscador táctico local (rankMoves),
 * de modo que buildEngineDeepExplanation ejecute siempre un análisis profundo
 * cuando no se le proporciona un grounding externo (por ejemplo, de Stockfish).
 */
function buildLocalEngineOverride(fen: string): ExternalEngineGrounding | undefined {
  try {
    const candidates = rankMoves(fen, 2, 1600);
    if (candidates.length === 0) return undefined;
    const best = candidates[0];
    return {
      bestMoveUci: best.uci,
      evalWhiteCp: best.evalSideCp,
      pvUci: [best.uci],
      pvLine: [best.uci],
      alternativeUcis: candidates.slice(1, 3).map((c) => c.uci),
    };
  } catch {
    return undefined;
  }
}

/**
 * Reordena los candidatos locales priorizando la mejor jugada y alternativas
 * reportadas por Stockfish, conservando metadatos legales de chess.js.
 */
function applyEngineOverride<T extends { move: Move; uci: string; evalSideCp: number }>(
  candidates: T[],
  override: ExternalEngineGrounding
): T[] {
  if (candidates.length === 0) return candidates;
  const sideFactor = candidates[0].move.color === 'w' ? 1 : -1;
  const index = new Map(candidates.map((c, idx) => [uciFromMove(c.move), idx]));
  const ordered: T[] = [];
  const pushUci = (uci: string | undefined, evalWhiteCp?: number) => {
    if (!uci) return;
    const idx = index.get(uci.toLowerCase());
    if (idx === undefined || ordered.includes(candidates[idx])) return;
    const candidate = candidates[idx];
    if (evalWhiteCp !== undefined) {
      ordered.push({ ...candidate, evalWhiteCp, evalSideCp: evalWhiteCp * sideFactor });
    } else {
      ordered.push(candidate);
    }
  };
  pushUci(override.bestMoveUci, override.evalWhiteCp);
  for (const alt of override.alternativeUcis ?? []) pushUci(alt);
  for (const c of candidates) {
    if (!ordered.includes(c)) ordered.push(c);
  }
  return ordered;
}

export function buildPositionCoachContext(params: {
  fen: string;
  playedUci?: string;
  playedSan?: string;
  playedQuality?: MoveQuality | string;
  sanHistory?: string[];
  playerColor?: PieceColor;
  engineOverride?: ExternalEngineGrounding;
}): CoachPositionGrounding {
  const chess = new Chess(params.fen);
  const turn = chess.turn();
  const perspective = params.playerColor ?? turn;
  const opp: PieceColor = turn === 'w' ? 'b' : 'w';
  const sanHistory = params.sanHistory ?? [];
  const opening = detectOpening(sanHistory);
  const phase = detectPhase(chess, sanHistory);
  const materialSummary = computeMaterialSummary(chess, perspective);

  let candidates = rankMoves(params.fen, 2, 1600);
  if (params.engineOverride?.bestMoveUci) {
    candidates = applyEngineOverride(candidates, params.engineOverride);
  }
  const best = candidates[0];
  const second = candidates[1];

  const bestMoveSan = best?.move.san ?? '';
  const bestMoveFrom = best?.move.from ?? 'e2';
  const bestMoveTo = best?.move.to ?? 'e4';
  const bestMovePlain = best
    ? describeMovePlainSpanish(chess, best.move, 'player')
    : 'mantener tus piezas protegidas y coordinadas';

  const rawSecondBest =
    second && best && Math.abs(best.evalSideCp - second.evalSideCp) <= 65
      ? describeMovePlainSpanish(chess, second.move, 'player')
      : undefined;
  const secondBestPlain = rawSecondBest && rawSecondBest !== bestMovePlain ? rawSecondBest : undefined;

  let opponentThreatPlain = 'El rival buscará mejorar la posición de sus piezas hacia el centro.';
  const threatsToWatch: string[] = [];

  if (chess.inCheck()) {
    threatsToWatch.push('Tu rey está en jaque en este momento y debes resolverlo de inmediato.');
  }

  const ownHanging = detectHangingPieces(chess, turn);
  for (const h of ownHanging.slice(0, 2)) {
    threatsToWatch.push(
      `Tu ${PIECE_NAMES[h.piece]} está siendo atacado sin ninguna pieza que lo proteja.`
    );
  }

  const oppHanging = detectHangingPieces(chess, opp);
  for (const h of oppHanging.slice(0, 1)) {
    threatsToWatch.push(
      `El rival dejó su ${PIECE_NAMES[h.piece]} sin defensa, lo que abre una oportunidad táctica.`
    );
  }

  const castles = getAvailableCastles(params.fen, true, turn);
  let kingSafetyStatus = 'Tu rey mantiene una posición estable.';
  if (chess.inCheck()) {
    kingSafetyStatus = 'Tu rey está bajo ataque directo (jaque).';
  } else if (castles.length > 0) {
    kingSafetyStatus = 'Tu rey aún sigue en el centro y ya tienes el enroque disponible.';
  } else if (phase === 'Apertura') {
    kingSafetyStatus = 'Conviene preparar el enroque en cuanto despejes las piezas entre el rey y la torre.';
  }

  const bestDetails = best
    ? deriveBestMoveConcreteReason(chess, best, turn, ownHanging, oppHanging, secondBestPlain)
    : {
        whyConcrete: 'Mantiene tus piezas protegidas y coordinadas.',
        rememberRule: 'Comprueba siempre qué piezas quedan sin defensa antes de mover.',
      };

  // Simulate opponent's strongest reply after best move
  let opponentReplyAfterBestPlain = '';
  let followUpPlain = '';
  if (best) {
    const afterBest = new Chess(params.fen);
    afterBest.move(best.move);
    if (!afterBest.isGameOver()) {
      const oppReplies = rankMoves(afterBest.fen(), 1, 700);
      if (oppReplies[0]) {
        const oppMove = oppReplies[0].move;
        opponentReplyAfterBestPlain = describeMovePlainSpanish(afterBest, oppMove, 'opponent');
        if (oppMove.captured) {
          opponentThreatPlain = `El rival intenta capturar tu ${PIECE_NAMES[oppMove.captured]} con su ${PIECE_NAMES[oppMove.piece]}.`;
        } else if (oppMove.san.includes('+')) {
          opponentThreatPlain = `El rival busca activar su ${PIECE_NAMES[oppMove.piece]} con jaque sobre tu rey.`;
        } else {
          opponentThreatPlain = `El rival intentará ${opponentReplyAfterBestPlain}.`;
        }

        const afterReply = new Chess(afterBest.fen());
        afterReply.move(oppMove);
        if (!afterReply.isGameOver()) {
          const followUps = rankMoves(afterReply.fen(), 1, 600);
          if (followUps[0]) {
            followUpPlain = describeMovePlainSpanish(afterReply, followUps[0].move, 'player');
          }
        }
      }
    }
  }

  // Analyze played move if provided (and detect concrete flaw & real threat allowed)
  let playedMovePlain: string | undefined;
  let playedFlawPlain: string | undefined;
  let rememberRuleCandidate = bestDetails.rememberRule;
  let playedArrow: MoveArrow | undefined;
  if (params.playedUci && params.playedUci.length >= 4) {
    const from = params.playedUci.slice(0, 2);
    const to = params.playedUci.slice(2, 4);
    const promotion = params.playedUci.length > 4 ? params.playedUci.slice(4, 5) : undefined;
    const temp = new Chess(params.fen);
    try {
      const played = temp.move({ from, to, promotion });
      if (played) {
        playedMovePlain = describeMovePlainSpanish(chess, played);
        const moveEval = analyzePlayerMove(params.fen, { from, to, promotion }, Math.max(1, sanHistory.length));
        if (moveEval) {
          playedFlawPlain = moveEval.detailedReason;
          if (moveEval.learningRule) {
            rememberRuleCandidate = moveEval.learningRule;
          }
          if (moveEval.opponentThreat) {
            opponentThreatPlain = moveEval.opponentThreat;
          }
        }
        if (best && `${played.from}${played.to}` !== `${bestMoveFrom}${bestMoveTo}`) {
          playedArrow = {
            from: played.from,
            to: played.to,
            kind: 'threat',
          };
        }
      }
    } catch {
      // Ignore if playedUci does not belong to this FEN
    }
  }

  const evalCp = best ? best.evalWhiteCp : evaluateBoardWhiteCp(chess);
  const pawns = evalCp / 100;
  const evalLabel =
    Math.abs(evalCp) > 50000
      ? evalCp > 0
        ? '+Mate'
        : '-Mate'
      : pawns >= 0
        ? `+${pawns.toFixed(1)}`
        : pawns.toFixed(1);

  const stepByStepHints: string[] = [
    best
      ? best.move.captured
        ? `Aprovecha la captura marcada con la flecha verde en el tablero para ganar ventaja.`
        : `Sigue la flecha verde en el tablero para ${bestMovePlain}.`
      : 'Mantén tus piezas defendidas y evita movimientos precipitados.',
    opponentReplyAfterBestPlain
      ? `Anticipa la respuesta del rival: buscará ${opponentReplyAfterBestPlain}.`
      : 'Revisa antes de mover que ninguna pieza quede sin defensa.',
    followUpPlain && followUpPlain !== bestMovePlain
      ? `Después de ese intercambio, prepara ${followUpPlain}.`
      : phase === 'Apertura'
        ? 'Completa la salida de tus caballos y alfiles y busca el enroque antes de lanzar ataques con la dama.'
        : 'Mantén tus piezas coordinadas y protege la seguridad de tu rey.',
  ];

  const engineDigestForPrompt = [
    `Fase: ${phase} | Apertura: ${opening.openingName} | Balance: ${materialSummary}`,
    `Seguridad del rey: ${kingSafetyStatus}`,
    playedMovePlain
      ? `Jugada realizada por el alumno: ${playedMovePlain} (Valoración: ${params.playedQuality ?? 'Evaluada'})`
      : 'El alumno está evaluando qué hacer en la posición actual.',
    playedFlawPlain ? `Diagnóstico táctico exacto de la jugada realizada: ${playedFlawPlain}` : null,
    `Mejor idea del motor (en español sencillo): ${bestMovePlain}`,
    `Por qué funciona la mejor jugada: ${bestDetails.whyConcrete}`,
    secondBestPlain ? `Alternativa sólida: ${secondBestPlain}` : null,
    `Amenaza o plan probable del rival: ${opponentThreatPlain}`,
    threatsToWatch.length > 0 ? `Alertas tácticas: ${threatsToWatch.join(' ')}` : null,
    `Regla práctica sugerida: ${rememberRuleCandidate}`,
    `Continuación sugerida: ${stepByStepHints.join(' -> ')}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    fen: params.fen,
    turn,
    phase,
    openingName: opening.openingName,
    materialSummary,
    kingSafetyStatus,
    bestMoveSan,
    bestMoveFrom,
    bestMoveTo,
    bestMovePlain,
    bestWhyConcrete: bestDetails.whyConcrete,
    secondBestPlain,
    opponentThreatPlain,
    playedMovePlain,
    playedFlawPlain,
    rememberRuleCandidate,
    playedArrow,
    recommendedArrow: {
      from: bestMoveFrom,
      to: bestMoveTo,
      kind: 'recommended',
    },
    threatsToWatch,
    stepByStepHints,
    evalLabel,
    engineDigestForPrompt,
    candidates,
    enginePvLine: params.engineOverride?.pvLine,
  };
}

function describeHeadlinePhrase(chess: Chess, move: Move): string {
  if (move.san === 'O-O') return 'proteger al rey con el enroque corto';
  if (move.san === 'O-O-O') return 'proteger al rey con el enroque largo';
  const piece = PIECE_NAMES[move.piece];
  if (move.captured) return `capturar el ${PIECE_NAMES[move.captured]} con tu ${piece}`;
  if (move.san.includes('#')) return `dar jaque mate con tu ${piece}`;
  if (move.san.includes('+')) return `dar jaque activo con tu ${piece}`;
  if (CENTER_SQUARES.has(move.to)) return `dominar el centro con tu ${piece}`;
  if (move.piece === 'n' || move.piece === 'b') return `desarrollar tu ${piece} hacia el centro`;
  if (move.piece === 'p') return 'ganar espacio con tu peón';
  if (move.piece === 'r') return 'activar tu torre';
  if (move.piece === 'q') return 'coordinar mejor tu dama';
  return `resguardar a tu ${PIECE_NAMES[chess.turn() === 'w' ? 'k' : 'k']}`;
}

export function buildEngineDeepExplanation(params: {
  fen: string;
  playedUci?: string;
  playedSan?: string;
  playedQuality?: MoveQuality | string;
  sanHistory?: string[];
  playerColor?: PieceColor;
  profile: UserLearningProfile;
  /** Contexto ya calculado (por ejemplo, enriquecido con Stockfish desde el servidor). */
  grounding?: CoachPositionGrounding;
  /** Nombre del motor usado para encabezar la explicación didáctica. */
  engineName?: string;
}): DetailedCoachExplanation {
  // Si no se recibió un grounding ya calculado, se construye ejecutando el motor
  // de análisis profundo (local) sobre la posición: por eso el resultado se reporta
  // como 'engine'. Un grounding externo sin línea del motor (p. ej. fallback puro)
  // sigue reportándose como 'local'.
  const g = params.grounding ?? buildPositionCoachContext({ ...params, engineOverride: buildLocalEngineOverride(params.fen) });
  const topWeakness = params.profile.recurringWeaknesses[0];
  // Usa el candidato ya ordenado del grounding (incluye overrides de Stockfish)
  // para que el titular coincida con la mejor jugada reportada.
  const bestCandidate = g.candidates[0] ?? rankMoves(params.fen, 2, 1600)[0];
  const shortBestPhrase = bestCandidate
    ? describeHeadlinePhrase(new Chess(params.fen), bestCandidate.move)
    : 'coordinar mejor tus piezas';
  const engineName = params.engineName ?? (g.enginePvLine && g.enginePvLine.length > 0 ? 'Stockfish' : 'el motor local');

  // El motor de análisis profundo (local o Stockfish) se reporta como 'engine';
  // solo el fallback puramente heurístico sin grounding de motor es 'local'.
  const usesEngineGrounding = Boolean(g.enginePvLine && g.enginePvLine.length > 0) || engineName !== 'el motor local';

  const headline = g.playedMovePlain
    ? g.playedArrow
      ? `Mejor alternativa: ${shortBestPhrase}`
      : `Buena elección: ${shortBestPhrase}`
    : `Plan recomendado: ${shortBestPhrase}`;

  const explanation = g.playedMovePlain
    ? g.playedArrow
      ? `En esta posición de ${g.phase.toLowerCase()} elegiste ${g.playedMovePlain} (flecha roja), pero la jugada más fuerte apunta a ${g.bestMovePlain} (flecha verde). ${g.kingSafetyStatus}`
      : `En esta posición de ${g.phase.toLowerCase()} elegiste ${g.playedMovePlain}, que coincide con la idea principal del motor. ${g.kingSafetyStatus}`
    : `En esta posición de ${g.phase.toLowerCase()} (${g.materialSummary.toLowerCase()}), la mejor idea es ${g.bestMovePlain}. ${g.kingSafetyStatus}`;

  const playedComparison = g.playedMovePlain
    ? g.playedFlawPlain ||
      (g.playedArrow
        ? `Al optar por ${g.playedMovePlain}, dejas escapar la mejora directa que ofrece la flecha verde.`
        : `Tu jugada (${g.playedMovePlain}) mantiene el plan correcto y coordina bien tus piezas.`)
    : undefined;

  const whyBestWorks =
    g.threatsToWatch.length > 0 && !g.bestWhyConcrete.toLowerCase().includes(g.threatsToWatch[0].toLowerCase().slice(0, 18))
      ? `${g.bestWhyConcrete} Recuerda también: ${g.threatsToWatch[0]}`
      : g.bestWhyConcrete;

  const personalTip = topWeakness
    ? `Para tu perfil (${params.profile.currentElo} ELO): vigila especialmente "${topWeakness.label.toLowerCase()}". ${topWeakness.exampleLesson}`
    : `Para tu nivel (${params.profile.currentElo} ELO): comprueba siempre qué pieza amenaza el rival antes de soltar tu jugada.`;

  return {
    source: usesEngineGrounding ? 'engine' : 'local',
    headline: sanitizeAlgebraicNotation(headline),
    explanation: sanitizeAlgebraicNotation(explanation),
    playedComparison: playedComparison ? sanitizeAlgebraicNotation(playedComparison) : undefined,
    whyBestWorks: sanitizeAlgebraicNotation(whyBestWorks),
    opponentThreat: sanitizeAlgebraicNotation(g.opponentThreatPlain),
    stepByStepPlan: g.stepByStepHints.map(sanitizeAlgebraicNotation),
    rememberRule: sanitizeAlgebraicNotation(g.rememberRuleCandidate),
    personalTip: sanitizeAlgebraicNotation(personalTip),
    grounding: {
      phase: g.phase,
      openingName: g.openingName,
      materialSummary: g.materialSummary,
      recommendedArrow: g.recommendedArrow,
      playedArrow: g.playedArrow,
      threatsToWatch: g.threatsToWatch.map(sanitizeAlgebraicNotation),
    },
  };
}
