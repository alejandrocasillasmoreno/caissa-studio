import { Chess } from 'chess.js';
import {
  buildEngineDeepExplanation,
  type DetailedCoachExplanation,
} from '../../src/chess/coachContext';
import {
  analyzePlayerMove,
  chooseAdaptiveMove,
  getCoachHint,
  summarizeGameForMemory,
  type AdaptiveMoveOptions,
} from '../../src/chess/engine';
import type {
  CoachHint,
  CompactGameSummary,
  MoveAnalysis,
  PieceColor,
  UserLearningProfile,
} from '../../src/chess/types';

export class ChessService {
  public computeAiMove(
    fen: string,
    targetElo: number,
    options: AdaptiveMoveOptions = {}
  ): {
    san: string;
    uci: string;
    from: string;
    to: string;
    promotion?: string;
    fenAfter: string;
    evalWhiteCp: number;
  } {
    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      throw new Error('La partida ya ha terminado.');
    }
    const clampedElo = Math.max(350, Math.min(2200, Math.round(targetElo || 600)));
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

  public buildDeepPositionAnalysis(params: {
    fen: string;
    playedUci?: string;
    playedSan?: string;
    playedQuality?: string;
    sanHistory?: string[];
    playerColor?: PieceColor;
    profile: UserLearningProfile;
  }): DetailedCoachExplanation {
    return buildEngineDeepExplanation(params);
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
