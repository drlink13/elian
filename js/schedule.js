// ==========================================================================
// schedule.js — Utilidades de fecha, cálculo de indicaciones y motor de alertas
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getDateKey(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function toLocalDateTimeInputs(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    return {
      date: getDateKey(d),
      time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
    };
  }

  function combineDateTime(dateStr, timeStr) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const [hh, mm] = String(timeStr).split(':').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  }

  function formatTime(isoOrDate) {
    if (!isoOrDate) return '--:--';
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    return d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function formatShortDate(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    const todayKey = getDateKey(new Date());
    const dKey = getDateKey(d);
    if (dKey === todayKey) return 'Hoy';

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (dKey === getDateKey(tomorrow)) return 'Mañana';

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (dKey === getDateKey(yesterday)) return 'Ayer';

    return d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' });
  }

  function formatDurationEs(totalMinutes) {
    const abs = Math.abs(Math.round(totalMinutes));
    if (abs < 1) return 'menos de 1 minuto';
    if (abs === 1) return '1 minuto';
    if (abs < 60) return `${abs} minutos`;
    if (abs < 1440) {
      const h = Math.floor(abs / 60);
      const m = abs % 60;
      if (m === 0) return h === 1 ? '1 hora' : `${h} horas`;
      return `${h} h ${m} min`;
    }
    const days = Math.floor(abs / 1440);
    const remHours = Math.floor((abs % 1440) / 60);
    const dayLabel = days === 1 ? '1 día' : `${days} días`;
    if (remHours === 0) return dayLabel;
    return `${dayLabel} ${remHours} h`;
  }

  function normalizeOffsets(raw, fallback = [30, 0]) {
    if (!Array.isArray(raw)) return fallback.slice().sort((a, b) => b - a);
    const cleaned = Array.from(
      new Set(
        raw
          .map((n) => Math.round(Number(n)))
          .filter((n) => Number.isFinite(n) && n >= 0 && n <= 43200)
      )
    ).sort((a, b) => b - a);
    return cleaned.length > 0 ? cleaned : fallback.slice().sort((a, b) => b - a);
  }

  function formatOffsetLabel(minutes) {
    const m = Math.round(Number(minutes));
    if (m <= 0) return 'A la hora';
    if (m % 1440 === 0) {
      const d = m / 1440;
      return d === 1 ? '1 día antes' : `${d} días antes`;
    }
    if (m % 60 === 0) {
      const h = m / 60;
      return h === 1 ? '1 h antes' : `${h} h antes`;
    }
    return `${m} min antes`;
  }

  function formatOffsetsSummary(offsets) {
    const list = normalizeOffsets(offsets, []);
    if (list.length === 0) return 'Sin avisos previos';
    return list.map(formatOffsetLabel).join(', ');
  }

  function generateDoses(startISO, intervalHours, durationMode = 'days', durationValue = 1) {
    const startMs = new Date(startISO).getTime();
    const interval = Number(intervalHours);
    const durVal = durationMode === 'permanent' ? 7 : Number(durationValue);

    if (Number.isNaN(startMs) || !interval || interval <= 0 || !durVal || durVal <= 0) {
      return [];
    }

    let totalDoses;
    if (durationMode === 'permanent') {
      // Genera una ventana inicial de 7 días (se extiende automáticamente conforme avanzan los días)
      totalDoses = Math.min(Math.max(6, Math.round((7 * 24) / interval)), 60);
    } else if (durationMode === 'count') {
      totalDoses = Math.min(Math.max(1, Math.round(durVal)), 120);
    } else {
      totalDoses = Math.min(Math.max(1, Math.round((durVal * 24) / interval)), 120);
    }

    const stepMs = interval * 60 * 60 * 1000;
    const doses = [];
    for (let i = 0; i < totalDoses; i++) {
      const scheduledDate = new Date(startMs + i * stepMs);
      doses.push({
        id: uid('dose'),
        index: i + 1,
        scheduledISO: scheduledDate.toISOString(),
        status: 'pending',
        actualISO: null,
        caregiver: null,
      });
    }
    return doses;
  }

  function computeUpcomingAlerts(data, now = new Date()) {
    const nowMs = now.getTime();
    const todayKey = getDateKey(now);
    const alerts = [];
    const settings = data.settings || {};

    // 1. Alerta automática de próxima leche / fórmula (todo el día)
    if (settings.feedReminderEnabled) {
      const feedings = (data.logs || [])
        .filter((l) => l.type === 'feeding')
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      if (feedings.length > 0) {
        const lastFeed = feedings[0];
        const hours = Number(settings.feedReminderHours || 3);
        const nextMs = new Date(lastFeed.timestamp).getTime() + hours * 60 * 60 * 1000;
        const nextDate = new Date(nextMs);
        const diffMin = Math.round((nextMs - nowMs) / 60000);
        const label = settings.feedReminderLabel || 'tomar leche';
        const feedOffsets = normalizeOffsets(settings.feedNotifyOffsets, [60, 30, 0]);
        const maxOff = feedOffsets[0] || 60;

        if (diffMin < 0 || getDateKey(nextDate) === todayKey || diffMin <= maxOff) {
          let title;
          let severity = 'info';
          if (diffMin < -1) {
            title = `Atrasado hace ${formatDurationEs(diffMin)}: Elian debe ${label}`;
            severity = 'urgent';
          } else if (diffMin <= 0) {
            title = `Ahora: Elian debe ${label}`;
            severity = 'urgent';
          } else {
            title = `En ${formatDurationEs(diffMin)} debe ${label}`;
            severity = diffMin <= 30 ? 'soon' : 'info';
          }

          alerts.push({
            id: `auto_feeding_${Math.round(nextMs / 60000)}`,
            kind: 'feeding',
            title,
            subtitle: `Hora estimada ${formatTime(nextDate)} · Avisos: ${formatOffsetsSummary(feedOffsets)}`,
            diffMin,
            targetMs: nextMs,
            severity,
            notifyOffsets: feedOffsets,
            actionType: 'log-feeding',
            actionLabel: 'Registrar',
          });
        }
      }
    }

    // 2. Todas las dosis pendientes de hoy + eventos futuros dentro de su anticipación (ej. 1 día antes)
    for (const sched of data.schedules || []) {
      const schedOffsets = normalizeOffsets(sched.notifyOffsets, [30, 0]);
      const maxOff = schedOffsets[0] || 60;
      const pendingDoses = (sched.doses || [])
        .filter((d) => d.status === 'pending')
        .sort((a, b) => new Date(a.scheduledISO).getTime() - new Date(b.scheduledISO).getTime());

      for (const dose of pendingDoses) {
        const schedMs = new Date(dose.scheduledISO).getTime();
        const diffMin = Math.round((schedMs - nowMs) / 60000);

        const isToday = getDateKey(dose.scheduledISO) === todayKey;
        const isOverdue = diffMin < 0 && diffMin >= -720;
        const isWithinAnticipation = diffMin >= 0 && diffMin <= maxOff;

        if (isToday || isOverdue || isWithinAnticipation) {
          const doseInfo = sched.dosage ? ` (${sched.dosage})` : '';
          let title;
          let severity = 'info';

          if (diffMin < -1) {
            title = `Atrasada hace ${formatDurationEs(diffMin)}: ${sched.name}${doseInfo}`;
            severity = 'urgent';
          } else if (diffMin <= 0) {
            title = `Toca ahora: ${sched.name}${doseInfo}`;
            severity = 'urgent';
          } else {
            title = `En ${formatDurationEs(diffMin)} toca ${sched.name}${doseInfo}`;
            severity = diffMin <= 30 ? 'soon' : 'info';
          }

          const isSingle = sched.doses.length === 1;
          alerts.push({
            id: `dose_${sched.id}_${dose.id}`,
            kind: 'dose',
            title,
            subtitle: `${isSingle ? 'Evento' : `Dosis #${dose.index}`} · ${formatShortDate(
              dose.scheduledISO
            )} ${formatTime(dose.scheduledISO)} · Avisos: ${formatOffsetsSummary(schedOffsets)}`,
            diffMin,
            targetMs: schedMs,
            severity,
            notifyOffsets: schedOffsets,
            actionType: 'take-dose',
            actionLabel: isSingle ? 'Hecho' : 'Tomada',
            scheduleId: sched.id,
            doseId: dose.id,
          });
        }
      }
    }

    // 3. Todos los recordatorios diarios fijos pendientes de todo el día
    for (const rem of settings.fixedReminders || []) {
      if (!rem.time || rem.lastCompletedDate === todayKey) continue;
      const targetDate = combineDateTime(todayKey, rem.time);
      const targetMs = targetDate.getTime();
      const diffMin = Math.round((targetMs - nowMs) / 60000);
      const remOffsets = normalizeOffsets(rem.notifyOffsets, [60, 30, 0]);

      let title;
      let severity = 'info';
      if (diffMin < -1) {
        title = `Pendiente hace ${formatDurationEs(diffMin)}: ${rem.title}`;
        severity = 'urgent';
      } else if (diffMin <= 0) {
        title = `Ahora: ${rem.title}`;
        severity = 'urgent';
      } else {
        title = `En ${formatDurationEs(diffMin)}: ${rem.title}`;
        severity = diffMin <= 30 ? 'soon' : 'info';
      }

      alerts.push({
        id: `rem_${rem.id}_${todayKey}`,
        kind: 'reminder',
        title,
        subtitle: `Diario ${rem.time} · Avisos: ${formatOffsetsSummary(remOffsets)}`,
        diffMin,
        targetMs,
        severity,
        notifyOffsets: remOffsets,
        actionType: 'complete-reminder',
        actionLabel: 'Listo',
        reminderId: rem.id,
      });
    }

    alerts.sort((a, b) => a.diffMin - b.diffMin);
    return alerts;
  }

  CB.schedule = {
    uid,
    getDateKey,
    toLocalDateTimeInputs,
    combineDateTime,
    formatTime,
    formatShortDate,
    formatDurationEs,
    normalizeOffsets,
    formatOffsetLabel,
    formatOffsetsSummary,
    generateDoses,
    computeUpcomingAlerts,
  };
})(window);
