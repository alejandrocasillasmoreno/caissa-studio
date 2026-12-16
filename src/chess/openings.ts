import { Chess } from 'chess.js';
import type { OpeningEntry } from './types';

export const OPENINGS_LIBRARY: OpeningEntry[] = [
  {
    id: 'italiana',
    eco: 'C50',
    name: 'Apertura Italiana',
    side: 'w',
    difficulty: 'Principiante',
    summary:
      'Una de las mejores aperturas para aprender ajedrez: desarrolla piezas rápidas hacia el centro, apunta al punto débil f7 y prepara el enroque temprano.',
    strategicIdeas: [
      'Controlar el centro con e4 y desarrollar el caballo a f3 antes de mover la dama.',
      'Colocar el alfil en c4 apuntando directamente al peón f7 del rey negro.',
      'Enrocar en corto pronto y apoyar d3 o c3-d4 para abrir líneas centrales.',
    ],
    commonTrap:
      'Cuidado con sacar la dama demasiado pronto o capturar peones envenenados antes de completar el enroque.',
    moves: [
      { san: 'e4', explanation: 'Ocupa el centro y abre diagonales para la dama y el alfil de casillas blancas.' },
      { san: 'e5', explanation: 'Las negras responden simétricamente disputando el centro.' },
      { san: 'Nf3', explanation: 'Desarrolla el caballo atacando e5 y preparando el enroque corto.' },
      { san: 'Nc6', explanation: 'Defiende el peón de e5 mientras desarrolla una pieza hacia el centro.' },
      { san: 'Bc4', explanation: 'El alfil apunta a la casilla más débil del campo negro: f7, defendida solo por el rey.' },
      { san: 'Bc5', explanation: 'Giuoco Piano: las negras también desarrollan su alfil a una casilla activa.' },
      { san: 'c3', explanation: 'Prepara el avance d4 para construir un centro fuerte con dos peones.' },
      { san: 'Nf6', explanation: 'Desarrolla el segundo caballo atacando el peón blanco de e4.' },
    ],
  },
  {
    id: 'espanola',
    eco: 'C60',
    name: 'Apertura Española (Ruy López)',
    side: 'w',
    difficulty: 'Intermedio',
    summary:
      'Clásico magistral que presiona al defensor del peón central e5 desde la tercera jugada, buscando ventaja duradera en el centro.',
    strategicIdeas: [
      'Presionar al caballo de c6, que es el principal defensor de e5.',
      'Enrocar rápido y jugar Te1 para reforzar e4 antes de abrir el centro.',
      'Maniobrar el caballo de b1 hacia d2-f1-g3 cuando el centro esté estable.',
    ],
    commonTrap:
      'Tras 3.Ab5 a6 4.Aa4 Cf6 5.O-O, las negras no deben confiar ciegamente en capturar e4 sin calcular Te1.',
    moves: [
      { san: 'e4', explanation: 'Controla las casillas centrales d5 y f5.' },
      { san: 'e5', explanation: 'Respuesta clásica que fija simetría central.' },
      { san: 'Nf3', explanation: 'Ataca el peón de e5 con ganancia de tiempo.' },
      { san: 'Nc6', explanation: 'Protege e5 y controla d4.' },
      { san: 'Bb5', explanation: 'Clava o presiona al caballo defensor de e5, planteando problemas estratégicos.' },
      { san: 'a6', explanation: 'Cuestiona inmediatamente al alfil español.' },
      { san: 'Ba4', explanation: 'Mantiene la presión diagonal sin ceder la pareja de alfiles.' },
      { san: 'Nf6', explanation: 'Contraataca el peón de e4 mientras desarrolla.' },
    ],
  },
  {
    id: 'londres',
    eco: 'D02',
    name: 'Sistema Londres',
    side: 'w',
    difficulty: 'Principiante',
    summary:
      'Esquema sólido y muy fácil de recordar con blancas. Forma una pirámide de peones (d4, e3, c3) y saca el alfil a f4 antes de cerrar la cadena.',
    strategicIdeas: [
      'Sacar el alfil de casillas oscuras a f4 ANTES de jugar e3 para que no quede encerrado.',
      'Construir una estructura resistente en d4-e3-c3 contra casi cualquier defensa negra.',
      'Instalar un caballo en e5 apoyado por piezas si las negras lo permiten.',
    ],
    commonTrap:
      'Si juegas e3 antes de sacar el alfil de c1, tu alfil quedará bloqueado detrás de tus propios peones.',
    moves: [
      { san: 'd4', explanation: 'Toma espacio central y abre paso al alfil de dama.' },
      { san: 'd5', explanation: 'Las negras fijan el centro en d5.' },
      { san: 'Bf4', explanation: 'La jugada característica del Londres: el alfil sale activo fuera de la cadena de peones.' },
      { san: 'Nf6', explanation: 'Desarrollo natural evitando e4 inmediato.' },
      { san: 'e3', explanation: 'Refuerza d4 y abre salida al alfil de rey.' },
      { san: 'e6', explanation: 'Estructura sólida para el alfil negro de f8.' },
      { san: 'Nf3', explanation: 'Controla e5 y prepara el enroque.' },
      { san: 'Bd6', explanation: 'Las negras retan al alfil activo de f4.' },
    ],
  },
  {
    id: 'gambito-dama',
    eco: 'D06',
    name: 'Gambito de Dama',
    side: 'w',
    difficulty: 'Intermedio',
    summary:
      'No es un sacrificio real, sino un ofrecimiento temporal de peón lateral (c4) para desviar al peón negro de d5 y dominar el centro.',
    strategicIdeas: [
      'Atacar el punto d5 con c4 para liberar la columna c y luchar por e4.',
      'Si las negras toman en c4, recuperar el peón fácilmente con e3 y Axc4.',
      'Desarrollar el caballo de b1 a c3 para presionar d5 al máximo.',
    ],
    commonTrap:
      'Si juegas con negras e intentas aferrarte al peón de c4 con b5, el avance a4 suele destruir tu flanco de dama.',
    moves: [
      { san: 'd4', explanation: 'Controla e5 y c5.' },
      { san: 'd5', explanation: 'Bloquea el avance central blanco.' },
      { san: 'c4', explanation: 'Desafía el centro negro desde el flanco.' },
      { san: 'e6', explanation: 'Gambito de Dama Rehusado: sostiene d5 con otro peón.' },
      { san: 'Nc3', explanation: 'Aumenta la presión sobre d5 y controla e4.' },
      { san: 'Nf6', explanation: 'Defiende d5 con una pieza ligera.' },
      { san: 'Bg5', explanation: 'Clava al caballo de f6, debilitando indirectamente la defensa de d5.' },
    ],
  },
  {
    id: 'siciliana',
    eco: 'B20',
    name: 'Defensa Siciliana',
    side: 'b',
    difficulty: 'Intermedio',
    summary:
      'La respuesta más combativa contra 1.e4. Las negras rompen la simetría desde la jugada 1 para luchar por la iniciativa en el flanco de dama.',
    strategicIdeas: [
      'Cambiar el peón lateral c por el peón central d blanco para tener mayoría central.',
      'Usar la columna semiabierta c para torres y dama.',
      'Evitar debilidades en d6/d5 mientras desarrollas ambos caballos.',
    ],
    commonTrap:
      'Descuidar el desarrollo del flanco de rey puede dejar al rey negro atrapado en el centro ante ataques rápidos.',
    moves: [
      { san: 'e4', explanation: 'Las blancas reclaman el centro.' },
      { san: 'c5', explanation: 'Impide d4 cómodo y crea asimetría inmediata.' },
      { san: 'Nf3', explanation: 'Prepara d4.' },
      { san: 'd6', explanation: 'Controla e5 y da paso al alfil de c8.' },
      { san: 'd4', explanation: 'Las blancas abren el centro.' },
      { san: 'cxd4', explanation: 'Las negras cambian su peón c por el peón central d.' },
      { san: 'Nxd4', explanation: 'Caballo centralizado.' },
      { san: 'Nf6', explanation: 'Ataca el peón de e4 obligando a defenderlo.' },
    ],
  },
  {
    id: 'caro-kann',
    eco: 'B12',
    name: 'Defensa Caro-Kann',
    side: 'b',
    difficulty: 'Principiante',
    summary:
      'Defensa extremadamente fiable y clara contra 1.e4. Prepara d5 con apoyo del peón c6, manteniendo libre la diagonal del alfil de c8.',
    strategicIdeas: [
      'Preparar d5 con 1...c6 para poder recapturar con peón y mantener presencia central.',
      'Sacar el alfil de c8 a f5 o g4 antes de jugar e6.',
      'Buscar finales favorables gracias a una estructura de peones sana.',
    ],
    commonTrap:
      'Mover demasiado pronto el caballo a d7 puede encerrar tu propio alfil si no prestas atención al orden.',
    moves: [
      { san: 'e4', explanation: 'Apertura de peón de rey.' },
      { san: 'c6', explanation: 'Prepara d5 con sólido respaldo.' },
      { san: 'd4', explanation: 'Las blancas ocupan todo el centro disponible.' },
      { san: 'd5', explanation: 'Golpe central inmediato contra e4.' },
      { san: 'Nc3', explanation: 'Defiende e4 desarrollando pieza.' },
      { san: 'dxe4', explanation: 'Simplifica la tensión central.' },
      { san: 'Nxe4', explanation: 'Caballo activo en el centro.' },
      { san: 'Bf5', explanation: 'El alfil sale con ganancia de tiempo atacando al caballo.' },
    ],
  },
  {
    id: 'francesa',
    eco: 'C00',
    name: 'Defensa Francesa',
    side: 'b',
    difficulty: 'Principiante',
    summary:
      'Defensa estratégica contra 1.e4 que construye un muro en e6-d5 y luego contraataca la cadena blanca con c5.',
    strategicIdeas: [
      'Desafiar el centro blanco con 2...d5 y luego golpear la base d4 con c5.',
      'Presionar d4 con Cc6 y Db6.',
      'Resolver el problema del alfil "malo" de c8 mediante cambios o f6.',
    ],
    commonTrap:
      'Olvidar contraatacar con c5 deja a las negras pasivas y sin espacio.',
    moves: [
      { san: 'e4', explanation: 'Peón de rey.' },
      { san: 'e6', explanation: 'Prepara d5 y protege f7.' },
      { san: 'd4', explanation: 'Ocupación completa del centro.' },
      { san: 'd5', explanation: 'Contraataque directo sobre e4.' },
      { san: 'e5', explanation: 'Variante del Avance: gana espacio pero fija objetivos claros.' },
      { san: 'c5', explanation: 'Ataca la base de la cadena de peones en d4.' },
      { san: 'c3', explanation: 'Sostiene d4 con otro peón.' },
      { san: 'Nc6', explanation: 'Aumenta la presión sobre d4.' },
    ],
  },
  {
    id: 'escandinava',
    eco: 'B01',
    name: 'Defensa Escandinava',
    side: 'b',
    difficulty: 'Principiante',
    summary:
      'Reta al peón blanco de e4 desde el primer movimiento con 1...d5. Fácil de entender y con planes sencillos para principiantes.',
    strategicIdeas: [
      'Eliminar el peón central de e4 en la jugada 1.',
      'Tras 2.exd5 Dxd5 3.Cc3, retirar la dama a una casilla segura como a5 o d6.',
      'Sacar el alfil a f5 o g4 antes de jugar e6.',
    ],
    commonTrap:
      'Dejar la dama expuesta en el centro tras 3.Cc3 hace perder tiempos valiosos.',
    moves: [
      { san: 'e4', explanation: 'Las blancas avanzan el peón de rey.' },
      { san: 'd5', explanation: 'Desafío inmediato al centro.' },
      { san: 'exd5', explanation: 'Las blancas capturan.' },
      { san: 'Qxd5', explanation: 'Las negras recapturan de dama.' },
      { san: 'Nc3', explanation: 'Desarrolla ganando un tiempo sobre la dama.' },
      { san: 'Qa5', explanation: 'Casilla segura que mantiene presión lateral y clava parcialmente si sale d4/Ad2.' },
      { san: 'd4', explanation: 'Las blancas toman el centro.' },
      { san: 'Nf6', explanation: 'Desarrollo sólido.' },
    ],
  },
];

