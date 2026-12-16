import {
  applyGameSummaryToProfile,
  applyGeneratedLessonToProfile,
  applyLessonCompletionToProfile,
  applyOpeningDrillToProfile,
  applySpacedReviewResultsToProfile,
  createDefaultProfile,
} from '../chess/profileMemory';
import type {
  CoachLesson,
  CompactGameSummary,
  LessonDrillMetrics,
  LessonEvaluationResult,
  SkillCategory,
  UserLearningProfile,
} from '../chess/types';

const PROFILE_CACHE_PREFIX = 'caissa:profile-cache:';
const GAMES_CACHE_PREFIX = 'caissa:games-cache:';
const PROFILES_INDEX_KEY = 'caissa:profiles-index';

export interface ProfileListItem {
  profileId: string;
  displayName: string;
  currentElo: number;
  gamesPlayed: number;
}

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function createStarterProfile(profileId: string, displayName = 'Aprendiz Caissa'): UserLearningProfile {
  return createDefaultProfile(profileId, displayName);
}

export function getCachedProfile(profileId: string): UserLearningProfile | null {
  if (!canUseStorage()) return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserLearningProfile;
    return parsed && typeof parsed.profileId === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function setCachedProfile(profile: UserLearningProfile): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(`${PROFILE_CACHE_PREFIX}${profile.profileId}`, JSON.stringify(profile));
    const current = getCachedProfilesIndex();
    const filtered = current.filter((p) => p.profileId !== profile.profileId);
    setCachedProfilesIndex([
      ...filtered,
      {
        profileId: profile.profileId,
        displayName: profile.displayName,
        currentElo: profile.currentElo,
        gamesPlayed: profile.gamesPlayed,
      },
    ]);
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedGames(profileId: string): CompactGameSummary[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(`${GAMES_CACHE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CompactGameSummary[]) : [];
  } catch {
    return [];
  }
}

export function setCachedGames(profileId: string, games: CompactGameSummary[]): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(`${GAMES_CACHE_PREFIX}${profileId}`, JSON.stringify(games.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedProfilesIndex(): ProfileListItem[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(PROFILES_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProfileListItem[]) : [];
  } catch {
    return [];
  }
}

export function setCachedProfilesIndex(items: ProfileListItem[]): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(PROFILES_INDEX_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyCompletedGameLocally(
  profile: UserLearningProfile,
  existingGames: CompactGameSummary[],
  summary: CompactGameSummary
): { profile: UserLearningProfile; games: CompactGameSummary[] } {
  const next = applyGameSummaryToProfile(profile, summary);
  const nextGames = [summary, ...existingGames.filter((g) => g.gameId !== summary.gameId)].slice(0, 50);
  setCachedProfile(next);
  setCachedGames(next.profileId, nextGames);
  return { profile: next, games: nextGames };
}

export function saveGeneratedLessonLocally(
  profile: UserLearningProfile,
  lesson: CoachLesson
): UserLearningProfile {
  const next = applyGeneratedLessonToProfile(profile, lesson);
  setCachedProfile(next);
  return next;
}

export function applyLessonCompletionLocally(
  profile: UserLearningProfile,
  lessonId: string,
  category: SkillCategory,
  drillMetrics?: LessonDrillMetrics[],
  drillOutcomes?: { fen: string; metrics: LessonDrillMetrics }[],
  games: CompactGameSummary[] = []
): { profile: UserLearningProfile; evaluation: LessonEvaluationResult } {
  const result = applyLessonCompletionToProfile(profile, lessonId, category, drillMetrics);
  const withSpaced =
    drillOutcomes && drillOutcomes.length > 0
      ? applySpacedReviewResultsToProfile(result.profile, drillOutcomes, games)
      : result.profile;
  setCachedProfile(withSpaced);
  return { profile: withSpaced, evaluation: result.evaluation };
}

export function applyOpeningDrillLocally(
  profile: UserLearningProfile,
  openingId: string,
  accuracy: number
): UserLearningProfile {
  const next = applyOpeningDrillToProfile(profile, openingId, accuracy);
  setCachedProfile(next);
  return next;
}
