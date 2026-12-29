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
    if (stage.swaddled) {
      cloudBase.visible = shadowPlane.visible = false;
      const head = parts.headGroup, wrap = parts.torsoGroup;
      baby.add(head,wrap);
      baby.rotation.z = -.23;
      head.position.set(0,.48,.05);
      wrap.position.y = -.46;
      const fabric = skySwaddleMat.clone();
      fabric.color.set(0xb1d2e3);
      const ivory = fabric.clone();
      ivory.map = null;
      ivory.color.set(0xffebcd);
      const velvet = new THREE.MeshStandardMaterial({color:0x513228,roughness:.85});
      function mesh(parent,geo,mat,x=0,y=0,z=0) {
        const obj = new THREE.Mesh(geo,mat);
        obj.position.set(x,y,z);
        parent.add(obj);
        return obj;
      }
      function oval(parent,mat,x,y,z,a,b,c){
        const obj = mesh(parent,new THREE.SphereGeometry(1,32,24),mat,x,y,z);
        obj.scale.set(a,b,c);
        return obj;
      }
      function line(parent,mat,r,points){
        const curve = new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
        return mesh(parent,new THREE.TubeGeometry(curve,36,r,8,false),mat);
      }
      // Continuous face with diffuse cheek colour, sculpted nose and chin.
      const face = new THREE.SphereGeometry(1,112,88);
      const v = face.attributes.position, colors=[];
      const base = new THREE.Color(0xffceb1), blush = new THREE.Color(0xe88172);
      for(let i=0;i<v.count;i++){
        const x=v.getX(i), y=v.getY(i), z=v.getZ(i);
        const cheek = Math.exp(-((Math.abs(x)-.51)**2 + (y+.26)**2)*17)*Math.max(0,z);
        const nose = .055*Math.exp(-((x*8)**2+((y+.205)*9)**2))*Math.max(0,z);
        v.setXYZ(i,x*(.55+.022*cheek),y*.55,z*.526+.038*cheek+nose);
        colors.push(...base.clone().lerp(blush,cheek*.6+nose*4).toArray());
      }
      face.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      face.computeVertexNormals();
      mesh(head,face,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.74}));
      for(const side of [-1,1]){
        oval(head,skinMat,side*.527,-.07,0,.078,.11,.074);
        const arc = (h,bend,mat,r) => line(head,mat,r,Array.from({length:17},(_,i)=>{
          const t=i/8-1,x=.2+.093*t,y=h+bend*(1-t*t);
          return [side*x,y,.526*Math.sqrt(1-(x/.55)**2-(y/.55)**2)+.013];
        }));
        arc(-.026,-.032,velvet,.011);
        arc(.067,.021,hairMat,.007);
        oval(head,ivory,side*.323,.48,-.04,.145,.147,.106);
        oval(head,fabric,side*.323,.487,.018,.099,.102,.066);
      }
      line(head,lipMat,.011,[[-.07,-.195,.489],[0,-.215,.49],[.07,-.195,.489]]);
      const hat = mesh(head,new THREE.SphereGeometry(.606,72,44,0,Math.PI*2,0,1.36),fabric,0,.01,-.015);
      hat.scale.y=.96;
      const brim=mesh(head,new THREE.TorusGeometry(.552,.069,18,90),ivory,0,.16,-.009);
      brim.rotation.x=Math.PI/2;
      for(let i=0;i<100;i++){
        const a=i*Math.PI/50;
        const rib=oval(head,ivory,.557*Math.sin(a),.16,.557*Math.cos(a)-.009,.014,.072,.069);
        rib.rotation.y=a;
      }
      // Tailored blanket with overlapping curved panels following the swaddle.
      const radius = y=>.5*Math.sqrt(Math.max(0,1-(y/.774)**2))*(1+.23*y);
      const collar=mesh(wrap,new THREE.TorusGeometry(.403,.081,16,72),ivory,0,.443,0);
      collar.scale.y=.86;
      collar.rotation.x=Math.PI/2;
      const blanket=new THREE.PlaneGeometry(1,1,144,124), coords=blanket.attributes.position;
      const seams=[[],[]];
      function drape(a,y){
        const front=Math.max(0,Math.cos(a*.76));
        const left=.265+.29*Math.sin(a)-y, right=.092-.36*Math.sin(a)-y;
        const fold=d=>Math.exp(-((d/.077)**2))*.035+.017*Math.sin(20*d)*Math.exp(-((d/.26)**2));
        const r=radius(y)+front*(fold(right)+fold(left)*THREE.MathUtils.smoothstep(-right,0,.08));
        return [r*Math.sin(a),y,r*.86*Math.cos(a)];
      }
      for(let i=0;i<coords.count;i++){
        const a=coords.getX(i)*Math.PI*2, y=coords.getY(i)*1.548;
        coords.setXYZ(i,...drape(a,y));
      }
      blanket.computeVertexNormals();
      mesh(wrap,blanket,fabric);
      for(let i=0;i<=72;i++){
        const a=i/72*3.6-1.8;
        if(a>-.265) seams[0].push(drape(a,.265+.29*Math.sin(a)));
        seams[1].push(drape(a,.092-.36*Math.sin(a)));
      }
      for(const seam of seams) line(wrap,ivory,.014,seam);
      const emblem=mesh(wrap,createFivePointStarGeometry(THREE,.082,.043,.009),goldMat,-.115,-.12,.436);
      emblem.rotation.y=-.25;
      emblem.rotation.z=.22;
      return {root,parts};
    }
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

        const pupil = new THREE.Mesh(new THREE.SphereGeometry(hr*.073,18,14), eyeMat);
        pupil.scale.z = .42;
        pupil.position.z = hr*.094;
        iris.material = new THREE.MeshPhysicalMaterial({color:0x795038,roughness:.26,clearcoat:.65});
        shineBig.position.z = shineSmall.position.z = hr*.125;
        eyeWrap.add(sclera, iris, pupil, shineBig, shineSmall);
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
    // Curvas y radios de Blender, Higgsfield 3D Jutsu · Elian, revisión 1
    const locks = [[[-0.3144,0.9123,-0.2623,0.015],[-0.418,0.9363,-0.1045,0.0783],[-0.5147,0.9181,0.053,0.1087],[-0.5984,0.86,0.1981,0.1262],[-0.6652,0.7703,0.3214,0.132],[-0.7138,0.6606,0.4179,0.1262],[-0.7455,0.5417,0.4876,0.1087],[-0.7642,0.421,0.5323,0.0783],[-0.776,0.3026,0.5534,0.015]],[[-0.1883,0.9439,-0.2714,0.015],[-0.2834,0.9853,-0.1207,0.0783],[-0.3716,0.99,0.0359,0.1087],[-0.4468,0.9576,0.1885,0.1262],[-0.5051,0.8926,0.3283,0.132],[-0.5452,0.8023,0.4494,0.1262],[-0.5684,0.6943,0.5487,0.1087],[-0.5787,0.5751,0.6249,0.0783],[-0.582,0.4496,0.6776,0.015]],[[-0.0622,0.9592,-0.2758,0.015],[-0.1488,1.0153,-0.1217,0.0783],[-0.2285,1.0349,0.0428,0.1087],[-0.2952,1.0157,0.208,0.1262],[-0.3451,0.9598,0.3641,0.132],[-0.3767,0.8728,0.5035,0.1262],[-0.3914,0.7615,0.6208,0.1087],[-0.3932,0.6329,0.7126,0.0783],[-0.388,0.4939,0.7781,0.015]],[[0.0639,0.9591,-0.2758,0.015],[-0.0143,1.0289,-0.0978,0.0783],[-0.0854,1.0542,0.0956,0.1087],[-0.1437,1.0305,0.2915,0.1262],[-0.185,0.959,0.4762,0.132],[-0.2082,0.8459,0.6379,0.1262],[-0.2144,0.7002,0.7676,0.1087],[-0.2077,0.5325,0.8604,0.0783],[-0.194,0.3538,0.915,0.015]],[[0.19,0.9435,-0.2713,0.015],[0.1203,1.0204,-0.1108,0.0783],[0.0576,1.0584,0.0675,0.1087],[0.0079,1.0514,0.2523,0.1262],[-0.025,0.9987,0.4309,0.132],[-0.0396,0.9043,0.5914,0.1262],[-0.0374,0.776,0.7244,0.1087],[-0.0222,0.6237,0.824,0.0783],[0,0.4583,0.8888,0.015]],[[0.3161,0.9118,-0.2622,0.015],[0.2549,0.9936,-0.1182,0.0783],[0.2007,1.0409,0.045,0.1087],[0.1594,1.0462,0.2173,0.1262],[0.1351,1.0072,0.3865,0.132],[0.1289,0.9268,0.5406,0.1262],[0.1397,0.8119,0.6696,0.1087],[0.1633,0.6724,0.7673,0.0783],[0.194,0.5194,0.8322,0.015]],[[0.4422,0.862,-0.2479,0.015],[0.3895,0.95,-0.095,0.0783],[0.3438,0.998,0.0806,0.1087],[0.311,0.9968,0.2662,0.1262],[0.2951,0.9435,0.4456,0.132],[0.2975,0.8423,0.6033,0.1262],[0.3167,0.7029,0.7264,0.1087],[0.3489,0.539,0.8075,0.0783],[0.388,0.366,0.8459,0.015]],[[0.5683,0.7908,-0.2274,0.015],[0.5241,0.8795,-0.1013,0.0783],[0.4869,0.9345,0.0475,0.1087],[0.4626,0.9454,0.2076,0.1262],[0.4552,0.9081,0.3643,0.132],[0.466,0.8252,0.5024,0.1262],[0.4937,0.7053,0.609,0.1087],[0.5344,0.5616,0.6761,0.0783],[0.582,0.4095,0.7026,0.015]],[[0.6944,0.6916,-0.1989,0.015],[0.6587,0.7787,-0.1073,0.0783],[0.6299,0.8388,0.0052,0.1087],[0.6141,0.8608,0.1295,0.1262],[0.6152,0.8392,0.2527,0.132],[0.6345,0.7744,0.3604,0.1262],[0.6707,0.673,0.4397,0.1087],[0.7199,0.5463,0.4809,0.0783],[0.776,0.4092,0.48,0.015]]];
    const reach = Math.min(4, stage.hairLevel + 1);
    for (const points of locks.slice(4 - reach, 5 + reach)) {
      const spine = new THREE.CatmullRomCurve3(points.map(([x,y,z]) => new THREE.Vector3(x,y,z)));
      const geometry = new THREE.TubeGeometry(spine, 24, 1, 10, false);
      const pos = geometry.attributes.position;
      const vertex = new THREE.Vector3();
      for (let i = 0; i <= 24; i++) {
        const center = spine.getPointAt(i / 24);
        const k = i / 3, j = Math.min(7, Math.floor(k));
        const radius = THREE.MathUtils.lerp(points[j][3],points[j+1][3],k-j);
        for(let n=0; n<=10; n++){
          const index = i*11+n;
          vertex.fromBufferAttribute(pos,index).sub(center).multiplyScalar(radius).add(center);
          pos.setXYZ(index,vertex.x,vertex.y,vertex.z);
        }
      }
      geometry.computeVertexNormals();
      const strand = new THREE.Mesh(geometry,hairMat);
      strand.scale.setScalar(hr);
      strand.rotation.x = stage.hairLevel ? 0 : -0.42;
      hairGroup.add(strand);
    }

    if (stage.hairLevel >= 1) {
      const hairCap = new THREE.Mesh(
        new THREE.SphereGeometry(hr * 1.015, 28, 22, 0, Math.PI * 2, 0, Math.PI * (0.34 + stage.hairLevel * 0.016)),
        hairMat
      );
      hairCap.position.set(0, 0.03, -0.04);
      hairCap.rotation.x = -0.49;
      hairGroup.add(hairCap);
    }
    parts.headGroup.add(hairGroup);

    // ======================== CUERPO POR ETAPA ========================
    {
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
    const img = new Image();
    img.src = './assets/baby3d/stage-' + ['0-newborn','1-infant','2-explorer','3-sitter','4-toddler'][stage.index] + '.jpg';
    img.alt = stage.name + ' · Vista previa sin 3D';
    container.replaceChildren(img);

    document.getElementById('baby3d-stage-sub').textContent = 'Vista previa estática · 3D no disponible';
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
    const texCache = {
      skyKnit: createKnitTextures(THREE, '#b7dff2', 'rgba(58, 124, 165, 0.24)', null),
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
