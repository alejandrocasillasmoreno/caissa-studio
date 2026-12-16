import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { FOUNDATIONAL_LESSONS } from './curriculum';
import {
  buildRemedialLessonsFromGames,
  buildTargetedRemedialLesson,
  diagnoseDrillMistake,
  evaluateDrillScore,
  evaluateLessonPerformance,
} from './remedial';
import type { CompactGameSummary, UserLearningProfile } from './types';

function makeSampleProfile(): UserLearningProfile {
  return {
    profileId: 'test-student',
    displayName: 'Alumno Prueba',
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    currentElo: 560,
    gamesPlayed: 2,
    wins: 1,
    losses: 1,
    draws: 0,
    averageAccuracy: 70,
    skillRatings: {
      opening: 65,
      tactics: 58,
      kingSafety: 52,
      centerControl: 76,
      endgame: 61,
      blunderControl: 60,
    },
    eloHistory: [{ date: '2026-11-20', elo: 560, accuracy: 70 }],
    recurringWeaknesses: [
      {
        key: 'kingSafety:O-O',
        label: 'Retrasar el enroque en la apertura',
        category: 'kingSafety',
        occurrences: 2,
        lastSeenAt: '2026-11-20T00:00:00.000Z',
        exampleLesson: 'Enrocar antes de lanzar ataques evita que tu rey quede vulnerable.',
      },
    ],
    recurringStrengths: [],
    practicedOpenings: {},
    completedLessonIds: [],
    generatedLessons: [],
    reports: [],
  };
}

function makeSampleGames(): CompactGameSummary[] {
  return [
    {
      gameId: 'g-1',
      playedAt: '2026-11-20T10:00:00.000Z',
      playerColor: 'w',
      opponentElo: 560,
      result: 'loss',
      termination: 'Jaque mate',
      openingId: 'italiana',
      openingName: 'Apertura Italiana',
      totalMoves: 22,
      accuracy: 64,
      eloBefore: 568,
      eloAfter: 560,
      counts: { brilliantOrGood: 6, inaccuracies: 2, mistakes: 1, blunders: 1 },
      learnedMistakes: [
        {
          ply: 11,
          playedSan: 'Ng5',
          bestSan: 'O-O',
          quality: 'Error grave',
          fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
          category: 'kingSafety',
          lesson: 'Fallo en el posicionamiento del caballo: salió al ataque antes de proteger a tu rey con el enroque.',
        },
      ],
      learnedStrengths: [],
      categoryScores: {
        opening: 65,
        tactics: 58,
        kingSafety: 50,
        centerControl: 75,
        endgame: 60,
        blunderControl: 58,
      },
    },
  ];
}

test('diagnoseDrillMistake explains knight rim placement in plain Spanish without algebraic codes', () => {
  const knightDrill = FOUNDATIONAL_LESSONS.find((l) => l.id === 'fund-2-posicionamiento-caballos')?.drills[0];
  assert.ok(knightDrill);

  const feedback = diagnoseDrillMistake(knightDrill, { from: 'g1', to: 'h3' });
  assert.ok(feedback);
  assert.equal(feedback.attemptedFrom, 'g1');
  assert.equal(feedback.attemptedTo, 'h3');
  assert.equal(feedback.recommendedFrom, 'g1');
  assert.equal(feedback.recommendedTo, 'f3');
  assert.ok(feedback.headline.toLowerCase().includes('caballo'));
  assert.ok(!feedback.whatWentWrong.includes('Nh3') && !feedback.whyItFails.includes('Nf3'));
});

test('buildRemedialLessonsFromGames turns real game mistakes into legal drills and detects repeated mistake', () => {
  const profile = makeSampleProfile();
  const games = makeSampleGames();

  const lessons = buildRemedialLessonsFromGames(profile, games);
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].category, 'kingSafety');
  assert.equal(lessons[0].fromRealGames, true);

  const drill = lessons[0].drills[0];
  assert.ok(drill);
  const verify = new Chess(drill.fen);
  const solMove = verify.move({
    from: drill.solutionUci.slice(0, 2),
    to: drill.solutionUci.slice(2, 4),
  });
  assert.ok(solMove, 'Remedial drill solution must be legal');

  // Replaying the exact same mistake Ng5 (f3 -> g5) should flag repeatedGameMistake
  const repeated = diagnoseDrillMistake(drill, { from: 'f3', to: 'g5' });
  assert.ok(repeated);
  assert.equal(repeated.repeatedGameMistake, true);
  assert.equal(repeated.severity, 'critical');
  assert.ok(repeated.headline.toLowerCase().includes('repetiste'));

  const routine = buildTargetedRemedialLesson(profile, games, 'kingSafety');
  assert.ok(routine.drills.length >= 2);
});

test('strict Academy evaluation penalizes mistakes, hints, and auto-solved drills', () => {
  // Clean solve -> 100/100, Dominio Real, +4
  const clean = evaluateLessonPerformance([
    {
      drillId: 'd1',
      wrongAttempts: 0,
      severeMistakes: 0,
      repeatedMistakes: 0,
      usedHint: false,
      autoSolved: false,
      solved: true,
    },
  ]);
  assert.equal(clean.score, 100);
  assert.equal(clean.passed, true);
  assert.equal(clean.gradeLabel, 'Dominio Real');
  assert.equal(clean.ratingDelta, 4);

  // 1 wrong move + hint -> 100 - 22 - 25 = 53 (<75 -> Insuficiente, 0 delta)
  const assisted = evaluateLessonPerformance([
    {
      drillId: 'd1',
      wrongAttempts: 1,
      severeMistakes: 0,
      repeatedMistakes: 0,
      usedHint: true,
      autoSolved: false,
      solved: true,
    },
  ]);
  assert.equal(assisted.score, 53);
  assert.equal(assisted.passed, false);
  assert.equal(assisted.gradeLabel, 'Insuficiente');
  assert.equal(assisted.ratingDelta, 0);

  // Auto-solved drill is capped at 15/100 and fails with -2 penalty even if no wrong attempts
  const autoDrill = evaluateDrillScore({
    drillId: 'd1',
    wrongAttempts: 0,
    severeMistakes: 0,
    repeatedMistakes: 0,
    usedHint: false,
    autoSolved: true,
    solved: true,
  });
  assert.equal(autoDrill.score, 15);

  const failedAuto = evaluateLessonPerformance([
    {
      drillId: 'd1',
      wrongAttempts: 0,
      severeMistakes: 0,
      repeatedMistakes: 0,
      usedHint: false,
      autoSolved: true,
      solved: true,
    },
  ]);
  assert.equal(failedAuto.passed, false);
  assert.equal(failedAuto.gradeLabel, 'Suspendido');
  assert.equal(failedAuto.ratingDelta, -2);
});
