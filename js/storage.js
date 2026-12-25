// ==========================================================================
// storage.js — Capa de datos compartida en la nube (Supabase Auth + Postgres + Realtime)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  const SUPABASE_URL = 'https://eusrnvgokdhmmuahzcet.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_zYyrows72Inz4KJnURnQyw_kkLVPi0m';
  const THEME_KEY = 'elian_theme_v2';

  const BABY_PROFILE = Object.freeze({
    name: 'Elian',
  });

  let client = null;

  function getClient() {
    if (!client) {
      if (!global.supabase || typeof global.supabase.createClient !== 'function') {
        throw new Error('No se pudo cargar la conexión con el servidor. Recarga la página.');
      }
      client = global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    }
    return client;
  }

  function usernameToEmail(raw) {
    const clean = String(raw || '')
      .trim()
      .toLowerCase();
    if (!clean) return '';
    return clean.includes('@') ? clean : `${clean}@elian.app`;
  }

  function getSavedTheme() {
    return localStorage.getItem(THEME_KEY) === 'night' ? 'night' : 'day';
  }

  function saveTheme(theme) {
    localStorage.setItem(THEME_KEY, theme === 'night' ? 'night' : 'day');
  }

  function defaultRoutineForDay() {
    return {
      bath: { done: false, timestamp: null, note: '' },
      hygiene: {
        done: false,
        timestamp: null,
        note: '',
        items: {
          face: false,
          clothes: false,
          cream: false,
          nose: false,
          nails: false,
        },
      },
    };
  }

  function ensureDayRoutine(data, dateKey) {
    if (!data.dailyRoutine[dateKey]) {
      data.dailyRoutine[dateKey] = defaultRoutineForDay();
    }
    return data.dailyRoutine[dateKey];
  }

  // ==========================================================================
  // Autenticación y Perfil de Cuidador
  // ==========================================================================
  async function fetchCaregiverProfile(userId) {
    const sb = getClient();
    const { data, error } = await sb
      .from('caregivers')
      .select('user_id, username, name, role, active')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw new Error('No se pudo validar tu perfil de cuidador.');
    if (!data || !data.active) return null;
    return {
      id: data.user_id,
      username: data.username,
      name: data.name,
      role: data.role,
      active: data.active,
    };
  }

  async function loginUser(username, password) {
    const sb = getClient();
    const email = usernameToEmail(username);
    if (!email || !password) {
      throw new Error('Ingresa tu usuario y contraseña.');
    }

    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data?.user) {
      throw new Error('Usuario o contraseña incorrectos.');
    }

    const profile = await fetchCaregiverProfile(data.user.id);
    if (!profile) {
      await sb.auth.signOut();
      throw new Error('Este usuario está desactivado o no está autorizado.');
    }
    return profile;
  }

  async function getActiveUser() {
    const sb = getClient();
    const { data } = await sb.auth.getSession();
    const userId = data?.session?.user?.id;
    if (!userId) return null;

    const profile = await fetchCaregiverProfile(userId);
    if (!profile) {
      await sb.auth.signOut();
      return null;
    }
    return profile;
  }

  async function clearSession() {
    const sb = getClient();
    await sb.auth.signOut();
  }

  async function getCurrentAccessToken() {
    const sb = getClient();
    const { data } = await sb.auth.getSession();
    return data?.session?.access_token || null;
  }

  // ==========================================================================
  // Lectura y Mapeo de Datos Compartidos de Elian
  // ==========================================================================
  function mapLogRow(row) {
    return {
      id: row.id,
      type: row.type,
      subType: row.sub_type || null,
      amount: row.amount || '',
      burp: row.type === 'gas' ? Boolean(row.gas_burp) : row.burp || 'pending',
      gas: row.type === 'gas' ? Boolean(row.gas_fart) : row.gas || 'pending',
      pee: Boolean(row.pee),
      poop: Boolean(row.poop),
      poopDetail: row.poop_detail || '',
      routineType: row.routine_type || null,
      sleepEndAt: row.sleep_end_at || null,
      sleepMinutes: row.sleep_minutes != null ? Number(row.sleep_minutes) : null,
      sleepQuality: row.sleep_quality || '',
      timestamp: row.occurred_at,
      note: row.note || '',
      caregiver: row.caregiver_name || '',
    };
  }

  async function fetchAllSharedData() {
    const sb = getClient();

    const [logsRes, routinesRes, schedsRes, dosesRes, settingsRes, photosRes, notesRes] = await Promise.all([
      sb.from('care_logs').select('*').order('occurred_at', { ascending: false }).limit(500),
      sb.from('daily_routines').select('*'),
      sb.from('care_schedules').select('*').order('created_at', { ascending: false }),
      sb.from('care_doses').select('*').order('dose_index', { ascending: true }),
      sb.from('elian_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('elian_photos').select('*').order('taken_at', { ascending: false }).limit(200),
      sb
        .from('shared_notes')
        .select('*')
        .order('done', { ascending: true })
        .order('pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(200),
    ]);

    if (logsRes.error) throw new Error(logsRes.error.message);
    if (routinesRes.error) throw new Error(routinesRes.error.message);
    if (schedsRes.error) throw new Error(schedsRes.error.message);
    if (dosesRes.error) throw new Error(dosesRes.error.message);
    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (photosRes.error) throw new Error(photosRes.error.message);
    if (notesRes.error) throw new Error(notesRes.error.message);

    const dailyRoutine = {};
    for (const r of routinesRes.data || []) {
      dailyRoutine[r.date_key] = {
        bath: {
          done: Boolean(r.bath_done),
          timestamp: r.bath_at || null,
          note: r.bath_note || '',
        },
        hygiene: {
          done: Boolean(r.hygiene_done),
          timestamp: r.hygiene_at || null,
          note: r.hygiene_note || '',
          items: {
            face: false,
            clothes: false,
            cream: false,
            nose: false,
            nails: false,
            ...(r.hygiene_items || {}),
          },
        },
      };
    }

    const dosesBySched = {};
    for (const d of dosesRes.data || []) {
      if (!dosesBySched[d.schedule_id]) dosesBySched[d.schedule_id] = [];
      dosesBySched[d.schedule_id].push({
        id: d.id,
        index: d.dose_index,
        scheduledISO: d.scheduled_at,
        status: d.status,
        actualISO: d.actual_at || null,
        caregiver: d.caregiver_name || null,
      });
    }

    const schedules = (schedsRes.data || []).map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      dosage: s.dosage || '',
      intervalHours: Number(s.interval_hours),
      startISO: s.start_at,
      durationMode: s.duration_mode,
      durationValue: Number(s.duration_value),
      notes: s.notes || '',
      createdBy: s.created_by_name || '',
      notifyOffsets: Array.isArray(s.notify_offsets) ? s.notify_offsets.map(Number) : [30, 0],
      doses: dosesBySched[s.id] || [],
    }));

    const photos = (photosRes.data || []).map((p) => ({
      id: p.id,
      logId: p.log_id || null,
      category: p.category || 'recuerdo',
      caption: p.caption || '',
      driveFileId: p.drive_file_id,
      fileName: p.drive_file_name,
      webViewLink: p.drive_web_url || '',
      thumbDataUrl: p.thumb_data_url || '',
      takenAt: p.taken_at,
      caregiver: p.caregiver_name || '',
    }));

    const mappedLogs = (logsRes.data || []).map(mapLogRow);

    // Reconciliar siempre la rutina diaria con care_logs para evitar cualquier discrepancia
    const { getDateKey } = CB.schedule;
    for (const log of mappedLogs) {
      if (log.type === 'routine' && (log.routineType === 'bath' || log.routineType === 'hygiene')) {
        const dk = getDateKey(log.timestamp);
        if (!dailyRoutine[dk]) dailyRoutine[dk] = defaultRoutineForDay();
        const slot = dailyRoutine[dk][log.routineType];
        if (!slot.done || !slot.timestamp) {
          slot.done = true;
          slot.timestamp = log.timestamp;
          slot.note = log.note || slot.note || '';
        }
      }
    }

    const notes = (notesRes.data || []).map((n) => ({
      id: n.id,
      content: n.content,
      category: n.category || 'recordatorio',
      pinned: Boolean(n.pinned),
      done: Boolean(n.done),
      authorName: n.author_name || '',
      updatedByName: n.updated_by_name || '',
      createdAt: n.created_at,
      updatedAt: n.updated_at,
    }));

    const st = settingsRes.data || {};
    return {
      baby: BABY_PROFILE.name,
      logs: mappedLogs,
      dailyRoutine,
      schedules,
      photos,
      notes,
      settings: {
        feedReminderEnabled: st.feed_reminder_enabled !== undefined ? Boolean(st.feed_reminder_enabled) : true,
        feedReminderLabel: st.feed_reminder_label || 'tomar leche',
        feedReminderHours: Number(st.feed_reminder_hours || 3),
        alertWindowMinutes: Number(st.alert_window_minutes || 60),
        feedNotifyOffsets: Array.isArray(st.feed_notify_offsets) ? st.feed_notify_offsets.map(Number) : [60, 30, 0],
        fixedReminders: Array.isArray(st.fixed_reminders) ? st.fixed_reminders : [],
      },
    };
  }

  // ==========================================================================
  // Escrituras Granulares (Seguras para múltiples celulares simultáneos)
  // ==========================================================================
  async function insertLog(entry, userId) {
    const sb = getClient();
    const row = {
      type: entry.type,
      sub_type: entry.subType || null,
      amount: entry.amount || '',
      burp: entry.type === 'feeding' ? entry.burp || 'pending' : null,
      gas: entry.type === 'feeding' ? entry.gas || 'pending' : null,
      pee: Boolean(entry.pee),
      poop: Boolean(entry.poop),
      poop_detail: entry.poopDetail || '',
      gas_burp: entry.type === 'gas' ? Boolean(entry.burp) : false,
      gas_fart: entry.type === 'gas' ? Boolean(entry.gas) : false,
      routine_type: entry.routineType || null,
      sleep_end_at: entry.type === 'sleep' ? entry.sleepEndAt || null : null,
      sleep_minutes: entry.type === 'sleep' ? Number(entry.sleepMinutes || 0) : null,
      sleep_quality: entry.type === 'sleep' ? entry.sleepQuality || null : null,
      note: entry.note || '',
      occurred_at: entry.timestamp,
      caregiver_name: entry.caregiver,
      created_by: userId || null,
    };

    const { data, error } = await sb.from('care_logs').insert(row).select('*').single();
    if (error) throw new Error(error.message);
    return mapLogRow(data);
  }

  async function updateLog(logId, patch) {
    const sb = getClient();
    const dbPatch = {};
    if (patch.timestamp !== undefined) dbPatch.occurred_at = patch.timestamp;
    if (patch.note !== undefined) dbPatch.note = patch.note;
    if (patch.subType !== undefined) dbPatch.sub_type = patch.subType;
    if (patch.amount !== undefined) dbPatch.amount = patch.amount;
    if (patch.burp !== undefined) dbPatch.burp = patch.burp;
    if (patch.gas !== undefined) dbPatch.gas = patch.gas;
    if (patch.pee !== undefined) dbPatch.pee = Boolean(patch.pee);
    if (patch.poop !== undefined) dbPatch.poop = Boolean(patch.poop);
    if (patch.poopDetail !== undefined) dbPatch.poop_detail = patch.poopDetail;
    if (patch.gasBurp !== undefined) dbPatch.gas_burp = Boolean(patch.gasBurp);
    if (patch.gasFart !== undefined) dbPatch.gas_fart = Boolean(patch.gasFart);
    if (patch.sleepEndAt !== undefined) dbPatch.sleep_end_at = patch.sleepEndAt;
    if (patch.sleepMinutes !== undefined) dbPatch.sleep_minutes = Number(patch.sleepMinutes || 0);
    if (patch.sleepQuality !== undefined) dbPatch.sleep_quality = patch.sleepQuality || null;
    if (patch.caregiver !== undefined) dbPatch.caregiver_name = patch.caregiver;

    const { error } = await sb.from('care_logs').update(dbPatch).eq('id', logId);
    if (error) throw new Error(error.message);
  }

  async function deleteLog(logId) {
    const sb = getClient();
    const { error } = await sb.from('care_logs').delete().eq('id', logId);
    if (error) throw new Error(error.message);
  }

  async function upsertDailyRoutine(dateKey, routineObj) {
    const sb = getClient();
    const row = {
      date_key: dateKey,
      bath_done: Boolean(routineObj.bath.done),
      bath_at: routineObj.bath.timestamp || null,
      bath_note: routineObj.bath.note || '',
      hygiene_done: Boolean(routineObj.hygiene.done),
      hygiene_at: routineObj.hygiene.timestamp || null,
      hygiene_note: routineObj.hygiene.note || '',
      hygiene_items: routineObj.hygiene.items || {},
      updated_at: new Date().toISOString(),
    };

    const { error } = await sb.from('daily_routines').upsert(row, { onConflict: 'date_key' });
    if (error) throw new Error(error.message);
  }

  async function updateHygieneItems(dateKey, items) {
    const sb = getClient();
    const { data: existing } = await sb
      .from('daily_routines')
      .select('date_key')
      .eq('date_key', dateKey)
      .maybeSingle();

    if (existing) {
      const { error } = await sb
        .from('daily_routines')
        .update({ hygiene_items: items, updated_at: new Date().toISOString() })
        .eq('date_key', dateKey);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await sb.from('daily_routines').insert({
        date_key: dateKey,
        hygiene_items: items,
        updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
    }
  }

  async function extendPermanentSchedules(schedules) {
    const sb = getClient();
    const nowMs = Date.now();
    const horizonMinMs = nowMs + 3 * 24 * 3600 * 1000; // si quedan menos de 3 días generados
    const horizonTargetMs = nowMs + 7 * 24 * 3600 * 1000; // extender hasta 7 días adelante
    let extendedAny = false;

    for (const sched of schedules || []) {
      if (sched.durationMode !== 'permanent') continue;
      const stepMs = Number(sched.intervalHours || 24) * 3600 * 1000;
      if (!stepMs || stepMs <= 0) continue;

      const sorted = (sched.doses || [])
        .slice()
        .sort((a, b) => new Date(a.scheduledISO).getTime() - new Date(b.scheduledISO).getTime());

      let lastMs = sorted.length > 0 ? new Date(sorted[sorted.length - 1].scheduledISO).getTime() : new Date(sched.startISO).getTime() - stepMs;
      let nextIndex = sorted.length > 0 ? Math.max(...sorted.map((d) => d.index)) + 1 : 1;

      if (lastMs >= horizonMinMs) continue;

      const newRows = [];
      let cursor = lastMs + stepMs;
      // Si el último registro quedó muy atrás, avanzar hasta ayer para no generar cientos de dosis pasadas
      const floorMs = nowMs - 24 * 3600 * 1000;
      if (cursor < floorMs) {
        const jumps = Math.floor((floorMs - cursor) / stepMs);
        cursor += jumps * stepMs;
      }

      while (cursor <= horizonTargetMs && newRows.length < 60) {
        newRows.push({
          schedule_id: sched.id,
          dose_index: nextIndex++,
          scheduled_at: new Date(cursor).toISOString(),
          status: 'pending',
        });
        cursor += stepMs;
      }

      if (newRows.length > 0) {
        const { error } = await sb.from('care_doses').insert(newRows);
        if (!error) extendedAny = true;
      }
    }
    return extendedAny;
  }

  async function createScheduleWithDoses(sched, doses) {
    const sb = getClient();
    const { data: createdSched, error: schedErr } = await sb
      .from('care_schedules')
      .insert({
        name: sched.name,
        category: sched.category,
        dosage: sched.dosage || '',
        interval_hours: sched.intervalHours,
        start_at: sched.startISO,
        duration_mode: sched.durationMode,
        duration_value: sched.durationValue,
        notes: sched.notes || '',
        created_by_name: sched.createdBy,
        notify_offsets: Array.isArray(sched.notifyOffsets) ? sched.notifyOffsets : [30, 0],
      })
      .select('*')
      .single();

    if (schedErr || !createdSched) throw new Error(schedErr?.message || 'Error guardando indicación.');

    const doseRows = doses.map((d) => ({
      schedule_id: createdSched.id,
      dose_index: d.index,
      scheduled_at: d.scheduledISO,
      status: 'pending',
    }));

    const { error: dosesErr } = await sb.from('care_doses').insert(doseRows);
    if (dosesErr) {
      await sb.from('care_schedules').delete().eq('id', createdSched.id);
      throw new Error(dosesErr.message);
    }
    return createdSched.id;
  }

  async function updateDose(doseId, { status, actualISO, caregiver }) {
    const sb = getClient();
    const { error } = await sb
      .from('care_doses')
      .update({
        status,
        actual_at: actualISO || null,
        caregiver_name: caregiver || null,
      })
      .eq('id', doseId);
    if (error) throw new Error(error.message);
  }

  async function deleteSchedule(scheduleId) {
    const sb = getClient();
    const { error } = await sb.from('care_schedules').delete().eq('id', scheduleId);
    if (error) throw new Error(error.message);
  }

  async function createSharedNote({ content, category, pinned, authorName, userId }) {
    const sb = getClient();
    const { error } = await sb.from('shared_notes').insert({
      content: String(content || '').trim(),
      category: ['recordatorio', 'compras', 'pediatra', 'nota'].includes(category) ? category : 'recordatorio',
      pinned: Boolean(pinned),
      done: false,
      author_name: authorName,
      created_by: userId || null,
    });
    if (error) throw new Error(error.message);
  }

  async function updateSharedNote(noteId, patch) {
    const sb = getClient();
    const dbPatch = { updated_at: new Date().toISOString() };
    if (patch.content !== undefined) dbPatch.content = String(patch.content).trim();
    if (patch.category !== undefined) dbPatch.category = patch.category;
    if (patch.pinned !== undefined) dbPatch.pinned = Boolean(patch.pinned);
    if (patch.done !== undefined) dbPatch.done = Boolean(patch.done);
    if (patch.updatedByName !== undefined) dbPatch.updated_by_name = patch.updatedByName;

    const { error } = await sb.from('shared_notes').update(dbPatch).eq('id', noteId);
    if (error) throw new Error(error.message);
  }

  async function deleteSharedNote(noteId) {
    const sb = getClient();
    const { error } = await sb.from('shared_notes').delete().eq('id', noteId);
    if (error) throw new Error(error.message);
  }

  async function updateSettings(settings) {
    const sb = getClient();
    const { error } = await sb
      .from('elian_settings')
      .update({
        feed_reminder_enabled: Boolean(settings.feedReminderEnabled),
        feed_reminder_label: settings.feedReminderLabel,
        feed_reminder_hours: Number(settings.feedReminderHours),
        alert_window_minutes: Number(settings.alertWindowMinutes || 60),
        feed_notify_offsets: Array.isArray(settings.feedNotifyOffsets) ? settings.feedNotifyOffsets : [60, 30, 0],
        fixed_reminders: settings.fixedReminders || [],
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
    if (error) throw new Error(error.message);
  }

  // ==========================================================================
  // Sincronización en Tiempo Real (Supabase Realtime)
  // ==========================================================================
  function subscribeSharedChanges(onChange) {
    const sb = getClient();
    let timer = null;
    const trigger = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        onChange();
      }, 280);
    };

    const channel = sb
      .channel('elian-shared-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'care_logs' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_routines' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'care_schedules' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'care_doses' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'elian_settings' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'caregivers' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'elian_photos' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_notes' }, trigger)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      sb.removeChannel(channel);
    };
  }

  // ==========================================================================
  // Gestión de Usuarios (Solo Administrador vía Edge Function segura)
  // ==========================================================================
  async function listCaregivers() {
    const sb = getClient();
    const { data, error } = await sb
      .from('caregivers')
      .select('user_id, username, name, role, active, created_at')
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map((u) => ({
      id: u.user_id,
      username: u.username,
      name: u.name,
      role: u.role,
      active: u.active,
    }));
  }

  async function invokeAdminAction(payload) {
    const sb = getClient();
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Sesión expirada. Vuelve a iniciar sesión.');

    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || 'No se pudo completar la operación.');
    }
    return json;
  }

  async function createUserByAdmin({ name, username, password, role }) {
    const res = await invokeAdminAction({ action: 'create', name, username, password, role });
    return res.user;
  }

  async function changeUserPasswordByAdmin(targetUserId, password) {
    await invokeAdminAction({ action: 'change_password', userId: targetUserId, password });
  }

  async function toggleUserActiveByAdmin(targetUserId) {
    const res = await invokeAdminAction({ action: 'toggle_active', userId: targetUserId });
    return res.user;
  }

  async function deleteUserByAdmin(targetUserId) {
    await invokeAdminAction({ action: 'delete', userId: targetUserId });
  }

  // ==========================================================================
  // Fotos de Elian en Google Drive (vía Edge Function segura drive-photos)
  // ==========================================================================
  async function invokeDriveAction(payload) {
    const sb = getClient();
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Sesión expirada. Vuelve a iniciar sesión.');

    const res = await fetch(`${SUPABASE_URL}/functions/v1/drive-photos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || 'No se pudo completar la operación con Google Drive.');
    }
    return json;
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Formato de imagen no válido.'));
        img.onload = () => resolve(img);
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderResizedDataUrl(img, maxSide, quality) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxSide || h > maxSide) {
      const ratio = Math.min(maxSide / w, maxSide / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function compressImageFile(file) {
    const img = await loadImageFromFile(file);
    const fullDataUrl = renderResizedDataUrl(img, 1600, 0.82);
    const thumbDataUrl = renderResizedDataUrl(img, 380, 0.72);
    const base64 = fullDataUrl.split(',')[1] || '';
    return { base64, mimeType: 'image/jpeg', thumbDataUrl };
  }

  async function getDriveStatus() {
    return await invokeDriveAction({ action: 'status' });
  }

  async function getDriveAdminSetup() {
    return await invokeDriveAction({ action: 'admin_get_setup' });
  }

  async function saveDriveAdminConfig(webhookUrl) {
    return await invokeDriveAction({ action: 'admin_save_config', webhookUrl });
  }

  async function uploadPhotoToDrive({ file, category, caption, logId, takenAt }) {
    const { base64, mimeType, thumbDataUrl } = await compressImageFile(file);
    const d = takenAt ? new Date(takenAt) : new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`;
    const safeCat = String(category || 'recuerdo').replace(/[^a-z0-9_-]/gi, '');
    const fileName = `Elian_${stamp}_${safeCat}.jpg`;

    const res = await invokeDriveAction({
      action: 'upload',
      base64,
      mimeType,
      fileName,
      thumbDataUrl,
      category: category || 'recuerdo',
      caption: caption || '',
      logId: logId || null,
      takenAt: d.toISOString(),
    });
    return res.photo;
  }

  async function getFullPhotoFromDrive(photoId) {
    return await invokeDriveAction({ action: 'get_full', photoId });
  }

  async function deletePhotoFromDrive(photoId) {
    return await invokeDriveAction({ action: 'delete', photoId });
  }

  // ==========================================================================
  // Recuperación única de datos guardados en localStorage antes de Supabase
  // ==========================================================================
  const LEGACY_MIGRATED_FLAG = 'elian_legacy_migrated_v1';

  function detectLegacyLocalData() {
    if (localStorage.getItem(LEGACY_MIGRATED_FLAG) === 'true') return null;

    const candidates = [];
    try {
      const v2 = localStorage.getItem('elian_shared_data_v2');
      if (v2) candidates.push(JSON.parse(v2));
    } catch {
      // ignorar
    }

    if (candidates.length === 0) {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('cuidado_bebe_data_v1_') && !k.includes('acc_demo_bebe')) {
          try {
            candidates.push(JSON.parse(localStorage.getItem(k)));
          } catch {
            // ignorar
          }
        }
      }
    }

    for (const data of candidates) {
      if (!data || typeof data !== 'object') continue;
      const logs = Array.isArray(data.logs) ? data.logs : [];
      const schedules = Array.isArray(data.schedules) ? data.schedules : [];
      const dailyRoutine = data.dailyRoutine && typeof data.dailyRoutine === 'object' ? data.dailyRoutine : {};
      const routineDays = Object.entries(dailyRoutine).filter(
        ([, r]) => r && (r.bath?.done || r.hygiene?.done)
      );
      const fixedReminders = Array.isArray(data.settings?.fixedReminders)
        ? data.settings.fixedReminders
        : [];

      if (logs.length > 0 || schedules.length > 0 || routineDays.length > 0 || fixedReminders.length > 0) {
        return {
          logs,
          schedules,
          dailyRoutine,
          routineDaysCount: routineDays.length,
          settings: data.settings || {},
          fixedReminders,
        };
      }
    }
    return null;
  }

  function dismissLegacyLocalData() {
    localStorage.setItem(LEGACY_MIGRATED_FLAG, 'true');
  }

  async function migrateLegacyLocalDataToCloud(legacy, user, currentSettings) {
    const sb = getClient();

    for (const l of legacy.logs || []) {
      await insertLog(
        {
          type: l.type,
          subType: l.subType || null,
          amount: l.amount || '',
          burp: l.burp,
          gas: l.gas,
          pee: Boolean(l.pee),
          poop: Boolean(l.poop),
          poopDetail: l.poopDetail || '',
          routineType: l.routineType || null,
          timestamp: l.timestamp || new Date().toISOString(),
          note: l.note || '',
          caregiver: l.caregiver || user.name,
        },
        user.id
      );
    }

    for (const [dateKey, routine] of Object.entries(legacy.dailyRoutine || {})) {
      if (routine && (routine.bath?.done || routine.hygiene?.done)) {
        await upsertDailyRoutine(dateKey, {
          bath: routine.bath || { done: false, timestamp: null, note: '' },
          hygiene: routine.hygiene || {
            done: false,
            timestamp: null,
            note: '',
            items: { face: false, clothes: false, cream: false, nose: false, nails: false },
          },
        });
      }
    }

    for (const s of legacy.schedules || []) {
      const { data: createdSched, error: schedErr } = await sb
        .from('care_schedules')
        .insert({
          name: s.name || 'Indicación',
          category: ['medication', 'feeding', 'care'].includes(s.category) ? s.category : 'medication',
          dosage: s.dosage || '',
          interval_hours: Number(s.intervalHours || 4),
          start_at: s.startISO || new Date().toISOString(),
          duration_mode: s.durationMode === 'count' ? 'count' : 'days',
          duration_value: Math.max(1, Number(s.durationValue || 1)),
          notes: s.notes || '',
          created_by_name: s.createdBy || user.name,
        })
        .select('id')
        .single();

      if (schedErr || !createdSched) throw new Error(schedErr?.message || 'Error migrando indicación.');

      const doseRows = (s.doses || []).map((d, idx) => ({
        schedule_id: createdSched.id,
        dose_index: d.index || idx + 1,
        scheduled_at: d.scheduledISO || new Date().toISOString(),
        status: ['pending', 'taken', 'missed'].includes(d.status) ? d.status : 'pending',
        actual_at: d.actualISO || null,
        caregiver_name: d.caregiver || null,
      }));
      if (doseRows.length > 0) {
        const { error: dErr } = await sb.from('care_doses').insert(doseRows);
        if (dErr) throw new Error(dErr.message);
      }
    }

    if ((legacy.fixedReminders || []).length > 0 || legacy.settings?.feedReminderHours) {
      const mergedFixed = [...(currentSettings?.fixedReminders || []), ...(legacy.fixedReminders || [])];
      await updateSettings({
        feedReminderEnabled:
          legacy.settings?.feedReminderEnabled !== undefined
            ? Boolean(legacy.settings.feedReminderEnabled)
            : currentSettings.feedReminderEnabled,
        feedReminderLabel: legacy.settings?.feedReminderLabel || currentSettings.feedReminderLabel,
        feedReminderHours: Number(legacy.settings?.feedReminderHours || currentSettings.feedReminderHours || 3),
        alertWindowMinutes: Number(legacy.settings?.alertWindowMinutes || currentSettings.alertWindowMinutes || 60),
        fixedReminders: mergedFixed,
      });
    }

    localStorage.setItem(LEGACY_MIGRATED_FLAG, 'true');
  }

  CB.storage = {
    BABY_PROFILE,
    ensureDayRoutine,
    getSavedTheme,
    saveTheme,
    loginUser,
    getActiveUser,
    getCurrentAccessToken,
    clearSession,
    fetchAllSharedData,
    insertLog,
    updateLog,
    deleteLog,
    upsertDailyRoutine,
    updateHygieneItems,
    extendPermanentSchedules,
    createScheduleWithDoses,
    updateDose,
    deleteSchedule,
    createSharedNote,
    updateSharedNote,
    deleteSharedNote,
    updateSettings,
    subscribeSharedChanges,
    listCaregivers,
    createUserByAdmin,
    changeUserPasswordByAdmin,
    toggleUserActiveByAdmin,
    deleteUserByAdmin,
    getDriveStatus,
    getDriveAdminSetup,
    saveDriveAdminConfig,
    uploadPhotoToDrive,
    getFullPhotoFromDrive,
    deletePhotoFromDrive,
    detectLegacyLocalData,
    dismissLegacyLocalData,
    migrateLegacyLocalDataToCloud,
  };
})(window);
