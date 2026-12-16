import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMaterialBalance } from './material';

test('computeMaterialBalance returns zero balance and no captures at start', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const bal = computeMaterialBalance(start);
  assert.deepEqual(bal.capturedByWhite, []);
  assert.deepEqual(bal.capturedByBlack, []);
  assert.equal(bal.advantageForWhite, 0);
});

test('computeMaterialBalance tracks captured queen and net advantage accurately', () => {
  // White has full army, Black is missing queen and a pawn (-10 points)
  const fen = 'rnb1kbnr/pppp1ppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1';
  const bal = computeMaterialBalance(fen);
  assert.deepEqual(bal.capturedByWhite, ['q', 'p']);
  assert.deepEqual(bal.capturedByBlack, []);
  assert.equal(bal.advantageForWhite, 10);
});

test('computeMaterialBalance handles promoted extra queens without negative counts', () => {
  // Two white queens on board, missing a pawn -> should show 0 queens lost by White
  const fen = 'rnbqkbnr/pppppppp/8/8/8/3Q4/PPPP1PPP/RNBQKBNR w KQkq - 0 1';
  const bal = computeMaterialBalance(fen);
  assert.ok(!bal.capturedByBlack.includes('q'));
  assert.equal(bal.advantageForWhite, 8);
});
