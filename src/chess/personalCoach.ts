import { Chess } from 'chess.js';
import { SKILL_CATEGORY_LABELS } from './curriculum';
import { getAvailableCastles } from './castling';
import { detectOpening, OPENINGS_LIBRARY } from './openings';
import type {
  CompactGameSummary,
  CompactTurningPoint,
  MoveAnalysis,
  PieceColor,
  SkillCategory,
  UserLearningProfile,
} from './types';

export interface PersonalHabitAlert {
  id: string;
  category: SkillCategory;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  occurrences?: number;
}

export interface PostGameSkillDelta {
  category: SkillCategory;
  label: string;
  before: number;
  after: number;
  delta: number;
}

export interface PostGameEvolutionImpact {
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
  accuracy: number;
  accuracyDeltaFromAvg: number;
  errorsInGame: number;
  skillChanges: PostGameSkillDelta[];
  topMistakeToTrain: CompactTurningPoint | null;
}

export function buildPersonalHabitAlert(params: {
  profile: UserLearningProfile;
  fen: string;
  sanHistory: string[];
  playerColor: PieceColor;
  latestAnalysis?: MoveAnalysis;
}): PersonalHabitAlert | null {
  const { profile, fen, sanHistory, playerColor, latestAnalysis } = params;

  try {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return null;

    const weaknesses = profile.recurringWeaknesses;
    const blunderWeakness = weaknesses.find((w) => w.category === 'blunderControl');
    const tacticsWeakness = weaknesses.find((w) => w.category === 'tactics');
    const kingWeakness = weaknesses.find((w) => w.category === 'kingSafety');

    // 1. Live move repeated one of the player's memorized patterns
    if (
      latestAnalysis &&
      (latestAnalysis.quality === 'Error' ||
        latestAnalysis.quality === 'Error grave' ||
        latestAnalysis.quality === 'Imprecisión')
    ) {
      const matchedMotifCat = latestAnalysis.motifs.find((m) =>
        weaknesses.some((w) => w.category === m.category)
      )?.category;

      if (matchedMotifCat) {
        const w = weaknesses.find((item) => item.category === matchedMotifCat)!;
        return {
          id: `habit-repeat-${matchedMotifCat}-${latestAnalysis.ply}`,
          category: matchedMotifCat,
          severity: latestAnalysis.quality === 'Error grave' ? 'critical' : 'warning',
          title: `Alerta de tu patrón (${w.occurrences}× en tu historial)`,
          message: `Esta jugada toca justo tu punto a vigilar: «${w.label}». ${w.exampleLesson}`,
          occurrences: w.occurrences,
        };
      }

      if (
        latestAnalysis.quality === 'Error grave' &&
        (blunderWeakness || tacticsWeakness)
      ) {
        const ref = blunderWeakness ?? tacticsWeakness!;
        return {
          id: `habit-blunder-${latestAnalysis.ply}`,
          category: ref.category,
          severity: 'critical',
          title: `Patrón personal activo (${ref.label})`,
          message: `Comprueba piezas sin defensa y respuestas directas del rival antes de confirmar la jugada.`,
          occurrences: ref.occurrences,
        };
      }
    }

    // 2. King safety proactive reminder if user often delays castling & still hasn't castled by ply >= 8
    const kingSkillLow = (profile.skillRatings.kingSafety ?? 50) < 68;
    if ((kingWeakness || kingSkillLow) && sanHistory.length >= 8 && chess.turn() === playerColor) {
      const castles = getAvailableCastles(fen, true, playerColor);
      if (castles.length > 0) {
        return {
          id: `habit-castle-reminder-${sanHistory.length}`,
          category: 'kingSafety',
          severity: 'warning',
          title: kingWeakness
            ? `Recordatorio personal · Seguridad del Rey (${kingWeakness.occurrences}×)`
            : 'Recordatorio adaptado · Protege a tu rey',
          message:
            'Tu rey sigue en el centro y ya tienes el enroque disponible. En tu historial sueles perder ventaja cuando retrasas poner al rey a salvo.',
          occurrences: kingWeakness?.occurrences,
        };
      }
    }

    // 3. Opening-specific tip if player had low accuracy (<72%) in this opening
    if (sanHistory.length >= 2 && sanHistory.length <= 10) {
      const detected = detectOpening(sanHistory);
      if (detected) {
        const stats = profile.practicedOpenings[detected.openingId];
        if (stats && stats.lastAccuracy < 72) {
          const entry = OPENINGS_LIBRARY.find((o) => o.id === detected.openingId);
          return {
            id: `habit-opening-${detected.openingId}`,
            category: 'opening',
            severity: 'info',
            title: `Tu apertura: ${detected.openingName} (últ. ${stats.lastAccuracy}%)`,
            message: entry?.commonTrap ?? entry?.strategicIdeas[0] ?? 'Mantén el desarrollo ordenado antes de atacar.',
          };
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function computePostGameEvolutionImpact(
  summary: CompactGameSummary,
  previousProfile: UserLearningProfile,
  updatedProfile: UserLearningProfile
): PostGameEvolutionImpact {
  const skillChanges: PostGameSkillDelta[] = (Object.keys(SKILL_CATEGORY_LABELS) as SkillCategory[])
    .map((category) => {
      const before = previousProfile.skillRatings[category] ?? 50;
      const after = updatedProfile.skillRatings[category] ?? before;
      return {
        category,
        label: SKILL_CATEGORY_LABELS[category],
        before,
        after,
        delta: after - before,
      };
    })
    .filter((item) => item.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const baselineAvg = previousProfile.gamesPlayed > 0 ? previousProfile.averageAccuracy : summary.accuracy;

  return {
    eloBefore: summary.eloBefore,
    eloAfter: summary.eloAfter,
    eloDelta: summary.eloAfter - summary.eloBefore,
    accuracy: summary.accuracy,
    accuracyDeltaFromAvg: summary.accuracy - baselineAvg,
    errorsInGame: summary.counts.mistakes + summary.counts.blunders,
    skillChanges,
    topMistakeToTrain: summary.learnedMistakes[0] ?? null,
  };
}
