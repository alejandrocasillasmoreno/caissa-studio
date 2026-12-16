export type PieceColor = 'w' | 'b';

export type AiPersonality = 'equilibrado' | 'agresivo' | 'solido' | 'cazador';

export type SkillTierId = 'principiante' | 'aprendiz' | 'intermedio' | 'avanzado';

export type SkillCategory =
  | 'opening'
  | 'tactics'
  | 'kingSafety'
  | 'centerControl'
  | 'endgame'
  | 'blunderControl';

export type MoveQuality =
  | 'Brillante'
  | 'Excelente'
  | 'Buena'
  | 'Imprecisión'
  | 'Error'
  | 'Error grave';

export interface TacticalMotif {
  id: string;
  label: string;
  category: SkillCategory;
  severity: 'positive' | 'warning' | 'critical';
  detail: string;
}

export interface MoveArrow {
  from: string;
  to: string;
  kind: 'recommended' | 'threat' | 'best';
}

export interface MoveAnalysis {
  ply: number;
  san: string;
  uci: string;
  color: PieceColor;
  fenBefore: string;
  fenAfter: string;
  evalBeforeCp: number;
  evalAfterCp: number;
  cpLoss: number;
  quality: MoveQuality;
  bestMoveSan: string;
  bestMoveUci: string;
  bestMoveFrom: string;
  bestMoveTo: string;
  summary: string;
  detailedReason: string;
  betterMoveReason?: string;
  opponentThreat?: string;
  learningRule?: string;
  motifs: TacticalMotif[];
}

export interface CoachHint {
  recommendedSan: string;
  recommendedUci: string;
  from: string;
  to: string;
  evalCp: number;
  tacticalSummary: string;
  strategicReason: string;
  threatsToWatch: string[];
  learningRule?: string;
  motifs: TacticalMotif[];
}

export interface OpeningStep {
  san: string;
  explanation: string;
}

export interface OpeningEntry {
  id: string;
  eco: string;
  name: string;
  side: PieceColor;
  difficulty: 'Principiante' | 'Intermedio';
  summary: string;
  strategicIdeas: string[];
  commonTrap: string;
  moves: OpeningStep[];
}

export interface LessonDrill {
  id: string;
  prompt: string;
  fen: string;
  playerColor: PieceColor;
  solutionUci: string;
  solutionSan: string;
  hint: string;
  explanation: string;
  previousMistakeSan?: string;
  previousMistakeLesson?: string;
  sourceGameLabel?: string;
  cardId?: string;
  nextReviewLabel?: string;
}

export interface DrillMistakeFeedback {
  headline: string;
  whatWentWrong: string;
  whyItFails: string;
  howToFix: string;
  repeatedGameMistake: boolean;
  severity: 'warning' | 'critical';
  attemptedFrom: string;
  attemptedTo: string;
  recommendedFrom: string;
  recommendedTo: string;
  cpLoss: number;
}

export interface CoachLesson {
  id: string;
  title: string;
  category: SkillCategory;
  difficulty: 'Desde Cero' | 'Intermedio' | 'Personalizada';
  targetWeakness?: string;
  summary: string;
  keyTakeaways: string[];
  drills: LessonDrill[];
  completed?: boolean;
  generatedByAi?: boolean;
  fromRealGames?: boolean;
  createdAt?: string;
}

export interface CompactTurningPoint {
  ply: number;
  playedSan: string;
  bestSan: string;
  quality: MoveQuality;
  fen: string;
  category: SkillCategory;
  lesson: string;
}

export interface CompactGameSummary {
  gameId: string;
  playedAt: string;
  playerColor: PieceColor;
  opponentElo: number;
  result: 'win' | 'loss' | 'draw';
  termination: string;
  openingId: string;
  openingName: string;
  totalMoves: number;
  accuracy: number;
  eloBefore: number;
  eloAfter: number;
  counts: {
    brilliantOrGood: number;
    inaccuracies: number;
    mistakes: number;
    blunders: number;
  };
  learnedMistakes: CompactTurningPoint[];
  learnedStrengths: CompactTurningPoint[];
  categoryScores: Record<SkillCategory, number>;
}

export interface SkillPatternCount {
  key: string;
  label: string;
  category: SkillCategory;
  occurrences: number;
  lastSeenAt: string;
  exampleLesson: string;
}

export interface ProgressReport {
  id: string;
  createdAt: string;
  eloAtReport: number;
  gamesAnalyzedAtReport: number;
  headline: string;
  summary: string;
  strengthsAnalysis: string[];
  weaknessesPlan: string[];
  recommendedFocus: SkillCategory;
  nextMilestone: string;
}

export type LessonGradeTier =
  | 'Dominio Real'
  | 'Aprobado con Reparos'
  | 'Insuficiente'
  | 'Suspendido';

export interface LessonDrillMetrics {
  drillId: string;
  wrongAttempts: number;
  severeMistakes: number;
  repeatedMistakes: number;
  usedHint: boolean;
  autoSolved: boolean;
  solved: boolean;
}

export interface LessonEvaluationResult {
  score: number;
  gradeLabel: LessonGradeTier;
  passed: boolean;
  ratingDelta: number;
  drillScores: { drillId: string; score: number; penalties: string[] }[];
  critique: string;
  deductionsSummary: string[];
}

export interface LessonAttemptSummary {
  bestScore: number;
  lastScore: number;
  gradeLabel: LessonGradeTier;
  attempts: number;
  passed: boolean;
  lastUpdatedAt: string;
}

export interface SpacedReviewCard {
  id: string;
  fen: string;
  playerColor: PieceColor;
  solutionUci: string;
  solutionSan: string;
  previousMistakeSan?: string;
  category: SkillCategory;
  openingName: string;
  sourceGameId?: string;
  lesson: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  lapses: number;
  lastQuality?: number;
  createdAt: string;
  lastReviewedAt?: string;
  nextReviewAt: string;
}

export interface UserLearningProfile {
  profileId: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  currentElo: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  averageAccuracy: number;
  skillRatings: Record<SkillCategory, number>;
  eloHistory: { date: string; elo: number; accuracy: number }[];
  recurringWeaknesses: SkillPatternCount[];
  recurringStrengths: SkillPatternCount[];
  practicedOpenings: Record<
    string,
    {
      attempts: number;
      lastAccuracy: number;
      drillsCompleted?: number;
      bestDrillAccuracy?: number;
      lastDrillAt?: string;
    }
  >;
  completedLessonIds: string[];
  lessonScores?: Record<string, LessonAttemptSummary>;
  spacedCards?: SpacedReviewCard[];
  generatedLessons: CoachLesson[];
  reports: ProgressReport[];
}

export interface ActiveGameSnapshot {
  gameId: string;
  profileId: string;
  playerColor: PieceColor;
  orientation: PieceColor;
  fen: string;
  sanHistory: string[];
  fenHistory: string[];
  lastMove: { from: string; to: string } | null;
  playerAnalyses: MoveAnalysis[];
  openingName?: string;
  aiMode: 'adaptive' | number;
  aiPersonality?: AiPersonality;
  guidedCorrectionMode: boolean;
  boardViewMode?: '3d' | '2d';
  perspective25D?: boolean;
  boardFinishId?: string;
  updatedAt: string;
}

