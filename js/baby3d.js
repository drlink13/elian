// ==========================================================================
// baby3d.js — Modelo 3D real interactivo (Three.js WebGL) de Elian que crece
// Paleta exacta: #1A3D5A · #3A7CA5 · #B7DFF2 · #BFA57A · #FFF7EA
// Textura tejida procedural, 5 etapas de crecimiento, órbita 360° con inercia
// y ResizeObserver (cero deformación en iPhone/Android/Escritorio)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  const PALETTE = {
    navy: 0x1a3d5a,
    cerulean: 0x3a7ca5,
    sky: 0xb7dff2,
    skySoft: 0xd9eef9,
    sand: 0xbfa57a,
    sandLight: 0xe6d6bc,
    cream: 0xfff7ea,
    skin: 0xffd5bc,
    skinWarm: 0xf7bfa0,
    cheek: 0xf599ad,
    hair: 0x4b3121,
    eye: 0x182638,
    lip: 0xc96b7c,
    gold: 0xd4b277,
  };

  function getGrowthStage(ageDays) {
    const d = Math.max(0, Number(ageDays) || 0);
    if (d <= 28) {
      return {
        index: 0,
        id: 'newborn',
        name: 'Recién nacido',
        subtitle: 'Arrullado en mantita tejida · Gira 360° con el dedo',
        scale: 0.9 + (d / 28) * 0.06,
        swaddled: true,
        sitting: false,
        standing: false,
        onPillow: false,
        clapping: false,
        hairLevel: 0,
        headRatio: 1.04,
      };
    }
    if (d <= 90) {
      const t = (d - 28) / 62;
      return {
        index: 1,
        id: 'infant_early',
        name: 'Lactante pequeño',
        subtitle: 'Enterito tejido y pataditas · Gira 360°',
        scale: 0.94 + t * 0.06,
        swaddled: false,
        sitting: false,
        standing: false,
        onPillow: false,
        clapping: false,
        hairLevel: 1,
        headRatio: 1.0,
      };
    }
    if (d <= 180) {
      const t = (d - 90) / 90;
      return {
        index: 2,
        id: 'explorer',
        name: 'Explorador (3–6 m)',
        subtitle: 'Sobre su cojín tejido explorando estrellas',
        scale: 0.98 + t * 0.06,
        swaddled: false,
        sitting: true,
        standing: false,
        onPillow: true,
        clapping: false,
        hairLevel: 2,
        headRatio: 0.96,
      };
    }
    if (d <= 270) {
      const t = (d - 180) / 90;
      return {
        index: 3,
        id: 'sitter',
        name: 'Se sienta solito (6–9 m)',
        subtitle: 'Aplaude feliz y descubre el mundo',
        scale: 1.02 + t * 0.06,
        swaddled: false,
        sitting: true,
        standing: false,
        onPillow: false,
        clapping: true,
        hairLevel: 3,
        headRatio: 0.93,
      };
    }
    const t = Math.min(1, (d - 270) / 180);
    return {
      index: 4,
      id: 'toddler',
      name: 'Primeros pasos (9–15 m)',
      subtitle: 'De pie con botitas crema · Gira 360°',
      scale: 1.05 + t * 0.08,
      swaddled: false,
      sitting: false,
      standing: true,
      onPillow: false,
      clapping: false,
      hairLevel: 4,
      headRatio: 0.89,
    };
  }

  // Referencia OMS para niños (0–12 meses)
  function getWhoReferenceBoys(ageDays) {
    const d = Math.max(0, Math.min(365, Number(ageDays) || 0));
    const table = [
      { day: 0, wMin: 2.8, wMax: 3.9, hMin: 47.8, hMax: 51.8, cMin: 33.1, cMax: 35.8 },
      { day: 14, wMin: 3.1, wMax: 4.3, hMin: 49.5, hMax: 53.5, cMin: 34.2, cMax: 36.8 },
      { day: 30, wMin: 3.8, wMax: 5.1, hMin: 52.6, hMax: 56.7, cMin: 36.0, cMax: 38.5 },
      { day: 60, wMin: 4.9, wMax: 6.3, hMin: 56.4, hMax: 60.4, cMin: 37.9, cMax: 40.3 },
      { day: 90, wMin: 5.6, wMax: 7.2, hMin: 59.4, hMax: 63.5, cMin: 39.3, cMax: 41.8 },
      { day: 120, wMin: 6.2, wMax: 7.9, hMin: 61.8, hMax: 66.0, cMin: 40.4, cMax: 42.9 },
      { day: 180, wMin: 7.1, wMax: 8.9, hMin: 65.5, hMax: 69.8, cMin: 42.1, cMax: 44.6 },
      { day: 270, wMin: 8.0, wMax: 10.0, hMin: 69.7, hMax: 74.2, cMin: 43.7, cMax: 46.3 },
      { day: 365, wMin: 8.6, wMax: 10.8, hMin: 73.4, hMax: 78.1, cMin: 44.8, cMax: 47.4 },
    ];
    let lo = table[0];
    let hi = table[table.length - 1];
    for (let i = 0; i < table.length - 1; i++) {
      if (d >= table[i].day && d <= table[i + 1].day) {
        lo = table[i];
        hi = table[i + 1];
        break;
      }
    }
    const span = Math.max(1, hi.day - lo.day);
    const f = (d - lo.day) / span;
    const lerp = (a, b) => Number((a + (b - a) * f).toFixed(1));
    return {
      weight: [lerp(lo.wMin, hi.wMin), lerp(lo.wMax, hi.wMax)],
      height: [lerp(lo.hMin, hi.hMin), lerp(lo.hMax, hi.hMax)],
      head: [lerp(lo.cMin, hi.cMin), lerp(lo.cMax, hi.cMax)],
    };
  }

  // ==========================================================================
  // Utilidades procedurales: textura tejida de lana + estrella 5 puntas + luna
  // ==========================================================================
  function createKnitTextures(THREE, baseHex, darkHex, starHex) {
    const size = 256;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const ctx = colorCanvas.getContext('2d');

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    // Patrón tejido punto jersey (V suave)
    const stepX = 16;
    const stepY = 14;
    ctx.strokeStyle = darkHex;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let y = 0; y < size + stepY; y += stepY) {
      for (let x = 0; x < size + stepX; x += stepX) {
        ctx.beginPath();
        ctx.moveTo(x + 3, y + 2);
        ctx.lineTo(x + stepX * 0.5, y + stepY - 3);
        ctx.lineTo(x + stepX - 3, y + 2);
        ctx.stroke();
      }
    }

    // Estrellitas bordadas sutiles si se especifica starHex
    if (starHex) {
      ctx.fillStyle = starHex;
      const pts = [
        [44, 54],
        [168, 42],
        [108, 134],
        [212, 166],
        [52, 206],
      ];
      for (const [sx, sy] of pts) {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? 8 : 3.5;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const px = sx + Math.cos(a) * r;
          const py = sy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bctx = bumpCanvas.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    bctx.strokeStyle = '#d8d8d8';
    bctx.lineWidth = 3;
    for (let y = 0; y < size + stepY; y += stepY) {
      for (let x = 0; x < size + stepX; x += stepX) {
        bctx.beginPath();
        bctx.moveTo(x + 3, y + 2);
        bctx.lineTo(x + stepX * 0.5, y + stepY - 3);
        bctx.lineTo(x + stepX - 3, y + 2);
        bctx.stroke();
      }
    }

    const map = new THREE.CanvasTexture(colorCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2.5, 2.5);
    map.colorSpace = THREE.SRGBColorSpace;

    const bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(2.5, 2.5);

    return { map, bumpMap };
  }

  function createFivePointStarGeometry(THREE, outerR = 0.11, innerR = 0.052, depth = 0.04) {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 3,
    });
    geo.center();
    return geo;
  }

  function createCrescentMoonGeometry(THREE) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.22, -Math.PI * 0.42, Math.PI * 0.42, false);
    shape.absarc(0.11, 0, 0.19, Math.PI * 0.34, -Math.PI * 0.34, true);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.018,
      bevelSegments: 4,
    });
    geo.center();
    return geo;
  }

  function createSoftShadowTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    g.addColorStop(0, 'rgba(26, 61, 90, 0.26)');
    g.addColorStop(0.55, 'rgba(26, 61, 90, 0.1)');
    g.addColorStop(1, 'rgba(26, 61, 90, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  // ==========================================================================
  // Construcción del Bebé 3D esculpido (Estilo Vinyl / Clay Pixar-Cute)
  // ==========================================================================
  function buildBabySceneModel(THREE, stage, texCache) {
    const root = new THREE.Group();

    // Materiales suaves estilo arcilla / juguete de diseño
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: PALETTE.skin,
      roughness: 0.52,
      metalness: 0.0,
      clearcoat: 0.08,
      clearcoatRoughness: 0.6,
    });
    const cheekMat = new THREE.MeshStandardMaterial({
      color: PALETTE.cheek,
      roughness: 0.78,
      transparent: true,
      opacity: 0.56,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: PALETTE.hair,
      roughness: 0.58,
      metalness: 0.04,
    });
    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: PALETTE.eye,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
    });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const lipMat = new THREE.MeshStandardMaterial({ color: PALETTE.lip, roughness: 0.55 });
    const creamMat = new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.72 });
    const sandMat = new THREE.MeshStandardMaterial({
      color: PALETTE.sand,
      map: texCache.sandKnit.map,
      bumpMap: texCache.sandKnit.bumpMap,
      bumpScale: 0.018,
      roughness: 0.85,
    });
    const skySwaddleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texCache.skyKnit.map,
      bumpMap: texCache.skyKnit.bumpMap,
      bumpScale: 0.022,
      roughness: 0.84,
    });
    const ceruleanKnitMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texCache.ceruleanKnit.map,
      bumpMap: texCache.ceruleanKnit.bumpMap,
      bumpScale: 0.02,
      roughness: 0.82,
    });
    const navyKnitMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texCache.navyKnit.map,
      bumpMap: texCache.navyKnit.bumpMap,
      bumpScale: 0.02,
      roughness: 0.82,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: PALETTE.gold,
      emissive: 0x8f6b32,
      emissiveIntensity: 0.16,
      roughness: 0.34,
      metalness: 0.38,
    });
    const skyStarMat = new THREE.MeshStandardMaterial({
      color: PALETTE.sky,
      emissive: PALETTE.cerulean,
      emissiveIntensity: 0.14,
      roughness: 0.38,
      metalness: 0.15,
    });

    // ---- PEDESTAL NUBE + SOMBRA SUAVE EN EL PISO ----
    const cloudBase = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.75 });
    const cloudPuffs = [
      [0, 0, 0, 0.92, 0.24, 0.92],
      [-0.58, -0.02, 0.22, 0.5, 0.2, 0.5],
      [0.58, -0.02, 0.18, 0.52, 0.2, 0.52],
      [0.12, -0.03, -0.52, 0.56, 0.2, 0.54],
      [-0.28, -0.03, -0.45, 0.48, 0.19, 0.48],
      [0.34, -0.02, 0.48, 0.46, 0.19, 0.46],
      [-0.36, -0.02, 0.46, 0.44, 0.18, 0.44],
    ];
    for (const [x, y, z, sx, sy, sz] of cloudPuffs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), cloudMat);
      puff.scale.set(sx, sy, sz);
      puff.position.set(x, y, z);
      cloudBase.add(puff);
    }
    cloudBase.position.y = -1.16;
    root.add(cloudBase);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 1.75),
      new THREE.MeshBasicMaterial({ map: texCache.shadow, transparent: true, depthWrite: false })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.92;
    root.add(shadowPlane);

    // ---- GRUPO PRINCIPAL DEL BEBÉ ----
    const baby = new THREE.Group();
    baby.scale.setScalar(stage.scale);
    root.add(baby);

    const parts = {
      baby,
      headGroup: new THREE.Group(),
      torsoGroup: new THREE.Group(),
      leftArm: new THREE.Group(),
      rightArm: new THREE.Group(),
      leftLeg: new THREE.Group(),
      rightLeg: new THREE.Group(),
      eyes: [],
      floaters: [],
      stage,
    };

    // ======================== CABEZA ESCULPIDA ========================
    const hr = 0.56 * stage.headRatio;

    // Cráneo principal suave + mofletitos inferiores redondeados (forma real de bebé)
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(hr, 36, 32), skinMat);
    cranium.scale.set(1.03, 0.99, 0.98);
    parts.headGroup.add(cranium);

    // Volumen sutil de mejillas inferiores para cara tierna
    [-1, 1].forEach((side) => {
      const plump = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.42, 20, 18), skinMat);
      plump.position.set(side * hr * 0.34, -hr * 0.24, hr * 0.52);
      plump.scale.set(1.05, 0.88, 0.85);
      parts.headGroup.add(plump);
    });

    // Orejitas con relieve interior
    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.21, 18, 16), skinMat);
      ear.scale.set(0.7, 1.05, 0.72);
      ear.position.set(side * hr * 0.98, -hr * 0.05, -0.02);
      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.11, 12, 12), cheekMat);
      innerEar.scale.set(0.55, 0.85, 0.5);
      innerEar.position.set(side * hr * 0.96, -hr * 0.05, 0.03);
      parts.headGroup.add(ear, innerEar);
    });

    // Rubor rosado en mejillas
    [-1, 1].forEach((side) => {
      const blush = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.18, 16, 14), cheekMat);
      blush.scale.set(1.25, 0.72, 0.32);
      blush.position.set(side * hr * 0.52, -hr * 0.16, hr * 0.84);
      blush.rotation.y = side * 0.38;
      parts.headGroup.add(blush);
    });

    // Cejitas arqueadas tiernas
    [-1, 1].forEach((side) => {
      const brow = new THREE.Mesh(
        new THREE.TorusGeometry(hr * 0.13, hr * 0.024, 8, 16, Math.PI * 0.72),
        hairMat
      );
      brow.position.set(side * hr * 0.34, hr * 0.24, hr * 0.88);
      brow.rotation.z = Math.PI * 0.14 - side * 0.14;
      brow.rotation.y = side * 0.24;
      parts.headGroup.add(brow);
    });

    // Ojos expresivos (Recién nacido: ojitos cerrados durmiendo en paz; Mayor: ojos brillantes con doble brillo)
    if (stage.swaddled) {
      [-1, 1].forEach((side) => {
        const closedLid = new THREE.Mesh(
          new THREE.TorusGeometry(hr * 0.135, hr * 0.025, 10, 20, Math.PI * 0.85),
          eyeMat
        );
        closedLid.position.set(side * hr * 0.34, hr * 0.03, hr * 0.93);
        closedLid.rotation.z = Math.PI + Math.PI * 0.075;
        closedLid.rotation.y = side * 0.24;
        parts.headGroup.add(closedLid);
      });
    } else {
      [-1, 1].forEach((side) => {
        const eyeWrap = new THREE.Group();
        eyeWrap.position.set(side * hr * 0.34, hr * 0.06, hr * 0.9);
        eyeWrap.rotation.y = side * 0.22;

        const sclera = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.145, 20, 18), whiteMat);
        sclera.scale.set(1, 1.04, 0.65);

        const iris = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.115, 20, 18), eyeMat);
        iris.scale.set(1, 1.05, 0.72);
        iris.position.set(0, 0, hr * 0.035);

        const shineBig = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.038, 12, 12), whiteMat);
        shineBig.position.set(hr * 0.038, hr * 0.045, hr * 0.105);

        const shineSmall = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.019, 10, 10), whiteMat);
        shineSmall.position.set(-hr * 0.035, -hr * 0.032, hr * 0.102);

        eyeWrap.add(sclera, iris, shineBig, shineSmall);
        parts.headGroup.add(eyeWrap);
        parts.eyes.push(eyeWrap);
      });
    }

    // Naricita respingona pequeña
    const nose = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.078, 16, 14), skinMat);
    nose.scale.set(1.15, 0.85, 0.95);
    nose.position.set(0, -hr * 0.05, hr * 0.97);
    parts.headGroup.add(nose);

    // Sonrisita dulce (y dientecito diminuto en etapa 3+)
    const smile = new THREE.Mesh(
      new THREE.TorusGeometry(hr * 0.14, hr * 0.022, 10, 20, Math.PI * 0.82),
      lipMat
    );
    smile.position.set(0, -hr * 0.18, hr * 0.91);
    smile.rotation.z = Math.PI + Math.PI * 0.09;
    parts.headGroup.add(smile);

    if (stage.index >= 3) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(hr * 0.07, hr * 0.055, hr * 0.03), whiteMat);
      tooth.position.set(0, -hr * 0.25, hr * 0.91);
      parts.headGroup.add(tooth);
    }

    // Cabello 3D esculpido (crece de mechoncito suave en RN a cabellera esponjosa en 12m)
    const hairGroup = new THREE.Group();
    const lockSpecs =
      stage.hairLevel === 0
        ? [
            [0, hr * 0.95, 0.12, 0.16, 0.1, 0.13, 0.2],
            [0.13, hr * 0.91, 0.08, 0.12, 0.08, 0.11, -0.35],
            [-0.12, hr * 0.92, 0.06, 0.11, 0.08, 0.1, 0.3],
          ]
        : [
            [0, hr * 0.96, 0.14, 0.22, 0.13, 0.18, 0.18],
            [0.2, hr * 0.88, 0.12, 0.18, 0.12, 0.16, -0.35],
            [-0.2, hr * 0.88, 0.12, 0.18, 0.12, 0.16, 0.35],
            [0.34, hr * 0.72, 0.02, 0.16, 0.13, 0.16, -0.5],
            [-0.34, hr * 0.72, 0.02, 0.16, 0.13, 0.16, 0.5],
          ];

    for (const [x, y, z, sx, sy, sz, rz] of lockSpecs) {
      const lock = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 14), hairMat);
      lock.scale.set(sx, sy, sz);
      lock.position.set(x, y, z);
      lock.rotation.z = rz;
      hairGroup.add(lock);
    }

    if (stage.hairLevel >= 1) {
      const hairCap = new THREE.Mesh(
        new THREE.SphereGeometry(hr * 1.015, 28, 22, 0, Math.PI * 2, 0, Math.PI * (0.44 + stage.hairLevel * 0.035)),
        hairMat
      );
      hairCap.position.set(0, 0.03, -0.04);
      hairCap.rotation.x = -0.22;
      hairGroup.add(hairCap);
    }
    parts.headGroup.add(hairGroup);

    // ======================== CUERPO POR ETAPA ========================
    if (stage.swaddled) {
      // Etapa 0 (Recién nacido 4 días): Arrullo tejido celeste #B7DFF2 con pliegues cruzados y estrellitas #BFA57A
      const cocoon = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.58, 20, 32), skySwaddleMat);
      cocoon.scale.set(1.04, 1.0, 0.9);
      parts.torsoGroup.add(cocoon);

      // Pliegues cruzados del arrullo (efecto mantita envuelta real)
      const foldLeft = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.078, 14, 32, Math.PI * 1.15), skySwaddleMat);
      foldLeft.position.set(-0.04, 0.22, 0.04);
      foldLeft.rotation.set(Math.PI / 2 - 0.35, 0.25, -0.35);
      parts.torsoGroup.add(foldLeft);

      const foldRight = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.072, 14, 32, Math.PI * 1.15), skySwaddleMat);
      foldRight.position.set(0.04, 0.06, 0.06);
      foldRight.rotation.set(Math.PI / 2 - 0.28, -0.25, 0.42);
      parts.torsoGroup.add(foldRight);

      // Borde crema mullido en el cuello
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.075, 14, 28), creamMat);
      collar.rotation.x = Math.PI / 2 - 0.14;
      collar.position.set(0, 0.45, 0.05);
      parts.torsoGroup.add(collar);

      // Estrellita dorada en el pecho del arrullo
      const chestStar = new THREE.Mesh(createFivePointStarGeometry(THREE, 0.09, 0.042, 0.025), goldMat);
      chestStar.position.set(0.08, 0.18, 0.45);
      chestStar.rotation.z = -0.18;
      parts.torsoGroup.add(chestStar);

      parts.torsoGroup.position.set(0, -0.35, 0);
      parts.headGroup.position.set(0, 0.52, 0.04);
      baby.add(parts.torsoGroup, parts.headGroup);
    } else {
      // Etapas 1–4: Cuerpo completo articulado con ropa de la paleta (#3A7CA5, #B7DFF2, #BFA57A, #1A3D5A)
      const outfitMat =
        stage.index === 4
          ? navyKnitMat
          : stage.index === 2
          ? skySwaddleMat
          : ceruleanKnitMat;
      const pantsMat = stage.index >= 3 ? sandMat : outfitMat;

      const torsoLen = stage.standing ? 0.56 : 0.48;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.37, torsoLen, 20, 32), outfitMat);
      torso.scale.set(1.04, 1.0, 0.92);
      parts.torsoGroup.add(torso);

      // Cuellito crema
      const neckTrim = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.055, 12, 24), creamMat);
      neckTrim.rotation.x = Math.PI / 2;
      neckTrim.position.set(0, torsoLen * 0.5 + 0.22, 0.02);
      parts.torsoGroup.add(neckTrim);

      // Detalle frontal según etapa (botones arena en lactante, bolsillo jardinera en 3-6m, franja celeste en 12m)
      if (stage.index === 1) {
        for (let b = 0; b < 3; b++) {
          const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 14), goldMat);
          btn.rotation.x = Math.PI / 2;
          btn.position.set(0, 0.18 - b * 0.16, 0.36);
          parts.torsoGroup.add(btn);
        }
      } else if (stage.index === 2) {
        const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.06), skySwaddleMat);
        pocket.position.set(0, 0.04, 0.34);
        parts.torsoGroup.add(pocket);
      } else if (stage.index === 4) {
        const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.045, 12, 28), skySwaddleMat);
        stripe.rotation.x = Math.PI / 2;
        stripe.position.set(0, 0.08, 0);
        parts.torsoGroup.add(stripe);
      }

      // Cojín tejido arena para etapa Explorador (3-6m)
      if (stage.onPillow) {
        const pillow = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.24, 32), sandMat);
        pillow.position.set(0, -0.58, 0.04);
        parts.torsoGroup.add(pillow);
      }

      // Brazos articulados con manitos regordetas
      [-1, 1].forEach((side) => {
        const armGrp = side < 0 ? parts.leftArm : parts.rightArm;
        const sleeveMat = stage.index === 2 ? creamMat : stage.index === 4 ? skySwaddleMat : outfitMat;
        const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.24, 12, 18), sleeveMat);
        sleeve.position.set(0, -0.15, 0);
        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.028, 10, 18), creamMat);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.set(0, -0.28, 0);
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), skinMat);
        hand.position.set(0, -0.35, 0.02);

        armGrp.add(sleeve, cuff, hand);
        armGrp.position.set(side * 0.42, 0.22, 0.04);
        armGrp.rotation.z = side * (stage.standing ? 0.65 : 0.55);
        parts.torsoGroup.add(armGrp);
      });

      // Piernitas articuladas con piececitos o botitas crema
      [-1, 1].forEach((side) => {
        const legGrp = side < 0 ? parts.leftLeg : parts.rightLeg;
        const legLen = stage.standing ? 0.34 : 0.28;
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, legLen, 12, 18), pantsMat);
        leg.position.set(0, -legLen * 0.55, 0);

        const footMat = stage.standing ? creamMat : skinMat;
        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), footMat);
        foot.scale.set(0.95, 0.78, 1.32);
        foot.position.set(0, -legLen - 0.08, 0.06);
        legGrp.add(leg, foot);

        if (stage.sitting) {
          legGrp.position.set(side * 0.22, -0.34, 0.14);
          legGrp.rotation.x = -Math.PI / 2.25;
          legGrp.rotation.z = side * -0.24;
        } else if (stage.standing) {
          legGrp.position.set(side * 0.19, -0.38, 0);
        } else {
          legGrp.position.set(side * 0.21, -0.34, 0.1);
          legGrp.rotation.x = -0.68;
          legGrp.rotation.z = side * -0.2;
        }
        parts.torsoGroup.add(legGrp);
      });

      parts.torsoGroup.position.set(0, stage.standing ? -0.14 : -0.3, 0);
      parts.headGroup.position.set(0, stage.standing ? 0.68 : 0.54, 0.03);
      baby.add(parts.torsoGroup, parts.headGroup);
    }

    // ---- LUNA CRECIENTE Y ESTRELLITAS 5 PUNTAS EN 3D REAL ----
    const moon = new THREE.Mesh(createCrescentMoonGeometry(THREE), goldMat);
    moon.position.set(1.18, 0.72, -0.35);
    moon.rotation.z = -0.35;
    root.add(moon);
    parts.floaters.push({ mesh: moon, baseY: 0.72, phase: 0, spin: 0.45 });

    const starGeo = createFivePointStarGeometry(THREE, 0.1, 0.045, 0.035);
    const starPositions = [
      [-1.15, 0.66, -0.25, goldMat, 1.0],
      [1.06, -0.18, 0.25, skyStarMat, 0.8],
      [-0.98, -0.28, 0.3, skyStarMat, 0.72],
      [0.45, 1.06, -0.5, goldMat, 0.65],
    ];
    starPositions.forEach(([x, y, z, mat, sc], idx) => {
      const star = new THREE.Mesh(starGeo, mat);
      star.position.set(x, y, z);
      star.scale.setScalar(sc);
      root.add(star);
      parts.floaters.push({ mesh: star, baseY: y, phase: (idx + 1) * 1.35, spin: 0.9 });
    });

    return { root, parts };
  }

  // ==========================================================================
  // Controlador WebGL Three.js con ResizeObserver (CERO estiramiento)
  // ==========================================================================
  let ctx3d = null;
  let threeLoadPromise = null;
  let pendingMount = null;
  const THREE_CDN_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js';

  function ensureThreeLoaded() {
    if (global.THREE) return Promise.resolve(global.THREE);
    if (threeLoadPromise) return threeLoadPromise;
    threeLoadPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-three-lazy="1"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(global.THREE), { once: true });
        existing.addEventListener('error', reject, { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = THREE_CDN_URL;
      s.async = true;
      s.dataset.threeLazy = '1';
      s.onload = () => (global.THREE ? resolve(global.THREE) : reject(new Error('Three.js no disponible')));
      s.onerror = (e) => {
        threeLoadPromise = null;
        reject(e);
      };
      document.head.appendChild(s);
    });
    return threeLoadPromise;
  }

  function destroyBaby3D() {
    if (!ctx3d) return;
    if (ctx3d.rafId) cancelAnimationFrame(ctx3d.rafId);
    if (ctx3d.resizeObserver) ctx3d.resizeObserver.disconnect();
    if (ctx3d.cleanupListeners) {
      try {
        ctx3d.cleanupListeners();
      } catch {
        // ignorar
      }
    }
    if (ctx3d.renderer) {
      try {
        ctx3d.renderer.dispose();
      } catch {
        // ignorar
      }
    }
    ctx3d = null;
  }

  function syncRendererSize() {
    if (!ctx3d || !ctx3d.container) return;
    const rect = ctx3d.container.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width));
    const h = Math.max(200, Math.round(rect.height));
    if (w === ctx3d.lastW && h === ctx3d.lastH) return;
    ctx3d.lastW = w;
    ctx3d.lastH = h;
    ctx3d.camera.aspect = w / h;
    ctx3d.camera.updateProjectionMatrix();
    ctx3d.renderer.setSize(w, h, true);
  }

  function mountBaby3D(container, ageDays) {
    if (!container) return getGrowthStage(ageDays);
    const stage = getGrowthStage(ageDays);
    const THREE = global.THREE;
    if (!THREE) {
      pendingMount = { container, ageDays };
      if (!container.querySelector('.baby3d-loading')) {
        container.innerHTML =
          '<div class="baby3d-loading" style="display:flex;align-items:center;justify-content:center;height:100%;min-height:240px;color:var(--text-secondary);font-size:0.86rem;font-weight:600;">Cargando modelo 3D...</div>';
      }
      ensureThreeLoaded()
        .then(() => {
          if (pendingMount && pendingMount.container && pendingMount.container.isConnected) {
            const target = pendingMount;
            pendingMount = null;
            mountBaby3D(target.container, target.ageDays);
          }
        })
        .catch(() => {
          if (container.isConnected) {
            container.innerHTML =
              '<div class="baby3d-loading" style="display:flex;align-items:center;justify-content:center;height:100%;min-height:240px;color:var(--text-secondary);font-size:0.84rem;text-align:center;padding:16px;">Modelo 3D no disponible sin conexión</div>';
          }
        });
      return stage;
    }

    // Si ya está montado en este contenedor, actualizar escala o reconstruir si cambió etapa
    if (ctx3d && ctx3d.container === container) {
      syncRendererSize();
      if (ctx3d.stage.index === stage.index) {
        ctx3d.parts.baby.scale.setScalar(stage.scale);
        ctx3d.stage = stage;
        return stage;
      }
      ctx3d.scene.remove(ctx3d.babyRoot);
      const rebuilt = buildBabySceneModel(THREE, stage, ctx3d.texCache);
      ctx3d.babyRoot = rebuilt.root;
      ctx3d.parts = rebuilt.parts;
      ctx3d.stage = stage;
      ctx3d.scene.add(ctx3d.babyRoot);
      ctx3d.bounceImpulse = 1.0;
      return stage;
    }

    destroyBaby3D();
    container.innerHTML = '';

    const rect = container.getBoundingClientRect();
    const initW = Math.max(260, Math.round(rect.width || 340));
    const initH = Math.max(260, Math.round(rect.height || 290));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, initW / initH, 0.1, 40);
    camera.position.set(0, 0.28, 4.75);
    camera.lookAt(0, -0.06, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH, true);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'baby3d-webgl-canvas';
    container.appendChild(renderer.domElement);

    // Iluminación estudio cálida de 3 puntos (Paleta Crema + Celeste + Arena)
    const hemi = new THREE.HemisphereLight(0xfff7ea, 0xb7dff2, 1.25);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.15);
    keyLight.position.set(2.6, 4.4, 3.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xb7dff2, 0.65);
    fillLight.position.set(-3.4, 1.8, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xbfa57a, 0.85);
    rimLight.position.set(-2.0, 2.8, -3.5);
    scene.add(rimLight);

    // Cache de texturas tejidas procedurales
    const texCache = {
      skyKnit: createKnitTextures(THREE, '#b7dff2', 'rgba(58, 124, 165, 0.24)', '#bfa57a'),
      ceruleanKnit: createKnitTextures(THREE, '#3a7ca5', 'rgba(26, 61, 90, 0.26)', null),
      navyKnit: createKnitTextures(THREE, '#1a3d5a', 'rgba(10, 28, 44, 0.34)', null),
      sandKnit: createKnitTextures(THREE, '#bfa57a', 'rgba(130, 104, 65, 0.24)', null),
      shadow: createSoftShadowTexture(THREE),
    };

    const built = buildBabySceneModel(THREE, stage, texCache);
    scene.add(built.root);

    // Interacción 360° con inercia + toque para saltar de alegría
    let rotY = 0;
    let velY = 0;
    let rotX = 0;
    let isDragging = false;
    let movedDist = 0;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e) => {
      isDragging = true;
      movedDist = 0;
      lastX = e.touches ? e.touches[0].clientX : e.clientX;
      lastY = e.touches ? e.touches[0].clientY : e.clientY;
    };
    const onMove = (e) => {
      if (!isDragging) return;
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;
      const dx = cx - lastX;
      const dy = cy - lastY;
      movedDist += Math.abs(dx) + Math.abs(dy);
      velY = dx * 0.013;
      rotY += velY;
      rotX = Math.max(-0.28, Math.min(0.28, rotX + dy * 0.005));
      lastX = cx;
      lastY = cy;
    };
    const onUp = () => {
      if (!isDragging) return;
      isDragging = false;
      if (movedDist < 8 && ctx3d) {
        ctx3d.bounceImpulse = 1.0;
      }
    };

    renderer.domElement.addEventListener('mousedown', onDown);
    renderer.domElement.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchend', onUp);

    const cleanupListeners = () => {
      renderer.domElement.removeEventListener('mousedown', onDown);
      renderer.domElement.removeEventListener('touchstart', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchend', onUp);
    };

    const resizeObserver =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => syncRendererSize())
        : null;
    if (resizeObserver) resizeObserver.observe(container);

    const clock = new THREE.Clock();

    ctx3d = {
      container,
      scene,
      camera,
      renderer,
      texCache,
      babyRoot: built.root,
      parts: built.parts,
      stage,
      resizeObserver,
      cleanupListeners,
      lastW: initW,
      lastH: initH,
      bounceImpulse: 0,
      rafId: null,
    };

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let previousFrame = -Infinity;
    const animate = (now) => {
      if (!ctx3d || !container.isConnected) return;
      if (document.hidden || now - previousFrame < (reduceMotion.matches ? 80 : 31) || !container.getClientRects().length) {
        ctx3d.rafId = requestAnimationFrame(animate);
        return;
      }
      previousFrame = now;
      syncRendererSize();

      const t = reduceMotion.matches ? 0 : clock.getElapsedTime();
      const { babyRoot, parts } = ctx3d;

      // Inercia suave + balanceo automático sutil
      if (!isDragging) {
        velY *= 0.94;
        rotY += velY;
        rotX *= 0.92;
        if (Math.abs(velY) < 0.0008) {
          const idleTarget = Math.sin(t * 0.55) * 0.28;
          rotY += (idleTarget - rotY) * 0.018;
        }
      }
      babyRoot.rotation.y = rotY;
      babyRoot.rotation.x = rotX;

      // Impulso de alegría al tocar o cambiar de etapa
      ctx3d.bounceImpulse *= 0.9;
      const bounceY = Math.sin(ctx3d.bounceImpulse * Math.PI) * 0.16;

      // Respiración orgánica del bebé
      const breath = Math.sin(t * 2.15);
      parts.baby.position.y = breath * 0.032 + bounceY;
      parts.torsoGroup.scale.set(1 + breath * 0.02, 1 - breath * 0.01, 1 + breath * 0.024);
      parts.headGroup.rotation.z = Math.sin(t * 1.05) * 0.055;
      parts.headGroup.rotation.x = Math.sin(t * 0.8) * 0.04;

      // Parpadeo suave en etapas despiertas
      if (parts.eyes.length > 0) {
        const blinkCycle = t % 4.0;
        const eyeY = blinkCycle > 3.84 ? 0.1 : 1;
        for (const eye of parts.eyes) eye.scale.y = eyeY;
      }

      // Animaciones vivas por etapa
      if (!parts.stage.swaddled) {
        if (parts.stage.clapping) {
          const clap = Math.abs(Math.sin(t * 4.2));
          parts.leftArm.rotation.y = 0.65 - clap * 0.35;
          parts.rightArm.rotation.y = -0.65 + clap * 0.35;
          parts.leftArm.rotation.x = -0.75;
          parts.rightArm.rotation.x = -0.75;
        } else if (parts.stage.standing) {
          parts.leftArm.rotation.z = -0.78 - Math.sin(t * 2.6) * 0.16;
          parts.rightArm.rotation.z = 0.78 + Math.sin(t * 2.6) * 0.16;
          parts.leftLeg.rotation.x = Math.sin(t * 2.6) * 0.18;
          parts.rightLeg.rotation.x = -Math.sin(t * 2.6) * 0.18;
        } else {
          parts.leftArm.rotation.z = -0.58 - Math.sin(t * 2.6) * 0.22;
          parts.rightArm.rotation.z = 0.58 + Math.sin(t * 2.6 + 0.7) * 0.22;
          parts.leftLeg.rotation.x = -0.68 + Math.sin(t * 3.0) * 0.18;
          parts.rightLeg.rotation.x = -0.68 - Math.sin(t * 3.0) * 0.18;
        }
      }

      // Luna y estrellitas 5 puntas flotando suavemente
      for (const fl of parts.floaters) {
        fl.mesh.position.y = fl.baseY + Math.sin(t * 1.55 + fl.phase) * 0.075;
        fl.mesh.rotation.y = t * fl.spin + fl.phase;
      }

      renderer.render(scene, camera);
      ctx3d.rafId = requestAnimationFrame(animate);
    };

    ctx3d.rafId = requestAnimationFrame(animate);
    return stage;
  }

  CB.baby3d = {
    getGrowthStage,
    getWhoReferenceBoys,
    mountBaby3D,
    destroyBaby3D,
  };
})(window);
