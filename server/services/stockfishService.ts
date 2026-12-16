import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * StockfishService
 *
 * Integra el motor Stockfish (protocolo UCI) como motor de ajedrez del backend.
 * - Mantiene un proceso persistente de Stockfish con cola serializada de consultas.
 * - Devuelve la mejor jugada, evaluación desde la perspectiva de blancas (centipawns)
 *   y las 3 mejores líneas alternativas (MultiPV) para análisis didáctico.
 * - Si no se encuentra el binario, degrada limpiamente: ChessService usa entonces el
 *   motor negamax local determinista (src/chess/engine.ts) como respaldo.
 */

const DEFAULT_STOCKFISH_PATHS = [
  '/usr/games/stockfish',
  '/usr/local/bin/stockfish',
  '/usr/bin/stockfish',
];

const MATE_BOUND_CP = 90000;
const MULTI_PV = 3;

export interface StockfishLine {
  depth: number;
  evalWhiteCp: number;
  mateInPlies?: number;
  pvUci: string[];
}

export interface StockfishBestResult {
  bestMoveUci: string;
  ponderUci?: string;
  evalWhiteCp: number;
  mateInPlies?: number;
  depth: number;
  lines: StockfishLine[];
}

interface ExtendedQuery {
  fen: string;
  sideToMove: 'w' | 'b';
  depth: number;
  resolve: (result: StockfishBestResult) => void;
  reject: (err: Error) => void;
  timer?: NodeJS.Timeout;
  bestMoveUci?: string;
  ponderUci?: string;
  /** Última línea conocida por cada multipv (1..MULTI_PV) */
  linesByPv: Map<number, StockfishLine>;
}

