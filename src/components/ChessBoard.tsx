import React, { useEffect, useMemo, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { Shield } from 'lucide-react';
import { getAvailableCastles, resolveCastlingMove, type CastleOption } from '../chess/castling';
import type { RadarSquareAlert } from '../chess/boardRadar';
import type { MoveArrow, PieceColor } from '../chess/types';
import { BOARD_FINISHES, type BoardFinishId } from '../three/boardHelpers';
import { ChessPieceSvg } from './ChessPieces';

interface QuickCastleBarProps {
  castles: CastleOption[];
  onCastle: (from: Square, to: Square) => void;
}

export const QuickCastleBar: React.FC<QuickCastleBarProps> = ({ castles, onCastle }) => {
  if (castles.length === 0) return null;
  return (
    <div
      data-testid="quick-castle-bar"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#EBF3EE] border border-[#1B4332]/20"
    >
      <span className="text-xs font-medium text-[#143527] inline-flex items-center gap-1.5">
        <Shield className="w-3.5 h-3.5 text-[#1B4332] shrink-0" aria-hidden="true" />
        Enroque rápido (también puedes arrastrar el rey sobre su torre):
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {castles.map((c) => (
          <button
            key={c.san}
            type="button"
            onClick={() => onCastle(c.kingSquare, c.targetSquare)}
            className="px-2.5 py-1 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
};

interface ChessBoardProps {
  fen: string;
  orientation?: PieceColor;
  interactive?: boolean;
  playerColor?: PieceColor;
  lastMove?: { from: string; to: string } | null;
  arrows?: MoveArrow[];
  radarAlerts?: RadarSquareAlert[];
  onMove?: (from: string, to: string, promotion?: PieceSymbol) => boolean | void | Promise<boolean | void>;
  boardTestId?: string;
  showQuickCastleBar?: boolean;
  finishId?: BoardFinishId;
  perspective25D?: boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const SPANISH_PIECE_LABEL: Record<PieceSymbol, string> = {
  p: 'Peón',
  n: 'Caballo',
  b: 'Alfil',
  r: 'Torre',
  q: 'Dama',
  k: 'Rey',
};

function squareToCoords(sq: string, orientation: PieceColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(sq[0]);
  const rankIdx = RANKS.indexOf(sq[1]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return { x: col * 12.5 + 6.25, y: row * 12.5 + 6.25 };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'w',
  interactive = true,
  playerColor,
  lastMove = null,
  arrows = [],
  radarAlerts = [],
  onMove,
  boardTestId = 'chessboard',
  showQuickCastleBar = true,
  finishId = 'torneo-esmeralda',
  perspective25D = false,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square; color: PieceColor } | null>(null);

  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
  }, [fen, interactive]);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const turn = chess.turn();
  const inCheck = chess.inCheck();

  const availableCastles = useMemo(
    () => getAvailableCastles(fen, interactive, playerColor),
    [fen, interactive, playerColor]
  );

  const legalTargets = useMemo(() => {
    if (!selectedSquare || !interactive) return new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    for (const m of moves) {
      map.set(m.to, { isCapture: Boolean(m.captured), isPromotion: Boolean(m.promotion) });
    }
    return map;
  }, [chess, selectedSquare, interactive]);

  const castleHighlightSquares = useMemo(() => {
    const set = new Set<Square>();
    if (!selectedSquare || !interactive) return set;
    for (const c of availableCastles) {
      if (selectedSquare === c.kingSquare) {
        set.add(c.targetSquare);
        set.add(c.rookSquare);
      } else if (selectedSquare === c.rookSquare) {
        set.add(c.kingSquare);
      }
    }
    return set;
  }, [selectedSquare, interactive, availableCastles]);

  const radarMap = useMemo(() => {
    const map = new Map<string, RadarSquareAlert>();
    for (const alert of radarAlerts) {
      map.set(alert.square, alert);
    }
    return map;
  }, [radarAlerts]);

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const canControlPiece = (pieceColor: PieceColor): boolean => {
    if (!interactive) return false;
    if (playerColor && pieceColor !== playerColor) return false;
    return pieceColor === turn;
  };

  const executeOrPromptPromotion = (from: Square, to: Square) => {
    const piece = chess.get(from);
    if (!piece) return;
    const isPromotion = piece.type === 'p' && ((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'));
    if (isPromotion) {
      setPendingPromotion({ from, to, color: piece.color });
      setSelectedSquare(null);
      return;
    }
    setSelectedSquare(null);
    onMove?.(from, to);
  };

  const handleSquareClick = (sq: Square) => {
    if (!interactive) return;

    if (selectedSquare) {
      const castleResolved = resolveCastlingMove(fen, selectedSquare, sq);
      if (castleResolved) {
        setSelectedSquare(null);
        onMove?.(castleResolved.from, castleResolved.to);
        return;
      }
    }

    const targetInfo = legalTargets.get(sq);
    if (selectedSquare && targetInfo) {
      executeOrPromptPromotion(selectedSquare, sq);
      return;
    }

    const piece = chess.get(sq);
    if (piece && canControlPiece(piece.color)) {
      setSelectedSquare((prev) => (prev === sq ? null : sq));
    } else {
      setSelectedSquare(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLButtonElement>, targetSq: Square) => {
    e.preventDefault();
    if (!interactive) return;
    const fromSq = e.dataTransfer.getData('text/plain') as Square;
    if (!fromSq || fromSq === targetSq) return;

    const castleResolved = resolveCastlingMove(fen, fromSq, targetSq);
    if (castleResolved) {
      setSelectedSquare(null);
      onMove?.(castleResolved.from, castleResolved.to);
      return;
    }

    const legal = chess.moves({ square: fromSq, verbose: true }).some((m) => m.to === targetSq);
    if (legal) {
      executeOrPromptPromotion(fromSq, targetSq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleQuickCastle = (from: Square, to: Square) => {
    if (!interactive) return;
    setSelectedSquare(null);
    onMove?.(from, to);
  };

  const theme = BOARD_FINISHES[finishId];

  const boardElement = (
    <div
      className={`relative w-full aspect-square select-none rounded-2xl p-2 sm:p-2.5 border border-[#18201C]/25 transition-transform duration-300 ${
        perspective25D
          ? 'shadow-[0_24px_38px_-14px_rgba(14,20,17,0.48)] border-b-[10px]'
          : 'shadow-[0_14px_30px_-10px_rgba(20,27,24,0.34)] border-b-[4px]'
      }`}
      style={{
        background: `linear-gradient(145deg, ${theme.frameColorA}, ${theme.frameColorB})`,
        borderBottomColor: theme.frameColorB,
        transform: perspective25D ? 'perspective(1100px) rotateX(12deg) scale(0.985)' : undefined,
        transformOrigin: 'center center',
      }}
      data-testid={boardTestId}
    >
      <div
        className="relative w-full h-full rounded-lg overflow-hidden ring-1"
        style={{
          boxShadow: 'inset 0 0 0 1px rgba(201, 164, 90, 0.35)',
        }}
      >
        <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
          {displayRanks.map((rank, rIdx) =>
            displayFiles.map((file, cIdx) => {
              const sq = `${file}${rank}` as Square;
              const fileNum = FILES.indexOf(file);
              const rankNum = 8 - Number(rank);
              const isLight = (fileNum + rankNum) % 2 === 0;
              const piece = chess.get(sq);
              const isSelected = selectedSquare === sq;
              const isLastMove = lastMove?.from === sq || lastMove?.to === sq;
              const targetMeta = legalTargets.get(sq);
              const isCastleTarget = castleHighlightSquares.has(sq);
              const isKingInCheck = inCheck && piece?.type === 'k' && piece.color === turn;
              const radarAlert = radarMap.get(sq);

              const baseLight =
                finishId === 'nogal-clasico'
                  ? '#EFE1C6'
                  : finishId === 'ebano-marmol'
                    ? '#F2EFE8'
                    : '#F2EFE3';
              const baseDark =
                finishId === 'nogal-clasico'
                  ? '#825236'
                  : finishId === 'ebano-marmol'
                    ? '#3A3F47'
                    : '#4E7659';

              let squareBg = isLight ? baseLight : baseDark;
              if (isSelected) {
                squareBg = '#DEC66B';
              } else if (isLastMove) {
                squareBg = isLight ? '#E6E299' : '#6A9468';
              }

              const coordColor = isLight ? 'text-[#3C4B41]/80' : 'text-[#F4F1E8]/85';
              const pieceLabel = piece
                ? `, ${SPANISH_PIECE_LABEL[piece.type]} ${piece.color === 'w' ? 'blanco' : 'negro'}`
                : '';

              return (
                <button
                  key={sq}
                  type="button"
                  data-square={sq}
                  title={radarAlert ? radarAlert.label : undefined}
                  aria-label={`Casilla ${sq}${pieceLabel}${radarAlert ? `, ${radarAlert.label}` : ''}`}
                  onClick={() => handleSquareClick(sq)}
                  onDragOver={(e) => {
                    if (interactive) e.preventDefault();
                  }}
                  onDrop={(e) => handleDrop(e, sq)}
                  style={{ backgroundColor: squareBg }}
                  className="relative flex items-center justify-center p-0.5 transition-colors duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1B4332]"
                >
                  {/* Check Highlight */}
                  {isKingInCheck && (
                    <span
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: 'radial-gradient(circle, rgba(220,38,38,0.72) 16%, rgba(220,38,38,0) 76%)',
                      }}
                    />
                  )}

                  {/* Tactical Radar Ring for hanging/vulnerable pieces */}
                  {radarAlert && !isKingInCheck && (
                    <span
                      data-radar-kind={radarAlert.kind}
                      className={`absolute inset-1 rounded-md border-[2.5px] pointer-events-none z-20 ${
                        radarAlert.kind === 'player-hanging'
                          ? 'border-[#DC2626] bg-[#DC2626]/12'
                          : 'border-[#D97706] bg-[#D97706]/12'
                      }`}
                    />
                  )}

                  {/* Rank coordinate on leftmost column */}
                  {cIdx === 0 && (
                    <span className={`absolute top-0.5 left-1 text-[10px] font-mono font-semibold leading-none pointer-events-none ${coordColor}`}>
                      {rank}
                    </span>
                  )}

                  {/* File coordinate on bottom row */}
                  {rIdx === 7 && (
                    <span className={`absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold leading-none pointer-events-none ${coordColor}`}>
                      {file}
                    </span>
                  )}

                  {/* Chess Piece */}
                  {piece && (
                    <div
                      draggable={canControlPiece(piece.color)}
                      onDragStart={(e) => {
                        if (!canControlPiece(piece.color)) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.setData('text/plain', sq);
                        setSelectedSquare(sq);
                      }}
                      className={`w-[86%] h-[86%] relative z-10 drop-shadow-[0_2px_2px_rgba(16,24,20,0.28)] transition-transform duration-150 ${
                        canControlPiece(piece.color) ? 'cursor-grab active:cursor-grabbing hover:scale-[1.05]' : 'cursor-default'
                      }`}
                    >
                      <ChessPieceSvg type={piece.type} color={piece.color} />
                    </div>
                  )}

                {/* Castling Target Highlight (both target square and friendly Rook/King square) */}
                {isCastleTarget && (
                  <span className="absolute inset-1 rounded-lg border-[2.5px] border-[#059669] bg-[#059669]/15 pointer-events-none z-20" />
                )}

                {/* Legal Move Indicators */}
                {!isCastleTarget && targetMeta && !targetMeta.isCapture && (
                  <span className="w-3 h-3 rounded-full bg-[#18201C]/25 pointer-events-none z-20" />
                )}
                {!isCastleTarget && targetMeta && targetMeta.isCapture && (
                  <span className="absolute inset-1 rounded-full border-[3px] border-[#18201C]/35 pointer-events-none z-20" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* SVG Coach & Threat Arrows Layer */}
      {arrows.length > 0 && (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-30">
          <defs>
            <marker id="arrow-recommended" markerWidth="3.2" markerHeight="3.2" refX="2.2" refY="1.6" orient="auto">
              <polygon points="0 0.2, 3.2 1.6, 0 3" fill="#059669" />
            </marker>
            <marker id="arrow-best" markerWidth="3.2" markerHeight="3.2" refX="2.2" refY="1.6" orient="auto">
              <polygon points="0 0.2, 3.2 1.6, 0 3" fill="#D97706" />
            </marker>
            <marker id="arrow-threat" markerWidth="3.2" markerHeight="3.2" refX="2.2" refY="1.6" orient="auto">
              <polygon points="0 0.2, 3.2 1.6, 0 3" fill="#DC2626" />
            </marker>
          </defs>
          {arrows.map((arrow, idx) => {
            const p1 = squareToCoords(arrow.from, orientation);
            const p2 = squareToCoords(arrow.to, orientation);
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy) || 1;
            const startOffset = 1.6;
            const shorten = 2.8;
            const x1 = p1.x + (dx / len) * startOffset;
            const y1 = p1.y + (dy / len) * startOffset;
            const x2 = p2.x - (dx / len) * shorten;
            const y2 = p2.y - (dy / len) * shorten;
            const strokeColor =
              arrow.kind === 'recommended' ? '#059669' : arrow.kind === 'best' ? '#D97706' : '#DC2626';
            return (
              <g key={`${arrow.from}-${arrow.to}-${idx}`} opacity="0.88">
                <circle cx={p1.x} cy={p1.y} r="1.4" fill={strokeColor} />
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth="1.65"
                  strokeLinecap="round"
                  markerEnd={`url(#arrow-${arrow.kind})`}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Pawn Promotion Picker */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-40 bg-[#18201C]/55 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Elegir pieza de promoción"
        >
          <div className="bg-white rounded-xl border border-[#18201C]/15 p-4 shadow-lg flex flex-col items-center gap-3">
            <p className="text-sm font-semibold text-[#18201C]">Promocionar peón a:</p>
            <div className="flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  aria-label={`Promocionar a ${SPANISH_PIECE_LABEL[promo]}`}
                  onClick={() => {
                    const { from, to } = pendingPromotion;
                    setPendingPromotion(null);
                    onMove?.(from, to, promo);
                  }}
                  className="w-12 h-12 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7ECE5] p-1.5 transition-colors"
                >
                  <ChessPieceSvg type={promo} color={pendingPromotion.color} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );

  if (!showQuickCastleBar || availableCastles.length === 0) {
    return boardElement;
  }

  return (
    <div className="flex flex-col gap-2 w-full">
      {boardElement}
      <QuickCastleBar castles={availableCastles} onCastle={handleQuickCastle} />
    </div>
  );
};
