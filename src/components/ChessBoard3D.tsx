import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { ChevronDown, ChevronUp, Expand, Lightbulb, Minimize2, RotateCcw } from 'lucide-react';
import { getAvailableCastles, resolveCastlingMove } from '../chess/castling';
import type { MoveArrow, PieceColor } from '../chess/types';
import {
  BOARD_BASE_HEIGHT,
  BOARD_FINISHES,
  BOARD_SQUARE_SIZE,
  BOARD_SURFACE_Y,
  CABINET_MARGIN,
  extractPiecesFromFen,
  getAllSquares,
  getCameraPresetPose,
  isLightSquare,
  probeWebGLCapabilities,
  squareToWorldPosition,
  type BoardFinishId,
  type BoardFinishTheme,
  type CameraPresetId,
} from '../three/boardHelpers';
import { createPieceFactory, type PieceFactoryBundle } from '../three/pieceGeometries';
import {
  createCoordinateRailTexture,
  createRadialContactShadowTexture,
  createWoodOrStoneSurface,
} from '../three/proceduralTextures';
import { ChessBoard } from './ChessBoard';
import { ChessPieceSvg } from './ChessPieces';

interface ChessBoard3DProps {
  fen: string;
  orientation?: PieceColor;
  interactive?: boolean;
  playerColor?: PieceColor;
  lastMove?: { from: string; to: string } | null;
  arrows?: MoveArrow[];
  onMove?: (from: string, to: string, promotion?: PieceSymbol) => boolean | void | Promise<boolean | void>;
  finishId: BoardFinishId;
  onChangeFinish: (id: BoardFinishId) => void;
  onRequestHint?: () => void;
  coachHeadline?: string;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onWebGLUnavailable?: () => void;
}

const SPANISH_PIECE_LABEL: Record<PieceSymbol, string> = {
  p: 'Peón',
  n: 'Caballo',
  b: 'Alfil',
  r: 'Torre',
  q: 'Dama',
  k: 'Rey',
};

interface PieceInstanceRecord {
  key: string;
  square: Square;
  type: PieceSymbol;
  color: 'w' | 'b';
  group: THREE.Group;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  progress: number;
  arcHeight: number;
}

// Pre-allocated module scratch objects to avoid GC pressure in animation frames
const _scratchVec = new THREE.Vector3();
const _scratchMat = new THREE.Matrix4();
const _scratchRaycaster = new THREE.Raycaster();
const _scratchPointerNdc = new THREE.Vector2();

