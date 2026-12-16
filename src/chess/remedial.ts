import { Chess, type PieceSymbol } from 'chess.js';
import { FOUNDATIONAL_LESSONS, SKILL_CATEGORY_LABELS } from './curriculum';
import { analyzePlayerMove, detectHangingPieces } from './engine';
import type {
  CoachLesson,
  CompactGameSummary,
  DrillMistakeFeedback,
  LessonDrill,
  LessonDrillMetrics,
  LessonEvaluationResult,
  LessonGradeTier,
  PieceColor,
  SkillCategory,
  UserLearningProfile,
} from './types';

const SPANISH_PIECE: Record<PieceSymbol, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};

const CENTER_SQUARES = new Set(['e4', 'd4', 'e5', 'd5']);

function describeExpectedGoal(drill: LessonDrill): string {
  try {
    const chess = new Chess(drill.fen);
    const from = drill.solutionUci.slice(0, 2);
    const to = drill.solutionUci.slice(2, 4);
    const promotion = drill.solutionUci.length > 4 ? drill.solutionUci.slice(4, 5) : undefined;
    const sol = chess.move({ from, to, promotion });
    if (!sol) return drill.hint;

    if (chess.isCheckmate()) {
      return 'Busca la jugada que encierra por completo al rey enemigo y da jaque mate inmediato.';
    }
    if (sol.san === 'O-O' || sol.san === 'O-O-O') {
      return 'La prioridad aquí es proteger a tu rey haciendo el enroque antes de atacar.';
    }
    if (sol.captured) {
      return `Observa qué ${SPANISH_PIECE[sol.captured]} del rival está sin defensa o mal protegido para capturarlo con tu ${SPANISH_PIECE[sol.piece]}.`;
    }
    if (chess.inCheck()) {
      return `Busca un movimiento activo con tu ${SPANISH_PIECE[sol.piece]} que dé jaque al rey enemigo y gane ventaja.`;
    }
    if (CENTER_SQUARES.has(sol.to) && (sol.piece === 'n' || sol.piece === 'b' || sol.piece === 'p')) {
      return `Lleva tu ${SPANISH_PIECE[sol.piece]} hacia el centro del tablero para controlar más espacio.`;
    }
    return drill.hint;
  } catch {
    return drill.hint;
  }
}

