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

  CB.charts = {
    formatSleepDuration,
    buildAnalytics,
    drawSingleBarChart,
    drawGroupedBarChart,
    formatSleepRange(log) {
      const iv = getSleepIntervalMs(log);
      if (!iv) return '';
      return `${formatTime(new Date(iv.startMs))} – ${formatTime(new Date(iv.endMs))}`;
    },
  };
})(window);