export interface OpeningBoardState {
  fen: string;
  san: string;
  from: string | null;
  to: string | null;
  explanation: string;
}

export function buildOpeningBoardStates(opening: OpeningEntry): OpeningBoardState[] {
  const chess = new Chess();
  const states: OpeningBoardState[] = [
    { fen: chess.fen(), san: 'Inicio', from: null, to: null, explanation: opening.summary },
  ];
  for (const step of opening.moves) {
    try {
      const m = chess.move(step.san);
      if (m) {
        states.push({
          fen: chess.fen(),
          san: m.san,
          from: m.from,
          to: m.to,
          explanation: step.explanation,
        });
      }
    } catch {
      break;
    }
  }
  return states;
}

export interface OpeningPracticeEvaluation {
  matched: boolean;
  nextStepIdx: number;
  expectedFrom: string;
  expectedTo: string;
  expectedSan: string;
  explanation: string;
}

export function evaluateOpeningPracticeMove(
  states: OpeningBoardState[],
  currentStepIdx: number,
  from: string,
  to: string
): OpeningPracticeEvaluation | null {
  const expected = states[currentStepIdx + 1];
  if (!expected || !expected.from || !expected.to) return null;

  const matched = expected.from === from && expected.to === to;
  return {
    matched,
    nextStepIdx: matched ? currentStepIdx + 1 : currentStepIdx,
    expectedFrom: expected.from,
    expectedTo: expected.to,
    expectedSan: expected.san,
    explanation: expected.explanation,
  };
}