export function diagnoseDrillMistake(
  drill: LessonDrill,
  attemptedMove: { from: string; to: string; promotion?: string }
): DrillMistakeFeedback | null {
  const chessBefore = new Chess(drill.fen);
  const chessAfter = new Chess(drill.fen);
  let played;
  try {
    played = chessAfter.move(attemptedMove);
  } catch {
    return null;
  }

  const playerColor: PieceColor = played.color;
  const oppColor: PieceColor = playerColor === 'w' ? 'b' : 'w';
  const pieceName = SPANISH_PIECE[played.piece];
  const repeatedGameMistake = Boolean(
    drill.previousMistakeSan && played.san === drill.previousMistakeSan
  );

  // Use real chess engine to compute positional & tactical impact of the student's attempt
  const engineEval = analyzePlayerMove(drill.fen, attemptedMove, 6);
  const cpLoss = engineEval?.cpLoss ?? 120;
  const hangingAfter = detectHangingPieces(chessAfter, playerColor);
  const movedPieceHanging = hangingAfter.find((h) => h.square === played.to);
  const oppHangingBefore = detectHangingPieces(chessBefore, oppColor);
  const isRimKnight = played.piece === 'n' && (played.to[0] === 'a' || played.to[0] === 'h');

  let solIsCastling = false;
  let solIsCapture = false;
  let solIsMate = false;
  try {
    const solChess = new Chess(drill.fen);
    const solMove = solChess.move({
      from: drill.solutionUci.slice(0, 2),
      to: drill.solutionUci.slice(2, 4),
      promotion: drill.solutionUci.length > 4 ? drill.solutionUci.slice(4, 5) : undefined,
    });
    if (solMove) {
      solIsCastling = solMove.san === 'O-O' || solMove.san === 'O-O-O';
      solIsCapture = Boolean(solMove.captured);
      solIsMate = solChess.isCheckmate();
    }
  } catch {
    // Ignore malformed solution metadata
  }

  let headline = `Imprecisión con tu ${pieceName}`;
  let whatWentWrong = `Moviste tu ${pieceName}, pero esa idea no resuelve el problema principal de la posición.`;
  let whyItFails =
    engineEval?.detailedReason ||
    'Pierdes iniciativa y dejas escapar la jugada más fuerte disponible en este momento.';
  let severity: 'warning' | 'critical' = cpLoss >= 140 || Boolean(movedPieceHanging) ? 'critical' : 'warning';

  if (repeatedGameMistake) {
    headline = '¡Repetiste el mismo fallo de tu partida!';
    whatWentWrong = `Volviste a elegir la misma acción con tu ${pieceName} que te costó ventaja en la partida anterior.`;
    whyItFails =
      drill.previousMistakeLesson ||
      whyItFails;
    severity = 'critical';
  } else if (movedPieceHanging) {
    headline = `Error táctico: dejaste tu ${pieceName} sin defensa`;
    whatWentWrong = `Colocaste tu ${pieceName} en una casilla donde queda atacado y ninguna otra pieza tuya lo protege.`;
    whyItFails = `Si el rival responde capturando tu ${pieceName}, perderás material de forma gratuita.`;
    severity = 'critical';
  } else if (hangingAfter.length > 0 && cpLoss >= 90) {
    const vulnerable = SPANISH_PIECE[hangingAfter[0].piece];
    headline = `Descuidaste la protección de tu ${vulnerable}`;
    whatWentWrong = `Tu movimiento de ${pieceName} no atiende la amenaza sobre tu ${vulnerable}, que sigue sin defensa.`;
    whyItFails = `Antes de mover otra pieza, debes proteger o retirar tu ${vulnerable} atacado.`;
    severity = 'critical';
  } else if (isRimKnight && !played.captured) {
    headline = 'Fallo en el posicionamiento del caballo';
    whatWentWrong = 'Llevaste tu caballo hacia el borde del tablero.';
    whyItFails =
      'Un caballo en el lateral pierde la mitad de sus saltos útiles; necesita casillas centrales para controlar el juego.';
    severity = 'warning';
  } else if (solIsMate) {
    headline = 'Dejaste escapar un jaque mate inmediato';
    whatWentWrong = `Elegiste mover tu ${pieceName}, cuando ya tenías un remate directo sobre el rey rival.`;
    whyItFails =
      'Al no dar jaque mate ahora, permites que el rey enemigo respire o defienda su última fila.';
    severity = 'critical';
  } else if (solIsCastling && played.san !== 'O-O' && played.san !== 'O-O-O') {
    headline = 'Retrasaste la seguridad de tu rey';
    whatWentWrong = `Seguiste moviendo tu ${pieceName} mientras tu rey permanece vulnerable en el centro.`;
    whyItFails =
      'Atacar sin haber enrocado expone a tu rey a jaques peligrosos cuando se abre el centro.';
    severity = 'warning';
  } else if ((solIsCapture || oppHangingBefore.length > 0) && !played.captured) {
    const targetName = oppHangingBefore[0] ? SPANISH_PIECE[oppHangingBefore[0].piece] : 'pieza rival';
    headline = 'Oportunidad táctica desaprovechada';
    whatWentWrong = `Moviste tu ${pieceName} de forma pasiva y dejaste pasar una captura favorable.`;
    whyItFails = `El rival tenía una ${targetName} vulnerable o sin defensa que podías aprovechar ahora mismo.`;
    severity = 'warning';
  }

  return {
    headline,
    whatWentWrong,
    whyItFails,
    howToFix: describeExpectedGoal(drill),
    repeatedGameMistake,
    severity,
    attemptedFrom: played.from,
    attemptedTo: played.to,
    recommendedFrom: drill.solutionUci.slice(0, 2),
    recommendedTo: drill.solutionUci.slice(2, 4),
    cpLoss,
  };
}

function buildPlainGameDrillPrompt(openingName: string, lessonText: string, quality: string): string {
  return `Posición real de tu partida (${openingName}): aquí cometiste un fallo (${quality.toLowerCase()}). Encuentra una jugada mucho más sólida para corregir esa situación.`;
}

