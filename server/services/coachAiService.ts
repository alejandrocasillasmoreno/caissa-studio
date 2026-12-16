import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { Chess } from 'chess.js';
import {
  buildPositionCoachContext,
  sanitizeAlgebraicNotation,
  type DetailedCoachExplanation,
} from '../../src/chess/coachContext';
import { SKILL_CATEGORY_LABELS } from '../../src/chess/curriculum';
import type {
  CoachLesson,
  CompactGameSummary,
  LessonDrill,
  PieceColor,
  ProgressReport,
  SkillCategory,
  UserLearningProfile,
} from '../../src/chess/types';

export class CoachAiError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'CoachAiError';
    this.statusCode = statusCode;
  }
}

export class CoachAiService {
  private getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new CoachAiError(
        'La clave GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para activar las explicaciones de IA.',
        503
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  private safeParseModelJson<T = Record<string, unknown>>(rawText?: string): T {
    const trimmed = (rawText ?? '').trim();
    if (!trimmed) {
      throw new CoachAiError('El entrenador IA devolvió una respuesta vacía. Inténtalo de nuevo.', 502);
    }
    // Strip accidental markdown ```json fences if present
    const cleaned = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      throw new CoachAiError(
        'La respuesta del servicio IA no llegó en formato válido. Inténtalo de nuevo en unos segundos.',
        502
      );
    }
  }

  private mapError(err: unknown): never {
    if (err instanceof CoachAiError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
      throw new CoachAiError(
        'La clave de Gemini API no es válida o no tiene permisos. Revisa Settings > Secrets.',
        403
      );
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      throw new CoachAiError(
        'Límite de cuota de Gemini alcanzado temporalmente. Inténtalo de nuevo en unos segundos.',
        429
      );
    }
    throw new CoachAiError(`Error del servicio del entrenador IA: ${msg}`, 502);
  }

