import * as THREE from 'three';
import type { Color, PieceSymbol } from 'chess.js';
import type { BoardFinishTheme } from './boardHelpers';

export interface PieceFactoryBundle {
  createPieceMesh: (type: PieceSymbol, color: Color) => THREE.Group;
  updateThemeMaterials: (theme: BoardFinishTheme) => void;
  dispose: () => void;
}

function buildLatheGeometry(points: Array<[number, number]>, segments = 28): THREE.LatheGeometry {
  const vecs = points.map(([x, y]) => new THREE.Vector2(x, y));
  const geom = new THREE.LatheGeometry(vecs, segments);
  geom.computeVertexNormals();
  return geom;
}

function buildKnightHeadGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Classical Staunton stallion profile centered near X=0, rising from Y=0.22 to Y=0.92
  shape.moveTo(-0.18, 0.22);
  shape.bezierCurveTo(-0.22, 0.38, -0.21, 0.62, -0.1, 0.84);
  shape.lineTo(-0.08, 0.94); // rear ear base
  shape.lineTo(-0.02, 0.87); // forehead dip
  shape.bezierCurveTo(0.08, 0.86, 0.21, 0.78, 0.26, 0.64); // muzzle bridge
  shape.bezierCurveTo(0.28, 0.58, 0.22, 0.54, 0.14, 0.57); // jaw & mouth
  shape.bezierCurveTo(0.06, 0.55, 0.04, 0.45, 0.14, 0.34); // chest curve
  shape.lineTo(0.18, 0.22);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.17,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.026,
    bevelSegments: 4,
    curveSegments: 14,
  });
  geom.translate(0, 0, -0.085);
  // Rotate so knight faces forward (-Z for White, rotated 180 on Black later)
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function buildKnightManeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.19, 0.28);
  shape.bezierCurveTo(-0.26, 0.46, -0.25, 0.72, -0.12, 0.89);
  shape.lineTo(-0.08, 0.85);
  shape.bezierCurveTo(-0.16, 0.65, -0.17, 0.44, -0.13, 0.28);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -0.035);
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

