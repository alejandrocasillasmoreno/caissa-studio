import fs from 'node:fs/promises';
import path from 'node:path';
import {
  applyGameSummaryToProfile,
  applyGeneratedLessonToProfile,
  applyLessonCompletionToProfile,
  applyOpeningDrillToProfile,
  applyProgressReportToProfile,
  applySpacedReviewResultsToProfile,
  createDefaultProfile,
} from '../../src/chess/profileMemory';
import { enrollGameMistakesIntoCards } from '../../src/chess/spacedRepetition';
import type {
  ActiveGameSnapshot,
  CoachLesson,
  CompactGameSummary,
  LessonDrillMetrics,
  LessonEvaluationResult,
  ProgressReport,
  SkillCategory,
  UserLearningProfile,
} from '../../src/chess/types';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,48}$/;
const MAX_COMPACT_GAMES_PER_PROFILE = 50;

export class MemoryValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MemoryValidationError';
  }
}

export class MemoryStorageService {
  private readonly baseDir: string;
  private readonly profilesDir: string;
  private readonly gamesDir: string;
  private readonly activeGamesDir: string;

  constructor(baseDir: string = process.env.MEMORY_DATA_DIR || path.resolve(process.cwd(), 'data', 'coach-memory')) {
    this.baseDir = path.resolve(baseDir);
    this.profilesDir = path.join(this.baseDir, 'profiles');
    this.gamesDir = path.join(this.baseDir, 'analyzed-games');
    this.activeGamesDir = path.join(this.baseDir, 'active-games');
  }

  public assertSafeId(id: string, label = 'id'): string {
    if (!id || typeof id !== 'string' || !SAFE_ID_REGEX.test(id)) {
      throw new MemoryValidationError(`Identificador inválido para ${label}.`);
    }
    return id;
  }

  private resolveSafePath(targetDir: string, ...segments: string[]): string {
    const resolved = path.resolve(targetDir, ...segments);
    if (!resolved.startsWith(targetDir + path.sep) && resolved !== targetDir) {
      throw new MemoryValidationError('Ruta fuera del directorio permitido.');
    }
    return resolved;
  }

  private async ensureDirs(profileId?: string): Promise<void> {
    await fs.mkdir(this.profilesDir, { recursive: true });
    await fs.mkdir(this.gamesDir, { recursive: true });
    await fs.mkdir(this.activeGamesDir, { recursive: true });
    if (profileId) {
      const safeId = this.assertSafeId(profileId, 'profileId');
      const userGamesDir = this.resolveSafePath(this.gamesDir, safeId);
      await fs.mkdir(userGamesDir, { recursive: true });
    }
  }

