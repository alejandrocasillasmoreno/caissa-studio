import { Chess } from 'chess.js';
import { FOUNDATIONAL_LESSONS, SKILL_CATEGORY_LABELS } from './curriculum';
import { OPENINGS_LIBRARY } from './openings';
import { buildRemedialLessonsFromGames, buildTargetedRemedialLesson } from './remedial';
import { computeSpacedRepetitionStats } from './spacedRepetition';
import type {
  CoachLesson,
  CompactGameSummary,
  LessonDrill,
  SkillCategory,
  UserLearningProfile,
} from './types';

export interface CaissaRankInfo {
  tierTitle: string;
  nextTierTitle: string;
  minElo: number;
  nextTierElo: number;
  progressPct: number;
}

export interface EvolutionMetrics {
  eloDeltaRecent: number;
  accuracyDeltaRecent: number;
  weakestCategory: SkillCategory;
  weakestRating: number;
  strongestCategory: SkillCategory;
  strongestRating: number;
  totalTrackedMistakes: number;
  masteredMistakeLessons: number;
  realLessonsCount: number;
  unpassedLessonsCount: number;
  blunderRatePerGame: number;
  blunderTrendDelta: number;
  openingsMasteredCount: number;
  dueSpacedCardsCount: number;
  masteredSpacedCardsCount: number;
  spacedTotalCardsCount: number;
  spacedRetentionPct: number;
  whiteGamesCount: number;
  blackGamesCount: number;
  whiteWinRatePct: number | null;
  blackWinRatePct: number | null;
  rankInfo: CaissaRankInfo;
  readinessPaceLabel: 'En aceleración' | 'Progreso estable' | 'Requiere corrección';
}

export interface GameEvolutionPoint {
  index: number;
  label: string;
  fullDate: string;
  openingName: string;
  elo: number;
  accuracy: number;
  errorsPerGame: number;
  result?: 'win' | 'loss' | 'draw';
}

export interface AdaptiveMilestone {
  id: string;
  title: string;
  detail: string;
  progressLabel: string;
  progressPct: number;
  completed: boolean;
  actionTab: 'academy' | 'openings' | 'play';
  targetCategory?: SkillCategory;
  ctaLabel: string;
}

export type NextActionKind =
  | 'retake_failed_lesson'
  | 'flash_real_mistakes'
  | 'targeted_weakness'
  | 'opening_polish'
  | 'play_calibration_game';

export interface OptimalNextAction {
  kind: NextActionKind;
  title: string;
  description: string;
  ctaLabel: string;
  targetCategory: SkillCategory;
  targetLessonId?: string;
  expectedImpact: string;
}

export function computeCaissaRank(elo: number): CaissaRankInfo {
  if (elo < 650) {
    const minElo = 450;
    const nextTierElo = 650;
    return {
      tierTitle: 'Principiante',
      nextTierTitle: 'Aprendiz Táctico',
      minElo,
      nextTierElo,
      progressPct: Math.max(5, Math.min(99, Math.round(((elo - minElo) / (nextTierElo - minElo)) * 100))),
    };
  }
  if (elo < 900) {
    const minElo = 650;
    const nextTierElo = 900;
    return {
      tierTitle: 'Aprendiz Táctico',
      nextTierTitle: 'Jugador de Club',
      minElo,
      nextTierElo,
      progressPct: Math.max(5, Math.min(99, Math.round(((elo - minElo) / (nextTierElo - minElo)) * 100))),
    };
  }
  if (elo < 1200) {
    const minElo = 900;
    const nextTierElo = 1200;
    return {
      tierTitle: 'Jugador de Club',
      nextTierTitle: 'Estratega Avanzado',
      minElo,
      nextTierElo,
      progressPct: Math.max(5, Math.min(99, Math.round(((elo - minElo) / (nextTierElo - minElo)) * 100))),
    };
  }
  const minElo = 1200;
  const nextTierElo = 1600;
  return {
    tierTitle: 'Estratega Avanzado',
    nextTierTitle: 'Maestro Caissa',
    minElo,
    nextTierElo,
    progressPct: Math.max(5, Math.min(100, Math.round(((elo - minElo) / (nextTierElo - minElo)) * 100))),
  };
}

