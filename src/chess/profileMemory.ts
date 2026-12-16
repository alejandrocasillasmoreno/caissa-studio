import { evaluateLessonPerformance } from './remedial';
import {
  deriveSm2QualityFromMetrics,
  enrollGameMistakesIntoCards,
  scheduleCardReview,
  syncSpacedCardsWithGames,
} from './spacedRepetition';
import type {
  CoachLesson,
  CompactGameSummary,
  LessonAttemptSummary,
  LessonDrillMetrics,
  LessonEvaluationResult,
  ProgressReport,
  SkillCategory,
  SkillPatternCount,
  UserLearningProfile,
} from './types';

export function createDefaultProfile(
  profileId: string,
  displayName = 'Aprendiz Caissa',
  nowIso: string = new Date().toISOString()
): UserLearningProfile {
  return {
    profileId,
    displayName,
    createdAt: nowIso,
    updatedAt: nowIso,
    currentElo: 550,
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    averageAccuracy: 0,
    skillRatings: {
      opening: 50,
      tactics: 45,
      kingSafety: 50,
      centerControl: 52,
      endgame: 44,
      blunderControl: 46,
    },
    eloHistory: [{ date: nowIso.slice(0, 10), elo: 550, accuracy: 68 }],
    recurringWeaknesses: [],
    recurringStrengths: [],
    practicedOpenings: {},
    completedLessonIds: [],
    lessonScores: {},
    spacedCards: [],
    generatedLessons: [],
    reports: [],
  };
}

export function describeWeaknessForCategory(category: SkillCategory): string {
  switch (category) {
    case 'opening':
      return 'Desarrollo impreciso en la apertura';
    case 'tactics':
      return 'Omitir golpes tácticos o capturas';
    case 'kingSafety':
      return 'Descuidar el enroque y seguridad del rey';
    case 'centerControl':
      return 'Ceder el control del centro';
    case 'endgame':
      return 'Imprecisiones en técnica de finales';
    case 'blunderControl':
      return 'Dejar piezas sin defensa (piezas colgadas)';
  }
}

export function describeStrengthForCategory(category: SkillCategory): string {
  switch (category) {
    case 'opening':
      return 'Orden sólido de desarrollo en apertura';
    case 'tactics':
      return 'Buen cálculo táctico y capturas limpias';
    case 'kingSafety':
      return 'Protección oportuna del rey con enroque';
    case 'centerControl':
      return 'Buen control de casillas centrales';
    case 'endgame':
      return 'Buena conversión en finales';
    case 'blunderControl':
      return 'Juego cuidadoso sin piezas colgadas';
  }
}

export function mergeSkillPattern(
  list: SkillPatternCount[],
  category: SkillCategory,
  label: string,
  lesson: string,
  timestamp: string,
  limit = 8
): SkillPatternCount[] {
  const key = `${category}:${label.toLowerCase().slice(0, 32)}`;
  const idx = list.findIndex((p) => p.category === category);
  if (idx >= 0) {
    const updated = [...list];
    updated[idx] = {
      ...updated[idx],
      occurrences: updated[idx].occurrences + 1,
      lastSeenAt: timestamp,
      exampleLesson: lesson || updated[idx].exampleLesson,
    };
    return updated.sort((a, b) => b.occurrences - a.occurrences).slice(0, limit);
  }
  return [
    ...list,
    {
      key,
      label,
      category,
      occurrences: 1,
      lastSeenAt: timestamp,
      exampleLesson: lesson,
    },
  ]
    .sort((a, b) => b.occurrences - a.occurrences)
    .slice(0, limit);
}

