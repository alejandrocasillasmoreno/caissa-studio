import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  buildEngineDeepExplanation,
  buildPositionCoachContext,
  sanitizeAlgebraicNotation,
} from './coachContext';
import type { UserLearningProfile } from './types';

const SAMPLE_PROFILE: UserLearningProfile = {
  profileId: 'test',
  displayName: 'Alumno',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  currentElo: 620,
  gamesPlayed: 3,
  wins: 1,
  losses: 2,
  draws: 0,
  averageAccuracy: 68,
  skillRatings: {
    opening: 70,
    tactics: 54,
    kingSafety: 58,
    centerControl: 72,
    endgame: 60,
    blunderControl: 56,
  },
  eloHistory: [{ date: '2026-01-01', elo: 620, accuracy: 68 }],
  recurringWeaknesses: [
    {
      key: 'kingSafety:O-O',
      label: 'Retrasar el enroque en la apertura',
      category: 'kingSafety',
      occurrences: 2,
      lastSeenAt: '2026-01-01T00:00:00.000Z',
      exampleLesson: 'Enrocar antes de lanzar ataques evita que tu rey quede vulnerable en el centro.',
    },
  ],
  recurringStrengths: [],
  practicedOpenings: {},
  completedLessonIds: [],
  generatedLessons: [],
  reports: [],
};

test('sanitizeAlgebraicNotation converts cryptic chess codes without altering normal Spanish prose', () => {
  const input = 'No juegues Ng5 ni Bxf7+, mejor haz O-O para proteger al rey.';
  const cleaned = sanitizeAlgebraicNotation(input);
  assert.ok(!cleaned.includes('Ng5'));
  assert.ok(!cleaned.includes('Bxf7+'));
  assert.ok(!cleaned.includes('O-O'));
  assert.ok(cleaned.includes('caballo'));
  assert.ok(cleaned.includes('alfil'));
  assert.ok(cleaned.includes('el enroque corto'));
});

test('buildPositionCoachContext detects hanging pieces, castling availability, and valid board arrows', () => {
  // Italian opening position where White has castling ready and Black knight is on f6
  const fen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6';
  const ctx = buildPositionCoachContext({
    fen,
    playedUci: 'f3g5',
    playedQuality: 'Error grave',
    sanHistory: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6'],
    playerColor: 'w',
  });

  assert.equal(ctx.phase, 'Apertura');
  assert.ok(ctx.kingSafetyStatus.includes('enroque'));
  assert.equal(ctx.recommendedArrow.kind, 'recommended');
  assert.ok(ctx.recommendedArrow.from.length === 2 && ctx.recommendedArrow.to.length === 2);
  assert.ok(ctx.stepByStepHints.length === 3);
  assert.ok(!/\b[KQRBN][a-h][1-8]/.test(ctx.bestMovePlain));
});

test('buildEngineDeepExplanation produces structured plain-Spanish analysis grounded in profile weaknesses', () => {
  // Position where Black left a rook hanging on a8 for White bishop/queen or bishop captures free knight
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 1 2';
  const result = buildEngineDeepExplanation({
    fen,
    sanHistory: ['e4', 'e5', 'Nf3'],
    playerColor: 'w',
    profile: SAMPLE_PROFILE,
  });

  assert.equal(result.source, 'engine');
  assert.ok(result.headline.length > 8);
  assert.ok(result.explanation.length > 20);
  assert.ok(result.whyBestWorks.length > 15);
  assert.ok(result.opponentThreat.length > 10);
  assert.ok(!result.opponentThreat.includes('desarrollar tu '));
  assert.ok(!result.opponentThreat.includes('mover tu '));
  assert.equal(result.stepByStepPlan.length, 3);
  assert.ok(result.personalTip.includes('620 ELO'));
  assert.ok(result.rememberRule && result.rememberRule.length > 15);
  assert.equal(result.grounding.recommendedArrow.kind, 'recommended');
});

test('buildEngineDeepExplanation explains concrete consequence and rememberRule after a suboptimal move', () => {
  const badCapFen = '4k3/3p4/4p3/8/4Q3/8/8/4K3 w - - 0 1';
  const result = buildEngineDeepExplanation({
    fen: badCapFen,
    playedUci: 'e4e6',
    playedQuality: 'Error grave',
    sanHistory: ['e4', 'e6', 'Qe4'],
    playerColor: 'w',
    profile: SAMPLE_PROFILE,
  });

  assert.ok(result.playedComparison && result.playedComparison.includes('defendido'));
  assert.ok(result.opponentThreat.includes('dama'));
  assert.ok(result.rememberRule && result.rememberRule.includes('defendido'));
  assert.ok(result.grounding.playedArrow);
  assert.ok(!/\b[KQRBN][a-h][1-8]/.test(result.explanation));
  assert.ok(!/\b(el|la|de|a|en|hacia|con|para)$/i.test(result.headline));

  const rimKnight = buildEngineDeepExplanation({
    fen: new Chess().fen(),
    playedUci: 'g1h3',
    playedQuality: 'Imprecisión',
    sanHistory: [],
    playerColor: 'w',
    profile: SAMPLE_PROFILE,
  });
  assert.ok(!/\b(el|la|de|a|en|hacia|con|para)$/i.test(rimKnight.headline));
});