export function resolveStockfishBinary(): string | null {
  const candidates = [process.env.STOCKFISH_PATH, ...DEFAULT_STOCKFISH_PATHS].filter(
    (p): p is string => typeof p === 'string' && p.trim().length > 0
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export class StockfishService {
  private readonly path: string | null;
  public unavailableReason: string | null = null;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private queue: ExtendedQuery[] = [];
  private active: ExtendedQuery | null = null;
  private readyPromise: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;

  constructor() {
    this.path = resolveStockfishBinary();
    if (!this.path) {
      this.unavailableReason =
        'No se encontró el binario de Stockfish. Define STOCKFISH_PATH o instala el paquete "stockfish"; se usará el motor local de respaldo.';
    }
  }

  public get available(): boolean {
    return this.path !== null;
  }

  public get binaryPath(): string | null {
    return this.path;
  }

  public async getStatus(): Promise<{
    available: boolean;
    engineName: string | null;
    path: string | null;
    reason: string | null;
  }> {
    if (!this.path) {
      return { available: false, engineName: null, path: null, reason: this.unavailableReason };
    }
    try {
      await this.ensureStarted();
      return { available: true, engineName: 'Stockfish 15+ (UCI)', path: this.path, reason: null };
    } catch (err) {
      return {
        available: false,
        engineName: null,
        path: this.path,
        reason: err instanceof Error ? err.message : 'Error al iniciar Stockfish',
      };
    }
  }

  private ensureStarted(): Promise<void> {
    if (this.proc && this.readyPromise) return this.readyPromise;
    if (!this.path) {
      return Promise.reject(new Error(this.unavailableReason ?? 'Stockfish no está disponible.'));
    }

    const proc = spawn(this.path, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    this.buffer = '';
    proc.stdout.setEncoding('utf8');
    proc.stderr.resume();
    proc.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    proc.on('exit', () => this.onProcessExit());

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      const timeout = setTimeout(() => {
        this.readyPromise = null;
        reject(new Error('Stockfish no respondió al handshake UCI.'));
      }, 8000);
      proc.once('error', (err) => {
        clearTimeout(timeout);
        this.readyPromise = null;
        reject(err);
      });
    });

    this.writeCommand('uci');
    this.writeCommand(`setoption name MultiPV value ${MULTI_PV}`);
    this.writeCommand('isready');
    return this.readyPromise;
  }

  private onProcessExit(): void {
    this.proc = null;
    this.readyPromise = null;
    this.readyResolve = null;
    const message = new Error('Stockfish terminó inesperadamente.');
    const failedActive = this.active;
    this.active = null;
    if (failedActive) {
      if (failedActive.timer) clearTimeout(failedActive.timer);
      failedActive.reject(message);
    }
    for (const pending of this.queue.splice(0)) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(message);
    }
    this.drainQueue();
  }

  private writeCommand(cmd: string): void {
    this.proc?.stdin.write(`${cmd}\n`);
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let newlineIdx: number;
    while ((newlineIdx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);
      if (line) this.handleLine(line);
    }
  }

  private handleLine(line: string): void {
    if (line === 'readyok') {
      this.readyResolve?.();
      return;
    }

    const query = this.active;
    if (!query) return;

    if (line.startsWith('info ') && line.includes(' pv ')) {
      const tokens = line.split(/\s+/);
      let depth = 0;
      let pvNumber = 1;
      let scoreType = '';
      let scoreValue = 0;
      let pvIndex = -1;
      let hasScore = false;
      for (let i = 1; i < tokens.length; i++) {
        switch (tokens[i]) {
          case 'depth':
            depth = Number(tokens[++i]) || 0;
            break;
          case 'multipv':
            pvNumber = Number(tokens[++i]) || 1;
            break;
          case 'score':
            scoreType = tokens[++i] ?? '';
            scoreValue = Number(tokens[++i]) || 0;
            hasScore = true;
            break;
          case 'pv':
            pvIndex = i + 1;
            break;
        }
      }
      if (pvIndex < 0 || !hasScore) return;
      const pvUci = tokens.slice(pvIndex).filter((t) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t));
      if (pvUci.length === 0 || pvNumber < 1 || pvNumber > MULTI_PV) return;

      const sideFactor = query.sideToMove === 'w' ? 1 : -1;
      const evalWhiteCp =
        scoreType === 'mate'
          ? sideFactor * (scoreValue > 0 ? MATE_BOUND_CP : -MATE_BOUND_CP)
          : scoreValue * sideFactor;

      query.linesByPv.set(pvNumber, {
        depth,
        evalWhiteCp,
        mateInPlies: scoreType === 'mate' ? scoreValue : undefined,
        pvUci,
      });
      return;
    }

    if (line.startsWith('bestmove ')) {
      const tokens = line.split(/\s+/);
      query.bestMoveUci = tokens[1];
      query.ponderUci = tokens[3] && tokens[3] !== '(none)' ? tokens[3] : undefined;
      this.finishQuery(query);
    }
  }

  private finishQuery(query: ExtendedQuery): void {
    if (query.timer) clearTimeout(query.timer);
    if (this.active === query) this.active = null;

    const lines = [...query.linesByPv.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, l]) => l);
    const mainLine = lines[0];

    const bestMoveUci = query.bestMoveUci ?? mainLine?.pvUci[0] ?? '';
    if (!bestMoveUci || bestMoveUci === '(none)') {
      query.reject(new Error('Stockfish no devolvió una jugada válida para esta posición.'));
    } else {
      query.resolve({
        bestMoveUci,
        ponderUci: query.ponderUci,
        evalWhiteCp: mainLine?.evalWhiteCp ?? 0,
        mateInPlies: mainLine?.mateInPlies,
        depth: mainLine?.depth ?? query.depth,
        lines,
      });
    }
    this.drainQueue();
  }

  private drainQueue(): void {
    if (this.active || this.queue.length === 0 || !this.proc) return;
    const next = this.queue.shift();
    if (!next) return;
    this.active = next;
    this.writeCommand(`position fen ${next.fen}`);
    this.writeCommand(`go depth ${next.depth}`);
  }

  /**
   * Evalúa una posición con Stockfish y devuelve la mejor jugada + líneas alternativas.
   * `skillLevel` (0-20) permite degradar intencionalmente la fuerza del motor.
   */
  public async best(
    fen: string,
    options: { depth?: number; skillLevel?: number; timeoutMs?: number } = {}
  ): Promise<StockfishBestResult> {
    const depth = Math.max(1, Math.min(30, Math.round(options.depth ?? 16)));
    const timeoutMs = options.timeoutMs ?? 12000;
    await this.ensureStarted();

    if (options.skillLevel !== undefined) {
      this.writeCommand(`setoption name Skill Level value ${Math.max(0, Math.min(20, Math.round(options.skillLevel)))}`);
    } else {
      this.writeCommand('setoption name Skill Level value 20');
    }

    return new Promise<StockfishBestResult>((resolve, reject) => {
      const query: ExtendedQuery = {
        fen,
        sideToMove: fen.split(' ')[1] === 'b' ? 'b' : 'w',
        depth,
        resolve,
        reject,
        linesByPv: new Map(),
      };
      query.timer = setTimeout(() => {
        if (this.active === query) {
          this.active = null;
          this.writeCommand('stop');
          query.reject(new Error('Tiempo de espera agotado calculando con Stockfish.'));
          this.drainQueue();
        } else {
          const idx = this.queue.indexOf(query);
          if (idx >= 0) this.queue.splice(idx, 1);
          query.reject(new Error('Tiempo de espera agotado calculando con Stockfish.'));
        }
      }, timeoutMs);
      this.queue.push(query);
      this.drainQueue();
    });
  }

  public quit(): void {
    if (this.proc) {
      this.writeCommand('quit');
      this.proc.kill();
      this.proc = null;
      this.readyPromise = null;
    }
  }
}