export function computeEvolutionMetrics(
  profile: UserLearningProfile,
  games: CompactGameSummary[]
): EvolutionMetrics {
  const entries = Object.entries(profile.skillRatings) as [SkillCategory, number][];
  const sortedAsc = [...entries].sort((a, b) => a[1] - b[1]);
  const weakestCategory = sortedAsc[0]?.[0] ?? 'tactics';
  const weakestRating = sortedAsc[0]?.[1] ?? 50;
  const strongestCategory = sortedAsc[sortedAsc.length - 1]?.[0] ?? 'opening';
  const strongestRating = sortedAsc[sortedAsc.length - 1]?.[1] ?? 50;

  const history = profile.eloHistory;
  const recentWindow = history.slice(-3);
  const eloDeltaRecent =
    recentWindow.length >= 2 ? recentWindow[recentWindow.length - 1].elo - recentWindow[0].elo : 0;
  const accuracyDeltaRecent =
    recentWindow.length >= 2
      ? recentWindow[recentWindow.length - 1].accuracy - recentWindow[0].accuracy
      : 0;

  const realLessons = buildRemedialLessonsFromGames(profile, games);
  const scores = profile.lessonScores ?? {};

  const totalTrackedMistakes = games.reduce((acc, g) => acc + g.learnedMistakes.length, 0);
  const masteredMistakeLessons = realLessons.filter((l) => {
    const attempt = scores[l.id];
    return Boolean(attempt?.passed && attempt.bestScore >= 85);
  }).length;

  const unpassedLessonsCount = Object.values(scores).filter((s) => !s.passed).length;

  const chronoGames = [...games].sort(
    (a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime()
  );
  const errorsPerGameList = chronoGames.map((g) => g.counts.mistakes + g.counts.blunders);
  const blunderRatePerGame =
    errorsPerGameList.length > 0
      ? Number(
          (errorsPerGameList.reduce((acc, v) => acc + v, 0) / errorsPerGameList.length).toFixed(1)
        )
      : 0;

  let blunderTrendDelta = 0;
  if (errorsPerGameList.length >= 2) {
    const mid = Math.floor(errorsPerGameList.length / 2);
    const firstHalf = errorsPerGameList.slice(0, mid);
    const secondHalf = errorsPerGameList.slice(mid);
    const avgFirst = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
    const avgSecond = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
    blunderTrendDelta = Number((avgSecond - avgFirst).toFixed(1));
  }

  const openingsMasteredCount = Object.values(profile.practicedOpenings).filter(
    (st) => (st.drillsCompleted && (st.bestDrillAccuracy ?? 0) >= 85) || st.lastAccuracy >= 76
  ).length;

  const rankInfo = computeCaissaRank(profile.currentElo);

  let readinessPaceLabel: EvolutionMetrics['readinessPaceLabel'] = 'Progreso estable';
  if (unpassedLessonsCount > 0 || eloDeltaRecent < -10) {
    readinessPaceLabel = 'Requiere corrección';
  } else if (eloDeltaRecent >= 12 || accuracyDeltaRecent >= 5 || blunderTrendDelta <= -0.5) {
    readinessPaceLabel = 'En aceleración';
  }

  const spacedStats = computeSpacedRepetitionStats(profile, games);

  const whiteGames = games.filter((g) => g.playerColor === 'w');
  const blackGames = games.filter((g) => g.playerColor === 'b');
  const whiteWinRatePct =
    whiteGames.length > 0
      ? Math.round(
          (whiteGames.reduce((acc, g) => acc + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0) /
            whiteGames.length) *
            100
        )
      : null;
  const blackWinRatePct =
    blackGames.length > 0
      ? Math.round(
          (blackGames.reduce((acc, g) => acc + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0) /
            blackGames.length) *
            100
        )
      : null;

  return {
    eloDeltaRecent,
    accuracyDeltaRecent,
    weakestCategory,
    weakestRating,
    strongestCategory,
    strongestRating,
    totalTrackedMistakes,
    masteredMistakeLessons,
    realLessonsCount: realLessons.length,
    unpassedLessonsCount,
    blunderRatePerGame,
    blunderTrendDelta,
    openingsMasteredCount,
    dueSpacedCardsCount: spacedStats.dueNowCount,
    masteredSpacedCardsCount: spacedStats.masteredCount,
    spacedTotalCardsCount: spacedStats.totalCards,
    spacedRetentionPct: spacedStats.retentionRatePct,
    whiteGamesCount: whiteGames.length,
    blackGamesCount: blackGames.length,
    whiteWinRatePct,
    blackWinRatePct,
    rankInfo,
    readinessPaceLabel,
  };
}

export function buildGameEvolutionSeries(
  profile: UserLearningProfile,
  games: CompactGameSummary[]
): GameEvolutionPoint[] {
  if (games.length > 0) {
    const chrono = [...games].sort(
      (a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime()
    );
    return chrono.map((g, idx) => ({
      index: idx + 1,
      label: `P${idx + 1}`,
      fullDate: g.playedAt.slice(0, 10),
      openingName: g.openingName,
      elo: g.eloAfter,
      accuracy: g.accuracy,
      errorsPerGame: g.counts.mistakes + g.counts.blunders,
      result: g.result,
    }));
  }

  if (profile.eloHistory.length > 0) {
    return profile.eloHistory.map((pt, idx) => ({
      index: idx + 1,
      label: `P${idx + 1}`,
      fullDate: pt.date,
      openingName: 'Evaluación inicial',
      elo: pt.elo,
      accuracy: pt.accuracy,
      errorsPerGame: 0,
    }));
  }

  return [
    {
      index: 1,
      label: 'Inicio',
      fullDate: profile.createdAt.slice(0, 10),
      openingName: 'Base',
      elo: profile.currentElo,
      accuracy: profile.averageAccuracy,
      errorsPerGame: 0,
    },
  ];
}

export function recommendOpeningForProfile(profile: UserLearningProfile): {
  openingId: string;
  reason: string;
} {
  // 1. Lowest accuracy practiced opening under 74%
  const weakPracticed = OPENINGS_LIBRARY.filter((op) => {
    const st = profile.practicedOpenings[op.id];
    return st && st.lastAccuracy < 74;
  }).sort(
    (a, b) =>
      (profile.practicedOpenings[a.id]?.lastAccuracy ?? 100) -
      (profile.practicedOpenings[b.id]?.lastAccuracy ?? 100)
  );
  if (weakPracticed.length > 0) {
    const target = weakPracticed[0];
    const st = profile.practicedOpenings[target.id];
    return {
      openingId: target.id,
      reason: `Recomendada para reforzar (${st?.lastAccuracy ?? 0}% en tu última partida)`,
    };
  }

  // 2. Unrehearsed opening suited to player's current ELO
  const preferDifficulty = profile.currentElo < 800 ? 'Principiante' : 'Intermedio';
  const unpracticedDrill =
    OPENINGS_LIBRARY.find(
      (op) => op.difficulty === preferDifficulty && !(profile.practicedOpenings[op.id]?.drillsCompleted)
    ) ?? OPENINGS_LIBRARY.find((op) => !(profile.practicedOpenings[op.id]?.drillsCompleted));

  if (unpracticedDrill) {
    return {
      openingId: unpracticedDrill.id,
      reason: `Recomendada para tu nivel (${profile.currentElo} ELO)`,
    };
  }

  return {
    openingId: OPENINGS_LIBRARY[0].id,
    reason: 'Repaso recomendado de repertorio base',
  };
}

export function computeAdaptiveMilestones(
  profile: UserLearningProfile,
  games: CompactGameSummary[]
): AdaptiveMilestone[] {
  const metrics = computeEvolutionMetrics(profile, games);
  const weakLabel = SKILL_CATEGORY_LABELS[metrics.weakestCategory];

  // Goal 1: Master weak skill category >= 75/100
  const weakGoalTarget = 75;
  const weakDone = metrics.weakestRating >= weakGoalTarget;

  // Goal 2: Conquer real-game mistake lessons in Academy
  const realTarget = Math.max(1, metrics.realLessonsCount);
  const realDone = metrics.realLessonsCount > 0 && metrics.masteredMistakeLessons >= realTarget;

  // Goal 3: Opening rehearsal mastery or reduce errors per game <= 1
  const recOpening = recommendOpeningForProfile(profile);
  const openingStats = profile.practicedOpenings[recOpening.openingId];
  const openingMastered = Boolean(
    openingStats?.drillsCompleted && (openingStats.bestDrillAccuracy ?? 0) >= 85
  );

  return [
    {
      id: 'milestone-weak-pillar',
      title: `Subir ${weakLabel} a ${weakGoalTarget}/100`,
      detail: weakDone
        ? '¡Objetivo superado! Tu área más exigida ya alcanza un nivel sólido.'
        : `Tu pilar con mayor margen de subida está en ${metrics.weakestRating}/100.`,
      progressLabel: `${Math.min(weakGoalTarget, metrics.weakestRating)}/${weakGoalTarget} pts`,
      progressPct: Math.min(100, Math.round((metrics.weakestRating / weakGoalTarget) * 100)),
      completed: weakDone,
      actionTab: 'academy',
      targetCategory: metrics.weakestCategory,
      ctaLabel: 'Entrenar área',
    },
    {
      id: 'milestone-real-mistakes',
      title: 'Superar fallos de tus partidas reales (≥85%)',
      detail:
        metrics.realLessonsCount === 0
          ? 'Juega y analiza una partida para extraer ejercicios exactos de tus decisiones.'
          : 'Aprobar tus lecciones reales en Academia confirma que corregiste el patrón.',
      progressLabel:
        metrics.realLessonsCount === 0
          ? '0/1 partida'
          : `${metrics.masteredMistakeLessons}/${metrics.realLessonsCount} bloques`,
      progressPct:
        metrics.realLessonsCount === 0
          ? 0
          : Math.min(100, Math.round((metrics.masteredMistakeLessons / realTarget) * 100)),
      completed: realDone,
      actionTab: metrics.realLessonsCount === 0 ? 'play' : 'academy',
      targetCategory: metrics.weakestCategory,
      ctaLabel: metrics.realLessonsCount === 0 ? 'Jugar partida' : 'Ir a errores reales',
    },
    {
      id: 'milestone-opening-mastery',
      title: 'Ensayar secuencia de apertura con ≥85% de acierto',
      detail: openingMastered
        ? 'Completaste un ensayo limpio en tu repertorio recomendado.'
        : 'Usa el modo «Ensayar secuencia» en Aperturas para fijar tus primeras jugadas sin dudas.',
      progressLabel: openingMastered
        ? `${openingStats?.bestDrillAccuracy ?? 100}%`
        : `${metrics.openingsMasteredCount} dominadas`,
      progressPct: openingMastered ? 100 : Math.min(80, metrics.openingsMasteredCount * 40),
      completed: openingMastered,
      actionTab: 'openings',
      ctaLabel: 'Ensayar apertura',
    },
  ];
}

export function computeOptimalNextAction(
  profile: UserLearningProfile,
  games: CompactGameSummary[]
): OptimalNextAction {
  const metrics = computeEvolutionMetrics(profile, games);
  const scores = profile.lessonScores ?? {};

  // 1. Highest ROI: repeat any failed or below-threshold lesson right away
  const failedEntry = Object.entries(scores).find(([, summary]) => !summary.passed);
  if (failedEntry) {
    const [lessonId, summary] = failedEntry;
    const matchedLesson = [...profile.generatedLessons, ...FOUNDATIONAL_LESSONS].find(
      (l) => l.id === lessonId
    );
    const cat = matchedLesson?.category ?? metrics.weakestCategory;
    return {
      kind: 'retake_failed_lesson',
      title: `Supera tu lección pendiente (${summary.lastScore}/100)`,
      description:
        'Aprobar esta clase sin usar pistas consolida el patrón donde fallaste recientemente y desbloquea subida directa de dominio.',
      ctaLabel: 'Repetir lección pendiente',
      targetCategory: cat,
      targetLessonId: lessonId,
      expectedImpact: '+2 a +6 pts en tu área más débil',
    };
  }

  // 2. Overdue SM-2 spaced repetition cards or unmastered real-game mistakes
  const realLessons = buildRemedialLessonsFromGames(profile, games);
  const pendingRealLesson = realLessons.find((l) => {
    const sc = scores[l.id];
    return !sc || !sc.passed || sc.bestScore < 85;
  });

  if (metrics.dueSpacedCardsCount > 0) {
    return {
      kind: 'flash_real_mistakes',
      title: `Repasa ${metrics.dueSpacedCardsCount} ${metrics.dueSpacedCardsCount === 1 ? 'error pendiente' : 'errores pendientes'} hoy (SM-2)`,
      description:
        'Tu sistema de repetición espaciada ha programado estas posiciones justo antes de que se olviden para consolidarlas a largo plazo.',
      ctaLabel: 'Iniciar Repaso Inteligente',
      targetCategory: pendingRealLesson?.category ?? metrics.weakestCategory,
      targetLessonId: pendingRealLesson?.id,
      expectedImpact: 'Retención duradera de tus fallos reales',
    };
  }

  if (pendingRealLesson) {
    return {
      kind: 'flash_real_mistakes',
      title: `Corrige tus errores reales en ${SKILL_CATEGORY_LABELS[pendingRealLesson.category]}`,
      description:
        'Practicar exactamente las posiciones reales donde perdiste ventaja evita repetir el mismo fallo en tus próximas partidas.',
      ctaLabel: 'Iniciar Sesión Relámpago',
      targetCategory: pendingRealLesson.category,
      targetLessonId: pendingRealLesson.id,
      expectedImpact: 'Elimina errores repetidos en partida real',
    };
  }

  // 3. Low rating in a core pillar (< 65) -> targeted remedial routine
  if (metrics.weakestRating < 65) {
    return {
      kind: 'targeted_weakness',
      title: `Refuerza ${SKILL_CATEGORY_LABELS[metrics.weakestCategory]} (${metrics.weakestRating}/100)`,
      description: `Tu punto de mayor margen de crecimiento es ${SKILL_CATEGORY_LABELS[metrics.weakestCategory].toLowerCase()}. Una serie dirigida elevará tu precisión global.`,
      ctaLabel: 'Entrenar área más débil',
      targetCategory: metrics.weakestCategory,
      expectedImpact: '+4 a +6 pts de dominio táctico',
    };
  }

  // 4. Low opening accuracy check
  const weakOpening = Object.entries(profile.practicedOpenings).find(([, st]) => st.lastAccuracy < 68);
  if (weakOpening) {
    return {
      kind: 'opening_polish',
      title: 'Pulir tu repertorio de apertura',
      description:
        'Tu última partida con una de tus aperturas quedó por debajo del 68% de precisión. Repasar los planes clave te dará ventaja desde el inicio.',
      ctaLabel: 'Practicar en Aperturas',
      targetCategory: 'opening',
      expectedImpact: 'Salir del inicio con ventaja clara',
    };
  }

  // 5. Ready to test gains in an adaptive ELO game
  return {
    kind: 'play_calibration_game',
    title: 'Pon a prueba tu progreso contra la IA adaptativa',
    description:
      'Tus áreas principales están equilibradas. Juega una partida con Corrección en Vivo activa para consolidar tu nuevo nivel ELO.',
    ctaLabel: 'Jugar partida de consolidación',
    targetCategory: metrics.weakestCategory,
    expectedImpact: 'Recalibración rápida de tu ELO real',
  };
}

export function buildSpeedDrillSession(
  profile: UserLearningProfile,
  games: CompactGameSummary[]
): CoachLesson {
  const realLessons = buildRemedialLessonsFromGames(profile, games);
  const scores = profile.lessonScores ?? {};
  const metrics = computeEvolutionMetrics(profile, games);

  const selectedDrills: LessonDrill[] = [];
  const seenFens = new Set<string>();

  // Prioritize unmastered real-game drills first
  for (const rl of realLessons) {
    const attempt = scores[rl.id];
    const priority = !attempt || !attempt.passed || attempt.bestScore < 85;
    if (!priority) continue;
    for (const d of rl.drills) {
      if (selectedDrills.length >= 4) break;
      if (!seenFens.has(d.fen)) {
        try {
          // Ensure drill FEN is parseable
          new Chess(d.fen);
          seenFens.add(d.fen);
          selectedDrills.push(d);
        } catch {
          // ignore malformed fen
        }
      }
    }
    if (selectedDrills.length >= 4) break;
  }

  // Fill remaining slots from targeted remedial drills in the weakest category
  if (selectedDrills.length < 4) {
    const fallback = buildTargetedRemedialLesson(profile, games, metrics.weakestCategory);
    for (const d of fallback.drills) {
      if (selectedDrills.length >= 4) break;
      if (!seenFens.has(d.fen)) {
        seenFens.add(d.fen);
        selectedDrills.push(d);
      }
    }
  }

  // Ensure at least 3 drills using foundational drills if profile is brand new
  if (selectedDrills.length < 3) {
    for (const l of FOUNDATIONAL_LESSONS) {
      for (const d of l.drills) {
        if (selectedDrills.length >= 4) break;
        if (!seenFens.has(d.fen)) {
          seenFens.add(d.fen);
          selectedDrills.push(d);
        }
      }
      if (selectedDrills.length >= 4) break;
    }
  }

  const focusCat = realLessons[0]?.category ?? metrics.weakestCategory;

  return {
    id: `flash-${focusCat}-${Date.now()}`,
    title: `Sesión Relámpago: ${SKILL_CATEGORY_LABELS[focusCat]}`,
    category: focusCat,
    difficulty: 'Personalizada',
    targetWeakness:
      profile.recurringWeaknesses[0]?.label ?? `Aceleración en ${SKILL_CATEGORY_LABELS[focusCat]}`,
    summary:
      'Entrenamiento intensivo de repetición espaciada: resuelve tus posiciones críticas reales sin ayudas para fijar el patrón correcto a la primera.',
    keyTakeaways: [
      'Calcula las amenazas del rival antes de mover cualquier pieza.',
      'Prioriza la seguridad de tu rey y comprueba que ninguna pieza quede sin defensa.',
      'Resuelve la serie sin pistas para obtener Dominio Real (+6 pts).',
    ],
    drills: selectedDrills.slice(0, 4),
    fromRealGames: realLessons.length > 0,
    createdAt: new Date().toISOString(),
  };
}
