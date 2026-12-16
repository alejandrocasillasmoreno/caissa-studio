import type { CoachLesson, SkillCategory } from './types';

export const SKILL_CATEGORY_LABELS: Record<SkillCategory, string> = {
  opening: 'Apertura y Desarrollo',
  tactics: 'Táctica y Combinaciones',
  kingSafety: 'Seguridad del Rey',
  centerControl: 'Control del Centro',
  endgame: 'Finales y Conversión',
  blunderControl: 'Precisión sin Errores Graves',
};

export const FOUNDATIONAL_LESSONS: CoachLesson[] = [
  {
    id: 'fund-1-desarrollo',
    title: '01. Desde Cero: Control del Centro y Desarrollo',
    category: 'centerControl',
    difficulty: 'Desde Cero',
    summary:
      'En los primeros movimientos debes luchar por el centro del tablero y sacar tus caballos y alfiles hacia casillas activas antes de mover la dama.',
    keyTakeaways: [
      'Ocupa el centro con tus peones centrales desde el inicio para ganar espacio.',
      'Desarrolla tus caballos hacia el centro (nunca hacia los bordes) antes que los alfiles.',
      'Evita mover la misma pieza varias veces seguidas sin necesidad ni sacar la dama muy pronto.',
    ],
    drills: [
      {
        id: 'fund-1-d1',
        prompt: 'Juegan Blancas: Ambos bandos acaban de avanzar su peón del rey al centro. Saca tu caballo hacia el centro para atacar el peón enemigo sin defensa.',
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
        playerColor: 'w',
        solutionUci: 'g1f3',
        solutionSan: 'Nf3',
        hint: 'Lleva tu caballo del lado del rey hacia el centro, nunca hacia el borde lateral.',
        explanation: '¡Exacto! Desarrollaste el caballo hacia el centro: controla casillas clave, ataca el peón enemigo y abre el camino para poner a salvo a tu rey.',
      },
      {
        id: 'fund-1-d2',
        prompt: 'Juegan Blancas: Tu caballo ya está activo y el rival defendió su peón. Saca ahora tu alfil de casillas claras apuntando hacia el punto más débil cerca del rey enemigo.',
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        playerColor: 'w',
        solutionUci: 'f1c4',
        solutionSan: 'Bc4',
        hint: 'Mueve el alfil blanco por la diagonal larga mirando hacia el peón que solo defiende el rey rival.',
        explanation: '¡Bien! Tu alfil domina el centro y presiona el punto más vulnerable alrededor del rey negro.',
      },
    ],
  },
  {
    id: 'fund-2-posicionamiento-caballos',
    title: '02. Posicionamiento de Caballos y Piezas Menores',
    category: 'opening',
    difficulty: 'Desde Cero',
    summary:
      'Un caballo en el borde del tablero pierde la mitad de sus saltos posibles. Aprende a detectar errores de posicionamiento y llevar tus piezas hacia el corazón del tablero.',
    keyTakeaways: [
      '«Caballo en el borde, caballo torpe»: evita dejar tus caballos en las columnas laterales salvo necesidad táctica clara.',
      'Coloca los caballos donde controlen las cuatro casillas centrales y apoyen a tus peones.',
      'Antes de lanzar un caballo solo al ataque, asegúrate de que tu rey esté protegido y tengas refuerzos.',
    ],
    drills: [
      {
        id: 'fund-2-caballo-d1',
        prompt: 'Juegan Blancas: Tu caballo del flanco derecho está en la primera fila. Desarróllalo hacia una casilla central activa evitando el borde del tablero.',
        fen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 3',
        playerColor: 'w',
        solutionUci: 'g1f3',
        solutionSan: 'Nf3',
        hint: 'Lleva el caballo derecho hacia la casilla interior frente a tus peones centrales, no al borde lateral.',
        explanation: '¡Correcto! Desde el interior, el caballo controla el centro y prepara el enroque; en el borde habría quedado casi sin saltos útiles.',
      },
      {
        id: 'fund-2-caballo-d2',
        prompt: 'Juegan Blancas: El rival dejó su caballo mal situado en el borde del tablero. Aprovecha para reforzar el centro y ganar espacio con tu alfil.',
        fen: 'r1bqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        playerColor: 'w',
        solutionUci: 'f1b5',
        solutionSan: 'Bb5',
        hint: 'También puedes llevar tu alfil de casillas claras a presionar directamente hacia el rey enemigo, o desarrollar el otro caballo hacia el centro.',
        explanation: '¡Excelente! Sacas el alfil con iniciativa presionando hacia el rey rival mientras dejas tu camino libre para enrocar.',
      },
    ],
  },
  {
    id: 'fund-3-seguridad',
    title: '03. Seguridad del Rey y el Enroque Temprano',
    category: 'kingSafety',
    difficulty: 'Desde Cero',
    summary:
      'Un rey atrapado en el centro es un blanco fácil cuando se abre la partida. Aprende cuándo enrocar para resguardar al rey y activar tu torre.',
    keyTakeaways: [
      'El enroque esconde al rey detrás de un escudo de tres peones y conecta tu torre al centro.',
      'Procura enrocar antes de lanzar ataques con caballos o dama.',
      'Evita debilitar sin motivo el escudo de peones que protege a tu rey enrocado.',
    ],
    drills: [
      {
        id: 'fund-3-d1',
        prompt: 'Juegan Blancas: Ya sacaste tu caballo y tu alfil. Pon a salvo a tu rey ahora mismo realizando el enroque corto antes de atacar.',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
        playerColor: 'w',
        solutionUci: 'e1g1',
        solutionSan: 'O-O',
        hint: 'Mueve tu rey dos casillas hacia tu torre del flanco derecho para completar el enroque.',
        explanation: '¡Perfecto! Al enrocar tu rey queda protegido tras sus peones y tu torre pasa a colaborar en el centro.',
      },
    ],
  },
  {
    id: 'fund-4-piezas-colgadas',
    title: '04. Detectar Piezas sin Defensa (Piezas Colgadas)',
    category: 'blunderControl',
    difficulty: 'Desde Cero',
    summary:
      'El fallo más común al empezar es dejar piezas propias sin defensa o no aprovechar cuando el rival deja una pieza sin protección.',
    keyTakeaways: [
      'Antes de soltar una pieza, comprueba si queda protegida por otro compañero o si puede ser capturada gratis.',
      'Revisa las líneas largas de alfiles, torres y dama: suelen esconder capturas gratuitas.',
      'Cuenta cuántos atacantes y defensores apuntan a la casilla antes de iniciar un cambio.',
    ],
    drills: [
      {
        id: 'fund-4-d1',
        prompt: 'Juegan Blancas: El rival dejó su caballo avanzado completamente sin defensa frente a tu dama. ¡Captúralo aprovechando que además das jaque!',
        fen: 'r1bqkb1r/1ppp1ppp/p1p5/8/4n3/5N2/PPPPQPPP/RNB1KB1R w KQkq - 0 6',
        playerColor: 'w',
        solutionUci: 'e2e4',
        solutionSan: 'Qxe4+',
        hint: 'Tu dama tiene la columna central despejada mirando directamente al caballo enemigo sin defensa.',
        explanation: '¡Excelente! Ganaste un caballo limpio y además obligaste al rey rival a defenderse del jaque.',
      },
    ],
  },
  {
    id: 'fund-5-tactica-horquilla',
    title: '05. Táctica Esencial: El Ataque Doble (Horquilla)',
    category: 'tactics',
    difficulty: 'Intermedio',
    summary:
      'Un ataque doble ocurre cuando una sola pieza (especialmente el caballo) amenaza al mismo tiempo a dos piezas valiosas del rival.',
    keyTakeaways: [
      'El caballo es ideal para ataques dobles porque salta en forma de «L» por encima de otras piezas.',
      'Busca saltos donde tu caballo dé jaque al rey y al mismo tiempo ataque una torre o dama.',
      'Un jaque combinado con ataque a otra pieza casi siempre asegura ganar material.',
    ],
    drills: [
      {
        id: 'fund-5-d1',
        prompt: 'Juegan Blancas: Encuentra el salto de caballo que da jaque al rey enemigo y ataca a su torre de la esquina al mismo tiempo.',
        fen: 'r3k3/8/8/1N6/8/8/8/4K3 w q - 0 1',
        playerColor: 'w',
        solutionUci: 'b5c7',
        solutionSan: 'Nc7+',
        hint: 'Salta hacia delante y a la derecha con tu caballo para amenazar simultáneamente al rey y a la torre.',
        explanation: '¡Bravo! Con ese salto doble el rey enemigo está obligado a moverse y en la jugada siguiente capturas su torre gratis.',
      },
    ],
  },
  {
    id: 'fund-6-mate-pasillo',
    title: '06. Finales y Remate: El Mate del Pasillo',
    category: 'endgame',
    difficulty: 'Desde Cero',
    summary:
      'Cuando un rey queda encerrado en la última fila detrás de sus propios peones sin escapatoria, una torre o dama puede darle jaque mate definitivo.',
    keyTakeaways: [
      'Crea una pequeña casilla de escape para tu rey cuando tus piezas pesadas abandonen la defensa de la última fila.',
      'Vigila siempre las columnas abiertas por donde tu torre pueda infiltrarse hasta el fondo del tablero.',
    ],
    drills: [
      {
        id: 'fund-6-d1',
        prompt: 'Juegan Blancas: El rey enemigo está atrapado en la última fila detrás de sus peones. Encuentra el jaque mate en una sola jugada.',
        fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
        playerColor: 'w',
        solutionUci: 'd1d8',
        solutionSan: 'Rd8#',
        hint: 'Lleva tu torre hasta el final de la columna abierta para encerrar al rey enemigo.',
        explanation: '¡Jaque mate! El rey enemigo no tiene ninguna casilla libre porque sus propios peones le bloquean la salida.',
      },
    ],
  },
];
