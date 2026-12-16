import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { getMoveNotationBadge, resolveReviewDisplayState } from './reviewHelpers';
import type { MoveAnalysis } from './types';

test('getMoveNotationBadge returns standard chess symbols for mistakes and brilliance', () => {
  assert.equal(getMoveNotationBadge('Brillante')?.symbol, '!!');
  assert.equal(getMoveNotationBadge('Imprecisión')?.symbol, '?!');
  assert.equal(getMoveNotationBadge('Error')?.symbol, '?');
  assert.equal(getMoveNotationBadge('Error grave')?.symbol, '??');
  assert.equal(getMoveNotationBadge('Excelente'), null);
  assert.equal(getMoveNotationBadge('Buena'), null);
});

test('resolveReviewDisplayState returns exact historical evaluation, move highlight, and analysis when reviewing an earlier ply', () => {
  const c = new Chess();
  const fen0 = c.fen();
  c.move('e4');
  const fen1 = c.fen();
  c.move('e5');
  const fen2 = c.fen();
  c.move('Nf3');
  const fen3 = c.fen();

  const analyses: MoveAnalysis[] = [
    {
      ply: 1,
      color: 'w',
      san: 'e4',
      uci: 'e2e4',
      fenBefore: fen0,
      fenAfter: fen1,
      quality: 'Excelente',
      cpLoss: 0,
      evalBeforeCp: 15,
      evalAfterCp: 35,
      bestMoveSan: 'e4',
      bestMoveUci: 'e2e4',
      bestMoveFrom: 'e2',
      bestMoveTo: 'e4',
      summary: 'Buen control central',
      detailedReason: 'Ocupa el centro.',
      motifs: [],
    },
    {
      ply: 3,
      color: 'w',
      san: 'Nf3',
      uci: 'g1f3',
      fenBefore: fen2,
      fenAfter: fen3,
      quality: 'Buena',
      cpLoss: 10,
      evalBeforeCp: 20,
      evalAfterCp: 42,
      bestMoveSan: 'Nf3',
      bestMoveUci: 'g1f3',
      bestMoveFrom: 'g1',
      bestMoveTo: 'f3',
      summary: 'Desarrollo sólido',
      detailedReason: 'Ataca e5.',
      motifs: [],
    },
  ];

  // Reviewing ply 2 (Black's reply e5): lastMove must highlight e7->e5, and displayedAnalysis should be ply 1
  const reviewPly2 = resolveReviewDisplayState({
    fen: fen3,
    fenHistory: [fen0, fen1, fen2, fen3],
    sanHistory: ['e4', 'e5', 'Nf3'],
    playerAnalyses: analyses,
    selectedReviewPly: 2,
    liveEvalCp: 42,
    liveLastMove: { from: 'g1', to: 'f3' },
  });

  assert.equal(reviewPly2.isReviewing, true);
  assert.equal(reviewPly2.displayedFen, fen2);
  assert.deepEqual(reviewPly2.displayedLastMove, { from: 'e7', to: 'e5' });
  assert.equal(reviewPly2.displayedAnalysis?.ply, 1);

  // Reviewing ply 1 (White's e4): uses exact evalAfterCp 35 and highlights e2->e4
  const reviewPly1 = resolveReviewDisplayState({
    fen: fen3,
    fenHistory: [fen0, fen1, fen2, fen3],
    sanHistory: ['e4', 'e5', 'Nf3'],
    playerAnalyses: analyses,
    selectedReviewPly: 1,
    liveEvalCp: 42,
    liveLastMove: { from: 'g1', to: 'f3' },
  });

  assert.equal(reviewPly1.displayedEvalCp, 35);
  assert.deepEqual(reviewPly1.displayedLastMove, { from: 'e2', to: 'e4' });
  assert.equal(reviewPly1.displayedAnalysis?.ply, 1);
});

test('buildFenHistoryFromSans and deriveLastMoveFromHistory reconstruct opening plies and lastMove highlights', async () => {
  const { buildFenHistoryFromSans, deriveLastMoveFromHistory } = await import('./reviewHelpers');
  const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'];
  const fens = buildFenHistoryFromSans(sans);
  assert.equal(fens.length, 6);
  assert.deepEqual(deriveLastMoveFromHistory(fens, sans), { from: 'f1', to: 'c4' });
  assert.deepEqual(deriveLastMoveFromHistory(fens.slice(0, 3), sans.slice(0, 2)), { from: 'e7', to: 'e5' });
  assert.equal(deriveLastMoveFromHistory([fens[0]], []), null);
});

