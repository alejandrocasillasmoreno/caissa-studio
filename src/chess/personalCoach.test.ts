import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPersonalHabitAlert, computePostGameEvolutionImpact } from './personalCoach';
import type { CompactGameSummary, MoveAnalysis, UserLearningProfile } from './types';

function makeProfile(overrides: Partial<UserLearningProfile> = {}): UserLearningProfile {
  return {
    profileId: 'p-1',
    displayName: 'Alumno',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    currentElo: 580,
    gamesPlayed: 3,
    wins: 1,
    losses: 2,
    draws: 0,
    averageAccuracy: 68,
    skillRatings: {
      opening: 70,
      tactics: 58,
      kingSafety: 52,
      centerControl: 72,
      endgame: 56,
      blunderControl: 54,
    },
    eloHistory: [
      { date: '2026-11-29', elo: 550, accuracy: 62 },
      { date: '2026-12-01', elo: 580, accuracy: 74 },
    ],
    recurringWeaknesses: [
      {
        key: 'kingSafety:O-O',
        label: 'Retrasar el enroque en la apertura',
        category: 'kingSafety',
        occurrences: 3,
        lastSeenAt: '2026-12-01T00:00:00.000Z',
        exampleLesson: 'Enrocar antes de lanzar ataques evita peligros centrales.',
      },
    ],
    recurringStrengths: [],
    practicedOpenings: {
      italiana: { attempts: 2, lastAccuracy: 62 },
    },
    completedLessonIds: [],
    lessonScores: {},
    generatedLessons: [],
    reports: [],
    ...overrides,
  };
}

test('buildPersonalHabitAlert triggers king safety reminder when uncastled after move 4 with weakness', () => {
  // Position after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.d3 Nf6 (White can castle short)
  const fen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 2 5';
  const alert = buildPersonalHabitAlert({
    profile: makeProfile(),
    fen,
    sanHistory: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6'],
    playerColor: 'w',
  });

  assert.ok(alert);
  assert.equal(alert.category, 'kingSafety');
  assert.ok(alert.title.includes('Seguridad del Rey'));
});

test('buildPersonalHabitAlert triggers repeated-pattern warning when move blunder matches memorized weakness', () => {
  const analysis: MoveAnalysis = {
    ply: 11,
    san: 'Ng5',
    uci: 'f3g5',
    color: 'w',
    fenBefore: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 2 6',
    fenAfter: 'r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/3P4/PPP2PPP/RNBQK2R b KQkq - 3 6',
    evalBeforeCp: 25,
    evalAfterCp: -190,
    cpLoss: 215,
    quality: 'Error grave',
    bestMoveSan: 'O-O',
    bestMoveUci: 'e1g1',
    bestMoveFrom: 'e1',
    bestMoveTo: 'g1',
    summary: 'Fallo grave al atacar sin enrocar.',
    detailedReason: 'Debes asegurar tu rey.',
    motifs: [
      {
        id: 'late-castle',
        label: 'Rey sin enroque',
        category: 'kingSafety',
        severity: 'critical',
        detail: 'Enroque pendiente.',
      },
    ],
  };

  const alert = buildPersonalHabitAlert({
    profile: makeProfile(),
    fen: analysis.fenAfter,
    sanHistory: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6', 'Nc3', 'd6', 'Ng5'],
    playerColor: 'w',
    latestAnalysis: analysis,
  });

  assert.ok(alert);
  assert.equal(alert.severity, 'critical');
  assert.ok(alert.title.includes('3× en tu historial'));
});

test('computePostGameEvolutionImpact measures ELO delta, accuracy delta vs avg, and skill changes', () => {
  const prev = makeProfile({ currentElo: 580, averageAccuracy: 68 });
  const next = makeProfile({
    currentElo: 604,
    averageAccuracy: 71,
    skillRatings: {
      ...prev.skillRatings,
      tactics: 64,
      kingSafety: 57,
    },
  });

  const summary: CompactGameSummary = {
    gameId: 'g-2',
    playedAt: '2026-12-05T12:00:00.000Z',
    playerColor: 'w',
    opponentElo: 590,
    result: 'win',
    termination: 'Jaque mate',
    openingId: 'italiana',
    openingName: 'Apertura Italiana',
    totalMoves: 26,
    accuracy: 79,
    eloBefore: 580,
    eloAfter: 604,
    counts: { brilliantOrGood: 10, inaccuracies: 2, mistakes: 1, blunders: 0 },
    learnedMistakes: [],
    learnedStrengths: [],
    categoryScores: next.skillRatings,
  };

  const impact = computePostGameEvolutionImpact(summary, prev, next);
  assert.equal(impact.eloDelta, 24);
  assert.equal(impact.accuracyDeltaFromAvg, 11);
  assert.equal(impact.errorsInGame, 1);
  assert.equal(impact.skillChanges.length, 2);
  assert.equal(impact.skillChanges[0].category, 'tactics');
  assert.equal(impact.skillChanges[0].delta, 6);
});
