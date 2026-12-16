import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGameSummaryToProfile,
  applyLessonCompletionToProfile,
  applyOpeningDrillToProfile,
  applySpacedReviewResultsToProfile,
  createDefaultProfile,
} from './profileMemory';
import type { CompactGameSummary } from './types';

test('applyGameSummaryToProfile updates ELO, averages, skill EMA, and deduplicates patterns by category', () => {
  const base = createDefaultProfile('u1', 'Alex', '2026-01-01T10:00:00.000Z');
  const summary: CompactGameSummary = {
    gameId: 'g1',
    playedAt: '2026-01-02T10:00:00.000Z',
    playerColor: 'w',
    opponentElo: 580,
    result: 'win',
    termination: 'Jaque mate',
    openingId: 'italiana',
    openingName: 'Apertura Italiana',
    totalMoves: 28,
    accuracy: 84,
    eloBefore: 550,
    eloAfter: 572,
    counts: { brilliantOrGood: 10, inaccuracies: 1, mistakes: 1, blunders: 0 },
    learnedMistakes: [
      {
        ply: 11,
        playedSan: 'Ng5',
        bestSan: 'O-O',
        quality: 'Error',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
        category: 'kingSafety',
        lesson: 'Enroca antes de atacar.',
      },
      {
        ply: 15,
        playedSan: 'h4',
        bestSan: 'O-O',
        quality: 'Error',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
        category: 'kingSafety',
        lesson: 'Protege al rey en el flanco.',
      },
    ],
    learnedStrengths: [
      {
        ply: 3,
        playedSan: 'Nf3',
        bestSan: 'Nf3',
        quality: 'Excelente',
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
        category: 'centerControl',
        lesson: 'Buen control central.',
      },
    ],
    categoryScores: {
      opening: 86,
      tactics: 80,
      kingSafety: 62,
      centerControl: 90,
      endgame: 82,
      blunderControl: 78,
    },
  };

  const updated = applyGameSummaryToProfile(base, summary);
  assert.equal(updated.gamesPlayed, 1);
  assert.equal(updated.wins, 1);
  assert.equal(updated.currentElo, 572);
  assert.equal(updated.averageAccuracy, 84);
  assert.equal(updated.skillRatings.centerControl, Math.round(52 * 0.65 + 90 * 0.35));
  assert.equal(updated.recurringWeaknesses.length, 1);
  assert.equal(updated.recurringWeaknesses[0].occurrences, 2);
  assert.equal(updated.practicedOpenings.italiana.attempts, 1);
  assert.equal(updated.spacedCards?.length, 1);

  const reviewed = applySpacedReviewResultsToProfile(
    updated,
    [
      {
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
        metrics: {
          drillId: 'd1',
          wrongAttempts: 0,
          severeMistakes: 0,
          repeatedMistakes: 0,
          usedHint: false,
          autoSolved: false,
          solved: true,
        },
      },
    ],
    [summary],
    '2026-01-03T10:00:00.000Z'
  );
  assert.equal(reviewed.spacedCards?.[0].repetitions, 1);
  assert.equal(reviewed.spacedCards?.[0].intervalDays, 2);
});

test('applyLessonCompletionToProfile awards remedial mastery bonus and blocks repeat completion inflation', () => {
  const base = createDefaultProfile('u1', 'Alex');
  const first = applyLessonCompletionToProfile(base, 'real-errors-tactics', 'tactics', [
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

  assert.equal(first.evaluation.passed, true);
  assert.equal(first.evaluation.ratingDelta, 6);
  assert.equal(first.profile.skillRatings.tactics, 51);
  assert.ok(first.profile.completedLessonIds.includes('real-errors-tactics'));

  // Repeating an already-passed lesson does not inflate skill rating again
  const repeat = applyLessonCompletionToProfile(first.profile, 'real-errors-tactics', 'tactics', [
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
  assert.equal(repeat.evaluation.ratingDelta, 0);
  assert.equal(repeat.profile.skillRatings.tactics, 51);
  assert.equal(repeat.profile.lessonScores?.['real-errors-tactics']?.attempts, 2);
});

test('applyOpeningDrillToProfile boosts opening rating only once when mastered >= 85%', () => {
  const base = createDefaultProfile('u1', 'Alex');
  const first = applyOpeningDrillToProfile(base, 'italiana', 92);
  assert.equal(first.skillRatings.opening, 52);
  assert.equal(first.practicedOpenings.italiana.drillsCompleted, 1);
  assert.equal(first.practicedOpenings.italiana.bestDrillAccuracy, 92);

  const second = applyOpeningDrillToProfile(first, 'italiana', 100);
  assert.equal(second.skillRatings.opening, 52);
  assert.equal(second.practicedOpenings.italiana.drillsCompleted, 2);
  assert.equal(second.practicedOpenings.italiana.bestDrillAccuracy, 100);
});
