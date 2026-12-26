// ==========================================================================
// whitenoise.js — Generador Web Audio de sonidos relajantes para recién nacido
// Sin descargas externas · Funciona offline · Ruido blanco, lluvia, útero, ventilador
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  let ctx = null;
  let currentNodes = [];
  let masterGain = null;
  let activeSound = null;
  let stopTimeout = null;
  let endAtMs = null;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) throw new Error('Tu navegador no soporta audio relajante.');
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function createNoiseBuffer(audioCtx, type) {
    const sampleRate = audioCtx.sampleRate;
    const length = sampleRate * 4;
    const buffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'white') {
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * 0.45;
    } else if (type === 'rain') {
      // Pink-ish noise suave para lluvia
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.07;
        b6 = w * 0.115926;
      }
    } else {
      // Brown noise profundo (útero / ventilador)
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * w) / 1.02;
        lastOut = data[i];
        data[i] *= 2.8;
      }
    }
    return buffer;
  }

  function stop() {
    if (stopTimeout) {
      clearTimeout(stopTimeout);
      stopTimeout = null;
    }
    for (const node of currentNodes) {
      try {
        if (typeof node.stop === 'function') node.stop();
        if (typeof node.disconnect === 'function') node.disconnect();
      } catch {
        // ignorar
      }
    }
    currentNodes = [];
    activeSound = null;
    endAtMs = null;
  }

  function start(soundType, volume = 0.45, minutes = 30, onAutoStop = null) {
    stop();
    const audioCtx = ensureContext();
    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(Math.max(0.05, Math.min(1, Number(volume) || 0.45)), audioCtx.currentTime);
    masterGain.connect(audioCtx.destination);
    currentNodes.push(masterGain);

    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, soundType);
    src.loop = true;

    const filter = audioCtx.createBiquadFilter();
    if (soundType === 'womb') {
      filter.type = 'lowpass';
      filter.frequency.value = 220;
      // Pulso rítmico suave simulando latido materno (~68 bpm)
      const lfo = audioCtx.createOscillator();
      const lfoGain = audioCtx.createGain();
      lfo.frequency.value = 1.12;
      lfoGain.gain.value = 0.16;
      lfo.connect(lfoGain);
      lfoGain.connect(masterGain.gain);
      lfo.start();
      currentNodes.push(lfo, lfoGain);
    } else if (soundType === 'fan') {
      filter.type = 'bandpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.65;
    } else if (soundType === 'rain') {
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
    } else {
      filter.type = 'lowpass';
      filter.frequency.value = 2600;
    }

    src.connect(filter);
    filter.connect(masterGain);
    src.start();
    currentNodes.push(src, filter);

    activeSound = soundType;
    const durMin = Math.max(5, Number(minutes) || 30);
    endAtMs = Date.now() + durMin * 60000;
    stopTimeout = setTimeout(() => {
      stop();
      if (typeof onAutoStop === 'function') onAutoStop();
    }, durMin * 60000);
  }

  function setVolume(vol) {
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(Math.max(0.05, Math.min(1, Number(vol) || 0.45)), ctx.currentTime, 0.08);
    }
  }

  function getState() {
    return {
      activeSound,
      remainingMin: endAtMs ? Math.max(0, Math.ceil((endAtMs - Date.now()) / 60000)) : 0,
    };
  }

  CB.whitenoise = { start, stop, setVolume, getState };
})(window);
