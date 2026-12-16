import React, { useEffect, useMemo, useState } from 'react';
import { Chess, type PieceSymbol } from 'chess.js';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  Eye,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { FOUNDATIONAL_LESSONS, SKILL_CATEGORY_LABELS } from '../chess/curriculum';
import {
  buildRemedialLessonsFromGames,
  buildTargetedRemedialLesson,
  diagnoseDrillMistake,
  evaluateDrillScore,
  evaluateLessonPerformance,
} from '../chess/remedial';
import {
  buildSpacedRepetitionLesson,
  computeSpacedRepetitionStats,
} from '../chess/spacedRepetition';
import {
  buildSpeedDrillSession,
  computeEvolutionMetrics,
  computeOptimalNextAction,
} from '../chess/trainingPlan';
import type {
  CoachLesson,
  CompactGameSummary,
  DrillMistakeFeedback,
  LessonDrillMetrics,
  LessonEvaluationResult,
  MoveArrow,
  SkillCategory,
  UserLearningProfile,
} from '../chess/types';
import { BOARD_FINISHES, type BoardFinishId } from '../three/boardHelpers';
import { ApiHtmlResponseError, fetchApiJson } from '../utils/apiClient';
import { getStoredBoardPrefs } from '../utils/gameStorage';
import { applyLessonCompletionLocally, saveGeneratedLessonLocally } from '../utils/localCoachMemory';
import { playChessSound } from '../utils/sound';
import { ChessBoard } from './ChessBoard';

interface AcademyViewProps {
  profile: UserLearningProfile;
  games: CompactGameSummary[];
  initialFocusCategory?: SkillCategory | null;
  initialLessonId?: string | null;
  flashLaunchNonce?: number;
  sm2LaunchNonce?: number;
  onProfileUpdated: (profile: UserLearningProfile) => void;
}

function createInitialMetrics(lesson: CoachLesson): Record<string, LessonDrillMetrics> {
  const map: Record<string, LessonDrillMetrics> = {};
  for (const d of lesson.drills) {
    map[d.id] = {
      drillId: d.id,
      wrongAttempts: 0,
      severeMistakes: 0,
      repeatedMistakes: 0,
      usedHint: false,
      autoSolved: false,
      solved: false,
    };
  }
  return map;
}

