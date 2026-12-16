import { Chess } from 'chess.js';
import {
  analyzePlayerMove,
  chooseAdaptiveMove,
  getCoachHint,
  summarizeGameForMemory,
  type AdaptiveMoveOptions,
} from '../../src/chess/engine';
import type { ExternalEngineGrounding } from '../../src/chess/coachContext';
import {
  buildPositionCoachContext,
  buildEngineDeepExplanation,
  type DetailedCoachExplanation,
} from '../../src/chess/coachContext';
import type {
  CoachHint,
  CompactGameSummary,
  MoveAnalysis,
  PieceColor,
  UserLearningProfile,
} from '../../src/chess/types';
import type { StockfishService } from './stockfishService';

export interface AiMoveResponse {
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  fenAfter: string;
  evalWhiteCp: number;
  engine: 'stockfish' | 'local';
}

/** Mapeo ELO objetivo -> parámetros de fuerza de Stockfish (Skill Level + profundidad). */
export function stockfishSettingsForElo(targetElo: number): { skillLevel: number; depth: number } {
  const elo = Math.max(300, Math.min(2500, targetElo));
  if (elo < 600) return { skillLevel: 1, depth: 8 };
  if (elo < 800) return { skillLevel: 3, depth: 9 };
  if (elo < 1000) return { skillLevel: 5, depth: 10 };
  if (elo < 1200) return { skillLevel: 7, depth: 11 };
  if (elo < 1400) return { skillLevel: 9, depth: 12 };
  if (elo < 1600) return { skillLevel: 12, depth: 13 };
  if (elo < 1800) return { skillLevel: 15, depth: 14 };
  if (elo < 2000) return { skillLevel: 18, depth: 15 };
  return { skillLevel: 20, depth: 17 };
}

function uciToMoveInput(uci: string): { from: string; to: string; promotion?: string } | null {
  if (uci.length < 4) return null;
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci.slice(4, 5) : undefined,
  };
}

export class ChessService {
  constructor(private readonly stockfish: StockfishService) {}

  /**
   * Calcula la jugada del rival. Usa Stockfish como motor principal y degrada al
   * motor negamax local (adaptativo por personalidad/ELO) si no está disponible.
   */
  public async computeAiMove(
    fen: string,
    targetElo: number,
    options: AdaptiveMoveOptions = {}
  ): Promise<AiMoveResponse> {
    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      throw new Error('La partida ya ha terminado.');
    }
    const clampedElo = Math.max(350, Math.min(2200, Math.round(targetElo || 600)));

    if (this.stockfish.available) {
      try {
        const settings = stockfishSettingsForElo(clampedElo);
        const sf = await this.stockfish.best(fen, settings);
        const moveInput = uciToMoveInput(sf.bestMoveUci);
        if (moveInput) {
          const move = chess.move(moveInput);
          return {
            san: move.san,
            uci: `${move.from}${move.to}${move.promotion ?? ''}`,
            from: move.from,
            to: move.to,
            promotion: move.promotion,
            fenAfter: chess.fen(),
            evalWhiteCp: sf.evalWhiteCp,
            engine: 'stockfish',
          };
        }
      } catch {
        // Fallback silencioso al motor local si Stockfish falla o agota el tiempo.
      }
    }

    const choice = chooseAdaptiveMove(fen, clampedElo, Math.random, options);
    if (!choice) {
      throw new Error('No hay movimientos legales disponibles.');
    }
    chess.move(choice.move);
    return {
      san: choice.move.san,
      uci: choice.uci,
      from: choice.move.from,
      to: choice.move.to,
      promotion: choice.move.promotion,
      fenAfter: chess.fen(),
      evalWhiteCp: choice.evalWhiteCp,
      engine: 'local',
    };
  }

  public computeHint(fen: string): CoachHint {
    const hint = getCoachHint(fen);
    if (!hint) {
      throw new Error('No se pudo calcular una recomendación para esta posición.');
    }
    return hint;
  }

  public analyzeSingleMove(fenBefore: string, moveUci: string, ply: number): MoveAnalysis {
    const from = moveUci.slice(0, 2);
    const to = moveUci.slice(2, 4);
    const promotion = moveUci.length > 4 ? moveUci.slice(4, 5) : undefined;
    const result = analyzePlayerMove(fenBefore, { from, to, promotion }, ply);
    if (!result) {
      throw new Error('Jugada inválida para el análisis táctico.');
    }
    return result;
  }

  /**
   * Análisis profundo de posición con explicación didáctica. Cuando Stockfish está
   * disponible, sus líneas principales (MultiPV) enriquecen el contexto del motor
   * antes de generar la explicación; si no, se usa el ranking del motor local.
   */
  public async buildDeepPositionAnalysis(params: {
    fen: string;
    playedUci?: string;
    playedSan?: string;
    playedQuality?: string;
    sanHistory?: string[];
    playerColor?: PieceColor;
    profile: UserLearningProfile;
  }): Promise<DetailedCoachExplanation> {
    // Enriquece el análisis con Stockfish cuando está disponible: su mejor jugada,
    // alternativas (MultiPV) y línea principal guían la explicación didáctica.
    let engineOverride: ExternalEngineGrounding | undefined;
    let engineName = 'el motor local';
    if (this.stockfish.available) {
      try {
        const sf = await this.stockfish.best(params.fen, { depth: 16 });
        engineOverride = {
          bestMoveUci: sf.bestMoveUci,
          evalWhiteCp: sf.evalWhiteCp,
          pvUci: sf.lines[0]?.pvUci,
          pvLine: sf.lines[0]?.pvUci,
          alternativeUcis: sf.lines.slice(1).map((l) => l.pvUci[0]).filter(Boolean),
        };
        engineName = 'Stockfish';
      } catch {
        engineOverride = undefined;
      }
    }

    const grounding = buildPositionCoachContext({
      fen: params.fen,
      playedUci: params.playedUci,
      playedSan: params.playedSan,
      playedQuality: params.playedQuality,
      sanHistory: params.sanHistory,
      playerColor: params.playerColor,
      engineOverride,
    });

    return buildEngineDeepExplanation({ ...params, grounding, engineName });
  }

  public buildCompactSummary(params: {
    gameId: string;
    playerColor: PieceColor;
    opponentElo: number;
    eloBefore: number;
    result: 'win' | 'loss' | 'draw';
    termination: string;
    sanHistory: string[];
    playerMoveAnalyses: MoveAnalysis[];
  }): CompactGameSummary {
    return summarizeGameForMemory(params);
  }
}
