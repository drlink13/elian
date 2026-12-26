// ==========================================================================
// baby3d.js — Bebé 3D animado de Elian que crece según su edad real (Three.js + Fallback 2D)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  function getGrowthStage(ageDays) {
    const d = Math.max(0, Number(ageDays) || 0);
    if (d <= 28) {
      return {
        index: 0,
        id: 'newborn',
        name: 'Recién nacido',
        subtitle: 'Arrullado · Creciendo día a día',
        scale: 0.84 + (d / 28) * 0.08,
        swaddled: true,
        sitting: false,
        standing: false,
        hairScale: 0.75 + (d / 28) * 0.15,
        headRatio: 1.08,
      };
    }
    if (d <= 90) {
      const t = (d - 28) / 62;
      return {
        index: 1,
        id: 'infant_early',
        name: 'Lactante pequeño',
        subtitle: 'Primeras sonrisas y pataditas',
        scale: 0.92 + t * 0.1,
        swaddled: false,
        sitting: false,
        standing: false,
        hairScale: 0.9 + t * 0.2,
        headRatio: 1.02,
      };
    }
    if (d <= 180) {
      const t = (d - 90) / 90;
      return {
        index: 2,
        id: 'explorer',
        name: 'Explorador (3–6 m)',
        subtitle: 'Sostiene la cabecita y explora sus manos',
        scale: 1.02 + t * 0.1,
        swaddled: false,
        sitting: true,
        standing: false,
        hairScale: 1.1 + t * 0.18,
        headRatio: 0.97,
      };
    }
    if (d <= 270) {
      const t = (d - 180) / 90;
      return {
        index: 3,
        id: 'sitter',
        name: 'Se sienta solito (6–9 m)',
        subtitle: 'Más alto, curioso y risueño',
        scale: 1.12 + t * 0.08,
        swaddled: false,
        sitting: true,
        standing: false,
        hairScale: 1.28 + t * 0.15,
        headRatio: 0.93,
      };
    }
    const t = Math.min(1, (d - 270) / 180);
    return {
      index: 4,
      id: 'toddler',
      name: 'Primeros pasos (9–15 m)',
      subtitle: 'De pie, feliz y lleno de energía',
      scale: 1.2 + t * 0.12,
      swaddled: false,
      sitting: false,
      standing: true,
      hairScale: 1.42 + t * 0.15,
      headRatio: 0.89,
    };
  }

  // Referencia OMS para niños (0–12 meses): rango p15–p85 aproximado por edad en días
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
  // Motor 3D interactivo (Three.js con iluminación cálida estilo Clay/Pixar)
  // ==========================================================================
  let state3d = null;

  function destroyBaby3D() {
    if (!state3d) return;
    if (state3d.rafId) cancelAnimationFrame(state3d.rafId);
    if (state3d.renderer) {
      try {
        state3d.renderer.dispose();
      } catch {
        // ignorar
      }
    }
    state3d = null;
  }

  function buildBabyMesh(THREE, stage) {
    const root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xffd7be,
      roughness: 0.58,
      metalness: 0.02,
    });
    const cheekMat = new THREE.MeshStandardMaterial({
      color: 0xff9eb5,
      roughness: 0.72,
      transparent: true,
      opacity: 0.72,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x3b281c,
      roughness: 0.65,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x162238,
      roughness: 0.15,
      metalness: 0.1,
    });
    const eyeShineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const swaddleMat = new THREE.MeshStandardMaterial({
      color: 0x7cb9ff,
      roughness: 0.78,
      metalness: 0.02,
    });
    const swaddleTrimMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.72,
    });
    const onesieMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      roughness: 0.68,
    });
    const pacifierMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      roughness: 0.35,
      metalness: 0.08,
    });
    const starMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });

    // Pedestal nube/cuna suave debajo del bebé
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.32, 0.26, 40),
      new THREE.MeshStandardMaterial({ color: 0xe8f1fe, roughness: 0.5, metalness: 0.05 })
    );
    pedestal.position.y = -1.22;
    pedestal.receiveShadow = true;
    root.add(pedestal);

    const ringGlow = new THREE.Mesh(
      new THREE.TorusGeometry(1.22, 0.028, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.5 })
    );
    ringGlow.rotation.x = Math.PI / 2;
    ringGlow.position.y = -1.09;
    root.add(ringGlow);

    // Grupo principal del bebé (se escala con la edad)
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
      stars: [],
      stage,
    };

    // ---- CABEZA ----
    const headR = 0.56 * stage.headRatio;
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(headR, 32, 28), skinMat);
    headMesh.scale.set(1.04, 0.98, 1.0);
    parts.headGroup.add(headMesh);

    // Orejitas
    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.22, 16, 16), skinMat);
      ear.position.set(side * headR * 0.96, -0.02, -0.03);
      parts.headGroup.add(ear);
    });

    // Mejillas sonrosadas
    [-1, 1].forEach((side) => {
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.18, 16, 16), cheekMat);
      cheek.scale.set(1.2, 0.72, 0.5);
      cheek.position.set(side * headR * 0.48, -headR * 0.14, headR * 0.78);
      parts.headGroup.add(cheek);
    });

    // Ojitos brillantes (parpadean suavemente)
    [-1, 1].forEach((side) => {
      const eyeWrap = new THREE.Group();
      eyeWrap.position.set(side * headR * 0.34, headR * 0.08, headR * 0.88);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.115, 16, 16), eyeMat);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.042, 10, 10), eyeShineMat);
      shine.position.set(headR * 0.04, headR * 0.04, headR * 0.09);
      eyeWrap.add(eye, shine);
      parts.headGroup.add(eyeWrap);
      parts.eyes.push(eyeWrap);
    });

    // Naricita
    const nose = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.08, 14, 14), skinMat);
    nose.position.set(0, -headR * 0.03, headR * 0.95);
    parts.headGroup.add(nose);

    // Chupete dulce para recién nacido o sonrisita para mayorcitos
    if (stage.swaddled) {
      const pacShield = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 20), pacifierMat);
      pacShield.rotation.x = Math.PI / 2;
      pacShield.position.set(0, -headR * 0.26, headR * 0.94);
      const pacRing = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.022, 10, 20), swaddleTrimMat);
      pacRing.position.set(0, -headR * 0.29, headR * 1.0);
      parts.headGroup.add(pacShield, pacRing);
    } else {
      const smile = new THREE.Mesh(
        new THREE.TorusGeometry(headR * 0.17, 0.022, 10, 20, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0xb4536b, roughness: 0.5 })
      );
      smile.rotation.z = Math.PI;
      smile.position.set(0, -headR * 0.18, headR * 0.91);
      parts.headGroup.add(smile);
    }

    // Mechoncito de pelo (crece con la edad)
    const hairGroup = new THREE.Group();
    const tuft1 = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.22, 16, 16), hairMat);
    tuft1.scale.set(1.1, 0.72, 0.9);
    tuft1.position.set(-0.04, headR * 0.93, 0.08);
    const tuft2 = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.17, 16, 16), hairMat);
    tuft2.position.set(0.11, headR * 0.89, 0.05);
    hairGroup.add(tuft1, tuft2);
    if (stage.index >= 2) {
      const hairCap = new THREE.Mesh(
        new THREE.SphereGeometry(headR * 0.99, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.48),
        hairMat
      );
      hairCap.position.set(0, 0.04, -0.04);
      hairGroup.add(hairCap);
    }
    hairGroup.scale.setScalar(stage.hairScale);
    parts.headGroup.add(hairGroup);

    // ---- CUERPO SEGÚN ETAPA ----
    if (stage.swaddled) {
      // Recién nacido envuelto en arrullo celeste acogedor
      const cocoon = new THREE.Mesh(new THREE.CapsuleGeometry(0.46, 0.62, 16, 24), swaddleMat);
      cocoon.scale.set(1.02, 1.0, 0.88);
      parts.torsoGroup.add(cocoon);

      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.09, 14, 28), swaddleTrimMat);
      collar.rotation.x = Math.PI / 2 - 0.18;
      collar.position.set(0, 0.44, 0.05);
      parts.torsoGroup.add(collar);

      // Lazo/estrella en el arrullo
      const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), starMat);
      badge.position.set(0, 0.14, 0.42);
      parts.torsoGroup.add(badge);

      parts.torsoGroup.position.set(0, -0.44, 0);
      parts.headGroup.position.set(0, 0.44, 0.04);
      baby.add(parts.torsoGroup, parts.headGroup);
    } else {
      // Bebé con pilucho/enterito azul
      const torsoLen = stage.standing ? 0.68 : 0.56;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, torsoLen, 16, 24), onesieMat);
      parts.torsoGroup.add(torso);

      const pocket = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), swaddleTrimMat);
      pocket.scale.set(1.2, 0.9, 0.35);
      pocket.position.set(0, -0.02, 0.35);
      parts.torsoGroup.add(pocket);

      // Brazos
      [-1, 1].forEach((side) => {
        const armGrp = side < 0 ? parts.leftArm : parts.rightArm;
        const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.28, 10, 14), onesieMat);
        sleeve.position.set(0, -0.16, 0);
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 14), skinMat);
        hand.position.set(0, -0.35, 0);
        armGrp.add(sleeve, hand);
        armGrp.position.set(side * 0.44, 0.22, 0.02);
        armGrp.rotation.z = side * (stage.standing ? 0.45 : 0.62);
        parts.torsoGroup.add(armGrp);
      });

      // Piernitas
      [-1, 1].forEach((side) => {
        const legGrp = side < 0 ? parts.leftLeg : parts.rightLeg;
        const legLen = stage.standing ? 0.42 : 0.32;
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.125, legLen, 10, 14), onesieMat);
        leg.position.set(0, -legLen * 0.55, 0);
        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 14), swaddleTrimMat);
        foot.scale.set(1.0, 0.78, 1.35);
        foot.position.set(0, -legLen - 0.08, 0.06);
        legGrp.add(leg, foot);

        if (stage.sitting) {
          legGrp.position.set(side * 0.22, -0.38, 0.12);
          legGrp.rotation.x = -Math.PI / 2.2;
          legGrp.rotation.z = side * -0.22;
        } else if (stage.standing) {
          legGrp.position.set(side * 0.19, -0.44, 0);
        } else {
          legGrp.position.set(side * 0.2, -0.36, 0.08);
          legGrp.rotation.x = -0.55;
          legGrp.rotation.z = side * -0.18;
        }
        parts.torsoGroup.add(legGrp);
      });

      parts.torsoGroup.position.set(0, stage.standing ? -0.15 : -0.38, 0);
      parts.headGroup.position.set(0, stage.standing ? 0.76 : 0.48, 0.03);
      baby.add(parts.torsoGroup, parts.headGroup);
    }

    // Estrellitas flotantes sutiles alrededor de Elian
    const starCoords = [
      [-1.15, 0.85, -0.3],
      [1.18, 0.62, 0.2],
      [0.95, -0.45, -0.5],
      [-0.98, -0.25, 0.4],
    ];
    starCoords.forEach(([x, y, z], idx) => {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.065 + (idx % 2) * 0.025, 0), starMat);
      s.position.set(x, y, z);
      root.add(s);
      parts.stars.push({ mesh: s, baseY: y, phase: idx * 1.4 });
    });

    return { root, parts };
  }

  function renderFallbackCanvas(container, stage, ageLabel) {
    container.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.className = 'baby3d-canvas';
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    const startTime = performance.now();

    function draw(now) {
      if (!container.isConnected) return;
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width || 300));
      const h = Math.max(220, Math.floor(rect.height || 260));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const t = (now - startTime) / 1000;
      const breath = Math.sin(t * 2.2) * 3.5;
      const cx = w / 2;
      const cy = h * 0.56;
      const sc = stage.scale;

      // Pedestal suave
      const grad = ctx.createRadialGradient(cx, cy + 72, 10, cx, cy + 72, 90);
      grad.addColorStop(0, 'rgba(59, 130, 246, 0.22)');
      grad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 72, 86, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cuerpo / Arrullo 3D sombreado
      const bodyGrad = ctx.createRadialGradient(cx - 14, cy + 10, 8, cx, cy + 20, 56 * sc);
      bodyGrad.addColorStop(0, stage.swaddled ? '#93c5fd' : '#60a5fa');
      bodyGrad.addColorStop(1, stage.swaddled ? '#3b82f6' : '#1d4ed8');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 22 + breath * 0.4, 38 * sc, 50 * sc, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cabeza 3D sombreada
      const headY = cy - 42 * sc + breath;
      const headR = 36 * sc * stage.headRatio;
      const skinGrad = ctx.createRadialGradient(cx - 10, headY - 12, 6, cx, headY, headR);
      skinGrad.addColorStop(0, '#ffebd9');
      skinGrad.addColorStop(1, '#f7bfa0');
      ctx.fillStyle = skinGrad;
      ctx.beginPath();
      ctx.arc(cx, headY, headR, 0, Math.PI * 2);
      ctx.fill();

      // Mejillas
      ctx.fillStyle = 'rgba(255, 130, 160, 0.42)';
      ctx.beginPath();
      ctx.ellipse(cx - headR * 0.48, headY + headR * 0.14, headR * 0.2, headR * 0.12, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + headR * 0.48, headY + headR * 0.14, headR * 0.2, headR * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Ojitos con parpadeo
      const blink = Math.sin(t * 0.9) > 0.96 ? 0.15 : 1;
      ctx.fillStyle = '#162238';
      [-1, 1].forEach((side) => {
        ctx.beginPath();
        ctx.ellipse(cx + side * headR * 0.34, headY - headR * 0.04, headR * 0.11, headR * 0.11 * blink, 0, 0, Math.PI * 2);
        ctx.fill();
      });

      // Chupete o sonrisa
      if (stage.swaddled) {
        ctx.fillStyle = '#60a5fa';
        ctx.beginPath();
        ctx.arc(cx, headY + headR * 0.34, headR * 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = '#b4536b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, headY + headR * 0.2, headR * 0.2, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }

      if (state3d) {
        state3d.rafId = requestAnimationFrame(draw);
      }
    }

    state3d = { rafId: requestAnimationFrame(draw), stage, ageLabel };
  }

  function mountBaby3D(container, ageDays) {
    if (!container) return;
    const stage = getGrowthStage(ageDays);

    // Si ya está montado en la misma etapa, solo actualizar escala suavemente
    if (state3d && state3d.container === container && state3d.mode === 'webgl' && state3d.parts) {
      if (state3d.stage.index === stage.index) {
        state3d.parts.baby.scale.setScalar(stage.scale);
        state3d.stage = stage;
        return stage;
      }
      // Reconstruir malla si cambió de etapa (ej. recién nacido -> 3 meses)
      state3d.scene.remove(state3d.babyRoot);
      const rebuilt = buildBabyMesh(global.THREE, stage);
      state3d.babyRoot = rebuilt.root;
      state3d.parts = rebuilt.parts;
      state3d.stage = stage;
      state3d.scene.add(state3d.babyRoot);
      return stage;
    }

    destroyBaby3D();

    const THREE = global.THREE;
    if (!THREE) {
      renderFallbackCanvas(container, stage);
      return stage;
    }

    try {
      container.innerHTML = '';
      const width = Math.max(240, container.clientWidth || 320);
      const height = Math.max(240, container.clientHeight || 260);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
      camera.position.set(0, 0.35, 4.6);
      camera.lookAt(0, -0.05, 0);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.domElement.className = 'baby3d-canvas';
      container.appendChild(renderer.domElement);

      // Iluminación estudio cálida de 3 puntos
      const hemi = new THREE.HemisphereLight(0xf0f7ff, 0xc7dbf7, 1.15);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.1);
      keyLight.position.set(2.8, 4.2, 3.6);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.75);
      rimLight.position.set(-3.2, 2.0, -2.5);
      scene.add(rimLight);

      const built = buildBabyMesh(THREE, stage);
      scene.add(built.root);

      // Rotación interactiva con dedo o mouse
      let targetRotY = 0;
      let isDragging = false;
      let lastX = 0;

      const onDown = (e) => {
        isDragging = true;
        lastX = e.touches ? e.touches[0].clientX : e.clientX;
      };
      const onMove = (e) => {
        if (!isDragging) return;
        const x = e.touches ? e.touches[0].clientX : e.clientX;
        targetRotY += (x - lastX) * 0.012;
        lastX = x;
      };
      const onUp = () => {
        isDragging = false;
      };

      renderer.domElement.addEventListener('mousedown', onDown);
      renderer.domElement.addEventListener('touchstart', onDown, { passive: true });
      window.addEventListener('mousemove', onMove);
      window.addEventListener('touchmove', onMove, { passive: true });
      window.addEventListener('mouseup', onUp);
      window.addEventListener('touchend', onUp);

      const clock = new THREE.Clock();

      state3d = {
        mode: 'webgl',
        container,
        scene,
        camera,
        renderer,
        babyRoot: built.root,
        parts: built.parts,
        stage,
        rafId: null,
      };

      const animate = () => {
        if (!state3d || !container.isConnected) return;
        const t = clock.getElapsedTime();
        const { babyRoot, parts } = state3d;

        // Resizing dinámico si cambió ancho
        const cw = Math.max(240, container.clientWidth || 320);
        const ch = Math.max(240, container.clientHeight || 260);
        if (Math.abs(cw - renderer.domElement.clientWidth) > 8) {
          camera.aspect = cw / ch;
          camera.updateProjectionMatrix();
          renderer.setSize(cw, ch);
        }

        // Balanceo / rotación suave
        if (!isDragging) {
          targetRotY += (Math.sin(t * 0.55) * 0.24 - targetRotY) * 0.025;
        }
        babyRoot.rotation.y += (targetRotY - babyRoot.rotation.y) * 0.1;

        // Respiración y vida en cada etapa
        const breath = Math.sin(t * 2.1);
        parts.baby.position.y = breath * 0.035;
        parts.torsoGroup.scale.set(1 + breath * 0.022, 1 - breath * 0.012, 1 + breath * 0.025);
        parts.headGroup.rotation.z = Math.sin(t * 1.1) * 0.055;
        parts.headGroup.rotation.x = Math.sin(t * 0.85) * 0.04;

        // Parpadeo natural cada ~4.2 segundos
        const blinkCycle = t % 4.2;
        const eyeScaleY = blinkCycle > 4.02 ? 0.12 : 1;
        for (const eye of parts.eyes) {
          eye.scale.y = eyeScaleY;
        }

        // Animación de brazos y piernas si ya no está en arrullo
        if (!parts.stage.swaddled) {
          parts.leftArm.rotation.z = -0.55 - Math.sin(t * 2.8) * 0.22;
          parts.rightArm.rotation.z = 0.55 + Math.sin(t * 2.8 + 0.6) * 0.22;
          if (!parts.stage.standing) {
            parts.leftLeg.rotation.x = -0.65 + Math.sin(t * 3.1) * 0.15;
            parts.rightLeg.rotation.x = -0.65 - Math.sin(t * 3.1) * 0.15;
          }
        }

        // Estrellitas flotando suavemente
        for (const st of parts.stars) {
          st.mesh.position.y = st.baseY + Math.sin(t * 1.6 + st.phase) * 0.08;
          st.mesh.rotation.y = t * 0.9 + st.phase;
        }

        renderer.render(scene, camera);
        state3d.rafId = requestAnimationFrame(animate);
      };

      state3d.rafId = requestAnimationFrame(animate);
    } catch {
      renderFallbackCanvas(container, stage);
    }

    return stage;
  }

  CB.baby3d = {
    getGrowthStage,
    getWhoReferenceBoys,
    mountBaby3D,
    destroyBaby3D,
  };
})(window);
