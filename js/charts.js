// ==========================================================================
// charts.js — Analítica (Diario / Semanal / Mensual) y gráficas Canvas HiDPI
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});
  const { getDateKey, formatTime } = CB.schedule;

  const DAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const MONTH_NAMES = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];

  function formatSleepDuration(totalMinutes) {
    const m = Math.max(0, Math.round(Number(totalMinutes) || 0));
    if (m === 0) return '0 min';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return `${rem} min`;
    if (rem === 0) return `${h} h`;
    return `${h} h ${rem} m`;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  }

  function addDays(date, days) {
    const d = new Date(date.getTime());
    d.setDate(d.getDate() + days);
    return d;
  }

  function getMondayOfWeek(date) {
    const d = startOfDay(date);
    const day = d.getDay(); // 0=Dom, 1=Lun ... 6=Sab
    const diff = day === 0 ? -6 : 1 - day;
    return addDays(d, diff);
  }

  function overlapMinutes(startA, endA, startB, endB) {
    const s = Math.max(startA, startB);
    const e = Math.min(endA, endB);
    return e > s ? (e - s) / 60000 : 0;
  }

  function getSleepIntervalMs(log) {
    const startMs = new Date(log.timestamp).getTime();
    if (Number.isNaN(startMs)) return null;
    let endMs;
    if (log.sleepEndAt) {
      endMs = new Date(log.sleepEndAt).getTime();
    } else {
      endMs = startMs + Number(log.sleepMinutes || 0) * 60000;
    }
    if (Number.isNaN(endMs) || endMs <= startMs) {
      const fallbackMin = Math.max(0, Number(log.sleepMinutes || 0));
      endMs = startMs + fallbackMin * 60000;
    }
    return { startMs, endMs, minutes: Math.round((endMs - startMs) / 60000) };
  }

  function buildAnalytics(data, period, anchorDate) {
    const logs = data?.logs || [];
    const routines = data?.dailyRoutine || {};
    const schedules = data?.schedules || [];
    const anchor = startOfDay(anchorDate instanceof Date ? anchorDate : new Date(anchorDate));

    let rangeStart;
    let rangeEnd; // exclusivo
    let rangeLabel = '';
    let dayDates = [];

    if (period === 'daily') {
      rangeStart = anchor;
      rangeEnd = addDays(anchor, 1);
      dayDates = [anchor];
      const todayKey = getDateKey(new Date());
      const anchorKey = getDateKey(anchor);
      const formatted = anchor.toLocaleDateString('es-CL', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      rangeLabel = anchorKey === todayKey ? `Hoy · ${formatted}` : formatted;
    } else if (period === 'weekly') {
      rangeStart = getMondayOfWeek(anchor);
      rangeEnd = addDays(rangeStart, 7);
      for (let i = 0; i < 7; i++) dayDates.push(addDays(rangeStart, i));
      const lastDay = addDays(rangeStart, 6);
      rangeLabel = `${rangeStart.getDate()} ${MONTH_NAMES[rangeStart.getMonth()].slice(0, 3)} – ${lastDay.getDate()} ${MONTH_NAMES[
        lastDay.getMonth()
      ].slice(0, 3)} ${lastDay.getFullYear()}`;
    } else {
      rangeStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 0, 0, 0, 0);
      rangeEnd = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 0, 0, 0, 0);
      const daysInMonth = Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86400000);
      for (let i = 0; i < daysInMonth; i++) dayDates.push(addDays(rangeStart, i));
      rangeLabel = `${MONTH_NAMES[rangeStart.getMonth()]} ${rangeStart.getFullYear()}`;
    }

    const startMs = rangeStart.getTime();
    const endMs = rangeEnd.getTime();

    // Estadísticas por día dentro del rango
    const perDay = {};
    for (const d of dayDates) {
      const dk = getDateKey(d);
      perDay[dk] = {
        date: d,
        dateKey: dk,
        sleepMin: 0,
        sleepBlocks: 0,
        pee: 0,
        poop: 0,
        diapers: 0,
        feedings: 0,
        bathDone: Boolean(routines[dk]?.bath?.done),
        hygieneDone: Boolean(routines[dk]?.hygiene?.done),
      };
    }

    let totalSleepMin = 0;
    let totalSleepBlocks = 0;
    let totalPee = 0;
    let totalPoop = 0;
    let totalDiapers = 0;
    let totalFeedings = 0;
    const periodSleepLogs = [];

    for (const log of logs) {
      if (log.type === 'sleep') {
        const iv = getSleepIntervalMs(log);
        if (!iv || iv.minutes <= 0) continue;
        const ovTotal = overlapMinutes(iv.startMs, iv.endMs, startMs, endMs);
        if (ovTotal <= 0) continue;

        totalSleepMin += ovTotal;
        totalSleepBlocks += 1;
        periodSleepLogs.push({ ...log, computedMinutes: iv.minutes, startMs: iv.startMs, endMs: iv.endMs });

        for (const d of dayDates) {
          const ds = d.getTime();
          const de = ds + 86400000;
          const ov = overlapMinutes(iv.startMs, iv.endMs, ds, de);
          if (ov > 0) {
            const dk = getDateKey(d);
            perDay[dk].sleepMin += ov;
            perDay[dk].sleepBlocks += 1;
          }
        }
        continue;
      }

      const t = new Date(log.timestamp).getTime();
      if (Number.isNaN(t) || t < startMs || t >= endMs) continue;
      const dk = getDateKey(log.timestamp);
      const bucket = perDay[dk];
      if (!bucket) continue;

      if (log.type === 'diaper') {
        bucket.diapers += 1;
        totalDiapers += 1;
        if (log.pee) {
          bucket.pee += 1;
          totalPee += 1;
        }
        if (log.poop) {
          bucket.poop += 1;
          totalPoop += 1;
        }
      } else if (log.type === 'feeding') {
        bucket.feedings += 1;
        totalFeedings += 1;
      }
    }

    // Cumplimiento de rutina y dosis en el rango
    let bathDays = 0;
    let hygieneDays = 0;
    for (const d of dayDates) {
      const b = perDay[getDateKey(d)];
      if (b.bathDone) bathDays++;
      if (b.hygieneDone) hygieneDays++;
    }

    let dosesTotal = 0;
    let dosesTaken = 0;
    for (const sched of schedules) {
      for (const dose of sched.doses || []) {
        const dt = new Date(dose.scheduledISO).getTime();
        if (dt >= startMs && dt < endMs) {
          dosesTotal++;
          if (dose.status === 'taken') dosesTaken++;
        }
      }
    }

    // Series para gráficas según período
    let sleepChart;
    let diaperChart;

    if (period === 'daily') {
      const slots = [
        { label: '00-04', h0: 0, h1: 4 },
        { label: '04-08', h0: 4, h1: 8 },
        { label: '08-12', h0: 8, h1: 12 },
        { label: '12-16', h0: 12, h1: 16 },
        { label: '16-20', h0: 16, h1: 20 },
        { label: '20-24', h0: 20, h1: 24 },
      ];
      const sleepHours = slots.map((slot) => {
        const s0 = startMs + slot.h0 * 3600000;
        const s1 = startMs + slot.h1 * 3600000;
        let mins = 0;
        for (const sl of periodSleepLogs) {
          mins += overlapMinutes(sl.startMs, sl.endMs, s0, s1);
        }
        return Number((mins / 60).toFixed(2));
      });
      const peeSlots = new Array(6).fill(0);
      const poopSlots = new Array(6).fill(0);
      for (const log of logs) {
        if (log.type !== 'diaper') continue;
        const t = new Date(log.timestamp).getTime();
        if (t < startMs || t >= endMs) continue;
        const hr = new Date(t).getHours();
        const idx = Math.min(5, Math.floor(hr / 4));
        if (log.pee) peeSlots[idx]++;
        if (log.poop) poopSlots[idx]++;
      }

      sleepChart = {
        labels: slots.map((s) => s.label),
        values: sleepHours,
        unit: 'h',
        avgValue: null,
        dense: false,
      };
      diaperChart = {
        labels: slots.map((s) => s.label),
        seriesA: peeSlots,
        seriesB: poopSlots,
        labelA: 'Pipí',
        labelB: 'Caca',
      };
    } else if (period === 'weekly') {
      const labels = dayDates.map((d) => `${DAY_SHORT[d.getDay()]} ${d.getDate()}`);
      const sleepHours = dayDates.map((d) => Number((perDay[getDateKey(d)].sleepMin / 60).toFixed(2)));
      const activeSleepDays = sleepHours.filter((v) => v > 0).length;
      const avgHours = activeSleepDays > 0 ? totalSleepMin / 60 / activeSleepDays : 0;

      sleepChart = {
        labels,
        values: sleepHours,
        unit: 'h',
        avgValue: activeSleepDays > 0 ? Number(avgHours.toFixed(1)) : null,
        dense: false,
      };
      diaperChart = {
        labels,
        seriesA: dayDates.map((d) => perDay[getDateKey(d)].pee),
        seriesB: dayDates.map((d) => perDay[getDateKey(d)].poop),
        labelA: 'Pipí',
        labelB: 'Caca',
      };
    } else {
      // Mensual: Sueño por día del mes (barras limpias con ticks) y Pipí/Caca agrupado por semana del mes
      const sleepHours = dayDates.map((d) => Number((perDay[getDateKey(d)].sleepMin / 60).toFixed(2)));
      const activeSleepDays = sleepHours.filter((v) => v > 0).length;
      const avgHours = activeSleepDays > 0 ? totalSleepMin / 60 / activeSleepDays : 0;

      sleepChart = {
        labels: dayDates.map((d) => String(d.getDate())),
        values: sleepHours,
        unit: 'h',
        avgValue: activeSleepDays > 0 ? Number(avgHours.toFixed(1)) : null,
        dense: true,
      };

      const weekBuckets = [];
      for (let startIdx = 0; startIdx < dayDates.length; startIdx += 7) {
        const slice = dayDates.slice(startIdx, startIdx + 7);
        const firstDay = slice[0].getDate();
        const lastDay = slice[slice.length - 1].getDate();
        let pee = 0;
        let poop = 0;
        for (const d of slice) {
          const b = perDay[getDateKey(d)];
          pee += b.pee;
          poop += b.poop;
        }
        weekBuckets.push({
          label: firstDay === lastDay ? `Día ${firstDay}` : `${firstDay}–${lastDay}`,
          pee,
          poop,
        });
      }

      diaperChart = {
        labels: weekBuckets.map((w) => w.label),
        seriesA: weekBuckets.map((w) => w.pee),
        seriesB: weekBuckets.map((w) => w.poop),
        labelA: 'Pipí',
        labelB: 'Caca',
      };
    }

    const totalDays = dayDates.length;
    const daysWithAnyActivity = dayDates.filter((d) => {
      const b = perDay[getDateKey(d)];
      return b.sleepMin > 0 || b.diapers > 0 || b.feedings > 0 || b.bathDone || b.hygieneDone;
    }).length;
    const avgDivisor = period === 'daily' ? 1 : Math.max(1, daysWithAnyActivity);

    const breakdownRows = dayDates
      .map((d) => perDay[getDateKey(d)])
      .filter((row) => period === 'weekly' || row.sleepMin > 0 || row.diapers > 0 || row.feedings > 0)
      .reverse();

    periodSleepLogs.sort((a, b) => b.startMs - a.startMs);

    return {
      period,
      rangeLabel,
      totalDays,
      totals: {
        sleepMin: Math.round(totalSleepMin),
        sleepBlocks: totalSleepBlocks,
        avgSleepMinPerDay: Math.round(totalSleepMin / avgDivisor),
        pee: totalPee,
        poop: totalPoop,
        diapers: totalDiapers,
        avgPeePerDay: Number((totalPee / avgDivisor).toFixed(1)),
        avgPoopPerDay: Number((totalPoop / avgDivisor).toFixed(1)),
        feedings: totalFeedings,
        avgFeedingsPerDay: Number((totalFeedings / avgDivisor).toFixed(1)),
        bathDays,
        hygieneDays,
        dosesTotal,
        dosesTaken,
      },
      sleepChart,
      diaperChart,
      breakdownRows,
      periodSleepLogs,
    };
  }

  // ==========================================================================
  // Renderizador Canvas HiDPI (adaptado a Modo Día y Modo Noche Azul)
  // ==========================================================================
  function getChartPalette() {
    const isNight = document.documentElement.getAttribute('data-theme') === 'night';
    return {
      isNight,
      text: isNight ? '#C9DFEC' : '#4E667B',
      textStrong: isNight ? '#FFF7EA' : '#1A3D5A',
      grid: isNight ? 'rgba(183, 223, 242, 0.14)' : 'rgba(191, 165, 122, 0.25)',
      sleepBar: isNight ? '#7EC0E2' : '#3A7CA5',
      peeBar: isNight ? '#B7DFF2' : '#5EA3C4',
      poopBar: isNight ? '#D6BD94' : '#1A3D5A',
      avgLine: isNight ? '#BFA57A' : '#BFA57A',
    };
  }

  function setupCanvas(canvas, heightPx = 210) {
    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.max(260, Math.floor(rect.width || canvas.parentElement?.clientWidth || 320));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(heightPx * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${heightPx}px`;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, heightPx);
    return { ctx, width: cssWidth, height: heightPx };
  }

  function fillRoundedTopBar(ctx, x, y, w, h, r) {
    if (h <= 0 || w <= 0) return;
    const radius = Math.min(r, w / 2, h);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
  }

  function drawSingleBarChart(canvas, chart) {
    if (!canvas) return;
    const palette = getChartPalette();
    const { ctx, width, height } = setupCanvas(canvas, 215);
    const pad = { top: 24, right: 12, bottom: 32, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const values = chart.values || [];
    const labels = chart.labels || [];
    const maxRaw = Math.max(1, ...values, chart.avgValue || 0);
    const maxY = Math.ceil(maxRaw <= 4 ? maxRaw : maxRaw * 1.15);

    ctx.font = '600 11px "Plus Jakarta Sans", -apple-system, sans-serif';

    // Grid horizontal
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const val = (maxY / steps) * i;
      const y = pad.top + plotH - (val / maxY) * plotH;
      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = palette.text;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const tickLabel = val % 1 === 0 ? `${val}${chart.unit || ''}` : `${val.toFixed(1)}`;
      ctx.fillText(tickLabel, pad.left - 6, y);
    }

    // Barras
    const count = Math.max(1, values.length);
    const slotW = plotW / count;
    const barW = chart.dense ? Math.max(4, slotW * 0.68) : Math.min(34, slotW * 0.56);

    for (let i = 0; i < count; i++) {
      const val = values[i] || 0;
      const h = (val / maxY) * plotH;
      const x = pad.left + i * slotW + (slotW - barW) / 2;
      const y = pad.top + plotH - h;

      ctx.fillStyle = palette.sleepBar;
      fillRoundedTopBar(ctx, x, y, barW, h, chart.dense ? 2 : 6);

      if (!chart.dense && val > 0) {
        ctx.fillStyle = palette.textStrong;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const txt = val % 1 === 0 ? `${val}h` : `${val.toFixed(1)}h`;
        ctx.fillText(txt, x + barW / 2, y - 4);
      }

      // Etiquetas del eje X
      const showLabel =
        !chart.dense || i === 0 || i === count - 1 || (Number(labels[i]) % 5 === 0);
      if (showLabel) {
        ctx.fillStyle = palette.text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(labels[i] || '', pad.left + i * slotW + slotW / 2, pad.top + plotH + 8);
      }
    }

    // Línea punteada de promedio
    if (chart.avgValue && chart.avgValue > 0) {
      const avgY = pad.top + plotH - (chart.avgValue / maxY) * plotH;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = palette.avgLine;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pad.left, avgY);
      ctx.lineTo(pad.left + plotW, avgY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = palette.avgLine;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`Prom ${chart.avgValue} h`, pad.left + plotW, avgY - 4);
    }
  }

  function drawGroupedBarChart(canvas, chart) {
    if (!canvas) return;
    const palette = getChartPalette();
    const { ctx, width, height } = setupCanvas(canvas, 215);
    const pad = { top: 24, right: 12, bottom: 32, left: 32 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const a = chart.seriesA || [];
    const b = chart.seriesB || [];
    const labels = chart.labels || [];
    const maxRaw = Math.max(2, ...a, ...b);
    const maxY = Math.ceil(maxRaw <= 4 ? maxRaw : maxRaw * 1.15);

    ctx.font = '600 11px "Plus Jakarta Sans", -apple-system, sans-serif';

    const steps = Math.min(4, maxY);
    for (let i = 0; i <= steps; i++) {
      const val = Math.round((maxY / steps) * i);
      const y = pad.top + plotH - (val / maxY) * plotH;
      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = palette.text;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(val), pad.left - 6, y);
    }

    const count = Math.max(1, labels.length);
    const slotW = plotW / count;
    const gap = 3;
    const barW = Math.min(20, Math.max(7, (slotW * 0.68 - gap) / 2));

    for (let i = 0; i < count; i++) {
      const vA = a[i] || 0;
      const vB = b[i] || 0;
      const groupW = barW * 2 + gap;
      const startX = pad.left + i * slotW + (slotW - groupW) / 2;

      const hA = (vA / maxY) * plotH;
      const yA = pad.top + plotH - hA;
      ctx.fillStyle = palette.peeBar;
      fillRoundedTopBar(ctx, startX, yA, barW, hA, 4);
      if (vA > 0) {
        ctx.fillStyle = palette.textStrong;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(String(vA), startX + barW / 2, yA - 3);
      }

      const hB = (vB / maxY) * plotH;
      const yB = pad.top + plotH - hB;
      ctx.fillStyle = palette.poopBar;
      fillRoundedTopBar(ctx, startX + barW + gap, yB, barW, hB, 4);
      if (vB > 0) {
        ctx.fillStyle = palette.textStrong;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(String(vB), startX + barW + gap + barW / 2, yB - 3);
      }

      ctx.fillStyle = palette.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(labels[i] || '', pad.left + i * slotW + slotW / 2, pad.top + plotH + 8);
    }
  }

  // ==========================================================================
  // Curvas Oficiales OMS / MINSAL Chile (0 a 24 meses · Mediana, ±1DE, ±2DE)
  // Gráfico 1: Peso por edad (kg) · Gráfico 2: Longitud por edad (cm)
  // ==========================================================================
  const WHO_MONTHS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24];

  const WHO_CURVES = {
    weight: {
      boy: [
        [2.5, 2.9, 3.3, 3.9, 4.4],
        [3.4, 3.9, 4.5, 5.1, 5.8],
        [4.3, 4.9, 5.6, 6.3, 7.1],
        [5.0, 5.7, 6.4, 7.2, 8.0],
        [5.6, 6.2, 7.0, 7.8, 8.7],
        [6.0, 6.7, 7.5, 8.4, 9.3],
        [6.4, 7.1, 7.9, 8.8, 9.8],
        [6.7, 7.4, 8.3, 9.2, 10.3],
        [6.9, 7.7, 8.6, 9.6, 10.7],
        [7.1, 8.0, 8.9, 9.9, 11.0],
        [7.4, 8.2, 9.2, 10.2, 11.4],
        [7.6, 8.4, 9.4, 10.5, 11.7],
        [7.7, 8.6, 9.6, 10.8, 12.0],
        [8.1, 9.0, 10.1, 11.3, 12.6],
        [8.4, 9.4, 10.5, 11.7, 13.1],
        [8.8, 9.8, 10.9, 12.2, 13.7],
        [9.1, 10.1, 11.3, 12.7, 14.2],
        [9.4, 10.5, 11.8, 13.2, 14.7],
        [9.7, 10.8, 12.2, 13.6, 15.3],
      ],
      girl: [
        [2.4, 2.8, 3.2, 3.7, 4.2],
        [3.2, 3.6, 4.2, 4.8, 5.5],
        [3.9, 4.5, 5.1, 5.8, 6.6],
        [4.5, 5.2, 5.8, 6.6, 7.5],
        [5.0, 5.7, 6.4, 7.3, 8.2],
        [5.4, 6.1, 6.9, 7.8, 8.8],
        [5.7, 6.5, 7.3, 8.2, 9.3],
        [6.0, 6.8, 7.6, 8.6, 9.8],
        [6.3, 7.0, 7.9, 9.0, 10.2],
        [6.5, 7.3, 8.2, 9.3, 10.5],
        [6.7, 7.5, 8.5, 9.6, 10.9],
        [6.9, 7.7, 8.7, 9.9, 11.2],
        [7.0, 7.9, 8.9, 10.1, 11.5],
        [7.4, 8.3, 9.4, 10.6, 12.1],
        [7.7, 8.7, 9.8, 11.1, 12.6],
        [8.1, 9.1, 10.2, 11.6, 13.2],
        [8.4, 9.5, 10.6, 12.1, 13.7],
        [8.7, 9.8, 11.1, 12.5, 14.3],
        [9.0, 10.2, 11.5, 13.0, 14.8],
      ],
    },
    length: {
      boy: [
        [46.1, 48.0, 49.9, 51.8, 53.7],
        [50.8, 52.8, 54.7, 56.7, 58.6],
        [54.4, 56.4, 58.4, 60.4, 62.4],
        [57.3, 59.4, 61.4, 63.5, 65.5],
        [59.7, 61.8, 63.9, 66.0, 68.0],
        [61.7, 63.8, 65.9, 68.0, 70.1],
        [63.3, 65.5, 67.6, 69.8, 71.9],
        [64.8, 67.0, 69.2, 71.3, 73.5],
        [66.2, 68.4, 70.6, 72.8, 75.0],
        [67.5, 69.7, 72.0, 74.2, 76.5],
        [68.7, 71.0, 73.3, 75.6, 77.9],
        [69.9, 72.2, 74.5, 76.9, 79.2],
        [71.0, 73.4, 75.7, 78.1, 80.5],
        [73.1, 75.6, 78.0, 80.5, 83.0],
        [75.0, 77.6, 80.2, 82.8, 85.4],
        [76.9, 79.6, 82.3, 85.0, 87.7],
        [78.6, 81.4, 84.2, 87.0, 89.8],
        [80.2, 83.1, 86.0, 89.0, 91.9],
        [81.7, 84.8, 87.8, 90.9, 93.9],
      ],
      girl: [
        [45.4, 47.3, 49.1, 51.0, 52.9],
        [49.8, 51.7, 53.7, 55.6, 57.6],
        [53.0, 55.0, 57.1, 59.1, 61.1],
        [55.6, 57.7, 59.8, 61.9, 64.0],
        [57.8, 59.9, 62.1, 64.3, 66.4],
        [59.6, 61.8, 64.0, 66.2, 68.5],
        [61.2, 63.5, 65.7, 68.0, 70.3],
        [62.7, 65.0, 67.3, 69.6, 71.9],
        [64.0, 66.4, 68.7, 71.1, 73.5],
        [65.3, 67.7, 70.1, 72.6, 75.0],
        [66.5, 69.0, 71.5, 73.9, 76.4],
        [67.7, 70.3, 72.8, 75.3, 77.8],
        [68.9, 71.4, 74.0, 76.6, 79.2],
        [71.0, 73.7, 76.4, 79.1, 81.7],
        [73.0, 75.8, 78.6, 81.4, 84.2],
        [74.9, 77.8, 80.7, 83.6, 86.5],
        [76.7, 79.7, 82.7, 85.7, 88.7],
        [78.4, 81.5, 84.6, 87.7, 90.8],
        [80.0, 83.2, 86.4, 89.6, 92.9],
      ],
    },
  };

  function interpolateWhoBands(metric, sex, ageMonths) {
    const table = WHO_CURVES[metric]?.[sex === 'girl' ? 'girl' : 'boy'];
    if (!table) return null;
    const m = Math.max(0, Math.min(24, Number(ageMonths) || 0));
    let i = 0;
    while (i < WHO_MONTHS.length - 2 && WHO_MONTHS[i + 1] < m) i++;
    const m0 = WHO_MONTHS[i];
    const m1 = WHO_MONTHS[i + 1];
    const t = m1 > m0 ? (m - m0) / (m1 - m0) : 0;
    return table[i].map((v0, idx) => v0 + (table[i + 1][idx] - v0) * t);
  }

  function classifyWhoValue(metric, sex, ageMonths, value) {
    const bands = interpolateWhoBands(metric, sex, ageMonths);
    if (!bands || !Number.isFinite(Number(value))) return { label: '—', tone: 'normal' };
    const v = Number(value);
    const [sdM2, sdM1, med, sdP1, sdP2] = bands;
    if (v > sdP2) return { label: '> +2DE', tone: 'high' };
    if (v > sdP1) return { label: '+1DE a +2DE', tone: 'mild' };
    if (v >= sdM1) return { label: 'Mediana (Normal)', tone: 'normal' };
    if (v >= sdM2) return { label: '-1DE a -2DE', tone: 'mild' };
    return { label: '< -2DE', tone: 'low' };
  }

  function drawWhoGrowthChart(canvas, { metric = 'weight', sex = 'boy', maxMonths = 6, points = [] }) {
    if (!canvas) return;
    const isNight = document.documentElement.getAttribute('data-theme') === 'night';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(280, Math.floor(canvas.parentElement?.clientWidth || 340));
    const cssH = 252;

    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const isWeight = metric === 'weight';
    const maxM = maxMonths === 24 ? 24 : 6;
    const table = WHO_CURVES[metric][sex === 'girl' ? 'girl' : 'boy'];

    // Rango eje Y optimizado según zoom (0–6m vs 0–24m)
    const minY = isWeight ? 2 : 45;
    const maxY = isWeight ? (maxM === 6 ? 11 : 17) : maxM === 6 ? 75 : 95;
    const yStep = isWeight ? (maxM === 6 ? 1 : 2) : 5;

    const pad = { top: 18, right: 54, bottom: 32, left: 36 };
    const plotW = cssW - pad.left - pad.right;
    const plotH = cssH - pad.top - pad.bottom;

    const toX = (m) => pad.left + (Math.max(0, Math.min(maxM, m)) / maxM) * plotW;
    const toY = (v) => pad.top + plotH - ((Math.max(minY, Math.min(maxY, v)) - minY) / (maxY - minY)) * plotH;

    const gridColor = isNight ? 'rgba(183,223,242,0.12)' : 'rgba(26,61,90,0.11)';
    const gridSubColor = isNight ? 'rgba(183,223,242,0.06)' : 'rgba(26,61,90,0.055)';
    const textColor = isNight ? '#c9dfec' : '#4e667b';
    const textStrong = isNight ? '#fff7ea' : '#1a3d5a';

    // 1. Grilla vertical (meses) y horizontal (kg / cm) estilo cuaderno MINSAL
    ctx.font = '600 10px "DM Sans", sans-serif';
    for (let yv = minY; yv <= maxY; yv += yStep) {
      const y = toY(yv);
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(yv), pad.left - 6, y);
    }

    const xTickStep = maxM === 6 ? 1 : 3;
    for (let m = 0; m <= maxM; m += 1) {
      const x = toX(m);
      const isMajor = m % xTickStep === 0;
      ctx.strokeStyle = isMajor ? gridColor : gridSubColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();

      if (isMajor) {
        ctx.fillStyle = textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const lbl = m === 0 ? 'RN' : m === 12 ? '1a' : m === 24 ? '2a' : `${m}m`;
        ctx.fillText(lbl, x, pad.top + plotH + 7);
      }
    }

    // 2. Bandas suaves sombreadas entre -1DE/+1DE y -2DE/+2DE
    const sampleMonths = [];
    for (let m = 0; m <= maxM; m += maxM === 6 ? 0.25 : 0.5) sampleMonths.push(m);
    const bandSamples = sampleMonths.map((m) => ({ m, b: interpolateWhoBands(metric, sex, m) }));

    // Banda ±2DE
    ctx.beginPath();
    bandSamples.forEach((s, i) => {
      const x = toX(s.m);
      const y = toY(s.b[4]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let i = bandSamples.length - 1; i >= 0; i--) {
      ctx.lineTo(toX(bandSamples[i].m), toY(bandSamples[i].b[0]));
    }
    ctx.closePath();
    ctx.fillStyle = isNight ? 'rgba(96, 180, 232, 0.09)' : 'rgba(58, 124, 165, 0.07)';
    ctx.fill();

    // Banda ±1DE (zona óptima)
    ctx.beginPath();
    bandSamples.forEach((s, i) => {
      const x = toX(s.m);
      const y = toY(s.b[3]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let i = bandSamples.length - 1; i >= 0; i--) {
      ctx.lineTo(toX(bandSamples[i].m), toY(bandSamples[i].b[1]));
    }
    ctx.closePath();
    ctx.fillStyle = isNight ? 'rgba(45, 212, 191, 0.10)' : 'rgba(43, 122, 120, 0.09)';
    ctx.fill();

    // 3. Dibujar las 5 curvas oficiales MINSAL: -2DE (azul), -1DE (burdeo), MEDIANA (oscuro), +1DE (burdeo), +2DE (azul)
    const curveSpecs = [
      { idx: 0, label: '-2DE', color: isNight ? '#60b4e8' : '#3a7ca5', width: 1.5, dash: [4, 3] },
      { idx: 1, label: '-1DE', color: isNight ? '#d88fa8' : '#8c3b5a', width: 1.5, dash: [] },
      { idx: 2, label: 'MED', color: isNight ? '#fff7ea' : '#1a3d5a', width: 2.2, dash: [] },
      { idx: 3, label: '+1DE', color: isNight ? '#d88fa8' : '#8c3b5a', width: 1.5, dash: [] },
      { idx: 4, label: '+2DE', color: isNight ? '#60b4e8' : '#3a7ca5', width: 1.5, dash: [4, 3] },
    ];

    curveSpecs.forEach((spec) => {
      ctx.save();
      ctx.strokeStyle = spec.color;
      ctx.lineWidth = spec.width;
      ctx.setLineDash(spec.dash);
      ctx.beginPath();
      bandSamples.forEach((s, i) => {
        const x = toX(s.m);
        const y = toY(s.b[spec.idx]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();

      // Etiqueta a la derecha estilo Cuaderno MINSAL
      const endVal = bandSamples[bandSamples.length - 1].b[spec.idx];
      const endY = toY(endVal);
      ctx.fillStyle = spec.color;
      ctx.font = '800 9.5px "DM Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.label, pad.left + plotW + 6, endY);
    });

    // 4. Graficar los registros reales de Elian (ordenados por edad)
    const validPts = (points || [])
      .filter((p) => Number.isFinite(p.ageMonths) && Number.isFinite(p.value) && p.ageMonths >= 0 && p.ageMonths <= maxM)
      .sort((a, b) => a.ageMonths - b.ageMonths);

    if (validPts.length > 0) {
      // Línea conectora de Elian
      if (validPts.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#e07a22';
        ctx.lineWidth = 2.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        validPts.forEach((p, idx) => {
          const x = toX(p.ageMonths);
          const y = toY(p.value);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Puntos con halo + etiqueta en el último dato
      validPts.forEach((p, idx) => {
        const x = toX(p.ageMonths);
        const y = toY(p.value);
        const isLast = idx === validPts.length - 1;

        ctx.beginPath();
        ctx.arc(x, y, isLast ? 6.5 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = isLast ? 'rgba(224, 122, 34, 0.25)' : 'rgba(224, 122, 34, 0.16)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, isLast ? 4.2 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#e07a22';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = isNight ? '#153047' : '#ffffff';
        ctx.stroke();

        if (isLast) {
          const tag = isWeight ? `${p.value.toFixed(2)} kg` : `${p.value.toFixed(1)} cm`;
          ctx.font = '800 10.5px "DM Sans", sans-serif';
          const tw = ctx.measureText(tag).width + 12;
          const bx = Math.min(pad.left + plotW - tw - 2, Math.max(pad.left + 4, x + 8));
          const by = Math.max(pad.top + 2, y - 22);
          ctx.fillStyle = '#e07a22';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(bx, by, tw, 18, 6);
          else ctx.rect(bx, by, tw, 18);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, bx + tw / 2, by + 9.5);
        }
      });
    }

    // Título eje Y compacto
    ctx.fillStyle = textStrong;
    ctx.font = '700 10px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(isWeight ? 'kg' : 'cm', 6, 4);
  }

  CB.charts = {
    formatSleepDuration,
    buildAnalytics,
    drawSingleBarChart,
    drawGroupedBarChart,
    drawWhoGrowthChart,
    classifyWhoValue,
    formatSleepRange(log) {
      const iv = getSleepIntervalMs(log);
      if (!iv) return '';
      return `${formatTime(new Date(iv.startMs))} – ${formatTime(new Date(iv.endMs))}`;
    },
  };
})(window);
