import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { Chess } from 'chess.js';
import type { ActiveGameSnapshot, AiPersonality, MoveAnalysis, PieceColor, SkillCategory } from './src/chess/types';
import { buildTargetedRemedialLesson } from './src/chess/remedial';
import { buildSpacedRepetitionLesson, syncSpacedCardsWithGames } from './src/chess/spacedRepetition';
import { buildSpeedDrillSession } from './src/chess/trainingPlan';
import { ChessService } from './server/services/chessService';
import { StockfishService } from './server/services/stockfishService';
import { CoachAiError, CoachAiService } from './server/services/coachAiService';
import { MemoryStorageService, MemoryValidationError } from './server/services/memoryService';

function isValidFen(fen: unknown): fen is string {
  if (typeof fen !== 'string' || fen.trim().length < 10 || fen.length > 160) return false;
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

function sanitizeSanHistory(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0 && s.length <= 16)
    .slice(0, 400);
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  const memoryService = new MemoryStorageService();
  const stockfishService = new StockfishService();
  const chessService = new ChessService(stockfishService);
  const coachAiService = new CoachAiService();

  // Microservice Health Check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      services: {
        gateway: 'online',
        chessEngine: 'online',
        memoryStorage: 'online',
        coachAi: process.env.GEMINI_API_KEY ? 'configured' : 'missing_key',
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Profile & Memory Endpoints
  app.get('/api/profiles', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const profiles = await memoryService.listProfiles();
      res.json({ profiles });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/profiles', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { profileId, displayName } = req.body ?? {};
      if (typeof profileId !== 'string' || typeof displayName !== 'string') {
        res.status(400).json({ error: 'profileId y displayName son obligatorios.' });
        return;
      }
      const profile = await memoryService.createProfile(profileId, displayName);
      res.status(201).json({ profile });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/profile', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'default';
      const profile = await memoryService.getOrCreateProfile(profileId);
      const [games, activeGame] = await Promise.all([
        memoryService.listAnalyzedGames(profileId),
        memoryService.getActiveGame(profileId),
      ]);
      res.json({ profile, games, activeGame });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/profile/reset', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : 'default';
      const profile = await memoryService.resetProfile(profileId);
      res.json({ profile, games: [] });
    } catch (err) {
      next(err);
    }
  });

  // Chess Engine Microservice Endpoints
  app.post('/api/engine/move', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { fen, targetElo, personality, studentWeakness } = req.body ?? {};
      if (!isValidFen(fen)) {
        res.status(400).json({ error: 'FEN inválido o ausente.' });
        return;
      }
      const rawElo = typeof targetElo === 'number' && Number.isFinite(targetElo) ? targetElo : 600;
      const elo = Math.max(300, Math.min(2500, Math.round(rawElo)));
      const validPersonality: AiPersonality | undefined =
        personality === 'equilibrado' ||
        personality === 'agresivo' ||
        personality === 'solido' ||
        personality === 'cazador'
          ? personality
          : undefined;
      const validWeakness: SkillCategory | undefined =
        typeof studentWeakness === 'string' ? (studentWeakness as SkillCategory) : undefined;
      const move = await chessService.computeAiMove(fen, elo, {
        personality: validPersonality,
        studentWeakness: validWeakness,
      });
      res.json(move);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/engine/hint', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { fen } = req.body ?? {};
      if (!isValidFen(fen)) {
        res.status(400).json({ error: 'FEN inválido o ausente.' });
        return;
      }
      const hint = chessService.computeHint(fen);
      res.json({ hint });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/engine/analyze-move', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { fenBefore, moveUci, ply } = req.body ?? {};
      if (!isValidFen(fenBefore) || typeof moveUci !== 'string' || moveUci.length < 4 || moveUci.length > 6) {
        res.status(400).json({ error: 'fenBefore válido y moveUci son obligatorios.' });
        return;
      }
      const safePly = typeof ply === 'number' && Number.isFinite(ply) ? Math.max(1, Math.round(ply)) : 1;
      const analysis = chessService.analyzeSingleMove(fenBefore, moveUci, safePly);
      res.json({ analysis });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/engine/deep-analysis', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        profileId = 'default',
        fen,
        playedUci,
        playedSan,
        quality,
        sanHistory,
        playerColor,
      } = req.body ?? {};
      if (!isValidFen(fen)) {
        res.status(400).json({ error: 'fen válido es obligatorio.' });
        return;
      }
      const profile = await memoryService.getOrCreateProfile(profileId);
      const analysis = chessService.buildDeepPositionAnalysis({
        fen,
        playedUci: typeof playedUci === 'string' ? playedUci : undefined,
        playedSan: typeof playedSan === 'string' ? playedSan : undefined,
        playedQuality: typeof quality === 'string' ? quality : undefined,
        sanHistory: sanitizeSanHistory(sanHistory),
        playerColor: playerColor === 'w' || playerColor === 'b' ? playerColor : undefined,
        profile,
      });
      res.json(analysis);
    } catch (err) {
      next(err);
    }
  });

  // Persist Compact Game Analysis to Coach Memory Folder
  app.post('/api/games/analyze', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        profileId = 'default',
        gameId,
        playerColor,
        opponentElo,
        result,
        termination,
        sanHistory,
        playerMoveAnalyses,
      } = req.body ?? {};

      if (
        typeof gameId !== 'string' ||
        (playerColor !== 'w' && playerColor !== 'b') ||
        (result !== 'win' && result !== 'loss' && result !== 'draw') ||
        !Array.isArray(sanHistory) ||
        !Array.isArray(playerMoveAnalyses)
      ) {
        res.status(400).json({ error: 'Datos de partida incompletos para el análisis.' });
        return;
      }

      const profile = await memoryService.getOrCreateProfile(profileId);
      const summary = chessService.buildCompactSummary({
        gameId,
        playerColor: playerColor as PieceColor,
        opponentElo: typeof opponentElo === 'number' ? opponentElo : profile.currentElo,
        eloBefore: profile.currentElo,
        result,
        termination: typeof termination === 'string' ? termination : 'Partida finalizada',
        sanHistory: sanHistory.filter((s): s is string => typeof s === 'string'),
        playerMoveAnalyses: playerMoveAnalyses as MoveAnalysis[],
      });

      const updatedProfile = await memoryService.saveAnalyzedGame(profileId, summary);
      const games = await memoryService.listAnalyzedGames(profileId);
      res.json({ summary, profile: updatedProfile, games });
    } catch (err) {
      next(err);
    }
  });

  // In-Progress Active Game Persistence (survives refresh / tab switches)
  app.get('/api/games/active', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'default';
      const activeGame = await memoryService.getActiveGame(profileId);
      res.json({ activeGame });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/games/active', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { profileId = 'default', activeGame } = req.body ?? {};
      if (
        typeof profileId !== 'string' ||
        !activeGame ||
        !isValidFen(activeGame.fen) ||
        !Array.isArray(activeGame.sanHistory)
      ) {
        res.status(400).json({ error: 'Estado de partida activa inválido.' });
        return;
      }
      const saved = await memoryService.saveActiveGame(profileId, activeGame as ActiveGameSnapshot);
      res.json({ activeGame: saved });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/games/active', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId =
        typeof req.query.profileId === 'string'
          ? req.query.profileId
          : typeof req.body?.profileId === 'string'
            ? req.body.profileId
            : 'default';
      await memoryService.clearActiveGame(profileId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // AI Coach Microservice Endpoints (Gemini Server-Side)
  app.post('/api/coach/explain-move', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        profileId = 'default',
        fen,
        playedSan,
        playedUci,
        recommendedSan,
        quality,
        tacticalContext,
        sanHistory,
        playerColor,
        mode,
      } = req.body ?? {};

      if (!isValidFen(fen)) {
        res.status(400).json({ error: 'fen válido es obligatorio.' });
        return;
      }
      const profile = await memoryService.getOrCreateProfile(profileId);
      const explanation = await coachAiService.explainMoveWithCoach({
        fen,
        playedSan: typeof playedSan === 'string' ? playedSan : undefined,
        playedUci: typeof playedUci === 'string' ? playedUci : undefined,
        recommendedSan: typeof recommendedSan === 'string' ? recommendedSan : undefined,
        quality: typeof quality === 'string' ? quality : undefined,
        tacticalContext: typeof tacticalContext === 'string' ? tacticalContext : '',
        sanHistory: sanitizeSanHistory(sanHistory),
        playerColor: playerColor === 'w' || playerColor === 'b' ? playerColor : undefined,
        mode:
          mode === 'last_move' || mode === 'current_position' || mode === 'review_move'
            ? mode
            : undefined,
        profile,
      });
      res.json(explanation);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/coach/progress-report', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : 'default';
      const profile = await memoryService.getOrCreateProfile(profileId);
      const games = await memoryService.listAnalyzedGames(profileId);
      const report = await coachAiService.generateProgressReport(profile, games);
      const updatedProfile = await memoryService.saveProgressReport(profileId, report);
      res.json({ report, profile: updatedProfile });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/coach/generate-class', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : 'default';
      const focusCategory = typeof req.body?.focusCategory === 'string' ? (req.body.focusCategory as SkillCategory) : undefined;
      const profile = await memoryService.getOrCreateProfile(profileId);
      const lesson = await coachAiService.generatePersonalizedClass(profile, focusCategory);
      const updatedProfile = await memoryService.saveGeneratedLesson(profileId, lesson);
      res.json({ lesson, profile: updatedProfile });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/coach/remedial-class', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : 'default';
      const profile = await memoryService.getOrCreateProfile(profileId);
      const games = await memoryService.listAnalyzedGames(profileId);
      const weakestCat =
        (Object.entries(profile.skillRatings) as [SkillCategory, number][]).sort((a, b) => a[1] - b[1])[0]?.[0] ??
        'tactics';
      const focusCategory =
        typeof req.body?.focusCategory === 'string'
          ? (req.body.focusCategory as SkillCategory)
          : weakestCat;

      const lesson = buildTargetedRemedialLesson(profile, games, focusCategory);
      const updatedProfile = await memoryService.saveGeneratedLesson(profileId, lesson);
      res.json({ lesson, profile: updatedProfile });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/coach/flash-session', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : 'default';
      const profile = await memoryService.getOrCreateProfile(profileId);
      const games = await memoryService.listAnalyzedGames(profileId);
      const lesson = buildSpeedDrillSession(profile, games);
      const updatedProfile = await memoryService.saveGeneratedLesson(profileId, lesson);
      res.json({ lesson, profile: updatedProfile });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/coach/spaced-session', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : 'default';
      const profile = await memoryService.getOrCreateProfile(profileId);
      const games = await memoryService.listAnalyzedGames(profileId);
      const syncedCards = syncSpacedCardsWithGames(profile, games);
      const syncedProfile =
        syncedCards.length !== (profile.spacedCards?.length ?? 0)
          ? await memoryService.saveProfileSnapshot({ ...profile, spacedCards: syncedCards })
          : profile;
      const lesson = buildSpacedRepetitionLesson(syncedProfile, games);
      const updatedProfile = await memoryService.saveGeneratedLesson(profileId, lesson);
      res.json({ lesson, profile: updatedProfile });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/lessons/complete', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { profileId = 'default', lessonId, category, drillMetrics, drillOutcomes } = req.body ?? {};
      if (typeof lessonId !== 'string' || typeof category !== 'string') {
        res.status(400).json({ error: 'lessonId y category son obligatorios.' });
        return;
      }
      const { profile: updatedProfile, evaluation } = await memoryService.completeLesson(
        profileId,
        lessonId,
        category as SkillCategory,
        Array.isArray(drillMetrics) ? drillMetrics : undefined,
        Array.isArray(drillOutcomes) ? drillOutcomes : undefined
      );
      res.json({ profile: updatedProfile, evaluation });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/openings/complete', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { profileId = 'default', openingId, accuracy = 100 } = req.body ?? {};
      if (typeof openingId !== 'string') {
        res.status(400).json({ error: 'openingId es obligatorio.' });
        return;
      }
      const updatedProfile = await memoryService.recordOpeningDrillCompletion(
        profileId,
        openingId,
        typeof accuracy === 'number' ? accuracy : 100
      );
      res.json({ profile: updatedProfile });
    } catch (err) {
      next(err);
    }
  });

  // Ensure unmatched /api/* routes always return JSON (never fall through to SPA index.html)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  // Error Middleware
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof MemoryValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof CoachAiError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof SyntaxError && 'body' in (err as object)) {
      res.status(400).json({ error: 'Formato JSON inválido en la solicitud.' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Error interno del servidor';
    res.status(500).json({ error: message });
  });

  // Mount Vite middleware in dev or serve static dist in production
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Caissa Studio listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