function buildTakeawaysForCategory(category: SkillCategory): string[] {
  switch (category) {
    case 'opening':
      return [
        'Saca tus caballos y alfiles hacia el centro antes de lanzar ataques aislados.',
        'Evita colocar los caballos en los bordes laterales al inicio de la partida.',
        'Completa el desarrollo y protege al rey antes de mover la dama.',
      ];
    case 'kingSafety':
      return [
        'Pon a salvo a tu rey con el enroque temprano antes de abrir la posición.',
        'No debilites sin necesidad los peones que escudan a tu rey enrocado.',
        'Cuando ataques con un caballo o alfil, revisa primero si tu rey está seguro.',
      ];
    case 'blunderControl':
      return [
        'Antes de soltar una pieza, comprueba que no quede sin protección frente a capturas.',
        'Revisa todo el tablero para detectar ataques de alfiles o damas desde lejos.',
        'Si una pieza tuya está amenazada, defiéndela o retírala a una casilla segura.',
      ];
    case 'tactics':
      return [
        'Busca siempre piezas rivales sin defensa o mal protegidas antes de decidir tu jugada.',
        'Fíjate en saltos de caballo que amenacen a dos piezas rivales a la vez.',
        'Los jaques y capturas tienen prioridad cuando el rey enemigo está expuesto.',
      ];
    case 'centerControl':
      return [
        'Lucha por las casillas centrales desde el primer movimiento con peones y piezas menores.',
        'Las piezas en el centro alcanzan ambos lados del tablero y coordinan mejor.',
      ];
    case 'endgame':
      return [
        'En el final, activa a tu rey hacia el centro para apoyar tus peones.',
        'Vigila las filas y columnas abiertas para buscar el jaque mate o evitar que te lo den.',
      ];
  }
}

export function buildRemedialLessonsFromGames(
  profile: UserLearningProfile,
  games: CompactGameSummary[]
): CoachLesson[] {
  const grouped = new Map<SkillCategory, LessonDrill[]>();
  const seenFens = new Set<string>();

  for (const game of games) {
    for (let idx = 0; idx < game.learnedMistakes.length; idx++) {
      const m = game.learnedMistakes[idx];
      if (!m.fen || seenFens.has(m.fen)) continue;
      try {
        const chess = new Chess(m.fen);
        const bestMove = chess.move(m.bestSan);
        if (!bestMove) continue;

        seenFens.add(m.fen);
        const solutionUci = `${bestMove.from}${bestMove.to}${bestMove.promotion ?? ''}`;
        const drill: LessonDrill = {
          id: `remedial-${game.gameId}-${m.ply}-${idx}`,
          prompt: buildPlainGameDrillPrompt(game.openingName, m.lesson, m.quality),
          fen: m.fen,
          playerColor: bestMove.color,
          solutionUci,
          solutionSan: bestMove.san,
          hint: describeExpectedGoal({
            id: 'tmp',
            prompt: '',
            fen: m.fen,
            playerColor: bestMove.color,
            solutionUci,
            solutionSan: bestMove.san,
            hint: 'Busca una jugada segura que coordine tus piezas y proteja a tu rey.',
            explanation: m.lesson,
          }),
          explanation: `¡Bien corregido! ${m.lesson}`,
          previousMistakeSan: m.playedSan,
          previousMistakeLesson: m.lesson,
          sourceGameLabel: `Partida real · ${game.openingName} (${game.playedAt.slice(0, 10)})`,
        };

        const list = grouped.get(m.category) ?? [];
        list.push(drill);
        grouped.set(m.category, list);
      } catch {
        // Ignore unparseable historical FEN/SAN
      }
    }
  }

  // Sort categories by user's lowest skill ratings first so worst weaknesses appear on top
  const categoriesSorted = (Object.keys(SKILL_CATEGORY_LABELS) as SkillCategory[]).sort(
    (a, b) => (profile.skillRatings[a] ?? 50) - (profile.skillRatings[b] ?? 50)
  );

  const lessons: CoachLesson[] = [];
  for (const cat of categoriesSorted) {
    const drills = grouped.get(cat);
    if (!drills || drills.length === 0) continue;
    const weakness = profile.recurringWeaknesses.find((w) => w.category === cat);
    lessons.push({
      id: `real-errors-${cat}`,
      title: `Corrección Real: ${SKILL_CATEGORY_LABELS[cat]}`,
      category: cat,
      difficulty: 'Personalizada',
      targetWeakness: weakness?.label ?? SKILL_CATEGORY_LABELS[cat],
      summary: `Ejercicios extraídos directamente de tus partidas anteriores donde cometiste fallos en ${SKILL_CATEGORY_LABELS[cat].toLowerCase()}. Resuélvelos sin repetir el error original.`,
      keyTakeaways: buildTakeawaysForCategory(cat),
      drills: drills.slice(0, 4),
      fromRealGames: true,
    });
  }

  return lessons;
}

