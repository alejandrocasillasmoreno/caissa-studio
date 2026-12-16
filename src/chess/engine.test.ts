import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { FOUNDATIONAL_LESSONS } from './curriculum';
import {
  analyzePlayerMove,
  chooseAdaptiveMove,
  evaluateBoardWhiteCp,
  getCoachHint,
  summarizeGameForMemory,
} from './engine';
import { buildOpeningBoardStates, detectOpening, evaluateOpeningPracticeMove, OPENINGS_LIBRARY } from './openings';

test('all foundational curriculum drills have valid FENs and legal solution moves', () => {
  for (const lesson of FOUNDATIONAL_LESSONS) {
    assert.ok(lesson.drills.length > 0, `Lesson ${lesson.id} must have drills`);
    for (const drill of lesson.drills) {
      const chess = new Chess(drill.fen);
      const from = drill.solutionUci.slice(0, 2);
      const to = drill.solutionUci.slice(2, 4);
      const promotion = drill.solutionUci.length > 4 ? drill.solutionUci.slice(4, 5) : undefined;
      const moved = chess.move({ from, to, promotion });
      assert.ok(moved, `Drill ${drill.id} solution ${drill.solutionUci} must be legal`);
      assert.equal(moved.san, drill.solutionSan, `Drill ${drill.id} SAN mismatch`);
    }
  }
});

test('all openings library sequences build legal board states and detect correctly', () => {
  for (const opening of OPENINGS_LIBRARY) {
    const states = buildOpeningBoardStates(opening);
    assert.equal(states.length, opening.moves.length + 1, `Opening ${opening.id} must build all steps`);
    const detected = detectOpening(opening.moves.map((m) => m.san));
    assert.equal(detected.openingId, opening.id, `Opening ${opening.id} should be detected`);
  }

  const italiana = OPENINGS_LIBRARY.find((o) => o.id === 'italiana')!;
  const italianaStates = buildOpeningBoardStates(italiana);
  const wrongFirst = evaluateOpeningPracticeMove(italianaStates, 0, 'd2', 'd4');
  assert.ok(wrongFirst && !wrongFirst.matched && wrongFirst.expectedFrom === 'e2' && wrongFirst.expectedTo === 'e4');
  const rightFirst = evaluateOpeningPracticeMove(italianaStates, 0, 'e2', 'e4');
  assert.ok(rightFirst && rightFirst.matched && rightFirst.nextStepIdx === 1);
});

test('adaptive AI finds mate in 1 at any level and produces legal moves across ELO tiers', () => {
  const mateInOneFen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const mateChoice = chooseAdaptiveMove(mateInOneFen, 500, () => 0.5);
  assert.ok(mateChoice);
  assert.equal(mateChoice.move.san, 'Rd8#');

  const startFen = new Chess().fen();
  for (const elo of [450, 850, 1250, 1650]) {
    const choice = chooseAdaptiveMove(startFen, elo, () => 0.25);
    assert.ok(choice, `AI should return a move at ELO ${elo}`);
    const checkChess = new Chess(startFen);
    assert.ok(checkChess.move(choice.move), `AI move at ELO ${elo} must be legal`);
  }
});

test('real-time move analyzer detects blunders vs strong moves and generates coach hints', () => {
  // Position where White can play Qxf7# or blunder the queen
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const brilliant = analyzePlayerMove(fen, { from: 'h5', to: 'f7' }, 7);
  assert.ok(brilliant);
  assert.equal(brilliant.quality, 'Brillante');
  assert.equal(brilliant.cpLoss, 0);

  // Blundering the queen onto f3? No, onto g6 where h7 pawn takes it!
  const blunder = analyzePlayerMove(fen, { from: 'h5', to: 'g6' }, 7);
  assert.ok(blunder);
  assert.ok(
    blunder.quality === 'Error grave' || blunder.quality === 'Error',
    `Expected blunder classification, got ${blunder.quality}`
  );
  assert.equal(blunder.bestMoveSan, 'Qxf7#');
  assert.ok(!blunder.summary.includes('Qg6') && !blunder.detailedReason.includes('Qxf7#'));
  assert.ok(blunder.summary.toLowerCase().includes('dama'));

  const hint = getCoachHint(fen);
  assert.ok(hint);
  assert.equal(hint.recommendedSan, 'Qxf7#');
  assert.equal(hint.from, 'h5');
  assert.equal(hint.to, 'f7');
  assert.ok(!hint.tacticalSummary.includes('Qxf7#'));

  // Knight to the rim on move 1 should trigger positioning flaw, not 'Buen desarrollo'
  const startFen = new Chess().fen();
  const rimKnight = analyzePlayerMove(startFen, { from: 'g1', to: 'h3' }, 1);
  assert.ok(rimKnight);
  assert.equal(rimKnight.quality, 'Imprecisión');
  assert.ok(
    rimKnight.motifs.some((m) => m.id === 'knight-rim' && m.label.toLowerCase().includes('posicionamiento del caballo')),
    'Expected knight-rim positioning motif'
  );
  assert.ok(!rimKnight.summary.includes('Nh3') && !rimKnight.detailedReason.includes('e4'));
});

