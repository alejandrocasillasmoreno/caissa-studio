import test from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableCastles, resolveCastlingMove } from './castling';

test('getAvailableCastles detects short and long castling only when legal', () => {
  // Both castles legal for White
  const bothFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
  const both = getAvailableCastles(bothFen, true, 'w');
  assert.equal(both.length, 2);
  assert.equal(both[0].label, 'Enroque corto');
  assert.equal(both[1].label, 'Enroque largo');

  // Interactive=false or wrong playerColor returns empty
  assert.equal(getAvailableCastles(bothFen, false, 'w').length, 0);
  assert.equal(getAvailableCastles(bothFen, true, 'b').length, 0);

  // Blocked kingside & queenside in starting position
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  assert.equal(getAvailableCastles(startFen, true, 'w').length, 0);
});

test('resolveCastlingMove translates King->Rook and Rook->King gestures into canonical king move', () => {
  const bothFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';

  // King clicked/dragged onto h1 Rook -> e1->g1
  assert.deepEqual(resolveCastlingMove(bothFen, 'e1', 'h1'), { from: 'e1', to: 'g1' });
  // Rook clicked/dragged onto e1 King -> e1->g1
  assert.deepEqual(resolveCastlingMove(bothFen, 'h1', 'e1'), { from: 'e1', to: 'g1' });
  // Queenside King->Rook & Rook->King -> e1->c1
  assert.deepEqual(resolveCastlingMove(bothFen, 'e1', 'a1'), { from: 'e1', to: 'c1' });
  assert.deepEqual(resolveCastlingMove(bothFen, 'a1', 'e1'), { from: 'e1', to: 'c1' });
  // Classic 2-square king move
  assert.deepEqual(resolveCastlingMove(bothFen, 'e1', 'g1'), { from: 'e1', to: 'g1' });

  // Black side castling
  const blackFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b KQkq - 0 1';
  assert.deepEqual(resolveCastlingMove(blackFen, 'e8', 'h8'), { from: 'e8', to: 'g8' });
  assert.deepEqual(resolveCastlingMove(blackFen, 'a8', 'e8'), { from: 'e8', to: 'c8' });

  // Non-castling move returns null
  assert.equal(resolveCastlingMove(bothFen, 'e2', 'e4'), null);
});
