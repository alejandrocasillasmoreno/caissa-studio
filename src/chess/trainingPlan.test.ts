import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGameEvolutionSeries,
  buildSpeedDrillSession,
  computeAdaptiveMilestones,
  computeCaissaRank,
  computeEvolutionMetrics,
  computeOptimalNextAction,
} from './trainingPlan';
import type { CompactGameSummary, UserLearningProfile } from './types';

function makeMockProfile(overrides: Partial<UserLearningProfile> = {}): UserLearningProfile {
  return {
    profileId: 'test-user',
    displayName: 'Alumno Test',
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-21T00:00:00.000Z',
    currentElo: 580,
    gamesPlayed: 2,
    wins: 1,
    losses: 1,
    draws: 0,
    averageAccuracy: 71,
    skillRatings: {
      opening: 72,
      tactics: 48,
      kingSafety: 64,
      centerControl: 76,
      endgame: 61,
      blunderControl: 58,
    },
    eloHistory: [
      { date: '2026-11-20', elo: 550, accuracy: 64 },
      { date: '2026-11-21', elo: 580, accuracy: 78 },
    ],
    recurringWeaknesses: [
      {
        key: 'tactics:missed',
        label: 'Omitir capturas tácticas o piezas colgadas',
        category: 'tactics',
        occurrences: 2,
        lastSeenAt: '2026-11-21T00:00:00.000Z',
        exampleLesson: 'Revisa siempre piezas sin defensa.',
      },
    ],
    recurringStrengths: [],
    practicedOpenings: { italiana: { attempts: 1, lastAccuracy: 74 } },
    completedLessonIds: [],
    lessonScores: {},
    generatedLessons: [],
    reports: [],
    ...overrides,
  };
}

const SAMPLE_GAME: CompactGameSummary = {
  gameId: 'g-1',
  playedAt: '2026-11-21T10:00:00.000Z',
  playerColor: 'w',
  opponentElo: 570,
  result: 'loss',
  termination: 'Jaque mate',
  openingId: 'italiana',
  openingName: 'Apertura Italiana',
  totalMoves: 20,
  accuracy: 65,
  eloBefore: 590,
  eloAfter: 580,
  counts: { brilliantOrGood: 6, inaccuracies: 2, mistakes: 1, blunders: 1 },
  learnedMistakes: [
    {
      ply: 11,
      playedSan: 'Ng5',
      bestSan: 'O-O',
      quality: 'Error grave',
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
      category: 'kingSafety',
      lesson: 'Fallo en el posicionamiento del caballo antes de enrocar.',
    },
  ],
  learnedStrengths: [],
  categoryScores: {
    opening: 70,
    tactics: 50,
    kingSafety: 45,
    centerControl: 72,
    endgame: 60,
    blunderControl: 55,
  },
};

test('computeOptimalNextAction prioritizes failed lessons first for fastest remediation', () => {
  const profile = makeMockProfile({
    lessonScores: {
      'tactica-clavada-tenedor': {
        bestScore: 42,
        lastScore: 42,
        gradeLabel: 'Suspendido',
        attempts: 1,
        passed: false,
        lastUpdatedAt: '2026-11-21T00:00:00.000Z',
      },
    },
  });

  const action = computeOptimalNextAction(profile, [SAMPLE_GAME]);
  assert.equal(action.kind, 'retake_failed_lesson');
  assert.equal(action.targetLessonId, 'tactica-clavada-tenedor');
});

test('computeEvolutionMetrics calculates ELO velocity, blunder rate, and rank accurately', () => {
  const profile = makeMockProfile();
  const metrics = computeEvolutionMetrics(profile, [SAMPLE_GAME]);
  assert.equal(metrics.eloDeltaRecent, 30);
  assert.equal(metrics.accuracyDeltaRecent, 14);
  assert.equal(metrics.weakestCategory, 'tactics');
  assert.equal(metrics.totalTrackedMistakes, 1);
  assert.equal(metrics.blunderRatePerGame, 2);
  assert.equal(metrics.rankInfo.tierTitle, 'Principiante');
  assert.equal(metrics.readinessPaceLabel, 'En aceleración');
});

test('buildSpeedDrillSession builds a 3-4 drill flash session prioritizing real-game mistakes', () => {
  const profile = makeMockProfile();
  const session = buildSpeedDrillSession(profile, [SAMPLE_GAME]);
  assert.ok(session.id.startsWith('flash-'));
  assert.ok(session.drills.length >= 3 && session.drills.length <= 4);
  assert.equal(session.drills[0].solutionSan, 'O-O');
});

test('computeCaissaRank, buildGameEvolutionSeries, and computeAdaptiveMilestones produce valid progression data', () => {
  const rankMid = computeCaissaRank(720);
  assert.equal(rankMid.tierTitle, 'Aprendiz Táctico');
  assert.equal(rankMid.nextTierTitle, 'Jugador de Club');

  const profile = makeMockProfile({
    practicedOpenings: {
      italiana: { attempts: 1, lastAccuracy: 74, drillsCompleted: 1, bestDrillAccuracy: 95 },
    },
  });
  const secondGame: CompactGameSummary = {
    ...SAMPLE_GAME,
    gameId: 'g-2',
    playedAt: '2026-11-22T10:00:00.000Z',
    result: 'win',
    accuracy: 82,
    eloBefore: 580,
    eloAfter: 605,
    counts: { brilliantOrGood: 10, inaccuracies: 1, mistakes: 0, blunders: 0 },
  };
  const series = buildGameEvolutionSeries(profile, [secondGame, SAMPLE_GAME]);
  assert.equal(series.length, 2);
  assert.equal(series[0].elo, 580);
  assert.equal(series[1].elo, 605);
  assert.equal(series[1].errorsPerGame, 0);

  const metrics = computeEvolutionMetrics(profile, [secondGame, SAMPLE_GAME]);
  assert.equal(metrics.blunderTrendDelta, -2);

  const milestones = computeAdaptiveMilestones(profile, [secondGame, SAMPLE_GAME]);
  assert.equal(milestones.length, 3);
  assert.equal(milestones[0].targetCategory, 'tactics');
});
