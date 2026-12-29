// ==========================================================================
// baby3d.js — Modelo 3D real interactivo (Three.js WebGL) de Elian que crece
// Escena de Higgsfield 3D Jutsu f30494da-9f17-4a77-9dbe-def15c95d933
// Textura tejida procedural, 5 etapas de crecimiento, órbita 360° con inercia
// y ResizeObserver (cero deformación en iPhone/Android/Escritorio)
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
        subtitle: 'Sobre su cojín · Saluda con la mano',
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

  // Higgsfield 3D Jutsu · Elian · revision 3. Coordinates in viewer axes.
  // Oval: color, center, radii, angle. Limb: color, start, end, radius, 1.
  const collection = {"palette":["ffc59e","48281f","fff3dc","265369","7db8bf","d99248","a95d4d","fffdf7","382522","a8cce4","507c75","d7aa83","e7cda6","ffebbc"],"models":[{"head":[[0,0,0.46,0,0.53,0.5221,0.5088,0],[0,0,0.051,-0.025,0.159,0.178,0.14,0],[0,-0.512,0.41,0,0.082,0.106,0.073,0],[6,-0.5353,0.408,0.055,0.036,0.059,0.018,0],[1,-0.2014,0.614,0.4563,0.068,0.013,0.018,0.12],[0,0.512,0.41,0,0.082,0.106,0.073,0],[6,0.5353,0.408,0.055,0.036,0.059,0.018,0],[1,0.2014,0.614,0.4563,0.068,0.013,0.018,-0.12],[4,0,0.747,-0.05,0.594,0.386,0.552,0],[2,0,0.697,0,0.604,0.096,0.544,0],[4,-0.354,1.022,0,0.143,0.138,0.113,0],[2,-0.354,1.026,0.055,0.087,0.084,0.069,0],[4,0.354,1.022,0,0.143,0.138,0.113,0],[2,0.354,1.026,0.055,0.087,0.084,0.069,0]],"body":[[4,0,-0.425,0,0.49,0.765,0.428,0],[2,0,0.012,0,0.453,0.106,0.424,0],[4,0,-0.27,0.187,0.515,0.241,0.262,0.62],[4,0,-0.414,0.167,0.521,0.248,0.298,-0.62],[5,0.061,-0.455,0.468,0.059,0.059,0.016,0],[2,0.13,-0.455,0.466,0.037,0.037,0.014,0],[2,0.0823,-0.3894,0.466,0.037,0.037,0.014,0],[2,0.0052,-0.4144,0.466,0.037,0.037,0.014,0],[2,0.0052,-0.4956,0.466,0.037,0.037,0.014,0],[2,0.0823,-0.5206,0.466,0.037,0.037,0.014,0]]},{"head":[[0,0,0.43,0,0.55,0.5418,0.528,0],[0,0,0.051,-0.025,0.159,0.178,0.14,0],[0,-0.5313,0.38,0,0.082,0.106,0.073,0],[6,-0.5555,0.378,0.055,0.036,0.059,0.018,0],[7,-0.2052,0.415,0.4873,0.104,0.113,0.058,0],[8,-0.1986,0.413,0.5203,0.077,0.094,0.04,0],[7,-0.2205,0.451,0.5573,0.021,0.023,0.009,0],[7,-0.1756,0.386,0.5573,0.009,0.009,0.008,0],[1,-0.209,0.584,0.4736,0.068,0.013,0.018,0.12],[0,0.5313,0.38,0,0.082,0.106,0.073,0],[6,0.5555,0.378,0.055,0.036,0.059,0.018,0],[7,0.2052,0.415,0.4873,0.104,0.113,0.058,0],[8,0.1986,0.413,0.5203,0.077,0.094,0.04,0],[7,0.1766,0.451,0.5573,0.021,0.023,0.009,0],[7,0.2215,0.386,0.5573,0.009,0.009,0.008,0],[1,0.209,0.584,0.4736,0.068,0.013,0.018,-0.12],[1,0,0.7545,-0.149,0.5583,0.3135,0.5005,0],[1,-0.3944,0.7435,0.143,0.115,0.16,0.104,-0.79],[1,-0.2629,0.8321,0.1949,0.115,0.16,0.104,-0.74],[1,-0.1315,0.8853,0.2261,0.115,0.16,0.104,-0.69],[1,0,0.903,0.2365,0.115,0.16,0.104,-0.64],[1,0.1315,0.8853,0.2261,0.115,0.16,0.104,-0.59],[1,0.2629,0.8321,0.1949,0.115,0.16,0.104,-0.54],[1,0.3944,0.7435,0.143,0.115,0.16,0.104,-0.49],[1,-0.4664,0.62,-0.084,0.102,0.199,0.24,-0.27],[1,0.4664,0.62,-0.084,0.102,0.199,0.24,0.27]],"body":[[9,0,-0.325,0,0.36,0.485,0.301,0],[2,0,0.006,0.02,0.292,0.084,0.289,0],[2,-0.102,-0.058,0.241,0.121,0.078,0.034,-0.38],[2,0.102,-0.058,0.241,0.121,0.078,0.034,0.38],[5,0,-0.195,0.298,0.031,0.031,0.019,0],[5,0,-0.31,0.298,0.031,0.031,0.019,0]],"armL":[[9,-0.273,-0.116,0,-0.462,-0.259,0.175,0.139,1],[9,-0.462,-0.259,0.175,-0.535,-0.035,0.288,0.115,1],[0,-0.535,-0.035,0.288,0.109,0.115,0.1,0],[0,-0.473,-0.019,0.331,0.048,0.062,0.046,0],[0,-0.592,0.041,0.335,0.028,0.05,0.039,0],[0,-0.554,0.041,0.335,0.028,0.05,0.039,0],[0,-0.516,0.041,0.335,0.028,0.05,0.039,0],[0,-0.478,0.041,0.335,0.028,0.05,0.039,0]],"legL":[[9,-0.173,-0.531,0,-0.331,-0.589,0.224,0.16,1],[9,-0.331,-0.589,0.224,-0.364,-0.787,0.453,0.137,1],[2,-0.364,-0.831,0.53,0.151,0.168,0.134,0],[12,-0.364,-0.837,0.633,0.134,0.105,0.042,0]],"armR":[[9,0.273,-0.116,0,0.462,-0.259,0.175,0.139,1],[9,0.462,-0.259,0.175,0.535,-0.035,0.288,0.115,1],[0,0.535,-0.035,0.288,0.109,0.115,0.1,0],[0,0.473,-0.019,0.331,0.048,0.062,0.046,0],[0,0.478,0.041,0.335,0.028,0.05,0.039,0],[0,0.516,0.041,0.335,0.028,0.05,0.039,0],[0,0.554,0.041,0.335,0.028,0.05,0.039,0],[0,0.592,0.041,0.335,0.028,0.05,0.039,0]],"legR":[[9,0.173,-0.531,0,0.331,-0.589,0.224,0.16,1],[9,0.331,-0.589,0.224,0.364,-0.617,0.453,0.137,1],[2,0.364,-0.661,0.53,0.151,0.168,0.134,0],[12,0.364,-0.667,0.633,0.134,0.105,0.042,0]]},{"head":[[0,0,0.39,0,0.54,0.5319,0.5184,0],[0,0,0.051,-0.025,0.159,0.178,0.14,0],[0,-0.5216,0.34,0,0.082,0.106,0.073,0],[6,-0.5454,0.338,0.055,0.036,0.059,0.018,0],[7,-0.2014,0.375,0.4784,0.104,0.113,0.058,0],[8,-0.1949,0.373,0.5108,0.077,0.094,0.04,0],[7,-0.2169,0.411,0.5478,0.021,0.023,0.009,0],[7,-0.1719,0.346,0.5478,0.009,0.009,0.008,0],[1,-0.2052,0.544,0.4649,0.068,0.013,0.018,0.12],[0,0.5216,0.34,0,0.082,0.106,0.073,0],[6,0.5454,0.338,0.055,0.036,0.059,0.018,0],[7,0.2014,0.375,0.4784,0.104,0.113,0.058,0],[8,0.1949,0.373,0.5108,0.077,0.094,0.04,0],[7,0.1729,0.411,0.5478,0.021,0.023,0.009,0],[7,0.2179,0.346,0.5478,0.009,0.009,0.008,0],[1,0.2052,0.544,0.4649,0.068,0.013,0.018,-0.12],[1,0,0.7086,-0.149,0.5481,0.3078,0.4914,0],[1,-0.3872,0.6978,0.1404,0.115,0.174,0.104,-0.79],[1,-0.2581,0.7848,0.1914,0.115,0.174,0.104,-0.74],[1,-0.1291,0.837,0.222,0.115,0.174,0.104,-0.69],[1,0,0.8544,0.2322,0.115,0.174,0.104,-0.64],[1,0.1291,0.837,0.222,0.115,0.174,0.104,-0.59],[1,0.2581,0.7848,0.1914,0.115,0.174,0.104,-0.54],[1,0.3872,0.6978,0.1404,0.115,0.174,0.104,-0.49],[1,-0.4579,0.58,-0.084,0.102,0.199,0.24,-0.27],[1,0.4579,0.58,-0.084,0.102,0.199,0.24,0.27]],"body":[[10,0,-0.325,0,0.36,0.485,0.301,0],[2,0,0.006,0.02,0.292,0.084,0.289,0],[2,-0.102,-0.058,0.241,0.121,0.078,0.034,-0.38],[2,0.102,-0.058,0.241,0.121,0.078,0.034,0.38],[12,0,-0.83,-0.06,0.844,0.223,0.588,0],[5,0,-0.195,0.298,0.031,0.031,0.019,0],[5,0,-0.31,0.298,0.031,0.031,0.019,0]],"armL":[[10,-0.273,-0.116,0,-0.52,-0.183,0.125,0.139,1],[10,-0.52,-0.183,0.125,-0.65,-0.368,0.212,0.115,1],[0,-0.65,-0.368,0.212,0.109,0.115,0.1,0],[0,-0.588,-0.352,0.255,0.048,0.062,0.046,0],[0,-0.707,-0.43,0.259,0.028,0.05,0.039,0],[0,-0.669,-0.43,0.259,0.028,0.05,0.039,0],[0,-0.631,-0.43,0.259,0.028,0.05,0.039,0],[0,-0.593,-0.43,0.259,0.028,0.05,0.039,0]],"legL":[[10,-0.173,-0.531,0,-0.331,-0.589,0.224,0.16,1],[10,-0.331,-0.589,0.224,-0.364,-0.787,0.453,0.137,1],[2,-0.364,-0.831,0.53,0.151,0.168,0.134,0],[12,-0.364,-0.837,0.633,0.134,0.105,0.042,0]],"armR":[[10,0.273,-0.116,0,0.52,-0.183,0.125,0.139,1],[10,0.52,-0.183,0.125,0.65,0.083,0.212,0.115,1],[0,0.65,0.083,0.212,0.109,0.115,0.1,0],[0,0.588,0.099,0.255,0.048,0.062,0.046,0],[0,0.593,0.159,0.259,0.028,0.05,0.039,0],[0,0.631,0.159,0.259,0.028,0.05,0.039,0],[0,0.669,0.159,0.259,0.028,0.05,0.039,0],[0,0.707,0.159,0.259,0.028,0.05,0.039,0]],"legR":[[10,0.173,-0.531,0,0.331,-0.589,0.224,0.16,1],[10,0.331,-0.589,0.224,0.364,-0.787,0.453,0.137,1],[2,0.364,-0.831,0.53,0.151,0.168,0.134,0],[12,0.364,-0.837,0.633,0.134,0.105,0.042,0]]},{"head":[[0,0,0.4,0,0.51,0.5023,0.4896,0],[0,0,0.051,-0.025,0.159,0.178,0.14,0],[0,-0.4927,0.35,0,0.082,0.106,0.073,0],[6,-0.5151,0.348,0.055,0.036,0.059,0.018,0],[7,-0.1902,0.385,0.4519,0.104,0.113,0.058,0],[8,-0.1841,0.383,0.4825,0.077,0.094,0.04,0],[7,-0.2061,0.421,0.5195,0.021,0.023,0.009,0],[7,-0.1611,0.356,0.5195,0.009,0.009,0.008,0],[1,-0.1938,0.554,0.4391,0.068,0.013,0.018,0.12],[0,0.4927,0.35,0,0.082,0.106,0.073,0],[6,0.5151,0.348,0.055,0.036,0.059,0.018,0],[7,0.1902,0.385,0.4519,0.104,0.113,0.058,0],[8,0.1841,0.383,0.4825,0.077,0.094,0.04,0],[7,0.1621,0.421,0.5195,0.021,0.023,0.009,0],[7,0.2071,0.356,0.5195,0.009,0.009,0.008,0],[1,0.1938,0.554,0.4391,0.068,0.013,0.018,-0.12],[1,0,0.7009,-0.149,0.5176,0.2907,0.4641,0],[1,-0.3657,0.6907,0.1326,0.115,0.188,0.104,-0.79],[1,-0.2438,0.7729,0.1808,0.115,0.188,0.104,-0.74],[1,-0.1219,0.8222,0.2097,0.115,0.188,0.104,-0.69],[1,0,0.8386,0.2193,0.115,0.188,0.104,-0.64],[1,0.1219,0.8222,0.2097,0.115,0.188,0.104,-0.59],[1,0.2438,0.7729,0.1808,0.115,0.188,0.104,-0.54],[1,0.3657,0.6907,0.1326,0.115,0.188,0.104,-0.49],[1,-0.4325,0.59,-0.084,0.102,0.199,0.24,-0.27],[1,0.4325,0.59,-0.084,0.102,0.199,0.24,0.27]],"body":[[5,0,-0.325,0,0.36,0.485,0.301,0],[2,0,0.006,0.02,0.292,0.084,0.289,0],[2,-0.102,-0.058,0.241,0.121,0.078,0.034,-0.38],[2,0.102,-0.058,0.241,0.121,0.078,0.034,0.38],[2,0,-0.195,0.298,0.031,0.031,0.019,0],[2,0,-0.31,0.298,0.031,0.031,0.019,0]],"armL":[[5,-0.273,-0.116,0,-0.417,-0.312,0.107,0.139,1],[5,-0.417,-0.312,0.107,-0.127,-0.214,0.445,0.115,1],[0,-0.127,-0.214,0.445,0.109,0.115,0.1,0],[0,-0.065,-0.198,0.488,0.048,0.062,0.046,0],[0,-0.184,-0.276,0.492,0.028,0.05,0.039,0],[0,-0.146,-0.276,0.492,0.028,0.05,0.039,0],[0,-0.108,-0.276,0.492,0.028,0.05,0.039,0],[0,-0.07,-0.276,0.492,0.028,0.05,0.039,0]],"legL":[[5,-0.173,-0.531,0,-0.331,-0.589,0.224,0.16,1],[5,-0.331,-0.589,0.224,-0.364,-0.787,0.453,0.137,1],[2,-0.364,-0.831,0.53,0.151,0.168,0.134,0],[12,-0.364,-0.837,0.633,0.134,0.105,0.042,0]],"armR":[[5,0.273,-0.116,0,0.417,-0.312,0.107,0.139,1],[5,0.417,-0.312,0.107,0.127,-0.214,0.445,0.115,1],[0,0.127,-0.214,0.445,0.109,0.115,0.1,0],[0,0.065,-0.198,0.488,0.048,0.062,0.046,0],[0,0.07,-0.276,0.492,0.028,0.05,0.039,0],[0,0.108,-0.276,0.492,0.028,0.05,0.039,0],[0,0.146,-0.276,0.492,0.028,0.05,0.039,0],[0,0.184,-0.276,0.492,0.028,0.05,0.039,0]],"legR":[[5,0.173,-0.531,0,0.331,-0.589,0.224,0.16,1],[5,0.331,-0.589,0.224,0.364,-0.787,0.453,0.137,1],[2,0.364,-0.831,0.53,0.151,0.168,0.134,0],[12,0.364,-0.837,0.633,0.134,0.105,0.042,0]]},{"head":[[0,0,0.5,0,0.46,0.4531,0.4416,0],[0,0,0.051,-0.025,0.159,0.178,0.14,0],[0,-0.4444,0.45,0,0.082,0.106,0.073,0],[6,-0.4646,0.448,0.055,0.036,0.059,0.018,0],[7,-0.1716,0.485,0.4076,0.104,0.113,0.058,0],[8,-0.1661,0.483,0.4352,0.077,0.094,0.04,0],[7,-0.1881,0.521,0.4722,0.021,0.023,0.009,0],[7,-0.1431,0.456,0.4722,0.009,0.009,0.008,0],[1,-0.1748,0.654,0.3961,0.068,0.013,0.018,0.12],[0,0.4444,0.45,0,0.082,0.106,0.073,0],[6,0.4646,0.448,0.055,0.036,0.059,0.018,0],[7,0.1716,0.485,0.4076,0.104,0.113,0.058,0],[8,0.1661,0.483,0.4352,0.077,0.094,0.04,0],[7,0.1441,0.521,0.4722,0.021,0.023,0.009,0],[7,0.1891,0.456,0.4722,0.009,0.009,0.008,0],[1,0.1748,0.654,0.3961,0.068,0.013,0.018,-0.12],[1,0,0.7714,-0.149,0.4669,0.2622,0.4186,0],[1,-0.3298,0.7622,0.1196,0.115,0.202,0.104,-0.79],[1,-0.2199,0.8363,0.163,0.115,0.202,0.104,-0.74],[1,-0.1099,0.8808,0.1891,0.115,0.202,0.104,-0.69],[1,0,0.8956,0.1978,0.115,0.202,0.104,-0.64],[1,0.1099,0.8808,0.1891,0.115,0.202,0.104,-0.59],[1,0.2199,0.8363,0.163,0.115,0.202,0.104,-0.54],[1,0.3298,0.7622,0.1196,0.115,0.202,0.104,-0.49],[1,-0.3901,0.69,-0.084,0.102,0.199,0.24,-0.27],[1,0.3901,0.69,-0.084,0.102,0.199,0.24,0.27]],"body":[[3,0,-0.325,0,0.36,0.485,0.301,0],[2,0,0.006,0.02,0.292,0.084,0.289,0],[2,-0.102,-0.058,0.241,0.121,0.078,0.034,-0.38],[2,0.102,-0.058,0.241,0.121,0.078,0.034,0.38],[11,0,-0.55,0,0.367,0.274,0.32,0],[11,-0.19,-0.49,0.255,-0.189,-0.035,0.196,0.042,1],[11,0.19,-0.49,0.255,0.189,-0.035,0.196,0.042,1],[5,0,-0.195,0.298,0.031,0.031,0.019,0],[5,0,-0.31,0.298,0.031,0.031,0.019,0]],"armL":[[3,-0.273,-0.116,0,-0.511,-0.236,0.044,0.139,1],[3,-0.511,-0.236,0.044,-0.711,-0.181,0.131,0.115,1],[0,-0.711,-0.181,0.131,0.109,0.115,0.1,0],[0,-0.649,-0.165,0.174,0.048,0.062,0.046,0],[0,-0.768,-0.243,0.178,0.028,0.05,0.039,0],[0,-0.73,-0.243,0.178,0.028,0.05,0.039,0],[0,-0.692,-0.243,0.178,0.028,0.05,0.039,0],[0,-0.654,-0.243,0.178,0.028,0.05,0.039,0]],"legL":[[11,-0.173,-0.531,0,-0.187,-0.758,0.01,0.16,1],[11,-0.187,-0.758,0.01,-0.207,-0.99,0.02,0.137,1],[2,-0.207,-1.034,0.097,0.151,0.123,0.202,0],[12,-0.207,-1.118,0.095,0.134,0.044,0.181,0]],"armR":[[3,0.273,-0.116,0,0.511,-0.236,0.044,0.139,1],[3,0.511,-0.236,0.044,0.711,-0.181,0.131,0.115,1],[0,0.711,-0.181,0.131,0.109,0.115,0.1,0],[0,0.649,-0.165,0.174,0.048,0.062,0.046,0],[0,0.654,-0.243,0.178,0.028,0.05,0.039,0],[0,0.692,-0.243,0.178,0.028,0.05,0.039,0],[0,0.73,-0.243,0.178,0.028,0.05,0.039,0],[0,0.768,-0.243,0.178,0.028,0.05,0.039,0]],"legR":[[11,0.173,-0.531,0,0.187,-0.758,0.01,0.16,1],[11,0.187,-0.758,0.01,0.207,-0.99,0.02,0.137,1],[2,0.207,-1.034,0.097,0.151,0.123,0.202,0],[12,0.207,-1.118,0.095,0.134,0.044,0.181,0]]}]};
  function buildBabySceneModel(T, stage, texCache) {
    const root = new T.Group(), baby = new T.Group();
    root.add(baby);
    baby.scale.setScalar(stage.scale);
    if (!stage.index) baby.rotation.z=-.22;
    const parts = {baby,stage,eyes:[]};
    const mats=collection.palette.map((hex,i)=>new T.MeshStandardMaterial({
      color:parseInt(hex,16),roughness:i===8 ? .2 : .74,
      bumpMap:[2,3,4,5,9,10,11,12].includes(i)?texCache.knit.bumpMap:null,bumpScale:.015
    }));
    const geometry=new T.SphereGeometry(1,32,22);
    for(const [key,nodes] of Object.entries(collection.models[stage.index])){
      const group=parts[key]=new T.Group();
      baby.add(group);
      const pivot=new T.Vector3(...nodes[0].slice(1,4));
      group.position.copy(pivot);
      const eyes=[-1,1].map(side=>{
        const eye=new T.Group();
        eye.position.set(side*nodes[0][4]*.37,-.015,0);
        if(key==='head' && stage.index){ group.add(eye); parts.eyes.push(eye); }
        return eye;
      });
      for(const node of nodes){
        const [c,x,y,z,a,b,h,angle,limb]=node;
        const mesh=new T.Mesh(geometry,mats[c]);
        mesh.position.set(x,y,z);
        if(limb){
          const end=new T.Vector3(a,b,h), direction=end.clone().sub(mesh.position);
          mesh.position.lerp(end,.5);
          mesh.scale.set(angle,direction.length()/2+angle*.63,angle);
          mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),direction.normalize());
        }else{
          mesh.scale.set(a,b,h);
          mesh.rotation.z=angle;
        }
        mesh.position.sub(pivot);
        if(key==='head' && (c===7||c===8)){
          const eye=eyes[x<0?0:1];
          mesh.position.sub(eye.position);
          eye.add(mesh);
        } else group.add(mesh);
        if(key!=='head'||node!==nodes[0])continue;
        const face=mesh.geometry=new T.SphereGeometry(1,96,72);
        const p=face.attributes.position, colors=[];
        for(let i=0;i<p.count;i++){
          const u=p.getX(i),v=p.getY(i),w=p.getZ(i);
          const blush=Math.exp(-((Math.abs(u)-.55)**2+(v+.29)**2)*17)*Math.max(w,0);
          const nose=.105*Math.exp(-((u*8)**2+((v+.23)*9)**2))*Math.max(w,0);
          p.setZ(i,w+.065*blush+nose);
          colors.push(...mats[0].color.clone().lerp(mats[6].color,blush*.46+nose*2).toArray());
        }
        face.computeVertexNormals();
        face.setAttribute('color',new T.Float32BufferAttribute(colors,3));
        mesh.material=new T.MeshStandardMaterial({vertexColors:true,roughness:.73});
        const arc=(u,v,width,bend,mat,r)=>{
          const points=Array.from({length:17},(_,j)=>{
            const t=j/8-1,X=u+t*width,Y=v-bend*(1-t*t);
            return new T.Vector3(X*a,Y*b,h*Math.sqrt(1-X*X-Y*Y)+.009);
          });
          group.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points),24,r,8,false),mats[mat]));
        };
        if(!stage.index)for(const s of [-1,1])arc(s*.38,-.065,.155,.055,1,.011);
        arc(0,-.356,.147,stage.index ? .084 : .04,6,.012);
      }
    }
    parts.headGroup=parts.head;
    parts.torsoGroup=parts.body;
    return {root,parts};
  }

  // ==========================================================================
  // Controlador WebGL Three.js con ResizeObserver (CERO estiramiento)
  // ==========================================================================
  let ctx3d = null;
  let threeLoadPromise = null;
  let pendingMount = null;
  const THREE_CDN_URL = './js/three.r160.min.js';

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
        s.remove();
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

  function preview(container,stage) {
    container.textContent = 'Vista 3D no disponible en este dispositivo';
    return stage;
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
          if (container.isConnected && !ctx3d) preview(container,stage);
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
      ctx3d.babyRoot.traverse(node => { node.geometry?.dispose(); node.material?.dispose?.(); });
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

    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' }); }
    catch { return preview(container,stage); }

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
    const texCache = {knit:createKnitTextures(THREE, '#ffffff', '#ededed', null)};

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

    let fixed = false;
    const onDown = (e) => {
      fixed = true;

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

        if (!fixed && Math.abs(velY) < 0.0008) {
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

      if(parts.stage.index){
        const i=parts.stage.index, wave=Math.sin(t*2.6);
        const clap=(1+Math.sin(t*4))*.5;
        for(const [side,arm,leg] of [[-1,parts.armL,parts.legL],[1,parts.armR,parts.legR]]){
          arm.rotation.z=side*wave*(i===2 ? .23 : .09);
          arm.rotation.y=i===3?-side*.32*clap:side*.09*wave;
          leg.rotation.x=side*wave*(i===1 ? .3 : i===4 ? .16 : .045);
        }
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