export function createPieceFactory(
  initialTheme: BoardFinishTheme,
  contactShadowTexture: THREE.CanvasTexture
): PieceFactoryBundle {
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };

  // Shared materials (3 distinct roughness tiers >= 0.25 delta)
  const feltMat = new THREE.MeshStandardMaterial({
    color: initialTheme.feltColor,
    roughness: 0.94,
    metalness: 0.0,
  });

  const whiteBodyMat = new THREE.MeshPhysicalMaterial({
    color: initialTheme.whitePieceBase,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.38,
    clearcoatRoughness: 0.28,
  });

  const blackBodyMat = new THREE.MeshPhysicalMaterial({
    color: initialTheme.blackPieceBase,
    roughness: 0.38,
    metalness: 0.04,
    clearcoat: 0.34,
    clearcoatRoughness: 0.32,
  });

  const brassAccentMat = new THREE.MeshStandardMaterial({
    color: initialTheme.brassAccent,
    roughness: 0.22,
    metalness: 0.82,
  });

  const contactMat = new THREE.MeshBasicMaterial({
    map: contactShadowTexture,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  // Shared grounding geometries
  const contactDiscGeom = track(new THREE.PlaneGeometry(0.84, 0.84));
  contactDiscGeom.rotateX(-Math.PI / 2);

  const feltPadGeom = track(new THREE.CylinderGeometry(0.325, 0.33, 0.03, 28));
  const smallFeltPadGeom = track(new THREE.CylinderGeometry(0.275, 0.28, 0.028, 24));
  const collarTorusGeom = track(new THREE.TorusGeometry(0.23, 0.022, 10, 28));
  collarTorusGeom.rotateX(Math.PI / 2);

  const wideCollarTorusGeom = track(new THREE.TorusGeometry(0.285, 0.024, 10, 28));
  wideCollarTorusGeom.rotateX(Math.PI / 2);

  // Pawn parts
  const pawnBodyGeom = track(
    buildLatheGeometry([
      [0.0, 0.028],
      [0.27, 0.028],
      [0.275, 0.075],
      [0.22, 0.135],
      [0.155, 0.18],
      [0.12, 0.34],
      [0.088, 0.48],
      [0.155, 0.525],
      [0.155, 0.555],
      [0.085, 0.58],
      [0.0, 0.585],
    ])
  );
  const pawnHeadGeom = track(new THREE.SphereGeometry(0.142, 24, 18));

  // Rook parts
  const rookBodyGeom = track(
    buildLatheGeometry([
      [0.0, 0.03],
      [0.315, 0.03],
      [0.32, 0.085],
      [0.255, 0.15],
      [0.215, 0.22],
      [0.185, 0.64],
      [0.245, 0.72],
      [0.265, 0.77],
      [0.265, 0.84],
      [0.185, 0.84],
      [0.185, 0.78],
      [0.0, 0.78],
    ])
  );
  const rookMerlonGeom = track(new THREE.BoxGeometry(0.105, 0.11, 0.085));
  const rookInnerPlateGeom = track(new THREE.CylinderGeometry(0.18, 0.18, 0.03, 20));

  // Knight parts
  const knightBaseGeom = track(
    buildLatheGeometry([
      [0.0, 0.03],
      [0.315, 0.03],
      [0.32, 0.088],
      [0.25, 0.155],
      [0.235, 0.215],
      [0.0, 0.225],
    ])
  );
  const knightHeadGeom = track(buildKnightHeadGeometry());
  const knightManeGeom = track(buildKnightManeGeometry());
  const knightEarGeom = track(new THREE.ConeGeometry(0.034, 0.1, 8));
  const knightNoseBridgeGeom = track(new THREE.BoxGeometry(0.075, 0.055, 0.12));

  // Bishop parts
  const bishopBodyGeom = track(
    buildLatheGeometry([
      [0.0, 0.03],
      [0.305, 0.03],
      [0.31, 0.085],
      [0.24, 0.15],
      [0.165, 0.22],
      [0.115, 0.48],
      [0.18, 0.56],
      [0.18, 0.6],
      [0.11, 0.63],
      [0.17, 0.76],
      [0.14, 0.91],
      [0.06, 1.0],
      [0.0, 1.02],
    ])
  );
  const bishopMitreBeltGeom = track(new THREE.TorusGeometry(0.175, 0.018, 10, 24));
  bishopMitreBeltGeom.rotateX(Math.PI / 2);
  const bishopNotchGeom = track(new THREE.BoxGeometry(0.045, 0.16, 0.26));
  const bishopFinialGeom = track(new THREE.SphereGeometry(0.052, 16, 12));

  // Queen parts
  const queenBodyGeom = track(
    buildLatheGeometry([
      [0.0, 0.03],
      [0.335, 0.03],
      [0.34, 0.092],
      [0.27, 0.165],
      [0.19, 0.23],
      [0.135, 0.58],
      [0.11, 0.78],
      [0.21, 0.87],
      [0.24, 1.02],
      [0.16, 1.02],
      [0.11, 0.96],
      [0.0, 0.97],
    ])
  );
  const queenDomeGeom = track(new THREE.SphereGeometry(0.14, 20, 14));
  const queenSpikeGeom = track(new THREE.ConeGeometry(0.032, 0.125, 10));
  const queenOrbGeom = track(new THREE.SphereGeometry(0.052, 16, 12));

  // King parts
  const kingBodyGeom = track(
    buildLatheGeometry([
      [0.0, 0.03],
      [0.345, 0.03],
      [0.35, 0.095],
      [0.28, 0.17],
      [0.2, 0.24],
      [0.145, 0.62],
      [0.125, 0.85],
      [0.225, 0.94],
      [0.245, 1.1],
      [0.14, 1.12],
      [0.0, 1.13],
    ])
  );
  const kingCrossVertGeom = track(new THREE.BoxGeometry(0.068, 0.24, 0.068));
  const kingCrossHorizGeom = track(new THREE.BoxGeometry(0.19, 0.066, 0.068));
  const kingCrossBossGeom = track(new THREE.CylinderGeometry(0.045, 0.045, 0.075, 14));
  kingCrossBossGeom.rotateX(Math.PI / 2);

  const addGroundedParts = (group: THREE.Group, wide: boolean) => {
    const shadowPlane = new THREE.Mesh(contactDiscGeom, contactMat);
    shadowPlane.position.y = 0.003;
    shadowPlane.renderOrder = 1;
    group.add(shadowPlane);

    const felt = new THREE.Mesh(wide ? feltPadGeom : smallFeltPadGeom, feltMat);
    felt.position.y = wide ? 0.015 : 0.014;
    group.add(felt);
  };

  const createPieceMesh = (type: PieceSymbol, color: Color): THREE.Group => {
    const group = new THREE.Group();
    const bodyMat = color === 'w' ? whiteBodyMat : blackBodyMat;
    const facingY = color === 'w' ? 0 : Math.PI;

    addGroundedParts(group, type !== 'p');

    const enableShadow = (mesh: THREE.Mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    };

    switch (type) {
      case 'p': {
        const body = new THREE.Mesh(pawnBodyGeom, bodyMat);
        enableShadow(body);
        group.add(body);

        const collar = new THREE.Mesh(collarTorusGeom, brassAccentMat);
        collar.position.y = 0.125;
        collar.scale.setScalar(0.95);
        group.add(collar);

        const neckCollar = new THREE.Mesh(collarTorusGeom, brassAccentMat);
        neckCollar.position.y = 0.54;
        neckCollar.scale.setScalar(0.66);
        group.add(neckCollar);

        const head = new THREE.Mesh(pawnHeadGeom, bodyMat);
        head.position.y = 0.71;
        enableShadow(head);
        group.add(head);
        break;
      }

      case 'r': {
        const body = new THREE.Mesh(rookBodyGeom, bodyMat);
        enableShadow(body);
        group.add(body);

        const collar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        collar.position.y = 0.135;
        collar.scale.setScalar(0.96);
        group.add(collar);

        const galleryBand = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        galleryBand.position.y = 0.73;
        galleryBand.scale.setScalar(0.9);
        group.add(galleryBand);

        const plate = new THREE.Mesh(rookInnerPlateGeom, bodyMat);
        plate.position.y = 0.79;
        group.add(plate);

        // 6 sculpted turret merlons around parapet
        for (let i = 0; i < 6; i += 1) {
          const angle = (i / 6) * Math.PI * 2;
          const merlon = new THREE.Mesh(rookMerlonGeom, bodyMat);
          merlon.position.set(Math.sin(angle) * 0.22, 0.89, Math.cos(angle) * 0.22);
          merlon.rotation.y = angle;
          enableShadow(merlon);
          group.add(merlon);
        }
        break;
      }

      case 'n': {
        const base = new THREE.Mesh(knightBaseGeom, bodyMat);
        enableShadow(base);
        group.add(base);

        const collar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        collar.position.y = 0.145;
        collar.scale.setScalar(0.96);
        group.add(collar);

        const headCluster = new THREE.Group();
        headCluster.rotation.y = facingY;

        const head = new THREE.Mesh(knightHeadGeom, bodyMat);
        enableShadow(head);
        headCluster.add(head);

        const mane = new THREE.Mesh(knightManeGeom, brassAccentMat);
        enableShadow(mane);
        headCluster.add(mane);

        const nose = new THREE.Mesh(knightNoseBridgeGeom, bodyMat);
        nose.position.set(0, 0.67, -0.17);
        nose.rotation.x = 0.35;
        enableShadow(nose);
        headCluster.add(nose);

        const leftEar = new THREE.Mesh(knightEarGeom, bodyMat);
        leftEar.position.set(-0.065, 0.94, 0.055);
        leftEar.rotation.z = 0.2;
        headCluster.add(leftEar);

        const rightEar = new THREE.Mesh(knightEarGeom, bodyMat);
        rightEar.position.set(0.065, 0.94, 0.055);
        rightEar.rotation.z = -0.2;
        headCluster.add(rightEar);

        group.add(headCluster);
        break;
      }

      case 'b': {
        const body = new THREE.Mesh(bishopBodyGeom, bodyMat);
        enableShadow(body);
        group.add(body);

        const baseCollar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        baseCollar.position.y = 0.14;
        baseCollar.scale.setScalar(0.92);
        group.add(baseCollar);

        const waistCollar = new THREE.Mesh(bishopMitreBeltGeom, brassAccentMat);
        waistCollar.position.y = 0.58;
        group.add(waistCollar);

        const mitreCleft = new THREE.Mesh(bishopNotchGeom, brassAccentMat);
        mitreCleft.position.set(0.05, 0.86, 0);
        mitreCleft.rotation.z = -0.58;
        mitreCleft.rotation.y = facingY;
        group.add(mitreCleft);

        const finial = new THREE.Mesh(bishopFinialGeom, brassAccentMat);
        finial.position.y = 1.055;
        enableShadow(finial);
        group.add(finial);
        break;
      }

      case 'q': {
        const body = new THREE.Mesh(queenBodyGeom, bodyMat);
        enableShadow(body);
        group.add(body);

        const baseCollar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        baseCollar.position.y = 0.15;
        baseCollar.scale.setScalar(1.0);
        group.add(baseCollar);

        const upperCollar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        upperCollar.position.y = 0.86;
        upperCollar.scale.setScalar(0.76);
        group.add(upperCollar);

        const dome = new THREE.Mesh(queenDomeGeom, bodyMat);
        dome.position.y = 1.0;
        dome.scale.set(1, 0.72, 1);
        enableShadow(dome);
        group.add(dome);

        // 8 coronet points
        for (let i = 0; i < 8; i += 1) {
          const angle = (i / 8) * Math.PI * 2;
          const spike = new THREE.Mesh(queenSpikeGeom, brassAccentMat);
          spike.position.set(Math.sin(angle) * 0.2, 1.08, Math.cos(angle) * 0.2);
          spike.rotation.z = -Math.sin(angle) * 0.22;
          spike.rotation.x = Math.cos(angle) * 0.22;
          enableShadow(spike);
          group.add(spike);
        }

        const orb = new THREE.Mesh(queenOrbGeom, brassAccentMat);
        orb.position.y = 1.15;
        enableShadow(orb);
        group.add(orb);
        break;
      }

      case 'k': {
        const body = new THREE.Mesh(kingBodyGeom, bodyMat);
        enableShadow(body);
        group.add(body);

        const baseCollar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        baseCollar.position.y = 0.155;
        baseCollar.scale.setScalar(1.03);
        group.add(baseCollar);

        const crownCollar = new THREE.Mesh(wideCollarTorusGeom, brassAccentMat);
        crownCollar.position.y = 0.935;
        crownCollar.scale.setScalar(0.82);
        group.add(crownCollar);

        const crossVert = new THREE.Mesh(kingCrossVertGeom, brassAccentMat);
        crossVert.position.y = 1.24;
        enableShadow(crossVert);
        group.add(crossVert);

        const crossHoriz = new THREE.Mesh(kingCrossHorizGeom, brassAccentMat);
        crossHoriz.position.y = 1.275;
        enableShadow(crossHoriz);
        group.add(crossHoriz);

        const crossBoss = new THREE.Mesh(kingCrossBossGeom, bodyMat);
        crossBoss.position.y = 1.275;
        group.add(crossBoss);
        break;
      }
    }

    return group;
  };

  const updateThemeMaterials = (theme: BoardFinishTheme) => {
    feltMat.color.set(theme.feltColor);
    whiteBodyMat.color.set(theme.whitePieceBase);
    blackBodyMat.color.set(theme.blackPieceBase);
    brassAccentMat.color.set(theme.brassAccent);
  };

  const dispose = () => {
    geometriesToDispose.forEach((g) => g.dispose());
    feltMat.dispose();
    whiteBodyMat.dispose();
    blackBodyMat.dispose();
    brassAccentMat.dispose();
    contactMat.dispose();
  };

  return { createPieceMesh, updateThemeMaterials, dispose };
}
