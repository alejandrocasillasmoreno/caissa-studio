import { Chess } from 'chess.js';
import { FOUNDATIONAL_LESSONS, SKILL_CATEGORY_LABELS } from './curriculum';
import type {
  CoachLesson,
  CompactGameSummary,
  LessonDrill,
  LessonDrillMetrics,
  SkillCategory,
  SpacedReviewCard,
  UserLearningProfile,
} from './types';

const DAY_MS = 86_400_000;

function stableCardIdFromFen(fen: string): string {
  let hash = 2166136261;
  for (let i = 0; i < fen.length; i++) {
    hash ^= fen.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sr-${(hash >>> 0).toString(36)}`;
}

export function addDaysIso(isoTimestamp: string, days: number): string {
  const baseMs = Date.parse(isoTimestamp) || Date.now();
  return new Date(baseMs + days * DAY_MS).toISOString();
}

export function formatNextReviewLabel(nextReviewAt: string, nowIso: string = new Date().toISOString()): string {
  const nowMs = Date.parse(nowIso) || Date.now();
  const nextMs = Date.parse(nextReviewAt) || nowMs;
  const diffDays = Math.round((nextMs - nowMs) / DAY_MS);
  if (diffDays <= 0) return 'Para repasar hoy';
  if (diffDays === 1) return 'Próximo repaso: mañana';
  return `Próximo repaso: en ${diffDays} días`;
}

/**
 * Pure SM-2 spaced repetition update.
 * quality: 0..5 (5 = clean 1st-try pass without hint, 3 = solved with minor slip/hint, <=2 = failed/reset)
 */
export function scheduleCardReview(
  card: SpacedReviewCard,
  quality: number,
  nowIso: string = new Date().toISOString()
): SpacedReviewCard {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  let easeFactor = card.easeFactor || 2.5;
  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  easeFactor = Math.max(1.3, Number(easeFactor.toFixed(2)));

  let repetitions = card.repetitions || 0;
  let intervalDays = card.intervalDays || 0;
  let lapses = card.lapses || 0;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 0;
    lapses += 1;
  } else {
    repetitions += 1;
    if (repetitions === 1) {
      intervalDays = q >= 5 ? 2 : 1;
    } else if (repetitions === 2) {
      intervalDays = q >= 4 ? 6 : 3;
    } else {
      intervalDays = Math.max(1, Math.round(intervalDays * easeFactor));
    }
  }

  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    lapses,
    lastQuality: q,
    lastReviewedAt: nowIso,
    nextReviewAt: addDaysIso(nowIso, intervalDays),
  };
}

export function deriveSm2QualityFromMetrics(metrics: LessonDrillMetrics): number {
  if (!metrics.solved || metrics.autoSolved) return 1;
  if (metrics.repeatedMistakes > 0 || metrics.severeMistakes > 0) return 2;
  if (metrics.wrongAttempts === 0 && !metrics.usedHint) return 5;
  if (metrics.wrongAttempts <= 1 && !metrics.usedHint) return 4;
  return 3;
}

export function enrollGameMistakesIntoCards(
  existingCards: SpacedReviewCard[] = [],
  summary: CompactGameSummary,
  nowIso: string = summary.playedAt || new Date().toISOString()
): SpacedReviewCard[] {
  const byFen = new Map<string, SpacedReviewCard>();
  for (const c of existingCards) {
    byFen.set(c.fen, { ...c });
  }

  for (const m of summary.learnedMistakes) {
    if (!m.fen) continue;
    try {
      const chess = new Chess(m.fen);
      const bestMove = chess.move(m.bestSan);
      if (!bestMove) continue;
      const solutionUci = `${bestMove.from}${bestMove.to}${bestMove.promotion ?? ''}`;
      const existing = byFen.get(m.fen);
      if (existing) {
        // Repeating a mistake in a real game resets its interval back to due today
        byFen.set(m.fen, {
          ...existing,
          lapses: existing.lapses + 1,
          repetitions: 0,
          intervalDays: 0,
          nextReviewAt: nowIso,
          lesson: m.lesson || existing.lesson,
          sourceGameId: summary.gameId,
        });
      } else {
        byFen.set(m.fen, {
          id: stableCardIdFromFen(m.fen),
          fen: m.fen,
          playerColor: bestMove.color,
          solutionUci,
          solutionSan: bestMove.san,
          previousMistakeSan: m.playedSan,
          category: m.category,
          openingName: summary.openingName,
          sourceGameId: summary.gameId,
          lesson: m.lesson,
          repetitions: 0,
          intervalDays: 0,
          easeFactor: 2.5,
          lapses: 0,
          createdAt: nowIso,
          nextReviewAt: nowIso,
        });
      }
    } catch {
      // Ignore malformed historical FEN/SAN
    }
  }

  return Array.from(byFen.values())
    .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt))
    .slice(0, 60);
}

export function syncSpacedCardsWithGames(
  profile: UserLearningProfile,
  games: CompactGameSummary[],
  nowIso: string = new Date().toISOString()
): SpacedReviewCard[] {
  let cards = [...(profile.spacedCards ?? [])];
  const existingIds = new Set(cards.map((c) => c.fen));

  for (const game of games) {
    const hasMissing = game.learnedMistakes.some((m) => m.fen && !existingIds.has(m.fen));
    if (hasMissing) {
      cards = enrollGameMistakesIntoCards(cards, game, game.playedAt || nowIso);
      cards.forEach((c) => existingIds.add(c.fen));
    }
  }
  return cards;
}

export interface SpacedRepetitionStats {
  totalCards: number;
  dueNowCount: number;
  masteredCount: number;
  learningCount: number;
  retentionRatePct: number;
  dueCards: SpacedReviewCard[];
}

export function computeSpacedRepetitionStats(
  profile: UserLearningProfile,
  games: CompactGameSummary[],
  nowIso: string = new Date().toISOString()
): SpacedRepetitionStats {
  const allCards = syncSpacedCardsWithGames(profile, games, nowIso);
  const nowMs = Date.parse(nowIso) || Date.now();

  const dueCards = allCards
    .filter((c) => (Date.parse(c.nextReviewAt) || 0) <= nowMs)
    .sort((a, b) => (b.lapses - a.lapses) || (Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt)));

  const masteredCount = allCards.filter((c) => c.repetitions >= 2 && c.intervalDays >= 6).length;
  const learningCount = Math.max(0, allCards.length - masteredCount);

  let retentionRatePct = 100;
  if (allCards.length > 0) {
    const reviewed = allCards.filter((c) => typeof c.lastQuality === 'number');
    if (reviewed.length > 0) {
      const cleanReviewed = reviewed.filter((c) => (c.lastQuality ?? 0) >= 3).length;
      retentionRatePct = Math.round((cleanReviewed / reviewed.length) * 100);
    } else {
      retentionRatePct = Math.round((masteredCount / allCards.length) * 100);
    }
  }

  return {
    totalCards: allCards.length,
    dueNowCount: dueCards.length,
    masteredCount,
    learningCount,
    retentionRatePct,
    dueCards,
  };
}

export function buildSpacedRepetitionLesson(
  profile: UserLearningProfile,
  games: CompactGameSummary[],
  nowIso: string = new Date().toISOString()
): CoachLesson {
  const allCards = syncSpacedCardsWithGames(profile, games, nowIso);
  const nowMs = Date.parse(nowIso) || Date.now();
  const sorted = [...allCards].sort((a, b) => {
    const aDue = (Date.parse(a.nextReviewAt) || 0) <= nowMs ? 0 : 1;
    const bDue = (Date.parse(b.nextReviewAt) || 0) <= nowMs ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt);
  });

  const selectedCards = sorted.slice(0, 4);
  const drills: LessonDrill[] = selectedCards.map((card, idx) => ({
    id: `sr-drill-${card.id}-${idx}`,
    cardId: card.id,
    prompt: `Repaso inteligente (${card.openingName}): en tu partida anterior dejaste escapar la mejor jugada. Encuentra la continuación correcta a la primera.`,
    fen: card.fen,
    playerColor: card.playerColor,
    solutionUci: card.solutionUci,
    solutionSan: card.solutionSan,
    hint: card.lesson,
    explanation: `¡Patrón fijado! ${card.lesson}`,
    previousMistakeSan: card.previousMistakeSan,
    previousMistakeLesson: card.lesson,
    sourceGameLabel: `Tarjeta SM-2 · ${card.openingName}`,
    nextReviewLabel: formatNextReviewLabel(card.nextReviewAt, nowIso),
  }));

  if (drills.length < 3) {
    const seenFens = new Set(drills.map((d) => d.fen));
    for (const lesson of FOUNDATIONAL_LESSONS) {
      for (const d of lesson.drills) {
        if (drills.length >= 4) break;
        if (!seenFens.has(d.fen)) {
          seenFens.add(d.fen);
          drills.push({
            ...d,
            nextReviewLabel: 'Refuerzo de fundamento',
          });
        }
      }
      if (drills.length >= 4) break;
    }
  }

  const primaryCat: SkillCategory = selectedCards[0]?.category ?? 'tactics';

  return {
    id: `sm2-repaso-${nowIso.slice(0, 10)}`,
    title: 'Repaso Inteligente (Repetición Espaciada SM-2)',
    category: primaryCat,
    difficulty: 'Personalizada',
    targetWeakness: `Retención de errores reales (${SKILL_CATEGORY_LABELS[primaryCat]})`,
    summary:
      selectedCards.length > 0
        ? `Tu algoritmo de memoria programó ${selectedCards.length} posición(es) de tus partidas según su fecha de olvido. Resolverlas sin pistas amplía el intervalo hasta el dominio permanente.`
        : 'Todavía no tienes tarjetas vencidas de partidas reales; practicamos fundamentos clave para preparar tu memoria táctica.',
    keyTakeaways: [
      'Acertar a la primera sin pistas multiplica los días hasta el siguiente repaso.',
      'Repetir un fallo real reinicia la tarjeta a hoy para consolidar la corrección.',
      'Revisa amenazas del rival y piezas sin defensa antes de soltar tu pieza.',
    ],
    drills,
    fromRealGames: selectedCards.length > 0,
    createdAt: nowIso,
  };
}
