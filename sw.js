// Service Worker de Elian — Web Push real (iOS PWA + Android + Desktop) y acciones directas
const SUPABASE_URL = 'https://eusrnvgokdhmmuahzcet.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_zYyrows72Inz4KJnURnQyw_kkLVPi0m';
const SW_AUTH_CACHE = 'elian-sw-auth-v1';
const APP_SHELL_CACHE = 'elian-app-shell-v1740b69706fd9cf3';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/schedule.js',
  './js/notifications.js',
  './js/inventory.js',
  './js/dashboard.js',
  './js/outbox.js',
  ...['0-newborn','1-infant','2-explorer','3-sitter','4-toddler'].map(stage => './assets/baby3d/stage-' + stage + '.jpg'),
  './js/storage.js',
  './js/charts.js',
  './js/baby3d.js',
  './js/whitenoise.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))

      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('elian-app-shell-') && k !== APP_SHELL_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Estrategia offline: Network-First para navegación HTML, Stale-While-Revalidate para estáticos locales
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Nunca cachear llamadas a Supabase, Google Drive ni APIs externas
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('__elian_sw_auth__')) return;

  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_SHELL_CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

async function saveSwAuth(payload) {
  try {
    const cache = await caches.open(SW_AUTH_CACHE);
    await cache.put(
      new Request('/__elian_sw_auth__'),
      new Response(JSON.stringify(payload || {}), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // ignorar
  }
}

async function readSwAuth() {
  try {
    const cache = await caches.open(SW_AUTH_CACHE);
    const res = await cache.match(new Request('/__elian_sw_auth__'));
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'SYNC_AUTH') {
    event.waitUntil(saveSwAuth(msg.payload));
  } else if (msg.type === 'CLEAR_AUTH') {
    event.waitUntil(saveSwAuth({}));
  }
});

// ==========================================================================
// Recepción de Web Push real desde el servidor (funciona en iPhone con app cerrada)
// ==========================================================================
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: 'Elian', body: event.data.text() };
    }
  }

  const title = data.title || 'Elian — Recordatorio';
  const baseOptions = {
    body: data.body || 'Tienes un aviso pendiente para Elian.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: data.tag || (data.doseId ? 'elian-dose-' + data.doseId : data.reminderId ? 'elian-reminder-' + data.reminderId : 'elian-push'),
    renotify: false,

    data: {
      url: data.url || './?openAlerts=1',
      actionType: data.actionType || '',
      scheduleId: data.scheduleId || '',
      doseId: data.doseId || '',
      reminderId: data.reminderId || '',
      reminderDateKey: data.reminderDateKey || '',
      title,
    },
  };

  const fullOptions = data.actionLabel
    ? {
        ...baseOptions,
        actions: [{ action: 'mark-done', title: data.actionLabel }],
      }
    : baseOptions;

  // Regla obligatoria de iOS Safari/WebKit: TODO evento 'push' DEBE mostrar una notificación visible
  event.waitUntil(
    (async () => {
      try {
        if (typeof self.navigator?.setAppBadge === 'function' && Number(data.badgeCount) > 0) {
          await self.navigator.setAppBadge(Number(data.badgeCount));
        }
      } catch {
        // ignorar si no está soportado
      }

      try {
        await self.registration.showNotification(title, fullOptions);
      } catch {
        // Fallback limpio para navegadores (ej. iOS) que rechazan 'actions'
        await self.registration.showNotification(title, baseOptions);
      }
    })()
  );
});

async function completeAlertInSupabase(data) {
  const auth = await readSwAuth();
  if (!auth?.accessToken) return false;

  const headers = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${auth.accessToken}`,
  };

  // La ventana usa el mismo control de concurrencia e inventario que el formulario.
  if (data.actionType === 'take-dose') return false;

  if (data.actionType === 'complete-reminder' && data.reminderId) {
    const getRes = await fetch(`${SUPABASE_URL}/rest/v1/elian_settings?id=eq.1&select=fixed_reminders`, {
      method: 'GET',
      headers,
    });
    if (!getRes.ok) return false;
    const rows = await getRes.json();
    const list = Array.isArray(rows?.[0]?.fixed_reminders) ? rows[0].fixed_reminders : [];
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const targetKey = data.reminderDateKey || todayKey;
    const updated = list.map((r) =>
      r.id === data.reminderId && (!r.lastCompletedDate || targetKey >= r.lastCompletedDate)
        ? { ...r, lastCompletedDate: targetKey }
        : r
    );
    const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/elian_settings?id=eq.1`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        fixed_reminders: updated,
        updated_at: new Date().toISOString(),
      }),
    });
    return patchRes.ok;
  }

  return false;
}

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {};
  const clickedAction = event.action || '';
  event.notification.close();

  if (clickedAction === 'mark-done') {
    event.waitUntil(
      (async () => {
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        if (clients.length > 0) {
          clients[0].postMessage({ type: 'COMPLETE_ALERT_FROM_NOTIF', data });
          return;
        }
        const ok = await completeAlertInSupabase(data);
        if (!ok && self.clients.openWindow) {
          const qs = new URLSearchParams({
            completeAlert: data.alertId || '',
            actionType: data.actionType || '',
            scheduleId: data.scheduleId || '',
            doseId: data.doseId || '',
            reminderId: data.reminderId || '',
          });
          await self.clients.openWindow(`./?${qs.toString()}`);
        }
      })()
    );
    return;
  }

  // Al tocar la notificación en iPhone / Android: abrir o enfocar la app en la vista de alertas
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: 'FOCUS_ALERT_FROM_NOTIF', data });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(data.url || './?openAlerts=1');
      }
    })()
  );
});
