import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultProfile } from './profileMemory';
import {
  buildSpacedRepetitionLesson,
  computeSpacedRepetitionStats,
  deriveSm2QualityFromMetrics,
  enrollGameMistakesIntoCards,
  formatNextReviewLabel,
  scheduleCardReview,
} from './spacedRepetition';
import type { CompactGameSummary, SpacedReviewCard } from './types';

const SAMPLE_GAME: CompactGameSummary = {
  gameId: 'g-sr-1',
  playedAt: '2026-12-01T10:00:00.000Z',
  playerColor: 'w',
  opponentElo: 580,
  result: 'loss',
  termination: 'Jaque mate',
  openingId: 'italiana',
  openingName: 'Apertura Italiana',
  totalMoves: 22,
  accuracy: 66,
  eloBefore: 560,
  eloAfter: 550,
  counts: { brilliantOrGood: 6, inaccuracies: 2, mistakes: 1, blunders: 1 },
  learnedMistakes: [
    {
      ply: 11,
      playedSan: 'Ng5',
      bestSan: 'O-O',
      quality: 'Error grave',
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
      category: 'kingSafety',
      lesson: 'Enroca antes de lanzar un ataque prematuro.',
    },
  ],
  learnedStrengths: [],
  categoryScores: {
    opening: 70,
    tactics: 55,
    kingSafety: 44,
    centerControl: 74,
    endgame: 60,
    blunderControl: 58,
  },
};

test('SM-2 scheduler expands interval on clean recalls and resets immediately on relapse', () => {
  const cards = enrollGameMistakesIntoCards([], SAMPLE_GAME, '2026-12-01T10:00:00.000Z');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].solutionSan, 'O-O');
  assert.equal(cards[0].intervalDays, 0);

  // First clean pass (q=5): interval -> 2 days
  const r1 = scheduleCardReview(cards[0], 5, '2026-12-01T12:00:00.000Z');
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.intervalDays, 2);
  assert.ok(r1.easeFactor >= 2.5);

  // Second clean pass (q=5): interval -> 6 days
  const r2 = scheduleCardReview(r1, 5, '2026-12-03T12:00:00.000Z');
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.intervalDays, 6);

  // Third clean pass (q=5): interval >= 15 days
  const r3 = scheduleCardReview(r2, 5, '2026-12-09T12:00:00.000Z');
  assert.equal(r3.repetitions, 3);
  assert.ok(r3.intervalDays >= 14);
  assert.ok(formatNextReviewLabel(r3.nextReviewAt, '2026-12-09T12:00:00.000Z').includes('en'));

  // Failure / repeat mistake (q=1): resets interval to 0 and increments lapses
  const failed = scheduleCardReview(r3, 1, '2026-12-24T12:00:00.000Z');
  assert.equal(failed.repetitions, 0);
  assert.equal(failed.intervalDays, 0);
  assert.equal(failed.lapses, 1);
});

test('deriveSm2QualityFromMetrics strictly grades mistakes, hints, and clean solves', () => {
  assert.equal(
    deriveSm2QualityFromMetrics({
      drillId: 'd1',
      wrongAttempts: 0,
      severeMistakes: 0,
      repeatedMistakes: 0,
      usedHint: false,
      autoSolved: false,
      solved: true,
    }),
    5
  );
  assert.equal(
    deriveSm2QualityFromMetrics({
      drillId: 'd1',
      wrongAttempts: 1,
      severeMistakes: 0,
      repeatedMistakes: 0,
      usedHint: true,
      autoSolved: false,
      solved: true,
    }),
    3
  );
  assert.equal(
    deriveSm2QualityFromMetrics({
      drillId: 'd1',
      wrongAttempts: 1,
      severeMistakes: 0,
      repeatedMistakes: 1,
      usedHint: false,
      autoSolved: false,
      solved: true,
    }),
    2
  );
});

test('computeSpacedRepetitionStats and buildSpacedRepetitionLesson prioritize overdue cards', () => {
  const profile = createDefaultProfile('u-sr', 'Test', '2026-12-01T00:00:00.000Z');
  const dueCard: SpacedReviewCard = {
    id: 'card-due',
    fen: SAMPLE_GAME.learnedMistakes[0].fen,
    playerColor: 'w',
    solutionUci: 'e1g1',
    solutionSan: 'O-O',
    previousMistakeSan: 'Ng5',
    category: 'kingSafety',
    openingName: 'Apertura Italiana',
    lesson: SAMPLE_GAME.learnedMistakes[0].lesson,
    repetitions: 1,
    intervalDays: 2,
    easeFactor: 2.5,
    lapses: 0,
    lastQuality: 5,
    createdAt: '2026-12-01T00:00:00.000Z',
    nextReviewAt: '2026-12-05T00:00:00.000Z',
  };
  const futureMastered: SpacedReviewCard = {
    ...dueCard,
    id: 'card-mastered',
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    solutionUci: 'g1f3',
    solutionSan: 'Nf3',
    repetitions: 3,
    intervalDays: 14,
    nextReviewAt: '2026-12-28T00:00:00.000Z',
  };

  profile.spacedCards = [futureMastered, dueCard];
  const stats = computeSpacedRepetitionStats(profile, [], '2026-12-10T00:00:00.000Z');
  assert.equal(stats.totalCards, 2);
  assert.equal(stats.dueNowCount, 1);
  assert.equal(stats.masteredCount, 1);
  assert.equal(stats.retentionRatePct, 100);

  const lesson = buildSpacedRepetitionLesson(profile, [], '2026-12-10T00:00:00.000Z');
  assert.ok(lesson.id.startsWith('sm2-repaso-'));
  assert.equal(lesson.drills[0].cardId, 'card-due');
  assert.equal(lesson.drills[0].solutionSan, 'O-O');
});