export const AcademyView: React.FC<AcademyViewProps> = ({
  profile,
  games,
  initialFocusCategory = null,
  initialLessonId = null,
  flashLaunchNonce = 0,
  sm2LaunchNonce = 0,
  onProfileUpdated,
}) => {
  const realGameLessons = useMemo(
    () => buildRemedialLessonsFromGames(profile, games),
    [profile, games]
  );

  const allLessons = useMemo(() => {
    const dedupedGenerated: CoachLesson[] = [];
    const seenGenTitles = new Set<string>();
    for (const gl of profile.generatedLessons) {
      if (seenGenTitles.has(gl.title)) continue;
      seenGenTitles.add(gl.title);
      dedupedGenerated.push(gl);
    }
    const customAndReal = [...dedupedGenerated, ...realGameLessons];
    const seenIds = new Set(customAndReal.map((l) => l.id));
    return [...customAndReal, ...FOUNDATIONAL_LESSONS.filter((l) => !seenIds.has(l.id))];
  }, [profile.generatedLessons, realGameLessons]);

  const evolutionMetrics = useMemo(
    () => computeEvolutionMetrics(profile, games),
    [profile, games]
  );
  const spacedStats = useMemo(
    () => computeSpacedRepetitionStats(profile, games),
    [profile, games]
  );
  const optimalAction = useMemo(
    () => computeOptimalNextAction(profile, games),
    [profile, games]
  );

  const weakestCategory: SkillCategory = useMemo(() => {
    if (initialFocusCategory) return initialFocusCategory;
    return evolutionMetrics.weakestCategory;
  }, [evolutionMetrics.weakestCategory, initialFocusCategory]);

  const [selectedCategory, setSelectedCategory] = useState<SkillCategory>(weakestCategory);
  const [activeLessonId, setActiveLessonId] = useState<string>(() => {
    if (initialLessonId && allLessons.some((l) => l.id === initialLessonId)) {
      return initialLessonId;
    }
    if (initialFocusCategory) {
      const match = allLessons.find((l) => l.category === initialFocusCategory);
      if (match) return match.id;
    }
    return allLessons[0]?.id ?? FOUNDATIONAL_LESSONS[0].id;
  });

  const activeLesson: CoachLesson = useMemo(() => {
    return allLessons.find((l) => l.id === activeLessonId) ?? allLessons[0];
  }, [allLessons, activeLessonId]);

  const [drillIdx, setDrillIdx] = useState<number>(0);
  const [drillFen, setDrillFen] = useState<string>('');
  const [drillStatus, setDrillStatus] = useState<'idle' | 'wrong' | 'solved'>('idle');
  const [showSolutionArrow, setShowSolutionArrow] = useState(false);
  const [mistakeFeedback, setMistakeFeedback] = useState<DrillMistakeFeedback | null>(null);
  const [solvedFeedback, setSolvedFeedback] = useState<string | null>(null);
  const [lessonMetrics, setLessonMetrics] = useState<Record<string, LessonDrillMetrics>>(() =>
    createInitialMetrics(activeLesson)
  );
  const [submittedEval, setSubmittedEval] = useState<LessonEvaluationResult | null>(null);

  const [creatingRemedial, setCreatingRemedial] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [startingFlash, setStartingFlash] = useState(false);
  const [startingSm2, setStartingSm2] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState<'all' | SkillCategory>('all');
  const handledFlashNonceRef = React.useRef(0);
  const handledSm2NonceRef = React.useRef(0);
  const isMuted = Boolean(getStoredBoardPrefs().muted);

  useEffect(() => {
    if (initialLessonId && allLessons.some((l) => l.id === initialLessonId)) {
      setActiveLessonId(initialLessonId);
      setDrillIdx(0);
      setSubmittedEval(null);
      return;
    }
    if (initialFocusCategory) {
      setSelectedCategory(initialFocusCategory);
      const match = allLessons.find((l) => l.category === initialFocusCategory);
      if (match) {
        setActiveLessonId(match.id);
        setDrillIdx(0);
        setSubmittedEval(null);
      }
    }
  }, [initialFocusCategory, initialLessonId, allLessons]);

  useEffect(() => {
    setLessonMetrics(createInitialMetrics(activeLesson));
    setSubmittedEval(null);
  }, [activeLesson.id]);

  const activeDrill = activeLesson.drills[Math.min(drillIdx, activeLesson.drills.length - 1)];

  useEffect(() => {
    if (activeDrill) {
      setDrillFen(activeDrill.fen);
      setDrillStatus('idle');
      setShowSolutionArrow(false);
      setMistakeFeedback(null);
      setSolvedFeedback(null);
    }
  }, [activeLesson.id, activeDrill?.id]);

  const isCompleted = profile.completedLessonIds.includes(activeLesson.id);

  const currentDrillMetrics: LessonDrillMetrics = useMemo(() => {
    if (!activeDrill) {
      return {
        drillId: '',
        wrongAttempts: 0,
        severeMistakes: 0,
        repeatedMistakes: 0,
        usedHint: false,
        autoSolved: false,
        solved: false,
      };
    }
    return (
      lessonMetrics[activeDrill.id] ?? {
        drillId: activeDrill.id,
        wrongAttempts: 0,
        severeMistakes: 0,
        repeatedMistakes: 0,
        usedHint: false,
        autoSolved: false,
        solved: false,
      }
    );
  }, [lessonMetrics, activeDrill]);

  const currentDrillLiveEval = useMemo(() => {
    return evaluateDrillScore({ ...currentDrillMetrics, solved: true });
  }, [currentDrillMetrics]);

  const lessonLiveEvaluation = useMemo(() => {
    const metricsList = activeLesson.drills.map(
      (d) =>
        lessonMetrics[d.id] ?? {
          drillId: d.id,
          wrongAttempts: 0,
          severeMistakes: 0,
          repeatedMistakes: 0,
          usedHint: false,
          autoSolved: false,
          solved: false,
        }
    );
    return evaluateLessonPerformance(metricsList);
  }, [activeLesson, lessonMetrics]);

  const handleSelectLesson = (lesson: CoachLesson) => {
    setActiveLessonId(lesson.id);
    setDrillIdx(0);
    setSubmittedEval(null);
  };

  const handleRestartLessonFromScratch = () => {
    setLessonMetrics(createInitialMetrics(activeLesson));
    setSubmittedEval(null);
    setDrillIdx(0);
    if (activeLesson.drills[0]) {
      setDrillFen(activeLesson.drills[0].fen);
    }
    setDrillStatus('idle');
    setShowSolutionArrow(false);
    setMistakeFeedback(null);
    setSolvedFeedback(null);
  };

  const handleCreateRemedialRoutine = async (categoryOverride?: SkillCategory) => {
    const targetCat = categoryOverride ?? selectedCategory;
    setSelectedCategory(targetCat);
    setCreatingRemedial(true);
    setActionError(null);
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile; lesson: CoachLesson }>(
        '/api/coach/remedial-class',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.profileId,
            focusCategory: targetCat,
          }),
        },
        'No se pudo preparar la rutina correctiva.'
      );
      onProfileUpdated(data.profile);
      setActiveLessonId(data.lesson.id);
      setDrillIdx(0);
    } catch (err) {
      if (err instanceof ApiHtmlResponseError || err instanceof TypeError) {
        const localLesson = buildTargetedRemedialLesson(profile, games, targetCat);
        const updatedProfile = saveGeneratedLessonLocally(profile, localLesson);
        onProfileUpdated(updatedProfile);
        setActiveLessonId(localLesson.id);
        setDrillIdx(0);
      } else {
        setActionError(err instanceof Error ? err.message : 'Error al preparar rutina correctiva.');
      }
    } finally {
      setCreatingRemedial(false);
    }
  };

  const handleGenerateCustomClassWithAi = async () => {
    setGeneratingAi(true);
    setActionError(null);
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile; lesson: CoachLesson }>(
        '/api/coach/generate-class',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.profileId,
            focusCategory: selectedCategory,
          }),
        },
        'No se pudo generar la clase con IA.'
      );
      onProfileUpdated(data.profile);
      setActiveLessonId(data.lesson.id);
      setDrillIdx(0);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error al generar clase.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleStartFlashSession = async () => {
    setStartingFlash(true);
    setActionError(null);
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile; lesson: CoachLesson }>(
        '/api/coach/flash-session',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: profile.profileId }),
        },
        'No se pudo iniciar la sesión relámpago.'
      );
      onProfileUpdated(data.profile);
      setSelectedCategory(data.lesson.category);
      setActiveLessonId(data.lesson.id);
      setDrillIdx(0);
      setSubmittedEval(null);
    } catch (err) {
      if (err instanceof ApiHtmlResponseError || err instanceof TypeError) {
        const localLesson = buildSpeedDrillSession(profile, games);
        const updatedProfile = saveGeneratedLessonLocally(profile, localLesson);
        onProfileUpdated(updatedProfile);
        setSelectedCategory(localLesson.category);
        setActiveLessonId(localLesson.id);
        setDrillIdx(0);
        setSubmittedEval(null);
      } else {
        setActionError(err instanceof Error ? err.message : 'Error al iniciar la sesión relámpago.');
      }
    } finally {
      setStartingFlash(false);
    }
  };

  useEffect(() => {
    if (flashLaunchNonce > 0 && flashLaunchNonce !== handledFlashNonceRef.current) {
      handledFlashNonceRef.current = flashLaunchNonce;
      handleStartFlashSession();
    }
  }, [flashLaunchNonce]);

  const handleStartSpacedSession = async () => {
    setStartingSm2(true);
    setActionError(null);
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile; lesson: CoachLesson }>(
        '/api/coach/spaced-session',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: profile.profileId }),
        },
        'No se pudo preparar el repaso inteligente SM-2.'
      );
      onProfileUpdated(data.profile);
      setSelectedCategory(data.lesson.category);
      setActiveLessonId(data.lesson.id);
      setDrillIdx(0);
      setSubmittedEval(null);
    } catch (err) {
      if (err instanceof ApiHtmlResponseError || err instanceof TypeError) {
        const localLesson = buildSpacedRepetitionLesson(profile, games);
        const updatedProfile = saveGeneratedLessonLocally(profile, localLesson);
        onProfileUpdated(updatedProfile);
        setSelectedCategory(localLesson.category);
        setActiveLessonId(localLesson.id);
        setDrillIdx(0);
        setSubmittedEval(null);
      } else {
        setActionError(err instanceof Error ? err.message : 'Error al iniciar el repaso SM-2.');
      }
    } finally {
      setStartingSm2(false);
    }
  };

  useEffect(() => {
    if (sm2LaunchNonce > 0 && sm2LaunchNonce !== handledSm2NonceRef.current) {
      handledSm2NonceRef.current = sm2LaunchNonce;
      handleStartSpacedSession();
    }
  }, [sm2LaunchNonce]);

  const handleToggleHint = () => {
    const next = !showSolutionArrow;
    setShowSolutionArrow(next);
    if (next && activeDrill && drillStatus !== 'solved') {
      setLessonMetrics((prev) => ({
        ...prev,
        [activeDrill.id]: {
          ...(prev[activeDrill.id] ?? currentDrillMetrics),
          usedHint: true,
        },
      }));
    }
  };

  const handleDrillMove = (from: string, to: string, promotion?: PieceSymbol) => {
    if (!activeDrill || drillStatus === 'solved') return false;
    const uci = `${from}${to}${promotion ?? ''}`;
    const c = new Chess(activeDrill.fen);
    try {
      const moved = c.move({ from, to, promotion });
      if (!moved) return false;

      if (uci === activeDrill.solutionUci || moved.san === activeDrill.solutionSan) {
        setDrillFen(c.fen());
        setDrillStatus('solved');
        setShowSolutionArrow(false);
        setMistakeFeedback(null);
        setSolvedFeedback(activeDrill.explanation);
        setLessonMetrics((prev) => ({
          ...prev,
          [activeDrill.id]: {
            ...(prev[activeDrill.id] ?? currentDrillMetrics),
            solved: true,
          },
        }));
        playChessSound('win', isMuted);
        return true;
      } else {
        const diagnosis = diagnoseDrillMistake(activeDrill, { from, to, promotion });
        setDrillStatus('wrong');
        setMistakeFeedback(diagnosis);
        setLessonMetrics((prev) => {
          const cur = prev[activeDrill.id] ?? currentDrillMetrics;
          return {
            ...prev,
            [activeDrill.id]: {
              ...cur,
              wrongAttempts: cur.wrongAttempts + 1,
              severeMistakes: cur.severeMistakes + (diagnosis?.severity === 'critical' ? 1 : 0),
              repeatedMistakes: cur.repeatedMistakes + (diagnosis?.repeatedGameMistake ? 1 : 0),
            },
          };
        });
        playChessSound('error', isMuted);
        return false;
      }
    } catch {
      return false;
    }
  };

  const handleApplyCorrection = () => {
    if (!activeDrill) return;
    const from = activeDrill.solutionUci.slice(0, 2);
    const to = activeDrill.solutionUci.slice(2, 4);
    const promotion =
      activeDrill.solutionUci.length > 4
        ? (activeDrill.solutionUci.slice(4, 5) as PieceSymbol)
        : undefined;
    const c = new Chess(activeDrill.fen);
    const moved = c.move({ from, to, promotion });
    if (moved) {
      setDrillFen(c.fen());
      setDrillStatus('solved');
      setShowSolutionArrow(false);
      setMistakeFeedback(null);
      setSolvedFeedback(activeDrill.explanation);
      setLessonMetrics((prev) => ({
        ...prev,
        [activeDrill.id]: {
          ...(prev[activeDrill.id] ?? currentDrillMetrics),
          autoSolved: true,
          solved: true,
        },
      }));
      playChessSound('move', isMuted);
    }
  };

  const handleResetDrillBoard = () => {
    if (!activeDrill) return;
    setDrillFen(activeDrill.fen);
    setDrillStatus('idle');
    setShowSolutionArrow(false);
    setMistakeFeedback(null);
    setSolvedFeedback(null);
  };

  const handleSubmitStrictEvaluation = async () => {
    setCompleting(true);
    setActionError(null);
    const metricsList = activeLesson.drills.map(
      (d) =>
        lessonMetrics[d.id] ?? {
          drillId: d.id,
          wrongAttempts: 0,
          severeMistakes: 0,
          repeatedMistakes: 0,
          usedHint: false,
          autoSolved: false,
          solved: false,
        }
    );
    const drillOutcomes = activeLesson.drills.map((d, i) => ({
      fen: d.fen,
      metrics: metricsList[i],
    }));
    try {
      const data = await fetchApiJson<{
        profile?: UserLearningProfile;
        evaluation?: LessonEvaluationResult;
      }>(
        '/api/lessons/complete',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.profileId,
            lessonId: activeLesson.id,
            category: activeLesson.category,
            drillMetrics: metricsList,
            drillOutcomes,
          }),
        },
        'No se pudo registrar la evaluación.'
      );
      if (data.profile) {
        onProfileUpdated(data.profile);
      }
      if (data.evaluation) {
        setSubmittedEval(data.evaluation);
      }
    } catch (err) {
      if (err instanceof ApiHtmlResponseError || err instanceof TypeError) {
        const localResult = applyLessonCompletionLocally(
          profile,
          activeLesson.id,
          activeLesson.category,
          metricsList,
          drillOutcomes,
          games
        );
        onProfileUpdated(localResult.profile);
        setSubmittedEval(localResult.evaluation);
      } else {
        setActionError(err instanceof Error ? err.message : 'Error al registrar evaluación.');
      }
    } finally {
      setCompleting(false);
    }
  };

  const boardArrows: MoveArrow[] = useMemo(() => {
    const arrows: MoveArrow[] = [];
    if (mistakeFeedback && drillStatus === 'wrong') {
      arrows.push({
        from: mistakeFeedback.attemptedFrom,
        to: mistakeFeedback.attemptedTo,
        kind: 'threat',
      });
    }
    if (showSolutionArrow && activeDrill) {
      arrows.push({
        from: activeDrill.solutionUci.slice(0, 2),
        to: activeDrill.solutionUci.slice(2, 4),
        kind: 'recommended',
      });
    }
    return arrows;
  }, [mistakeFeedback, drillStatus, showSolutionArrow, activeDrill]);

  const filteredLessons =
    sidebarFilter === 'all' ? allLessons : allLessons.filter((l) => l.category === sidebarFilter);

  const personalLessons = filteredLessons.filter(
    (l) => l.fromRealGames || l.generatedByAi || l.difficulty === 'Personalizada'
  );
  const foundationalLessons = filteredLessons.filter(
    (l) => !l.fromRealGames && !l.generatedByAi && l.difficulty !== 'Personalizada'
  );

  const allDrillsSolvedInSession = activeLesson.drills.every((d) => lessonMetrics[d.id]?.solved);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Corrective Routine Builder */}
      <div className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-4">
          <div className="space-y-1 max-w-3xl">
            <p className="text-xs font-semibold text-[#1B4332]">
              Evaluación Exigente · Mínimo 75/100 sin ayudas automáticas · Prioridad:{' '}
              {SKILL_CATEGORY_LABELS[weakestCategory]}
            </p>
            <h1 className="font-display text-3xl font-bold text-[#18201C]">Academia Correctiva</h1>
            <p className="text-sm text-[#525E57]">
              Cada error, pista o reincidencia resta puntos reales. Solo apruebas una clase cuando demuestras precisión autónoma en el tablero.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label htmlFor="lesson-focus-select" className="sr-only">
              Área a reforzar
            </label>
            <select
              id="lesson-focus-select"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as SkillCategory)}
              className="text-xs font-medium bg-[#F6F7F4] border border-[#18201C]/15 rounded-lg px-3 py-2.5 text-[#18201C]"
            >
              {(Object.keys(SKILL_CATEGORY_LABELS) as SkillCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {SKILL_CATEGORY_LABELS[cat]} ({profile.skillRatings[cat]}/100)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleStartSpacedSession}
              disabled={startingSm2 || startingFlash || creatingRemedial || generatingAi}
              data-testid="academy-sm2-btn"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143527] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Brain className="w-4 h-4" aria-hidden="true" />
              {startingSm2
                ? 'Preparando repaso...'
                : spacedStats.dueNowCount > 0
                  ? `Repaso SM-2 (${spacedStats.dueNowCount} hoy)`
                  : 'Repaso SM-2'}
            </button>

            <button
              type="button"
              onClick={handleStartFlashSession}
              disabled={startingFlash || startingSm2 || creatingRemedial || generatingAi}
              data-testid="academy-flash-session-btn"
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7EFEA] disabled:opacity-50 text-[#18201C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Zap className="w-4 h-4 text-[#1B4332]" aria-hidden="true" />
              {startingFlash ? 'Preparando serie...' : 'Sesión Relámpago'}
            </button>

            <button
              type="button"
              onClick={() => handleCreateRemedialRoutine()}
              disabled={creatingRemedial || generatingAi || startingFlash || startingSm2}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7EFEA] disabled:opacity-50 text-[#18201C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Target className="w-4 h-4 text-[#1B4332]" aria-hidden="true" />
              {creatingRemedial ? 'Preparando rutina...' : 'Rutina Correctiva'}
            </button>

            <button
              type="button"
              onClick={handleGenerateCustomClassWithAi}
              disabled={generatingAi || creatingRemedial || startingFlash || startingSm2}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7EFEA] disabled:opacity-50 text-[#18201C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4 text-[#1B4332]" aria-hidden="true" />
              {generatingAi ? 'Creando con IA...' : 'Generar con IA'}
            </button>
          </div>
        </div>

        {/* Adaptive Personal Progress & Mistake Mastery Bar */}
        <div
          data-testid="academy-adaptive-header"
          className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1 text-xs">
            <div>
              <p className="text-[#525E57]">Tu prioridad actual</p>
              <p className="font-bold text-[#18201C] mt-0.5">
                {SKILL_CATEGORY_LABELS[evolutionMetrics.weakestCategory]}{' '}
                <span className="font-mono-num text-[#B45309]">
                  ({evolutionMetrics.weakestRating}/100 → meta 75)
                </span>
              </p>
            </div>
            <div>
              <p className="text-[#525E57]">Memoria espaciada (SM-2)</p>
              <p className="font-bold font-mono-num text-[#1B4332] mt-0.5">
                {spacedStats.totalCards === 0
                  ? `${evolutionMetrics.masteredMistakeLessons}/${evolutionMetrics.realLessonsCount} bloques`
                  : `${spacedStats.dueNowCount} hoy · ${spacedStats.masteredCount}/${spacedStats.totalCards} fijadas (${spacedStats.retentionRatePct}%)`}
              </p>
            </div>
            <div>
              <p className="text-[#525E57]">Siguiente paso recomendado</p>
              <p className="font-semibold text-[#18201C] mt-0.5 leading-snug">{optimalAction.title}</p>
            </div>
          </div>

          <button
            type="button"
            data-testid="academy-recommended-cta"
            onClick={() => {
              if (optimalAction.kind === 'flash_real_mistakes') {
                if (spacedStats.dueNowCount > 0) {
                  void handleStartSpacedSession();
                } else {
                  void handleStartFlashSession();
                }
                return;
              }
              if (optimalAction.targetLessonId) {
                const match = allLessons.find((l) => l.id === optimalAction.targetLessonId);
                if (match) {
                  handleSelectLesson(match);
                  return;
                }
              }
              void handleCreateRemedialRoutine(optimalAction.targetCategory);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#1B4332]/25 hover:bg-[#EBF3EE] text-xs font-semibold text-[#1B4332] whitespace-nowrap shrink-0"
          >
            <span>{optimalAction.ctaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Detected Weaknesses Quick-Fix Strip */}
        {profile.recurringWeaknesses.length > 0 && (
          <div className="pt-4 border-t border-[#18201C]/10 space-y-2.5">
            <p className="text-xs font-semibold text-[#525E57]">
              Fallos frecuentes memorizados en tus partidas (pulsa uno para entrenarlo ahora)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {profile.recurringWeaknesses.slice(0, 3).map((w) => (
                <div
                  key={w.key}
                  className="rounded-xl border border-[#D97706]/25 bg-[#FEF7EC] p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#92400E]">{w.label}</span>
                      <span className="text-[11px] font-mono-num text-[#B45309] shrink-0">
                        {w.occurrences}×
                      </span>
                    </div>
                    <p className="text-xs text-[#78350F] leading-relaxed line-clamp-2">
                      {w.exampleLesson}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCreateRemedialRoutine(w.category)}
                    disabled={creatingRemedial}
                    className="text-left text-xs font-semibold text-[#1B4332] hover:underline"
                  >
                    Corregir este error →
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {actionError && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-xs text-[#991B1B]">
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Lesson List Sidebar */}
        <aside className="lg:col-span-4 space-y-5" aria-label="Lista de clases">
          <div className="flex items-center justify-between gap-2 px-1">
            <label htmlFor="academy-sidebar-filter" className="text-xs font-semibold text-[#525E57]">
              Filtrar por área:
            </label>
            <select
              id="academy-sidebar-filter"
              value={sidebarFilter}
              onChange={(e) => setSidebarFilter(e.target.value as 'all' | SkillCategory)}
              className="text-xs font-medium bg-white border border-[#18201C]/15 rounded-lg px-2.5 py-1.5 text-[#18201C]"
            >
              <option value="all">Todas ({allLessons.length})</option>
              {(Object.keys(SKILL_CATEGORY_LABELS) as SkillCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {SKILL_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
          {personalLessons.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold text-[#1B4332] px-1">
                Tus errores reales y rutinas ({personalLessons.length})
              </h2>
              <div className="space-y-2">
                {personalLessons.map((lesson) => {
                  const selected = lesson.id === activeLesson.id;
                  const done = profile.completedLessonIds.includes(lesson.id);
                  const scoreEntry = profile.lessonScores?.[lesson.id];
                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => handleSelectLesson(lesson)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors ${
                        selected
                          ? 'bg-white border-[#1B4332] ring-1 ring-[#1B4332]'
                          : 'bg-white border-[#18201C]/10 hover:border-[#18201C]/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#18201C] leading-snug">{lesson.title}</h3>
                        {done && (
                          <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" aria-label="Aprobada" />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#525E57] mt-1">
                        <span>
                          {lesson.fromRealGames
                            ? 'Basada en tus partidas'
                            : lesson.generatedByAi
                              ? 'Personalizada por IA'
                              : 'Rutina correctiva'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">
                          {lesson.drills.length} {lesson.drills.length === 1 ? 'ejercicio' : 'ejercicios'}
                        </span>
                        {scoreEntry && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-semibold font-mono-num ${
                                scoreEntry.passed ? 'text-[#059669]' : 'text-[#B91C1C]'
                              }`}
                            >
                              {scoreEntry.bestScore}/100 ({scoreEntry.gradeLabel})
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold text-[#525E57] px-1">
              Fundamentos paso a paso ({foundationalLessons.length})
            </h2>
            <div className="space-y-2">
              {foundationalLessons.map((lesson) => {
                const selected = lesson.id === activeLesson.id;
                const done = profile.completedLessonIds.includes(lesson.id);
                const scoreEntry = profile.lessonScores?.[lesson.id];
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => handleSelectLesson(lesson)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors ${
                      selected
                        ? 'bg-white border-[#1B4332] ring-1 ring-[#1B4332]'
                        : 'bg-white border-[#18201C]/10 hover:border-[#18201C]/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#18201C] leading-snug">{lesson.title}</h3>
                      {done && (
                        <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" aria-label="Aprobada" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#525E57] mt-1">
                      <span>{lesson.difficulty}</span>
                      <span aria-hidden="true">·</span>
                      <span>{SKILL_CATEGORY_LABELS[lesson.category]}</span>
                      {scoreEntry && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-semibold font-mono-num ${
                              scoreEntry.passed ? 'text-[#059669]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {scoreEntry.bestScore}/100 ({scoreEntry.gradeLabel})
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Active Lesson & Interactive Corrective Board */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-5">
          <div className="border-b border-[#18201C]/10 pb-4 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#1B4332]">
                {activeLesson.fromRealGames
                  ? 'Práctica con errores reales de tus partidas'
                  : activeLesson.generatedByAi
                    ? 'Clase Personalizada por IA'
                    : activeLesson.difficulty}
                {' · '}
                {SKILL_CATEGORY_LABELS[activeLesson.category]}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono-num font-semibold text-[#18201C]">
                  Nota del ejercicio: {currentDrillLiveEval.score}/100
                </span>
                {isCompleted && (
                  <span className="text-xs font-semibold text-[#059669] inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Aprobada
                  </span>
                )}
              </div>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#18201C]">{activeLesson.title}</h2>
            <p className="text-sm text-[#2E3833] leading-relaxed">{activeLesson.summary}</p>
            {activeDrill?.sourceGameLabel && (
              <p className="text-xs font-medium text-[#1B4332] pt-0.5">
                Origen real: {activeDrill.sourceGameLabel}
                {activeDrill.nextReviewLabel ? ` · ${activeDrill.nextReviewLabel}` : ''}
              </p>
            )}
            {activeLesson.drills.length > 1 && (
              <div
                data-testid="academy-drill-stepper"
                className="flex flex-wrap items-center gap-1.5 pt-2"
                role="group"
                aria-label="Ejercicios de la clase"
              >
                {activeLesson.drills.map((d, idx) => {
                  const m = lessonMetrics[d.id];
                  const isCurrent = idx === drillIdx;
                  const solvedClean = m?.solved && !m.autoSolved && m.wrongAttempts === 0 && !m.usedHint;
                  const solvedWithPenalty = m?.solved && !solvedClean;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDrillIdx(idx)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold border transition-colors ${
                        isCurrent
                          ? 'bg-[#1B4332] border-[#1B4332] text-white'
                          : solvedClean
                            ? 'bg-[#EBF3EE] border-[#059669]/30 text-[#143527]'
                            : solvedWithPenalty
                              ? 'bg-[#FEF7EC] border-[#D97706]/30 text-[#92400E]'
                              : 'bg-[#F6F7F4] border-[#18201C]/10 text-[#525E57] hover:text-[#18201C]'
                      }`}
                    >
                      Ejercicio {idx + 1}
                      {m?.solved ? (solvedClean ? ' · ✓' : ' · !') : ''}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Interactive Board Drill */}
            <div className="md:col-span-6 space-y-3">
              {activeDrill && (
                <>
                  <ChessBoard
                    fen={drillFen || activeDrill.fen}
                    orientation={activeDrill.playerColor}
                    interactive={drillStatus !== 'solved'}
                    playerColor={activeDrill.playerColor}
                    arrows={boardArrows}
                    onMove={handleDrillMove}
                    boardTestId="academy-drill-board"
                    finishId={
                      getStoredBoardPrefs().boardFinishId &&
                      getStoredBoardPrefs().boardFinishId! in BOARD_FINISHES
                        ? (getStoredBoardPrefs().boardFinishId as BoardFinishId)
                        : 'torneo-esmeralda'
                    }
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleHint}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7EFEA] text-xs font-medium text-[#18201C]"
                      >
                        <Lightbulb className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                        {showSolutionArrow ? 'Ocultar pista' : 'Ver pista (-25 pts)'}
                      </button>

                      {drillStatus !== 'idle' && (
                        <button
                          type="button"
                          onClick={handleResetDrillBoard}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#18201C]/15 bg-white hover:bg-[#F6F7F4] text-xs font-medium text-[#18201C]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          Limpiar tablero
                        </button>
                      )}
                    </div>

                    <span className="text-xs font-mono-num text-[#525E57]">
                      Ejercicio {drillIdx + 1} de {activeLesson.drills.length}
                    </span>
                  </div>

                  {boardArrows.length > 0 && (
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#525E57] px-1">
                      {boardArrows.some((a) => a.kind === 'threat') && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" />
                          Tu intento con fallo
                        </span>
                      )}
                      {boardArrows.some((a) => a.kind === 'recommended') && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#059669]" />
                          Corrección recomendada
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Theory + Deep Error Diagnostic & Strict Grading Panel */}
            <div className="md:col-span-6 space-y-4">
              {activeDrill && (
                <div className="rounded-xl border border-[#18201C]/15 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#525E57]">
                      {activeDrill.sourceGameLabel ?? 'Evaluación práctica en el tablero'}
                    </p>
                    {currentDrillMetrics.solved && (
                      <span
                        className={`text-xs font-semibold font-mono-num ${
                          currentDrillMetrics.autoSolved || currentDrillLiveEval.score < 75
                            ? 'text-[#B91C1C]'
                            : 'text-[#059669]'
                        }`}
                      >
                        {currentDrillLiveEval.score}/100
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-medium text-[#18201C] leading-relaxed">
                    {activeDrill.prompt}
                  </p>

                  {activeDrill.previousMistakeLesson && drillStatus === 'idle' && (
                    <div className="rounded-lg bg-[#FEF7EC] border border-[#D97706]/25 p-3 text-xs text-[#92400E] leading-relaxed">
                      <span className="font-semibold">Qué pasó en tu partida: </span>
                      {activeDrill.previousMistakeLesson}
                    </div>
                  )}

                  {showSolutionArrow && drillStatus !== 'solved' && (
                    <div className="text-xs text-[#92400E] bg-[#FEF7EC] rounded-lg p-3 border border-[#D97706]/25 leading-relaxed">
                      <span className="font-semibold">Orientación (-25 pts en este ejercicio): </span>
                      {activeDrill.hint}
                    </div>
                  )}

                  {/* Detailed Error Analysis & Correction Box */}
                  {drillStatus === 'wrong' && mistakeFeedback && (
                    <div
                      data-testid="academy-mistake-diagnosis"
                      className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[#991B1B] inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          {mistakeFeedback.headline}
                        </p>
                        <span className="text-[11px] font-mono-num font-semibold text-[#B91C1C]">
                          Nota actual: {currentDrillLiveEval.score}/100
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs text-[#7F1D1D] leading-relaxed">
                        <p>
                          <span className="font-semibold">Qué hiciste: </span>
                          {mistakeFeedback.whatWentWrong}
                        </p>
                        <p>
                          <span className="font-semibold">Por qué falla: </span>
                          {mistakeFeedback.whyItFails}
                        </p>
                        <p>
                          <span className="font-semibold">Cómo corregirlo: </span>
                          {mistakeFeedback.howToFix}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setShowSolutionArrow(true);
                            setLessonMetrics((prev) => ({
                              ...prev,
                              [activeDrill.id]: {
                                ...(prev[activeDrill.id] ?? currentDrillMetrics),
                                usedHint: true,
                              },
                            }));
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DC2626]/25 hover:bg-[#FFF5F5] text-xs font-semibold text-[#991B1B]"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Comparar con flecha (-25 pts)
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyCorrection}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7EFEA] text-[#18201C] text-xs font-semibold"
                        >
                          Aplicar solución (máx. 15/100)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Solved Confirmation + Strict Per-Drill Verdict */}
                  {drillStatus === 'solved' && solvedFeedback && (
                    <div
                      data-testid="academy-drill-solved"
                      className={`rounded-xl p-4 space-y-2.5 border ${
                        currentDrillMetrics.autoSolved || currentDrillLiveEval.score < 75
                          ? 'bg-[#FEF7EC] border-[#D97706]/30'
                          : 'bg-[#EBF3EE] border-[#059669]/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-xs font-bold inline-flex items-center gap-1.5 ${
                            currentDrillMetrics.autoSolved || currentDrillLiveEval.score < 75
                              ? 'text-[#92400E]'
                              : 'text-[#143527]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {currentDrillMetrics.autoSolved
                            ? 'Solución mostrada (no válida para aprobar)'
                            : currentDrillLiveEval.score >= 95
                              ? 'Resuelto con precisión limpia'
                              : 'Resuelto con penalizaciones'}
                        </p>
                        <span className="text-xs font-mono-num font-bold text-[#18201C]">
                          {currentDrillLiveEval.score}/100
                        </span>
                      </div>

                      <p className="text-xs text-[#2E3833] leading-relaxed">{solvedFeedback}</p>

                      {activeDrill.cardId && (
                        <p className="text-[11px] font-medium text-[#1B4332]">
                          Repetición espaciada SM-2:{' '}
                          {currentDrillLiveEval.score >= 95
                            ? 'acierto limpio — ampliará días de intervalo al evaluar la clase.'
                            : currentDrillLiveEval.score >= 75
                              ? 'acierto con apoyo — reforzará intervalo al evaluar la clase.'
                              : 'requiere refuerzo — volverá a repaso inmediato para consolidarse.'}
                        </p>
                      )}

                      {currentDrillLiveEval.penalties.length > 0 && (
                        <ul className="text-[11px] text-[#92400E] space-y-0.5 list-disc pl-4">
                          {currentDrillLiveEval.penalties.map((p, i) => (
                            <li key={i}>{p}</li>
                          ))}
                        </ul>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {drillIdx < activeLesson.drills.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => setDrillIdx((i) => i + 1)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold"
                          >
                            Siguiente ejercicio
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        ) : !submittedEval && allDrillsSolvedInSession ? (
                          <>
                            <button
                              type="button"
                              onClick={handleSubmitStrictEvaluation}
                              disabled={completing}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] disabled:opacity-50 text-white text-xs font-semibold"
                            >
                              <Award className="w-3.5 h-3.5" aria-hidden="true" />
                              {completing
                                ? 'Evaluando serie...'
                                : `Evaluar clase (${lessonLiveEvaluation.score}/100)`}
                            </button>
                            {!lessonLiveEvaluation.passed && (
                              <button
                                type="button"
                                onClick={handleRestartLessonFromScratch}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#18201C]/15 bg-white hover:bg-[#F6F7F4] text-xs font-semibold text-[#18201C]"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                Repetir sin ayudas
                              </button>
                            )}
                          </>
                        ) : null}
                      </div>
                    </div>
                  )}

                  {/* Final Strict Evaluation Report Card */}
                  {submittedEval && (
                    <div
                      data-testid="academy-strict-verdict"
                      className={`rounded-xl border p-4 space-y-2.5 ${
                        submittedEval.passed
                          ? 'bg-[#EBF3EE] border-[#059669]/35'
                          : 'bg-[#FEF2F2] border-[#DC2626]/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-bold ${
                            submittedEval.passed ? 'text-[#143527]' : 'text-[#991B1B]'
                          }`}
                        >
                          Acta de Evaluación · {submittedEval.gradeLabel}
                        </span>
                        <span className="text-xs font-mono-num font-bold text-[#18201C]">
                          Nota: {submittedEval.score}/100 · Dominio{' '}
                          {submittedEval.ratingDelta >= 0
                            ? `+${submittedEval.ratingDelta}`
                            : submittedEval.ratingDelta}{' '}
                          pts
                        </span>
                      </div>

                      <p
                        className={`text-xs leading-relaxed ${
                          submittedEval.passed ? 'text-[#143527]' : 'text-[#7F1D1D]'
                        }`}
                      >
                        {submittedEval.critique}
                      </p>

                      <ul className="text-[11px] text-[#525E57] list-disc pl-4 space-y-0.5">
                        {submittedEval.deductionsSummary.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>

                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={handleRestartLessonFromScratch}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#18201C]/15 hover:bg-[#F6F7F4] text-xs font-semibold text-[#18201C]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          {submittedEval.passed
                            ? 'Practicar de nuevo para perfeccionar'
                            : 'Repetir clase desde cero (mín. 75/100)'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Lesson Key Takeaways */}
              <div className="bg-[#F6F7F4] rounded-xl p-4 border border-[#18201C]/10 space-y-2">
                <p className="text-xs font-semibold text-[#1B4332] inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  Criterios de evaluación y reglas clave
                </p>
                <ul className="space-y-1.5 text-xs text-[#2E3833] list-disc pl-4">
                  {activeLesson.keyTakeaways.map((k, i) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
