import React, { useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  FileText,
  Sparkles,
  TrendingUp,
  AlertCircle,
  RotateCcw,
  UserPlus,
  Zap,
  ArrowRight,
} from 'lucide-react';
import { SKILL_CATEGORY_LABELS } from '../chess/curriculum';
import {
  buildGameEvolutionSeries,
  computeAdaptiveMilestones,
  computeEvolutionMetrics,
  computeOptimalNextAction,
  type OptimalNextAction,
} from '../chess/trainingPlan';
import type { CompactGameSummary, ProgressReport, SkillCategory, UserLearningProfile } from '../chess/types';
import { ApiHtmlResponseError, fetchApiJson } from '../utils/apiClient';
import { setCachedProfile } from '../utils/localCoachMemory';
import { ChessDnaRadar } from './ChessDnaRadar';

interface ProgressViewProps {
  profile: UserLearningProfile;
  games: CompactGameSummary[];
  profilesList: { profileId: string; displayName: string; currentElo: number; gamesPlayed: number }[];
  onSwitchProfile: (profileId: string) => void;
  onCreateProfile: (profileId: string, displayName: string) => Promise<void>;
  onResetProfile: () => Promise<void>;
  onProfileUpdated: (profile: UserLearningProfile) => void;
  onTrainWeakness: (category: SkillCategory) => void;
  onExecuteNextAction: (action: OptimalNextAction) => void;
  onStartFlashSession: () => void;
  onStartSm2Session: () => void;
  onGoToOpenings?: () => void;
  onPlayGame?: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  profile,
  games,
  profilesList,
  onSwitchProfile,
  onCreateProfile,
  onResetProfile,
  onProfileUpdated,
  onTrainWeakness,
  onExecuteNextAction,
  onStartFlashSession,
  onStartSm2Session,
  onGoToOpenings,
  onPlayGame,
}) => {
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [chartMetric, setChartMetric] = useState<'elo' | 'accuracy' | 'errors'>('elo');
  const [selectedChartIdx, setSelectedChartIdx] = useState<number | null>(null);

  const evolutionMetrics = useMemo(
    () => computeEvolutionMetrics(profile, games),
    [profile, games]
  );
  const optimalAction = useMemo(
    () => computeOptimalNextAction(profile, games),
    [profile, games]
  );
  const evolutionSeries = useMemo(
    () => buildGameEvolutionSeries(profile, games),
    [profile, games]
  );
  const adaptiveMilestones = useMemo(
    () => computeAdaptiveMilestones(profile, games),
    [profile, games]
  );

  const handleGenerateReport = async () => {
    setReportLoading(true);
    setReportError(null);
    try {
      const data = await fetchApiJson<{ profile: UserLearningProfile }>(
        '/api/coach/progress-report',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: profile.profileId }),
        },
        'No se pudo generar el informe de progreso.'
      );
      onProfileUpdated(data.profile);
    } catch (err) {
      if (err instanceof ApiHtmlResponseError || err instanceof TypeError) {
        const localReport: ProgressReport = {
          id: `rep-local-${Date.now()}`,
          createdAt: new Date().toISOString(),
          eloAtReport: profile.currentElo,
          gamesAnalyzedAtReport: profile.gamesPlayed,
          headline: `Diagnóstico local: enfoque prioritario en ${SKILL_CATEGORY_LABELS[evolutionMetrics.weakestCategory]}`,
          summary: `Con ${profile.gamesPlayed} partidas analizadas y un nivel actual de ${profile.currentElo} ELO (precisión media ${profile.averageAccuracy}%), tu mayor margen de subida rápida está en ${SKILL_CATEGORY_LABELS[evolutionMetrics.weakestCategory]} (${evolutionMetrics.weakestRating}/100).`,
          strengthsAnalysis:
            profile.recurringStrengths.length > 0
              ? profile.recurringStrengths.slice(0, 3).map((s) => `${s.label}: ${s.exampleLesson}`)
              : ['Mantienes buena base práctica y disciplina para revisar tus posiciones.'],
          weaknessesPlan:
            profile.recurringWeaknesses.length > 0
              ? profile.recurringWeaknesses.slice(0, 3).map((w) => `${w.label}: ${w.exampleLesson}`)
              : [`Completar ejercicios autónomos de ${SKILL_CATEGORY_LABELS[evolutionMetrics.weakestCategory]} por encima de 75/100.`],
          recommendedFocus: evolutionMetrics.weakestCategory,
          nextMilestone: optimalAction.ctaLabel,
        };
        const updatedProfile: UserLearningProfile = {
          ...profile,
          reports: [localReport, ...profile.reports].slice(0, 10),
        };
        setCachedProfile(updatedProfile);
        onProfileUpdated(updatedProfile);
      } else {
        setReportError(err instanceof Error ? err.message : 'Error generando el informe.');
      }
    } finally {
      setReportLoading(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const id = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || `alumno-${Date.now()}`;
    setCreatingProfile(true);
    try {
      await onCreateProfile(id, clean);
      setNewName('');
    } finally {
      setCreatingProfile(false);
    }
  };

  // Multi-metric SVG evolution geometry
  const metricValues = evolutionSeries.map((pt) =>
    chartMetric === 'elo' ? pt.elo : chartMetric === 'accuracy' ? pt.accuracy : pt.errorsPerGame
  );
  const rawMin = Math.min(...metricValues);
  const rawMax = Math.max(...metricValues);
  const pad = chartMetric === 'elo' ? 25 : chartMetric === 'accuracy' ? 8 : 1;
  const minVal = chartMetric === 'elo' ? rawMin - pad : Math.max(0, rawMin - pad);
  const maxVal = chartMetric === 'accuracy' ? Math.min(100, rawMax + pad) : rawMax + pad;
  const spanVal = Math.max(chartMetric === 'errors' ? 2 : 12, maxVal - minVal);

  const chartCoords = evolutionSeries
    .map((pt, idx) => {
      const val =
        chartMetric === 'elo' ? pt.elo : chartMetric === 'accuracy' ? pt.accuracy : pt.errorsPerGame;
      const x = evolutionSeries.length === 1 ? 150 : 20 + (idx / (evolutionSeries.length - 1)) * 260;
      const y = 78 - ((val - minVal) / spanVal) * 54;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const firstVal = metricValues[0] ?? 0;
  const latestVal = metricValues[metricValues.length - 1] ?? 0;
  const chartDelta = Number((latestVal - firstVal).toFixed(1));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header + Profile Management */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#18201C]">Progreso y Diagnóstico</h1>
          <p className="text-sm text-[#525E57] mt-1">
            Memoria compacta del entrenador: fallos aprendidos, fortalezas y evolución de tu nivel ELO.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="profile-switcher" className="sr-only">
            Perfil de estudiante
          </label>
          <select
            id="profile-switcher"
            value={profile.profileId}
            onChange={(e) => onSwitchProfile(e.target.value)}
            className="text-xs font-medium bg-white border border-[#18201C]/15 rounded-lg px-3 py-2 text-[#18201C]"
          >
            {profilesList.map((p) => (
              <option key={p.profileId} value={p.profileId}>
                {p.displayName} ({p.currentElo} ELO · {p.gamesPlayed} part.)
              </option>
            ))}
          </select>

          <form onSubmit={handleCreateSubmit} className="flex items-center gap-1.5">
            <label htmlFor="new-profile-input" className="sr-only">
              Nombre del nuevo alumno
            </label>
            <input
              id="new-profile-input"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nuevo perfil..."
              className="w-36 text-xs bg-white border border-[#18201C]/15 rounded-lg px-3 py-2 text-[#18201C] placeholder:text-[#525E57]"
            />
            <button
              type="submit"
              disabled={creatingProfile || !newName.trim()}
              aria-label="Crear perfil de alumno"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#18201C]/15 bg-white hover:bg-[#F6F7F4] disabled:opacity-45 text-xs font-medium text-[#18201C]"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Crear
            </button>
          </form>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#18201C]/15 bg-white hover:bg-[#FEF2F2] text-xs font-medium text-[#525E57] hover:text-[#B91C1C]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reiniciar
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  await onResetProfile();
                  setConfirmReset(false);
                }}
                className="px-3 py-2 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
              >
                Confirmar borrado
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2.5 py-2 rounded-lg border border-[#18201C]/15 bg-white text-xs text-[#525E57]"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#18201C]/10 p-4 space-y-1.5">
          <p className="text-xs text-[#525E57]">Nivel Caissa · {evolutionMetrics.rankInfo.tierTitle}</p>
          <p className="text-2xl font-bold font-mono-num text-[#1B4332]">{profile.currentElo} ELO</p>
          <div className="space-y-1">
            <div className="h-1.5 w-full bg-[#EEF1ED] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1B4332] rounded-full"
                style={{ width: `${evolutionMetrics.rankInfo.progressPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[#525E57]">
              Meta {evolutionMetrics.rankInfo.nextTierTitle} ({evolutionMetrics.rankInfo.nextTierElo})
            </p>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#18201C]/10 p-4">
          <p className="text-xs text-[#525E57]">Partidas Analizadas</p>
          <p className="text-2xl font-bold font-mono-num text-[#18201C] mt-1">{profile.gamesPlayed}</p>
          <p className="text-xs text-[#525E57] font-mono-num mt-0.5">
            {profile.wins}G · {profile.draws}E · {profile.losses}P
          </p>
        </div>
        <div className="bg-white rounded-xl border border-[#18201C]/10 p-4">
          <p className="text-xs text-[#525E57]">Precisión Media</p>
          <p className="text-2xl font-bold font-mono-num text-[#18201C] mt-1">{profile.averageAccuracy}%</p>
          <p
            className={`text-xs font-mono-num mt-0.5 ${
              evolutionMetrics.accuracyDeltaRecent >= 0 ? 'text-[#059669]' : 'text-[#B91C1C]'
            }`}
          >
            {evolutionMetrics.accuracyDeltaRecent >= 0
              ? `+${evolutionMetrics.accuracyDeltaRecent}%`
              : `${evolutionMetrics.accuracyDeltaRecent}%`}{' '}
            reciente
          </p>
        </div>
        <div className="bg-white rounded-xl border border-[#18201C]/10 p-4">
          <p className="text-xs text-[#525E57]">Errores por Partida</p>
          <p className="text-2xl font-bold font-mono-num text-[#18201C] mt-1">
            {evolutionMetrics.blunderRatePerGame}
          </p>
          <p
            className={`text-xs font-mono-num mt-0.5 ${
              evolutionMetrics.blunderTrendDelta <= 0 ? 'text-[#059669]' : 'text-[#B91C1C]'
            }`}
          >
            {evolutionMetrics.blunderTrendDelta === 0
              ? 'Sin cambios'
              : evolutionMetrics.blunderTrendDelta < 0
                ? `${evolutionMetrics.blunderTrendDelta} vs inicio`
                : `+${evolutionMetrics.blunderTrendDelta} vs inicio`}
          </p>
        </div>
      </div>

      {/* Accelerated Evolution & Optimal Next Step */}
      <section
        data-testid="evolution-plan-card"
        className="bg-white rounded-2xl border border-[#1B4332]/25 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#18201C]/10 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#1B4332]">Plan acelerado de evolución</span>
              <span aria-hidden="true" className="text-[#525E57]">·</span>
              <span
                className={`font-semibold ${
                  evolutionMetrics.readinessPaceLabel === 'En aceleración'
                    ? 'text-[#059669]'
                    : evolutionMetrics.readinessPaceLabel === 'Requiere corrección'
                      ? 'text-[#B91C1C]'
                      : 'text-[#525E57]'
                }`}
              >
                {evolutionMetrics.readinessPaceLabel}
              </span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#18201C]">
              {optimalAction.title}
            </h2>
            <p className="text-sm text-[#2E3833] leading-relaxed max-w-3xl">
              {optimalAction.description}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onExecuteNextAction(optimalAction)}
              data-testid="execute-optimal-action-btn"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <span>{optimalAction.ctaLabel}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            {optimalAction.kind !== 'flash_real_mistakes' && (
              <button
                type="button"
                onClick={onStartFlashSession}
                data-testid="progress-flash-session-btn"
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7EFEA] text-[#18201C] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Zap className="w-4 h-4 text-[#1B4332]" aria-hidden="true" />
                Sesión Relámpago (5 min)
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3.5">
            <p className="text-[#525E57]">Tendencia reciente ELO</p>
            <p
              className={`text-lg font-bold font-mono-num mt-0.5 ${
                evolutionMetrics.eloDeltaRecent > 0
                  ? 'text-[#059669]'
                  : evolutionMetrics.eloDeltaRecent < 0
                    ? 'text-[#B91C1C]'
                    : 'text-[#18201C]'
              }`}
            >
              {evolutionMetrics.eloDeltaRecent >= 0
                ? `+${evolutionMetrics.eloDeltaRecent}`
                : evolutionMetrics.eloDeltaRecent}{' '}
              ELO
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3.5">
            <p className="text-[#525E57]">Tendencia de precisión</p>
            <p
              className={`text-lg font-bold font-mono-num mt-0.5 ${
                evolutionMetrics.accuracyDeltaRecent > 0
                  ? 'text-[#059669]'
                  : evolutionMetrics.accuracyDeltaRecent < 0
                    ? 'text-[#B91C1C]'
                    : 'text-[#18201C]'
              }`}
            >
              {evolutionMetrics.accuracyDeltaRecent >= 0
                ? `+${evolutionMetrics.accuracyDeltaRecent}%`
                : `${evolutionMetrics.accuracyDeltaRecent}%`}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3.5">
            <p className="text-[#525E57]">Prioridad de mejora</p>
            <p className="text-sm font-bold text-[#92400E] mt-1">
              {SKILL_CATEGORY_LABELS[evolutionMetrics.weakestCategory]} ({evolutionMetrics.weakestRating}/100)
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3.5">
            <p className="text-[#525E57]">Impacto esperado</p>
            <p className="text-sm font-semibold text-[#1B4332] mt-1">
              {optimalAction.expectedImpact}
            </p>
          </div>
        </div>
      </section>

      {/* Skill Breakdown (6-Axis DNA Radar + Precision Bars) + ELO Evolution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-[#18201C]">
              ADN Ajedrecístico de 6 Dimensiones
            </h2>
            <span className="text-xs text-[#525E57]">
              Más fuerte: {SKILL_CATEGORY_LABELS[evolutionMetrics.strongestCategory]} ({evolutionMetrics.strongestRating}/100)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-6">
              <ChessDnaRadar
                skillRatings={profile.skillRatings}
                weakestCategory={evolutionMetrics.weakestCategory}
                onSelectCategory={onTrainWeakness}
              />
            </div>

            <div className="md:col-span-6 space-y-3">
              {(Object.keys(SKILL_CATEGORY_LABELS) as SkillCategory[]).map((cat) => {
                const score = profile.skillRatings[cat] ?? 50;
                const isWeak = score < 62;
                return (
                  <div key={cat} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#18201C]">{SKILL_CATEGORY_LABELS[cat]}</span>
                      <div className="flex items-center gap-2.5">
                        <span className={`font-mono-num font-semibold ${isWeak ? 'text-[#B45309]' : 'text-[#1B4332]'}`}>
                          {score}/100
                        </span>
                        <button
                          type="button"
                          onClick={() => onTrainWeakness(cat)}
                          className="text-[#1B4332] hover:underline font-medium"
                        >
                          Entrenar
                        </button>
                      </div>
                    </div>
                    <div className="h-2 w-full bg-[#EEF1ED] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isWeak ? 'bg-[#D97706]' : 'bg-[#1B4332]'
                        }`}
                        style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section
          data-testid="evolution-chart-card"
          className="lg:col-span-5 bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xl font-bold text-[#18201C]">Evolución Medida</h2>
              <TrendingUp className="w-4 h-4 text-[#1B4332]" aria-hidden="true" />
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-[#F6F7F4] rounded-lg border border-[#18201C]/10">
              {[
                { id: 'elo', label: 'ELO' },
                { id: 'accuracy', label: 'Precisión' },
                { id: 'errors', label: 'Errores' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChartMetric(tab.id as 'elo' | 'accuracy' | 'errors')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold ${
                    chartMetric === tab.id
                      ? 'bg-white text-[#1B4332] shadow-xs'
                      : 'text-[#525E57] hover:text-[#18201C]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#F6F7F4] rounded-xl p-3 border border-[#18201C]/10">
            <svg viewBox="0 0 300 96" className="w-full h-36" aria-label="Gráfica de evolución por partida">
              <line x1="20" y1="78" x2="280" y2="78" stroke="#D1D5DB" strokeWidth="1" />
              <line x1="20" y1="24" x2="280" y2="24" stroke="#E5E7EB" strokeDasharray="3 3" strokeWidth="1" />
              {evolutionSeries.length > 1 && (
                <polyline
                  fill="none"
                  stroke={chartMetric === 'errors' ? '#D97706' : '#1B4332'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={chartCoords}
                />
              )}
              {evolutionSeries.map((pt, idx) => {
                const val =
                  chartMetric === 'elo'
                    ? pt.elo
                    : chartMetric === 'accuracy'
                      ? pt.accuracy
                      : pt.errorsPerGame;
                const x =
                  evolutionSeries.length === 1 ? 150 : 20 + (idx / (evolutionSeries.length - 1)) * 260;
                const y = 78 - ((val - minVal) / spanVal) * 54;
                const suffix = chartMetric === 'accuracy' ? '%' : '';
                const activeIdx =
                  selectedChartIdx !== null && selectedChartIdx < evolutionSeries.length
                    ? selectedChartIdx
                    : evolutionSeries.length - 1;
                const isSelectedPt = idx === activeIdx;
                return (
                  <g
                    key={`${pt.label}-${idx}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${pt.label}: ${pt.elo} ELO, ${pt.accuracy}% precisión, ${pt.errorsPerGame} errores`}
                    onClick={() => setSelectedChartIdx(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedChartIdx(idx);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <circle cx={x} cy={y} r="10" fill="transparent" />
                    {isSelectedPt && (
                      <circle
                        cx={x}
                        cy={y}
                        r="6.8"
                        fill="none"
                        stroke={chartMetric === 'errors' ? '#D97706' : '#1B4332'}
                        strokeWidth="1.5"
                        opacity="0.4"
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r={isSelectedPt ? '4.8' : '3.6'}
                      fill={chartMetric === 'errors' ? '#D97706' : '#1B4332'}
                    />
                    {(idx === 0 || idx === evolutionSeries.length - 1 || isSelectedPt || evolutionSeries.length <= 5) && (
                      <>
                        <text
                          x={x}
                          y={y - 9}
                          textAnchor="middle"
                          fontSize="9"
                          fill="#18201C"
                          fontFamily="monospace"
                        >
                          {val}
                          {suffix}
                        </text>
                        <text
                          x={x}
                          y={91}
                          textAnchor="middle"
                          fontSize="8"
                          fill="#525E57"
                          fontFamily="monospace"
                        >
                          {pt.label}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {evolutionSeries.length > 0 && (() => {
            const activeIdx =
              selectedChartIdx !== null && selectedChartIdx < evolutionSeries.length
                ? selectedChartIdx
                : evolutionSeries.length - 1;
            const activePt = evolutionSeries[activeIdx];
            return (
              <div
                data-testid="evolution-point-inspector"
                className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#EBF3EE] rounded-lg px-3 py-2 border border-[#1B4332]/15 text-[#143527]"
              >
                <span className="font-semibold font-mono-num truncate">
                  {activePt.label} · {activePt.openingName}
                </span>
                <span className="font-mono-num shrink-0">
                  {activePt.elo} ELO · {activePt.accuracy}% prec. · {activePt.errorsPerGame} err.
                </span>
              </div>
            );
          })()}

          <div className="flex items-center justify-between text-xs bg-[#F6F7F4] rounded-lg px-3 py-2 border border-[#18201C]/10">
            <span className="text-[#525E57]">
              Inicio → Actual:{' '}
              <strong className="font-mono-num text-[#18201C]">
                {firstVal}
                {chartMetric === 'accuracy' ? '%' : ''} → {latestVal}
                {chartMetric === 'accuracy' ? '%' : ''}
              </strong>
            </span>
            <span
              className={`font-mono-num font-bold ${
                chartMetric === 'errors'
                  ? chartDelta <= 0
                    ? 'text-[#059669]'
                    : 'text-[#B91C1C]'
                  : chartDelta >= 0
                    ? 'text-[#059669]'
                    : 'text-[#B91C1C]'
              }`}
            >
              {chartDelta > 0 ? `+${chartDelta}` : chartDelta}
              {chartMetric === 'accuracy' ? '%' : ''}
            </span>
          </div>
        </section>
      </div>

      {/* SM-2 Memory Retention & White/Black Color Balance */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section
          data-testid="spaced-memory-card"
          className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#18201C] inline-flex items-center gap-2">
                <Brain className="w-5 h-5 text-[#1B4332]" aria-hidden="true" />
                Memoria Espaciada (SM-2)
              </h2>
              <span className="text-xs font-mono-num font-semibold text-[#1B4332]">
                {evolutionMetrics.spacedRetentionPct}% retención
              </span>
            </div>
            <p className="text-xs text-[#525E57] leading-relaxed">
              Cada error real se convierte en una tarjeta programada con intervalos crecientes para fijar la solución antes de que la olvides.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3">
              <p className="text-[#525E57]">Para hoy</p>
              <p className="text-lg font-bold font-mono-num text-[#B45309] mt-0.5">
                {evolutionMetrics.dueSpacedCardsCount}
              </p>
            </div>
            <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3">
              <p className="text-[#525E57]">Consolidadas</p>
              <p className="text-lg font-bold font-mono-num text-[#1B4332] mt-0.5">
                {evolutionMetrics.masteredSpacedCardsCount}
              </p>
            </div>
            <div className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-3">
              <p className="text-[#525E57]">Tarjetas</p>
              <p className="text-lg font-bold font-mono-num text-[#18201C] mt-0.5">
                {evolutionMetrics.spacedTotalCardsCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-[#525E57]">
              {evolutionMetrics.dueSpacedCardsCount > 0
                ? 'Tienes fallos listos para repaso hoy.'
                : 'Todas tus tarjetas al día o listas para reforzar.'}
            </span>
            <button
              type="button"
              data-testid="progress-sm2-btn"
              onClick={onStartSm2Session}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {evolutionMetrics.dueSpacedCardsCount > 0
                ? `Repasar ${evolutionMetrics.dueSpacedCardsCount} fallos hoy`
                : 'Abrir Repaso SM-2'}
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section
          data-testid="color-balance-card"
          className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-[#18201C]">Rendimiento por Color</h2>
            <p className="text-xs text-[#525E57]">
              Comparativa de resultados según lleves piezas Blancas o Negras para equilibrar tu repertorio.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#18201C]">
                  Con Blancas · {evolutionMetrics.whiteGamesCount} part.
                </span>
                <span className="font-mono-num font-bold text-[#1B4332]">
                  {evolutionMetrics.whiteWinRatePct !== null
                    ? `${evolutionMetrics.whiteWinRatePct}% efectividad`
                    : 'Sin partidas aún'}
                </span>
              </div>
              <div className="h-2.5 w-full bg-[#EEF1ED] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1B4332] rounded-full transition-all duration-300"
                  style={{ width: `${evolutionMetrics.whiteWinRatePct ?? 0}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#18201C]">
                  Con Negras · {evolutionMetrics.blackGamesCount} part.
                </span>
                <span className="font-mono-num font-bold text-[#18201C]">
                  {evolutionMetrics.blackWinRatePct !== null
                    ? `${evolutionMetrics.blackWinRatePct}% efectividad`
                    : 'Sin partidas aún'}
                </span>
              </div>
              <div className="h-2.5 w-full bg-[#EEF1ED] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#3D4B43] rounded-full transition-all duration-300"
                  style={{ width: `${evolutionMetrics.blackWinRatePct ?? 0}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-[#525E57] pt-1">
            <span>
              {evolutionMetrics.blackGamesCount === 0
                ? 'Prueba jugar tu próxima partida con Negras para medir tu defensa.'
                : evolutionMetrics.whiteWinRatePct !== null &&
                    evolutionMetrics.blackWinRatePct !== null &&
                    evolutionMetrics.blackWinRatePct < evolutionMetrics.whiteWinRatePct - 15
                  ? 'Rindes mejor con Blancas; refuerza una defensa fija en Aperturas.'
                  : 'Buen equilibrio entre juego de ataque con Blancas y defensa con Negras.'}
            </span>
            {onGoToOpenings && (
              <button
                type="button"
                onClick={onGoToOpenings}
                className="font-semibold text-[#1B4332] hover:underline whitespace-nowrap shrink-0"
              >
                Ver defensas →
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Personalized Evolution Milestones */}
      <section
        data-testid="adaptive-milestones"
        className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-[#18201C]">Metas Adaptadas a Tu Evolución</h2>
            <p className="text-xs text-[#525E57]">
              Objetivos calculados dinámicamente según tus partidas, errores pendientes y aperturas.
            </p>
          </div>
          <span className="text-xs font-mono-num font-semibold text-[#1B4332]">
            {adaptiveMilestones.filter((m) => m.completed).length} / {adaptiveMilestones.length} completadas
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {adaptiveMilestones.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                m.completed
                  ? 'bg-[#EBF3EE] border-[#059669]/25'
                  : 'bg-[#F6F7F4] border-[#18201C]/10'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#18201C] leading-snug">{m.title}</h3>
                  <span className="text-[11px] font-mono-num font-semibold text-[#1B4332] shrink-0">
                    {m.progressLabel}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-white rounded-full overflow-hidden border border-[#18201C]/10">
                  <div
                    className={`h-full rounded-full ${m.completed ? 'bg-[#059669]' : 'bg-[#1B4332]'}`}
                    style={{ width: `${Math.max(4, m.progressPct)}%` }}
                  />
                </div>
                <p className="text-xs text-[#525E57] leading-relaxed">{m.detail}</p>
              </div>

              {!m.completed && (
                <button
                  type="button"
                  onClick={() => {
                    if (m.actionTab === 'openings' && onGoToOpenings) {
                      onGoToOpenings();
                    } else if (m.actionTab === 'play' && onPlayGame) {
                      onPlayGame();
                    } else {
                      onTrainWeakness(m.targetCategory ?? evolutionMetrics.weakestCategory);
                    }
                  }}
                  className="text-left text-xs font-semibold text-[#1B4332] hover:underline"
                >
                  {m.ctaLabel} →
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Strengths & Weaknesses Learned */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-3">
          <h2 className="font-display text-xl font-bold text-[#18201C]">Puntos Fuertes Memorizados</h2>
          {profile.recurringStrengths.length === 0 ? (
            <p className="text-xs text-[#525E57]">Juega y analiza tu primera partida para detectar tus fortalezas.</p>
          ) : (
            <ul className="space-y-2.5">
              {profile.recurringStrengths.map((s) => (
                <li key={s.key} className="rounded-xl bg-[#EBF3EE] p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#143527] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
                      {s.label}
                    </span>
                    <span className="font-mono-num text-[#1B4332]">{s.occurrences}× detectado</span>
                  </div>
                  <p className="text-xs text-[#2E3833] leading-relaxed">{s.exampleLesson}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-3">
          <h2 className="font-display text-xl font-bold text-[#18201C]">Puntos Débiles a Mejorar</h2>
          {profile.recurringWeaknesses.length === 0 ? (
            <p className="text-xs text-[#525E57]">Aún no hay errores recurrentes registrados en este perfil.</p>
          ) : (
            <ul className="space-y-2.5">
              {profile.recurringWeaknesses.map((w) => (
                <li key={w.key} className="rounded-xl bg-[#FEF7EC] border border-[#D97706]/20 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#92400E] inline-flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                      {w.label}
                    </span>
                    <span className="font-mono-num text-[#92400E]">{w.occurrences}× detectado</span>
                  </div>
                  <p className="text-xs text-[#2E3833] leading-relaxed">{w.exampleLesson}</p>
                  <button
                    type="button"
                    onClick={() => onTrainWeakness(w.category)}
                    className="text-xs font-semibold text-[#1B4332] hover:underline"
                  >
                    Generar clase para corregir este punto →
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Personalized AI Progress Reports */}
      <section className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#18201C]/10 pb-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#18201C]">Informes de Progreso Personalizados</h2>
            <p className="text-xs text-[#525E57] mt-0.5">
              Redactados por tu entrenador IA a partir de los resúmenes compactos almacenados en disco.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={reportLoading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143527] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            {reportLoading ? 'Redactando informe...' : 'Generar Informe Personalizado'}
          </button>
        </div>

        {reportError && (
          <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs text-[#991B1B]">
            {reportError}
          </div>
        )}

        {profile.reports.length === 0 ? (
          <div className="py-4 text-xs text-[#525E57] flex items-center gap-2">
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>Pulsa &quot;Generar Informe Personalizado&quot; para obtener una evaluación completa de tu historial.</span>
          </div>
        ) : (
          <div className="space-y-4">
            {profile.reports.map((rep) => (
              <article key={rep.id} className="rounded-xl bg-[#F6F7F4] border border-[#18201C]/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#18201C]">{rep.headline}</h3>
                  <span className="text-xs font-mono-num text-[#525E57]">
                    {rep.createdAt.slice(0, 10)} · {rep.eloAtReport} ELO · {rep.gamesAnalyzedAtReport} part.
                  </span>
                </div>
                <p className="text-sm text-[#2E3833] leading-relaxed">{rep.summary}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#1B4332] mb-1">Lo que ya haces bien</p>
                    <ul className="list-disc pl-4 space-y-1 text-[#2E3833]">
                      {rep.strengthsAnalysis.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-[#92400E] mb-1">Plan de mejora</p>
                    <ul className="list-disc pl-4 space-y-1 text-[#2E3833]">
                      {rep.weaknessesPlan.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="text-xs text-[#18201C] pt-1 border-t border-[#18201C]/10">
                  <span className="font-semibold">Siguiente meta: </span>
                  {rep.nextMilestone}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Compact Analyzed Games Folder Archive */}
      <section className="bg-white rounded-2xl border border-[#18201C]/10 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#18201C]">Partidas Analizadas (Archivo Compacto)</h2>
            <p className="text-xs text-[#525E57]">
              Solo se conservan los aciertos y errores clave de cada partida para mantener la memoria ligera y rápida.
            </p>
          </div>
          <span className="text-xs font-mono-num text-[#525E57]">{games.length} guardadas</span>
        </div>

        {games.length === 0 ? (
          <p className="text-xs text-[#525E57]">No hay partidas guardadas todavía en este perfil.</p>
        ) : (
          <div className="divide-y divide-[#18201C]/10">
            {games.map((g) => (
              <div key={g.gameId} className="py-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold text-xs ${
                        g.result === 'win'
                          ? 'text-[#059669]'
                          : g.result === 'loss'
                            ? 'text-[#DC2626]'
                            : 'text-[#525E57]'
                      }`}
                    >
                      {g.result === 'win' ? 'Victoria' : g.result === 'loss' ? 'Derrota' : 'Tablas'}
                    </span>
                    <span aria-hidden="true" className="text-[#525E57]">·</span>
                    <span className="font-semibold text-[#18201C]">{g.openingName}</span>
                    <span aria-hidden="true" className="text-[#525E57]">·</span>
                    <span className="text-xs text-[#525E57] font-mono-num">{g.playedAt.slice(0, 10)}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono-num text-[#525E57]">
                    <span>Precisión {g.accuracy}%</span>
                    <span>
                      ELO {g.eloBefore} → {g.eloAfter}
                    </span>
                  </div>
                </div>

                {g.learnedMistakes.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="text-[#92400E]">
                      <span className="font-semibold">Error memorizado: </span>
                      {g.learnedMistakes[0].lesson}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onExecuteNextAction({
                          kind: 'targeted_weakness',
                          title: `Entrenar fallo en ${SKILL_CATEGORY_LABELS[g.learnedMistakes[0].category]}`,
                          description: g.learnedMistakes[0].lesson,
                          ctaLabel: 'Entrenar este fallo',
                          targetCategory: g.learnedMistakes[0].category,
                          targetLessonId: `real-errors-${g.learnedMistakes[0].category}`,
                          expectedImpact: '+4 a +6 pts en el área afectada',
                        })
                      }
                      className="text-xs font-semibold text-[#1B4332] hover:underline whitespace-nowrap shrink-0"
                    >
                      Entrenar este fallo →
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
