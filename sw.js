// Service Worker de Elian — Notificaciones persistentes (<= 15 min y atrasadas) con acción directa
const SUPABASE_URL = 'https://eusrnvgokdhmmuahzcet.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_zYyrows72Inz4KJnURnQyw_kkLVPi0m';
const SW_AUTH_CACHE = 'elian-sw-auth-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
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

async function completeAlertInSupabase(data) {
  const auth = await readSwAuth();
  if (!auth?.accessToken) return false;

  const headers = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${auth.accessToken}`,
  };

  if (data.actionType === 'take-dose' && data.doseId) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/care_doses?id=eq.${encodeURIComponent(data.doseId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        status: 'taken',
        actual_at: new Date().toISOString(),
        caregiver_name: auth.caregiverName || 'Cuidador',
      }),
    });
    return res.ok;
  }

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
    const updated = list.map((r) =>
      r.id === data.reminderId ? { ...r, lastCompletedDate: todayKey } : r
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
          // Delegar al cliente abierto para que marque en Supabase y refresque la UI al instante
          clients[0].postMessage({ type: 'COMPLETE_ALERT_FROM_NOTIF', data });
          return;
        }
        // Si la app estaba cerrada/en segundo plano sin ventana, actualizar directo en Supabase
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

  // Al tocar el cuerpo de la notificación (iPhone / Android): abrir o enfocar la app mostrando la alerta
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
        await self.clients.openWindow('./?openAlerts=1');
      }
    })()
  );
});