test('compact game summarizer bounds stored turning points and updates ELO', () => {
  const fen = new Chess().fen();
  const a1 = analyzePlayerMove(fen, { from: 'e2', to: 'e4' }, 1);
  assert.ok(a1);

  const summary = summarizeGameForMemory({
    gameId: 'test-game-1',
    playerColor: 'w',
    opponentElo: 600,
    eloBefore: 550,
    result: 'win',
    termination: 'Jaque mate',
    sanHistory: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'],
    playerMoveAnalyses: [a1],
  });

  assert.equal(summary.openingId, 'italiana');
  assert.ok(summary.eloAfter > summary.eloBefore, 'Winning against higher ELO should increase ELO');
  assert.ok(summary.learnedMistakes.length <= 3);
  assert.ok(summary.learnedStrengths.length <= 2);
});

test('quiescence prevents horizon queen-for-defended-pawn blunders and endgame PST rewards active king', () => {
  const fen2 = '4k3/3p4/4p3/8/4Q3/8/8/4K3 w - - 0 1';
  const qTakesDefendedPawn = analyzePlayerMove(fen2, { from: 'e4', to: 'e6' }, 21);
  assert.ok(qTakesDefendedPawn);
  assert.equal(qTakesDefendedPawn.quality, 'Error grave');

  // Endgame: active centralized king should score higher than cornered king
  const centralKing = new Chess('8/8/8/4k3/4K3/8/4P3/8 w - - 0 1');
  const cornerKing = new Chess('8/8/8/4k3/8/8/4P3/7K w - - 0 1');
  assert.ok(evaluateBoardWhiteCp(centralKing) > evaluateBoardWhiteCp(cornerKing));
});

test('instant move explanations identify bad captures, abandoned defenders, double attacks, and concrete opponent threats', () => {
  // Queen captures defended pawn -> should explain bad capture & opponent recapture threat
  const badCapFen = '4k3/3p4/4p3/8/4Q3/8/8/4K3 w - - 0 1';
  const badCap = analyzePlayerMove(badCapFen, { from: 'e4', to: 'e6' }, 21);
  assert.ok(badCap);
  assert.ok(badCap.motifs.some((m) => m.id === 'bad-capture'));
  assert.ok(badCap.detailedReason.includes('defendido'));
  assert.ok(badCap.opponentThreat && badCap.opponentThreat.includes('dama'));
  assert.ok(badCap.learningRule && badCap.learningRule.length > 15);

  // Moving a knight on c2 that leaves Be3 undefended -> should report abandoned-defender
  const defenderFen = '4k3/8/8/8/4r3/4B3/2N5/4K3 w - - 0 1';
  const abandoned = analyzePlayerMove(defenderFen, { from: 'c2', to: 'a1' }, 15);
  assert.ok(abandoned);
  assert.ok(abandoned.motifs.some((m) => m.id === 'abandoned-defender' || m.id === 'hanging-piece'));
  assert.ok(abandoned.betterMoveReason && abandoned.betterMoveReason.length > 10);

  // Knight fork (Ne5-f7+) attacking king on d8 and queen on h8 -> should highlight double-attack in hint
  const forkFen = '3k3q/8/8/4N3/8/8/8/4K3 w - - 0 1';
  const forkHint = getCoachHint(forkFen);
  assert.ok(forkHint);
  assert.equal(forkHint.recommendedSan, 'Nf7+');
  assert.ok(
    forkHint.tacticalSummary.toLowerCase().includes('ataque doble') ||
      forkHint.strategicReason.toLowerCase().includes('dama'),
    `Expected fork insight, got: ${forkHint.tacticalSummary} / ${forkHint.strategicReason}`
  );
  assert.ok(forkHint.learningRule && forkHint.learningRule.length > 15);
});

test('Maia-inspired adaptive AI respects personalities and finds legal calibrated moves', () => {
  const midFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6';
  for (const personality of ['equilibrado', 'agresivo', 'solido', 'cazador'] as const) {
    const pick = chooseAdaptiveMove(midFen, 850, () => 0.12, {
      personality,
      studentWeakness: 'kingSafety',
    });
    assert.ok(pick, `Expected legal AI move for personality ${personality}`);
    const board = new Chess(midFen);
    assert.ok(board.move(pick.move), `Move ${pick.move.san} should be legal`);
  }
});