  private async atomicWriteJson(filePath: string, data: unknown): Promise<void> {
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmpPath, filePath);
  }

  private createBlankProfile(profileId: string, displayName: string): UserLearningProfile {
    return createDefaultProfile(profileId, displayName);
  }

  private buildInitialSeedData(profileId: string): {
    profile: UserLearningProfile;
    seedGames: CompactGameSummary[];
  } {
    const now = Date.now();
    const d1 = new Date(now - 2 * 86400_000).toISOString();
    const d2 = new Date(now - 86400_000).toISOString();

    const seedGames: CompactGameSummary[] = [
      {
        gameId: 'seed-italiana-01',
        playedAt: d1,
        playerColor: 'w',
        opponentElo: 550,
        result: 'loss',
        termination: 'Jaque mate',
        openingId: 'italiana',
        openingName: 'Apertura Italiana',
        totalMoves: 24,
        accuracy: 64,
        eloBefore: 550,
        eloAfter: 542,
        counts: { brilliantOrGood: 7, inaccuracies: 2, mistakes: 2, blunders: 1 },
        learnedMistakes: [
          {
            ply: 11,
            playedSan: 'Ng5',
            bestSan: 'O-O',
            quality: 'Error grave',
            fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 6',
            category: 'kingSafety',
            lesson: 'Fallo en el posicionamiento del caballo: salió al ataque antes de poner a salvo a tu rey con el enroque.',
          },
          {
            ply: 17,
            playedSan: 'Bxf7+',
            bestSan: 'Nc3',
            quality: 'Error',
            fen: 'r1bq1rk1/pppp1ppp/2n2n2/2b1p1N1/2B1P3/3P4/PPP2PPP/RNBQK2R w KQ - 2 9',
            category: 'blunderControl',
            lesson: 'Sacrificaste tu alfil sin suficientes piezas apoyando el ataque.',
          },
        ],
        learnedStrengths: [
          {
            ply: 3,
            playedSan: 'Nf3',
            bestSan: 'Nf3',
            quality: 'Excelente',
            fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
            category: 'centerControl',
            lesson: 'Buen posicionamiento inicial de tu caballo presionando el centro desde el principio.',
          },
        ],
        categoryScores: {
          opening: 72,
          tactics: 54,
          kingSafety: 48,
          centerControl: 78,
          endgame: 52,
          blunderControl: 56,
        },
      },
      {
        gameId: 'seed-londres-02',
        playedAt: d2,
        playerColor: 'w',
        opponentElo: 540,
        result: 'win',
        termination: 'Jaque mate',
        openingId: 'londres',
        openingName: 'Sistema Londres',
        totalMoves: 30,
        accuracy: 76,
        eloBefore: 542,
        eloAfter: 566,
        counts: { brilliantOrGood: 11, inaccuracies: 2, mistakes: 1, blunders: 0 },
        learnedMistakes: [
          {
            ply: 19,
            playedSan: 'Qd2',
            bestSan: 'Nxe5',
            quality: 'Imprecisión',
            fen: 'r2q1rk1/ppp1bppp/2n1pn2/3p4/3P1B2/2NBPN2/PPP2PPP/R2Q1RK1 w - - 0 10',
            category: 'tactics',
            lesson: 'Revisa siempre si el rival dejó una pieza o peón central sin suficiente defensa.',
          },
        ],
        learnedStrengths: [
          {
            ply: 5,
            playedSan: 'Bf4',
            bestSan: 'Bf4',
            quality: 'Excelente',
            fen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2',
            category: 'opening',
            lesson: 'Sacaste tu alfil al juego antes de bloquear su diagonal con tus propios peones centrales.',
          },
          {
            ply: 13,
            playedSan: 'O-O',
            bestSan: 'O-O',
            quality: 'Excelente',
            fen: 'r1bq1rk1/ppp1bppp/2n1pn2/3p4/3P1B2/2NBPN2/PPP2PPP/RN1QK2R w KQ - 4 7',
            category: 'kingSafety',
            lesson: 'Enroque oportuno manteniendo el rey protegido.',
          },
        ],
        categoryScores: {
          opening: 82,
          tactics: 66,
          kingSafety: 79,
          centerControl: 80,
          endgame: 74,
          blunderControl: 75,
        },
      },
    ];

    const profile: UserLearningProfile = {
      profileId,
      displayName: 'Aprendiz Caissa',
      createdAt: d1,
      updatedAt: d2,
      currentElo: 566,
      gamesPlayed: 2,
      wins: 1,
      losses: 1,
      draws: 0,
      averageAccuracy: 70,
      skillRatings: {
        opening: 77,
        tactics: 60,
        kingSafety: 64,
        centerControl: 79,
        endgame: 63,
        blunderControl: 65,
      },
      eloHistory: [
        { date: d1.slice(0, 10), elo: 542, accuracy: 64 },
        { date: d2.slice(0, 10), elo: 566, accuracy: 76 },
      ],
      recurringWeaknesses: [
        {
          key: 'kingSafety:O-O',
          label: 'Retrasar el enroque en la apertura',
          category: 'kingSafety',
          occurrences: 2,
          lastSeenAt: d1,
          exampleLesson: 'Enrocar antes de lanzar ataques evita que tu rey quede vulnerable en el centro.',
        },
        {
          key: 'tactics:missed',
          label: 'Omitir capturas tácticas o piezas colgadas',
          category: 'tactics',
          occurrences: 2,
          lastSeenAt: d2,
          exampleLesson: 'Revisa siempre si el rival dejó una pieza o peón central sin suficiente defensa.',
        },
      ],
      recurringStrengths: [
        {
          key: 'centerControl:strong',
          label: 'Buen control de casillas centrales',
          category: 'centerControl',
          occurrences: 2,
          lastSeenAt: d2,
          exampleLesson: 'Ocupas el centro con peones y piezas menores desde las primeras jugadas.',
        },
        {
          key: 'opening:scheme',
          label: 'Orden sólido de desarrollo en apertura',
          category: 'opening',
          occurrences: 2,
          lastSeenAt: d2,
          exampleLesson: 'Sacaste tus piezas menores antes de mover la dama.',
        },
      ],
      practicedOpenings: {
        italiana: { attempts: 1, lastAccuracy: 64 },
        londres: { attempts: 1, lastAccuracy: 76 },
      },
      completedLessonIds: [],
      spacedCards: [],
      generatedLessons: [],
      reports: [],
    };

    for (const g of seedGames) {
      profile.spacedCards = enrollGameMistakesIntoCards(profile.spacedCards ?? [], g, g.playedAt);
    }

    return { profile, seedGames };
  }

  public async listProfiles(): Promise<{ profileId: string; displayName: string; currentElo: number; gamesPlayed: number }[]> {
    await this.ensureDirs();
    const files = await fs.readdir(this.profilesDir);
    const items: { profileId: string; displayName: string; currentElo: number; gamesPlayed: number }[] = [];
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(this.resolveSafePath(this.profilesDir, f), 'utf8');
        const p = JSON.parse(raw) as UserLearningProfile;
        items.push({
          profileId: p.profileId,
          displayName: p.displayName,
          currentElo: p.currentElo,
          gamesPlayed: p.gamesPlayed,
        });
      } catch {
        // Skip unreadable corrupt entry
      }
    }
    return items.sort((a, b) => a.profileId.localeCompare(b.profileId));
  }

  public async getOrCreateProfile(profileId = 'default'): Promise<UserLearningProfile> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    await this.ensureDirs(safeId);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeId}.json`);

    try {
      const raw = await fs.readFile(profilePath, 'utf8');
      return JSON.parse(raw) as UserLearningProfile;
    } catch {
      if (safeId === 'default') {
        const { profile, seedGames } = this.buildInitialSeedData(safeId);
        await this.atomicWriteJson(profilePath, profile);
        for (const game of seedGames) {
          const gamePath = this.resolveSafePath(this.gamesDir, safeId, `${game.gameId}.json`);
          await this.atomicWriteJson(gamePath, game);
        }
        return profile;
      }
      const blank = this.createBlankProfile(safeId, safeId);
      await this.atomicWriteJson(profilePath, blank);
      return blank;
    }
  }

  public async createProfile(profileId: string, displayName: string): Promise<UserLearningProfile> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    const cleanName = (displayName || safeId).trim().slice(0, 48) || safeId;
    await this.ensureDirs(safeId);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeId}.json`);
    const blank = this.createBlankProfile(safeId, cleanName);
    await this.atomicWriteJson(profilePath, blank);
    return blank;
  }

  public async resetProfile(profileId = 'default'): Promise<UserLearningProfile> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    await this.ensureDirs(safeId);
    const existing = await this.getOrCreateProfile(safeId);
    const userGamesDir = this.resolveSafePath(this.gamesDir, safeId);
    const files = await fs.readdir(userGamesDir);
    await Promise.all(
      files.filter((f) => f.endsWith('.json')).map((f) => fs.unlink(this.resolveSafePath(userGamesDir, f)))
    );

    const fresh = this.createBlankProfile(safeId, existing.displayName);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeId}.json`);
    await this.atomicWriteJson(profilePath, fresh);
    await this.clearActiveGame(safeId);
    return fresh;
  }

  public async getActiveGame(profileId = 'default'): Promise<ActiveGameSnapshot | null> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    await this.ensureDirs(safeId);
    const activePath = this.resolveSafePath(this.activeGamesDir, `${safeId}.json`);
    try {
      const raw = await fs.readFile(activePath, 'utf8');
      const parsed = JSON.parse(raw) as ActiveGameSnapshot;
      if (!parsed || typeof parsed.fen !== 'string' || !Array.isArray(parsed.sanHistory)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public async saveActiveGame(profileId: string, snapshot: ActiveGameSnapshot): Promise<ActiveGameSnapshot> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    await this.ensureDirs(safeId);
    const normalized: ActiveGameSnapshot = {
      ...snapshot,
      profileId: safeId,
      updatedAt: snapshot.updatedAt || new Date().toISOString(),
    };
    const activePath = this.resolveSafePath(this.activeGamesDir, `${safeId}.json`);
    await this.atomicWriteJson(activePath, normalized);
    return normalized;
  }

  public async clearActiveGame(profileId = 'default'): Promise<void> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    await this.ensureDirs(safeId);
    const activePath = this.resolveSafePath(this.activeGamesDir, `${safeId}.json`);
    await fs.unlink(activePath).catch(() => {});
  }

  public async listAnalyzedGames(profileId = 'default'): Promise<CompactGameSummary[]> {
    const safeId = this.assertSafeId(profileId, 'profileId');
    await this.ensureDirs(safeId);
    const userGamesDir = this.resolveSafePath(this.gamesDir, safeId);
    const files = await fs.readdir(userGamesDir);
    const games: CompactGameSummary[] = [];

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(this.resolveSafePath(userGamesDir, file), 'utf8');
        games.push(JSON.parse(raw) as CompactGameSummary);
      } catch {
        // Ignore broken file
      }
    }

    return games.sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime());
  }

  public async saveAnalyzedGame(profileId: string, summary: CompactGameSummary): Promise<UserLearningProfile> {
    const safeProfileId = this.assertSafeId(profileId, 'profileId');
    const safeGameId = this.assertSafeId(summary.gameId, 'gameId');
    const profile = await this.getOrCreateProfile(safeProfileId);

    // 1. Persist compact game summary in dedicated folder
    const gamePath = this.resolveSafePath(this.gamesDir, safeProfileId, `${safeGameId}.json`);
    await this.atomicWriteJson(gamePath, summary);

    // Prune oldest summaries if exceeding storage budget
    const allGames = await this.listAnalyzedGames(safeProfileId);
    if (allGames.length > MAX_COMPACT_GAMES_PER_PROFILE) {
      const toDelete = allGames.slice(MAX_COMPACT_GAMES_PER_PROFILE);
      await Promise.all(
        toDelete.map((g) => fs.unlink(this.resolveSafePath(this.gamesDir, safeProfileId, `${g.gameId}.json`)).catch(() => {}))
      );
    }

    // 2. Update adaptive ELO, accuracy, and skill ratings via shared profile memory engine
    const updatedProfile = applyGameSummaryToProfile(profile, summary);

    const profilePath = this.resolveSafePath(this.profilesDir, `${safeProfileId}.json`);
    await this.atomicWriteJson(profilePath, updatedProfile);
    await this.clearActiveGame(safeProfileId);
    return updatedProfile;
  }

  public async saveGeneratedLesson(profileId: string, lesson: CoachLesson): Promise<UserLearningProfile> {
    const safeProfileId = this.assertSafeId(profileId, 'profileId');
    const profile = await this.getOrCreateProfile(safeProfileId);
    const updated = applyGeneratedLessonToProfile(profile, lesson);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeProfileId}.json`);
    await this.atomicWriteJson(profilePath, updated);
    return updated;
  }

  public async completeLesson(
    profileId: string,
    lessonId: string,
    category: SkillCategory,
    drillMetrics?: LessonDrillMetrics[],
    drillOutcomes?: { fen: string; metrics: LessonDrillMetrics }[]
  ): Promise<{ profile: UserLearningProfile; evaluation: LessonEvaluationResult }> {
    const safeProfileId = this.assertSafeId(profileId, 'profileId');
    const safeLessonId = this.assertSafeId(lessonId, 'lessonId');
    const profile = await this.getOrCreateProfile(safeProfileId);
    const games = await this.listAnalyzedGames(safeProfileId);

    const { profile: updated, evaluation } = applyLessonCompletionToProfile(
      profile,
      safeLessonId,
      category,
      drillMetrics
    );

    const withSpaced =
      Array.isArray(drillOutcomes) && drillOutcomes.length > 0
        ? applySpacedReviewResultsToProfile(updated, drillOutcomes, games)
        : updated;

    const profilePath = this.resolveSafePath(this.profilesDir, `${safeProfileId}.json`);
    await this.atomicWriteJson(profilePath, withSpaced);
    return { profile: withSpaced, evaluation };
  }

  public async saveProfileSnapshot(profile: UserLearningProfile): Promise<UserLearningProfile> {
    const safeProfileId = this.assertSafeId(profile.profileId, 'profileId');
    await this.ensureDirs(safeProfileId);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeProfileId}.json`);
    await this.atomicWriteJson(profilePath, profile);
    return profile;
  }

  public async saveProgressReport(profileId: string, report: ProgressReport): Promise<UserLearningProfile> {
    const safeProfileId = this.assertSafeId(profileId, 'profileId');
    const profile = await this.getOrCreateProfile(safeProfileId);
    const updated = applyProgressReportToProfile(profile, report);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeProfileId}.json`);
    await this.atomicWriteJson(profilePath, updated);
    return updated;
  }

  public async recordOpeningDrillCompletion(
    profileId: string,
    openingId: string,
    accuracy: number
  ): Promise<UserLearningProfile> {
    const safeProfileId = this.assertSafeId(profileId, 'profileId');
    const safeOpeningId = this.assertSafeId(openingId, 'openingId');
    const profile = await this.getOrCreateProfile(safeProfileId);

    const updated = applyOpeningDrillToProfile(profile, safeOpeningId, accuracy);
    const profilePath = this.resolveSafePath(this.profilesDir, `${safeProfileId}.json`);
    await this.atomicWriteJson(profilePath, updated);
    return updated;
  }
}
