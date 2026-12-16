import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { PieceColor } from '../chess/types';

export const BOARD_SQUARE_SIZE = 1.0;
export const BOARD_BASE_HEIGHT = 0.24;
export const BOARD_SURFACE_Y = BOARD_BASE_HEIGHT;
export const CABINET_MARGIN = 0.62;

export type BoardFinishId = 'nogal-clasico' | 'torneo-esmeralda' | 'ebano-marmol';
export type CameraPresetId = 'juego' | 'aerea' | 'lateral';

export interface BoardFinishTheme {
  id: BoardFinishId;
  label: string;
  swatchLight: string;
  swatchDark: string;
  lightSquareA: string;
  lightSquareB: string;
  darkSquareA: string;
  darkSquareB: string;
  frameColorA: string;
  frameColorB: string;
  brassAccent: string;
  whitePieceBase: string;
  blackPieceBase: string;
  feltColor: string;
  backdropColor: string;
  tableColor: string;
  isStone: boolean;
}

export const BOARD_FINISHES: Record<BoardFinishId, BoardFinishTheme> = {
  'nogal-clasico': {
    id: 'nogal-clasico',
    label: 'Nogal Clásico',
    swatchLight: '#EAD7B7',
    swatchDark: '#6A4128',
    lightSquareA: '#EFE0C4',
    lightSquareB: '#DEC6A0',
    darkSquareA: '#6E4229',
    darkSquareB: '#512E1B',
    frameColorA: '#422616',
    frameColorB: '#2A160B',
    brassAccent: '#C9A45A',
    whitePieceBase: '#E2CCA5',
    blackPieceBase: '#2A1D16',
    feltColor: '#16422E',
    backdropColor: '#1B221E',
    tableColor: '#232A26',
    isStone: false,
  },
  'torneo-esmeralda': {
    id: 'torneo-esmeralda',
    label: 'Torneo Esmeralda',
    swatchLight: '#EDEAE0',
    swatchDark: '#2F6249',
    lightSquareA: '#F1EFE6',
    lightSquareB: '#E2DFD3',
    darkSquareA: '#2D6048',
    darkSquareB: '#1F4734',
    frameColorA: '#2E3A34',
    frameColorB: '#1B2420',
    brassAccent: '#D2B36C',
    whitePieceBase: '#E6DEC9',
    blackPieceBase: '#1F2622',
    feltColor: '#143827',
    backdropColor: '#171F1B',
    tableColor: '#1F2823',
    isStone: true,
  },
  'ebano-marmol': {
    id: 'ebano-marmol',
    label: 'Ébano & Mármol',
    swatchLight: '#EFECE6',
    swatchDark: '#26292E',
    lightSquareA: '#F4F1EB',
    lightSquareB: '#DDD8CE',
    darkSquareA: '#2A2E35',
    darkSquareB: '#1B1E24',
    frameColorA: '#1D2025',
    frameColorB: '#111317',
    brassAccent: '#D8BA75',
    whitePieceBase: '#EAE4D5',
    blackPieceBase: '#1B1D21',
    feltColor: '#1D3E2E',
    backdropColor: '#17191E',
    tableColor: '#202329',
    isStone: true,
  },
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export function isLightSquare(square: string): boolean {
  if (square.length !== 2) return true;
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankNum = Number(square[1]);
  if (fileIdx < 0 || !Number.isInteger(rankNum) || rankNum < 1 || rankNum > 8) return true;
  return (fileIdx + rankNum - 1) % 2 !== 0;
}

export function squareToWorldPosition(square: string): { x: number; z: number } {
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankNum = Number(square[1]);
  if (fileIdx < 0 || !Number.isInteger(rankNum) || rankNum < 1 || rankNum > 8) {
    return { x: 0, z: 0 };
  }
  return {
    x: (fileIdx - 3.5) * BOARD_SQUARE_SIZE,
    z: (4.5 - rankNum) * BOARD_SQUARE_SIZE,
  };
}

export function worldPositionToSquare(x: number, z: number): Square | null {
  const fileIdx = Math.floor(x / BOARD_SQUARE_SIZE + 4);
  const rankNum = Math.floor(4 - z / BOARD_SQUARE_SIZE + 1);
  if (fileIdx < 0 || fileIdx > 7 || rankNum < 1 || rankNum > 8) {
    return null;
  }
  return `${FILES[fileIdx]}${rankNum}` as Square;
}

export function getAllSquares(): Square[] {
  const squares: Square[] = [];
  for (let r = 8; r >= 1; r -= 1) {
    for (let f = 0; f < 8; f += 1) {
      squares.push(`${FILES[f]}${r}` as Square);
    }
  }
  return squares;
}

export interface BoardPieceEntry {
  square: Square;
  type: PieceSymbol;
  color: Color;
}

export function extractPiecesFromFen(fen: string): BoardPieceEntry[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    chess = new Chess();
  }
  const board = chess.board();
  const list: BoardPieceEntry[] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const cell = board[r][c];
      if (cell) {
        list.push({
          square: cell.square,
          type: cell.type,
          color: cell.color,
        });
      }
    }
  }
  return list;
}

export function getCameraPresetPose(
  preset: CameraPresetId,
  orientation: PieceColor
): { position: [number, number, number]; target: [number, number, number] } {
  const sign = orientation === 'w' ? 1 : -1;
  switch (preset) {
    case 'aerea':
      return {
        position: [0, 14.2, 3.0 * sign],
        target: [0, 0.1, 0.35 * sign],
      };
    case 'lateral':
      return {
        position: [9.6 * sign, 7.2, 6.8 * sign],
        target: [0, 0.25, 0.25 * sign],
      };
    case 'juego':
    default:
      return {
        position: [0, 9.8, 9.5 * sign],
        target: [0, 0.15, 0.55 * sign],
      };
  }
}

export interface WebGLProbeResult {
  supported: boolean;
  isSoftwareGl: boolean;
}

export function probeWebGLCapabilities(): WebGLProbeResult {
  if (typeof document === 'undefined') {
    return { supported: false, isSoftwareGl: false };
  }
  try {
    const canvas = document.createElement('canvas');
    const attrs: WebGLContextAttributes = {
      failIfMajorPerformanceCaveat: false,
      antialias: false,
    };
    const gl =
      (canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl', attrs) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl', attrs) as WebGLRenderingContext | null);

    if (!gl) {
      return { supported: false, isSoftwareGl: false };
    }

    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const isSoftwareGl = /SwiftShader|Software|llvmpipe|Mesa/i.test(String(rendererName));

    // Release temporary probe context cleanly so browser context slots are not wasted
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();

    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: false };
  }
}