  public async explainMoveWithCoach(params: {
    fen: string;
    playedSan?: string;
    playedUci?: string;
    recommendedSan?: string;
    quality?: string;
    tacticalContext: string;
    sanHistory?: string[];
    playerColor?: PieceColor;
    mode?: 'last_move' | 'current_position' | 'review_move';
    profile: UserLearningProfile;
  }): Promise<DetailedCoachExplanation> {
    const ai = this.getClient();
    const weaknesses = params.profile.recurringWeaknesses
      .slice(0, 3)
      .map((w) => `${w.label} (${w.occurrences}x)`)
      .join(', ') || 'Fundamentos generales';

    const grounding = buildPositionCoachContext({
      fen: params.fen,
      playedUci: params.playedUci,
      playedSan: params.playedSan,
      playedQuality: params.quality,
      sanHistory: params.sanHistory,
      playerColor: params.playerColor,
    });

    const modeInstruction =
      params.mode === 'current_position'
        ? 'El alumno pide entender qué ocurre AHORA MISMO en el tablero y cuál es el mejor plan para su próximo movimiento.'
        : params.mode === 'review_move'
          ? 'El alumno está revisando una jugada pasada de su partida y quiere entender por qué fue buena o qué error cometió.'
          : params.playedSan
            ? 'El alumno acaba de realizar una jugada y quiere una explicación profunda de su acierto o error y de la mejor alternativa.'
            : 'El alumno pide consejo detallado antes de mover.';

    const prompt = `CONTEXTO DEL ALUMNO:
- Nivel actual: ${params.profile.currentElo} ELO (precisión media ${params.profile.averageAccuracy}%)
- Puntos débiles memorizados: ${weaknesses}
- Objetivo de la consulta: ${modeInstruction}

ANÁLISIS VERIFICADO DEL MOTOR DE AJEDREZ (ÚSALO COMO BASE REAL, NO INVENTES CAPTURAS NI PIEZAS):
${grounding.engineDigestForPrompt}
Contexto adicional: ${params.tacticalContext || 'Posición de partida'}

INSTRUCCIONES DE SALIDA:
1. Explícalo todo en español sencillo, didáctico y cotidiano para alguien que aprende ajedrez.
2. PROHIBIDO usar notación algebraica técnica como "Ng5", "Cf3", "Bf4", "Qd2", "e4", "d5", "O-O" o coordenadas. Habla siempre de piezas, acciones y zonas ("tu caballo hacia el centro", "proteger al rey con el enroque corto", "capturar el alfil sin defensa").
3. Explica causa y efecto con claridad:
   - Si el alumno ya hizo una jugada ("Jugada realizada por el alumno"), contrasta qué pasó con su jugada (por qué falla, qué dejó sin defensa o qué permitió) frente a la mejor idea ("flecha verde").
   - Explica concretamente por qué la idea recomendada funciona mejor y qué amenaza real prepara el rival si la ignoras.
4. Da un plan en 2 o 3 pasos concretos, una regla práctica breve para recordar en futuras partidas ("rememberRule"), y un consejo personalizado ligado a sus puntos débiles.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Eres un entrenador de ajedrez paciente, claro y riguroso que enseña en español sencillo mediante causa y efecto visual. Nunca uses notación algebraica técnica ni códigos de casillas; apóyate estrictamente en los hechos tácticos verificados por el motor.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description: 'Título breve y claro de la idea principal (máximo 10 palabras).',
              },
              explanation: {
                type: Type.STRING,
                description: 'Resumen pedagógico claro de lo que ocurre en la posición en 2 frases.',
              },
              playedComparison: {
                type: Type.STRING,
                description:
                  'Si el alumno realizó una jugada, explica concretamente qué provocó su jugada (por qué fue acertada o qué debilidad/pérdida causó). Si no realizó jugada, resume el foco prioritario del turno actual.',
              },
              whyBestWorks: {
                type: Type.STRING,
                description: 'Por qué funciona la jugada recomendada (flecha verde) y qué piezas mejora, salva o ataca.',
              },
              opponentThreat: {
                type: Type.STRING,
                description: 'Qué amenaza concreta puede ejecutar el rival si no reaccionas bien.',
              },
              stepByStepPlan: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Lista de 2 o 3 pasos concretos a seguir.',
              },
              rememberRule: {
                type: Type.STRING,
                description: 'Regla práctica de 1 frase fácil de memorizar para evitar este error o repetir este acierto.',
              },
              personalTip: {
                type: Type.STRING,
                description: 'Consejo personalizado conectado con el ELO y puntos débiles del alumno.',
              },
            },
            required: [
              'headline',
              'explanation',
              'playedComparison',
              'whyBestWorks',
              'opponentThreat',
              'stepByStepPlan',
              'rememberRule',
              'personalTip',
            ],
          },
        },
      });

      const parsed = this.safeParseModelJson<{
        headline?: string;
        explanation?: string;
        playedComparison?: string;
        whyBestWorks?: string;
        opponentThreat?: string;
        stepByStepPlan?: unknown[];
        rememberRule?: string;
        personalTip?: string;
      }>(response.text);
      const rawSteps: string[] = Array.isArray(parsed.stepByStepPlan)
        ? parsed.stepByStepPlan.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 3)
        : grounding.stepByStepHints;

      return {
        source: 'gemini',
        headline: sanitizeAlgebraicNotation(parsed.headline || `Plan clave: ${grounding.bestMovePlain}`),
        explanation: sanitizeAlgebraicNotation(parsed.explanation || params.tacticalContext || grounding.bestMovePlain),
        playedComparison: parsed.playedComparison
          ? sanitizeAlgebraicNotation(parsed.playedComparison)
          : grounding.playedFlawPlain
            ? sanitizeAlgebraicNotation(grounding.playedFlawPlain)
            : undefined,
        whyBestWorks: sanitizeAlgebraicNotation(parsed.whyBestWorks || grounding.bestWhyConcrete),
        opponentThreat: sanitizeAlgebraicNotation(parsed.opponentThreat || grounding.opponentThreatPlain),
        stepByStepPlan: (rawSteps.length > 0 ? rawSteps : grounding.stepByStepHints).map(sanitizeAlgebraicNotation),
        rememberRule: sanitizeAlgebraicNotation(parsed.rememberRule || grounding.rememberRuleCandidate),
        personalTip: sanitizeAlgebraicNotation(
          parsed.personalTip || 'Comprueba siempre qué piezas quedan sin defensa antes de realizar tu movimiento.'
        ),
        grounding: {
          phase: grounding.phase,
          openingName: grounding.openingName,
          materialSummary: grounding.materialSummary,
          recommendedArrow: grounding.recommendedArrow,
          playedArrow: grounding.playedArrow,
          threatsToWatch: grounding.threatsToWatch.map(sanitizeAlgebraicNotation),
        },
      };
    } catch (err) {
      this.mapError(err);
    }
  }

  public async generateProgressReport(
    profile: UserLearningProfile,
    recentGames: CompactGameSummary[]
  ): Promise<ProgressReport> {
    const ai = this.getClient();

    const compactDigest = recentGames.slice(0, 8).map((g) => ({
      fecha: g.playedAt.slice(0, 10),
      apertura: g.openingName,
      resultado: g.result,
      precision: g.accuracy,
      erroresGraves: g.counts.blunders,
      fallosClave: g.learnedMistakes.map((m) => m.lesson),
      aciertosClave: g.learnedStrengths.map((s) => s.lesson),
    }));

    const ratingsSummary = Object.entries(profile.skillRatings)
      .map(([k, v]) => `${SKILL_CATEGORY_LABELS[k as SkillCategory]}: ${v}/100`)
      .join(', ');

    const weakestCat = (Object.entries(profile.skillRatings) as [SkillCategory, number][]).sort(
      (a, b) => a[1] - b[1]
    )[0]?.[0] ?? 'tactics';

    const prompt = `Genera un informe de progreso personalizado en español sencillo para un estudiante que aprende ajedrez desde cero.
REGLA DE LENGUAJE: Usa explicaciones claras sobre su juego (ejemplo: "fallos en el posicionamiento de los caballos", "retrasar el enroque", "dejar piezas sin protección"), evitando códigos técnicos o notación algebraica como "Cf3", "Ng5" o "e4".
Perfil: ${profile.displayName} | ELO actual: ${profile.currentElo} | Partidas: ${profile.gamesPlayed} | Precisión media: ${profile.averageAccuracy}%.
Valoración por áreas: ${ratingsSummary}
Puntos débiles recurrentes: ${profile.recurringWeaknesses.map((w) => `${w.label} (${w.occurrences}x)`).join('; ') || 'En evaluación'}
Puntos fuertes recurrentes: ${profile.recurringStrengths.map((s) => `${s.label} (${s.occurrences}x)`).join('; ') || 'En evaluación'}
Resumen compacto de partidas recientes: ${JSON.stringify(compactDigest)}

Redacta un informe motivador, concreto y accionable basado únicamente en estos datos reales.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING, description: 'Titular del progreso del estudiante.' },
              summary: { type: Type.STRING, description: 'Resumen ejecutivo de su evolución (3-4 frases).' },
              strengthsAnalysis: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 o 3 puntos fuertes concretos detectados.',
              },
              weaknessesPlan: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 o 3 acciones concretas para corregir sus errores más frecuentes.',
              },
              nextMilestone: { type: Type.STRING, description: 'Objetivo claro para las próximas 3 partidas.' },
            },
            required: ['headline', 'summary', 'strengthsAnalysis', 'weaknessesPlan', 'nextMilestone'],
          },
        },
      });

      const parsed = this.safeParseModelJson<{
        headline?: string;
        summary?: string;
        strengthsAnalysis?: string[];
        weaknessesPlan?: string[];
        nextMilestone?: string;
      }>(response.text);
      return {
        id: `rep-${Date.now()}`,
        createdAt: new Date().toISOString(),
        eloAtReport: profile.currentElo,
        gamesAnalyzedAtReport: profile.gamesPlayed,
        headline: sanitizeAlgebraicNotation(parsed.headline || 'Informe de Evolución en Caissa Studio'),
        summary: sanitizeAlgebraicNotation(parsed.summary || 'Tu progreso se actualiza tras cada partida analizada.'),
        strengthsAnalysis: Array.isArray(parsed.strengthsAnalysis)
          ? parsed.strengthsAnalysis.slice(0, 4).map((s) => sanitizeAlgebraicNotation(String(s)))
          : [],
        weaknessesPlan: Array.isArray(parsed.weaknessesPlan)
          ? parsed.weaknessesPlan.slice(0, 4).map((s) => sanitizeAlgebraicNotation(String(s)))
          : [],
        recommendedFocus: weakestCat,
        nextMilestone: sanitizeAlgebraicNotation(parsed.nextMilestone || 'Mantener menos de 1 error grave por partida.'),
      };
    } catch (err) {
      this.mapError(err);
    }
  }

  public async generatePersonalizedClass(
    profile: UserLearningProfile,
    focusCategory?: SkillCategory
  ): Promise<CoachLesson> {
    const ai = this.getClient();

    const targetCategory: SkillCategory =
      focusCategory ??
      (Object.entries(profile.skillRatings) as [SkillCategory, number][]).sort((a, b) => a[1] - b[1])[0]?.[0] ??
      'tactics';

    const weaknessInfo = profile.recurringWeaknesses.find((w) => w.category === targetCategory);
    const categoryName = SKILL_CATEGORY_LABELS[targetCategory];

    const prompt = `Diseña una clase interactiva de ajedrez en español sencillo enfocada en el punto débil del estudiante: "${categoryName}" (${weaknessInfo?.label ?? 'Refuerzo específico'}).
REGLA DE LENGUAJE PARA EL ALUMNO: En los textos visibles (title, summary, keyTakeaways, prompt, hint, explanation), explica todo en lenguaje natural sin usar notación algebraica técnica como "Cf3", "Ng5", "e4" o "d5"; describe las piezas y los errores de forma intuitiva (ejemplo: "posicionamiento del caballo", "proteger al rey con el enroque", "capturar la pieza sin defensa").
Nivel del alumno: ${profile.currentElo} ELO.
Ejemplo de error previo: ${weaknessInfo?.exampleLesson ?? 'Mejorar la precisión táctica y seguridad del rey.'}

Necesito teoría breve + 2 ejercicios interactivos reales en el tablero.
REGLA CRÍTICA DE AJEDREZ: Cada ejercicio debe incluir un FEN 100% válido y la jugada solución únicamente en el campo técnico "solutionUci" (ejemplo "e1g1", "d1d8", "b5c7") que sea COMPLETAMENTE LEGAL en ese FEN y sea claramente la mejor jugada de la posición.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              keyTakeaways: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              drills: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    prompt: { type: Type.STRING },
                    fen: { type: Type.STRING },
                    solutionUci: { type: Type.STRING, description: '4 o 5 caracteres UCI ej: e1g1, e4d5' },
                    hint: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ['prompt', 'fen', 'solutionUci', 'hint', 'explanation'],
                },
              },
            },
            required: ['title', 'summary', 'keyTakeaways', 'drills'],
          },
        },
      });

      const parsed = this.safeParseModelJson<{
        title?: string;
        summary?: string;
        keyTakeaways?: string[];
        drills?: Array<{ prompt?: string; fen?: string; solutionUci?: string; hint?: string; explanation?: string }>;
      }>(response.text);
      const verifiedDrills: LessonDrill[] = [];

      if (Array.isArray(parsed.drills)) {
        for (let i = 0; i < parsed.drills.length; i++) {
          const d = parsed.drills[i];
          if (!d || typeof d.fen !== 'string' || typeof d.prompt !== 'string') continue;
          try {
            const chess = new Chess(d.fen);
            const uci = String(d.solutionUci || '').trim().toLowerCase();
            if (uci.length >= 4) {
              const from = uci.slice(0, 2);
              const to = uci.slice(2, 4);
              const promotion = uci.length > 4 ? uci.slice(4, 5) : undefined;
              const move = chess.move({ from, to, promotion });
              if (move) {
                verifiedDrills.push({
                  id: `ai-drill-${Date.now()}-${i}`,
                  prompt: sanitizeAlgebraicNotation(d.prompt),
                  fen: d.fen,
                  playerColor: move.color,
                  solutionUci: `${move.from}${move.to}${move.promotion ?? ''}`,
                  solutionSan: move.san,
                  hint: sanitizeAlgebraicNotation(
                    typeof d.hint === 'string' && d.hint.trim()
                      ? d.hint
                      : 'Observa qué pieza queda sin defensa o qué jugada mejora la seguridad de tu rey.'
                  ),
                  explanation: sanitizeAlgebraicNotation(
                    typeof d.explanation === 'string' && d.explanation.trim()
                      ? d.explanation
                      : 'Esta jugada resuelve la táctica principal de la posición.'
                  ),
                });
              }
            }
          } catch {
            // Skip invalid FEN/UCI produced by model
          }
        }
      }

      if (verifiedDrills.length === 0) {
        throw new CoachAiError(
          'El entrenador generó posiciones inválidas en este intento. Pulsa de nuevo para regenerar los ejercicios verificados.',
          502
        );
      }

      return {
        id: `clase-${targetCategory}-${Date.now()}`,
        title: sanitizeAlgebraicNotation(parsed.title || `Clase Personalizada: ${categoryName}`),
        category: targetCategory,
        difficulty: 'Personalizada',
        targetWeakness: weaknessInfo?.label ?? categoryName,
        summary: sanitizeAlgebraicNotation(parsed.summary || `Entrenamiento específico para reforzar ${categoryName}.`),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.slice(0, 4).map((t) => sanitizeAlgebraicNotation(String(t)))
          : [],
        drills: verifiedDrills,
        completed: false,
        generatedByAi: true,
        createdAt: new Date().toISOString(),
      };
    } catch (err) {
      this.mapError(err);
    }
  }
}