export function applyGameSummaryToProfile(
  profile: UserLearningProfile,
  summary: CompactGameSummary
): UserLearningProfile {
  const totalGames = profile.gamesPlayed + 1;
  const avgAccuracy = Math.round(
    (profile.averageAccuracy * profile.gamesPlayed + summary.accuracy) / totalGames
  );

  const updatedSkillRatings = { ...profile.skillRatings };
  (Object.keys(updatedSkillRatings) as SkillCategory[]).forEach((cat) => {
    const prev = updatedSkillRatings[cat] ?? 50;
    const incoming = summary.categoryScores[cat] ?? summary.accuracy;
    updatedSkillRatings[cat] = Math.round(prev * 0.65 + incoming * 0.35);
  });

  let weaknesses = profile.recurringWeaknesses.map((w) => ({ ...w }));
  for (const mistake of summary.learnedMistakes) {
    weaknesses = mergeSkillPattern(
      weaknesses,
      mistake.category,
      describeWeaknessForCategory(mistake.category),
      mistake.lesson,
      summary.playedAt,
      8
    );
  }

  let strengths = profile.recurringStrengths.map((s) => ({ ...s }));
  for (const strength of summary.learnedStrengths) {
    strengths = mergeSkillPattern(
      strengths,
      strength.category,
      describeStrengthForCategory(strength.category),
      strength.lesson,
      summary.playedAt,
      8
    );
  }

  const openingKey = summary.openingId || summary.openingName;
  const prevOp = profile.practicedOpenings[openingKey];
  const practicedOpenings = {
    ...profile.practicedOpenings,
    [openingKey]: {
      ...prevOp,
      attempts: (prevOp?.attempts ?? 0) + 1,
      lastAccuracy: summary.accuracy,
    },
  };

  const updatedSpacedCards = enrollGameMistakesIntoCards(
    profile.spacedCards ?? [],
    summary,
    summary.playedAt
  );

  return {
    ...profile,
    updatedAt: summary.playedAt,
    currentElo: summary.eloAfter,
    gamesPlayed: totalGames,
    wins: profile.wins + (summary.result === 'win' ? 1 : 0),
    losses: profile.losses + (summary.result === 'loss' ? 1 : 0),
    draws: profile.draws + (summary.result === 'draw' ? 1 : 0),
    averageAccuracy: avgAccuracy,
    skillRatings: updatedSkillRatings,
    eloHistory: [
      ...profile.eloHistory.slice(-24),
      { date: summary.playedAt.slice(0, 10), elo: summary.eloAfter, accuracy: summary.accuracy },
    ],
    recurringWeaknesses: weaknesses,
    recurringStrengths: strengths,
    practicedOpenings,
    spacedCards: updatedSpacedCards,
  };
}

export function applyLessonCompletionToProfile(
  profile: UserLearningProfile,
  lessonId: string,
  category: SkillCategory,
  drillMetrics?: LessonDrillMetrics[],
  nowIso: string = new Date().toISOString()
): { profile: UserLearningProfile; evaluation: LessonEvaluationResult } {
  const evaluation: LessonEvaluationResult =
    Array.isArray(drillMetrics) && drillMetrics.length > 0
      ? evaluateLessonPerformance(drillMetrics)
      : {
          score: 100,
          gradeLabel: 'Dominio Real',
          passed: true,
          ratingDelta: 4,
          drillScores: [],
          critique: 'Evaluación perfecta sin errores ni ayudas.',
          deductionsSummary: ['0 penalizaciones · Serie perfecta sin ayudas'],
        };

  const completedSet = new Set(profile.completedLessonIds);
  const newlyCompleted = evaluation.passed && !completedSet.has(lessonId);
  if (evaluation.passed) {
    completedSet.add(lessonId);
  }

  const isRemedialMastery =
    (lessonId.startsWith('real-errors-') ||
      lessonId.startsWith('rutina-') ||
      lessonId.startsWith('flash-')) &&
    evaluation.score >= 95;
  const effectiveGain = isRemedialMastery
    ? Math.max(evaluation.ratingDelta, 6)
    : evaluation.ratingDelta;

  const updatedRatings = { ...profile.skillRatings };
  const currentRating = updatedRatings[category] ?? 50;
  const appliedDelta =
    evaluation.ratingDelta < 0
      ? evaluation.ratingDelta
      : newlyCompleted
        ? effectiveGain
        : 0;
  updatedRatings[category] = Math.max(10, Math.min(99, currentRating + appliedDelta));

  const prevScores = profile.lessonScores ?? {};
  const prevEntry = prevScores[lessonId];
  const nextEntry: LessonAttemptSummary = {
    bestScore: Math.max(prevEntry?.bestScore ?? 0, evaluation.score),
    lastScore: evaluation.score,
    gradeLabel: evaluation.gradeLabel,
    attempts: (prevEntry?.attempts ?? 0) + 1,
    passed: Boolean(prevEntry?.passed || evaluation.passed),
    lastUpdatedAt: nowIso,
  };

  const updated: UserLearningProfile = {
    ...profile,
    updatedAt: nowIso,
    completedLessonIds: Array.from(completedSet),
    lessonScores: {
      ...prevScores,
      [lessonId]: nextEntry,
    },
    generatedLessons: profile.generatedLessons.map((l) =>
      l.id === lessonId && evaluation.passed ? { ...l, completed: true } : l
    ),
    skillRatings: updatedRatings,
  };

  return {
    profile: updated,
    evaluation: {
      ...evaluation,
      ratingDelta: appliedDelta,
    },
  };
}

