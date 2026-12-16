import type { ActiveGameSnapshot, AiPersonality } from '../chess/types';
import type { AppTab } from '../components/Header';

const PROFILE_STORAGE_KEY = 'caissa:active-profile';
const TAB_STORAGE_KEY = 'caissa:active-tab';
const PREFS_STORAGE_KEY = 'caissa:board-prefs';
const ACTIVE_GAME_PREFIX = 'caissa:active-game:';

export interface BoardPreferences {
  boardViewMode: '3d' | '2d';
  perspective25D: boolean;
  boardFinishId: string;
  guidedCorrectionMode: boolean;
  aiMode: 'adaptive' | number;
  aiPersonality?: AiPersonality;
  muted?: boolean;
}

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function getStoredProfileId(): string {
  if (!canUseStorage()) return 'default';
  try {
    const val = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    return val && /^[a-zA-Z0-9_-]{1,48}$/.test(val) ? val : 'default';
  } catch {
    return 'default';
  }
}

export function setStoredProfileId(profileId: string): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, profileId);
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredActiveTab(): AppTab | null {
  if (!canUseStorage()) return null;
  try {
    const val = window.localStorage.getItem(TAB_STORAGE_KEY);
    if (val === 'play' || val === 'openings' || val === 'academy' || val === 'progress') {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function setStoredActiveTab(tab: AppTab): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(TAB_STORAGE_KEY, tab);
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredBoardPrefs(): Partial<BoardPreferences> {
  if (!canUseStorage()) return {};
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<BoardPreferences>;
  } catch {
    return {};
  }
}

export function setStoredBoardPrefs(prefs: BoardPreferences): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredActiveGame(profileId: string): ActiveGameSnapshot | null {
  if (!canUseStorage()) return null;
  try {
    const raw = window.localStorage.getItem(`${ACTIVE_GAME_PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveGameSnapshot;
    if (!parsed || typeof parsed.fen !== 'string' || !Array.isArray(parsed.sanHistory)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredActiveGame(profileId: string, snapshot: ActiveGameSnapshot | null): void {
  if (!canUseStorage()) return;
  try {
    const key = `${ACTIVE_GAME_PREFIX}${profileId}`;
    if (!snapshot) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(snapshot));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function pickFresherActiveGame(
  serverGame: ActiveGameSnapshot | null,
  localGame: ActiveGameSnapshot | null
): ActiveGameSnapshot | null {
  if (!serverGame && !localGame) return null;
  if (!serverGame) return localGame;
  if (!localGame) return serverGame;

  const serverTime = Date.parse(serverGame.updatedAt || '') || 0;
  const localTime = Date.parse(localGame.updatedAt || '') || 0;

  if (localTime > serverTime) return localGame;
  if (serverTime > localTime) return serverGame;
  return localGame.sanHistory.length >= serverGame.sanHistory.length ? localGame : serverGame;
}