export function buildTargetedRemedialLesson(
  profile: UserLearningProfile,
  games: CompactGameSummary[],
  focusCategory: SkillCategory
): CoachLesson {
  const realLessons = buildRemedialLessonsFromGames(profile, games);
  const matchingReal = realLessons.find((l) => l.category === focusCategory);
  const matchingFoundational = FOUNDATIONAL_LESSONS.filter((l) => l.category === focusCategory);
  const fallbackFoundational = matchingFoundational.flatMap((l) => l.drills);

  const combinedDrills: LessonDrill[] = [];
  const seen = new Set<string>();

  for (const d of [...(matchingReal?.drills ?? []), ...fallbackFoundational]) {
    if (!seen.has(d.fen)) {
      seen.add(d.fen);
      combinedDrills.push(d);
    }
  }

  // Ensure at least 2 drills by pulling closest tactical/safety drill if category had only 1
  if (combinedDrills.length < 2) {
    for (const l of FOUNDATIONAL_LESSONS) {
      for (const d of l.drills) {
        if (!seen.has(d.fen)) {
          seen.add(d.fen);
          combinedDrills.push(d);
          if (combinedDrills.length >= 2) break;
        }
      }
      if (combinedDrills.length >= 2) break;
    }
  }

  const weakness = profile.recurringWeaknesses.find((w) => w.category === focusCategory);
  return {
    id: `rutina-${focusCategory}-${Date.now()}`,
    title: `Rutina Correctiva: ${SKILL_CATEGORY_LABELS[focusCategory]}`,
    category: focusCategory,
    difficulty: 'Personalizada',
    targetWeakness: weakness?.label ?? SKILL_CATEGORY_LABELS[focusCategory],
    summary: weakness
      ? `Entrenamiento correctivo enfocado en "${weakness.label}", combinando tus posiciones reales con práctica guiada.`
      : `Sesión práctica intensiva para elevar tu nivel en ${SKILL_CATEGORY_LABELS[focusCategory]}.`,
    keyTakeaways: buildTakeawaysForCategory(focusCategory),
    drills: combinedDrills.slice(0, 4),
    fromRealGames: Boolean(matchingReal),
    createdAt: new Date().toISOString(),
  };
}

export function evaluateDrillScore(metrics: LessonDrillMetrics): {
  score: number;
  penalties: string[];
} {
  if (!metrics.solved) {
    return { score: 0, penalties: ['Ejercicio sin resolver (0/100)'] };
  }

  const penalties: string[] = [];

  if (metrics.autoSolved) {
    penalties.push('Solución aplicada automáticamente (nota máxima limitada a 15/100)');
    if (metrics.wrongAttempts > 0) {
      penalties.push(`${metrics.wrongAttempts} intento(s) fallido(s) previos`);
    }
    const capped = Math.max(0, 15 - metrics.wrongAttempts * 5);
    return { score: capped, penalties };
  }

  let score = 100;

  if (metrics.wrongAttempts > 0) {
    const basePenalty = metrics.wrongAttempts * 22;
    score -= basePenalty;
    penalties.push(`${metrics.wrongAttempts} jugada(s) errónea(s) (-${basePenalty} pts)`);
  }

  if (metrics.severeMistakes > 0) {
    const severePenalty = metrics.severeMistakes * 10;
    score -= severePenalty;
    penalties.push(`${metrics.severeMistakes} error(es) grave(s) o pieza sin defensa (-${severePenalty} pts)`);
  }

  if (metrics.repeatedMistakes > 0) {
    const repeatPenalty = metrics.repeatedMistakes * 20;
    score -= repeatPenalty;
    penalties.push(`${metrics.repeatedMistakes} reincidencia(s) en error de partida (-${repeatPenalty} pts)`);
  }

  if (metrics.usedHint) {
    score -= 25;
    penalties.push('Uso de pista o flecha de ayuda (-25 pts)');
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    penalties,
  };
}