export const ChessBoard3D: React.FC<ChessBoard3DProps> = ({
  fen,
  orientation = 'w',
  interactive = true,
  playerColor,
  lastMove = null,
  arrows = [],
  onMove,
  finishId,
  onChangeFinish,
  onRequestHint,
  coachHeadline,
  isFullscreen,
  onToggleFullscreen,
  onWebGLUnavailable,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(() => !probeWebGLCapabilities().supported);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('juego');
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
    color: PieceColor;
  } | null>(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const turn = chess.turn();
  const inCheck = chess.inCheck();

  const availableCastles = useMemo(
    () => getAvailableCastles(fen, interactive, playerColor),
    [fen, interactive, playerColor]
  );

  const legalTargets = useMemo(() => {
    if (!selectedSquare || !interactive) return new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    for (const m of moves) {
      map.set(m.to, { isCapture: Boolean(m.captured), isPromotion: Boolean(m.promotion) });
    }
    return map;
  }, [chess, selectedSquare, interactive]);

  const castleHighlightSquares = useMemo(() => {
    const set = new Set<Square>();
    if (!selectedSquare || !interactive) return set;
    for (const c of availableCastles) {
      if (selectedSquare === c.kingSquare) {
        set.add(c.targetSquare);
        set.add(c.rookSquare);
      } else if (selectedSquare === c.rookSquare) {
        set.add(c.kingSquare);
      }
    }
    return set;
  }, [selectedSquare, interactive, availableCastles]);

  // Keep latest interaction callback accessible inside single-init Three.js pointer listener
  const interactionRef = useRef({
    fen,
    interactive,
    playerColor,
    selectedSquare,
    legalTargets,
    onMove,
  });

  useEffect(() => {
    interactionRef.current = {
      fen,
      interactive,
      playerColor,
      selectedSquare,
      legalTargets,
      onMove,
    };
  }, [fen, interactive, playerColor, selectedSquare, legalTargets, onMove]);

  // Clear stale square selection if FEN advances externally (e.g. AI move or QuickCastleBar)
  useEffect(() => {
    setSelectedSquare(null);
  }, [fen]);

  // Imperative scene synchronization bridge
  const sceneControllerRef = useRef<{
    syncPieces: (nextFen: string, recentMove: { from: string; to: string } | null) => void;
    syncHighlights: (opts: {
      selected: Square | null;
      last: { from: string; to: string } | null;
      targets: Map<string, { isCapture: boolean; isPromotion: boolean }>;
      castles: Set<Square>;
      checkSquare: Square | null;
    }) => void;
    syncArrows: (nextArrows: MoveArrow[]) => void;
    applyTheme: (theme: BoardFinishTheme) => void;
    setCameraPose: (preset: CameraPresetId, orient: PieceColor, immediate?: boolean) => void;
    requestRender: () => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const probe = probeWebGLCapabilities();
    if (!probe.supported) {
      setWebglUnavailable(true);
      onWebGLUnavailable?.();
      return;
    }

    const isSoftwareGl = probe.isSoftwareGl;
    const initialTheme = BOARD_FINISHES[finishId];

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        failIfMajorPerformanceCaveat: false,
      });
    } catch {
      setWebglUnavailable(true);
      onWebGLUnavailable?.();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1.5 : 2));

    const rect = container.getBoundingClientRect();
    const initW = Math.max(240, Math.round(rect.width));
    const initH = Math.max(240, Math.round(rect.height));
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Scene, Horizon Fog & Studio Environment PMREM
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialTheme.backdropColor);
    scene.fog = new THREE.FogExp2(initialTheme.backdropColor, 0.022);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    // Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 80);
    const startPose = getCameraPresetPose('juego', orientation);
    camera.position.set(...startPose.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...startPose.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 7.2;
    controls.maxDistance = 20.5;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.455;
    controls.update();

    // Calibrated Studio 3-Point Lighting
    const hemiLight = new THREE.HemisphereLight('#DCE6EE', '#2C231B', 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF3DF', 1.95);
    keyLight.position.set(6.5, 11.5, 7.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 28;
    const frustum = 6.4;
    keyLight.shadow.camera.left = -frustum;
    keyLight.shadow.camera.right = frustum;
    keyLight.shadow.camera.top = frustum;
    keyLight.shadow.camera.bottom = -frustum;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#BDD1E8', 0.72);
    rimLight.position.set(-7.5, 6.0, -7.8);
    scene.add(rimLight);

    // Procedural Textures & Contact Shadows
    const contactShadowTex = createRadialContactShadowTexture();
    const pieceFactory: PieceFactoryBundle = createPieceFactory(initialTheme, contactShadowTex);

    // Architectural Studio Table Surface & Cabinet Grounding Shadow
    const tableGeom = new THREE.PlaneGeometry(76, 76);
    tableGeom.rotateX(-Math.PI / 2);
    const tableMat = new THREE.MeshStandardMaterial({
      color: initialTheme.tableColor,
      roughness: 0.88,
      metalness: 0.02,
    });
    const tableMesh = new THREE.Mesh(tableGeom, tableMat);
    tableMesh.position.y = -0.04;
    tableMesh.receiveShadow = true;
    scene.add(tableMesh);

    const cabinetShadowGeom = new THREE.PlaneGeometry(11.6, 11.6);
    cabinetShadowGeom.rotateX(-Math.PI / 2);
    const cabinetShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const cabinetShadow = new THREE.Mesh(cabinetShadowGeom, cabinetShadowMat);
    cabinetShadow.position.y = -0.032;
    scene.add(cabinetShadow);

    // Crafted Tournament Chessboard Group (Cabinet, Brass Inlay, Coordinate Rails, 64 Tiles)
    const boardGroup = new THREE.Group();
    scene.add(boardGroup);

    const disposables: {
      geometries: THREE.BufferGeometry[];
      materials: THREE.Material[];
      textures: THREE.Texture[];
    } = { geometries: [tableGeom, cabinetShadowGeom], materials: [tableMat, cabinetShadowMat], textures: [contactShadowTex] };

    // Outer Cabinet Base
    const outerWidth = 8 * BOARD_SQUARE_SIZE + CABINET_MARGIN * 2;
    const cabinetGeom = new THREE.BoxGeometry(outerWidth, BOARD_BASE_HEIGHT, outerWidth);
    disposables.geometries.push(cabinetGeom);

    let frameSurface = createWoodOrStoneSurface(initialTheme.frameColorA, initialTheme.frameColorB, false, 11, maxAniso);
    let lightSurface = createWoodOrStoneSurface(
      initialTheme.lightSquareA,
      initialTheme.lightSquareB,
      initialTheme.isStone,
      23,
      maxAniso
    );
    let darkSurface = createWoodOrStoneSurface(
      initialTheme.darkSquareA,
      initialTheme.darkSquareB,
      initialTheme.isStone,
      37,
      maxAniso
    );

    const cabinetMat = new THREE.MeshPhysicalMaterial({
      map: frameSurface.map,
      roughnessMap: frameSurface.roughnessMap,
      roughness: 0.44,
      metalness: 0.04,
      clearcoat: 0.28,
      clearcoatRoughness: 0.35,
    });
    disposables.materials.push(cabinetMat);

    const cabinetMesh = new THREE.Mesh(cabinetGeom, cabinetMat);
    cabinetMesh.position.y = BOARD_BASE_HEIGHT / 2 - 0.02;
    cabinetMesh.castShadow = true;
    cabinetMesh.receiveShadow = true;
    boardGroup.add(cabinetMesh);

    // Mitered Brass Inlay Border (4 slender bars enclosing 64 squares)
    const brassBorderMat = new THREE.MeshStandardMaterial({
      color: initialTheme.brassAccent,
      roughness: 0.24,
      metalness: 0.85,
    });
    disposables.materials.push(brassBorderMat);

    const brassLen = 8.12;
    const brassStripNSGeom = new THREE.BoxGeometry(brassLen, 0.025, 0.055);
    const brassStripEWGeom = new THREE.BoxGeometry(0.055, 0.025, brassLen);
    disposables.geometries.push(brassStripNSGeom, brassStripEWGeom);

    const brassNorth = new THREE.Mesh(brassStripNSGeom, brassBorderMat);
    brassNorth.position.set(0, BOARD_SURFACE_Y - 0.008, -4.035);
    const brassSouth = new THREE.Mesh(brassStripNSGeom, brassBorderMat);
    brassSouth.position.set(0, BOARD_SURFACE_Y - 0.008, 4.035);
    const brassWest = new THREE.Mesh(brassStripEWGeom, brassBorderMat);
    brassWest.position.set(-4.035, BOARD_SURFACE_Y - 0.008, 0);
    const brassEast = new THREE.Mesh(brassStripEWGeom, brassBorderMat);
    brassEast.position.set(4.035, BOARD_SURFACE_Y - 0.008, 0);
    boardGroup.add(brassNorth, brassSouth, brassWest, brassEast);

    // Coordinate Rail Strips (a-h on South/North, 8-1 on West/East)
    const railStripGeom = new THREE.PlaneGeometry(8.0, 0.42);
    railStripGeom.rotateX(-Math.PI / 2);
    disposables.geometries.push(railStripGeom);

    let coordFilesSouthTex = createCoordinateRailTexture(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      initialTheme.frameColorA,
      initialTheme.brassAccent,
      maxAniso
    );
    let coordFilesNorthTex = createCoordinateRailTexture(
      ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'],
      initialTheme.frameColorA,
      initialTheme.brassAccent,
      maxAniso
    );
    let coordRanksWestTex = createCoordinateRailTexture(
      ['8', '7', '6', '5', '4', '3', '2', '1'],
      initialTheme.frameColorA,
      initialTheme.brassAccent,
      maxAniso
    );
    let coordRanksEastTex = createCoordinateRailTexture(
      ['1', '2', '3', '4', '5', '6', '7', '8'],
      initialTheme.frameColorA,
      initialTheme.brassAccent,
      maxAniso
    );

    const coordFilesSouthMat = new THREE.MeshStandardMaterial({
      map: coordFilesSouthTex,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const coordFilesNorthMat = new THREE.MeshStandardMaterial({
      map: coordFilesNorthTex,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const coordRanksWestMat = new THREE.MeshStandardMaterial({
      map: coordRanksWestTex,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const coordRanksEastMat = new THREE.MeshStandardMaterial({
      map: coordRanksEastTex,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    disposables.materials.push(coordFilesSouthMat, coordFilesNorthMat, coordRanksWestMat, coordRanksEastMat);

    const railSouth = new THREE.Mesh(railStripGeom, coordFilesSouthMat);
    railSouth.position.set(0, BOARD_SURFACE_Y - 0.015, 4.34);
    const railNorth = new THREE.Mesh(railStripGeom, coordFilesNorthMat);
    railNorth.position.set(0, BOARD_SURFACE_Y - 0.015, -4.34);
    railNorth.rotation.y = Math.PI;
    const railWest = new THREE.Mesh(railStripGeom, coordRanksWestMat);
    railWest.position.set(-4.34, BOARD_SURFACE_Y - 0.015, 0);
    railWest.rotation.y = -Math.PI / 2;
    const railEast = new THREE.Mesh(railStripGeom, coordRanksEastMat);
    railEast.position.set(4.34, BOARD_SURFACE_Y - 0.015, 0);
    railEast.rotation.y = Math.PI / 2;
    boardGroup.add(railSouth, railNorth, railWest, railEast);

    // 64 Board Tiles rendered with 2 InstancedMeshes (32 light + 32 dark)
    const tileGeom = new THREE.BoxGeometry(BOARD_SQUARE_SIZE * 0.992, 0.036, BOARD_SQUARE_SIZE * 0.992);
    disposables.geometries.push(tileGeom);

    const lightTileMat = new THREE.MeshPhysicalMaterial({
      map: lightSurface.map,
      roughnessMap: lightSurface.roughnessMap,
      roughness: initialTheme.isStone ? 0.28 : 0.42,
      metalness: 0.01,
      clearcoat: 0.25,
    });
    const darkTileMat = new THREE.MeshPhysicalMaterial({
      map: darkSurface.map,
      roughnessMap: darkSurface.roughnessMap,
      roughness: initialTheme.isStone ? 0.26 : 0.44,
      metalness: 0.02,
      clearcoat: 0.28,
    });
    disposables.materials.push(lightTileMat, darkTileMat);

    const lightInstanced = new THREE.InstancedMesh(tileGeom, lightTileMat, 32);
    const darkInstanced = new THREE.InstancedMesh(tileGeom, darkTileMat, 32);
    lightInstanced.receiveShadow = true;
    darkInstanced.receiveShadow = true;

    // Invisible Hit Plane Meshes for fast, unambiguous square raycasting
    const hitPlaneGeom = new THREE.PlaneGeometry(BOARD_SQUARE_SIZE, BOARD_SQUARE_SIZE);
    hitPlaneGeom.rotateX(-Math.PI / 2);
    const hitPlaneMat = new THREE.MeshBasicMaterial({ visible: false });
    disposables.geometries.push(hitPlaneGeom);
    disposables.materials.push(hitPlaneMat);

    const hitMeshes: THREE.Mesh[] = [];
    const allSquares = getAllSquares();
    let lIdx = 0;
    let dIdx = 0;

    for (const sq of allSquares) {
      const { x, z } = squareToWorldPosition(sq);
      _scratchMat.makeTranslation(x, BOARD_SURFACE_Y - 0.018, z);
      if (isLightSquare(sq)) {
        lightInstanced.setMatrixAt(lIdx, _scratchMat);
        lIdx += 1;
      } else {
        darkInstanced.setMatrixAt(dIdx, _scratchMat);
        dIdx += 1;
      }

      const hit = new THREE.Mesh(hitPlaneGeom, hitPlaneMat);
      hit.position.set(x, BOARD_SURFACE_Y + 0.005, z);
      hit.userData = { square: sq };
      boardGroup.add(hit);
      hitMeshes.push(hit);
    }
    lightInstanced.instanceMatrix.needsUpdate = true;
    darkInstanced.instanceMatrix.needsUpdate = true;
    lightInstanced.computeBoundingSphere();
    darkInstanced.computeBoundingSphere();
    boardGroup.add(lightInstanced, darkInstanced);

    // Highlight / Marker Layers (selection, last move, legal dots, captures, castle beacons, check)
    const markersGroup = new THREE.Group();
    boardGroup.add(markersGroup);

    const squareFrameGeom = new THREE.PlaneGeometry(0.92, 0.92);
    squareFrameGeom.rotateX(-Math.PI / 2);
    const dotGeom = new THREE.CylinderGeometry(0.145, 0.145, 0.014, 24);
    const captureRingGeom = new THREE.RingGeometry(0.32, 0.42, 32);
    captureRingGeom.rotateX(-Math.PI / 2);
    const castleRingGeom = new THREE.RingGeometry(0.31, 0.44, 4);
    castleRingGeom.rotateX(-Math.PI / 2);
    castleRingGeom.rotateY(Math.PI / 4);
    disposables.geometries.push(squareFrameGeom, dotGeom, captureRingGeom, castleRingGeom);

    const selectedMat = new THREE.MeshBasicMaterial({
      color: '#EAB308',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const lastMoveMat = new THREE.MeshBasicMaterial({
      color: '#A3E635',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const legalDotMat = new THREE.MeshStandardMaterial({
      color: '#1B4332',
      roughness: 0.35,
      transparent: true,
      opacity: 0.72,
    });
    const captureMat = new THREE.MeshBasicMaterial({
      color: '#DC2626',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const castleMat = new THREE.MeshBasicMaterial({
      color: '#10B981',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const checkMat = new THREE.MeshBasicMaterial({
      color: '#EF4444',
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    disposables.materials.push(selectedMat, lastMoveMat, legalDotMat, captureMat, castleMat, checkMat);

    // 3D Coach Arrows Group
    const arrowsGroup = new THREE.Group();
    boardGroup.add(arrowsGroup);

    const arrowMaterials = {
      recommended: new THREE.MeshStandardMaterial({ color: '#10B981', roughness: 0.28, metalness: 0.25 }),
      best: new THREE.MeshStandardMaterial({ color: '#F59E0B', roughness: 0.28, metalness: 0.25 }),
      threat: new THREE.MeshStandardMaterial({ color: '#EF4444', roughness: 0.28, metalness: 0.25 }),
    };
    disposables.materials.push(arrowMaterials.recommended, arrowMaterials.best, arrowMaterials.threat);
    let activeArrowGeoms: THREE.BufferGeometry[] = [];

    // Active Piece Meshes & Smooth Transition State
    const piecesGroup = new THREE.Group();
    boardGroup.add(piecesGroup);
    let activePieces: PieceInstanceRecord[] = [];
    let nextPieceSeq = 1;

    // Camera animation state
    let cameraAnim: {
      active: boolean;
      goalPos: THREE.Vector3;
      goalTarget: THREE.Vector3;
    } = {
      active: false,
      goalPos: new THREE.Vector3(...startPose.position),
      goalTarget: new THREE.Vector3(...startPose.target),
    };

    // Coalesced On-Demand Rendering Loop + Software WebGL Fence
    let rafId: number | null = null;
    let renderScheduled = false;
    let disposed = false;
    let lastClockMs = performance.now();

    const finishSoftwareFrame = () => {
      if (!isSoftwareGl) return;
      try {
        const gl = renderer.getContext();
        gl.flush();
      } catch {
        // ignore GL flush fallback
      }
    };

    const tick = (nowMs: number) => {
      renderScheduled = false;
      if (disposed) return;

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastClockMs) / 1000));
      lastClockMs = nowMs;

      let stillAnimating = false;

      // Advance piece move interpolation smoothly
      for (const p of activePieces) {
        if (p.progress < 1) {
          p.progress = Math.min(1, p.progress + dt * 5.2);
          const eased = 1 - Math.pow(1 - p.progress, 3);
          const px = THREE.MathUtils.lerp(p.startX, p.targetX, eased);
          const pz = THREE.MathUtils.lerp(p.startZ, p.targetZ, eased);
          const py = BOARD_SURFACE_Y + Math.sin(eased * Math.PI) * p.arcHeight;
          p.group.position.set(px, py, pz);
          if (p.progress < 1) stillAnimating = true;
        }
      }

      // Smooth damped camera preset transitions
      if (cameraAnim.active) {
        const alpha = 1 - Math.exp(-7.5 * dt);
        camera.position.lerp(cameraAnim.goalPos, alpha);
        controls.target.lerp(cameraAnim.goalTarget, alpha);
        if (
          camera.position.distanceTo(cameraAnim.goalPos) < 0.015 &&
          controls.target.distanceTo(cameraAnim.goalTarget) < 0.01
        ) {
          camera.position.copy(cameraAnim.goalPos);
          controls.target.copy(cameraAnim.goalTarget);
          cameraAnim.active = false;
        } else {
          stillAnimating = true;
        }
      }

      if (controls.enableDamping) {
        const moved = controls.update();
        if (moved) stillAnimating = true;
      } else {
        controls.update();
      }

      renderer.render(scene, camera);
      finishSoftwareFrame();

      if (stillAnimating) {
        requestRender();
      }
    };

    const requestRender = () => {
      if (disposed || renderScheduled) return;
      renderScheduled = true;
      rafId = window.requestAnimationFrame(tick);
    };

    controls.addEventListener('change', requestRender);

    // Helper: Sync FEN Pieces with smooth slide & arc animations
    const syncPieces = (nextFen: string, recentMove: { from: string; to: string } | null) => {
      const targetList = extractPiecesFromFen(nextFen);
      const remainingOld = [...activePieces];
      const nextList: PieceInstanceRecord[] = [];

      const takeMatchingOld = (
        predicate: (r: PieceInstanceRecord) => boolean
      ): PieceInstanceRecord | undefined => {
        const idx = remainingOld.findIndex(predicate);
        if (idx >= 0) {
          return remainingOld.splice(idx, 1)[0];
        }
        return undefined;
      };

      // Pass 1: exact same square + type + color
      const unmatchedTargets: typeof targetList = [];
      for (const t of targetList) {
        const exact = takeMatchingOld(
          (r) => r.square === t.square && r.type === t.type && r.color === t.color
        );
        if (exact) {
          const pos = squareToWorldPosition(t.square);
          exact.group.position.set(pos.x, BOARD_SURFACE_Y, pos.z);
          exact.startX = pos.x;
          exact.startZ = pos.z;
          exact.targetX = pos.x;
          exact.targetZ = pos.z;
          exact.progress = 1;
          nextList.push(exact);
        } else {
          unmatchedTargets.push(t);
        }
      }

      // Pass 2: Match moved pieces (including Knights leaping & Rooks castling!)
      for (const t of unmatchedTargets) {
        const pos = squareToWorldPosition(t.square);
        let reused =
          recentMove && t.square === recentMove.to
            ? takeMatchingOld((r) => r.square === recentMove.from && r.color === t.color && r.type === t.type)
            : undefined;

        if (!reused) {
          reused = takeMatchingOld((r) => r.color === t.color && r.type === t.type);
        }

        if (reused) {
          reused.startX = reused.group.position.x;
          reused.startZ = reused.group.position.z;
          reused.targetX = pos.x;
          reused.targetZ = pos.z;
          reused.square = t.square;
          reused.progress = 0;
          reused.arcHeight = t.type === 'n' ? 0.55 : 0.14;
          nextList.push(reused);
        } else {
          const group = pieceFactory.createPieceMesh(t.type, t.color);
          group.position.set(pos.x, BOARD_SURFACE_Y, pos.z);
          piecesGroup.add(group);
          nextList.push({
            key: `piece-${nextPieceSeq++}`,
            square: t.square,
            type: t.type,
            color: t.color,
            group,
            startX: pos.x,
            startZ: pos.z,
            targetX: pos.x,
            targetZ: pos.z,
            progress: 1,
            arcHeight: 0,
          });
        }
      }

      // Remove captured or replaced pieces cleanly
      for (const orphan of remainingOld) {
        piecesGroup.remove(orphan.group);
      }

      activePieces = nextList;
      requestRender();
    };

    const syncHighlights: NonNullable<typeof sceneControllerRef.current>['syncHighlights'] = ({
      selected,
      last,
      targets,
      castles,
      checkSquare,
    }) => {
      markersGroup.clear();

      const addMarker = (geom: THREE.BufferGeometry, mat: THREE.Material, sq: string, yOffset: number) => {
        const { x, z } = squareToWorldPosition(sq);
        const m = new THREE.Mesh(geom, mat);
        m.position.set(x, BOARD_SURFACE_Y + yOffset, z);
        m.renderOrder = 2;
        markersGroup.add(m);
      };

      if (last) {
        addMarker(squareFrameGeom, lastMoveMat, last.from, 0.004);
        addMarker(squareFrameGeom, lastMoveMat, last.to, 0.004);
      }
      if (selected) {
        addMarker(squareFrameGeom, selectedMat, selected, 0.006);
      }
      if (checkSquare) {
        addMarker(squareFrameGeom, checkMat, checkSquare, 0.007);
      }

      castles.forEach((sq) => {
        addMarker(castleRingGeom, castleMat, sq, 0.011);
      });

      targets.forEach((meta, sq) => {
        if (castles.has(sq as Square)) return;
        if (meta.isCapture) {
          addMarker(captureRingGeom, captureMat, sq, 0.01);
        } else {
          addMarker(dotGeom, legalDotMat, sq, 0.012);
        }
      });

      requestRender();
    };

    const syncArrows = (nextArrows: MoveArrow[]) => {
      arrowsGroup.clear();
      activeArrowGeoms.forEach((g) => g.dispose());
      activeArrowGeoms = [];

      for (const arrow of nextArrows) {
        const p1 = squareToWorldPosition(arrow.from);
        const p2 = squareToWorldPosition(arrow.to);
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const len = Math.hypot(dx, dz) || 1;
        const dirX = dx / len;
        const dirZ = dz / len;

        // Shorten tip slightly for arrowhead cone
        const shaftEnd = new THREE.Vector3(p2.x - dirX * 0.24, BOARD_SURFACE_Y + 0.34, p2.z - dirZ * 0.24);
        const midPoint = new THREE.Vector3(
          (p1.x + p2.x) * 0.5,
          BOARD_SURFACE_Y + 0.56 + Math.min(0.28, len * 0.06),
          (p1.z + p2.z) * 0.5
        );
        const startPt = new THREE.Vector3(p1.x, BOARD_SURFACE_Y + 0.34, p1.z);

        const curve = new THREE.QuadraticBezierCurve3(startPt, midPoint, shaftEnd);
        const tubeGeom = new THREE.TubeGeometry(curve, 20, 0.055, 10, false);
        const coneGeom = new THREE.ConeGeometry(0.145, 0.3, 14);
        activeArrowGeoms.push(tubeGeom, coneGeom);

        const mat = arrowMaterials[arrow.kind];
        const tubeMesh = new THREE.Mesh(tubeGeom, mat);
        tubeMesh.castShadow = !isSoftwareGl;
        arrowsGroup.add(tubeMesh);

        const coneMesh = new THREE.Mesh(coneGeom, mat);
        const tipPos = new THREE.Vector3(p2.x, BOARD_SURFACE_Y + 0.34, p2.z);
        coneMesh.position.copy(tipPos);
        _scratchVec.copy(tipPos).sub(shaftEnd).normalize();
        coneMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _scratchVec);
        arrowsGroup.add(coneMesh);
      }

      requestRender();
    };

    const applyTheme = (theme: BoardFinishTheme) => {
      scene.background = new THREE.Color(theme.backdropColor);
      scene.fog = new THREE.FogExp2(theme.backdropColor, 0.022);
      tableMat.color.set(theme.tableColor);
      brassBorderMat.color.set(theme.brassAccent);
      pieceFactory.updateThemeMaterials(theme);

      const oldMaps = [
        frameSurface.map,
        frameSurface.roughnessMap,
        lightSurface.map,
        lightSurface.roughnessMap,
        darkSurface.map,
        darkSurface.roughnessMap,
        coordFilesSouthTex,
        coordFilesNorthTex,
        coordRanksWestTex,
        coordRanksEastTex,
      ];

      frameSurface = createWoodOrStoneSurface(theme.frameColorA, theme.frameColorB, false, 11, maxAniso);
      lightSurface = createWoodOrStoneSurface(theme.lightSquareA, theme.lightSquareB, theme.isStone, 23, maxAniso);
      darkSurface = createWoodOrStoneSurface(theme.darkSquareA, theme.darkSquareB, theme.isStone, 37, maxAniso);
      coordFilesSouthTex = createCoordinateRailTexture(
        ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
        theme.frameColorA,
        theme.brassAccent,
        maxAniso
      );
      coordFilesNorthTex = createCoordinateRailTexture(
        ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'],
        theme.frameColorA,
        theme.brassAccent,
        maxAniso
      );
      coordRanksWestTex = createCoordinateRailTexture(
        ['8', '7', '6', '5', '4', '3', '2', '1'],
        theme.frameColorA,
        theme.brassAccent,
        maxAniso
      );
      coordRanksEastTex = createCoordinateRailTexture(
        ['1', '2', '3', '4', '5', '6', '7', '8'],
        theme.frameColorA,
        theme.brassAccent,
        maxAniso
      );

      cabinetMat.map = frameSurface.map;
      cabinetMat.roughnessMap = frameSurface.roughnessMap;
      cabinetMat.needsUpdate = true;

      lightTileMat.map = lightSurface.map;
      lightTileMat.roughnessMap = lightSurface.roughnessMap;
      lightTileMat.roughness = theme.isStone ? 0.28 : 0.42;
      lightTileMat.needsUpdate = true;

      darkTileMat.map = darkSurface.map;
      darkTileMat.roughnessMap = darkSurface.roughnessMap;
      darkTileMat.roughness = theme.isStone ? 0.26 : 0.44;
      darkTileMat.needsUpdate = true;

      coordFilesSouthMat.map = coordFilesSouthTex;
      coordFilesSouthMat.needsUpdate = true;
      coordFilesNorthMat.map = coordFilesNorthTex;
      coordFilesNorthMat.needsUpdate = true;
      coordRanksWestMat.map = coordRanksWestTex;
      coordRanksWestMat.needsUpdate = true;
      coordRanksEastMat.map = coordRanksEastTex;
      coordRanksEastMat.needsUpdate = true;

      oldMaps.forEach((t) => t.dispose());
      requestRender();
    };

    const setCameraPose = (preset: CameraPresetId, orient: PieceColor, immediate = false) => {
      const pose = getCameraPresetPose(preset, orient);
      if (immediate) {
        camera.position.set(...pose.position);
        controls.target.set(...pose.target);
        cameraAnim.active = false;
        controls.update();
        requestRender();
      } else {
        cameraAnim.goalPos.set(...pose.position);
        cameraAnim.goalTarget.set(...pose.target);
        cameraAnim.active = true;
        requestRender();
      }
    };

    sceneControllerRef.current = {
      syncPieces,
      syncHighlights,
      syncArrows,
      applyTheme,
      setCameraPose,
      requestRender,
    };

    // Initial board sync
    syncPieces(fen, null);

    // Pre-compile shaders only on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer interaction (distinguish orbit drag from square click using < 6px threshold)
    let pointerDownPos = { x: 0, y: 0 };
    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return; // User was orbiting camera

      const state = interactionRef.current;
      if (!state.interactive) return;

      const bounds = renderer.domElement.getBoundingClientRect();
      _scratchPointerNdc.x = ((e.clientX - bounds.left) / bounds.width) * 2 - 1;
      _scratchPointerNdc.y = -((e.clientY - bounds.top) / bounds.height) * 2 + 1;

      _scratchRaycaster.setFromCamera(_scratchPointerNdc, camera);
      const hits = _scratchRaycaster.intersectObjects(hitMeshes, false);
      if (hits.length === 0) {
        setSelectedSquare(null);
        return;
      }

      const sq = hits[0].object.userData.square as Square | undefined;
      if (!sq) return;

      // 1. Check easy castling (King -> Rook or Rook -> King or King -> target square)
      if (state.selectedSquare) {
        const castleResolved = resolveCastlingMove(state.fen, state.selectedSquare, sq);
        if (castleResolved) {
          setSelectedSquare(null);
          state.onMove?.(castleResolved.from, castleResolved.to);
          return;
        }
      }

      // 2. Check legal target square
      const c = new Chess(state.fen);
      const targetMeta = state.legalTargets.get(sq);
      if (state.selectedSquare && targetMeta) {
        const movingPiece = c.get(state.selectedSquare);
        if (
          movingPiece &&
          movingPiece.type === 'p' &&
          ((movingPiece.color === 'w' && sq[1] === '8') || (movingPiece.color === 'b' && sq[1] === '1'))
        ) {
          setPendingPromotion({ from: state.selectedSquare, to: sq, color: movingPiece.color });
          setSelectedSquare(null);
          return;
        }
        const fromSq = state.selectedSquare;
        setSelectedSquare(null);
        state.onMove?.(fromSq, sq);
        return;
      }

      // 3. Select controllable piece
      const clickedPiece = c.get(sq);
      const turnColor = c.turn();
      if (clickedPiece && (!state.playerColor || clickedPiece.color === state.playerColor) && clickedPiece.color === turnColor) {
        setSelectedSquare((prev) => (prev === sq ? null : sq));
      } else {
        setSelectedSquare(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    // ResizeObserver keeps WebGL canvas perfectly sized across inline / fullscreen transitions
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.round(entry.contentRect.width));
        const h = Math.max(240, Math.round(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    // Render first frame cleanly
    requestRender();

    return () => {
      disposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      pieceFactory.dispose();
      activeArrowGeoms.forEach((g) => g.dispose());
      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.textures.forEach((t) => t.dispose());
      frameSurface.map.dispose();
      frameSurface.roughnessMap.dispose();
      lightSurface.map.dispose();
      lightSurface.roughnessMap.dispose();
      darkSurface.map.dispose();
      darkSurface.roughnessMap.dispose();
      coordFilesSouthTex.dispose();
      coordFilesNorthTex.dispose();
      coordRanksWestTex.dispose();
      coordRanksEastTex.dispose();
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneControllerRef.current = null;
    };
    // Single mount lifecycle; reactive updates flow through imperative controller refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync FEN pieces
  useEffect(() => {
    sceneControllerRef.current?.syncPieces(fen, lastMove);
  }, [fen, lastMove]);

  // Sync highlights
  useEffect(() => {
    let checkSquare: Square | null = null;
    if (inCheck) {
      const pieces = extractPiecesFromFen(fen);
      const king = pieces.find((p) => p.type === 'k' && p.color === turn);
      if (king) checkSquare = king.square;
    }
    sceneControllerRef.current?.syncHighlights({
      selected: selectedSquare,
      last: lastMove,
      targets: legalTargets,
      castles: castleHighlightSquares,
      checkSquare,
    });
  }, [fen, inCheck, turn, selectedSquare, lastMove, legalTargets, castleHighlightSquares]);

  // Sync 3D coach arrows
  useEffect(() => {
    sceneControllerRef.current?.syncArrows(arrows);
  }, [arrows]);

  // Sync material finish preset
  useEffect(() => {
    sceneControllerRef.current?.applyTheme(BOARD_FINISHES[finishId]);
  }, [finishId]);

  // Sync camera orientation when flipped or preset changed
  useEffect(() => {
    sceneControllerRef.current?.setCameraPose(cameraPreset, orientation, false);
  }, [cameraPreset, orientation]);

  if (webglUnavailable) {
    return (
      <div className="space-y-2 w-full" data-testid="chessboard-webgl-fallback">
        <ChessBoard
          fen={fen}
          orientation={orientation}
          interactive={interactive}
          playerColor={playerColor}
          lastMove={lastMove}
          arrows={arrows}
          onMove={onMove}
          showQuickCastleBar={false}
          finishId={finishId}
          perspective25D={true}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#FEF7EC] border border-[#D97706]/25 text-[11px] text-[#92400E]">
          <span>Tu navegador tiene desactivado WebGL; mostrando el tablero en relieve compatible.</span>
          <div className="flex items-center gap-1">
            {(Object.keys(BOARD_FINISHES) as BoardFinishId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeFinish(id)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  finishId === id ? 'bg-[#1B4332] text-white' : 'bg-white/80 text-[#18201C] hover:bg-white'
                }`}
              >
                {BOARD_FINISHES[id].label.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const wrapperClass = isFullscreen
    ? 'fixed inset-0 z-50 w-screen h-screen bg-[#171F1B]'
    : 'relative w-full aspect-square rounded-2xl overflow-hidden border border-[#3B2618]/40 shadow-lg bg-[#171F1B]';

  return (
    <div className={wrapperClass} data-testid="chessboard-3d-wrapper">
      <div
        ref={mountRef}
        data-testid="chessboard-3d-canvas"
        aria-label="Tablero de ajedrez tridimensional interactivo"
        className="w-full h-full cursor-grab active:cursor-grabbing select-none"
      />

      {/* Minimal Top HUD in Fullscreen Estudio 3D */}
      {isFullscreen && (
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-3 px-3.5 py-2 rounded-xl bg-[#141B18]/92 border border-[#F5F2EB]/15 text-[#F5F2EB] shadow-md max-w-xl">
            <span className="text-xs font-semibold whitespace-nowrap">
              {turn === 'w' ? 'Turno: Blancas' : 'Turno: Negras'}
              {inCheck ? ' · ¡Jaque!' : ''}
            </span>
            {coachHeadline && (
              <>
                <span aria-hidden="true" className="text-[#F5F2EB]/30">|</span>
                <span className="text-xs text-[#D5DFD9] truncate">{coachHeadline}</span>
              </>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            {onRequestHint && (
              <button
                type="button"
                onClick={onRequestHint}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1B4332] hover:bg-[#143527] text-white text-xs font-semibold shadow-md transition-colors whitespace-nowrap"
              >
                <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                Consejo
              </button>
            )}
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141B18]/92 hover:bg-[#1F2924] border border-[#F5F2EB]/15 text-[#F5F2EB] text-xs font-semibold shadow-md transition-colors whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              Salir de Estudio 3D
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen toggle button when inline */}
      {!isFullscreen && (
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label="Abrir Estudio 3D a pantalla completa"
          title="Abrir Estudio 3D a pantalla completa"
          className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141B18]/90 hover:bg-[#1F2924] border border-[#F5F2EB]/15 text-[#F5F2EB] text-[11px] font-semibold transition-colors"
        >
          <Expand className="w-3.5 h-3.5" aria-hidden="true" />
          Estudio 3D
        </button>
      )}

      {/* Compact Collapsible Bottom Dock (solid rgba, NO backdrop-blur) */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[96%] flex flex-col items-center gap-1.5">
        {controlsCollapsed ? (
          <button
            type="button"
            onClick={() => setControlsCollapsed(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141B18]/92 hover:bg-[#1F2924] border border-[#F5F2EB]/15 text-[#F5F2EB] text-[11px] font-semibold shadow-md transition-colors"
          >
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            Controles 3D
          </button>
        ) : (
          <div
            data-testid="chessboard-3d-dock"
            className="flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#141B18]/92 border border-[#F5F2EB]/15 text-[#F5F2EB] shadow-md whitespace-nowrap"
          >
            {/* Camera Presets */}
            <div className="flex items-center gap-0.5 pr-1.5 border-r border-[#F5F2EB]/15">
              {(
                [
                  { id: 'juego', label: 'Juego' },
                  { id: 'aerea', label: 'Aérea' },
                  { id: 'lateral', label: 'Lateral' },
                ] as { id: CameraPresetId; label: string }[]
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCameraPreset(preset.id);
                    sceneControllerRef.current?.setCameraPose(preset.id, orientation, false);
                  }}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    cameraPreset === preset.id
                      ? 'bg-[#1B4332] text-white'
                      : 'text-[#D5DFD9] hover:bg-[#F5F2EB]/10'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                aria-label="Centrar cámara 3D"
                title="Centrar cámara"
                onClick={() => sceneControllerRef.current?.setCameraPose(cameraPreset, orientation, false)}
                className="p-1 rounded-md text-[#D5DFD9] hover:bg-[#F5F2EB]/10 transition-colors"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            {/* Finish Theme Swatches */}
            <div className="flex items-center gap-1 pr-1.5 border-r border-[#F5F2EB]/15">
              {(Object.keys(BOARD_FINISHES) as BoardFinishId[]).map((id) => {
                const theme = BOARD_FINISHES[id];
                const active = finishId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeFinish(id)}
                    title={theme.label}
                    aria-label={`Acabado ${theme.label}`}
                    className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active ? 'bg-[#F5F2EB]/20 text-white' : 'text-[#D5DFD9] hover:bg-[#F5F2EB]/10'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
                      style={{
                        background: `linear-gradient(135deg, ${theme.swatchLight} 50%, ${theme.swatchDark} 50%)`,
                      }}
                    />
                    <span className="hidden sm:inline">{theme.label.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setControlsCollapsed(true)}
              aria-label="Ocultar barra 3D"
              className="p-1 rounded-md text-[#D5DFD9] hover:bg-[#F5F2EB]/10 transition-colors"
            >
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Pawn Promotion Modal */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-30 bg-[#141B18]/75 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Elegir pieza de promoción"
        >
          <div className="bg-white rounded-xl border border-[#18201C]/15 p-4 shadow-xl flex flex-col items-center gap-3">
            <p className="text-sm font-semibold text-[#18201C]">Promocionar peón a:</p>
            <div className="flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  aria-label={`Promocionar a ${SPANISH_PIECE_LABEL[promo]}`}
                  onClick={() => {
                    const { from, to } = pendingPromotion;
                    setPendingPromotion(null);
                    onMove?.(from, to, promo);
                  }}
                  className="w-12 h-12 rounded-lg border border-[#18201C]/15 bg-[#F6F7F4] hover:bg-[#E7ECE5] p-1.5 transition-colors"
                >
                  <ChessPieceSvg type={promo} color={pendingPromotion.color} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
