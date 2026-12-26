// ==========================================================================
// baby3d.js — Escenario 3D interactivo de Elian con renders Pixar 3D por etapa
// Crecimiento fluido según edad real + respiración animada + inclinación 3D táctil
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  const STAGES = [
    {
      index: 0,
      id: 'newborn',
      name: 'Recién nacido',
      subtitle: 'Arrullado en celeste · Creciendo cada día',
      image: './assets/baby3d/stage-0-newborn.jpg?v=20261226-15',
      minDays: 0,
      maxDays: 28,
      scaleBase: 0.88,
      scaleGain: 0.08,
    },
    {
      index: 1,
      id: 'infant_early',
      name: 'Lactante pequeño',
      subtitle: 'Primeras sonrisas y pataditas',
      image: './assets/baby3d/stage-1-infant.jpg?v=20261226-15',
      minDays: 29,
      maxDays: 90,
      scaleBase: 0.92,
      scaleGain: 0.08,
    },
    {
      index: 2,
      id: 'explorer',
      name: 'Explorador (3–6 m)',
      subtitle: 'Curioso, sostiene su cabecita y explora',
      image: './assets/baby3d/stage-2-explorer.jpg?v=20261226-15',
      minDays: 91,
      maxDays: 180,
      scaleBase: 0.95,
      scaleGain: 0.07,
    },
    {
      index: 3,
      id: 'sitter',
      name: 'Se sienta solito (6–9 m)',
      subtitle: 'Aplaude, ríe y descubre todo alrededor',
      image: './assets/baby3d/stage-3-sitter.jpg?v=20261226-15',
      minDays: 181,
      maxDays: 270,
      scaleBase: 0.98,
      scaleGain: 0.06,
    },
    {
      index: 4,
      id: 'toddler',
      name: 'Primeros pasos (9–15 m)',
      subtitle: 'De pie, feliz y lleno de energía',
      image: './assets/baby3d/stage-4-toddler.jpg?v=20261226-15',
      minDays: 271,
      maxDays: 500,
      scaleBase: 1.0,
      scaleGain: 0.06,
    },
  ];

  function getGrowthStage(ageDays) {
    const d = Math.max(0, Number(ageDays) || 0);
    const found = STAGES.find((s) => d >= s.minDays && d <= s.maxDays) || STAGES[STAGES.length - 1];
    const span = Math.max(1, found.maxDays - found.minDays);
    const progress = Math.min(1, Math.max(0, (d - found.minDays) / span));
    return {
      ...found,
      scale: Number((found.scaleBase + progress * found.scaleGain).toFixed(3)),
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

  let mounted = null;

  function mountBaby3D(container, ageDays) {
    if (!container) return getGrowthStage(ageDays);
    const stage = getGrowthStage(ageDays);

    if (!mounted || mounted.container !== container || !container.querySelector('.baby3d-rig')) {
      container.innerHTML = `
        <div class="baby3d-aura" aria-hidden="true"></div>
        <div class="baby3d-sparkles" aria-hidden="true">
          <span class="sparkle sp-1">✦</span>
          <span class="sparkle sp-2">✦</span>
          <span class="sparkle sp-3">✦</span>
          <span class="sparkle sp-4">✦</span>
        </div>
        <div class="baby3d-rig">
          <div class="baby3d-breath">
            <img class="baby3d-character" src="${stage.image}" alt="Elian 3D — ${stage.name}" draggable="false" />
          </div>
          <div class="baby3d-ground-shadow" aria-hidden="true"></div>
        </div>
      `;

      const rig = container.querySelector('.baby3d-rig');
      const img = container.querySelector('.baby3d-character');

      let dragging = false;
      let startX = 0;
      let startY = 0;

      const setTilt = (rx, ry) => {
        if (!rig) return;
        rig.style.transform = `perspective(920px) rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg)`;
      };

      const onPointerDown = (e) => {
        dragging = true;
        startX = e.touches ? e.touches[0].clientX : e.clientX;
        startY = e.touches ? e.touches[0].clientY : e.clientY;
        rig?.classList.add('is-tilting');
      };

      const onPointerMove = (e) => {
        if (!dragging) return;
        const cx = e.touches ? e.touches[0].clientX : e.clientX;
        const cy = e.touches ? e.touches[0].clientY : e.clientY;
        const dx = Math.max(-1, Math.min(1, (cx - startX) / 110));
        const dy = Math.max(-1, Math.min(1, (cy - startY) / 110));
        setTilt(-dy * 12, dx * 18);
      };

      const onPointerUp = () => {
        if (!dragging) return;
        dragging = false;
        rig?.classList.remove('is-tilting');
        setTilt(0, 0);
      };

      container.addEventListener('mousedown', onPointerDown);
      container.addEventListener('touchstart', onPointerDown, { passive: true });
      window.addEventListener('mousemove', onPointerMove);
      window.addEventListener('touchmove', onPointerMove, { passive: true });
      window.addEventListener('mouseup', onPointerUp);
      window.addEventListener('touchend', onPointerUp);

      mounted = { container, rig, img, currentStageIndex: stage.index };
    }

    const { img } = mounted;
    if (img) {
      img.style.setProperty('--baby-scale', String(stage.scale));
      if (mounted.currentStageIndex !== stage.index) {
        mounted.currentStageIndex = stage.index;
        img.classList.add('is-morphing');
        const nextSrc = stage.image;
        const nextAlt = `Elian 3D — ${stage.name}`;
        setTimeout(() => {
          img.src = nextSrc;
          img.alt = nextAlt;
          img.onload = () => img.classList.remove('is-morphing');
          setTimeout(() => img.classList.remove('is-morphing'), 260);
        }, 120);
      }
    }

    return stage;
  }

  function destroyBaby3D() {
    mounted = null;
  }

  CB.baby3d = {
    getGrowthStage,
    getWhoReferenceBoys,
    mountBaby3D,
    destroyBaby3D,
  };
})(window);
