import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CompactGameSummary } from '../../src/chess/types';
import { MemoryStorageService, MemoryValidationError } from './memoryService';

async function withTempMemory(fn: (svc: MemoryStorageService, dir: string) => Promise<void>) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caissa-memory-test-'));
  try {
    const svc = new MemoryStorageService(tmpDir);
    await fn(svc, tmpDir);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

test('memory service rejects path traversal and unsafe profile identifiers', async () => {
  await withTempMemory(async (svc) => {
    await assert.rejects(() => svc.getOrCreateProfile('../../etc/passwd'), MemoryValidationError);
    await assert.rejects(() => svc.getOrCreateProfile('bad/id'), MemoryValidationError);
    await assert.rejects(() => svc.createProfile('valid-id', 'Test').then(() => svc.listAnalyzedGames('../other')), MemoryValidationError);
  });
});

test('memory service persists compact analyzed games in folder and updates weaknesses & ratings', async () => {
  await withTempMemory(async (svc, dir) => {
    const profile = await svc.createProfile('alumno-1', 'Lucía');
    assert.equal(profile.currentElo, 550);
    assert.equal(profile.gamesPlayed, 0);

    const summary: CompactGameSummary = {
      gameId: 'g-100',
      playedAt: new Date().toISOString(),
      playerColor: 'w',
      opponentElo: 580,
      result: 'loss',
      termination: 'Jaque mate',
      openingId: 'italiana',
      openingName: 'Apertura Italiana',
      totalMoves: 22,
      accuracy: 62,
      eloBefore: 550,
      eloAfter: 540,
      counts: { brilliantOrGood: 6, inaccuracies: 2, mistakes: 2, blunders: 1 },
      learnedMistakes: [
        {
          ply: 9,
          playedSan: 'Ng5',
          bestSan: 'O-O',
          quality: 'Error grave',
          fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
          category: 'kingSafety',
          lesson: 'Enroca antes de atacar.',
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
        opening: 70,
        tactics: 58,
        kingSafety: 40,
        centerControl: 76,
        endgame: 60,
        blunderControl: 55,
      },
    };

    const updated = await svc.saveAnalyzedGame('alumno-1', summary);
    assert.equal(updated.gamesPlayed, 1);
    assert.equal(updated.currentElo, 540);
    assert.equal(updated.losses, 1);
    assert.ok(updated.recurringWeaknesses.some((w) => w.category === 'kingSafety'));
    assert.ok(updated.recurringStrengths.some((s) => s.category === 'centerControl'));

    // Verify compact file actually exists in dedicated analyzed-games folder
    const gameFile = path.join(dir, 'analyzed-games', 'alumno-1', 'g-100.json');
    const stat = await fs.stat(gameFile);
    assert.ok(stat.isFile());

    // Failing lesson with auto-solve -> Suspendido, -2 pts, NOT added to completedLessonIds
    const failedLesson = await svc.completeLesson('alumno-1', 'fund-3-seguridad', 'kingSafety', [
      {
        drillId: 'd1',
        wrongAttempts: 2,
        severeMistakes: 1,
        repeatedMistakes: 1,
        usedHint: true,
        autoSolved: true,
        solved: true,
      },
    ]);
    assert.equal(failedLesson.evaluation.passed, false);
    assert.equal(failedLesson.evaluation.gradeLabel, 'Suspendido');
    assert.equal(failedLesson.evaluation.ratingDelta, -2);
    assert.ok(!failedLesson.profile.completedLessonIds.includes('fund-3-seguridad'));
    assert.equal(failedLesson.profile.skillRatings.kingSafety, updated.skillRatings.kingSafety - 2);

    // Passing cleanly boosts the category rating by +4 and marks completed
    const afterLesson = await svc.completeLesson('alumno-1', 'fund-3-seguridad', 'kingSafety', [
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
    assert.ok(afterLesson.profile.completedLessonIds.includes('fund-3-seguridad'));
    assert.equal(afterLesson.evaluation.ratingDelta, 4);
    assert.equal(
      afterLesson.profile.skillRatings.kingSafety,
      failedLesson.profile.skillRatings.kingSafety + 4
    );
    assert.equal(afterLesson.profile.lessonScores?.['fund-3-seguridad']?.attempts, 2);

    // Verify reset clears stored game files cleanly
    const reset = await svc.resetProfile('alumno-1');
    assert.equal(reset.gamesPlayed, 0);
    const gamesAfterReset = await svc.listAnalyzedGames('alumno-1');
    assert.equal(gamesAfterReset.length, 0);
  });
});

test('memory service persists in-progress active game across reloads and clears on completion', async () => {
  await withTempMemory(async (svc, dir) => {
    await svc.createProfile('alumno-refresh', 'Mateo');

    const snapshot = {
      gameId: 'active-01',
      profileId: 'alumno-refresh',
      playerColor: 'w' as const,
      orientation: 'w' as const,
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
      sanHistory: ['e4', 'e5', 'Nf3'],
      fenHistory: [
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
      ],
      lastMove: { from: 'g1', to: 'f3' },
      playerAnalyses: [],
      aiMode: 'adaptive' as const,
      guidedCorrectionMode: true,
      boardViewMode: '2d' as const,
      perspective25D: false,
      boardFinishId: 'nogal-clasico',
      updatedAt: new Date().toISOString(),
    };

    await svc.saveActiveGame('alumno-refresh', snapshot);

    // Simulate page refresh / new service instance reading from disk
    const freshService = new MemoryStorageService(dir);
    const restored = await freshService.getActiveGame('alumno-refresh');
    assert.ok(restored);
    assert.equal(restored.fen, snapshot.fen);
    assert.deepEqual(restored.sanHistory, ['e4', 'e5', 'Nf3']);

    // Clearing removes it cleanly
    await freshService.clearActiveGame('alumno-refresh');
    const afterClear = await freshService.getActiveGame('alumno-refresh');
    assert.equal(afterClear, null);
  });
});

