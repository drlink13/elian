// ==========================================================================
// app.js — Controlador principal de la bitácora compartida de Elian (Supabase)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = global.CuidadoBebe;
  const {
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
  } = CB.schedule;

  const {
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
    isVideoFile,
    uploadMediaItem,
    getMediaSignedUrl,
    getFullPhotoFromDrive,
    deleteMediaItem,
    detectLegacyLocalData,
    dismissLegacyLocalData,
    migrateLegacyLocalDataToCloud,
  } = CB.storage;

  const {
    formatSleepDuration,
    buildAnalytics,
    drawSingleBarChart,
    drawGroupedBarChart,
    formatSleepRange,
  } = CB.charts;

  const state = {
    user: null,
    data: null,
    caregivers: [],
    driveStatus: { configured: false, folderUrl: '' },
    activeTab: 'dashboard',
    planView: 'schedules',
    dashPeriod: 'daily',
    dashAnchorDate: new Date(),
    historyView: 'logs',
    historyDate: getDateKey(new Date()),
    historyFilter: 'all',
    galleryTypeFilter: 'all',
    galleryCatFilter: 'all',
    modalContext: null,
    viewerPhotoId: null,
    swRegistration: null,
    clockTimer: null,
    unsubscribeRealtime: null,
    schedMode: 'repeat',
    schedNotifyOffsets: [60, 30, 0],
    remNotifyOffsets: [60, 30, 0],
    noteCategory: 'recordatorio',
    notesFilter: 'pending',
  };

  const NOTE_CATEGORY_LABELS = {
    recordatorio: '📌 Recordatorio',
    compras: '🛒 Compras',
    pediatra: '🩺 Pediatra',
    nota: '💬 Nota',
  };

  const SCHED_OFFSET_PRESETS = [1440, 120, 60, 30, 15, 0];
  const DAILY_OFFSET_PRESETS = [120, 60, 30, 15, 0];
  const SENT_NOTIFS_KEY = 'elian_sent_notifs_v1';

  const PHOTO_CATEGORY_LABELS = {
    recuerdo: 'Recuerdo',
    feeding: 'Alimentación',
    diaper: 'Pañal',
    sleep: 'Sueño',
    gas: 'Chanchos / Peos',
    routine: 'Baño / Aseo',
  };

  function formatTimeAgoEs(isoOrDate) {
    if (!isoOrDate) return '';
    const diffMin = Math.max(0, Math.round((Date.now() - new Date(isoOrDate).getTime()) / 60000));
    if (diffMin < 2) return 'Recién';
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    if (h >= 24) {
      const d = Math.floor(h / 24);
      return d === 1 ? 'Hace 1 día' : `Hace ${d} días`;
    }
    return m === 0 ? `Hace ${h} h` : `Hace ${h} h ${m} m`;
  }

  function formatVideoDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }

  function formatFileSizeShort(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
    return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  }

  const FEED_LABELS = {
    formula: '🍼 Fórmula',
    pecho: '🤱 Leche materna',
    extraida: '🥛 Leche extraída',
    comida: '🥣 Comida / Papilla',
    agua: '💧 Agua',
  };

  const HYGIENE_ITEMS = [
    { key: 'face', label: 'Carita y manos' },
    { key: 'clothes', label: 'Cambio de ropa' },
    { key: 'cream', label: 'Crema / hidratación' },
    { key: 'nose', label: 'Limpieza nasal' },
    { key: 'nails', label: 'Uñitas / peinado' },
  ];

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message) {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity 0.22s, transform 0.22s';
      setTimeout(() => el.remove(), 230);
    }, 2800);
  }

  function setSyncStatus(text) {
    const el = $('sync-status');
    if (el) el.textContent = text;
  }

  function applyTheme(theme) {
    const isNight = theme === 'night';
    document.documentElement.setAttribute('data-theme', isNight ? 'night' : 'day');
    const btn = $('btn-toggle-theme');
    if (btn) btn.textContent = isNight ? 'Día' : 'Noche';
  }

  async function refreshFromCloud(silent = false) {
    if (!state.user) return;
    if (!silent) setSyncStatus('Sincronizando...');
    try {
      const [sharedData, caregivers, driveStatus] = await Promise.all([
        fetchAllSharedData(),
        state.user.role === 'admin' ? listCaregivers() : Promise.resolve(state.caregivers),
        getDriveStatus().catch(() => state.driveStatus),
      ]);
      // Extender automáticamente indicaciones permanentes si quedan menos de 3 días generados
      const didExtend = await extendPermanentSchedules(sharedData.schedules).catch(() => false);
      state.data = didExtend ? await fetchAllSharedData() : sharedData;
      state.driveStatus = driveStatus || { configured: false, folderUrl: '' };
      if (state.user.role === 'admin') {
        state.caregivers = caregivers;
      }
      setSyncStatus('Sincronizado');
      renderAll();
    } catch (err) {
      setSyncStatus('Sin conexión');
      if (!silent) showToast(err.message || 'Error al sincronizar');
    }
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const reg = await navigator.serviceWorker.register('./sw.js?v=20261226-12');
      state.swRegistration = reg;
      return reg;
    } catch {
      return null;
    }
  }

  async function syncAuthToServiceWorker() {
    if (!('serviceWorker' in navigator) || !state.user) return;
    try {
      const token = await getCurrentAccessToken();
      const reg = state.swRegistration || (await navigator.serviceWorker.ready);
      const target = navigator.serviceWorker.controller || reg?.active;
      if (target && token) {
        target.postMessage({
          type: 'SYNC_AUTH',
          payload: { accessToken: token, caregiverName: state.user.name },
        });
      }
    } catch {
      // ignorar
    }
  }

  async function clearAuthInServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = state.swRegistration || (await navigator.serviceWorker.ready);
      const target = navigator.serviceWorker.controller || reg?.active;
      if (target) target.postMessage({ type: 'CLEAR_AUTH' });
      // Cerrar notificaciones activas de la sesión cerrada
      if (reg && typeof reg.getNotifications === 'function') {
        const list = await reg.getNotifications();
        list.forEach((n) => n.close());
      }
    } catch {
      // ignorar
    }
  }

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

    const existingByTag = new Map();
    for (const n of existing) {
      if (n.tag && n.tag.startsWith('elian_persist_')) {
        if (!activeTags.has(n.tag)) {
          // Ya fue marcada como lista (aquí o por otro cuidador) -> quitar del celular
          n.close();
        } else {
          existingByTag.set(n.tag, n);
        }
      }
    }

    for (const a of persistAlerts) {
      const tag = `elian_persist_${a.id}`;
      const isOverdue = a.diffMin <= 0;
      const stage = isOverdue ? 'overdue' : 'within15';
      const stageKey = `${a.id}::persist_${stage}`;
      const isNewStage = !wasNotifSent(stageKey);
      const alreadyShown = existingByTag.has(tag);

      // Mantener permanente: si no está en pantalla (ej. se borró sin marcar lista) o cambió a atrasada, volver a mostrar
      if (!alreadyShown || isNewStage) {
        if (isNewStage) markNotifSent(stageKey);
        const title = isOverdue
          ? `ATRASADA — ${BABY_PROFILE.name}`
          : `Faltan ${Math.max(1, a.diffMin)} min — ${BABY_PROFILE.name}`;
        await showSwNotification(title, {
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
            title: a.title,
          },
          actions: [
            {
              action: 'mark-done',
              title: a.actionLabel || 'Marcar como listo',
            },
          ],
        });
      }
    }
  }

  async function completeAlertByPayload(payload) {
    if (!payload || !state.data) return;
    if (payload.actionType === 'take-dose' && payload.scheduleId && payload.doseId) {
      await markDoseStatus(payload.scheduleId, payload.doseId, 'taken');
    } else if (payload.actionType === 'complete-reminder' && payload.reminderId) {
      const rem = (state.data.settings.fixedReminders || []).find((r) => r.id === payload.reminderId);
      if (rem) {
        rem.lastCompletedDate = getDateKey(new Date());
        try {
          await updateSettings(state.data.settings);
          renderAll();
          showToast(`"${rem.title}" marcado como listo`);
        } catch (err) {
          showToast(err.message);
        }
      }
    }
  }

  function isIOSDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isStandalonePwa() {
    return Boolean(window.navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches;
  }

  function renderNotificationStatus() {
    const tag = $('notif-status-tag');
    const help = $('notif-help-text');
    const enableBtn = $('btn-enable-notif');
    const testBtn = $('btn-test-notif');
    if (!tag || !help) return;

    const ios = isIOSDevice();
    const standalone = isStandalonePwa();

    if (ios && !standalone) {
      tag.textContent = 'Instalar app';
      tag.className = 'status-tag pending';
      help.textContent =
        'En iPhone, Safari solo permite notificaciones si primero agregas esta página a tu pantalla de inicio: toca Compartir → Agregar a pantalla de inicio, abre el ícono de Elian y vuelve aquí para activarlas.';
      enableBtn.textContent = 'Activar notificaciones (requiere abrir desde pantalla de inicio)';
      testBtn.classList.add('hidden');
      return;
    }

    if (!('Notification' in window)) {
      tag.textContent = 'No disponible';
      tag.className = 'status-tag overdue';
      help.textContent = 'Este navegador no soporta notificaciones web.';
      testBtn.classList.add('hidden');
      return;
    }

    if (Notification.permission === 'granted') {
      tag.textContent = 'Activas';
      tag.className = 'status-tag done';
      help.textContent =
        'Notificaciones activadas en este dispositivo mientras la app esté abierta o en segundo plano reciente.';
      enableBtn.textContent = 'Notificaciones activas';
      testBtn.classList.remove('hidden');
    } else if (Notification.permission === 'denied') {
      tag.textContent = 'Bloqueadas';
      tag.className = 'status-tag overdue';
      help.textContent =
        'Están bloqueadas en los ajustes del navegador/celular. Habilítalas en Configuración → Notificaciones para Elian.';
      enableBtn.textContent = 'Reintentar activación';
      testBtn.classList.add('hidden');
    } else {
      tag.textContent = 'Desactivadas';
      tag.className = 'status-tag pending';
      help.textContent =
        'Activa los avisos para recibir alertas cuando falten pocos minutos para leche, fórmula o medicamentos.';
      enableBtn.textContent = 'Activar notificaciones en este dispositivo';
      testBtn.classList.add('hidden');
    }
  }

  // ==========================================================================
  // Autenticación
  // ==========================================================================
  function initAuthEvents() {
    const loginForm = $('login-form');
    const errBox = $('auth-error');

    function showError(msg) {
      errBox.textContent = msg;
      errBox.classList.remove('hidden');
    }

    function clearError() {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const submitBtn = loginForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Ingresando...';
      try {
        const username = $('login-username').value;
        const password = $('login-password').value;
        const user = await loginUser(username, password);
        await enterApp(user, true);
      } catch (err) {
        showError(err.message);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Ingresar';
      }
    });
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

  function renderOffsetChips(containerId, selectedOffsets, basePresets, groupName) {
    const el = $(containerId);
    if (!el) return;
    const selectedSet = new Set(normalizeOffsets(selectedOffsets, []));
    const allValues = Array.from(new Set([...basePresets, ...selectedSet])).sort((a, b) => b - a);
    el.innerHTML = allValues
      .map(
        (mins) => `
        <button
          type="button"
          class="chip ${selectedSet.has(mins) ? 'selected' : ''}"
          data-offset-group="${groupName}"
          data-offset-min="${mins}"
        >${formatOffsetLabel(mins)}</button>`
      )
      .join('');
  }

  function renderAllOffsetPickers() {
    renderOffsetChips('sched-notify-chips', state.schedNotifyOffsets, SCHED_OFFSET_PRESETS, 'sched');
    renderOffsetChips('rem-notify-chips', state.remNotifyOffsets, DAILY_OFFSET_PRESETS, 'rem');
  }

  function setScheduleFormMode(mode) {
    state.schedMode = mode === 'single' ? 'single' : 'repeat';
    const isSingle = state.schedMode === 'single';
    $('sched-mode-repeat').classList.toggle('active', !isSingle);
    $('sched-mode-single').classList.toggle('active', isSingle);
    $('sched-repeat-fields').classList.toggle('hidden', isSingle);
    $('sched-duration-row').classList.toggle('hidden', isSingle);
    $('sched-interval').required = !isSingle;
    $('sched-date-label').textContent = isSingle ? 'Fecha del evento' : 'Fecha de inicio';
    $('sched-time-label').textContent = isSingle ? 'Hora del evento' : 'Hora de inicio';

    // Sugerir avisos inteligentes según sea evento futuro o toma repetitiva
    state.schedNotifyOffsets = isSingle ? [1440, 120, 60] : [60, 30, 0];
    renderAllOffsetPickers();
    renderSchedulePreview();
  }

  async function enterApp(user, showLoginAlerts = false) {
    state.user = user;
    state.historyDate = getDateKey(new Date());

    applyTheme(getSavedTheme());

    const isAdmin = user.role === 'admin';
    $('admin-users-card').classList.toggle('hidden', !isAdmin);
    const settingsLbl = $('nav-tab-settings-label');
    if (settingsLbl) settingsLbl.textContent = isAdmin ? 'Gestión' : 'Ajustes';

    $('auth-screen').classList.add('hidden');
    $('app-screen').classList.remove('hidden');

    initScheduleFormDefaults();
    await refreshFromCloud(false);
    await syncAuthToServiceWorker();
    checkLegacyMigrationBanner();
    syncSettingsForms();
    renderNotificationStatus();
    switchTab('dashboard');

    // Procesar si la app se abrió desde una notificación
    const urlParams = new URLSearchParams(window.location.search);
    const completeActionType = urlParams.get('actionType');
    if (completeActionType) {
      await completeAlertByPayload({
        actionType: completeActionType,
        scheduleId: urlParams.get('scheduleId'),
        doseId: urlParams.get('doseId'),
        reminderId: urlParams.get('reminderId'),
      });
      window.history.replaceState({}, '', window.location.pathname);
    } else if (urlParams.get('openAlerts') === '1') {
      showLoginAlerts = true;
      window.history.replaceState({}, '', window.location.pathname);
    }

    if (state.unsubscribeRealtime) {
      state.unsubscribeRealtime();
      state.unsubscribeRealtime = null;
    }
    state.unsubscribeRealtime = subscribeSharedChanges(() => {
      refreshFromCloud(true);
    });

    if (state.clockTimer) clearInterval(state.clockTimer);
    state.clockTimer = setInterval(() => {
      renderLiveAlerts();
      if (state.activeTab === 'dashboard') {
        renderDashboard();
      } else if (state.activeTab === 'schedules') {
        renderSchedulesList();
      }
    }, 30000);

    if (showLoginAlerts) {
      openLoginAlertsModal();
    }
  }

  async function logout() {
    if (state.clockTimer) {
      clearInterval(state.clockTimer);
      state.clockTimer = null;
    }
    if (state.unsubscribeRealtime) {
      state.unsubscribeRealtime();
      state.unsubscribeRealtime = null;
    }
    await clearAuthInServiceWorker();
    await clearSession();
    state.user = null;
    state.data = null;
    state.caregivers = [];
    $('app-screen').classList.add('hidden');
    $('auth-screen').classList.remove('hidden');
    $('login-password').value = '';
    showToast('Sesión cerrada');
  }

  // ==========================================================================
  // Navegación y Renderizado General
  // ==========================================================================
  function switchPlanView(view) {
    state.planView = view === 'reminders' ? 'reminders' : 'schedules';
    $('seg-plan-schedules')?.classList.toggle('active', state.planView === 'schedules');
    $('seg-plan-reminders')?.classList.toggle('active', state.planView === 'reminders');
    $('plan-schedules-view')?.classList.toggle('hidden', state.planView !== 'schedules');
    $('plan-reminders-view')?.classList.toggle('hidden', state.planView !== 'reminders');
    if (state.planView === 'schedules') {
      renderSchedulePreview();
      renderSchedulesList();
    } else {
      renderAllOffsetPickers();
      renderFixedReminders();
    }
  }

  function setScheduleFormOpen(open) {
    const card = $('schedule-form-card');
    const toggleBtn = $('btn-toggle-schedule-form');
    if (!card) return;
    card.classList.toggle('hidden', !open);
    if (toggleBtn) toggleBtn.textContent = open ? 'Ocultar formulario' : '+ Nueva indicación';
    if (open) {
      renderSchedulePreview();
    }
  }

  function setNoteFormOpen(open) {
    const wrap = $('shared-note-form-wrap');
    const toggleBtn = $('btn-toggle-note-form');
    if (!wrap) return;
    wrap.classList.toggle('hidden', !open);
    if (toggleBtn) toggleBtn.textContent = open ? 'Cerrar' : '+ Nueva nota';
    if (open) {
      $('shared-note-input')?.focus();
    }
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
    });

    if (tabName === 'schedules') {
      switchPlanView(state.planView);
    } else if (tabName === 'gallery') {
      renderPhotosGallery();
    } else if (tabName === 'history') {
      $('history-date').value = state.historyDate;
      switchHistoryView(state.historyView);
    } else if (tabName === 'settings') {
      syncSettingsForms();
      renderNotificationStatus();
      if (state.user?.role === 'admin') {
        renderAdminUsers();
      }
    } else {
      renderDashboard();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderAll() {
    if (!state.data) return;
    renderHeader();
    renderLiveAlerts();
    renderDashboard();
    if (state.activeTab === 'history' && state.historyView === 'analytics') {
      requestAnimationFrame(() => renderAnalyticsDashboard());
    }
    renderSchedulesList();
    renderHistory();
    renderPhotosGallery();
    renderFixedReminders();
    renderNotificationStatus();
    if (state.user?.role === 'admin') {
      renderAdminUsers();
    }
  }

  function renderHeader() {
    if (!state.user) return;
    $('header-user-name').textContent = state.user.name;
    $('header-role-tag').textContent = state.user.role === 'admin' ? 'Admin' : 'Cuidador';
    $('header-today-date').textContent = new Date().toLocaleDateString('es-CL', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  }

  // ==========================================================================
  // Alertas en Vivo y Resumen al Iniciar Sesión
  // ==========================================================================
  function renderLiveAlerts() {
    if (!state.data) return;
    const now = new Date();
    $('live-clock').textContent = formatTime(now);

    const alerts = computeUpcomingAlerts(state.data, now);
    const badge = $('alerts-badge');
    const alertsBtn = $('btn-open-alerts');
    const urgentOrSoon = alerts.filter((a) => a.severity === 'urgent' || a.severity === 'soon').length;

    if (alerts.length > 0) {
      badge.textContent = urgentOrSoon > 0 ? urgentOrSoon : alerts.length;
      badge.classList.remove('hidden');
      alertsBtn.classList.add('has-alert');
    } else {
      badge.classList.add('hidden');
      alertsBtn.classList.remove('has-alert');
    }

    if ('Notification' in window && Notification.permission === 'granted') {
      // 1. Notificaciones permanentes para eventos a <= 15 min y atrasados (hasta marcar listo)
      syncPersistentNotifications(alerts);

      // 2. Avisos anticipados previos (> 15 min, ej. 1 día antes, 2 h antes, 1 h antes, 30 min antes)
      for (const a of alerts) {
        const offsets = normalizeOffsets(a.notifyOffsets, [30, 0]);
        for (const off of offsets) {
          if (off <= 15) continue; // Los <= 15 min y atrasados los gestiona syncPersistentNotifications
          const inWindow = a.diffMin <= off && a.diffMin >= off - 6;
          if (!inWindow) continue;
          const notifKey = `${a.id}::off_${off}`;
          if (!wasNotifSent(notifKey)) {
            markNotifSent(notifKey);
            const stageLabel = formatOffsetLabel(off);
            deliverDeviceNotification(
              `${BABY_PROFILE.name} — ${stageLabel}`,
              `${a.title}\n${a.subtitle}`,
              notifKey
            );
          }
        }
      }
    }

    const listEl = $('live-alerts-list');
    const panelEl = $('live-alerts-panel');
    if (alerts.length === 0) {
      panelEl?.classList.add('is-clear');
      listEl.innerHTML = `<div class="alert-empty">Todo al día por ahora. Sin avisos pendientes hoy.</div>`;
      return;
    }

    panelEl?.classList.remove('is-clear');

    listEl.innerHTML = alerts
      .map(
        (a) => `
        <div class="alert-row ${a.severity}">
          <div class="alert-copy">
            <strong>${escapeHtml(a.title)}</strong>
            <span class="num">${escapeHtml(a.subtitle)}</span>
          </div>
          <button
            type="button"
            class="btn-alert-cta"
            data-alert-action="${a.actionType}"
            data-schedule-id="${a.scheduleId || ''}"
            data-dose-id="${a.doseId || ''}"
            data-reminder-id="${a.reminderId || ''}"
          >${escapeHtml(a.actionLabel)}</button>
        </div>`
      )
      .join('');
  }

  function openLoginAlertsModal() {
    if (!state.data || !state.user) return;
    const now = new Date();
    const alerts = computeUpcomingAlerts(state.data, now);
    const todayKey = getDateKey(now);
    const routine = ensureDayRoutine(state.data, todayKey);

    $('login-alerts-greeting').textContent = `Hola, ${state.user.name}. Resumen para ${BABY_PROFILE.name} a las ${formatTime(now)}:`;

    const itemsHtml = [];

    for (const a of alerts) {
      itemsHtml.push(`
        <div class="login-alert-row ${a.severity}">
          <div style="flex:1; min-width:170px;">
            <div style="font-weight:800; font-size:0.9rem;">${escapeHtml(a.title)}</div>
            <div class="num" style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">${escapeHtml(a.subtitle)}</div>
          </div>
          <button
            type="button"
            class="btn btn-primary btn-xs"
            data-alert-action="${a.actionType}"
            data-schedule-id="${a.scheduleId || ''}"
            data-dose-id="${a.doseId || ''}"
            data-reminder-id="${a.reminderId || ''}"
            data-from-modal="true"
          >${escapeHtml(a.actionLabel)}</button>
        </div>
      `);
    }

    if (!routine.bath.done) {
      itemsHtml.push(`
        <div class="login-alert-row">
          <div style="flex:1;">
            <div style="font-weight:800; font-size:0.89rem;">Baño diario pendiente</div>
            <div style="font-size:0.78rem; color:var(--text-secondary);">Aún no registrado hoy.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-quick-routine-modal="bath">Marcar hecho</button>
        </div>
      `);
    }

    if (!routine.hygiene.done) {
      itemsHtml.push(`
        <div class="login-alert-row">
          <div style="flex:1;">
            <div style="font-weight:800; font-size:0.89rem;">Aseo diario pendiente</div>
            <div style="font-size:0.78rem; color:var(--text-secondary);">Aún no registrado hoy.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-quick-routine-modal="hygiene">Marcar hecho</button>
        </div>
      `);
    }

    if (itemsHtml.length === 0) {
      itemsHtml.push(`
        <div class="empty-state">
          <strong>Todo al día</strong>
          No hay eventos atrasados ni pendientes inmediatos para ${BABY_PROFILE.name}.
        </div>
      `);
    }

    $('login-alerts-content').innerHTML = itemsHtml.join('');
    $('login-alerts-backdrop').classList.remove('hidden');
  }

  function closeLoginAlertsModal() {
    $('login-alerts-backdrop').classList.add('hidden');
  }

  async function handleAlertAction(btn) {
    const action = btn.dataset.alertAction;
    const fromModal = btn.dataset.fromModal === 'true';

    if (action === 'log-feeding') {
      if (fromModal) closeLoginAlertsModal();
      const pref = state.data.settings.feedReminderLabel?.includes('fórmula') ? 'formula' : 'pecho';
      openLogModal('feeding', { defaultSubType: pref });
    } else if (action === 'take-dose') {
      await markDoseStatus(btn.dataset.scheduleId, btn.dataset.doseId, 'taken');
      if (fromModal) openLoginAlertsModal();
    } else if (action === 'complete-reminder') {
      const rem = (state.data.settings.fixedReminders || []).find((r) => r.id === btn.dataset.reminderId);
      if (rem) {
        rem.lastCompletedDate = getDateKey(new Date());
        try {
          await updateSettings(state.data.settings);
          renderAll();
          showToast(`Recordatorio "${rem.title}" completado`);
          if (fromModal) openLoginAlertsModal();
        } catch (err) {
          showToast(err.message);
        }
      }
    }
  }

  // ==========================================================================
  // Tab 1: Hoy (Centro de control diario del bebé)
  // ==========================================================================
  function renderDashboard() {
    if (!state.data) return;
    const todayKey = getDateKey(new Date());
    const allLogsSorted = state.data.logs
      .slice()
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const todayLogs = allLogsSorted.filter((l) => getDateKey(l.timestamp) === todayKey);

    // 1. Última toma (busca la última toma real incluso si fue anoche)
    const todayFeedings = todayLogs.filter((l) => l.type === 'feeding');
    const lastFeeding = allLogsSorted.find((l) => l.type === 'feeding');
    $('kpi-feedings').textContent = lastFeeding ? formatTimeAgoEs(lastFeeding.timestamp) : 'Sin tomas';
    $('kpi-feedings-sub').textContent =
      todayFeedings.length > 0
        ? `${todayFeedings.length} hoy · última ${formatTime(todayFeedings[0].timestamp)}`
        : lastFeeding
        ? `0 hoy · última ${formatShortDate(lastFeeding.timestamp)} ${formatTime(lastFeeding.timestamp)}`
        : 'Toca para registrar';

    // 2. Último pañal
    const todayDiapers = todayLogs.filter((l) => l.type === 'diaper');
    const lastDiaper = allLogsSorted.find((l) => l.type === 'diaper');
    const peeCount = todayDiapers.filter((d) => d.pee).length;
    const poopCount = todayDiapers.filter((d) => d.poop).length;
    $('kpi-diapers').textContent = lastDiaper ? formatTimeAgoEs(lastDiaper.timestamp) : 'Sin cambios';
    $('kpi-diapers-sub').textContent = `${peeCount} pipí · ${poopCount} caca hoy`;

    // 3. Sueño total hoy
    const todayStats = buildAnalytics(state.data, 'daily', new Date());
    const sleepMinToday = todayStats.totals.sleepMin || 0;
    const sleepBlocksToday = todayStats.totals.sleepBlocks || 0;
    if ($('kpi-sleep')) {
      $('kpi-sleep').textContent = sleepMinToday > 0 ? formatSleepDuration(sleepMinToday) : '0 min';
    }
    if ($('kpi-sleep-sub')) {
      $('kpi-sleep-sub').textContent =
        sleepBlocksToday > 0
          ? `${sleepBlocksToday} ${sleepBlocksToday === 1 ? 'bloque' : 'bloques'} hoy`
          : 'Toca para registrar';
    }

    // 4. Dosis y rutina diaria
    const routine = ensureDayRoutine(state.data, todayKey);
    const doneRoutine = (routine.bath.done ? 1 : 0) + (routine.hygiene.done ? 1 : 0);
    const routinePill = $('kpi-routine-pill');
    if (routinePill) {
      routinePill.textContent = `${doneRoutine} / 2`;
      routinePill.className = `status-tag num ${doneRoutine === 2 ? 'done' : 'pending'}`;
    }

    const todayDoses = getDosesForDate(todayKey);
    const takenToday = todayDoses.filter((x) => x.dose.status === 'taken').length;
    const pendingToday = todayDoses.filter((x) => x.dose.status === 'pending').length;
    $('kpi-meds').textContent = `${takenToday} / ${todayDoses.length}`;
    $('kpi-meds-sub').textContent =
      todayDoses.length === 0
        ? `Rutina ${doneRoutine} / 2`
        : `${pendingToday} pend. · Rutina ${doneRoutine}/2`;

    renderPendingPostFeedCard();
    renderRoutineCards(todayKey);
    renderSharedNotes();
    renderDashboardDoses();
    renderRecentLogs(todayLogs);
  }

  function renderSharedNotes() {
    const container = $('shared-notes-list');
    if (!container || !state.data) return;
    const allNotes = state.data.notes || [];
    const pendingCount = allNotes.filter((n) => !n.done).length;
    $('shared-notes-count').textContent = `${pendingCount} pendientes · ${allNotes.length} total`;

    const filtered = allNotes.filter((n) => {
      if (state.notesFilter === 'pending') return !n.done;
      if (state.notesFilter === 'done') return n.done;
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="padding:18px 10px;">
          <strong>${
            state.notesFilter === 'done'
              ? 'Sin notas completadas'
              : 'Sin notas pendientes'
          }</strong>
          Escribe arriba cualquier recordatorio o aviso para compartir con todos los cuidadores.
        </div>
      `;
      return;
    }

    container.innerHTML = filtered
      .map((n) => {
        const catLabel = NOTE_CATEGORY_LABELS[n.category] || '📌 Recordatorio';
        const editMeta =
          n.updatedByName && n.updatedByName !== n.authorName
            ? ` · Editado por ${escapeHtml(n.updatedByName)}`
            : '';
        return `
          <article class="shared-note-card ${n.pinned && !n.done ? 'pinned' : ''} ${n.done ? 'done' : ''}">
            <div class="shared-note-top">
              <span class="role-tag">${catLabel}</span>
              ${n.pinned && !n.done ? '<span class="status-tag pending">Fijada</span>' : ''}
              ${n.done ? '<span class="status-tag done">Lista</span>' : ''}
            </div>
            <p class="shared-note-text">${escapeHtml(n.content)}</p>
            <div class="shared-note-meta num">
              Por ${escapeHtml(n.authorName)} · ${formatShortDate(n.updatedAt || n.createdAt)} ${formatTime(
          n.updatedAt || n.createdAt
        )}${editMeta}
            </div>
            <div class="shared-note-actions">
              <button type="button" class="btn ${n.done ? 'btn-ghost' : 'btn-success'} btn-xs" data-note-toggle-done="${
          n.id
        }">${n.done ? 'Volver a pendiente' : 'Marcar listo'}</button>
              ${
                !n.done
                  ? `<button type="button" class="btn btn-secondary btn-xs" data-note-toggle-pin="${n.id}">${
                      n.pinned ? 'Desfijar' : 'Fijar'
                    }</button>`
                  : ''
              }
              <button type="button" class="btn btn-ghost btn-xs" data-note-edit="${n.id}">Editar</button>
              <button type="button" class="btn btn-danger-soft btn-xs" data-note-delete="${n.id}">Eliminar</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderPendingPostFeedCard() {
    const card = $('pending-post-feed-card');
    if (!card || !state.data) return;
    const cutoffMs = Date.now() - 4 * 3600 * 1000;
    const pendingFeed = state.data.logs
      .filter(
        (l) =>
          l.type === 'feeding' &&
          new Date(l.timestamp).getTime() >= cutoffMs &&
          ((l.burp || 'pending') === 'pending' || (l.gas || 'pending') === 'pending')
      )
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];

    if (!pendingFeed) {
      card.classList.add('hidden');
      return;
    }

    const label = FEED_LABELS[pendingFeed.subType] || 'Alimentación';
    $('pending-post-feed-meta').textContent = `${label} · ${formatTime(pendingFeed.timestamp)}`;

    const rows = [];
    if ((pendingFeed.burp || 'pending') === 'pending') {
      rows.push(`
        <div class="pending-post-feed-row">
          <span style="font-size:0.86rem; font-weight:800;">¿Ya se tiró chanchos?</span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-success btn-xs" data-set-gas="burp" data-gas-val="yes" data-log-id="${pendingFeed.id}">✅ Sí, chanchos</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-set-gas="burp" data-gas-val="no" data-log-id="${pendingFeed.id}">❌ No</button>
          </div>
        </div>
      `);
    }
    if ((pendingFeed.gas || 'pending') === 'pending') {
      rows.push(`
        <div class="pending-post-feed-row">
          <span style="font-size:0.86rem; font-weight:800;">¿Ya se tiró peos?</span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-success btn-xs" data-set-gas="gas" data-gas-val="yes" data-log-id="${pendingFeed.id}">✅ Sí, peos</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-set-gas="gas" data-gas-val="no" data-log-id="${pendingFeed.id}">❌ No</button>
          </div>
        </div>
      `);
    }

    $('pending-post-feed-body').innerHTML = rows.join('');
    card.classList.remove('hidden');
  }

  function renderRoutineCards(todayKey) {
    const routine = ensureDayRoutine(state.data, todayKey);
    $('routine-date-label').textContent = new Date().toLocaleDateString('es-CL', {
      day: 'numeric',
      month: 'long',
    });

    const bath = routine.bath;
    const hygiene = routine.hygiene;

    const hygieneChipsHtml = HYGIENE_ITEMS.map((item) => {
      const checked = Boolean(hygiene.items?.[item.key]);
      return `
        <button
          type="button"
          class="subcheck-chip ${checked ? 'checked' : ''}"
          data-hygiene-item="${item.key}"
        >${item.label}</button>
      `;
    }).join('');

    $('routine-grid').innerHTML = `
      <div class="routine-box ${bath.done ? 'done' : ''}">
        <div class="routine-top">
          <div>
            <h3>Baño diario</h3>
            <p class="num">${
              bath.done
                ? `Realizado a las ${formatTime(bath.timestamp)}${bath.note ? ` · ${escapeHtml(bath.note)}` : ''}`
                : 'Aún no registrado hoy'
            }</p>
          </div>
          <span class="status-tag ${bath.done ? 'done' : 'pending'}">
            ${bath.done ? 'Realizado' : 'Pendiente'}
          </span>
        </div>
        <div class="routine-actions">
          ${
            bath.done
              ? `<button type="button" class="btn btn-ghost btn-xs" data-routine-custom="bath">Cambiar hora</button>
                 <button type="button" class="btn btn-danger-soft btn-xs" data-routine-undo="bath">Desmarcar</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-routine-now="bath">Marcar hecho ahora</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-routine-custom="bath">Elegir hora</button>`
          }
        </div>
      </div>

      <div class="routine-box ${hygiene.done ? 'done' : ''}">
        <div class="routine-top">
          <div>
            <h3>Aseo diario</h3>
            <p class="num">${
              hygiene.done
                ? `Realizado a las ${formatTime(hygiene.timestamp)}${hygiene.note ? ` · ${escapeHtml(hygiene.note)}` : ''}`
                : 'Aún no registrado hoy'
            }</p>
          </div>
          <span class="status-tag ${hygiene.done ? 'done' : 'pending'}">
            ${hygiene.done ? 'Realizado' : 'Pendiente'}
          </span>
        </div>
        <div class="subchecks">${hygieneChipsHtml}</div>
        <div class="routine-actions">
          ${
            hygiene.done
              ? `<button type="button" class="btn btn-ghost btn-xs" data-routine-custom="hygiene">Cambiar hora</button>
                 <button type="button" class="btn btn-danger-soft btn-xs" data-routine-undo="hygiene">Desmarcar</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-routine-now="hygiene">Marcar hecho ahora</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-routine-custom="hygiene">Elegir hora</button>`
          }
        </div>
      </div>
    `;
  }

  async function markRoutine(type, timestampISO, note = '') {
    const dateKey = getDateKey(timestampISO);
    const routine = ensureDayRoutine(state.data, dateKey);
    routine[type].done = true;
    routine[type].timestamp = timestampISO;
    routine[type].note = note;

    try {
      let logId = null;
      await upsertDailyRoutine(dateKey, routine);
      const existing = state.data.logs.find(
        (l) => l.type === 'routine' && l.routineType === type && getDateKey(l.timestamp) === dateKey
      );
      if (existing) {
        logId = existing.id;
        await updateLog(existing.id, { timestamp: timestampISO, note, caregiver: state.user.name });
      } else {
        const created = await insertLog(
          {
            type: 'routine',
            routineType: type,
            timestamp: timestampISO,
            note,
            caregiver: state.user.name,
          },
          state.user.id
        );
        logId = created.id;
      }
      await refreshFromCloud(true);
      showToast(type === 'bath' ? 'Baño diario registrado' : 'Aseo diario registrado');
      return logId;
    } catch (err) {
      showToast(err.message);
      return null;
    }
  }

  async function undoRoutine(type) {
    const todayKey = getDateKey(new Date());
    const routine = ensureDayRoutine(state.data, todayKey);
    routine[type].done = false;
    routine[type].timestamp = null;
    routine[type].note = '';

    try {
      await upsertDailyRoutine(todayKey, routine);
      const toRemove = state.data.logs.filter(
        (l) => l.type === 'routine' && l.routineType === type && getDateKey(l.timestamp) === todayKey
      );
      for (const l of toRemove) {
        await deleteLog(l.id);
      }
      await refreshFromCloud(true);
      showToast(type === 'bath' ? 'Baño diario desmarcado' : 'Aseo diario desmarcado');
    } catch (err) {
      showToast(err.message);
    }
  }

  function getDosesForDate(dateKey) {
    const result = [];
    for (const sched of state.data?.schedules || []) {
      for (const dose of sched.doses || []) {
        if (getDateKey(dose.scheduledISO) === dateKey) {
          result.push({ sched, dose });
        }
      }
    }
    return result.sort(
      (a, b) => new Date(a.dose.scheduledISO).getTime() - new Date(b.dose.scheduledISO).getTime()
    );
  }

  function renderDashboardDoses() {
    const container = $('dashboard-doses-list');
    const todayKey = getDateKey(new Date());
    const items = getDosesForDate(todayKey);

    if (items.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          Sin indicaciones programadas para hoy. Agrega una en la pestaña Indicaciones.
        </div>
      `;
      return;
    }

    const nowMs = Date.now();
    container.innerHTML = items.map(({ sched, dose }) => renderDoseCardHtml(sched, dose, nowMs, true)).join('');
  }

  function renderRecentLogs(todayLogs) {
    const container = $('dashboard-recent-list');
    if (todayLogs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>Sin registros hoy</strong>
          Usa los botones de Registro rápido para comenzar.
        </div>
      `;
      return;
    }
    container.innerHTML = todayLogs.slice(0, 8).map(renderLogItemHtml).join('');
  }

  // ==========================================================================
  // Entradas de Bitácora
  // ==========================================================================
  function gasStateLabel(kind, value) {
    const name = kind === 'burp' ? 'Chanchos' : 'Peos';
    if (value === 'yes') return `✅ ${name}: Sí`;
    if (value === 'no') return `❌ ${name}: No`;
    return `⏳ ${name}: Pendiente (tocar)`;
  }

  function renderLogItemHtml(log) {
    let title = 'Registro';
    let extraMeta = '';
    let inlineControls = '';

    if (log.type === 'feeding') {
      const label = FEED_LABELS[log.subType] || '🍼 Alimentación';
      title = `${label}${log.amount ? ` · ${escapeHtml(log.amount)}` : ''}`;

      const burpClass = log.burp === 'yes' ? 'yes' : log.burp === 'no' ? 'no' : 'pending';
      const gasClass = log.gas === 'yes' ? 'yes' : log.gas === 'no' ? 'no' : 'pending';
      inlineControls = `
        <div class="inline-gas-pills">
          <button type="button" class="gas-pill ${burpClass}" data-cycle-gas="burp" data-log-id="${log.id}">
            ${gasStateLabel('burp', log.burp)}
          </button>
          <button type="button" class="gas-pill ${gasClass}" data-cycle-gas="gas" data-log-id="${log.id}">
            ${gasStateLabel('gas', log.gas)}
          </button>
        </div>
      `;
    } else if (log.type === 'diaper') {
      if (log.pee && log.poop) title = '🧷 Pañal: Pipí y Caca';
      else if (log.poop) title = '💩 Pañal: Caca';
      else title = '💧 Pañal: Pipí';
      if (log.poop && log.poopDetail) {
        extraMeta = ` · ${escapeHtml(log.poopDetail)}`;
      }
    } else if (log.type === 'sleep') {
      const durText = formatSleepDuration(log.sleepMinutes || 0);
      title = `😴 Sueño · ${durText}`;
      const rangeStr = formatSleepRange(log);
      const qual = log.sleepQuality
        ? ` · ${log.sleepQuality.charAt(0).toUpperCase() + log.sleepQuality.slice(1)}`
        : '';
      extraMeta = `${rangeStr ? ` · ${rangeStr}` : ''}${qual}`;
    } else if (log.type === 'gas') {
      if (log.burp && log.gas) title = '💨 Chanchos y peos';
      else if (log.burp) title = '💨 Chanchos (eructos)';
      else title = '💨 Peos (gases)';
    } else if (log.type === 'routine') {
      title = log.routineType === 'bath' ? '🛁 Baño diario' : '🧼 Aseo diario';
    } else if (log.type === 'dose') {
      title = `💊 ${escapeHtml(log.name)}${log.dosage ? ` (${escapeHtml(log.dosage)})` : ''} — ${
        log.status === 'taken' ? 'Tomada' : 'No tomada'
      }`;
    }

    const attachedPhotos = (state.data?.photos || []).filter((p) => p.logId && p.logId === log.id);
    const photosStripHtml =
      attachedPhotos.length > 0
        ? `<div class="log-photo-strip">
            ${attachedPhotos
              .map(
                (p) => `
              <button type="button" class="log-photo-thumb ${p.mediaType === 'video' ? 'is-video' : ''}" data-open-photo="${p.id}" title="${p.mediaType === 'video' ? 'Reproducir video' : 'Ver foto en alta calidad'}">
                ${
                  p.thumbDataUrl
                    ? `<img src="${escapeHtml(p.thumbDataUrl)}" alt="${escapeHtml(p.caption || 'Recuerdo de Elian')}" loading="lazy" />`
                    : `<div class="video-fallback-thumb" aria-hidden="true">▶</div>`
                }
                ${p.mediaType === 'video' ? '<span class="thumb-video-badge" aria-hidden="true">▶</span>' : ''}
              </button>`
              )
              .join('')}
          </div>`
        : '';

    return `
      <article class="log-card type-${escapeHtml(log.type)}">
        <div class="log-top">
          <div class="log-title">${title}</div>
          <div class="log-time-badge num">${formatTime(log.timestamp)}</div>
        </div>
        <div class="log-meta">
          ${formatShortDate(log.timestamp)}${extraMeta}${
      log.caregiver ? ` · Registrado por ${escapeHtml(log.caregiver)}` : ''
    }
        </div>
        ${inlineControls}
        ${log.note ? `<div class="log-note">${escapeHtml(log.note)}</div>` : ''}
        ${photosStripHtml}
        ${
          log.type !== 'dose'
            ? `<div class="log-footer-actions">
                 <button type="button" class="btn btn-ghost btn-xs" data-edit-log-time="${log.id}">Editar</button>
                 <button type="button" class="btn btn-danger-soft btn-xs" data-delete-log="${log.id}">Eliminar</button>
               </div>`
            : ''
        }
      </article>
    `;
  }

  async function setFeedingGasValue(logId, field, nextVal) {
    const log = state.data.logs.find((l) => l.id === logId);
    if (!log) return;
    log[field] = nextVal;
    renderDashboard();
    if (state.activeTab === 'history') renderHistory();

    try {
      await updateLog(logId, { [field]: nextVal });
      const label = field === 'burp' ? 'Chanchos' : 'Peos';
      const text = nextVal === 'yes' ? 'Sí' : nextVal === 'no' ? 'No' : 'Pendiente';
      showToast(`${label}: ${text}`);
    } catch (err) {
      showToast(err.message);
      await refreshFromCloud(true);
    }
  }

  async function cycleFeedingGas(logId, field) {
    const log = state.data.logs.find((l) => l.id === logId);
    if (!log) return;
    const order = ['pending', 'yes', 'no'];
    const current = log[field] || 'pending';
    const nextVal = order[(order.indexOf(current) + 1) % order.length];
    await setFeedingGasValue(logId, field, nextVal);
  }

  // ==========================================================================
  // Modales Bottom-Sheet
  // ==========================================================================
  function timeFieldHtml(dateVal, timeVal, label = 'Fecha y hora') {
    return `
      <div class="field">
        <label>${label} (hora actual por defecto)</label>
        <div class="field-row">
          <input id="modal-date" class="input num" type="date" value="${dateVal}" required />
          <input id="modal-time" class="input num" type="time" value="${timeVal}" required />
        </div>
        <div class="time-shortcuts">
          <button type="button" class="time-chip" data-time-offset="0">Ahora</button>
          <button type="button" class="time-chip" data-time-offset="-15">-15 min</button>
          <button type="button" class="time-chip" data-time-offset="-30">-30 min</button>
          <button type="button" class="time-chip" data-time-offset="-60">-1 hora</button>
        </div>
      </div>
    `;
  }

  function mediaPickerHtml(required = false) {
    return `
      <div class="photo-upload-box">
        <div class="photo-upload-title">
          ${
            required
              ? 'Fotos y videos de Elian (puedes elegir varios a la vez)'
              : 'Adjuntar fotos o videos (opcional, permite varios)'
          }
        </div>
        <div class="photo-picker-actions photo-picker-actions-3">
          <label class="photo-picker-btn gallery wide">
            Elegir fotos / videos (varios)
            <input id="modal-media-multi" class="hidden" type="file" accept="image/*,video/*" multiple />
          </label>
          <label class="photo-picker-btn camera">
            Tomar foto
            <input id="modal-photo-camera" class="hidden" type="file" accept="image/*" capture="environment" />
          </label>
          <label class="photo-picker-btn video">
            Grabar video
            <input id="modal-video-camera" class="hidden" type="file" accept="video/*" capture="environment" />
          </label>
        </div>
        <div class="photo-upload-hint">Fotos ilimitadas por lote (hasta 20 por subida) · Videos hasta 50 MB cada uno.</div>
        <div id="modal-media-queue" class="media-queue-grid hidden"></div>
      </div>
    `;
  }

  function clearModalMediaQueue() {
    const items = state.modalContext?.selectedMediaItems || [];
    for (const item of items) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    if (state.modalContext) {
      state.modalContext.selectedMediaItems = [];
    }
  }

  function renderModalMediaQueue() {
    const queueEl = $('modal-media-queue');
    const items = state.modalContext?.selectedMediaItems || [];
    if (!queueEl) return;

    const submitBtn = $('submit-log-modal');
    if (state.modalContext && (state.modalContext.kind === 'media' || state.modalContext.kind === 'photo') && submitBtn) {
      submitBtn.textContent =
        items.length > 1
          ? `Subir (${items.length} archivos)`
          : items.length === 1
          ? 'Subir archivo'
          : 'Subir';
    }

    if (items.length === 0) {
      queueEl.classList.add('hidden');
      queueEl.innerHTML = '';
      return;
    }

    queueEl.classList.remove('hidden');
    queueEl.innerHTML = items
      .map((item, idx) => {
        const badgeText = item.isVideo
          ? `Video · ${formatFileSizeShort(item.file.size)}`
          : 'Foto';
        return `
          <div class="media-queue-item">
            <div class="media-queue-thumb">
              ${
                item.isVideo
                  ? `<video src="${escapeHtml(item.previewUrl)}" muted playsinline preload="metadata"></video>
                     <span class="media-queue-play" aria-hidden="true">▶</span>`
                  : `<img src="${escapeHtml(item.previewUrl)}" alt="${escapeHtml(item.file.name || 'Vista previa')}" />`
              }
              <button type="button" class="media-queue-remove" data-remove-media-idx="${idx}" aria-label="Quitar archivo">×</button>
            </div>
            <div class="media-queue-label">${escapeHtml(badgeText)}</div>
          </div>
        `;
      })
      .join('');
  }

  function addFilesToModalQueue(fileList) {
    if (!state.modalContext || !fileList || fileList.length === 0) return;
    const current = state.modalContext.selectedMediaItems || [];
    const MAX_FILES = 20;
    let skippedLimit = 0;
    let skippedSize = 0;

    for (const file of Array.from(fileList)) {
      if (current.length >= MAX_FILES) {
        skippedLimit++;
        continue;
      }
      const isVid = isVideoFile(file);
      if (isVid && file.size > 50 * 1024 * 1024) {
        skippedSize++;
        continue;
      }
      current.push({
        file,
        isVideo: isVid,
        previewUrl: URL.createObjectURL(file),
      });
    }

    state.modalContext.selectedMediaItems = current;
    renderModalMediaQueue();

    if (skippedSize > 0) {
      showToast(`${skippedSize} video(s) superan el límite de 50 MB y no se agregaron`);
    } else if (skippedLimit > 0) {
      showToast(`Máximo ${MAX_FILES} archivos por subida`);
    }
  }

  function setModalUploadProgress(visible, text = '', pct = 0) {
    const box = $('modal-upload-progress');
    if (!box) return;
    box.classList.toggle('hidden', !visible);
    if (visible) {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      $('modal-upload-progress-text').textContent = text;
      $('modal-upload-progress-pct').textContent = `${clamped}%`;
      $('modal-upload-progress-fill').style.width = `${clamped}%`;
    }
  }

  async function uploadSelectedMediaBatch(items, { category, caption, logId, takenAt }) {
    const total = items.length;
    if (total === 0) return { uploaded: 0, failed: 0, errors: [] };

    let uploaded = 0;
    const errors = [];

    for (let i = 0; i < total; i++) {
      const item = items[i];
      const kindWord = item.isVideo ? 'video' : 'foto';
      const pct = Math.round(((i + 0.15) / total) * 100);
      setModalUploadProgress(
        true,
        `Subiendo ${kindWord} ${i + 1} de ${total}...`,
        pct
      );
      try {
        await uploadMediaItem({
          file: item.file,
          category,
          caption: caption || (item.isVideo ? 'Video de Elian' : 'Recuerdo de Elian'),
          logId,
          takenAt,
          caregiverName: state.user.name,
          userId: state.user.id,
          driveConfigured: Boolean(state.driveStatus?.configured),
        });
        uploaded++;
        setModalUploadProgress(true, `Subido ${i + 1} de ${total}`, Math.round(((i + 1) / total) * 100));
      } catch (err) {
        errors.push(`${item.file.name || kindWord}: ${err.message}`);
      }
    }

    setModalUploadProgress(false);
    return { uploaded, failed: errors.length, errors };
  }

  function triClass(current, val) {
    if (current !== val) return '';
    return val === 'yes' ? 'active-yes' : val === 'no' ? 'active-no' : 'active-pending';
  }

  function openLogModal(kind, options = {}) {
    const editLog = options.editLog || null;
    const isEdit = Boolean(editLog);
    const baseDate = editLog ? new Date(editLog.timestamp) : options.initialDate || new Date();
    const nowParts = toLocalDateTimeInputs(baseDate);

    const initialDiaperMode = editLog
      ? editLog.pee && editLog.poop
        ? 'both'
        : editLog.poop
        ? 'poop'
        : 'pee'
      : 'pee';
    const initialGasMode = editLog
      ? editLog.burp && editLog.gas
        ? 'both'
        : editLog.gas
        ? 'gas'
        : 'burp'
      : 'burp';

    clearModalMediaQueue();
    setModalUploadProgress(false);

    state.modalContext = {
      kind,
      ...options,
      editLogId: editLog ? editLog.id : null,
      subType: editLog?.subType || options.defaultSubType || 'formula',
      burp: editLog?.type === 'feeding' ? editLog.burp || 'pending' : 'pending',
      gas: editLog?.type === 'feeding' ? editLog.gas || 'pending' : 'pending',
      diaperMode: initialDiaperMode,
      poopDetail: editLog?.poopDetail || 'Normal',
      gasMode: initialGasMode,
      sleepQuality: editLog?.sleepQuality || 'tranquilo',
      mediaCategory: options.mediaCategory || 'recuerdo',
      selectedMediaItems: [],
    };

    const submitBtn = $('submit-log-modal');
    if (submitBtn) submitBtn.textContent = kind === 'media' || kind === 'photo' ? 'Subir' : 'Guardar';

    const titleEl = $('log-modal-title');
    const bodyEl = $('log-modal-body');

    if (kind === 'feeding') {
      titleEl.textContent = isEdit ? '🍼 Editar alimentación' : '🍼 Registrar alimentación';
      bodyEl.innerHTML = `
        <div class="field">
          <label>Tipo de alimentación</label>
          <div class="chip-group" id="modal-feed-chips">
            ${Object.entries(FEED_LABELS)
              .map(
                ([k, label]) => `
              <button type="button" class="chip ${state.modalContext.subType === k ? 'selected' : ''}" data-feed-sub="${k}">
                ${label}
              </button>`
              )
              .join('')}
          </div>
        </div>

        <div class="field">
          <label for="modal-amount">Cantidad o duración (opcional)</label>
          <input id="modal-amount" class="input" type="text" value="${escapeHtml(editLog?.amount || '')}" placeholder="Ej. 120 ml, 15 min" />
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="post-feed-box">
          <h4>💨 Después de comer (puedes dejarlo pendiente y marcar después)</h4>
          <div class="tri-row">
            <span class="tri-label">Chanchos (eructos)</span>
            <div class="tri-btns" data-tri-group="burp">
              <button type="button" class="tri-btn ${triClass(state.modalContext.burp, 'yes')}" data-val="yes">Sí</button>
              <button type="button" class="tri-btn ${triClass(state.modalContext.burp, 'no')}" data-val="no">No</button>
              <button type="button" class="tri-btn ${triClass(state.modalContext.burp, 'pending')}" data-val="pending">Pendiente</button>
            </div>
          </div>
          <div class="tri-row">
            <span class="tri-label">Peos (gases)</span>
            <div class="tri-btns" data-tri-group="gas">
              <button type="button" class="tri-btn ${triClass(state.modalContext.gas, 'yes')}" data-val="yes">Sí</button>
              <button type="button" class="tri-btn ${triClass(state.modalContext.gas, 'no')}" data-val="no">No</button>
              <button type="button" class="tri-btn ${triClass(state.modalContext.gas, 'pending')}" data-val="pending">Pendiente</button>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(editLog?.note || '')}" placeholder="Ej. Tomó tranquilo" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'diaper') {
      const dm = state.modalContext.diaperMode;
      const showPoop = dm === 'poop' || dm === 'both';
      titleEl.textContent = isEdit ? '🧷 Editar pañal' : '🧷 Registrar pañal';
      bodyEl.innerHTML = `
        <div class="field">
          <label>Contenido</label>
          <div class="chip-group" id="modal-diaper-chips">
            <button type="button" class="chip ${dm === 'pee' ? 'selected' : ''}" data-diaper-mode="pee">💧 Pipí</button>
            <button type="button" class="chip ${dm === 'poop' ? 'selected' : ''}" data-diaper-mode="poop">💩 Caca</button>
            <button type="button" class="chip ${dm === 'both' ? 'selected' : ''}" data-diaper-mode="both">💧💩 Pipí y Caca</button>
          </div>
        </div>

        <div id="poop-detail-wrap" class="field ${showPoop ? '' : 'hidden'}">
          <label>Consistencia de la caca</label>
          <div class="chip-group" id="modal-poop-chips">
            ${['Normal', 'Blanda', 'Líquida', 'Dura']
              .map(
                (opt) =>
                  `<button type="button" class="chip ${
                    state.modalContext.poopDetail === opt ? 'selected' : ''
                  }" data-poop-detail="${opt}">${opt}</button>`
              )
              .join('')}
          </div>
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(editLog?.note || '')}" placeholder="Ej. Cambio con crema" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'sleep') {
      const endDate = editLog?.sleepEndAt ? new Date(editLog.sleepEndAt) : new Date();
      const startDate = editLog ? new Date(editLog.timestamp) : new Date(endDate.getTime() - 60 * 60000);
      const startParts = toLocalDateTimeInputs(startDate);
      const endParts = toLocalDateTimeInputs(endDate);
      const initMins = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 60000));
      const sq = state.modalContext.sleepQuality;
      titleEl.textContent = isEdit ? '😴 Editar sueño' : '😴 Registrar sueño';
      bodyEl.innerHTML = `
        <div id="sleep-duration-banner" class="sleep-duration-banner num">Duración total: ${formatSleepDuration(
          initMins
        )}</div>

        <div class="field">
          <label>Duración rápida (calcula desde ahora)</label>
          <div class="chip-group" id="modal-sleep-presets">
            ${[
              [30, '30 min'],
              [45, '45 min'],
              [60, '1 h'],
              [90, '1 h 30 m'],
              [120, '2 h'],
              [180, '3 h'],
              [360, '6 h'],
              [480, '8 h'],
            ]
              .map(
                ([m, lbl]) =>
                  `<button type="button" class="chip ${!isEdit && m === 60 ? 'selected' : ''}" data-sleep-mins="${m}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="field">
          <label>Hora en que se durmió</label>
          <div class="field-row">
            <input id="modal-date" class="input num" type="date" value="${startParts.date}" required />
            <input id="modal-time" class="input num" type="time" value="${startParts.time}" required />
          </div>
        </div>

        <div class="field">
          <label>Hora en que despertó</label>
          <div class="field-row">
            <input id="modal-sleep-end-date" class="input num" type="date" value="${endParts.date}" required />
            <input id="modal-sleep-end-time" class="input num" type="time" value="${endParts.time}" required />
          </div>
        </div>

        <div class="field">
          <label>Calidad del sueño</label>
          <div class="chip-group" id="modal-sleep-quality">
            <button type="button" class="chip ${sq === 'tranquilo' ? 'selected' : ''}" data-sleep-qual="tranquilo">Tranquilo</button>
            <button type="button" class="chip ${sq === 'inquieto' ? 'selected' : ''}" data-sleep-qual="inquieto">Inquieto</button>
            <button type="button" class="chip ${sq === 'interrumpido' ? 'selected' : ''}" data-sleep-qual="interrumpido">Interrumpido</button>
          </div>
        </div>

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(editLog?.note || '')}" placeholder="Ej. Siesta de la tarde, durmió corrido" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'gas') {
      const gm = state.modalContext.gasMode;
      titleEl.textContent = isEdit ? '💨 Editar chanchos o peos' : '💨 Registrar chanchos o peos';
      bodyEl.innerHTML = `
        <div class="field">
          <label>Selección</label>
          <div class="chip-group" id="modal-gas-chips">
            <button type="button" class="chip ${gm === 'burp' ? 'selected' : ''}" data-gas-mode="burp">💨 Chanchos</button>
            <button type="button" class="chip ${gm === 'gas' ? 'selected' : ''}" data-gas-mode="gas">💨 Peos</button>
            <button type="button" class="chip ${gm === 'both' ? 'selected' : ''}" data-gas-mode="both">💨 Chanchos y peos</button>
          </div>
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(editLog?.note || '')}" placeholder="Ej. Después de comer" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'routine') {
      const rType = editLog?.routineType || options.routineType;
      state.modalContext.routineType = rType;
      const isBath = rType === 'bath';
      const todayKey = getDateKey(new Date());
      const existing = editLog
        ? { timestamp: editLog.timestamp, note: editLog.note }
        : ensureDayRoutine(state.data, todayKey)[rType];
      const parts = existing.timestamp ? toLocalDateTimeInputs(existing.timestamp) : nowParts;

      titleEl.textContent = isBath ? '🛁 Baño diario' : '🧼 Aseo diario';
      bodyEl.innerHTML = `
        ${timeFieldHtml(parts.date, parts.time, isBath ? 'Hora del baño' : 'Hora del aseo')}
        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(existing.note || '')}" placeholder="${
        isBath ? 'Ej. Agua tibia, relajado' : 'Ej. Carita, cremita y ropa limpia'
      }" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'media' || kind === 'photo') {
      titleEl.textContent = '📸 Subir fotos o videos';
      bodyEl.innerHTML = `
        ${mediaPickerHtml(true)}
        <div class="field">
          <label>Etapa o categoría</label>
          <div class="chip-group" id="modal-media-cat-chips">
            ${[
              ['recuerdo', 'Recuerdo'],
              ['feeding', 'Alimentación'],
              ['routine', 'Baño / Aseo'],
              ['sleep', 'Sueño'],
              ['diaper', 'Pañal'],
            ]
              .map(
                ([k, lbl]) =>
                  `<button type="button" class="chip ${
                    state.modalContext.mediaCategory === k ? 'selected' : ''
                  }" data-media-cat="${k}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
        ${timeFieldHtml(nowParts.date, nowParts.time, 'Fecha y hora')}
        <div class="field">
          <label for="modal-note">Descripción o recuerdo (opcional)</label>
          <input id="modal-note" class="input" type="text" placeholder="Ej. Sonriendo después del baño" />
        </div>
      `;
    } else if (kind === 'edit-shared-note') {
      const note = (state.data?.notes || []).find((n) => n.id === options.noteId);
      if (!note) return;
      state.modalContext.editNoteCat = note.category || 'recordatorio';
      titleEl.textContent = '📝 Editar nota compartida';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="modal-shared-note-text">Contenido de la nota</label>
          <textarea id="modal-shared-note-text" class="input" style="min-height:96px;" required>${escapeHtml(
            note.content
          )}</textarea>
        </div>
        <div class="field">
          <label>Categoría</label>
          <div class="chip-group" id="modal-edit-note-cats">
            ${Object.entries(NOTE_CATEGORY_LABELS)
              .map(
                ([k, lbl]) =>
                  `<button type="button" class="chip ${
                    state.modalContext.editNoteCat === k ? 'selected' : ''
                  }" data-edit-note-cat="${k}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
      `;
    } else if (kind === 'edit-dose-time') {
      const sched = state.data.schedules.find((s) => s.id === options.scheduleId);
      const dose = sched?.doses.find((d) => d.id === options.doseId);
      if (!sched || !dose) return;
      const parts = toLocalDateTimeInputs(dose.actualISO || new Date());
      titleEl.textContent = `Confirmar dosis — ${sched.name}`;
      bodyEl.innerHTML = `
        <p style="margin:0 0 12px; font-size:0.85rem; color:var(--text-secondary);">
          Dosis #${dose.index} programada para las <strong class="num">${formatTime(dose.scheduledISO)}</strong>.
        </p>
        ${timeFieldHtml(parts.date, parts.time, 'Hora en que la tomó')}
      `;
    } else if (kind === 'change-user-password') {
      const targetUser = state.caregivers.find((u) => u.id === options.userId);
      if (!targetUser) return;
      titleEl.textContent = `Cambiar contraseña — ${targetUser.name}`;
      bodyEl.innerHTML = `
        <p style="margin:0 0 12px; font-size:0.85rem; color:var(--text-secondary);">
          Usuario: <strong>${escapeHtml(targetUser.username)}</strong>
        </p>
        <div class="field">
          <label for="modal-new-password">Nueva contraseña</label>
          <input id="modal-new-password" class="input" type="password" minlength="6" placeholder="Mínimo 6 caracteres" required />
        </div>
      `;
    }

    $('log-modal-backdrop').classList.remove('hidden');
  }

  function closeLogModal() {
    clearModalMediaQueue();
    setModalUploadProgress(false);
    $('log-modal-backdrop').classList.add('hidden');
    state.modalContext = null;
  }

  async function handleLogModalSubmit(e) {
    e.preventDefault();
    const ctx = state.modalContext;
    if (!ctx) return;

    const submitBtn = $('log-modal-form').querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Guardando...';

    try {
      if (ctx.kind === 'change-user-password') {
        const newPass = $('modal-new-password').value;
        await changeUserPasswordByAdmin(ctx.userId, newPass);
        closeLogModal();
        showToast('Contraseña actualizada');
        return;
      }

      if (ctx.kind === 'edit-shared-note') {
        const newText = $('modal-shared-note-text').value.trim();
        if (!newText) {
          showToast('Escribe el texto de la nota');
          return;
        }
        await updateSharedNote(ctx.noteId, {
          content: newText,
          category: ctx.editNoteCat || 'recordatorio',
          updatedByName: state.user.name,
        });
        closeLogModal();
        await refreshFromCloud(true);
        showToast('Nota compartida actualizada');
        return;
      }

      const dateStr = $('modal-date').value;
      const timeStr = $('modal-time').value;
      const timestamp = combineDateTime(dateStr, timeStr).toISOString();
      const note = $('modal-note') ? $('modal-note').value.trim() : '';
      const mediaItems = (ctx.selectedMediaItems || []).slice();

      if (ctx.kind === 'media' || ctx.kind === 'photo') {
        if (mediaItems.length === 0) {
          showToast('Selecciona al menos una foto o un video para subir');
          return;
        }
        submitBtn.textContent = `Subiendo (${mediaItems.length})...`;
        const res = await uploadSelectedMediaBatch(mediaItems, {
          category: ctx.mediaCategory || 'recuerdo',
          caption: note,
          logId: null,
          takenAt: timestamp,
        });
        closeLogModal();
        await refreshFromCloud(true);
        if (res.failed === 0) {
          showToast(
            res.uploaded === 1
              ? 'Archivo guardado en la galería'
              : `${res.uploaded} archivos guardados en la galería`
          );
        } else if (res.uploaded > 0) {
          showToast(`${res.uploaded} guardados · ${res.failed} con error`);
        } else {
          showToast(res.errors[0] || 'No se pudieron subir los archivos');
        }
      } else if (ctx.kind === 'feeding') {
        const amount = $('modal-amount').value.trim();
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            subType: ctx.subType,
            amount,
            burp: ctx.burp,
            gas: ctx.gas,
            timestamp,
            note,
          });
        } else {
          const created = await insertLog(
            {
              type: 'feeding',
              subType: ctx.subType,
              amount,
              burp: ctx.burp,
              gas: ctx.gas,
              timestamp,
              note,
              caregiver: state.user.name,
            },
            state.user.id
          );
          targetId = created.id;
        }
        if (mediaItems.length > 0) {
          submitBtn.textContent = 'Subiendo archivos...';
          await uploadSelectedMediaBatch(mediaItems, {
            category: 'feeding',
            caption: note || `${FEED_LABELS[ctx.subType] || 'Alimentación'}${amount ? ` · ${amount}` : ''}`,
            logId: targetId,
            takenAt: timestamp,
          });
        }
        closeLogModal();
        await refreshFromCloud(true);
        showToast(
          ctx.editLogId
            ? 'Alimentación actualizada'
            : mediaItems.length > 0
            ? `Alimentación y ${mediaItems.length} archivo(s) guardados`
            : 'Alimentación registrada'
        );
      } else if (ctx.kind === 'diaper') {
        const pee = ctx.diaperMode === 'pee' || ctx.diaperMode === 'both';
        const poop = ctx.diaperMode === 'poop' || ctx.diaperMode === 'both';
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            pee,
            poop,
            poopDetail: poop ? ctx.poopDetail : '',
            timestamp,
            note,
          });
        } else {
          const created = await insertLog(
            {
              type: 'diaper',
              pee,
              poop,
              poopDetail: poop ? ctx.poopDetail : '',
              timestamp,
              note,
              caregiver: state.user.name,
            },
            state.user.id
          );
          targetId = created.id;
        }
        if (mediaItems.length > 0) {
          submitBtn.textContent = 'Subiendo archivos...';
          await uploadSelectedMediaBatch(mediaItems, {
            category: 'diaper',
            caption: note || 'Registro de pañal',
            logId: targetId,
            takenAt: timestamp,
          });
        }
        closeLogModal();
        await refreshFromCloud(true);
        showToast(
          ctx.editLogId
            ? 'Pañal actualizado'
            : mediaItems.length > 0
            ? `Pañal y ${mediaItems.length} archivo(s) guardados`
            : 'Pañal registrado'
        );
      } else if (ctx.kind === 'sleep') {
        const endDateStr = $('modal-sleep-end-date').value;
        const endTimeStr = $('modal-sleep-end-time').value;
        const startObj = combineDateTime(dateStr, timeStr);
        const endObj = combineDateTime(endDateStr, endTimeStr);
        const diffMin = Math.round((endObj.getTime() - startObj.getTime()) / 60000);
        if (diffMin <= 0) {
          showToast('La hora en que despertó debe ser posterior a la hora en que se durmió');
          return;
        }
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            timestamp: startObj.toISOString(),
            sleepEndAt: endObj.toISOString(),
            sleepMinutes: diffMin,
            sleepQuality: ctx.sleepQuality || 'tranquilo',
            note,
          });
        } else {
          const created = await insertLog(
            {
              type: 'sleep',
              timestamp: startObj.toISOString(),
              sleepEndAt: endObj.toISOString(),
              sleepMinutes: diffMin,
              sleepQuality: ctx.sleepQuality || 'tranquilo',
              note,
              caregiver: state.user.name,
            },
            state.user.id
          );
          targetId = created.id;
        }
        if (mediaItems.length > 0) {
          submitBtn.textContent = 'Subiendo archivos...';
          await uploadSelectedMediaBatch(mediaItems, {
            category: 'sleep',
            caption: note || `Sueño · ${formatSleepDuration(diffMin)}`,
            logId: targetId,
            takenAt: startObj.toISOString(),
          });
        }
        closeLogModal();
        await refreshFromCloud(true);
        showToast(
          ctx.editLogId
            ? `Sueño actualizado (${formatSleepDuration(diffMin)})`
            : `Sueño registrado (${formatSleepDuration(diffMin)})`
        );
      } else if (ctx.kind === 'gas') {
        const burp = ctx.gasMode === 'burp' || ctx.gasMode === 'both';
        const gas = ctx.gasMode === 'gas' || ctx.gasMode === 'both';
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            gasBurp: burp,
            gasFart: gas,
            timestamp,
            note,
          });
        } else {
          const created = await insertLog(
            {
              type: 'gas',
              burp,
              gas,
              timestamp,
              note,
              caregiver: state.user.name,
            },
            state.user.id
          );
          targetId = created.id;
        }
        if (mediaItems.length > 0) {
          submitBtn.textContent = 'Subiendo archivos...';
          await uploadSelectedMediaBatch(mediaItems, {
            category: 'gas',
            caption: note || 'Chanchos / peos',
            logId: targetId,
            takenAt: timestamp,
          });
        }
        closeLogModal();
        await refreshFromCloud(true);
        showToast(
          ctx.editLogId
            ? 'Registro actualizado'
            : mediaItems.length > 0
            ? `Registro y ${mediaItems.length} archivo(s) guardados`
            : 'Chanchos / peos registrados'
        );
      } else if (ctx.kind === 'routine') {
        let logId = ctx.editLogId;
        if (logId) {
          await updateLog(logId, { timestamp, note });
          const dk = getDateKey(timestamp);
          const r = ensureDayRoutine(state.data, dk);
          r[ctx.routineType].done = true;
          r[ctx.routineType].timestamp = timestamp;
          r[ctx.routineType].note = note;
          await upsertDailyRoutine(dk, r);
          await refreshFromCloud(true);
          showToast('Rutina actualizada');
        } else {
          logId = await markRoutine(ctx.routineType, timestamp, note);
        }
        if (mediaItems.length > 0) {
          submitBtn.textContent = 'Subiendo archivos...';
          await uploadSelectedMediaBatch(mediaItems, {
            category: 'routine',
            caption: note || (ctx.routineType === 'bath' ? 'Baño diario' : 'Aseo diario'),
            logId,
            takenAt: timestamp,
          });
          await refreshFromCloud(true);
          showToast(`Rutina y ${mediaItems.length} archivo(s) guardados`);
        }
        closeLogModal();
      } else if (ctx.kind === 'edit-dose-time') {
        closeLogModal();
        await markDoseStatus(ctx.scheduleId, ctx.doseId, 'taken', timestamp);
      }
    } catch (err) {
      setModalUploadProgress(false);
      showToast(err.message || 'No se pudo guardar');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent =
        state.modalContext && (state.modalContext.kind === 'media' || state.modalContext.kind === 'photo')
          ? 'Subir'
          : 'Guardar';
    }
  }

  function updateSleepModalDuration() {
    const banner = $('sleep-duration-banner');
    if (!banner || !$('modal-date') || !$('modal-sleep-end-date')) return;
    const startObj = combineDateTime($('modal-date').value, $('modal-time').value);
    const endObj = combineDateTime($('modal-sleep-end-date').value, $('modal-sleep-end-time').value);
    const mins = Math.round((endObj.getTime() - startObj.getTime()) / 60000);
    if (mins > 0) {
      banner.textContent = `Duración total: ${formatSleepDuration(mins)}`;
    } else {
      banner.textContent = 'Ajusta la hora: despertar debe ser posterior a dormir';
    }
  }

  // ==========================================================================
  // Tab: Dashboard (Diario / Semanal / Mensual con Gráficas)
  // ==========================================================================
  function shiftDashboardAnchor(direction) {
    const d = new Date(state.dashAnchorDate.getTime());
    if (state.dashPeriod === 'daily') {
      d.setDate(d.getDate() + direction);
    } else if (state.dashPeriod === 'weekly') {
      d.setDate(d.getDate() + direction * 7);
    } else {
      d.setDate(1);
      d.setMonth(d.getMonth() + direction);
    }
    state.dashAnchorDate = d;
    renderAnalyticsDashboard();
  }

  function renderAnalyticsDashboard() {
    if (!state.data) return;
    const stats = buildAnalytics(state.data, state.dashPeriod, state.dashAnchorDate);

    document.querySelectorAll('[data-dash-period]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dashPeriod === state.dashPeriod);
    });

    $('dash-range-label').textContent = stats.rangeLabel;

    // KPIs
    $('dash-kpi-sleep').textContent = formatSleepDuration(stats.totals.sleepMin);
    $('dash-kpi-sleep-sub').textContent =
      stats.period === 'daily'
        ? `${stats.totals.sleepBlocks} ${stats.totals.sleepBlocks === 1 ? 'bloque' : 'bloques'} hoy`
        : `Prom ${formatSleepDuration(stats.totals.avgSleepMinPerDay)} / día`;

    $('dash-kpi-diapers').textContent = `${stats.totals.pee} / ${stats.totals.poop}`;
    $('dash-kpi-diapers-sub').textContent =
      stats.period === 'daily'
        ? `${stats.totals.pee} pipí · ${stats.totals.poop} caca`
        : `Prom ${stats.totals.avgPeePerDay} pipí · ${stats.totals.avgPoopPerDay} caca / día`;

    $('dash-kpi-feedings').textContent = String(stats.totals.feedings);
    $('dash-kpi-feedings-sub').textContent =
      stats.period === 'daily'
        ? 'Tomas registradas hoy'
        : `Prom ${stats.totals.avgFeedingsPerDay} tomas / día`;

    $('dash-kpi-care').textContent = `${stats.totals.dosesTaken} / ${stats.totals.dosesTotal}`;
    $('dash-kpi-care-sub').textContent = `Baño ${stats.totals.bathDays}/${stats.totalDays}d · Aseo ${stats.totals.hygieneDays}/${stats.totalDays}d`;

    $('dash-sleep-chart-meta').textContent =
      stats.period === 'daily'
        ? 'Por franja horaria'
        : stats.period === 'weekly'
        ? 'Horas por día de la semana'
        : 'Horas por día del mes';

    $('dash-diaper-chart-meta').textContent =
      stats.period === 'daily'
        ? 'Por franja horaria'
        : stats.period === 'weekly'
        ? 'Pipí y caca por día'
        : 'Pipí y caca por semana del mes';

    drawSingleBarChart($('chart-sleep'), stats.sleepChart);
    drawGroupedBarChart($('chart-diaper'), stats.diaperChart);

    // Detalle inferior
    const detailBody = $('dash-detail-body');
    if (stats.period === 'daily') {
      $('dash-detail-title').textContent = 'Bloques de sueño del día';
      if (stats.periodSleepLogs.length === 0) {
        detailBody.innerHTML = `<div class="empty-state"><strong>Sin registros de sueño este día</strong>Usa el botón Sueño en Inicio para registrar siestas o noche.</div>`;
      } else {
        detailBody.innerHTML = `<div class="timeline">${stats.periodSleepLogs.map(renderLogItemHtml).join('')}</div>`;
      }
    } else {
      $('dash-detail-title').textContent =
        stats.period === 'weekly' ? 'Resumen día por día (semana)' : 'Días con registros del mes';
      if (stats.breakdownRows.length === 0) {
        detailBody.innerHTML = `<div class="empty-state"><strong>Sin actividad registrada en este período</strong></div>`;
      } else {
        detailBody.innerHTML = `
          <div class="summary-table-wrap">
            <table class="summary-table">
              <thead>
                <tr>
                  <th>Día</th>
                  <th class="num">Sueño</th>
                  <th class="num">Pipí</th>
                  <th class="num">Caca</th>
                  <th class="num">Tomas</th>
                </tr>
              </thead>
              <tbody>
                ${stats.breakdownRows
                  .map(
                    (r) => `
                  <tr>
                    <td>${escapeHtml(
                      r.date.toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' })
                    )}</td>
                    <td class="num">${formatSleepDuration(r.sleepMin)}</td>
                    <td class="num">${r.pee}</td>
                    <td class="num">${r.poop}</td>
                    <td class="num">${r.feedings}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }
  }

  // ==========================================================================
  // Tab 2: Indicaciones Médicas
  // ==========================================================================
  function initScheduleFormDefaults() {
    $('sched-start-date').value = getDateKey(new Date());
    $('sched-start-time').value = '03:00';
    setScheduleFormMode('repeat');
  }

  function renderSchedulePreview() {
    const dateStr = $('sched-start-date').value || getDateKey(new Date());
    const timeStr = $('sched-start-time').value || '03:00';
    const isSingle = state.schedMode === 'single';
    const interval = isSingle ? 24 : Number($('sched-interval').value || 4);
    const mode = isSingle ? 'count' : $('sched-duration-mode').value;
    const isPermanent = !isSingle && mode === 'permanent';
    const valWrap = $('sched-duration-value-wrap');
    if (valWrap) valWrap.classList.toggle('hidden', isPermanent);
    $('sched-duration-value').required = !isSingle && !isPermanent;
    const val = isSingle ? 1 : isPermanent ? 7 : Number($('sched-duration-value').value || 1);

    $('sched-duration-label').textContent = mode === 'count' ? 'Cantidad de tomas' : 'Cantidad de días';

    const startISO = combineDateTime(dateStr, timeStr).toISOString();
    const doses = generateDoses(startISO, interval, mode, val);
    const previewEl = $('sched-preview-times');

    if (doses.length === 0) {
      previewEl.innerHTML = `<span style="font-size:0.82rem; color:var(--text-muted);">Ingresa una hora y frecuencia válidas.</span>`;
      return;
    }

    const maxShow = isPermanent ? 12 : 16;
    const pills = doses
      .slice(0, maxShow)
      .map(
        (d) =>
          `<span class="preview-pill">${isSingle ? 'Evento' : `#${d.index}`} · ${formatShortDate(
            d.scheduledISO
          )} ${formatTime(d.scheduledISO)}</span>`
      );

    if (isPermanent) {
      pills.push(`<span class="preview-pill">Permanente · continúa automáticamente cada día</span>`);
    } else if (doses.length > maxShow) {
      pills.push(`<span class="preview-pill">+ ${doses.length - maxShow} más (total ${doses.length})</span>`);
    }
    previewEl.innerHTML = pills.join('');
  }

  function renderDoseCardHtml(sched, dose, nowMs, showSchedName = false) {
    const schedMs = new Date(dose.scheduledISO).getTime();
    const diffMin = Math.round((schedMs - nowMs) / 60000);
    const isOverdue = dose.status === 'pending' && diffMin < 0;

    let cardClass = '';
    let statusBadge = '';

    if (dose.status === 'taken') {
      cardClass = 'taken';
      statusBadge = `<span class="status-tag done num">Tomada ${dose.actualISO ? formatTime(dose.actualISO) : ''}</span>`;
    } else if (dose.status === 'missed') {
      cardClass = 'missed';
      statusBadge = `<span class="status-tag overdue">No tomada</span>`;
    } else if (isOverdue) {
      cardClass = 'overdue';
      statusBadge = `<span class="status-tag overdue">Atrasada (${formatDurationEs(diffMin)})</span>`;
    } else {
      statusBadge = `<span class="status-tag pending">En ${formatDurationEs(diffMin)}</span>`;
    }

    return `
      <div class="dose-card ${cardClass}">
        <div class="dose-top">
          <div>
            <div class="dose-time num">${formatShortDate(dose.scheduledISO)} · ${formatTime(dose.scheduledISO)}</div>
            <div class="dose-sub">
              ${
                showSchedName
                  ? `<strong>${escapeHtml(sched.name)}</strong>${sched.dosage ? ` (${escapeHtml(sched.dosage)})` : ''} · `
                  : ''
              }Dosis #${dose.index}
            </div>
          </div>
          ${statusBadge}
        </div>
        <div class="dose-actions">
          ${
            dose.status !== 'taken'
              ? `<button type="button" class="btn btn-success btn-xs" data-dose-status="taken" data-sched-id="${sched.id}" data-dose-id="${dose.id}">Tomada</button>
                 <button type="button" class="btn btn-secondary btn-xs" data-dose-custom-time="true" data-sched-id="${sched.id}" data-dose-id="${dose.id}">Otra hora</button>`
              : ''
          }
          ${
            dose.status !== 'missed'
              ? `<button type="button" class="btn btn-danger-soft btn-xs" data-dose-status="missed" data-sched-id="${sched.id}" data-dose-id="${dose.id}">No tomada</button>`
              : ''
          }
          ${
            dose.status !== 'pending'
              ? `<button type="button" class="btn btn-ghost btn-xs" data-dose-status="pending" data-sched-id="${sched.id}" data-dose-id="${dose.id}">Pendiente</button>`
              : ''
          }
        </div>
      </div>
    `;
  }

  function renderSchedulesList() {
    const container = $('schedules-list');
    const schedules = state.data?.schedules || [];

    if (schedules.length === 0) {
      container.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <strong>Sin indicaciones activas</strong>
            Agrega pastillas, gotas o tomas programadas en el formulario superior.
          </div>
        </div>
      `;
      return;
    }

    const nowMs = Date.now();
    const todayKey = getDateKey(new Date());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowKey = getDateKey(tomorrow);

    container.innerHTML = schedules
      .map((sched) => {
        const isPermanent = sched.durationMode === 'permanent';
        const visibleDoses = isPermanent
          ? sched.doses.filter((d) => {
              const dk = getDateKey(d.scheduledISO);
              return dk === todayKey || dk === tomorrowKey || (d.status === 'pending' && new Date(d.scheduledISO).getTime() < nowMs);
            })
          : sched.doses;

        const statsDoses = isPermanent
          ? sched.doses.filter((d) => getDateKey(d.scheduledISO) === todayKey)
          : sched.doses;
        const total = statsDoses.length;
        const taken = statsDoses.filter((d) => d.status === 'taken').length;
        const missed = statsDoses.filter((d) => d.status === 'missed').length;
        const pct = total > 0 ? Math.round((taken / total) * 100) : 0;

        const modeDesc = isPermanent
          ? `Permanente · Cada ${sched.intervalHours} h`
          : sched.doses.length === 1
          ? `Evento único · ${formatShortDate(sched.startISO)} ${formatTime(sched.startISO)}`
          : `Cada ${sched.intervalHours} h · Inicio ${formatShortDate(sched.startISO)} ${formatTime(
              sched.startISO
            )}`;

        return `
          <article class="schedule-card">
            <div class="schedule-header">
              <div class="schedule-meta">
                <h3>${escapeHtml(sched.name)}${sched.dosage ? ` · ${escapeHtml(sched.dosage)}` : ''}</h3>
                <p class="num">
                  ${modeDesc} · Avisos: ${escapeHtml(formatOffsetsSummary(sched.notifyOffsets))}${
          sched.notes ? ` · ${escapeHtml(sched.notes)}` : ''
        }
                </p>
              </div>
              <button type="button" class="btn btn-danger-soft btn-xs" data-delete-schedule="${sched.id}">
                Eliminar
              </button>
            </div>

            <div class="progress-wrap">
              <div class="progress-info num">
                <span>${isPermanent ? 'Hoy: ' : ''}${taken} de ${total} tomadas${
          missed > 0 ? ` (${missed} no tomadas)` : ''
        }</span>
                <span>${pct}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${pct}%"></div>
              </div>
            </div>

            <div class="doses-list">
              ${(visibleDoses.length > 0 ? visibleDoses : sched.doses.slice(0, 8))
                .map((d) => renderDoseCardHtml(sched, d, nowMs, false))
                .join('')}
            </div>
          </article>
        `;
      })
      .join('');
  }

  async function markDoseStatus(scheduleId, doseId, status, customISO = null) {
    const sched = state.data.schedules.find((s) => s.id === scheduleId);
    if (!sched) return;
    const dose = sched.doses.find((d) => d.id === doseId);
    if (!dose) return;

    const actualISO = status === 'pending' ? null : customISO || new Date().toISOString();
    const caregiver = status === 'pending' ? null : state.user.name;

    try {
      await updateDose(doseId, { status, actualISO, caregiver });
      await refreshFromCloud(true);
      if (status === 'taken') showToast(`${sched.name} (#${dose.index}) marcada como tomada`);
      else if (status === 'missed') showToast(`${sched.name} (#${dose.index}) marcada como no tomada`);
      else showToast(`Dosis #${dose.index} vuelta a pendiente`);
    } catch (err) {
      showToast(err.message);
    }
  }

  // ==========================================================================
  // Tab 3: Historial por Fecha
  // ==========================================================================
  function renderHistory() {
    if (!state.data) return;
    const targetDate = state.historyDate;
    const filter = state.historyFilter;

    const entries = [];
    for (const log of state.data.logs) {
      if (getDateKey(log.timestamp) === targetDate) {
        entries.push(log);
      }
    }

    for (const sched of state.data.schedules) {
      for (const dose of sched.doses) {
        if (dose.status !== 'pending' && dose.actualISO && getDateKey(dose.actualISO) === targetDate) {
          entries.push({
            id: `hist_${dose.id}`,
            type: 'dose',
            name: `${sched.name} (Dosis #${dose.index})`,
            dosage: sched.dosage,
            status: dose.status,
            timestamp: dose.actualISO,
            caregiver: dose.caregiver,
            note: `Programada para las ${formatTime(dose.scheduledISO)}`,
          });
        }
      }
    }

    const filtered = entries
      .filter((item) => filter === 'all' || item.type === filter)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    const container = $('history-timeline');
    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>Sin registros para esta fecha</strong>
          Selecciona otro día o cambia el filtro.
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(renderLogItemHtml).join('');
  }

  function switchHistoryView(view) {
    state.historyView = view === 'analytics' ? 'analytics' : 'logs';
    $('seg-btn-logs')?.classList.toggle('active', state.historyView === 'logs');
    $('seg-btn-analytics')?.classList.toggle('active', state.historyView === 'analytics');
    $('history-logs-view')?.classList.toggle('hidden', state.historyView !== 'logs');
    $('history-analytics-view')?.classList.toggle('hidden', state.historyView !== 'analytics');
    $('history-today')?.classList.toggle('hidden', state.historyView !== 'logs');
    if (state.historyView === 'analytics') {
      requestAnimationFrame(() => renderAnalyticsDashboard());
    } else {
      renderHistory();
    }
  }

  function formatGalleryGroupDate(dateKey) {
    const todayKey = getDateKey(new Date());
    if (dateKey === todayKey) return 'Hoy';
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (dateKey === getDateKey(yesterday)) return 'Ayer';
    const d = combineDateTime(dateKey, '12:00');
    return d.toLocaleDateString('es-CL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
    });
  }

  function renderPhotosGallery() {
    const allItems = state.data?.photos || [];
    const photoCount = allItems.filter((p) => p.mediaType !== 'video').length;
    const videoCount = allItems.filter((p) => p.mediaType === 'video').length;

    const summaryEl = $('gallery-summary-meta');
    if (summaryEl) {
      summaryEl.textContent = `${photoCount} ${photoCount === 1 ? 'foto' : 'fotos'} · ${videoCount} ${
        videoCount === 1 ? 'video' : 'videos'
      }`;
    }

    const typeFilterEl = $('gallery-type-filters');
    if (typeFilterEl) {
      const btnAll = typeFilterEl.querySelector('[data-gallery-type="all"]');
      const btnPhoto = typeFilterEl.querySelector('[data-gallery-type="photo"]');
      const btnVideo = typeFilterEl.querySelector('[data-gallery-type="video"]');
      if (btnAll) btnAll.textContent = `Todos (${allItems.length})`;
      if (btnPhoto) btnPhoto.textContent = `Fotos (${photoCount})`;
      if (btnVideo) btnVideo.textContent = `Videos (${videoCount})`;
      typeFilterEl.querySelectorAll('[data-gallery-type]').forEach((btn) => {
        btn.classList.toggle('selected', btn.dataset.galleryType === state.galleryTypeFilter);
      });
    }

    const catFilterEl = $('gallery-cat-filters');
    if (catFilterEl) {
      catFilterEl.querySelectorAll('[data-gallery-cat]').forEach((btn) => {
        btn.classList.toggle('selected', btn.dataset.galleryCat === state.galleryCatFilter);
      });
    }

    const folderLink = $('link-open-drive-folder');
    if (folderLink) {
      if (state.driveStatus?.folderUrl) {
        folderLink.href = state.driveStatus.folderUrl;
        folderLink.classList.remove('hidden');
      } else {
        folderLink.classList.add('hidden');
      }
    }

    const filtered = allItems.filter((item) => {
      if (state.galleryTypeFilter === 'photo' && item.mediaType === 'video') return false;
      if (state.galleryTypeFilter === 'video' && item.mediaType !== 'video') return false;
      if (state.galleryCatFilter !== 'all' && item.category !== state.galleryCatFilter) return false;
      return true;
    });

    const grid = $('photos-gallery-grid');
    if (!grid) return;

    if (filtered.length === 0) {
      const isFiltered = state.galleryTypeFilter !== 'all' || state.galleryCatFilter !== 'all';
      grid.innerHTML = `
        <div class="empty-state">
          <strong>${isFiltered ? 'Sin recuerdos con este filtro' : 'La galería está lista'}</strong>
          ${
            isFiltered
              ? 'Prueba cambiando el filtro superior para ver todas las fotos y videos.'
              : 'Toca "+ Subir fotos o videos" para guardar recuerdos de Elian (puedes subir varias fotos a la vez o videos).'
          }
        </div>
      `;
      return;
    }

    // Agrupar recuerdos por fecha (más reciente primero)
    const groups = new Map();
    for (const item of filtered) {
      const dk = getDateKey(item.takenAt);
      if (!groups.has(dk)) groups.set(dk, []);
      groups.get(dk).push(item);
    }

    const sectionsHtml = [];
    for (const [dateKey, items] of groups.entries()) {
      const tilesHtml = items
        .map((p) => {
          const catLabel = PHOTO_CATEGORY_LABELS[p.category] || 'Recuerdo';
          const isVideo = p.mediaType === 'video';
          const durLabel = isVideo && p.durationSeconds ? formatVideoDuration(p.durationSeconds) : '';
          return `
            <button type="button" class="photo-tile ${isVideo ? 'is-video' : ''}" data-open-photo="${p.id}">
              <div class="photo-tile-media">
                ${
                  p.thumbDataUrl
                    ? `<img src="${escapeHtml(p.thumbDataUrl)}" alt="${escapeHtml(p.caption || 'Recuerdo de Elian')}" loading="lazy" />`
                    : `<div class="video-fallback-tile" aria-hidden="true"><span>Video</span></div>`
                }
                ${
                  isVideo
                    ? `<span class="video-play-overlay" aria-hidden="true">▶</span>
                       <span class="video-duration-pill num">${durLabel || 'VIDEO'}</span>`
                    : ''
                }
              </div>
              <div class="photo-tile-meta">
                <strong>${escapeHtml(p.caption || (isVideo ? 'Video de Elian' : catLabel))}</strong>
                <span class="num">${formatTime(p.takenAt)} · ${escapeHtml(p.caregiver)}</span>
              </div>
            </button>
          `;
        })
        .join('');

      sectionsHtml.push(`
        <section class="gallery-date-group">
          <div class="gallery-date-heading">
            <span>${escapeHtml(formatGalleryGroupDate(dateKey))}</span>
            <span class="gallery-date-count num">${items.length}</span>
          </div>
          <div class="photo-grid">${tilesHtml}</div>
        </section>
      `);
    }

    grid.innerHTML = sectionsHtml.join('');
  }

  async function openPhotoViewer(photoId) {
    const item = (state.data?.photos || []).find((p) => p.id === photoId);
    if (!item) return;

    state.viewerPhotoId = item.id;
    const isVideo = item.mediaType === 'video';
    const catLabel = PHOTO_CATEGORY_LABELS[item.category] || 'Recuerdo';
    const imgEl = $('photo-viewer-img');
    const videoEl = $('photo-viewer-video');
    const statusEl = $('photo-viewer-status');
    const driveLink = $('photo-viewer-drive-link');
    const delBtn = $('photo-viewer-delete');

    $('photo-viewer-title').textContent = item.caption || (isVideo ? 'Video de Elian' : catLabel);
    const metaParts = [
      isVideo ? 'Video' : catLabel,
      `${formatShortDate(item.takenAt)} ${formatTime(item.takenAt)}`,
      `Por ${item.caregiver}`,
    ];
    if (isVideo && item.durationSeconds) metaParts.push(formatVideoDuration(item.durationSeconds));
    if (item.fileSize) metaParts.push(formatFileSizeShort(item.fileSize));
    $('photo-viewer-meta').textContent = metaParts.join(' · ');

    if (delBtn) delBtn.textContent = isVideo ? 'Eliminar video' : 'Eliminar foto';

    // Reset ambos elementos antes de cargar
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();

    if (isVideo) {
      imgEl.classList.add('hidden');
      videoEl.classList.remove('hidden');
      if (item.thumbDataUrl) videoEl.poster = item.thumbDataUrl;
      else videoEl.removeAttribute('poster');
      statusEl.textContent = 'Cargando video...';
      driveLink.classList.add('hidden');
      $('photo-viewer-backdrop').classList.remove('hidden');

      try {
        const signedUrl = await getMediaSignedUrl(item.storagePath, 3600);
        if (state.viewerPhotoId === item.id && signedUrl) {
          videoEl.src = signedUrl;
          videoEl.load();
          statusEl.textContent = 'Listo para reproducir.';
          driveLink.href = signedUrl;
          driveLink.textContent = 'Abrir / Descargar video';
          driveLink.classList.remove('hidden');
        }
      } catch {
        if (state.viewerPhotoId === item.id) {
          statusEl.textContent = 'No se pudo cargar el video en este momento.';
        }
      }
      return;
    }

    // Foto (desde Drive o Supabase Storage)
    videoEl.classList.add('hidden');
    imgEl.classList.remove('hidden');
    imgEl.src = item.thumbDataUrl || '';

    if (item.webViewLink) {
      driveLink.href = item.webViewLink;
      driveLink.textContent = 'Abrir en Google Drive';
      driveLink.classList.remove('hidden');
    } else {
      driveLink.classList.add('hidden');
    }

    statusEl.textContent = item.storagePath
      ? 'Cargando foto en alta calidad...'
      : 'Cargando alta calidad desde Google Drive...';
    $('photo-viewer-backdrop').classList.remove('hidden');

    try {
      if (item.storagePath) {
        const signedUrl = await getMediaSignedUrl(item.storagePath, 3600);
        if (state.viewerPhotoId === item.id && signedUrl) {
          imgEl.src = signedUrl;
          statusEl.textContent = 'Foto cargada en alta calidad.';
          driveLink.href = signedUrl;
          driveLink.textContent = 'Abrir original';
          driveLink.classList.remove('hidden');
        }
      } else {
        const full = await getFullPhotoFromDrive(item.id);
        if (state.viewerPhotoId === item.id && full?.dataUrl) {
          imgEl.src = full.dataUrl;
          statusEl.textContent = 'Alta calidad cargada desde Google Drive.';
        }
      }
    } catch {
      if (state.viewerPhotoId === item.id) {
        statusEl.textContent = 'Mostrando vista previa (no se pudo cargar alta calidad ahora).';
      }
    }
  }

  function closePhotoViewer() {
    const videoEl = $('photo-viewer-video');
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
    }
    $('photo-viewer-backdrop').classList.add('hidden');
    state.viewerPhotoId = null;
  }

  function checkLegacyMigrationBanner() {
    const legacy = detectLegacyLocalData();
    const banner = $('legacy-migrate-banner');
    if (!legacy) {
      banner.classList.add('hidden');
      return;
    }
    const parts = [];
    if (legacy.logs.length > 0) parts.push(`${legacy.logs.length} registros`);
    if (legacy.schedules.length > 0) parts.push(`${legacy.schedules.length} indicaciones`);
    if (legacy.routineDaysCount > 0) parts.push(`${legacy.routineDaysCount} días de rutina`);
    if (legacy.fixedReminders.length > 0) parts.push(`${legacy.fixedReminders.length} recordatorios`);
    $('legacy-migrate-summary').textContent = `Encontramos ${parts.join(', ')} guardados antes de activar la nube. Puedes subirlos ahora a la bitácora compartida de Elian.`;
    banner.classList.remove('hidden');
  }

  // ==========================================================================
  // Tab 4: Gestión de Usuarios (Admin) y Recordatorios
  // ==========================================================================
  function syncSettingsForms() {
    if (!state.data) return;
    renderAllOffsetPickers();
  }

  function renderAdminUsers() {
    if (state.user?.role !== 'admin') return;
    const users = state.caregivers || [];
    const container = $('admin-users-list');

    if (users.length === 0) {
      container.innerHTML = `<div style="font-size:0.83rem; color:var(--text-muted);">Cargando usuarios...</div>`;
      return;
    }

    container.innerHTML = users
      .map((u) => {
        const isMe = u.id === state.user.id;
        return `
          <div class="item-row">
            <div class="item-row-info">
              <strong>${escapeHtml(u.name)}${isMe ? ' (Tú)' : ''}</strong>
              <span>Usuario: ${escapeHtml(u.username)} · ${u.role === 'admin' ? 'Administrador' : 'Cuidador'} · ${
          u.active ? 'Activo' : 'Desactivado'
        }</span>
            </div>
            <div class="item-row-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-admin-pass="${u.id}">Clave</button>
              ${
                !isMe
                  ? `<button type="button" class="btn btn-ghost btn-xs" data-admin-toggle="${u.id}">${
                      u.active ? 'Desactivar' : 'Activar'
                    }</button>
                     <button type="button" class="btn btn-danger-soft btn-xs" data-admin-delete="${u.id}">Eliminar</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderFixedReminders() {
    const list = state.data?.settings?.fixedReminders || [];
    const container = $('fixed-reminders-list');
    if (list.length === 0) {
      container.innerHTML = `<div style="font-size:0.83rem; color:var(--text-muted); padding:4px 0;">Sin recordatorios diarios fijos.</div>`;
      return;
    }
    const todayKey = getDateKey(new Date());
    container.innerHTML = list
      .slice()
      .sort((a, b) => a.time.localeCompare(b.time))
      .map(
        (r) => `
        <div class="item-row">
          <div class="item-row-info">
            <strong class="num">${escapeHtml(r.time)} · ${escapeHtml(r.title)}</strong>
            <span>${r.lastCompletedDate === todayKey ? 'Completado hoy' : 'Diario'} · Avisos: ${escapeHtml(
          formatOffsetsSummary(r.notifyOffsets || [60, 30, 0])
        )}</span>
          </div>
          <button type="button" class="btn btn-danger-soft btn-xs" data-delete-reminder="${r.id}">Eliminar</button>
        </div>
      `
      )
      .join('');
  }

  // ==========================================================================
  // Eventos Globales
  // ==========================================================================
  function initAppEvents() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('btn-goto-schedules').addEventListener('click', () => {
      state.planView = 'schedules';
      switchTab('schedules');
    });
    $('kpi-goto-plan')?.addEventListener('click', () => {
      state.planView = 'schedules';
      switchTab('schedules');
    });
    $('btn-goto-history').addEventListener('click', () => {
      state.historyView = 'logs';
      switchTab('history');
    });

    // Subvistas del Plan (Indicaciones / Recordatorios diarios) y formulario desplegable
    document.querySelectorAll('[data-plan-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchPlanView(btn.dataset.planView));
    });
    $('btn-toggle-schedule-form')?.addEventListener('click', () => {
      const isHidden = $('schedule-form-card').classList.contains('hidden');
      setScheduleFormOpen(isHidden);
      if (isHidden) $('sched-name')?.focus();
    });
    $('btn-close-schedule-form')?.addEventListener('click', () => setScheduleFormOpen(false));

    // Formulario desplegable de notas compartidas
    $('btn-toggle-note-form')?.addEventListener('click', () => {
      const isHidden = $('shared-note-form-wrap').classList.contains('hidden');
      setNoteFormOpen(isHidden);
    });
    $('btn-cancel-note-form')?.addEventListener('click', () => setNoteFormOpen(false));

    $('btn-migrate-legacy').addEventListener('click', async () => {
      const legacy = detectLegacyLocalData();
      if (!legacy) {
        $('legacy-migrate-banner').classList.add('hidden');
        return;
      }
      const btn = $('btn-migrate-legacy');
      btn.disabled = true;
      btn.textContent = 'Subiendo datos...';
      try {
        await migrateLegacyLocalDataToCloud(legacy, state.user, state.data.settings);
        $('legacy-migrate-banner').classList.add('hidden');
        await refreshFromCloud(true);
        showToast('Datos anteriores recuperados y guardados en la nube');
      } catch (err) {
        showToast(err.message || 'No se pudieron migrar los datos');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Recuperar y subir a la nube';
      }
    });

    $('btn-dismiss-legacy').addEventListener('click', () => {
      dismissLegacyLocalData();
      $('legacy-migrate-banner').classList.add('hidden');
      showToast('Aviso descartado');
    });
    $('btn-logout').addEventListener('click', () => logout());
    $('btn-open-alerts').addEventListener('click', openLoginAlertsModal);

    $('btn-toggle-theme').addEventListener('click', () => {
      const next = getSavedTheme() === 'night' ? 'day' : 'night';
      saveTheme(next);
      applyTheme(next);
      if (state.activeTab === 'history' && state.historyView === 'analytics') renderAnalyticsDashboard();
    });

    // Controles de Gráficas en Bitácora
    document.querySelectorAll('[data-dash-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dashPeriod = btn.dataset.dashPeriod;
        renderAnalyticsDashboard();
      });
    });

    $('dash-prev-btn').addEventListener('click', () => shiftDashboardAnchor(-1));
    $('dash-next-btn').addEventListener('click', () => shiftDashboardAnchor(1));
    $('dash-today-btn').addEventListener('click', () => {
      state.dashAnchorDate = new Date();
      renderAnalyticsDashboard();
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (state.activeTab !== 'history' || state.historyView !== 'analytics') return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => renderAnalyticsDashboard(), 150);
    });

    document.querySelectorAll('[data-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.quick;
        if (kind === 'new-schedule') {
          state.planView = 'schedules';
          switchTab('schedules');
          setScheduleFormOpen(true);
          $('sched-name')?.focus();
        } else {
          openLogModal(kind);
        }
      });
    });

    $('close-log-modal').addEventListener('click', closeLogModal);
    $('cancel-log-modal').addEventListener('click', closeLogModal);
    $('log-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'log-modal-backdrop') closeLogModal();
    });
    $('log-modal-form').addEventListener('submit', handleLogModalSubmit);

    $('log-modal-body').addEventListener('click', (e) => {
      const editNoteCat = e.target.closest('[data-edit-note-cat]');
      if (editNoteCat) {
        state.modalContext.editNoteCat = editNoteCat.dataset.editNoteCat;
        $('modal-edit-note-cats')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === editNoteCat));
        return;
      }

      const feedChip = e.target.closest('[data-feed-sub]');
      if (feedChip) {
        state.modalContext.subType = feedChip.dataset.feedSub;
        $('modal-feed-chips')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === feedChip));
        return;
      }

      const triBtn = e.target.closest('.tri-btn');
      if (triBtn) {
        const group = triBtn.closest('[data-tri-group]');
        const field = group.dataset.triGroup;
        const val = triBtn.dataset.val;
        state.modalContext[field] = val;
        group.querySelectorAll('.tri-btn').forEach((b) => {
          b.classList.remove('active-yes', 'active-no', 'active-pending');
        });
        triBtn.classList.add(val === 'yes' ? 'active-yes' : val === 'no' ? 'active-no' : 'active-pending');
        return;
      }

      const diaperChip = e.target.closest('[data-diaper-mode]');
      if (diaperChip) {
        state.modalContext.diaperMode = diaperChip.dataset.diaperMode;
        $('modal-diaper-chips')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === diaperChip));
        const showPoop = state.modalContext.diaperMode === 'poop' || state.modalContext.diaperMode === 'both';
        $('poop-detail-wrap').classList.toggle('hidden', !showPoop);
        return;
      }

      const poopChip = e.target.closest('[data-poop-detail]');
      if (poopChip) {
        state.modalContext.poopDetail = poopChip.dataset.poopDetail;
        $('modal-poop-chips')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === poopChip));
        return;
      }

      const gasChip = e.target.closest('[data-gas-mode]');
      if (gasChip) {
        state.modalContext.gasMode = gasChip.dataset.gasMode;
        $('modal-gas-chips')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === gasChip));
        return;
      }

      const sleepPreset = e.target.closest('[data-sleep-mins]');
      if (sleepPreset) {
        const mins = Number(sleepPreset.dataset.sleepMins);
        const endDate = new Date();
        const startDate = new Date(endDate.getTime() - mins * 60000);
        const sp = toLocalDateTimeInputs(startDate);
        const ep = toLocalDateTimeInputs(endDate);
        $('modal-date').value = sp.date;
        $('modal-time').value = sp.time;
        $('modal-sleep-end-date').value = ep.date;
        $('modal-sleep-end-time').value = ep.time;
        $('modal-sleep-presets')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === sleepPreset));
        updateSleepModalDuration();
        return;
      }

      const sleepQual = e.target.closest('[data-sleep-qual]');
      if (sleepQual) {
        state.modalContext.sleepQuality = sleepQual.dataset.sleepQual;
        $('modal-sleep-quality')
          .querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === sleepQual));
        return;
      }

      const timeShortcut = e.target.closest('[data-time-offset]');
      if (timeShortcut) {
        const offsetMin = Number(timeShortcut.dataset.timeOffset);
        const d = new Date(Date.now() + offsetMin * 60000);
        const parts = toLocalDateTimeInputs(d);
        $('modal-date').value = parts.date;
        $('modal-time').value = parts.time;
        return;
      }

      const mediaCatChip = e.target.closest('[data-media-cat]');
      if (mediaCatChip) {
        state.modalContext.mediaCategory = mediaCatChip.dataset.mediaCat;
        $('modal-media-cat-chips')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === mediaCatChip));
        return;
      }

      const removeMediaBtn = e.target.closest('[data-remove-media-idx]');
      if (removeMediaBtn) {
        const idx = Number(removeMediaBtn.dataset.removeMediaIdx);
        const items = state.modalContext?.selectedMediaItems || [];
        if (idx >= 0 && idx < items.length) {
          if (items[idx].previewUrl) URL.revokeObjectURL(items[idx].previewUrl);
          items.splice(idx, 1);
          renderModalMediaQueue();
        }
      }
    });

    $('log-modal-body').addEventListener('change', (e) => {
      if (
        e.target.id === 'modal-date' ||
        e.target.id === 'modal-time' ||
        e.target.id === 'modal-sleep-end-date' ||
        e.target.id === 'modal-sleep-end-time'
      ) {
        updateSleepModalDuration();
      }
      if (
        e.target.id === 'modal-media-multi' ||
        e.target.id === 'modal-photo-camera' ||
        e.target.id === 'modal-video-camera'
      ) {
        addFilesToModalQueue(e.target.files);
        e.target.value = '';
      }
    });

    // Subvistas de Bitácora (Historial / Gráficas)
    document.querySelectorAll('[data-history-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchHistoryView(btn.dataset.historyView));
    });

    // Sección dedicada de Galería (filtros y subida múltiple)
    $('btn-upload-media-gallery')?.addEventListener('click', () => openLogModal('media'));

    $('gallery-type-filters')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-gallery-type]');
      if (!chip) return;
      state.galleryTypeFilter = chip.dataset.galleryType;
      renderPhotosGallery();
    });

    $('gallery-cat-filters')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-gallery-cat]');
      if (!chip) return;
      state.galleryCatFilter = chip.dataset.galleryCat;
      renderPhotosGallery();
    });

    $('close-photo-viewer').addEventListener('click', closePhotoViewer);
    $('photo-viewer-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'photo-viewer-backdrop') closePhotoViewer();
    });

    $('photo-viewer-delete').addEventListener('click', async () => {
      const photoId = state.viewerPhotoId;
      const item = (state.data?.photos || []).find((p) => p.id === photoId);
      if (!item) return;
      const isVideo = item.mediaType === 'video';
      const confirmMsg = isVideo
        ? '¿Eliminar este video permanentemente de la galería?'
        : item.storagePath
        ? '¿Eliminar esta foto permanentemente de la galería?'
        : '¿Eliminar esta foto de la galería y enviarla a la papelera de Google Drive?';
      if (!confirm(confirmMsg)) {
        return;
      }
      const btn = $('photo-viewer-delete');
      btn.disabled = true;
      btn.textContent = 'Eliminando...';
      try {
        await deleteMediaItem(item);
        closePhotoViewer();
        await refreshFromCloud(true);
        showToast(isVideo ? 'Video eliminado' : 'Foto eliminada');
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = isVideo ? 'Eliminar video' : 'Eliminar foto';
      }
    });

    $('close-login-alerts').addEventListener('click', closeLoginAlertsModal);
    $('ok-login-alerts').addEventListener('click', closeLoginAlertsModal);
    $('login-alerts-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'login-alerts-backdrop') closeLoginAlertsModal();
    });

    // Delegación global de clics
    document.addEventListener('click', async (e) => {
      const noteDoneBtn = e.target.closest('[data-note-toggle-done]');
      if (noteDoneBtn) {
        const target = (state.data?.notes || []).find((n) => n.id === noteDoneBtn.dataset.noteToggleDone);
        if (target) {
          try {
            await updateSharedNote(target.id, { done: !target.done, updatedByName: state.user.name });
            await refreshFromCloud(true);
            showToast(!target.done ? 'Nota marcada como lista' : 'Nota vuelta a pendiente');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const notePinBtn = e.target.closest('[data-note-toggle-pin]');
      if (notePinBtn) {
        const target = (state.data?.notes || []).find((n) => n.id === notePinBtn.dataset.noteTogglePin);
        if (target) {
          try {
            await updateSharedNote(target.id, { pinned: !target.pinned, updatedByName: state.user.name });
            await refreshFromCloud(true);
            showToast(!target.pinned ? 'Nota fijada arriba' : 'Nota desfijada');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const noteEditBtn = e.target.closest('[data-note-edit]');
      if (noteEditBtn) {
        openLogModal('edit-shared-note', { noteId: noteEditBtn.dataset.noteEdit });
        return;
      }

      const noteDelBtn = e.target.closest('[data-note-delete]');
      if (noteDelBtn) {
        if (confirm('¿Eliminar esta nota compartida?')) {
          try {
            await deleteSharedNote(noteDelBtn.dataset.noteDelete);
            await refreshFromCloud(true);
            showToast('Nota eliminada');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const schedModeBtn = e.target.closest('[data-sched-mode]');
      if (schedModeBtn) {
        setScheduleFormMode(schedModeBtn.dataset.schedMode);
        return;
      }

      const alertBtn = e.target.closest('[data-alert-action]');
      if (alertBtn) {
        await handleAlertAction(alertBtn);
        return;
      }

      const openPhotoBtn = e.target.closest('[data-open-photo]');
      if (openPhotoBtn) {
        openPhotoViewer(openPhotoBtn.dataset.openPhoto);
        return;
      }

      const quickRoutineModal = e.target.closest('[data-quick-routine-modal]');
      if (quickRoutineModal) {
        await markRoutine(quickRoutineModal.dataset.quickRoutineModal, new Date().toISOString());
        openLoginAlertsModal();
        return;
      }

      const routineNow = e.target.closest('[data-routine-now]');
      if (routineNow) {
        await markRoutine(routineNow.dataset.routineNow, new Date().toISOString());
        return;
      }

      const routineCustom = e.target.closest('[data-routine-custom]');
      if (routineCustom) {
        openLogModal('routine', { routineType: routineCustom.dataset.routineCustom });
        return;
      }

      const routineUndo = e.target.closest('[data-routine-undo]');
      if (routineUndo) {
        await undoRoutine(routineUndo.dataset.routineUndo);
        return;
      }

      const hygieneChip = e.target.closest('[data-hygiene-item]');
      if (hygieneChip) {
        const todayKey = getDateKey(new Date());
        const routine = ensureDayRoutine(state.data, todayKey);
        const key = hygieneChip.dataset.hygieneItem;
        routine.hygiene.items[key] = !routine.hygiene.items[key];
        renderRoutineCards(todayKey);
        try {
          await updateHygieneItems(todayKey, routine.hygiene.items);
        } catch (err) {
          showToast(err.message);
          await refreshFromCloud(true);
        }
        return;
      }

      const setGasBtn = e.target.closest('[data-set-gas]');
      if (setGasBtn) {
        await setFeedingGasValue(setGasBtn.dataset.logId, setGasBtn.dataset.setGas, setGasBtn.dataset.gasVal);
        return;
      }

      const gasToggle = e.target.closest('[data-cycle-gas]');
      if (gasToggle) {
        await cycleFeedingGas(gasToggle.dataset.logId, gasToggle.dataset.cycleGas);
        return;
      }

      const editLogBtn = e.target.closest('[data-edit-log-time]');
      if (editLogBtn) {
        const log = state.data.logs.find((l) => l.id === editLogBtn.dataset.editLogTime);
        if (log) {
          openLogModal(log.type, { editLog: log, routineType: log.routineType || undefined });
        }
        return;
      }

      const delLogBtn = e.target.closest('[data-delete-log]');
      if (delLogBtn) {
        const id = delLogBtn.dataset.deleteLog;
        const targetLog = state.data.logs.find((l) => l.id === id);
        if (targetLog && confirm('¿Eliminar este registro?')) {
          try {
            await deleteLog(id);
            if (targetLog.type === 'routine') {
              const dk = getDateKey(targetLog.timestamp);
              const remainingSame = state.data.logs.find(
                (l) =>
                  l.id !== id &&
                  l.type === 'routine' &&
                  l.routineType === targetLog.routineType &&
                  getDateKey(l.timestamp) === dk
              );
              const r = ensureDayRoutine(state.data, dk);
              if (remainingSame) {
                r[targetLog.routineType].done = true;
                r[targetLog.routineType].timestamp = remainingSame.timestamp;
                r[targetLog.routineType].note = remainingSame.note || '';
              } else {
                r[targetLog.routineType].done = false;
                r[targetLog.routineType].timestamp = null;
                r[targetLog.routineType].note = '';
              }
              await upsertDailyRoutine(dk, r);
            }
            await refreshFromCloud(true);
            showToast('Registro eliminado');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const doseStatusBtn = e.target.closest('[data-dose-status]');
      if (doseStatusBtn) {
        await markDoseStatus(
          doseStatusBtn.dataset.schedId,
          doseStatusBtn.dataset.doseId,
          doseStatusBtn.dataset.doseStatus
        );
        return;
      }

      const doseTimeBtn = e.target.closest('[data-dose-custom-time]');
      if (doseTimeBtn) {
        openLogModal('edit-dose-time', {
          scheduleId: doseTimeBtn.dataset.schedId,
          doseId: doseTimeBtn.dataset.doseId,
        });
        return;
      }

      const delSchedBtn = e.target.closest('[data-delete-schedule]');
      if (delSchedBtn) {
        if (confirm('¿Eliminar esta indicación y sus tomas calculadas?')) {
          try {
            await deleteSchedule(delSchedBtn.dataset.deleteSchedule);
            await refreshFromCloud(true);
            showToast('Indicación eliminada');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const delRemBtn = e.target.closest('[data-delete-reminder]');
      if (delRemBtn) {
        state.data.settings.fixedReminders = state.data.settings.fixedReminders.filter(
          (r) => r.id !== delRemBtn.dataset.deleteReminder
        );
        try {
          await updateSettings(state.data.settings);
          renderAll();
          showToast('Recordatorio eliminado');
        } catch (err) {
          showToast(err.message);
          await refreshFromCloud(true);
        }
        return;
      }

      // Acciones de Administrador de usuarios
      const adminPassBtn = e.target.closest('[data-admin-pass]');
      if (adminPassBtn) {
        openLogModal('change-user-password', { userId: adminPassBtn.dataset.adminPass });
        return;
      }

      const adminToggleBtn = e.target.closest('[data-admin-toggle]');
      if (adminToggleBtn) {
        try {
          const updated = await toggleUserActiveByAdmin(adminToggleBtn.dataset.adminToggle);
          await refreshFromCloud(true);
          showToast(updated.active ? 'Usuario activado' : 'Usuario desactivado');
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      const adminDelBtn = e.target.closest('[data-admin-delete]');
      if (adminDelBtn) {
        if (confirm('¿Eliminar este usuario permanentemente?')) {
          try {
            await deleteUserByAdmin(adminDelBtn.dataset.adminDelete);
            await refreshFromCloud(true);
            showToast('Usuario eliminado');
          } catch (err) {
            showToast(err.message);
          }
        }
      }
    });

    // Notas y recordatorios en conjunto
    $('shared-note-cat-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-note-cat]');
      if (!chip) return;
      state.noteCategory = chip.dataset.noteCat;
      $('shared-note-cat-chips')
        .querySelectorAll('.chip')
        .forEach((c) => c.classList.toggle('selected', c === chip));
    });

    $('shared-notes-filter').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-notes-filter]');
      if (!chip) return;
      state.notesFilter = chip.dataset.notesFilter;
      $('shared-notes-filter')
        .querySelectorAll('.chip')
        .forEach((c) => c.classList.toggle('selected', c === chip));
      renderSharedNotes();
    });

    $('shared-note-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('shared-note-input');
      const content = input.value.trim();
      if (!content) return;
      const btn = $('shared-note-form').querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Guardando...';
      try {
        await createSharedNote({
          content,
          category: state.noteCategory,
          pinned: $('shared-note-pin').checked,
          authorName: state.user.name,
          userId: state.user.id,
        });
        input.value = '';
        $('shared-note-pin').checked = false;
        setNoteFormOpen(false);
        await refreshFromCloud(true);
        showToast('Nota compartida agregada');
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Agregar nota';
      }
    });

    // Crear usuario (Solo Admin)
    $('admin-create-user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('admin-create-user-form').querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Creando...';
      try {
        const created = await createUserByAdmin({
          name: $('new-user-name').value,
          username: $('new-user-username').value,
          password: $('new-user-password').value,
          role: $('new-user-role').value,
        });
        $('new-user-name').value = '';
        $('new-user-username').value = '';
        $('new-user-password').value = '';
        $('new-user-role').value = 'caregiver';
        await refreshFromCloud(true);
        showToast(`Usuario "${created.username}" creado`);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Crear usuario';
      }
    });

    // Selección múltiple de cuándo notificar (indicaciones, alimentación, recordatorios diarios)
    document.addEventListener('click', (e) => {
      const offChip = e.target.closest('[data-offset-group]');
      if (!offChip) return;
      const group = offChip.dataset.offsetGroup;
      const mins = Number(offChip.dataset.offsetMin);
      const key =
        group === 'sched' ? 'schedNotifyOffsets' : group === 'feed' ? 'feedNotifyOffsets' : 'remNotifyOffsets';
      const set = new Set(state[key]);
      if (set.has(mins)) {
        if (set.size > 1) set.delete(mins);
        else showToast('Deja al menos un horario de aviso');
      } else {
        set.add(mins);
      }
      state[key] = normalizeOffsets(Array.from(set), [0]);
      renderAllOffsetPickers();
    });

    function addCustomOffset(valId, unitId, stateKey) {
      const rawVal = Number($(valId).value);
      const unit = Number($(unitId).value || 1);
      if (!rawVal || rawVal <= 0) {
        showToast('Ingresa un número mayor a 0');
        return;
      }
      const totalMin = Math.round(rawVal * unit);
      state[stateKey] = normalizeOffsets([...state[stateKey], totalMin], [totalMin]);
      $(valId).value = '';
      renderAllOffsetPickers();
      showToast(`Aviso agregado: ${formatOffsetLabel(totalMin)}`);
    }

    $('btn-add-sched-offset').addEventListener('click', () =>
      addCustomOffset('sched-custom-val', 'sched-custom-unit', 'schedNotifyOffsets')
    );
    $('btn-add-rem-offset').addEventListener('click', () =>
      addCustomOffset('rem-custom-val', 'rem-custom-unit', 'remNotifyOffsets')
    );

    $('interval-presets').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-hours]');
      if (!chip) return;
      $('sched-interval').value = chip.dataset.hours;
      $('interval-presets')
        .querySelectorAll('.chip')
        .forEach((c) => c.classList.toggle('selected', c === chip));
      renderSchedulePreview();
    });

    ['sched-interval', 'sched-start-date', 'sched-start-time', 'sched-duration-mode', 'sched-duration-value'].forEach(
      (id) => {
        $(id).addEventListener('input', renderSchedulePreview);
        $(id).addEventListener('change', renderSchedulePreview);
      }
    );

    $('schedule-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('schedule-form').querySelector('button[type="submit"]');
      const name = $('sched-name').value.trim();
      const category = $('sched-category').value;
      const dosage = $('sched-dosage').value.trim();
      const isSingle = state.schedMode === 'single';
      const intervalHours = isSingle ? 24 : Number($('sched-interval').value);
      const startDate = $('sched-start-date').value;
      const startTime = $('sched-start-time').value;
      const durationMode = isSingle ? 'count' : $('sched-duration-mode').value;
      const isPermanent = !isSingle && durationMode === 'permanent';
      const durationValue = isSingle ? 1 : isPermanent ? 7 : Number($('sched-duration-value').value);
      const notes = $('sched-notes').value.trim();
      const notifyOffsets = normalizeOffsets(state.schedNotifyOffsets, [30, 0]);

      const startISO = combineDateTime(startDate, startTime).toISOString();
      const doses = generateDoses(startISO, intervalHours, durationMode, durationValue);

      if (doses.length === 0) {
        showToast('Revisa los valores de frecuencia y duración');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Guardando...';
      try {
        await createScheduleWithDoses(
          {
            name,
            category,
            dosage,
            intervalHours,
            startISO,
            durationMode,
            durationValue,
            notes,
            notifyOffsets,
            createdBy: state.user.name,
          },
          doses
        );
        $('sched-name').value = '';
        $('sched-dosage').value = '';
        $('sched-notes').value = '';
        setScheduleFormOpen(false);
        await refreshFromCloud(true);
        showToast(
          isSingle
            ? `Evento guardado (avisos: ${formatOffsetsSummary(notifyOffsets)})`
            : isPermanent
            ? `Indicación permanente guardada (se renueva automáticamente)`
            : `Indicación guardada (${doses.length} tomas calculadas)`
        );
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar indicación';
      }
    });

    // Historial
    $('history-date').addEventListener('change', (e) => {
      if (e.target.value) {
        state.historyDate = e.target.value;
        renderHistory();
      }
    });

    $('history-prev-day').addEventListener('click', () => {
      const d = combineDateTime(state.historyDate, '12:00');
      d.setDate(d.getDate() - 1);
      state.historyDate = getDateKey(d);
      $('history-date').value = state.historyDate;
      renderHistory();
    });

    $('history-next-day').addEventListener('click', () => {
      const d = combineDateTime(state.historyDate, '12:00');
      d.setDate(d.getDate() + 1);
      state.historyDate = getDateKey(d);
      $('history-date').value = state.historyDate;
      renderHistory();
    });

    $('history-today').addEventListener('click', () => {
      state.historyDate = getDateKey(new Date());
      $('history-date').value = state.historyDate;
      renderHistory();
    });

    $('history-filters').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-filter]');
      if (!chip) return;
      state.historyFilter = chip.dataset.filter;
      $('history-filters')
        .querySelectorAll('.chip')
        .forEach((c) => c.classList.toggle('selected', c === chip));
      renderHistory();
    });

    // Recordatorios diarios fijos
    $('fixed-reminder-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = $('rem-title').value.trim();
      const time = $('rem-time').value;
      if (!title || !time) return;
      const notifyOffsets = normalizeOffsets(state.remNotifyOffsets, [60, 30, 0]);
      state.data.settings.fixedReminders.push({
        id: uid('rem'),
        title,
        time,
        notifyOffsets,
        lastCompletedDate: null,
      });
      try {
        await updateSettings(state.data.settings);
        $('rem-title').value = '';
        $('rem-time').value = '';
        renderAll();
        showToast(`Recordatorio agregado (${formatOffsetsSummary(notifyOffsets)})`);
      } catch (err) {
        showToast(err.message);
        await refreshFromCloud(true);
      }
    });

    $('btn-enable-notif').addEventListener('click', async () => {
      if (isIOSDevice() && !isStandalonePwa()) {
        showToast('En iPhone primero agrega Elian a la pantalla de inicio desde Safari');
        renderNotificationStatus();
        return;
      }
      if (!('Notification' in window)) {
        showToast('Este navegador no soporta notificaciones');
        return;
      }
      await registerServiceWorker();
      const perm = await Notification.requestPermission();
      renderNotificationStatus();
      if (perm === 'granted') {
        await syncAuthToServiceWorker();
        await deliverDeviceNotification(
          'Elian',
          'Notificaciones activadas: avisos permanentes desde 15 min antes y atrasados hasta marcar listo.',
          'elian-welcome'
        );
        renderLiveAlerts();
        showToast('Notificaciones activadas');
      } else {
        showToast('Permiso de notificaciones denegado');
      }
    });

    $('btn-test-notif').addEventListener('click', async () => {
      const ok = await deliverDeviceNotification(
        'Elian — Prueba',
        'Las notificaciones están funcionando correctamente en este dispositivo.',
        `elian-test-${Date.now()}`
      );
      showToast(ok ? 'Notificación de prueba enviada' : 'No se pudo mostrar la notificación');
    });

    $('btn-export-json').addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        baby: BABY_PROFILE.name,
        data: state.data,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `respaldo-elian-${getDateKey(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Respaldo descargado');
    });
  }

  async function bootstrap() {
    applyTheme(getSavedTheme());
    registerServiceWorker();
    initAuthEvents();
    initAppEvents();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', async (event) => {
        const msg = event.data || {};
        if (msg.type === 'COMPLETE_ALERT_FROM_NOTIF') {
          await completeAlertByPayload(msg.data);
        } else if (msg.type === 'FOCUS_ALERT_FROM_NOTIF') {
          if (state.user) openLoginAlertsModal();
        }
      });
    }

    try {
      const existing = await getActiveUser();
      if (existing) {
        await enterApp(existing, true);
      }
    } catch {
      // Mostrar pantalla de login si falla la validación inicial
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
