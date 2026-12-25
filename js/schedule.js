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
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    if (m === 0) return h === 1 ? '1 hora' : `${h} horas`;
    return `${h} h ${m} min`;
  }

  /**
   * Calcula todas las tomas programadas a partir de fecha/hora de inicio,
   * intervalo en horas y duración (días o cantidad exacta de tomas).
   */
  function generateDoses(startISO, intervalHours, durationMode = 'days', durationValue = 1) {
    const startMs = new Date(startISO).getTime();
    const interval = Number(intervalHours);
    const durVal = Number(durationValue);

    if (Number.isNaN(startMs) || !interval || interval <= 0 || !durVal || durVal <= 0) {
      return [];
    }

    let totalDoses;
    if (durationMode === 'count') {
      totalDoses = Math.min(Math.max(1, Math.round(durVal)), 120);
    } else {
      // Ej: 1 día cada 4 horas desde las 03:00 -> 6 tomas (03, 07, 11, 15, 19, 23)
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
        status: 'pending', // 'pending' | 'taken' | 'missed'
        actualISO: null,
        caregiver: null,
      });
    }
    return doses;
  }

  /**
   * Calcula alertas activas y próximas: alimentación automática,
   * dosis de indicaciones médicas y recordatorios diarios fijos.
   */
  function computeUpcomingAlerts(data, now = new Date()) {
    const nowMs = now.getTime();
    const alerts = [];
    const settings = data.settings || {};
    const windowMin = Number(settings.alertWindowMinutes || 60);

    // 1. Alerta automática de próxima leche / fórmula
    if (settings.feedReminderEnabled) {
      const feedings = (data.logs || [])
        .filter((l) => l.type === 'feeding')
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      if (feedings.length > 0) {
        const lastFeed = feedings[0];
        const hours = Number(settings.feedReminderHours || 3);
        const nextMs = new Date(lastFeed.timestamp).getTime() + hours * 60 * 60 * 1000;
        const diffMin = Math.round((nextMs - nowMs) / 60000);
        const label = settings.feedReminderLabel || 'tomar leche';

        if (diffMin <= Math.max(windowMin, 180)) {
          let title;
          let severity = 'info';
          if (diffMin < -1) {
            title = `¡Atrasado hace ${formatDurationEs(diffMin)}! Debe ${label}`;
            severity = 'urgent';
          } else if (diffMin <= 0) {
            title = `¡Es hora! Debe ${label} ahora`;
            severity = 'urgent';
          } else {
            title = `En ${formatDurationEs(diffMin)} debe ${label}`;
            severity = diffMin <= 25 ? 'soon' : 'info';
          }

          alerts.push({
            id: 'auto_feeding_next',
            kind: 'feeding',
            icon: '🍼',
            title,
            subtitle: `Hora estimada: ${formatTime(new Date(nextMs))} (cada ${hours} h desde las ${formatTime(
              lastFeed.timestamp
            )})`,
            diffMin,
            targetMs: nextMs,
            severity,
            actionType: 'log-feeding',
            actionLabel: 'Registrar toma',
          });
        }
      }
    }

    // 2. Dosis pendientes de indicaciones médicas / horarios calculados
    for (const sched of data.schedules || []) {
      const pendingDoses = (sched.doses || [])
        .filter((d) => d.status === 'pending')
        .sort((a, b) => new Date(a.scheduledISO).getTime() - new Date(b.scheduledISO).getTime());

      let includedForThisSchedule = 0;
      for (const dose of pendingDoses) {
        const schedMs = new Date(dose.scheduledISO).getTime();
        const diffMin = Math.round((schedMs - nowMs) / 60000);

        const isOverdue = diffMin < 0 && diffMin >= -720;
        const isInWindow = diffMin >= 0 && diffMin <= windowMin;
        const isNextSoon = includedForThisSchedule === 0 && diffMin > windowMin && diffMin <= 240;

        if (isOverdue || isInWindow || isNextSoon) {
          includedForThisSchedule++;
          const icon = sched.category === 'feeding' ? '🍼' : sched.category === 'care' ? '🩺' : '💊';
          const doseInfo = sched.dosage ? ` (${sched.dosage})` : '';
          let title;
          let severity = 'info';

          if (diffMin < -1) {
            title = `¡Atrasada hace ${formatDurationEs(diffMin)}! ${sched.name}${doseInfo}`;
            severity = 'urgent';
          } else if (diffMin <= 0) {
            title = `¡Toca ahora! ${sched.name}${doseInfo}`;
            severity = 'urgent';
          } else {
            title = `En ${formatDurationEs(diffMin)} toca ${sched.name}${doseInfo}`;
            severity = diffMin <= 25 ? 'soon' : 'info';
          }

          alerts.push({
            id: `dose_${sched.id}_${dose.id}`,
            kind: 'dose',
            icon,
            title,
            subtitle: `Dosis #${dose.index} programada: ${formatShortDate(dose.scheduledISO)} ${formatTime(
              dose.scheduledISO
            )}`,
            diffMin,
            targetMs: schedMs,
            severity,
            actionType: 'take-dose',
            actionLabel: 'Marcar tomada',
            scheduleId: sched.id,
            doseId: dose.id,
          });
        }
      }
    }

    // 3. Recordatorios diarios fijos
    const todayKey = getDateKey(now);
    for (const rem of settings.fixedReminders || []) {
      if (!rem.time || rem.lastCompletedDate === todayKey) continue;
      const targetDate = combineDateTime(todayKey, rem.time);
      const targetMs = targetDate.getTime();
      const diffMin = Math.round((targetMs - nowMs) / 60000);

      if (diffMin >= -240 && diffMin <= Math.max(windowMin, 120)) {
        let title;
        let severity = 'info';
        if (diffMin < -1) {
          title = `¡Pendiente hace ${formatDurationEs(diffMin)}! ${rem.title}`;
          severity = 'urgent';
        } else if (diffMin <= 0) {
          title = `¡Es hora! ${rem.title}`;
          severity = 'urgent';
        } else {
          title = `En ${formatDurationEs(diffMin)} debe: ${rem.title}`;
          severity = diffMin <= 25 ? 'soon' : 'info';
        }

        alerts.push({
          id: `rem_${rem.id}`,
          kind: 'reminder',
          icon: '⏰',
          title,
          subtitle: `Recordatorio diario · ${rem.time}`,
          diffMin,
          targetMs,
          severity,
          actionType: 'complete-reminder',
          actionLabel: 'Listo',
          reminderId: rem.id,
        });
      }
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
    generateDoses,
    computeUpcomingAlerts,
  };
})(window);
