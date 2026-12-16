import { useCallback, useEffect, useState } from 'react';
import { computeSpacedRepetitionStats } from './chess/spacedRepetition';
import type { OptimalNextAction } from './chess/trainingPlan';
import type {
  ActiveGameSnapshot,
  CompactGameSummary,
  PieceColor,
  SkillCategory,
  UserLearningProfile,
} from './chess/types';
import { AcademyView } from './components/AcademyView';
import { Header, type AppTab } from './components/Header';
import { OpeningsView } from './components/OpeningsView';
import { PlayView } from './components/PlayView';
import { ProgressView } from './components/ProgressView';
import { fetchApiJson, safeParseJsonResponse } from './utils/apiClient';
import {
  getStoredActiveGame,
  getStoredActiveTab,
  getStoredProfileId,
  pickFresherActiveGame,
  setStoredActiveGame,
  setStoredActiveTab,
  setStoredProfileId,
} from './utils/gameStorage';
import {
  createStarterProfile,
  getCachedGames,
  getCachedProfile,
  getCachedProfilesIndex,
  setCachedGames,
  setCachedProfile,
  setCachedProfilesIndex,
} from './utils/localCoachMemory';

export default function App() {
  const [activeTab, setActiveTabState] = useState<AppTab>(() => getStoredActiveTab() ?? 'play');
  const [profileId, setProfileId] = useState<string>(() => getStoredProfileId());
  const [profile, setProfile] = useState<UserLearningProfile | null>(null);
  const [games, setGames] = useState<CompactGameSummary[]>([]);
  const [activeGame, setActiveGame] = useState<ActiveGameSnapshot | null>(null);
  const [profilesList, setProfilesList] = useState<
    { profileId: string; displayName: string; currentElo: number; gamesPlayed: number }[]
  >([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [serverOffline, setServerOffline] = useState<boolean>(false);

  const [gameConfig, setGameConfig] = useState<{
    fen?: string;
    sanHistory?: string[];
    openingName?: string;
    playerColor: PieceColor;
    revision: number;
  }>({ playerColor: 'w', revision: 0 });

  const [academyFocus, setAcademyFocus] = useState<SkillCategory | null>(null);
  const [academyLessonId, setAcademyLessonId] = useState<string | null>(null);
  const [flashLaunchNonce, setFlashLaunchNonce] = useState<number>(0);
  const [sm2LaunchNonce, setSm2LaunchNonce] = useState<number>(0);

  const setActiveTab = useCallback((tab: AppTab) => {
    setActiveTabState(tab);
    setStoredActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const clearSavedActiveGame = useCallback((targetProfileId: string) => {
    setActiveGame(null);
    setStoredActiveGame(targetProfileId, null);
    fetch(`/api/games/active?profileId=${encodeURIComponent(targetProfileId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => {});
  }, []);

  const handleActiveGameChange = useCallback(
    (snapshot: ActiveGameSnapshot | null) => {
      if (!snapshot) {
        clearSavedActiveGame(profileId);
        return;
      }
      setActiveGame(snapshot);
      setStoredActiveGame(snapshot.profileId, snapshot);
      fetch('/api/games/active', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({
          profileId: snapshot.profileId,
          activeGame: snapshot,
        }),
      }).catch(() => {});
    },
    [profileId, clearSavedActiveGame]
  );

  const loadProfileData = useCallback(async (targetId: string) => {
    setLoading(true);
    try {
      const [profData, listRes] = await Promise.all([
        fetchApiJson<{
          profile: UserLearningProfile;
          games?: CompactGameSummary[];
          activeGame?: ActiveGameSnapshot | null;
        }>(
          `/api/profile?profileId=${encodeURIComponent(targetId)}`,
          undefined,
          'No se pudo cargar el perfil del entrenador.'
        ),
        fetch('/api/profiles', { credentials: 'same-origin' }),
      ]);

      setServerOffline(false);
      setProfile(profData.profile);
      setGames(profData.games ?? []);
      setCachedProfile(profData.profile);
      setCachedGames(targetId, profData.games ?? []);
      setProfileId(targetId);
      setStoredProfileId(targetId);

      const serverActive: ActiveGameSnapshot | null = profData.activeGame ?? null;
      const localActive = getStoredActiveGame(targetId);
      const bestActive = pickFresherActiveGame(serverActive, localActive);
      setActiveGame(bestActive);
      setStoredActiveGame(targetId, bestActive);

      if (bestActive && (!serverActive || bestActive !== serverActive)) {
        fetch('/api/games/active', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          keepalive: true,
          body: JSON.stringify({ profileId: targetId, activeGame: bestActive }),
        }).catch(() => {});
      }

      if (listRes.ok) {
        const parsedList = await safeParseJsonResponse<{
          profiles?: { profileId: string; displayName: string; currentElo: number; gamesPlayed: number }[];
        }>(listRes);
        if (parsedList.data && !parsedList.isHtml) {
          const items = parsedList.data.profiles ?? [];
          setProfilesList(items);
          setCachedProfilesIndex(items);
        }
      }
    } catch {
      // Seamless local browser fallback when preview proxy returns HTML or backend is temporarily unreachable
      const cachedProf = getCachedProfile(targetId) ?? createStarterProfile(targetId);
      const cachedGames = getCachedGames(targetId);
      setCachedProfile(cachedProf);
      const cachedIndex = getCachedProfilesIndex();
      setServerOffline(true);
      setProfile(cachedProf);
      setGames(cachedGames);
      setProfileId(targetId);
      setStoredProfileId(targetId);
      setActiveGame(getStoredActiveGame(targetId));
      setProfilesList(
        cachedIndex.length > 0
          ? cachedIndex
          : [
              {
                profileId: cachedProf.profileId,
                displayName: cachedProf.displayName,
                currentElo: cachedProf.currentElo,
                gamesPlayed: cachedProf.gamesPlayed,
              },
            ]
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfileData(getStoredProfileId());
  }, [loadProfileData]);

  const handleNewGame = () => {
    clearSavedActiveGame(profileId);
    setGameConfig((prev) => ({
      playerColor: 'w',
      revision: prev.revision + 1,
    }));
    setActiveTab('play');
  };

  const handlePracticeOpening = (
    fen: string,
    sanHistory: string[],
    openingName: string,
    side: PieceColor
  ) => {
    clearSavedActiveGame(profileId);
    setGameConfig((prev) => ({
      fen,
      sanHistory,
      openingName,
      playerColor: side,
      revision: prev.revision + 1,
    }));
    setActiveTab('play');
  };

  const handleGameSaved = (
    _summary: CompactGameSummary,
    updatedProfile: UserLearningProfile,
    updatedGames: CompactGameSummary[]
  ) => {
    setProfile(updatedProfile);
    setGames(updatedGames);
    setCachedProfile(updatedProfile);
    setCachedGames(updatedProfile.profileId, updatedGames);
    clearSavedActiveGame(updatedProfile.profileId);
    setProfilesList((prev) =>
      prev.map((p) =>
        p.profileId === updatedProfile.profileId
          ? {
              ...p,
              currentElo: updatedProfile.currentElo,
              gamesPlayed: updatedProfile.gamesPlayed,
            }
          : p
      )
    );
  };

  const handleCreateProfile = async (newId: string, displayName: string) => {
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile }>(
        '/api/profiles',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: newId, displayName }),
        },
        'No se pudo crear el perfil.'
      );
      setCachedProfile(data.profile);
      setStoredProfileId(data.profile.profileId);
      await loadProfileData(data.profile.profileId);
    } catch {
      const localProf = createStarterProfile(newId, displayName);
      setCachedProfile(localProf);
      setCachedGames(newId, []);
      setStoredProfileId(newId);
      setProfile(localProf);
      setGames([]);
      setProfileId(newId);
      setActiveGame(null);
      setProfilesList(getCachedProfilesIndex());
      setServerOffline(true);
    }
  };

  const handleResetProfile = async () => {
    try {
      const data = await fetchApiJson<{ profile?: UserLearningProfile }>(
        '/api/profile/reset',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId }),
        },
        'No se pudo reiniciar el perfil.'
      );
      if (data.profile) {
        setProfile(data.profile);
        setGames([]);
        setCachedProfile(data.profile);
        setCachedGames(profileId, []);
        clearSavedActiveGame(profileId);
        await loadProfileData(profileId);
      }
    } catch {
      const blank = createStarterProfile(profileId, profile?.displayName ?? 'Aprendiz Caissa');
      setCachedProfile(blank);
      setCachedGames(profileId, []);
      clearSavedActiveGame(profileId);
      setProfile(blank);
      setGames([]);
      setProfilesList(getCachedProfilesIndex());
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F4] text-[#18201C]">
      <Header activeTab={activeTab} onSelectTab={setActiveTab} onNewGame={handleNewGame} />

      {serverOffline && (
        <div
          data-testid="server-offline-banner"
          className="bg-[#FEF7EC] border-b border-[#D97706]/25 px-4 py-2 text-xs text-[#92400E]"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              Modo local activo: tus partidas, análisis tácticos y progreso se guardan en este navegador (sin conexión con el servidor en esta vista previa).
            </span>
            <button
              type="button"
              onClick={() => loadProfileData(profileId)}
              className="px-2.5 py-1 rounded-md bg-white border border-[#D97706]/30 hover:bg-[#FFFBEB] text-[#92400E] font-semibold transition-colors"
            >
              Reconectar servidor
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {loading && !profile ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[#525E57]">
            Cargando tu tablero y memoria del entrenador...
          </div>
        ) : profile ? (
          <>
            {activeTab === 'play' && (
              <PlayView
                key={profile.profileId}
                profile={profile}
                existingGames={games}
                initialFen={gameConfig.fen}
                initialSanHistory={gameConfig.sanHistory}
                initialOpeningName={gameConfig.openingName}
                initialPlayerColor={gameConfig.playerColor}
                gameRevision={gameConfig.revision}
                restoredGame={activeGame}
                onActiveGameChange={handleActiveGameChange}
                onGameSaved={handleGameSaved}
                onGoToAcademy={(focusCat) => {
                  if (focusCat) {
                    setAcademyFocus(focusCat);
                    setAcademyLessonId(`real-errors-${focusCat}`);
                  } else {
                    setAcademyLessonId(null);
                  }
                  setActiveTab('academy');
                }}
              />
            )}

            {activeTab === 'openings' && (
              <OpeningsView
                profile={profile}
                onPracticeOpening={handlePracticeOpening}
                onProfileUpdated={(updated) => {
                  setProfile(updated);
                  setCachedProfile(updated);
                }}
              />
            )}

            {activeTab === 'academy' && (
              <AcademyView
                profile={profile}
                games={games}
                initialFocusCategory={academyFocus}
                initialLessonId={academyLessonId}
                flashLaunchNonce={flashLaunchNonce}
                sm2LaunchNonce={sm2LaunchNonce}
                onProfileUpdated={(updated) => {
                  setProfile(updated);
                  setCachedProfile(updated);
                }}
              />
            )}

            {activeTab === 'progress' && (
              <ProgressView
                profile={profile}
                games={games}
                profilesList={profilesList}
                onSwitchProfile={(id) => loadProfileData(id)}
                onCreateProfile={handleCreateProfile}
                onResetProfile={handleResetProfile}
                onProfileUpdated={(updated) => {
                  setProfile(updated);
                  setCachedProfile(updated);
                }}
                onTrainWeakness={(cat) => {
                  setAcademyLessonId(null);
                  setAcademyFocus(cat);
                  setActiveTab('academy');
                }}
                onStartFlashSession={() => {
                  setAcademyLessonId(null);
                  setFlashLaunchNonce((n) => n + 1);
                  setActiveTab('academy');
                }}
                onStartSm2Session={() => {
                  setAcademyLessonId(null);
                  setSm2LaunchNonce((n) => n + 1);
                  setActiveTab('academy');
                }}
                onGoToOpenings={() => setActiveTab('openings')}
                onPlayGame={handleNewGame}
                onExecuteNextAction={(action: OptimalNextAction) => {
                  if (action.kind === 'opening_polish') {
                    setActiveTab('openings');
                    return;
                  }
                  if (action.kind === 'play_calibration_game') {
                    handleNewGame();
                    return;
                  }
                  if (action.kind === 'flash_real_mistakes') {
                    setAcademyFocus(action.targetCategory);
                    setAcademyLessonId(null);
                    if (computeSpacedRepetitionStats(profile, games).dueNowCount > 0) {
                      setSm2LaunchNonce((n) => n + 1);
                    } else {
                      setFlashLaunchNonce((n) => n + 1);
                    }
                    setActiveTab('academy');
                    return;
                  }
                  setAcademyFocus(action.targetCategory);
                  setAcademyLessonId(action.targetLessonId ?? null);
                  setActiveTab('academy');
                }}
              />
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
