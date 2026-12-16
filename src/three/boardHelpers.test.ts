import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOARD_FINISHES,
  extractPiecesFromFen,
  getAllSquares,
  getCameraPresetPose,
  isLightSquare,
  probeWebGLCapabilities,
  squareToWorldPosition,
  worldPositionToSquare,
} from './boardHelpers';

test('boardHelpers maps squares accurately in world space and round-trips cleanly', () => {
  const a1 = squareToWorldPosition('a1');
  const h1 = squareToWorldPosition('h1');
  const a8 = squareToWorldPosition('a8');
  const e4 = squareToWorldPosition('e4');

  assert.deepEqual(a1, { x: -3.5, z: 3.5 });
  assert.deepEqual(h1, { x: 3.5, z: 3.5 });
  assert.deepEqual(a8, { x: -3.5, z: -3.5 });
  assert.deepEqual(e4, { x: 0.5, z: 0.5 });

  assert.equal(worldPositionToSquare(a1.x, a1.z), 'a1');
  assert.equal(worldPositionToSquare(h1.x, h1.z), 'h1');
  assert.equal(worldPositionToSquare(a8.x, a8.z), 'a8');
  assert.equal(worldPositionToSquare(e4.x, e4.z), 'e4');
  assert.equal(worldPositionToSquare(5.1, 0), null);
});

test('isLightSquare follows standard chessboard coloring (a1 dark, h1 light)', () => {
  assert.equal(isLightSquare('a1'), false);
  assert.equal(isLightSquare('h1'), true);
  assert.equal(isLightSquare('a8'), true);
  assert.equal(isLightSquare('h8'), false);
  assert.equal(getAllSquares().length, 64);
});

test('extractPiecesFromFen reads starting position pieces accurately', () => {
  const pieces = extractPiecesFromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.equal(pieces.length, 32);
  const whiteKing = pieces.find((p) => p.square === 'e1');
  assert.deepEqual(whiteKing, { square: 'e1', type: 'k', color: 'w' });
});

test('camera presets flip along Z axis smoothly for White vs Black orientation', () => {
  const whitePose = getCameraPresetPose('juego', 'w');
  const blackPose = getCameraPresetPose('juego', 'b');
  assert.ok(whitePose.position[2] > 0);
  assert.ok(blackPose.position[2] < 0);
  assert.ok(Object.keys(BOARD_FINISHES).length === 3);
});

test('probeWebGLCapabilities returns structured non-throwing result outside browser DOM', () => {
  const res = probeWebGLCapabilities();
  assert.deepEqual(res, { supported: false, isSoftwareGl: false });
});
