(function (CB) {
  'use strict';
  CB.createNotifications = function (state, BABY_PROFILE) {
  const SENT_NOTIFS_KEY = 'elian_sent_notifs_v1';
  async function showSwNotification(title, options) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    try {
      const reg = state.swRegistration || (await navigator.serviceWorker?.ready);
      if (reg && typeof reg.showNotification === 'function') {
        try {
          await reg.showNotification(title, options);
          return true;
        } catch {
          // Algunos navegadores (ej. iOS) rechazan 'actions' o 'requireInteraction'
          const fallbackOpts = {
            body: options.body,
            tag: options.tag,
            data: options.data,
          };
          await reg.showNotification(title, fallbackOpts);
          return true;
        }
      }
    } catch {
      // fallback abajo
    }
    try {
      new Notification(title, { body: options.body, tag: options.tag });
      return true;
    } catch {
      return false;
    }
  }

  async function deliverDeviceNotification(title, body, tag = 'elian-alert') {
    return await showSwNotification(title, { body, tag, renotify: true });
  }

  async function syncPersistentNotifications(alerts) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = state.swRegistration || (await navigator.serviceWorker?.ready);
    if (!reg || typeof reg.getNotifications !== 'function') return;

    const persistAlerts = alerts.filter((a) => a.diffMin <= 15);
    const activeTags = new Set(persistAlerts.map((a) => `elian_persist_${a.id}`));

    let existing = [];
    try {
      existing = await reg.getNotifications();
    } catch {
      existing = [];
    }

    for (const n of existing) {
      if (n.tag && n.tag.startsWith('elian_persist_')) {
        if (!activeTags.has(n.tag)) {
          // Ya fue marcada como lista (aquí o por otro cuidador) -> quitar del celular
          n.close();
        }
      }
    }

    for (const a of persistAlerts) {
      const tag = `elian_persist_${a.id}`;
      const isOverdue = a.diffMin <= 0;
      const stage = isOverdue ? 'overdue' : 'within15';
      const stageKey = `${a.id}::persist_${stage}`;
      const isNewStage = !wasNotifSent(stageKey);

      // No volver a crear un aviso descartado en la misma etapa.
      if (isNewStage) {

        const title = isOverdue
          ? `ATRASADA — ${BABY_PROFILE.name}`
          : `Faltan ${Math.max(1, a.diffMin)} min — ${BABY_PROFILE.name}`;
        const sent = await showSwNotification(title, {
          body: `${a.title}\n${a.subtitle}`,
          tag,
          requireInteraction: true,
          renotify: isNewStage,
          silent: !isNewStage,
          data: {
            alertId: a.id,
            actionType: a.actionType,
            scheduleId: a.scheduleId || '',
            doseId: a.doseId || '',
            reminderId: a.reminderId || '',
            reminderDateKey: a.reminderDateKey || '',
            title: a.title,
          },
          actions: [
            {
              action: 'mark-done',
              title: a.actionLabel || 'Marcar como listo',
            },
          ],
        });
        if (sent) markNotifSent(stageKey);
      }
    }
  }

  function wasNotifSent(key) {
    try {
      const map = JSON.parse(localStorage.getItem(SENT_NOTIFS_KEY) || '{}');
      return Boolean(map[key]);
    } catch {
      return false;
    }
  }

  function markNotifSent(key) {
    try {
      const now = Date.now();
      const map = JSON.parse(localStorage.getItem(SENT_NOTIFS_KEY) || '{}');
      // Limpiar registros antiguos (> 48h)
      for (const k of Object.keys(map)) {
        if (now - Number(map[k] || 0) > 48 * 3600 * 1000) delete map[k];
      }
      map[key] = now;
      localStorage.setItem(SENT_NOTIFS_KEY, JSON.stringify(map));
    } catch {
      // ignorar
    }
  }

  const sending = new Set();
  async function notifyOnce(title, body, key) {
    if (sending.has(key) || wasNotifSent(key)) return;
    sending.add(key);
    try {
      if (await deliverDeviceNotification(title, body, key)) markNotifSent(key);
    } finally {
      sending.delete(key);
    }
  }
  return { notifyOnce, deliverDeviceNotification, syncPersistentNotifications };
  };
})(window.CuidadoBebe);
