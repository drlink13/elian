// ==========================================================================
// storage.js — Capa de datos compartida en la nube (Supabase Auth + Postgres + Realtime)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});

  const SUPABASE_URL = 'https://eusrnvgokdhmmuahzcet.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_zYyrows72Inz4KJnURnQyw_kkLVPi0m';
  const THEME_KEY = 'elian_theme_v2';
  const SHARED_CACHE_KEY = 'elian_shared_cache_v1';

  const BABY_PROFILE = Object.freeze({
    name: 'Elian',
  });

  function saveSharedDataCache(data) {
    if (!data || typeof data !== 'object') return;
    try {
      const compact = {
        ...data,
        // Omitir thumbnails base64 en caché local para no saturar cuota de localStorage
        photos: Array.isArray(data.photos)
          ? data.photos.map((p) => ({ ...p, thumbDataUrl: '' }))
          : [],
        _cachedAt: Date.now(),
      };
      localStorage.setItem(SHARED_CACHE_KEY, JSON.stringify(compact));
    } catch {
      // Ignorar si localStorage está lleno o restringido
    }
  }

  function loadSharedDataCache() {
    try {
      const raw = localStorage.getItem(SHARED_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Array.isArray(parsed.logs) ? parsed : null;
    } catch {
      return null;
    }
  }

  function clearSharedDataCache() {
    try {
      localStorage.removeItem(SHARED_CACHE_KEY);
    } catch {
      // ignorar
    }
  }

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
      breastSide: row.breast_side || null,
      durationMinutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
      temperatureC: row.temperature_c != null ? Number(row.temperature_c) : null,
      symptoms: Array.isArray(row.symptoms) ? row.symptoms : [],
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

    const [
      logsRes,
      routinesRes,
      schedsRes,
      dosesRes,
      settingsRes,
      photosRes,
      notesRes,
      growthRes,
      milestonesRes,
      checkupsRes,
      photoCommentsRes,
      teethRes,
      vaccinesRes,
    ] = await Promise.all([
      sb.from('care_logs').select('*').order('occurred_at', { ascending: false }).limit(500),
      sb.from('daily_routines').select('*'),
      sb.from('care_schedules').select('*').order('created_at', { ascending: false }),
      sb.from('care_doses').select('*').order('dose_index', { ascending: true }),
      sb.from('elian_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('elian_photos').select('*').order('taken_at', { ascending: false }).limit(300),
      sb
        .from('shared_notes')
        .select('*')
        .order('done', { ascending: true })
        .order('pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(200),
      sb.from('growth_records').select('*').order('measured_at', { ascending: false }).limit(100),
      sb.from('baby_milestones').select('*').order('id', { ascending: true }),
      sb.from('baby_checkups').select('*').order('target_days', { ascending: true }),
      sb.from('photo_comments').select('*').order('created_at', { ascending: true }).limit(500),
      sb.from('baby_teeth').select('*').order('arch', { ascending: false }).order('position_index', { ascending: true }),
      sb.from('baby_vaccines').select('*').order('target_months', { ascending: true }).order('sort_order', { ascending: true }),
    ]);

    if (logsRes.error) throw new Error(logsRes.error.message);
    if (routinesRes.error) throw new Error(routinesRes.error.message);
    if (schedsRes.error) throw new Error(schedsRes.error.message);
    if (dosesRes.error) throw new Error(dosesRes.error.message);
    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (photosRes.error) throw new Error(photosRes.error.message);
    if (notesRes.error) throw new Error(notesRes.error.message);
    if (growthRes.error) throw new Error(growthRes.error.message);
    if (milestonesRes.error) throw new Error(milestonesRes.error.message);
    if (checkupsRes.error) throw new Error(checkupsRes.error.message);
    if (photoCommentsRes.error) throw new Error(photoCommentsRes.error.message);
    if (teethRes.error) throw new Error(teethRes.error.message);
    if (vaccinesRes.error) throw new Error(vaccinesRes.error.message);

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
        inventoryChange: d.inventory_change || null,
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
      mediaType: p.media_type === 'video' ? 'video' : 'photo',
      mimeType: p.mime_type || 'image/jpeg',
      storagePath: p.storage_path || null,
      durationSeconds: p.duration_seconds != null ? Number(p.duration_seconds) : null,
      fileSize: p.file_size != null ? Number(p.file_size) : null,
      driveFileId: p.drive_file_id || null,
      fileName: p.drive_file_name || '',
      webViewLink: p.drive_web_url || '',
      thumbDataUrl: p.thumb_data_url || '',
      reactions: p.reactions && typeof p.reactions === 'object' ? p.reactions : {},
      takenAt: p.taken_at,
      caregiver: p.caregiver_name || '',
    }));

    const photoCommentsByPhoto = {};
    for (const pc of photoCommentsRes.data || []) {
      if (!photoCommentsByPhoto[pc.photo_id]) photoCommentsByPhoto[pc.photo_id] = [];
      photoCommentsByPhoto[pc.photo_id].push({
        id: pc.id,
        photoId: pc.photo_id,
        comment: pc.comment,
        authorName: pc.author_name || 'Familiar',
        createdAt: pc.created_at,
      });
    }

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

    const growth = (growthRes.data || []).map((g) => ({
      id: g.id,
      measuredAt: g.measured_at,
      weightKg: g.weight_kg != null ? Number(g.weight_kg) : null,
      heightCm: g.height_cm != null ? Number(g.height_cm) : null,
      headCm: g.head_cm != null ? Number(g.head_cm) : null,
      note: g.note || '',
      caregiver: g.caregiver_name || '',
    }));

    const milestones = (milestonesRes.data || []).map((m) => ({
      id: m.id,
      key: m.milestone_key,
      title: m.title,
      ageRange: m.age_range || '',
      achieved: Boolean(m.achieved),
      achievedAt: m.achieved_at || null,
      note: m.note || '',
      caregiver: m.caregiver_name || '',
    }));

    const checkups = (checkupsRes.data || []).map((c) => ({
      id: c.id,
      key: c.checkup_key,
      title: c.title,
      category: c.category || 'control',
      targetAgeLabel: c.target_age_label || '',
      targetDays: Number(c.target_days || 0),
      description: c.description || '',
      done: Boolean(c.done),
      doneDate: c.done_date || null,
      note: c.note || '',
      caregiver: c.caregiver_name || '',
    }));

    const teeth = (teethRes.data || []).map((t) => ({
      id: t.id,
      code: t.tooth_code,
      arch: t.arch,
      positionIndex: Number(t.position_index),
      name: t.name,
      typicalAge: t.typical_age || '',
      erupted: Boolean(t.erupted),
      eruptedAt: t.erupted_at || null,
      note: t.note || '',
      caregiver: t.caregiver_name || '',
    }));

    const vaccines = (vaccinesRes.data || []).map((v) => ({
      id: v.id,
      key: v.vaccine_key || '',
      name: v.vaccine_name,
      protects: v.protects || '',
      doseLabel: v.dose_label || '1ª dosis',
      ageLabel: v.age_label || '',
      targetMonths: Number(v.target_months || 0),
      sortOrder: Number(v.sort_order || 100),
      optionalPremature: Boolean(v.optional_premature),
      applied: Boolean(v.applied),
      appliedDate: v.applied_date || null,
      lotNumber: v.lot_number || '',
      note: v.note || '',
      caregiver: v.caregiver_name || '',
    }));

    const st = settingsRes.data || {};
    const rawSupplies = st.supplies && typeof st.supplies === 'object' ? st.supplies : {};
    // Estructura v2: listas separadas por marca/talla y sin datos imaginarios por defecto
    const normalizeDiaperItem = (d, idx) => ({
      id: String(d.id || `dip_${idx + 1}`),
      brand: String(d.brand || '').trim(),
      size: String(d.size || 'RN').trim() || 'RN',
      openCount: Math.max(0, Math.round(Number(d.openCount ?? 0))),
      closedPacks: Math.max(0, Math.round(Number(d.closedPacks ?? 0))),
      packSize: Math.max(1, Math.round(Number(d.packSize || 40))),
      lowThreshold: Math.max(1, Math.round(Number(d.lowThreshold || 15))),
    });
    const normalizeWipesItem = (w, idx) => ({
      id: String(w.id || `wip_${idx + 1}`),
      brand: String(w.brand || '').trim(),
      openCount: Math.max(0, Math.round(Number(w.openCount ?? 0))),
      closedPacks: Math.max(0, Math.round(Number(w.closedPacks ?? 0))),
      packSize: Math.max(1, Math.round(Number(w.packSize || 60))),
      lowThreshold: Math.max(1, Math.round(Number(w.lowThreshold || 20))),
    });
    const normalizeFormulaItem = (f, idx) => ({
      id: String(f.id || `frm_${idx + 1}`),
      brand: String(f.brand || 'Fórmula').trim() || 'Fórmula',
      openRemainingGr: Math.max(0, Math.round(Number(f.openRemainingGr ?? 0) * 10) / 10),
      closedCans: Math.max(0, Math.round(Number(f.closedCans ?? 0))),
      canGrams: Math.max(50, Math.round(Number(f.canGrams || 400))),
      scoopGrams: Math.max(0.5, Math.round(Number(f.scoopGrams || 8.8) * 10) / 10),
      scoopYieldMl: Math.max(10, Math.round(Number(f.scoopYieldMl || 60))),
      lowThresholdGr: Math.max(10, Math.round(Number(f.lowThresholdGr ?? 100))),
      instructions: String(f.instructions || '').trim(),
      active: Boolean(f.active),
    });

    const supplies = {
      version: 2,
      diapers: Array.isArray(rawSupplies.diapers) ? rawSupplies.diapers.map(normalizeDiaperItem) : [],
      wipes: Array.isArray(rawSupplies.wipes) ? rawSupplies.wipes.map(normalizeWipesItem) : [],
      formulas: Array.isArray(rawSupplies.formulas) ? rawSupplies.formulas.map(normalizeFormulaItem) : [],
    };
    if (supplies.formulas.length > 0 && !supplies.formulas.some((f) => f.active)) {
      supplies.formulas[0].active = true;
    }

    const result = {
      baby: BABY_PROFILE.name,
      logs: mappedLogs,
      dailyRoutine,
      schedules,
      photos,
      photoCommentsByPhoto,
      notes,
      growth,
      milestones,
      checkups,
      teeth,
      vaccines,
      settings: {
        feedReminderEnabled: st.feed_reminder_enabled !== undefined ? Boolean(st.feed_reminder_enabled) : true,
        feedReminderLabel: st.feed_reminder_label || 'tomar leche',
        feedReminderHours: Number(st.feed_reminder_hours || 3),
        alertWindowMinutes: Number(st.alert_window_minutes || 60),
        feedNotifyOffsets: Array.isArray(st.feed_notify_offsets) ? st.feed_notify_offsets.map(Number) : [60, 30, 0],
        fixedReminders: Array.isArray(st.fixed_reminders) ? st.fixed_reminders : [],
        babyBirthDate: st.baby_birth_date || null,
        babyCard: st.baby_card && typeof st.baby_card === 'object' ? st.baby_card : {},
        activeTimers: st.active_timers && typeof st.active_timers === 'object' ? st.active_timers : {},
        lastBreastSide: st.last_breast_side || null,
        supplies,
      },
    };
    saveSharedDataCache(result);
    return result;
  }

  // Refresco granular: solo vuelve a consultar las tablas que cambiaron en Realtime
  async function fetchPartialSharedData(currentData, tables = []) {
    if (!currentData || !Array.isArray(tables) || tables.length === 0) {
      return fetchAllSharedData();
    }
    const set = new Set(tables);
    const sb = getClient();
    const next = { ...currentData };
    const tasks = [];

    const needLogsOrRoutine = set.has('care_logs') || set.has('daily_routines');
    if (needLogsOrRoutine) {
      tasks.push(
        Promise.all([
          set.has('care_logs')
            ? sb.from('care_logs').select('*').order('occurred_at', { ascending: false }).limit(500)
            : Promise.resolve(null),
          set.has('daily_routines') ? sb.from('daily_routines').select('*') : Promise.resolve(null),
        ]).then(([logsRes, routinesRes]) => {
          if (logsRes?.error) throw new Error(logsRes.error.message);
          if (routinesRes?.error) throw new Error(routinesRes.error.message);
          if (logsRes) next.logs = (logsRes.data || []).map(mapLogRow);
          let dailyRoutine = next.dailyRoutine ? { ...next.dailyRoutine } : {};
          if (routinesRes) {
            dailyRoutine = {};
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
          }
          const { getDateKey } = CB.schedule;
          for (const log of next.logs || []) {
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
          next.dailyRoutine = dailyRoutine;
        })
      );
    }

    if (set.has('care_schedules') || set.has('care_doses')) {
      tasks.push(
        Promise.all([
          sb.from('care_schedules').select('*').order('created_at', { ascending: false }),
          sb.from('care_doses').select('*').order('dose_index', { ascending: true }),
        ]).then(([schedsRes, dosesRes]) => {
          if (schedsRes.error) throw new Error(schedsRes.error.message);
          if (dosesRes.error) throw new Error(dosesRes.error.message);
          const dosesBySched = {};
          for (const d of dosesRes.data || []) {
            if (!dosesBySched[d.schedule_id]) dosesBySched[d.schedule_id] = [];
            dosesBySched[d.schedule_id].push({
              id: d.id,
              index: d.dose_index,
              scheduledISO: d.scheduled_at,
              status: d.status,
              actualISO: d.actual_at || null,
              inventoryChange: d.inventory_change || null,
              caregiver: d.caregiver_name || null,
            });
          }
          next.schedules = (schedsRes.data || []).map((s) => ({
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
        })
      );
    }

    if (set.has('elian_photos')) {
      tasks.push(
        sb
          .from('elian_photos')
          .select('*')
          .order('taken_at', { ascending: false })
          .limit(300)
          .then((photosRes) => {
            if (photosRes.error) throw new Error(photosRes.error.message);
            next.photos = (photosRes.data || []).map((p) => ({
              id: p.id,
              logId: p.log_id || null,
              category: p.category || 'recuerdo',
              caption: p.caption || '',
              mediaType: p.media_type === 'video' ? 'video' : 'photo',
              mimeType: p.mime_type || 'image/jpeg',
              storagePath: p.storage_path || null,
              durationSeconds: p.duration_seconds != null ? Number(p.duration_seconds) : null,
              fileSize: p.file_size != null ? Number(p.file_size) : null,
              driveFileId: p.drive_file_id || null,
              fileName: p.drive_file_name || '',
              webViewLink: p.drive_web_url || '',
              thumbDataUrl: p.thumb_data_url || '',
              reactions: p.reactions && typeof p.reactions === 'object' ? p.reactions : {},
              takenAt: p.taken_at,
              caregiver: p.caregiver_name || '',
            }));
          })
      );
    }

    if (set.has('photo_comments')) {
      tasks.push(
        sb
          .from('photo_comments')
          .select('*')
          .order('created_at', { ascending: true })
          .limit(500)
          .then((photoCommentsRes) => {
            if (photoCommentsRes.error) throw new Error(photoCommentsRes.error.message);
            const photoCommentsByPhoto = {};
            for (const pc of photoCommentsRes.data || []) {
              if (!photoCommentsByPhoto[pc.photo_id]) photoCommentsByPhoto[pc.photo_id] = [];
              photoCommentsByPhoto[pc.photo_id].push({
                id: pc.id,
                photoId: pc.photo_id,
                comment: pc.comment,
                authorName: pc.author_name || 'Familiar',
                createdAt: pc.created_at,
              });
            }
            next.photoCommentsByPhoto = photoCommentsByPhoto;
          })
      );
    }

    if (set.has('shared_notes')) {
      tasks.push(
        sb
          .from('shared_notes')
          .select('*')
          .order('done', { ascending: true })
          .order('pinned', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(200)
          .then((notesRes) => {
            if (notesRes.error) throw new Error(notesRes.error.message);
            next.notes = (notesRes.data || []).map((n) => ({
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
          })
      );
    }

    if (set.has('growth_records')) {
      tasks.push(
        sb
          .from('growth_records')
          .select('*')
          .order('measured_at', { ascending: false })
          .limit(100)
          .then((growthRes) => {
            if (growthRes.error) throw new Error(growthRes.error.message);
            next.growth = (growthRes.data || []).map((g) => ({
              id: g.id,
              measuredAt: g.measured_at,
              weightKg: g.weight_kg != null ? Number(g.weight_kg) : null,
              heightCm: g.height_cm != null ? Number(g.height_cm) : null,
              headCm: g.head_cm != null ? Number(g.head_cm) : null,
              note: g.note || '',
              caregiver: g.caregiver_name || '',
            }));
          })
      );
    }

    if (set.has('baby_milestones')) {
      tasks.push(
        sb
          .from('baby_milestones')
          .select('*')
          .order('id', { ascending: true })
          .then((milestonesRes) => {
            if (milestonesRes.error) throw new Error(milestonesRes.error.message);
            next.milestones = (milestonesRes.data || []).map((m) => ({
              id: m.id,
              key: m.milestone_key,
              title: m.title,
              ageRange: m.age_range || '',
              achieved: Boolean(m.achieved),
              achievedAt: m.achieved_at || null,
              note: m.note || '',
              caregiver: m.caregiver_name || '',
            }));
          })
      );
    }

    if (set.has('baby_checkups')) {
      tasks.push(
        sb
          .from('baby_checkups')
          .select('*')
          .order('target_days', { ascending: true })
          .then((checkupsRes) => {
            if (checkupsRes.error) throw new Error(checkupsRes.error.message);
            next.checkups = (checkupsRes.data || []).map((c) => ({
              id: c.id,
              key: c.checkup_key,
              title: c.title,
              category: c.category || 'control',
              targetAgeLabel: c.target_age_label || '',
              targetDays: Number(c.target_days || 0),
              description: c.description || '',
              done: Boolean(c.done),
              doneDate: c.done_date || null,
              note: c.note || '',
              caregiver: c.caregiver_name || '',
            }));
          })
      );
    }

    if (set.has('baby_teeth')) {
      tasks.push(
        sb
          .from('baby_teeth')
          .select('*')
          .order('arch', { ascending: false })
          .order('position_index', { ascending: true })
          .then((teethRes) => {
            if (teethRes.error) throw new Error(teethRes.error.message);
            next.teeth = (teethRes.data || []).map((t) => ({
              id: t.id,
              code: t.tooth_code,
              arch: t.arch,
              positionIndex: Number(t.position_index),
              name: t.name,
              typicalAge: t.typical_age || '',
              erupted: Boolean(t.erupted),
              eruptedAt: t.erupted_at || null,
              note: t.note || '',
              caregiver: t.caregiver_name || '',
            }));
          })
      );
    }

    if (set.has('baby_vaccines')) {
      tasks.push(
        sb
          .from('baby_vaccines')
          .select('*')
          .order('target_months', { ascending: true })
          .order('sort_order', { ascending: true })
          .then((vacRes) => {
            if (vacRes.error) throw new Error(vacRes.error.message);
            next.vaccines = (vacRes.data || []).map((v) => ({
              id: v.id,
              key: v.vaccine_key || '',
              name: v.vaccine_name,
              protects: v.protects || '',
              doseLabel: v.dose_label || '1ª dosis',
              ageLabel: v.age_label || '',
              targetMonths: Number(v.target_months || 0),
              sortOrder: Number(v.sort_order || 100),
              optionalPremature: Boolean(v.optional_premature),
              applied: Boolean(v.applied),
              appliedDate: v.applied_date || null,
              lotNumber: v.lot_number || '',
              note: v.note || '',
              caregiver: v.caregiver_name || '',
            }));
          })
      );
    }

    if (set.has('elian_settings')) {
      tasks.push(
        sb
          .from('elian_settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle()
          .then((settingsRes) => {
            if (settingsRes.error) throw new Error(settingsRes.error.message);
            const st = settingsRes.data || {};
            const rawSupplies = st.supplies && typeof st.supplies === 'object' ? st.supplies : {};
            const normalizeDiaperItem = (d, idx) => ({
              id: String(d.id || `dip_${idx + 1}`),
              brand: String(d.brand || '').trim(),
              size: String(d.size || 'RN').trim() || 'RN',
              openCount: Math.max(0, Math.round(Number(d.openCount ?? 0))),
              closedPacks: Math.max(0, Math.round(Number(d.closedPacks ?? 0))),
              packSize: Math.max(1, Math.round(Number(d.packSize || 40))),
              lowThreshold: Math.max(1, Math.round(Number(d.lowThreshold || 15))),
            });
            const normalizeWipesItem = (w, idx) => ({
              id: String(w.id || `wip_${idx + 1}`),
              brand: String(w.brand || '').trim(),
              openCount: Math.max(0, Math.round(Number(w.openCount ?? 0))),
              closedPacks: Math.max(0, Math.round(Number(w.closedPacks ?? 0))),
              packSize: Math.max(1, Math.round(Number(w.packSize || 60))),
              lowThreshold: Math.max(1, Math.round(Number(w.lowThreshold || 20))),
            });
            const normalizeFormulaItem = (f, idx) => ({
              id: String(f.id || `frm_${idx + 1}`),
              brand: String(f.brand || 'Fórmula').trim() || 'Fórmula',
              openRemainingGr: Math.max(0, Math.round(Number(f.openRemainingGr ?? 0) * 10) / 10),
              closedCans: Math.max(0, Math.round(Number(f.closedCans ?? 0))),
              canGrams: Math.max(50, Math.round(Number(f.canGrams || 400))),
              scoopGrams: Math.max(0.5, Math.round(Number(f.scoopGrams || 8.8) * 10) / 10),
              scoopYieldMl: Math.max(10, Math.round(Number(f.scoopYieldMl || 60))),
              lowThresholdGr: Math.max(10, Math.round(Number(f.lowThresholdGr ?? 100))),
              instructions: String(f.instructions || '').trim(),
              active: Boolean(f.active),
            });
            const supplies = {
              version: 2,
              diapers: Array.isArray(rawSupplies.diapers) ? rawSupplies.diapers.map(normalizeDiaperItem) : [],
              wipes: Array.isArray(rawSupplies.wipes) ? rawSupplies.wipes.map(normalizeWipesItem) : [],
              formulas: Array.isArray(rawSupplies.formulas) ? rawSupplies.formulas.map(normalizeFormulaItem) : [],
            };
            if (supplies.formulas.length > 0 && !supplies.formulas.some((f) => f.active)) {
              supplies.formulas[0].active = true;
            }
            next.settings = {
              feedReminderEnabled: st.feed_reminder_enabled !== undefined ? Boolean(st.feed_reminder_enabled) : true,
              feedReminderLabel: st.feed_reminder_label || 'tomar leche',
              feedReminderHours: Number(st.feed_reminder_hours || 3),
              alertWindowMinutes: Number(st.alert_window_minutes || 60),
              feedNotifyOffsets: Array.isArray(st.feed_notify_offsets) ? st.feed_notify_offsets.map(Number) : [60, 30, 0],
              fixedReminders: Array.isArray(st.fixed_reminders) ? st.fixed_reminders : [],
              babyBirthDate: st.baby_birth_date || null,
        babyCard: st.baby_card && typeof st.baby_card === 'object' ? st.baby_card : {},
              activeTimers: st.active_timers && typeof st.active_timers === 'object' ? st.active_timers : {},
              lastBreastSide: st.last_breast_side || null,
              supplies,
            };
          })
      );
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
      saveSharedDataCache(next);
    }
    return next;
  }

  // ==========================================================================
  // Escrituras Granulares (Seguras para múltiples celulares simultáneos)
  // ==========================================================================
  async function insertLog(entry, userId, requestId = null) {
    const sb = getClient();
    const row = {
      type: entry.type,
      sub_type: entry.subType || null,
      amount: entry.amount || '',
      breast_side: entry.breastSide || null,
      duration_minutes: entry.durationMinutes != null ? Number(entry.durationMinutes) : null,
      temperature_c: entry.temperatureC != null ? Number(entry.temperatureC) : null,
      symptoms: Array.isArray(entry.symptoms) ? entry.symptoms : [],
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

    if (requestId) row.id = requestId;
    const { data, error, status } = await sb.from('care_logs').insert(row).select('*').single();
    if (error?.code === '23505' && requestId) {
      const existing = await sb.from('care_logs').select('*').eq('id', requestId).eq('created_by', userId).maybeSingle();
      if (existing.data) return mapLogRow(existing.data);
    }
    if (error) throw Object.assign(new Error(error.message), { network: status === 0 });
    return mapLogRow(data);

  }

  async function updateLog(logId, patch) {
    const sb = getClient();
    const dbPatch = {};
    if (patch.timestamp !== undefined) dbPatch.occurred_at = patch.timestamp;
    if (patch.note !== undefined) dbPatch.note = patch.note;
    if (patch.subType !== undefined) dbPatch.sub_type = patch.subType;
    if (patch.amount !== undefined) dbPatch.amount = patch.amount;
    if (patch.breastSide !== undefined) dbPatch.breast_side = patch.breastSide;
    if (patch.durationMinutes !== undefined) dbPatch.duration_minutes = patch.durationMinutes != null ? Number(patch.durationMinutes) : null;
    if (patch.temperatureC !== undefined) dbPatch.temperature_c = patch.temperatureC != null ? Number(patch.temperatureC) : null;
    if (patch.symptoms !== undefined) dbPatch.symptoms = Array.isArray(patch.symptoms) ? patch.symptoms : [];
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
        if (error && error.code !== '23505') throw new Error(error.message);
        extendedAny = true;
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

  async function updateDose(doseId, { status, actualISO, caregiver, previous, formula }) {
    const sb = getClient();
    const patch = { status, actual_at: actualISO, caregiver_name: caregiver };
    const conflict = 'La dosis o el inventario cambiaron. Revisa los datos actualizados.';
    let snapshot, next, result;
    if (formula) {
      const settings = await sb.from('elian_settings').select('supplies,updated_at').eq('id', 1).single();
      if (settings.error) throw new Error(settings.error.message);
      snapshot = settings.data;
      next = structuredClone(snapshot.supplies || {});
      if (formula.refund && previous.inventoryChange) {
        result = CB.inventory.restore(next, previous.inventoryChange);
      } else if (Array.isArray(next.formulas)) {
        result = CB.inventory.adjust(next, 'formula', formula);
      }
    }
    if (result) {
      const rpc = await sb.rpc('elian_apply_dose', {
        p_id: String(doseId), p_before: previous.status, p_time: previous.actualISO || null,
        p_patch: { ...patch, inventory_change: formula.refund ? null : {
          formulaId: result.formulaId, brand: result.brand, grams: result.grams
        } }, p_stock: snapshot.supplies, p_next: next
      });
      if (!rpc.error) return result;
      // Compatibilidad con instalaciones sin la migración. Nunca reintentar un resultado incierto.
      if (rpc.error.code !== 'PGRST202') throw new Error(rpc.error.message);
    }
    let query = sb.from('care_doses').update(patch).eq('id', doseId).eq('status', previous.status);
    query = previous.actualISO ? query.eq('actual_at', previous.actualISO) : query.is('actual_at', null);
    const { data, error } = await query.select('id').maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error(conflict);
    if (result) {
      let save = sb.from('elian_settings').update({ supplies: next, updated_at: new Date().toISOString() }).eq('id', 1);
      save = snapshot.updated_at ? save.eq('updated_at', snapshot.updated_at) : save.is('updated_at', null);
      const saved = await save.select('id').maybeSingle();
      if (!saved.data || saved.error) throw new Error('Dosis guardada. Revisa el inventario, no se confirmó el ajuste.');
    }
    return result;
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

  async function updateBabyProfileAndTimers(patch) {
    const sb = getClient();
    const dbPatch = { updated_at: new Date().toISOString() };
    if (patch.babyBirthDate !== undefined) dbPatch.baby_birth_date = patch.babyBirthDate || null;
    if (patch.activeTimers !== undefined) dbPatch.active_timers = patch.activeTimers || {};
    if (patch.lastBreastSide !== undefined) dbPatch.last_breast_side = patch.lastBreastSide || null;
    const { error } = await sb.from('elian_settings').update(dbPatch).eq('id', 1);
    if (error) throw new Error(error.message);
  }

  async function insertGrowthRecord({ measuredAt, weightKg, heightCm, headCm, note, caregiver, userId }) {
    const sb = getClient();
    const { error } = await sb.from('growth_records').insert({
      measured_at: measuredAt || new Date().toISOString(),
      weight_kg: weightKg != null && weightKg !== '' ? Number(weightKg) : null,
      height_cm: heightCm != null && heightCm !== '' ? Number(heightCm) : null,
      head_cm: headCm != null && headCm !== '' ? Number(headCm) : null,
      note: String(note || '').trim(),
      caregiver_name: caregiver,
      created_by: userId || null,
    });
    if (error) throw new Error(error.message);
  }

  async function deleteGrowthRecord(id) {
    const sb = getClient();
    const { error } = await sb.from('growth_records').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  async function updateMilestone(id, { achieved, achievedAt, note, caregiverName }) {
    const sb = getClient();
    const dbPatch = {
      achieved: Boolean(achieved),
      achieved_at: achieved ? achievedAt || new Date().toISOString().slice(0, 10) : null,
      caregiver_name: achieved ? caregiverName || null : null,
      updated_at: new Date().toISOString(),
    };
    if (note !== undefined) dbPatch.note = String(note || '').trim();
    const { error } = await sb.from('baby_milestones').update(dbPatch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async function updateCheckup(id, { done, doneDate, note, caregiverName }) {
    const sb = getClient();
    const dbPatch = {
      done: Boolean(done),
      done_date: done ? doneDate || new Date().toISOString().slice(0, 10) : null,
      caregiver_name: done ? caregiverName || null : null,
      updated_at: new Date().toISOString(),
    };
    if (note !== undefined) dbPatch.note = String(note || '').trim();
    const { error } = await sb.from('baby_checkups').update(dbPatch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async function updateSupplies(supplies) {
    const sb = getClient();
    const { error } = await sb
      .from('elian_settings')
      .update({ supplies, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (error) throw new Error(error.message);
  }

  async function updateBabyCard(babyCard) {
    const sb = getClient();
    const { error } = await sb
      .from('elian_settings')
      .update({ baby_card: babyCard, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (error) throw new Error(error.message);
  }

  async function updatePhotoReactions(photoId, reactions) {
    const sb = getClient();
    const { error } = await sb.from('elian_photos').update({ reactions }).eq('id', photoId);
    if (error) throw new Error(error.message);
  }

  async function insertPhotoComment({ photoId, comment, authorName, userId }) {
    const sb = getClient();
    const { error } = await sb.from('photo_comments').insert({
      photo_id: photoId,
      comment: String(comment || '').trim().slice(0, 400),
      author_name: authorName || 'Cuidador',
      created_by: userId || null,
    });
    if (error) throw new Error(error.message);
  }

  async function deletePhotoComment(commentId) {
    const sb = getClient();
    const { error } = await sb.from('photo_comments').delete().eq('id', commentId);
    if (error) throw new Error(error.message);
  }

  async function updateTooth(id, { erupted, eruptedAt, note, caregiverName }) {
    const sb = getClient();
    const dbPatch = {
      erupted: Boolean(erupted),
      erupted_at: erupted ? eruptedAt || new Date().toISOString().slice(0, 10) : null,
      caregiver_name: erupted ? caregiverName || null : null,
      updated_at: new Date().toISOString(),
    };
    if (note !== undefined) dbPatch.note = String(note || '').trim();
    const { error } = await sb.from('baby_teeth').update(dbPatch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async function updateVaccine(id, { applied, appliedDate, lotNumber, note, caregiverName }) {
    const sb = getClient();
    const dbPatch = {
      applied: Boolean(applied),
      applied_date: applied ? appliedDate || new Date().toISOString().slice(0, 10) : null,
      lot_number: String(lotNumber || '').trim(),
      caregiver_name: applied ? caregiverName || '' : '',
      updated_at: new Date().toISOString(),
    };
    if (note !== undefined) dbPatch.note = String(note || '').trim();
    const { error } = await sb.from('baby_vaccines').update(dbPatch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async function insertVaccine({ name, protects, doseLabel, ageLabel, targetMonths, applied, appliedDate, lotNumber, note, caregiverName }) {
    const sb = getClient();
    const row = {
      vaccine_name: String(name || '').trim().toUpperCase(),
      protects: String(protects || '').trim(),
      dose_label: String(doseLabel || '1ª dosis').trim(),
      age_label: String(ageLabel || 'Extra').trim(),
      target_months: Math.max(0, Math.round(Number(targetMonths || 0))),
      sort_order: 250,
      optional_premature: false,
      applied: Boolean(applied),
      applied_date: applied ? appliedDate || new Date().toISOString().slice(0, 10) : null,
      lot_number: String(lotNumber || '').trim(),
      note: String(note || '').trim(),
      caregiver_name: applied ? caregiverName || '' : '',
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from('baby_vaccines').insert(row);
    if (error) throw new Error(error.message);
  }

  async function deleteVaccine(id) {
    const sb = getClient();
    const { error } = await sb.from('baby_vaccines').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  // ==========================================================================
  // Web Push real (iPhone PWA + Android + Desktop en segundo plano)
  // ==========================================================================
  async function invokePushAction(payload) {
    const sb = getClient();
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Sesión expirada. Vuelve a iniciar sesión.');

    const res = await fetch(`${SUPABASE_URL}/functions/v1/push-notifications`, {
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
      throw new Error(json.error || 'No se pudo conectar con el servicio de notificaciones push.');
    }
    return json;
  }

  async function getPushStatus(endpoint = '') {
    return await invokePushAction({ action: 'status', endpoint });
  }

  async function subscribeDevicePush(subscriptionJson, platform = 'web') {
    const endpoint = subscriptionJson?.endpoint || '';
    const p256dh = subscriptionJson?.keys?.p256dh || '';
    const auth = subscriptionJson?.keys?.auth || '';
    return await invokePushAction({
      action: 'subscribe',
      endpoint,
      p256dh,
      auth,
      platform,
      timezoneOffsetMin: new Date().getTimezoneOffset(),
    });
  }

  async function unsubscribeDevicePush(endpoint) {
    return await invokePushAction({ action: 'unsubscribe', endpoint });
  }

  async function sendTestPush({ endpoint = '', delaySeconds = 0 } = {}) {
    return await invokePushAction({ action: 'test_push', endpoint, delaySeconds });
  }

  // ==========================================================================
  // Sincronización en Tiempo Real (Supabase Realtime)
  // ==========================================================================
  function subscribeSharedChanges(onChange) {
    const sb = getClient();
    let timer = null;
    const pendingTables = new Set();
    const triggerFor = (tableName) => () => {
      pendingTables.add(tableName);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const changed = Array.from(pendingTables);
        pendingTables.clear();
        onChange(changed);
      }, 280);
    };

    const channel = sb
      .channel('elian-shared-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'care_logs' }, triggerFor('care_logs'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_routines' }, triggerFor('daily_routines'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'care_schedules' }, triggerFor('care_schedules'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'care_doses' }, triggerFor('care_doses'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'elian_settings' }, triggerFor('elian_settings'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'caregivers' }, triggerFor('caregivers'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'elian_photos' }, triggerFor('elian_photos'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_notes' }, triggerFor('shared_notes'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'growth_records' }, triggerFor('growth_records'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baby_milestones' }, triggerFor('baby_milestones'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baby_checkups' }, triggerFor('baby_checkups'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'photo_comments' }, triggerFor('photo_comments'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baby_teeth' }, triggerFor('baby_teeth'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baby_vaccines' }, triggerFor('baby_vaccines'))
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      pendingTables.clear();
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

  const MEDIA_BUCKET = 'elian-media';
  const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

  function isVideoFile(file) {
    if (!file) return false;
    if (String(file.type || '').toLowerCase().startsWith('video/')) return true;
    return /\.(mp4|mov|webm|m4v|3gp|ogv)$/i.test(String(file.name || ''));
  }

  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl).split(',');
    const mimeMatch = (parts[0] || '').match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(parts[1] || '');
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function extractVideoMeta(file) {
    return new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';

      let settled = false;
      let durationSeconds = null;

      const finish = (thumbDataUrl) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignorar
        }
        URL.revokeObjectURL(objectUrl);
        resolve({ thumbDataUrl: thumbDataUrl || '', durationSeconds });
      };

      const timer = setTimeout(() => finish(''), 5500);

      video.onerror = () => finish('');

      video.onloadedmetadata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          durationSeconds = Math.round(video.duration);
        }
        const seekTarget =
          Number.isFinite(video.duration) && video.duration > 0.4
            ? Math.min(0.6, video.duration / 3)
            : 0.05;
        try {
          video.currentTime = seekTarget;
        } catch {
          finish('');
        }
      };

      video.onseeked = () => {
        try {
          let w = video.videoWidth || 0;
          let h = video.videoHeight || 0;
          if (!w || !h) {
            finish('');
            return;
          }
          const maxSide = 420;
          if (w > maxSide || h > maxSide) {
            const ratio = Math.min(maxSide / w, maxSide / h);
            w = Math.max(1, Math.round(w * ratio));
            h = Math.max(1, Math.round(h * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, w, h);
          const thumb = canvas.toDataURL('image/jpeg', 0.72);
          finish(thumb);
        } catch {
          finish('');
        }
      };

      video.src = objectUrl;
    });
  }

  function guessVideoExtension(file) {
    const nameMatch = String(file.name || '').match(/\.([a-z0-9]{2,5})$/i);
    if (nameMatch) {
      const ext = nameMatch[1].toLowerCase();
      if (['mp4', 'mov', 'webm', 'm4v', '3gp', 'ogv'].includes(ext)) return ext;
    }
    const mime = String(file.type || '').toLowerCase();
    if (mime.includes('quicktime')) return 'mov';
    if (mime.includes('webm')) return 'webm';
    if (mime.includes('3gpp')) return '3gp';
    return 'mp4';
  }

  function guessVideoMimeType(file, ext) {
    const raw = String(file.type || '').toLowerCase().trim();
    const allowed = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/3gpp', 'video/ogg'];
    if (allowed.includes(raw)) return raw;
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'm4v') return 'video/x-m4v';
    if (ext === '3gp') return 'video/3gpp';
    if (ext === 'ogv') return 'video/ogg';
    return 'video/mp4';
  }

  async function uploadPhotoToDrive({ file, category, caption, logId, takenAt }) {
    const { base64, mimeType, thumbDataUrl } = await compressImageFile(file);
    const d = takenAt ? new Date(takenAt) : new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`;
    const safeCat = String(category || 'recuerdo').replace(/[^a-z0-9_-]/gi, '');
    const uniq = Math.random().toString(36).slice(2, 6);
    const fileName = `Elian_${stamp}_${safeCat}_${uniq}.jpg`;
    const driveCat = ['feeding', 'diaper', 'gas', 'routine', 'recuerdo'].includes(category)
      ? category
      : 'recuerdo';

    const res = await invokeDriveAction({
      action: 'upload',
      base64,
      mimeType,
      fileName,
      thumbDataUrl,
      category: driveCat,
      caption: caption || '',
      logId: logId || null,
      takenAt: d.toISOString(),
    });
    return res.photo;
  }

  async function uploadMediaItem({
    file,
    category = 'recuerdo',
    caption = '',
    logId = null,
    takenAt = null,
    caregiverName = 'Cuidador',
    userId = null,
    driveConfigured = false,
  }) {
    const d = takenAt ? new Date(takenAt) : new Date();
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`;
    const safeCat = ['feeding', 'diaper', 'sleep', 'gas', 'routine', 'recuerdo'].includes(category)
      ? category
      : 'recuerdo';
    const uniq = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    // 1. Videos -> Supabase Storage privado (soporta streaming nativo iOS/Android hasta 50 MB)
    if (isVideoFile(file)) {
      if (file.size > MAX_VIDEO_BYTES) {
        const mb = (file.size / (1024 * 1024)).toFixed(1);
        throw new Error(`El video pesa ${mb} MB y el máximo permitido es 50 MB.`);
      }
      const sb = getClient();
      const ext = guessVideoExtension(file);
      const mimeType = guessVideoMimeType(file, ext);
      const fileName = `Elian_${stamp}_${safeCat}_${uniq}.${ext}`;
      const storagePath = `videos/${ym}/${fileName}`;

      const { thumbDataUrl, durationSeconds } = await extractVideoMeta(file);

      const { error: upErr } = await sb.storage.from(MEDIA_BUCKET).upload(storagePath, file, {
        contentType: mimeType,
        upsert: false,
      });
      if (upErr) throw new Error(upErr.message || 'No se pudo subir el video.');

      const { data: row, error: insErr } = await sb
        .from('elian_photos')
        .insert({
          log_id: logId || null,
          category: safeCat,
          caption: String(caption || '').trim().slice(0, 300),
          media_type: 'video',
          mime_type: mimeType,
          storage_path: storagePath,
          duration_seconds: durationSeconds,
          file_size: file.size || null,
          drive_file_id: null,
          drive_file_name: fileName,
          drive_web_url: '',
          thumb_data_url: String(thumbDataUrl || '').slice(0, 120000),
          taken_at: d.toISOString(),
          caregiver_name: caregiverName,
          created_by: userId || null,
        })
        .select('*')
        .single();

      if (insErr) {
        await sb.storage.from(MEDIA_BUCKET).remove([storagePath]).catch(() => {});
        throw new Error(insErr.message || 'No se pudo registrar el video en la galería.');
      }
      return row;
    }

    // 2. Fotos -> Google Drive si está conectado; respaldo directo en Supabase Storage si no
    if (driveConfigured) {
      return await uploadPhotoToDrive({ file, category: safeCat, caption, logId, takenAt: d.toISOString() });
    }

    const sb = getClient();
    const img = await loadImageFromFile(file);
    const fullDataUrl = renderResizedDataUrl(img, 1600, 0.82);
    const thumbDataUrl = renderResizedDataUrl(img, 380, 0.72);
    const blob = dataUrlToBlob(fullDataUrl);
    const fileName = `Elian_${stamp}_${safeCat}_${uniq}.jpg`;
    const storagePath = `photos/${ym}/${fileName}`;

    const { error: upErr } = await sb.storage.from(MEDIA_BUCKET).upload(storagePath, blob, {
      contentType: 'image/jpeg',
      upsert: false,
    });
    if (upErr) throw new Error(upErr.message || 'No se pudo subir la foto.');

    const { data: row, error: insErr } = await sb
      .from('elian_photos')
      .insert({
        log_id: logId || null,
        category: safeCat,
        caption: String(caption || '').trim().slice(0, 300),
        media_type: 'photo',
        mime_type: 'image/jpeg',
        storage_path: storagePath,
        file_size: blob.size || null,
        drive_file_id: null,
        drive_file_name: fileName,
        drive_web_url: '',
        thumb_data_url: thumbDataUrl.slice(0, 120000),
        taken_at: d.toISOString(),
        caregiver_name: caregiverName,
        created_by: userId || null,
      })
      .select('*')
      .single();

    if (insErr) {
      await sb.storage.from(MEDIA_BUCKET).remove([storagePath]).catch(() => {});
      throw new Error(insErr.message || 'No se pudo registrar la foto.');
    }
    return row;
  }

  async function getMediaSignedUrl(storagePath, expiresIn = 3600) {
    if (!storagePath) return '';
    const sb = getClient();
    const { data, error } = await sb.storage.from(MEDIA_BUCKET).createSignedUrl(storagePath, expiresIn);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'No se pudo obtener el enlace del archivo.');
    }
    return data.signedUrl;
  }

  async function getFullPhotoFromDrive(photoId) {
    return await invokeDriveAction({ action: 'get_full', photoId });
  }

  async function deletePhotoFromDrive(photoId) {
    return await invokeDriveAction({ action: 'delete', photoId });
  }

  async function deleteMediaItem(item) {
    if (!item) return;
    if (item.storagePath) {
      const sb = getClient();
      await sb.storage.from(MEDIA_BUCKET).remove([item.storagePath]).catch(() => {});
      const { error } = await sb.from('elian_photos').delete().eq('id', item.id);
      if (error) throw new Error(error.message);
      return;
    }
    await deletePhotoFromDrive(item.id);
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

  async function adjustSupply(kind, options) {
    const sb = getClient();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await sb.from('elian_settings').select('supplies,updated_at').eq('id', 1).single();
      if (error) throw new Error(error.message);
      const supplies = data.supplies || {};
      for (const key of ['diapers','wipes','formulas']) if (!Array.isArray(supplies[key])) supplies[key] = [];
      const result = CB.inventory.adjust(supplies, kind, options);
      if (!result) return null;
      let query = sb.from('elian_settings').update({ supplies, updated_at: new Date().toISOString() }).eq('id', 1);
      query = data.updated_at ? query.eq('updated_at', data.updated_at) : query.is('updated_at', null);
      const saved = await query.select('id').maybeSingle();
      if (saved.error) throw new Error(saved.error.message);
      if (saved.data) return result;
    }
    throw new Error('Hubo cambios simultáneos en el inventario');
  }

  CB.storage = {
    adjustSupply,
    BABY_PROFILE,
    ensureDayRoutine,
    getSavedTheme,
    saveTheme,
    loginUser,
    getActiveUser,
    getCurrentAccessToken,
    clearSession,
    fetchAllSharedData,
    fetchPartialSharedData,
    loadSharedDataCache,
    clearSharedDataCache,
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
    updateBabyProfileAndTimers,
    updateBabyCard,
    insertGrowthRecord,
    deleteGrowthRecord,
    updateMilestone,
    updateCheckup,
    updateSupplies,
    updatePhotoReactions,
    insertPhotoComment,
    deletePhotoComment,
    updateTooth,
    updateVaccine,
    insertVaccine,
    deleteVaccine,
    getPushStatus,
    subscribeDevicePush,
    unsubscribeDevicePush,
    sendTestPush,
    subscribeSharedChanges,
    listCaregivers,
    createUserByAdmin,
    changeUserPasswordByAdmin,
    toggleUserActiveByAdmin,
    deleteUserByAdmin,
    getDriveStatus,
    getDriveAdminSetup,
    saveDriveAdminConfig,
    isVideoFile,
    uploadPhotoToDrive,
    uploadMediaItem,
    getMediaSignedUrl,
    getFullPhotoFromDrive,
    deletePhotoFromDrive,
    deleteMediaItem,
    detectLegacyLocalData,
    dismissLegacyLocalData,
    migrateLegacyLocalDataToCloud,
  };
})(window);