export function detectOpening(sanHistory: string[]): { openingId: string; openingName: string; eco: string } {
  if (sanHistory.length === 0) {
    return { openingId: 'libre', openingName: 'Posición Inicial', eco: 'A00' };
  }
  let bestMatch: OpeningEntry | null = null;
  let bestScore = 0;

  for (const opening of OPENINGS_LIBRARY) {
    let matched = 0;
    for (let i = 0; i < Math.min(sanHistory.length, opening.moves.length); i++) {
      if (sanHistory[i] === opening.moves[i].san) {
        matched++;
      } else {
        break;
      }
    }
    if (matched >= 2 && matched > bestScore) {
      bestScore = matched;
      bestMatch = opening;
    }
  }

  if (bestMatch) {
    return { openingId: bestMatch.id, openingName: bestMatch.name, eco: bestMatch.eco };
  }

  const first = sanHistory[0];
  if (first === 'e4') {
    return { openingId: 'rey-abierta', openingName: 'Apertura de Peón de Rey', eco: 'C20' };
  }
  if (first === 'd4') {
    return { openingId: 'dama-cerrada', openingName: 'Apertura de Peón de Dama', eco: 'D00' };
  }
  if (first === 'c4') {
    return { openingId: 'inglesa', openingName: 'Apertura Inglesa', eco: 'A10' };
  }
  if (first === 'Nf3') {
    return { openingId: 'reti', openingName: 'Apertura Réti', eco: 'A04' };
  }
  return { openingId: 'irregular', openingName: 'Apertura Irregular', eco: 'A00' };
}