export function applyOpeningDrillToProfile(
  profile: UserLearningProfile,
  openingId: string,
  accuracy: number,
  nowIso: string = new Date().toISOString()
): UserLearningProfile {
  const clampedAcc = Math.max(0, Math.min(100, Math.round(accuracy)));
  const prev = profile.practicedOpenings[openingId];
  const wasMastered = Boolean(prev?.drillsCompleted && (prev.bestDrillAccuracy ?? 0) >= 85);
  const nowMastered = clampedAcc >= 85;

  const practicedOpenings = {
    ...profile.practicedOpenings,
    [openingId]: {
      attempts: prev?.attempts ?? 0,
      lastAccuracy: prev?.lastAccuracy ?? clampedAcc,
      drillsCompleted: (prev?.drillsCompleted ?? 0) + 1,
      bestDrillAccuracy: Math.max(prev?.bestDrillAccuracy ?? 0, clampedAcc),
      lastDrillAt: nowIso,
    },
  };

  const updatedRatings = { ...profile.skillRatings };
  if (!wasMastered && nowMastered) {
    updatedRatings.opening = Math.min(99, (updatedRatings.opening ?? 50) + 2);
  }

  return {
    ...profile,
    updatedAt: nowIso,
    practicedOpenings,
    skillRatings: updatedRatings,
  };
}

export function applyGeneratedLessonToProfile(
  profile: UserLearningProfile,
  lesson: CoachLesson,
  nowIso: string = new Date().toISOString()
): UserLearningProfile {
  return {
    ...profile,
    updatedAt: nowIso,
    generatedLessons: [
      lesson,
      ...profile.generatedLessons.filter((l) => l.id !== lesson.id),
    ].slice(0, 12),
  };
}

export function applyProgressReportToProfile(
  profile: UserLearningProfile,
  report: ProgressReport,
  nowIso: string = new Date().toISOString()
): UserLearningProfile {
  return {
    ...profile,
    updatedAt: nowIso,
    reports: [report, ...profile.reports].slice(0, 10),
  };
}

export function applySpacedReviewResultsToProfile(
  profile: UserLearningProfile,
  drillOutcomes: { fen: string; metrics: LessonDrillMetrics }[],
  games: CompactGameSummary[] = [],
  nowIso: string = new Date().toISOString()
): UserLearningProfile {
  const syncedCards = syncSpacedCardsWithGames(profile, games, nowIso);
  if (syncedCards.length === 0 || drillOutcomes.length === 0) {
    return syncedCards.length !== (profile.spacedCards?.length ?? 0)
      ? { ...profile, spacedCards: syncedCards, updatedAt: nowIso }
      : profile;
  }

  const outcomeByFen = new Map<string, LessonDrillMetrics>();
  for (const item of drillOutcomes) {
    if (item.fen && item.metrics) {
      outcomeByFen.set(item.fen, item.metrics);
    }
  }

  const updatedCards = syncedCards.map((card) => {
    const m = outcomeByFen.get(card.fen);
    if (!m) return card;
    return scheduleCardReview(card, deriveSm2QualityFromMetrics(m), nowIso);
  });

  return {
    ...profile,
    updatedAt: nowIso,
    spacedCards: updatedCards,
  };
}