export function evaluateLessonPerformance(
  drillMetrics: LessonDrillMetrics[]
): LessonEvaluationResult {
  if (drillMetrics.length === 0) {
    return {
      score: 0,
      gradeLabel: 'Suspendido',
      passed: false,
      ratingDelta: 0,
      drillScores: [],
      critique: 'No hay ejercicios evaluados en esta clase.',
      deductionsSummary: [],
    };
  }

  const drillScores = drillMetrics.map((m) => {
    const { score, penalties } = evaluateDrillScore(m);
    return { drillId: m.drillId, score, penalties };
  });

  const totalScore = Math.round(
    drillScores.reduce((acc, d) => acc + d.score, 0) / drillScores.length
  );

  const autoSolvedCount = drillMetrics.filter((m) => m.autoSolved).length;
  const totalWrong = drillMetrics.reduce((acc, m) => acc + m.wrongAttempts, 0);
  const totalHints = drillMetrics.filter((m) => m.usedHint).length;
  const totalRepeats = drillMetrics.reduce((acc, m) => acc + m.repeatedMistakes, 0);
  const allSolved = drillMetrics.every((m) => m.solved);

  const passed = allSolved && totalScore >= 75 && autoSolvedCount === 0;

  let gradeLabel: LessonGradeTier;
  let ratingDelta: number;
  let critique: string;

  if (passed && totalScore >= 95) {
    gradeLabel = 'Dominio Real';
    ratingDelta = 4;
    critique =
      'Excelente disciplina: resolviste toda la serie a la primera y sin pedir pistas. Demuestras dominio real en este patrón.';
  } else if (passed && totalScore >= 85) {
    gradeLabel = 'Aprobado con Reparos';
    ratingDelta = 2;
    critique =
      'Superado, pero con margen de mejora: cometiste alguna imprecisión antes de acertar. Si buscas nivel serio, repite hasta lograr 0 fallos.';
  } else if (passed) {
    gradeLabel = 'Aprobado con Reparos';
    ratingDelta = 1;
    critique =
      'Aprobado justo (por encima de 75/100), pero tus dudas o ayudas frenaron tu nota. Repite la lección sin pistas para consolidar el reflejo.';
  } else if (totalScore >= 50) {
    gradeLabel = 'Insuficiente';
    ratingDelta = 0;
    critique =
      autoSolvedCount > 0
        ? 'No cuenta como aprobada porque utilizaste «Aplicar corrección». Ver la respuesta no equivale a saber encontrarla en partida: repite la clase por tu cuenta.'
        : 'Nota insuficiente (< 75/100). Demasiados intentos fallidos o dependencia de pistas. No sumas dominio hasta resolverla con seguridad.';
  } else {
    gradeLabel = 'Suspendido';
    ratingDelta = -2;
    critique =
      totalRepeats > 0
        ? 'Suspendido con penalización (-2 pts): estás repitiendo los mismos fallos de tus partidas o necesitando demasiada ayuda. Analiza con calma antes de mover.'
        : 'Suspendido con penalización (-2 pts): cálculo precipitado o uso de solución automática. Repite los ejercicios calculando cada amenaza antes de tocar una pieza.';
  }

  const deductionsSummary: string[] = [];
  if (totalWrong > 0) deductionsSummary.push(`${totalWrong} jugada(s) incorrecta(s)`);
  if (totalRepeats > 0) deductionsSummary.push(`${totalRepeats} error(es) repetido(s) de partida`);
  if (totalHints > 0) deductionsSummary.push(`${totalHints} pista(s) utilizada(s)`);
  if (autoSolvedCount > 0) deductionsSummary.push(`${autoSolvedCount} ejercicio(s) aplicado(s) automáticamente`);
  if (deductionsSummary.length === 0) {
    deductionsSummary.push('0 penalizaciones · Serie perfecta sin ayudas');
  }

  return {
    score: totalScore,
    gradeLabel,
    passed,
    ratingDelta,
    drillScores,
    critique,
    deductionsSummary,
  };
}
