// ==========================================================================
// app.js — Controlador principal de la bitácora compartida de Elian (Supabase)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = global.CuidadoBebe;
  const {
    classifyEventKind,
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
    drawWhoGrowthChart,
    classifyWhoValue,
    formatSleepRange,
  } = CB.charts;

  const state = {
    user: null,
    data: null,
    caregivers: [],
    driveStatus: { configured: false, folderUrl: '' },
    pushStatus: { publicKey: '', subscribed: false, deviceCount: 0, endpoint: '' },
    activeTab: 'dashboard',
    controlView: 'metrics',
    whoZoomMonths: 6,
    whoSex: 'boy',
    vaccineFilter: 'all',
    baby3dSimulatedDays: null,
    planView: 'schedules',
    dashPeriod: 'daily',
    dashAnchorDate: new Date(),
    historyView: 'logs',
    historyDate: getDateKey(new Date()),
    historyFilter: 'all',
    galleryTypeFilter: 'all',
    galleryCatFilter: 'all',
    reportDays: 1,
    lastReportText: '',
    modalContext: null,
    viewerPhotoId: null,
    swRegistration: null,
    clockTimer: null,
    liveTimerTick: null,
    unsubscribeRealtime: null,
    schedMode: 'repeat',
    schedNotifyOffsets: [60, 30, 0],
    remNotifyOffsets: [60, 30, 0],
    noteCategory: 'recordatorio',
    notesFilter: 'pending',
  };

  const HEALTH_SYMPTOM_OPTIONS = [
    'Cólicos',
    'Congestión nasal',
    'Tos',
    'Vómito / Reflujo',
    'Irritabilidad',
    'Erupción piel',
    'Post-vacuna',
  ];

  const NOTE_CATEGORY_LABELS = {
    recordatorio: '📌 Recordatorio',
    compras: '🛒 Compras',
    pediatra: '🩺 Pediatra',
    nota: '💬 Nota',
  };

  const SCHED_OFFSET_PRESETS = [1440, 120, 60, 30, 15, 0];
  const DAILY_OFFSET_PRESETS = [120, 60, 30, 15, 0];
  const { notifyOnce, deliverDeviceNotification, syncPersistentNotifications } = CB.createNotifications(state, BABY_PROFILE);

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

  function formatElapsedTimer(startedISO) {
    if (!startedISO) return '00:00';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(startedISO).getTime()) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function computeBabyAge(birthDateStr) {
    if (!birthDateStr) return null;
    const [y, m, d] = String(birthDateStr).split('-').map(Number);
    if (!y || !m || !d) return null;
    const birth = new Date(y, m - 1, d, 0, 0, 0, 0);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const diffDays = Math.max(0, Math.floor((today.getTime() - birth.getTime()) / 86400000));
    const weeks = Math.floor(diffDays / 7);
    const remDaysWeek = diffDays % 7;

    let months = (today.getFullYear() - birth.getFullYear()) * 12 + (today.getMonth() - birth.getMonth());
    let remDaysMonth = today.getDate() - birth.getDate();
    if (remDaysMonth < 0) {
      months = Math.max(0, months - 1);
      const prevMonthDays = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
      remDaysMonth += prevMonthDays;
    }

    let shortLabel = '';
    let detailLabel = '';
    if (diffDays < 14) {
      shortLabel = `${diffDays} ${diffDays === 1 ? 'día' : 'días'}`;
      detailLabel = `Recién nacido · ${shortLabel}`;
    } else if (diffDays < 60) {
      shortLabel = `${weeks} sem${remDaysWeek > 0 ? ` ${remDaysWeek}d` : ''}`;
      detailLabel = `${weeks} semanas y ${remDaysWeek} ${remDaysWeek === 1 ? 'día' : 'días'} (${diffDays} días)`;
    } else {
      shortLabel = `${months} m${remDaysMonth > 0 ? ` ${remDaysMonth}d` : ''}`;
      detailLabel = `${months} ${months === 1 ? 'mes' : 'meses'} y ${remDaysMonth} ${remDaysMonth === 1 ? 'día' : 'días'}`;
    }

    return { days: diffDays, weeks, months, shortLabel, detailLabel };
  }

  function formatBabyAgeAtDate(birthDateStr, targetIso) {
    if (!birthDateStr || !targetIso) return '';
    const [y, m, d] = String(birthDateStr).split('-').map(Number);
    if (!y || !m || !d) return '';
    const birthMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const target = new Date(targetIso);
    if (Number.isNaN(target.getTime())) return '';
    const targetDayMs = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0, 0).getTime();
    const diffDays = Math.floor((targetDayMs - birthMs) / 86400000);
    if (diffDays < 0) return '';
    if (diffDays === 0) return 'Nacimiento';
    if (diffDays < 14) return `Día ${diffDays}`;
    if (diffDays < 60) {
      const w = Math.floor(diffDays / 7);
      const r = diffDays % 7;
      return `Sem. ${w}${r > 0 ? ` · ${r}d` : ''}`;
    }
    const months = Math.floor(diffDays / 30.4);
    const rem = Math.round(diffDays - months * 30.4);
    return `Mes ${months}${rem > 1 ? ` · ${rem}d` : ''}`;
  }

  const { parseFormulaMl, computeScoopsFromAmount, isFormulaSchedule } = CB.inventory;

  function formatGrams(val) {
    const n = Math.max(0, Math.round((Number(val) || 0) * 10) / 10);
    return `${Number.isInteger(n) ? n : n.toFixed(1)} g`;
  }

  function getSuppliesState() {
    const raw = state.data?.settings?.supplies;
    if (!raw || typeof raw !== 'object') {
      return { version: 2, diapers: [], wipes: [], formulas: [] };
    }
    return {
      version: 2,
      diapers: Array.isArray(raw.diapers) ? raw.diapers : [],
      wipes: Array.isArray(raw.wipes) ? raw.wipes : [],
      formulas: Array.isArray(raw.formulas) ? raw.formulas : [],
    };
  }

  function getActiveFormula() {
    const { formulas } = getSuppliesState();
    if (formulas.length === 0) return null;
    return formulas.find((f) => f.active) || formulas[0];
  }

  function formatScoopCount(n) {
    const r = Math.round((Number(n) || 0) * 10) / 10;
    return `${r} ${r === 1 ? 'scoop' : 'scoops'}`;
  }

  function buildFormulaGuideHtml(amountText = null, withQuickChips = false) {
    const f = getActiveFormula();
    if (!f) {
      return withQuickChips
        ? `<div class="formula-guide-box">
            <div class="formula-guide-head">
              <strong>📘 Sin fórmula registrada en Insumos</strong>
            </div>
            <p class="formula-guide-text">Agrega tu fórmula (gramos, scoops e instrucciones) en <strong>Plan → Insumos → + Fórmula</strong> para ver aquí la guía y descontar gramos automáticamente.</p>
          </div>`
        : '';
    }
    const scoopGr = Math.max(0.5, Number(f.scoopGrams) || 8.8);
    const yieldMl = Math.max(10, Number(f.scoopYieldMl) || 60);
    const openGr = Number(f.openRemainingGr ?? 0);
    const closed = Number(f.closedCans || 0);

    let targetChip = `<span class="status-tag pending num">${formatGrams(openGr)} abierto · ${closed} cerr.</span>`;
    if (amountText) {
      const scoops = computeScoopsFromAmount(amountText, f);
      const gr = Math.round(scoops * scoopGr * 10) / 10;
      const renderedMl = Math.round(scoops * yieldMl);
      targetChip = `<span class="status-tag pending num">${formatScoopCount(scoops)} (${formatGrams(
        gr
      )} · rinde ${renderedMl} ml)</span>`;
    }

    const scoopPresets = [1, 2, 3];
    const chipsHtml = withQuickChips
      ? `<div class="formula-ratio-chips">
          ${scoopPresets
            .map((sc) => {
              const ml = Math.round(sc * yieldMl);
              const gr = Math.round(sc * scoopGr * 10) / 10;
              const val = `${formatScoopCount(sc)} (${ml} ml)`;
              return `<button type="button" class="chip chip-sm" data-formula-preset-text="${escapeHtml(
                val
              )}">${formatScoopCount(sc)} · ${ml} ml (${formatGrams(gr)})</button>`;
            })
            .join('')}
        </div>`
      : '';

    const defaultRule = `1 scoop (${formatGrams(scoopGr)}) rinde ${yieldMl} ml`;
    return `
      <div class="formula-guide-box">
        <div class="formula-guide-head">
          <strong>📘 ${escapeHtml(f.brand)}</strong>
          ${targetChip}
        </div>
        <p class="formula-guide-text">${escapeHtml(f.instructions || defaultRule)}</p>
        ${chipsHtml}
      </div>
    `;
  }

  async function consumeSupply(kind, opts = {}) {
    try {
      const result = await CB.storage.adjustSupply(kind, opts);
      return result;
    } catch (err) {
      showToast('Registro guardado. Revisa el stock: ' + err.message);
      return null;
    }
  }

  function getRecommendedWakeWindow(ageDays) {
    // Ventanas de vigilia pediátricas estándar (estilo Huckleberry SweetSpot)
    if (ageDays == null) return { min: 60, max: 90, label: '60–90 min (estimado)' };
    if (ageDays <= 28) return { min: 45, max: 60, label: '45–60 min (0–4 sem)' };
    if (ageDays <= 60) return { min: 60, max: 90, label: '60–90 min (1–2 meses)' };
    if (ageDays <= 120) return { min: 75, max: 120, label: '1 h 15 m – 2 h (3–4 meses)' };
    if (ageDays <= 180) return { min: 120, max: 150, label: '2 – 2 h 30 m (5–6 meses)' };
    if (ageDays <= 270) return { min: 150, max: 210, label: '2 h 30 m – 3 h 30 m (7–9 meses)' };
    return { min: 180, max: 240, label: '3 – 4 h (10+ meses)' };
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function detectDevicePlatform() {
    if (isIOSDevice()) return isStandalonePwa() ? 'ios-pwa' : 'ios-safari';
    if (/Android/i.test(navigator.userAgent)) return 'android';
    return 'desktop';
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

  function showToast(message, options = {}) {
    const container = $('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';

    const textSpan = document.createElement('span');
    textSpan.className = 'toast-text';
    textSpan.textContent = message;
    el.appendChild(textSpan);

    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity 0.22s, transform 0.22s';
      setTimeout(() => el.remove(), 230);
    };

    const hasAction = Boolean(options && options.actionLabel && typeof options.onAction === 'function');
    if (hasAction) {
      el.classList.add('toast-with-action');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = options.actionLabel;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await options.onAction();
        } finally {
          dismiss();
        }
      });
      el.appendChild(btn);
    }

    container.appendChild(el);
    const duration = Number(options?.duration) || (hasAction ? 5200 : 2800);
    setTimeout(dismiss, duration);
  }

  function setSyncStatus(text) {
    const el = $('sync-status');
    if (el) el.textContent = text;
  }

  function formatCountdownMs(targetMs) {
    const diffSec = Math.round((Number(targetMs) - Date.now()) / 1000);
    if (diffSec <= 0) {
      const lateMin = Math.floor(Math.abs(diffSec) / 60);
      return lateMin < 1 ? '⏰ Ahora' : `⚠️ +${formatDurationEs(lateMin)} atraso`;
    }
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    const s = diffSec % 60;
    if (h >= 24) {
      const d = Math.floor(h / 24);
      const rh = h % 24;
      return `⏳ ${d}d ${rh}h ${String(m).padStart(2, '0')}m`;
    }
    return `⏳ ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function applyTheme(theme) {
    const isNight = theme === 'night';
    document.documentElement.setAttribute('data-theme', isNight ? 'night' : 'day');
    $('theme-icon-moon')?.classList.toggle('hidden', isNight);
    $('theme-icon-sun')?.classList.toggle('hidden', !isNight);
  }

  async function refreshFromCloud(silent = false, changedTables = null) {
    if (!state.user) return;
    const isPartial = Array.isArray(changedTables) && changedTables.length > 0 && Boolean(state.data);
    if (!silent) setSyncStatus('Sincronizando...');
    try {
      if (isPartial) {
        const tableSet = new Set(changedTables);
        const needCaregivers = state.user.role === 'admin' && tableSet.has('caregivers');
        const [sharedData, caregivers] = await Promise.all([
          fetchPartialSharedData(state.data, changedTables),
          needCaregivers ? listCaregivers() : Promise.resolve(state.caregivers),
        ]);
        state.data = sharedData;
        if (needCaregivers) state.caregivers = caregivers;
        setSyncStatus('Sincronizado');
        renderAll();
        return;
      }

      const [sharedData, caregivers, driveStatus] = await Promise.all([
        fetchAllSharedData(),
        state.user.role === 'admin' ? listCaregivers() : Promise.resolve(state.caregivers),
        getDriveStatus().catch(() => state.driveStatus),
      ]);
      // Extender automáticamente indicaciones permanentes si quedan menos de 3 días generados
      let extensionFailed = false;
      const didExtend = await extendPermanentSchedules(sharedData.schedules).catch(() => {
        extensionFailed = true;
        return false;
      });
      state.data = didExtend ? await fetchPartialSharedData(sharedData, ['care_schedules', 'care_doses']) : sharedData;
      state.driveStatus = driveStatus || { configured: false, folderUrl: '' };
      if (state.user.role === 'admin') {
        state.caregivers = caregivers;
      }
      setSyncStatus(extensionFailed ? 'Revisar programación de dosis' : 'Sincronizado');
      renderAll();
    } catch (err) {
      if (!state.data) {
        const cached = loadSharedDataCache();
        if (cached) {
          state.data = cached;
          setSyncStatus('Sin conexión (caché)');
          renderAll();
          if (!silent) showToast('Mostrando datos guardados sin conexión');
          return;
        }
      }
      setSyncStatus('Sin conexión');
      if (!silent) showToast(err.message || 'Error al sincronizar');
    }
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const reg = await navigator.serviceWorker.register('./sw.js?v=45f4eefb85f9bc75');
      state.swRegistration = reg;
      return reg;
    } catch {
      return null;
    }
  }

  async function syncPushSubscriptionStatus() {
    if (!state.user) return;
    try {
      let currentEndpoint = '';
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        const reg = state.swRegistration || (await navigator.serviceWorker.getRegistration());
        const existingSub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
        currentEndpoint = existingSub?.endpoint || '';
      }
      const status = await getPushStatus(currentEndpoint);
      state.pushStatus = {
        publicKey: status.publicKey || '',
        subscribed: Boolean(status.subscribed && currentEndpoint),
        deviceCount: Number(status.deviceCount || 0),
        endpoint: currentEndpoint,
      };
      // Si el navegador tiene permiso y suscripción activa pero no estaba sincronizada en el servidor, resincronizar
      if (
        'Notification' in window &&
        Notification.permission === 'granted' &&
        currentEndpoint &&
        !status.subscribed
      ) {
        const reg = state.swRegistration || (await navigator.serviceWorker.ready);
        const sub = await reg?.pushManager?.getSubscription();
        if (sub) {
          await subscribeDevicePush(sub.toJSON(), detectDevicePlatform());
          state.pushStatus.subscribed = true;
        }
      }
    } catch {
      // mantener estado previo sin bloquear la app
    }
    renderNotificationStatus();
  }

  async function subscribeCurrentDeviceToPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('Este navegador no soporta Push en segundo plano.');
    }
    const reg = (await registerServiceWorker()) || (await navigator.serviceWorker.ready);
    const readyReg = reg || (await navigator.serviceWorker.ready);
    if (!readyReg?.pushManager) {
      throw new Error('PushManager no disponible. En iPhone debes abrir Elian desde el ícono en tu pantalla de inicio.');
    }

    let publicKey = state.pushStatus.publicKey;
    if (!publicKey) {
      const st = await getPushStatus('');
      publicKey = st.publicKey || '';
      state.pushStatus.publicKey = publicKey;
    }
    if (!publicKey) {
      throw new Error('No se pudo obtener la llave VAPID del servidor.');
    }

    let sub = await readyReg.pushManager.getSubscription();
    if (!sub) {
      sub = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const subJson = sub.toJSON();
    await subscribeDevicePush(subJson, detectDevicePlatform());
    state.pushStatus.subscribed = true;
    state.pushStatus.endpoint = subJson.endpoint || '';
    return subJson;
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

  async function completeAlertByPayload(payload) {
    if (!payload || !state.data) return;
    if (payload.actionType === 'take-dose' && payload.scheduleId && payload.doseId) {
      const sched = state.data.schedules.find(s => String(s.id) === String(payload.scheduleId));
      const dose = sched?.doses.find(d => String(d.id) === String(payload.doseId));
      if (dose?.status === 'pending') await markDoseStatus(sched.id, dose.id, 'taken');
      else showToast('Esta dosis ya cambió o no está disponible.');
    } else if (payload.actionType === 'complete-reminder' && payload.reminderId) {
      const rem = (state.data.settings.fixedReminders || []).find((r) => r.id === payload.reminderId);
      if (rem) {
        const targetKey = payload.reminderDateKey || getDateKey(new Date());
        if (!rem.lastCompletedDate || targetKey >= rem.lastCompletedDate) {
          rem.lastCompletedDate = targetKey;
        }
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
    const platformMeta = $('notif-platform-meta');
    const iosGuide = $('ios-install-guide');
    const enableBtn = $('btn-enable-notif');
    const testWrap = $('push-test-actions');
    const disableBtn = $('btn-disable-push');
    if (!tag || !help) return;

    const ios = isIOSDevice();
    const standalone = isStandalonePwa();
    const hasPush = 'PushManager' in window && 'serviceWorker' in navigator;
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const isPushSubscribed = Boolean(state.pushStatus?.subscribed);

    if (platformMeta) {
      platformMeta.textContent = ios
        ? standalone
          ? 'iPhone (App instalada en pantalla de inicio)'
          : 'iPhone (navegador Safari — falta agregar a Inicio)'
        : /Android/i.test(navigator.userAgent)
        ? 'Android (Web Push nativo)'
        : 'Escritorio (Web Push)';
    }

    if (ios && !standalone) {
      tag.textContent = 'Instalar en Inicio';
      tag.className = 'status-tag pending';
      help.textContent =
        'En iPhone, Apple solo permite notificaciones push reales cuando Elian se abre desde el ícono de tu pantalla de inicio (como una app nativa).';
      iosGuide?.classList.remove('hidden');
      enableBtn.textContent = 'Ya la abrí desde pantalla de inicio → Activar';
      testWrap?.classList.add('hidden');
      disableBtn?.classList.add('hidden');
      return;
    }

    iosGuide?.classList.add('hidden');

    if (!('Notification' in window)) {
      tag.textContent = 'No disponible';
      tag.className = 'status-tag overdue';
      help.textContent = 'Este navegador no soporta notificaciones web (en iPhone requiere iOS 16.4 o superior).';
      testWrap?.classList.add('hidden');
      disableBtn?.classList.add('hidden');
      return;
    }

    if (perm === 'granted' && isPushSubscribed) {
      tag.textContent = 'Push activo';
      tag.className = 'status-tag done';
      help.textContent =
        'Notificaciones Push en segundo plano activas: recibirás alertas de dosis y recordatorios incluso con la pantalla bloqueada o la app cerrada.';
      enableBtn.textContent = 'Re-sincronizar Push en este dispositivo';
      testWrap?.classList.remove('hidden');
      disableBtn?.classList.remove('hidden');
    } else if (perm === 'granted') {
      tag.textContent = 'Solo abierta';
      tag.className = 'status-tag pending';
      help.textContent = hasPush
        ? 'Tienes permiso local, pero falta activar el Push en segundo plano para que lleguen con la pantalla bloqueada en iPhone/Android.'
        : 'Notificaciones activadas mientras la app esté abierta.';
      enableBtn.textContent = hasPush
        ? 'Activar Push en segundo plano ahora'
        : 'Notificaciones locales activas';
      testWrap?.classList.remove('hidden');
      disableBtn?.classList.add('hidden');
    } else if (perm === 'denied') {
      tag.textContent = 'Bloqueadas';
      tag.className = 'status-tag overdue';
      help.textContent = ios
        ? 'Están bloqueadas en tu iPhone. Ve a Configuración → Notificaciones → Elian y activa "Permitir notificaciones".'
        : 'Están bloqueadas en los ajustes del navegador. Habilítalas para Elian y vuelve a intentar.';
      enableBtn.textContent = 'Reintentar activación';
      testWrap?.classList.add('hidden');
      disableBtn?.classList.add('hidden');
    } else {
      tag.textContent = 'Desactivadas';
      tag.className = 'status-tag pending';
      help.textContent =
        'Activa Push para recibir avisos con sonido en tu pantalla bloqueada 15 min antes, a la hora exacta y si alguna dosis se atrasa.';
      enableBtn.textContent = 'Activar notificaciones Push en este dispositivo';
      testWrap?.classList.add('hidden');
      disableBtn?.classList.add('hidden');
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

    $('auth-screen').classList.add('hidden');
    $('app-screen').classList.remove('hidden');

    initScheduleFormDefaults();
    // Pintado instantáneo desde caché local mientras llega la sincronización con Supabase
    const cachedSnapshot = loadSharedDataCache();
    if (cachedSnapshot && !state.data) {
      state.data = cachedSnapshot;
      setSyncStatus('Actualizando...');
      renderAll();
    }
    await refreshFromCloud(false);
    void syncPending().then(sent => { if (sent) return refreshFromCloud(true); });
    await syncAuthToServiceWorker();
    syncPushSubscriptionStatus();
    checkLegacyMigrationBanner();
    syncSettingsForms();
    renderNotificationStatus();
    switchTab('dashboard');

    // Procesar si la app se abrió desde una notificación o acceso directo (PWA shortcut)
    const urlParams = new URLSearchParams(window.location.search);
    const completeActionType = urlParams.get('actionType');
    const quickAction = urlParams.get('quickAction');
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
    } else if (quickAction && ['feeding', 'diaper', 'sleep', 'health'].includes(quickAction)) {
      window.history.replaceState({}, '', window.location.pathname);
      setTimeout(() => openLogModal(quickAction), 120);
    }

    if (state.unsubscribeRealtime) {
      state.unsubscribeRealtime();
      state.unsubscribeRealtime = null;
    }
    state.unsubscribeRealtime = subscribeSharedChanges((changedTables) => {
      refreshFromCloud(true, changedTables);
    });

    if (!state.networkListenersBound) {
      state.networkListenersBound = true;
      window.addEventListener('online', () => {
        if (!state.user) return;
        setSyncStatus('Reconectando...');
        syncPending().then(() => refreshFromCloud(true));
      });
      window.addEventListener('offline', () => {
        if (!state.user) return;
        setSyncStatus('Sin conexión');
      });
    }

    if (state.clockTimer) clearInterval(state.clockTimer);
    state.clockTimer = setInterval(() => {
      renderLiveAlerts();
      if (state.activeTab === 'dashboard') {
        renderDashboard();
      } else if (state.activeTab === 'schedules') {
        renderSchedulesList();
      }
    }, 30000);

    if (state.liveTimerTick) clearInterval(state.liveTimerTick);
    state.liveTimerTick = setInterval(() => {
      updateLiveTimerClocks();
    }, 1000);

    if (showLoginAlerts) {
      openLoginAlertsModal();
    }
  }

  async function logout() {
    $('pending-sync').hidden = true;
    if (state.clockTimer) {
      clearInterval(state.clockTimer);
      state.clockTimer = null;
    }
    if (state.liveTimerTick) {
      clearInterval(state.liveTimerTick);
      state.liveTimerTick = null;
    }
    if (state.unsubscribeRealtime) {
      state.unsubscribeRealtime();
      state.unsubscribeRealtime = null;
    }
    await clearAuthInServiceWorker();
    await clearSession();
    clearSharedDataCache();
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
    state.planView = ['schedules', 'reminders', 'supplies'].includes(view) ? view : 'schedules';
    $('seg-plan-schedules')?.classList.toggle('active', state.planView === 'schedules');
    $('seg-plan-reminders')?.classList.toggle('active', state.planView === 'reminders');
    $('seg-plan-supplies')?.classList.toggle('active', state.planView === 'supplies');
    $('plan-schedules-view')?.classList.toggle('hidden', state.planView !== 'schedules');
    $('plan-reminders-view')?.classList.toggle('hidden', state.planView !== 'reminders');
    $('plan-supplies-view')?.classList.toggle('hidden', state.planView !== 'supplies');
    if (state.planView === 'schedules') {
      renderSchedulePreview();
      renderSchedulesList();
    } else if (state.planView === 'reminders') {
      renderAllOffsetPickers();
      renderFixedReminders();
    } else {
      renderSuppliesView();
    }
  }

  function switchControlView(view) {
    state.controlView = ['metrics', 'vaccines', 'checkups', 'dev'].includes(view) ? view : 'metrics';
    $('seg-ctrl-metrics')?.classList.toggle('active', state.controlView === 'metrics');
    $('seg-ctrl-vaccines')?.classList.toggle('active', state.controlView === 'vaccines');
    $('seg-ctrl-checkups')?.classList.toggle('active', state.controlView === 'checkups');
    $('seg-ctrl-dev')?.classList.toggle('active', state.controlView === 'dev');
    $('control-metrics-view')?.classList.toggle('hidden', state.controlView !== 'metrics');
    $('control-vaccines-view')?.classList.toggle('hidden', state.controlView !== 'vaccines');
    $('control-checkups-view')?.classList.toggle('hidden', state.controlView !== 'checkups');
    $('control-dev-view')?.classList.toggle('hidden', state.controlView !== 'dev');
    if (state.controlView === 'metrics') {
      requestAnimationFrame(() => renderGrowthWhoCharts());
    } else if (state.controlView === 'vaccines') {
      renderVaccinesBoard();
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
    $('btn-open-settings')?.classList.toggle('active', tabName === 'settings');
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
    });

    if (tabName === 'control') {
      switchControlView(state.controlView);
      requestAnimationFrame(() => renderControlElian());
    } else if (tabName === 'schedules') {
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
    if (state.activeTab === 'control') {
      renderControlElian();
    } else {
      renderPlanHealthView();
      renderVaccinesBoard();
    }
    if (state.activeTab === 'history' && state.historyView === 'analytics') {
      requestAnimationFrame(() => renderAnalyticsDashboard());
    }
    renderSchedulesList();
    renderSuppliesView();
    renderHistory();
    renderPhotosGallery();
    if (state.viewerPhotoId) renderPhotoViewerSocial(state.viewerPhotoId);
    renderFixedReminders();
    syncSettingsForms();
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

    const ageEl = $('header-baby-age');
    const age = computeBabyAge(state.data?.settings?.babyBirthDate);
    if (ageEl) {
      if (age) {
        ageEl.textContent = age.shortLabel;
        ageEl.classList.remove('hidden');
      } else {
        ageEl.classList.add('hidden');
      }
    }
  }

  // ==========================================================================
  // Alertas en Vivo y Resumen al Iniciar Sesión
  // ==========================================================================
  let persistentSync;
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

    // Sincronizar globito rojo del ícono en pantalla de inicio (iPhone iOS 16.4+ / Android)
    try {
      if (urgentOrSoon > 0 && typeof navigator.setAppBadge === 'function') {
        navigator.setAppBadge(urgentOrSoon).catch(() => {});
      } else if (urgentOrSoon === 0 && typeof navigator.clearAppBadge === 'function') {
        navigator.clearAppBadge().catch(() => {});
      }
    } catch {
      // ignorar
    }

    if ('Notification' in window && Notification.permission === 'granted') {
      // 1. Notificaciones permanentes para eventos a <= 15 min y atrasados (hasta marcar listo)
      if (!persistentSync) persistentSync = syncPersistentNotifications(alerts)
        .catch(console.warn).finally(() => { persistentSync = null; });

      // 2. Avisos anticipados previos (> 15 min, ej. 1 día antes, 2 h antes, 1 h antes, 30 min antes)
      for (const a of alerts) {
        const offsets = normalizeOffsets(a.notifyOffsets, [30, 0]);
        for (const off of offsets) {
          if (off <= 15) continue; // Los <= 15 min y atrasados los gestiona syncPersistentNotifications
          const inWindow = a.diffMin <= off && a.diffMin >= off - 6;
          if (!inWindow) continue;
          const notifKey = `${a.id}::off_${off}`;
          void notifyOnce(BABY_PROFILE.name + ' — ' + formatOffsetLabel(off), a.title + '\n' + a.subtitle, notifKey);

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

    const activeF = getActiveFormula();
    listEl.innerHTML = alerts
      .map((a) => {
        const evKey = a.visualKind || 'formula';
        const evLabel = a.visualLabel || 'Aviso';
        const ctaLabel =
          evKey === 'formula' && a.actionType === 'take-dose' && activeF
            ? `Tomada (-${formatGrams(activeF.scoopGrams)})`
            : a.actionLabel;
        return `
        <div class="alert-row ev-${evKey} ${a.severity}">
          <div class="alert-copy">
            <div class="alert-badges-row">
              <span class="ev-badge ev-badge-${evKey}">${escapeHtml(evLabel)}</span>
              ${a.severity === 'urgent' ? '<span class="ev-badge ev-badge-urgent">⚠️ Atrasado</span>' : ''}
            </div>
            <strong>${escapeHtml(a.title)}</strong>
            <span class="num">${escapeHtml(a.subtitle)}</span>
            <div class="alert-countdown-chip num" data-countdown-target="${a.targetMs}">${formatCountdownMs(
          a.targetMs
        )}</div>
          </div>
          <button
            type="button"
            class="btn-alert-cta"
            data-alert-action="${a.actionType}"
            data-schedule-id="${a.scheduleId || ''}"
            data-dose-id="${a.doseId || ''}"
            data-reminder-id="${a.reminderId || ''}"
            data-reminder-date="${a.reminderDateKey || ''}"
          >${escapeHtml(ctaLabel)}</button>
        </div>`;
      })
      .join('');
  }

  function openLoginAlertsModal() {
    if (!state.data || !state.user) return;
    const now = new Date();
    const alerts = computeUpcomingAlerts(state.data, now);
    const todayKey = getDateKey(now);
    const routine = ensureDayRoutine(state.data, todayKey);
    const activeF = getActiveFormula();

    $('login-alerts-greeting').textContent = `Hola, ${state.user.name}. Resumen para ${BABY_PROFILE.name} a las ${formatTime(now)}:`;

    const itemsHtml = [];

    for (const a of alerts) {
      const evKey = a.visualKind || 'formula';
      const evLabel = a.visualLabel || 'Aviso';
      const ctaLabel =
        evKey === 'formula' && a.actionType === 'take-dose' && activeF
          ? `Tomada (-${formatGrams(activeF.scoopGrams)})`
          : a.actionLabel;
      itemsHtml.push(`
        <div class="login-alert-row ev-${evKey} ${a.severity}">
          <div style="flex:1; min-width:170px;">
            <div class="alert-badges-row" style="margin-bottom:4px;">
              <span class="ev-badge ev-badge-${evKey}">${escapeHtml(evLabel)}</span>
              ${a.severity === 'urgent' ? '<span class="ev-badge ev-badge-urgent">⚠️ Atrasado</span>' : ''}
            </div>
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
            data-reminder-date="${a.reminderDateKey || ''}"
            data-from-modal="true"
          >${escapeHtml(ctaLabel)}</button>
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
        const targetKey = btn.dataset.reminderDate || getDateKey(new Date());
        if (!rem.lastCompletedDate || targetKey >= rem.lastCompletedDate) {
          rem.lastCompletedDate = targetKey;
        }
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

    // 1. Última comida (busca la última comida real incluso si fue anoche)
    const todayFeedings = todayLogs.filter((l) => l.type === 'feeding');
    const lastFeeding = allLogsSorted.find((l) => l.type === 'feeding');
    $('kpi-feedings').textContent = lastFeeding ? formatTimeAgoEs(lastFeeding.timestamp) : 'Sin comidas';
    $('kpi-feedings-sub').textContent =
      todayFeedings.length > 0
        ? `${todayFeedings.length} ${todayFeedings.length === 1 ? 'vez' : 'veces'} hoy · ${formatTime(todayFeedings[0].timestamp)}`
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
    CB.dashboard.render(todayLogs, todayDoses, doneRoutine, formatTime);
    renderLiveTimers();
    renderLowStockBanner();
    renderWakeWindowCard();
    renderPendingPostFeedCard();
    renderRoutineCards(todayKey);
    renderSharedNotes();
    renderDashboardDoses();
    renderRecentLogs(todayLogs);
  }

  // ==========================================================================
  // Cronómetros en Vivo Compartidos (Sueño, Lactancia L/R, Boca Abajo) + Ventana de Vigilia
  // ==========================================================================
  function getActiveTimers() {
    return state.data?.settings?.activeTimers || {};
  }

  function renderLiveTimers() {
    if (!state.data) return;
    const timers = getActiveTimers();
    const banner = $('active-timers-banner');
    const lastSide = state.data.settings.lastBreastSide || null;
    const sidePill = $('last-breast-side-pill');

    if (sidePill) {
      if (lastSide === 'left' || lastSide === 'right') {
        const lastTxt = lastSide === 'left' ? 'Izq' : 'Der';
        const nextTxt = lastSide === 'left' ? 'Der' : 'Izq';
        sidePill.textContent = `Último: ${lastTxt} · Sugerido: ${nextTxt}`;
        sidePill.classList.remove('hidden');
      } else {
        sidePill.classList.add('hidden');
      }
    }

    // Resaltar lado sugerido (Nara Baby / Huckleberry) y botones activos
    const sleepBtn = $('btn-timer-sleep');
    const leftBtn = $('btn-timer-feed-left');
    const rightBtn = $('btn-timer-feed-right');

    sleepBtn?.classList.toggle('is-running', Boolean(timers.sleep?.startedAt));
    leftBtn?.classList.toggle('is-running', timers.feeding?.side === 'left');
    rightBtn?.classList.toggle('is-running', timers.feeding?.side === 'right');

    leftBtn?.classList.toggle('is-suggested', !timers.feeding?.startedAt && lastSide === 'right');
    rightBtn?.classList.toggle('is-suggested', !timers.feeding?.startedAt && lastSide === 'left');

    if ($('btn-timer-sleep-sub')) {
      $('btn-timer-sleep-sub').textContent = timers.sleep?.startedAt
        ? 'Durmiendo ahora...'
        : 'Iniciar siesta o sueño nocturno';
    }
    if ($('btn-timer-left-sub')) {
      $('btn-timer-left-sub').textContent =
        timers.feeding?.side === 'left'
          ? 'En curso...'
          : lastSide === 'right'
          ? 'Sugerido ahora'
          : 'Iniciar lado izq.';
    }
    if ($('btn-timer-right-sub')) {
      $('btn-timer-right-sub').textContent =
        timers.feeding?.side === 'right'
          ? 'En curso...'
          : lastSide === 'left'
          ? 'Sugerido ahora'
          : 'Iniciar lado der.';
    }

    const activeEntries = [];
    if (timers.sleep?.startedAt) {
      activeEntries.push({
        kind: 'sleep',
        title: `😴 Durmiendo · desde ${formatTime(timers.sleep.startedAt)}`,
        startedAt: timers.sleep.startedAt,
        by: timers.sleep.by || '',
        stopLabel: 'Despertó y guardar',
      });
    }
    if (timers.feeding?.startedAt) {
      const sideLabel = timers.feeding.side === 'right' ? 'Pecho derecho' : 'Pecho izquierdo';
      activeEntries.push({
        kind: 'feeding',
        title: `🤱 ${sideLabel} · desde ${formatTime(timers.feeding.startedAt)}`,
        startedAt: timers.feeding.startedAt,
        by: timers.feeding.by || '',
        stopLabel: 'Terminar y guardar',
      });
    }
    if (timers.tummy?.startedAt) {
      activeEntries.push({
        kind: 'tummy',
        title: `👶 Boca abajo · desde ${formatTime(timers.tummy.startedAt)}`,
        startedAt: timers.tummy.startedAt,
        by: timers.tummy.by || '',
        stopLabel: 'Finalizar y guardar',
      });
    }

    if (!banner) return;
    if (activeEntries.length === 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    banner.classList.remove('hidden');
    banner.innerHTML = activeEntries
      .map(
        (t) => `
        <div class="active-timer-row">
          <div class="active-timer-info">
            <span class="live-pulse-dot" aria-hidden="true"></span>
            <div>
              <div class="active-timer-title">${escapeHtml(t.title)}${t.by ? ` · ${escapeHtml(t.by)}` : ''}</div>
              <div class="active-timer-clock num" data-live-clock-start="${escapeHtml(t.startedAt)}">${formatElapsedTimer(
          t.startedAt
        )}</div>
            </div>
          </div>
          <div class="active-timer-actions">
            <button type="button" class="btn btn-primary btn-xs" data-stop-timer="${t.kind}">${escapeHtml(t.stopLabel)}</button>
            <button type="button" class="btn btn-ghost btn-xs" data-cancel-timer="${t.kind}">Cancelar</button>
          </div>
        </div>`
      )
      .join('');
  }

  function updateLiveTimerClocks() {
    document.querySelectorAll('[data-live-clock-start]').forEach((el) => {
      el.textContent = formatElapsedTimer(el.dataset.liveClockStart);
    });
    document.querySelectorAll('[data-countdown-target]').forEach((el) => {
      el.textContent = formatCountdownMs(el.dataset.countdownTarget);
    });
  }

  async function startLiveTimer(kind, extra = {}) {
    if (!state.data || !state.user) return;
    const timers = { ...getActiveTimers() };
    if (timers[kind]?.startedAt) {
      // Si ya está corriendo el mismo cronómetro, ofrecer detener o cambiar de lado
      if (kind === 'feeding' && extra.side && timers.feeding.side !== extra.side) {
        await stopAndSaveLiveTimer('feeding');
      } else {
        showToast('Ese cronómetro ya está en marcha arriba');
        return;
      }
    }
    const freshTimers = { ...getActiveTimers() };
    freshTimers[kind] = {
      startedAt: new Date().toISOString(),
      by: state.user.name,
      ...extra,
    };
    state.data.settings.activeTimers = freshTimers;
    renderLiveTimers();
    renderWakeWindowCard();

    try {
      await updateBabyProfileAndTimers({ activeTimers: freshTimers });
      const msg =
        kind === 'sleep'
          ? 'Cronómetro de sueño iniciado'
          : kind === 'tummy'
          ? 'Cronómetro boca abajo iniciado'
          : `Lactancia (${extra.side === 'right' ? 'pecho derecho' : 'pecho izquierdo'}) iniciada`;
      showToast(msg);
    } catch (err) {
      showToast(err.message);
      await refreshFromCloud(true);
    }
  }

  async function stopAndSaveLiveTimer(kind) {
    if (!state.data || !state.user) return;
    const timers = { ...getActiveTimers() };
    const active = timers[kind];
    if (!active?.startedAt) return;

    const startObj = new Date(active.startedAt);
    const endObj = new Date();
    const diffMin = Math.max(1, Math.round((endObj.getTime() - startObj.getTime()) / 60000));
    delete timers[kind];

    try {
      if (kind === 'sleep') {
        await insertLog(
          {
            type: 'sleep',
            timestamp: startObj.toISOString(),
            sleepEndAt: endObj.toISOString(),
            sleepMinutes: diffMin,
            sleepQuality: 'tranquilo',
            note: 'Registrado con cronómetro en vivo',
            caregiver: state.user.name,
          },
          state.user.id
        );
        await updateBabyProfileAndTimers({ activeTimers: timers });
        await refreshFromCloud(true);
        showToast(`Sueño guardado: ${formatSleepDuration(diffMin)}`);
      } else if (kind === 'feeding') {
        const side = active.side === 'right' ? 'right' : 'left';
        const sideLabel = side === 'right' ? 'Pecho der.' : 'Pecho izq.';
        await insertLog(
          {
            type: 'feeding',
            subType: 'pecho',
            breastSide: side,
            durationMinutes: diffMin,
            amount: `${diffMin} min (${sideLabel})`,
            burp: 'pending',
            gas: 'pending',
            timestamp: startObj.toISOString(),
            note: '',
            caregiver: state.user.name,
          },
          state.user.id
        );
        await updateBabyProfileAndTimers({ activeTimers: timers, lastBreastSide: side });
        await refreshFromCloud(true);
        showToast(`Lactancia guardada: ${diffMin} min (${sideLabel})`);
      } else if (kind === 'tummy') {
        await insertLog(
          {
            type: 'tummy',
            durationMinutes: diffMin,
            timestamp: startObj.toISOString(),
            note: '',
            caregiver: state.user.name,
          },
          state.user.id
        );
        await updateBabyProfileAndTimers({ activeTimers: timers });
        await refreshFromCloud(true);
        showToast(`Boca abajo guardado: ${diffMin} min`);
      }
    } catch (err) {
      showToast(err.message || 'No se pudo guardar el cronómetro');
      await refreshFromCloud(true);
    }
  }

  async function cancelLiveTimer(kind) {
    if (!state.data) return;
    const timers = { ...getActiveTimers() };
    if (!timers[kind]) return;
    delete timers[kind];
    state.data.settings.activeTimers = timers;
    renderLiveTimers();
    renderWakeWindowCard();
    try {
      await updateBabyProfileAndTimers({ activeTimers: timers });
      showToast('Cronómetro cancelado');
    } catch (err) {
      showToast(err.message);
      await refreshFromCloud(true);
    }
  }

  function renderWakeWindowCard() {
    const card = $('wake-window-card');
    if (!card || !state.data) return;
    const timers = getActiveTimers();
    const age = computeBabyAge(state.data.settings.babyBirthDate);
    const ww = getRecommendedWakeWindow(age?.days ?? null);

    if (timers.sleep?.startedAt) {
      card.className = 'wake-window-card sleeping';
      card.innerHTML = `
        <div class="wake-window-copy">
          <strong>Elian está durmiendo ahora</strong>
          <span class="num">Inicio: ${formatTime(timers.sleep.startedAt)} · Ventana recomendada para su edad: ${escapeHtml(ww.label)}</span>
        </div>
        <button type="button" class="btn btn-primary btn-xs" data-stop-timer="sleep">Despertó</button>
      `;
      return;
    }

    const lastSleep = state.data.logs
      .filter((l) => l.type === 'sleep')
      .map((l) => {
        const endMs = l.sleepEndAt
          ? new Date(l.sleepEndAt).getTime()
          : new Date(l.timestamp).getTime() + Number(l.sleepMinutes || 0) * 60000;
        return { log: l, endMs };
      })
      .filter((x) => !Number.isNaN(x.endMs) && x.endMs <= Date.now())
      .sort((a, b) => b.endMs - a.endMs)[0];

    if (!lastSleep) {
      card.classList.add('hidden');
      return;
    }

    const awakeMin = Math.max(0, Math.round((Date.now() - lastSleep.endMs) / 60000));
    if (awakeMin > 720) {
      card.classList.add('hidden');
      return;
    }

    const remainingToMin = ww.min - awakeMin;
    const isReady = awakeMin >= ww.min;
    const suggestedNapTime = formatTime(new Date(lastSleep.endMs + Math.round((ww.min + ww.max) / 2) * 60000));

    card.className = `wake-window-card ${isReady ? 'ready' : ''}`;
    card.innerHTML = `
      <div class="wake-window-copy">
        <strong>${
          isReady
            ? `Ventana de vigilia cumplida (${formatSleepDuration(awakeMin)} despierto)`
            : `Despierto hace ${formatSleepDuration(awakeMin)} · Próxima siesta ~${suggestedNapTime}`
        }</strong>
        <span>${
          isReady
            ? `Momento ideal para dormir (rango ${escapeHtml(ww.label)})`
            : `Faltan aprox. ${formatSleepDuration(remainingToMin)} · Rango edad: ${escapeHtml(ww.label)}`
        }</span>
      </div>
      <button type="button" class="btn ${isReady ? 'btn-primary' : 'btn-secondary'} btn-xs" data-quick-start-sleep="true">Dormir</button>
    `;
  }

  // ==========================================================================
  // Tab 2: Control Elian (Bebé 3D animado + Medidas OMS + Temperatura + Controles + Desarrollo)
  // ==========================================================================
  const WONDER_LEAPS = [
    { week: 5, name: 'Salto 1: Mundo de las sensaciones', tip: 'Observa más el entorno, primeras sonrisas sociales y mayor sensibilidad.' },
    { week: 8, name: 'Salto 2: Mundo de los patrones', tip: 'Descubre sus manitos, patrones visuales y sonidos nuevos.' },
    { week: 12, name: 'Salto 3: Transiciones suaves', tip: 'Movimientos más fluidos, sigue objetos y gira la cabeza hacia voces.' },
    { week: 19, name: 'Salto 4: Mundo de los eventos', tip: 'Agarra objetos intencionalmente y anticipa rutinas cortas.' },
    { week: 26, name: 'Salto 5: Mundo de las relaciones', tip: 'Percibe distancias (ansiedad por separación) y causa-efecto.' },
    { week: 37, name: 'Salto 6: Mundo de las categorías', tip: 'Clasifica objetos, explora texturas y balbucea sílabas.' },
    { week: 46, name: 'Salto 7: Mundo de las secuencias', tip: 'Arma secuencias simples, señala y comprende rutinas.' },
    { week: 55, name: 'Salto 8: Mundo de los programas', tip: 'Imita tareas cotidianas y da sus primeros pasitos.' },
  ];

  function formatDaysHuman(days) {
    const d = Math.max(0, Math.round(Number(days) || 0));
    if (d < 14) return `${d} ${d === 1 ? 'día' : 'días'}`;
    if (d < 60) {
      const w = Math.floor(d / 7);
      const r = d % 7;
      return `${w} sem${r > 0 ? ` ${r}d` : ''}`;
    }
    const m = Math.floor(d / 30.4);
    const r = Math.round(d - m * 30.4);
    return `${m} ${m === 1 ? 'mes' : 'meses'}${r > 2 ? ` ${r}d` : ''}`;
  }

  function formatBabyCardPlainText(c) {
    if (!c) return '';
    return [
      `👶 Ficha Básica — ${c.fullName || 'Elian'}`,
      c.rut ? `RUT: ${c.rut}` : null,
      c.bloodType ? `Grupo Sanguíneo: ${c.bloodType}` : null,
      c.birthDate ? `Nacimiento: ${c.birthDate}${c.birthTime ? ` · ${c.birthTime}` : ''}` : null,
      c.birthWeightKg || c.birthHeightCm
        ? `Al nacer: Peso ${c.birthWeightKg || '—'} kg · Talla ${c.birthHeightCm || '—'} cm`
        : null,
      c.hospital ? `Hospital: ${c.hospital}` : null,
      c.healthCenter ? `Centro de Salud: ${c.healthCenter}` : null,
      c.sector || c.folderNumber
        ? `Sector: ${c.sector || '—'} · Carpeta: ${c.folderNumber || '—'}`
        : null,
      c.fatherName ? `Papá: ${c.fatherName}${c.fatherRut ? ` (RUT ${c.fatherRut})` : ''}` : null,
      c.motherName ? `Mamá: ${c.motherName}${c.motherRut ? ` (RUT ${c.motherRut})` : ''}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  }

  function renderBabyBasicCard() {
    const el = $('baby-basic-card');
    if (!el || !state.data) return;
    const c = state.data.settings?.babyCard || {};
    const hasData = Boolean(c.fullName || c.rut || c.healthCenter);
    if (!hasData) {
      el.innerHTML = `
        <div class="basic-card-head" style="margin-bottom:0;">
          <div>
            <span class="basic-kicker">Datos básicos</span>
            <h2 class="basic-name">Ficha clínica de Elian</h2>
          </div>
          <button type="button" class="btn btn-primary btn-xs" id="btn-edit-baby-card">Completar</button>
        </div>
      `;
      return;
    }

    el.innerHTML = `
      <div class="basic-card-head">
        <div>
          <span class="basic-kicker">Datos básicos · Ficha clínica</span>
          <h2 class="basic-name">${escapeHtml(c.fullName || 'Elian')}</h2>
        </div>
        <div class="basic-head-actions">
          <button type="button" class="btn btn-secondary btn-xs" id="btn-copy-baby-card">Copiar</button>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-edit-baby-card">Editar</button>
        </div>
      </div>

      <div class="basic-highlight-pills">
        ${
          c.rut
            ? `<button type="button" class="basic-copy-pill num" data-copy-text="${escapeHtml(c.rut)}" title="Toca para copiar RUT">RUT ${escapeHtml(c.rut)} 📋</button>`
            : ''
        }
        ${c.bloodType ? `<span class="basic-blood-pill">🩸 ${escapeHtml(c.bloodType)}</span>` : ''}
      </div>

      <div class="basic-sections-stack">
        ${
          c.healthCenter || c.sector || c.folderNumber
            ? `<div class="basic-subblock">
                <div class="basic-subblock-title">Centro de Salud</div>
                <div class="basic-cesfam-row">
                  <span class="basic-cesfam-name">🏥 ${escapeHtml(c.healthCenter || 'CESFAM')}</span>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    ${c.sector ? `<span class="sector-pill-yellow">Sector ${escapeHtml(c.sector)}</span>` : ''}
                    ${
                      c.folderNumber
                        ? `<button type="button" class="basic-copy-pill num" data-copy-text="${escapeHtml(c.folderNumber)}" title="Toca para copiar Carpeta">Carpeta ${escapeHtml(c.folderNumber)} 📋</button>`
                        : ''
                    }
                  </div>
                </div>
              </div>`
            : ''
        }

        <div class="basic-subblock">
          <div class="basic-subblock-title">Datos de Nacimiento</div>
          <div class="basic-birth-grid">
            <div class="basic-kv">
              <span>Fecha y hora</span>
              <strong class="num">${escapeHtml(c.birthDate || '—')}${c.birthTime ? ` · ${escapeHtml(c.birthTime)}` : ''}</strong>
            </div>
            <div class="basic-kv">
              <span>Peso y talla al nacer</span>
              <strong class="num">${c.birthWeightKg ? `${escapeHtml(c.birthWeightKg)} kg` : '—'} · ${c.birthHeightCm ? `${escapeHtml(c.birthHeightCm)} cm` : '—'}</strong>
            </div>
            <div class="basic-kv" style="grid-column: 1 / -1;">
              <span>Hospital de nacimiento</span>
              <strong>${escapeHtml(c.hospital || '—')}</strong>
            </div>
          </div>
        </div>

        ${
          c.fatherName || c.motherName
            ? `<div class="basic-subblock">
                <div class="basic-subblock-title">Padres</div>
                <div class="basic-parents-list">
                  ${
                    c.fatherName
                      ? `<div class="basic-parent-row">
                          <div class="basic-parent-info">
                            <span>Papá</span>
                            <strong>${escapeHtml(c.fatherName)}</strong>
                          </div>
                          ${
                            c.fatherRut
                              ? `<button type="button" class="basic-copy-pill num" data-copy-text="${escapeHtml(c.fatherRut)}" title="Copiar RUT Papá">${escapeHtml(c.fatherRut)} 📋</button>`
                              : ''
                          }
                        </div>`
                      : ''
                  }
                  ${
                    c.motherName
                      ? `<div class="basic-parent-row">
                          <div class="basic-parent-info">
                            <span>Mamá</span>
                            <strong>${escapeHtml(c.motherName)}</strong>
                          </div>
                          ${
                            c.motherRut
                              ? `<button type="button" class="basic-copy-pill num" data-copy-text="${escapeHtml(c.motherRut)}" title="Copiar RUT Mamá">${escapeHtml(c.motherRut)} 📋</button>`
                              : ''
                          }
                        </div>`
                      : ''
                  }
                </div>
              </div>`
            : ''
        }
      </div>
    `;
  }

  let refreshStudio;
  function renderControlElian() {
    refreshStudio?.();
    if (!state.data) return;
    renderBabyBasicCard();
    const realAge = computeBabyAge(state.data.settings.babyBirthDate);
    const realDays = realAge ? realAge.days : 4;
    const displayDays = state.baby3dSimulatedDays != null ? state.baby3dSimulatedDays : realDays;
    const isSimulating = state.baby3dSimulatedDays != null && (!realAge || state.baby3dSimulatedDays !== realDays);

    const stage = CB.baby3d.mountBaby3D($('baby3d-stage'), displayDays) || CB.baby3d.getGrowthStage(displayDays);

    if ($('baby3d-stage-title')) {
      $('baby3d-stage-title').textContent = `${stage.name} · ${formatDaysHuman(displayDays)}`;
    }
    if ($('baby3d-stage-sub')) {
      $('baby3d-stage-sub').textContent = isSimulating
        ? `Simulación de crecimiento · Arrastra para girar 360° o toca para animar`
        : `${stage.subtitle}`;
    }
    if ($('baby3d-sim-label')) {
      $('baby3d-sim-label').textContent = isSimulating
        ? `Simulando: ${formatDaysHuman(displayDays)}`
        : realAge ? `Hoy: ${formatDaysHuman(realDays)} (edad real)` : "Edad de ejemplo";
    }
    if ($('baby3d-stage').querySelector('img')) $('baby3d-stage-sub').textContent = 'Vista previa estática · 3D no disponible';

    if ($('baby3d-age-slider')) {
      $('baby3d-age-slider').value = String(Math.min(365, Math.max(0, displayDays)));
    }
    $('btn-baby3d-reset-age')?.classList.toggle('hidden', !isSimulating);

    // Métricas rápidas alrededor del Bebé 3D
    const growth = state.data.growth || [];
    const latestW = growth.find((g) => g.weightKg != null);
    const latestH = growth.find((g) => g.heightCm != null);
    const latestC = growth.find((g) => g.headCm != null);
    const latestT = state.data.logs.find((l) => l.type === 'health' && l.temperatureC != null);

    if ($('ctrl-val-weight')) $('ctrl-val-weight').textContent = latestW ? `${latestW.weightKg.toFixed(2)} kg` : '+ Medir';
    if ($('ctrl-val-height')) $('ctrl-val-height').textContent = latestH ? `${latestH.heightCm.toFixed(1)} cm` : '+ Medir';
    if ($('ctrl-val-head')) $('ctrl-val-head').textContent = latestC ? `${latestC.headCm.toFixed(1)} cm` : '+ Medir';
    if ($('ctrl-val-temp')) $('ctrl-val-temp').textContent = latestT ? `${latestT.temperatureC.toFixed(1)} °C` : '+ Medir';

    // Banner de referencia OMS para la edad real de Elian
    const who = CB.baby3d.getWhoReferenceBoys(realDays);
    const whoEl = $('growth-who-banner');
    if (whoEl) {
      whoEl.innerHTML = `<strong>Referencia OMS (${escapeHtml(formatDaysHuman(realDays))}):</strong> Peso ${who.weight[0]}–${who.weight[1]} kg · Estatura ${who.height[0]}–${who.height[1]} cm · Cabeza ${who.head[0]}–${who.head[1]} cm`;
    }

    renderPlanHealthView();
    renderVaccinesBoard();
    renderCheckupsList(realDays);
    renderWonderWeeks(realDays);
    renderTeethChart();
  }

  // ==========================================================================
  // #5 Stock de Insumos (Pañales por marca/talla, Toallas por marca, Fórmula en g/scoops y Compras)
  // ==========================================================================
  function renderLowStockBanner() {
    const banner = $('low-stock-banner');
    if (!banner || !state.data) return;
    const sup = getSuppliesState();
    const warnings = [];

    for (const d of sup.diapers) {
      if (Number(d.openCount || 0) <= Number(d.lowThreshold || 15)) {
        const lbl = [d.brand || 'Pañales', `Talla ${d.size || 'RN'}`].filter(Boolean).join(' ');
        warnings.push(`${lbl}: ${d.openCount} u. abierto (${d.closedPacks} cerr.)`);
      }
    }
    for (const w of sup.wipes) {
      if (Number(w.openCount || 0) <= Number(w.lowThreshold || 20)) {
        const lbl = w.brand ? `Toallas ${w.brand}` : 'Toallas húmedas';
        warnings.push(`${lbl}: ${w.openCount} u. abierto (${w.closedPacks} cerr.)`);
      }
    }
    for (const f of sup.formulas) {
      if (Number(f.openRemainingGr ?? 0) <= Number(f.lowThresholdGr ?? 100)) {
        warnings.push(`${f.brand}: ${formatGrams(f.openRemainingGr)} abierto (${f.closedCans} cerr.)`);
      }
    }

    if (warnings.length === 0) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="low-stock-row">
        <div style="flex:1; min-width:180px;">
          <strong style="display:block; font-size:0.86rem; color:var(--text-primary);">⚠️ Revisar insumos</strong>
          <span style="font-size:0.78rem; color:var(--text-secondary);">${escapeHtml(warnings.join(' · '))}</span>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-xs" id="btn-lowstock-goto">Ver insumos</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-lowstock-note">+ Comprar</button>
        </div>
      </div>
    `;
  }

  function renderSuppliesView() {
    const container = $('supplies-sections');
    if (!container || !state.data) return;
    const sup = getSuppliesState();
    const totalCount = sup.diapers.length + sup.wipes.length + sup.formulas.length;
    $('btn-clear-all-supplies')?.classList.toggle('hidden', totalCount === 0);

    // 1. Pañales (separados por marca y talla)
    const diapersHtml =
      sup.diapers.length === 0
        ? `<div class="supply-empty-row">
            <span>Sin pañales registrados. Agrega cada marca y talla por separado.</span>
            <button type="button" class="btn btn-secondary btn-xs" data-quick-add-supply="diaper">+ Agregar pañales</button>
          </div>`
        : `<div class="supplies-grid">${sup.diapers
            .map((d) => {
              const dOpen = Number(d.openCount || 0);
              const dClosed = Number(d.closedPacks || 0);
              const dPack = Math.max(1, Number(d.packSize || 40));
              const dTotal = dOpen + dClosed * dPack;
              const dLow = dOpen <= Number(d.lowThreshold || 15);
              const dPct = Math.min(100, Math.round((dOpen / dPack) * 100));
              const title = d.brand ? `${d.brand} · Talla ${d.size}` : `Pañales · Talla ${d.size}`;
              return `
                <article class="supply-box ${dLow ? 'low' : ''}">
                  <div class="supply-top">
                    <div>
                      <div class="supply-title">🧷 ${escapeHtml(title)}</div>
                      <div class="supply-sub" style="margin:2px 0 0;">Total disponible: ${dTotal} u.</div>
                    </div>
                    <div class="supply-top-right">
                      <span class="status-tag ${dLow ? 'overdue' : 'done'}">${
                dLow ? (dClosed > 0 ? 'Abrir cerr.' : 'Comprar') : 'OK'
              }</span>
                    </div>
                  </div>
                  <div class="supply-split-stats">
                    <div class="supply-stat-pill">
                      <span>Abierto</span>
                      <strong class="num">${dOpen} u.</strong>
                      <small>Avisar ≤ ${d.lowThreshold}</small>
                    </div>
                    <div class="supply-stat-pill">
                      <span>Cerrados</span>
                      <strong class="num">${dClosed} paq.</strong>
                      <small>${dPack} u. c/u</small>
                    </div>
                  </div>
                  <div class="progress-wrap" style="margin:6px 0;">
                    <div class="progress-track"><div class="progress-fill" style="width:${dPct}%"></div></div>
                  </div>
                  <div class="supply-actions">
                    <button type="button" class="btn btn-primary btn-xs" data-supply-item-act="open" data-supply-type="diaper" data-supply-id="${d.id}">Abrir cerrado (+${dPack})</button>
                    <button type="button" class="btn btn-secondary btn-xs" data-supply-item-act="add-closed" data-supply-type="diaper" data-supply-id="${d.id}">+1 cerrado</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="minus" data-supply-type="diaper" data-supply-id="${d.id}">-1</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="remind" data-supply-type="diaper" data-supply-id="${d.id}">🛒 Recordar</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="edit" data-supply-type="diaper" data-supply-id="${d.id}">Editar</button>
                    <button type="button" class="btn btn-danger-soft btn-xs" data-supply-item-act="delete" data-supply-type="diaper" data-supply-id="${d.id}">Eliminar</button>
                  </div>
                </article>`;
            })
            .join('')}</div>`;

    // 2. Toallas húmedas (separadas por marca)
    const wipesHtml =
      sup.wipes.length === 0
        ? `<div class="supply-empty-row">
            <span>Sin toallas húmedas registradas. Agrega cada marca que uses.</span>
            <button type="button" class="btn btn-secondary btn-xs" data-quick-add-supply="wipes">+ Agregar toallas</button>
          </div>`
        : `<div class="supplies-grid">${sup.wipes
            .map((w) => {
              const wOpen = Number(w.openCount || 0);
              const wClosed = Number(w.closedPacks || 0);
              const wPack = Math.max(1, Number(w.packSize || 60));
              const wTotal = wOpen + wClosed * wPack;
              const wLow = wOpen <= Number(w.lowThreshold || 20);
              const wPct = Math.min(100, Math.round((wOpen / wPack) * 100));
              const title = w.brand ? w.brand : 'Toallas húmedas';
              return `
                <article class="supply-box ${wLow ? 'low' : ''}">
                  <div class="supply-top">
                    <div>
                      <div class="supply-title">🧻 ${escapeHtml(title)}</div>
                      <div class="supply-sub" style="margin:2px 0 0;">Total disponible: ${wTotal} u.</div>
                    </div>
                    <div class="supply-top-right">
                      <span class="status-tag ${wLow ? 'overdue' : 'done'}">${
                wLow ? (wClosed > 0 ? 'Abrir cerr.' : 'Comprar') : 'OK'
              }</span>
                    </div>
                  </div>
                  <div class="supply-split-stats">
                    <div class="supply-stat-pill">
                      <span>Abierto</span>
                      <strong class="num">${wOpen} u.</strong>
                      <small>Avisar ≤ ${w.lowThreshold}</small>
                    </div>
                    <div class="supply-stat-pill">
                      <span>Cerrados</span>
                      <strong class="num">${wClosed} paq.</strong>
                      <small>${wPack} u. c/u</small>
                    </div>
                  </div>
                  <div class="progress-wrap" style="margin:6px 0;">
                    <div class="progress-track"><div class="progress-fill" style="width:${wPct}%"></div></div>
                  </div>
                  <div class="supply-actions">
                    <button type="button" class="btn btn-primary btn-xs" data-supply-item-act="open" data-supply-type="wipes" data-supply-id="${w.id}">Abrir cerrado (+${wPack})</button>
                    <button type="button" class="btn btn-secondary btn-xs" data-supply-item-act="add-closed" data-supply-type="wipes" data-supply-id="${w.id}">+1 cerrado</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="minus" data-supply-type="wipes" data-supply-id="${w.id}">-1</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="remind" data-supply-type="wipes" data-supply-id="${w.id}">🛒 Recordar</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="edit" data-supply-type="wipes" data-supply-id="${w.id}">Editar</button>
                    <button type="button" class="btn btn-danger-soft btn-xs" data-supply-item-act="delete" data-supply-type="wipes" data-supply-id="${w.id}">Eliminar</button>
                  </div>
                </article>`;
            })
            .join('')}</div>`;

    // 3. Fórmulas (100% en gramos y scoops; 1 scoop rinde 60 ml)
    const formulasHtml =
      sup.formulas.length === 0
        ? `<div class="supply-empty-row">
            <span>Sin fórmula registrada. Agrégala en gramos con los gramos por scoop e instrucciones de preparación.</span>
            <button type="button" class="btn btn-secondary btn-xs" data-quick-add-supply="formula">+ Agregar fórmula</button>
          </div>`
        : `<div class="supplies-grid">${sup.formulas
            .map((f) => {
              const fOpen = Number(f.openRemainingGr ?? 0);
              const fClosed = Number(f.closedCans || 0);
              const fCan = Math.max(50, Number(f.canGrams || 400));
              const fTotalGr = Math.round((fOpen + fClosed * fCan) * 10) / 10;
              const fLow = fOpen <= Number(f.lowThresholdGr ?? 100);
              const fPct = Math.min(100, Math.round((fOpen / fCan) * 100));
              const scoopGr = Math.max(0.5, Number(f.scoopGrams) || 8.8);
              const yieldMl = Math.max(10, Number(f.scoopYieldMl) || 60);
              const scoopsLeft = Math.floor(fOpen / scoopGr);
              return `
                <article class="supply-box supply-card-full ${fLow ? 'low' : ''}">
                  <div class="supply-top">
                    <div>
                      <div class="supply-title">🍼 ${escapeHtml(f.brand)}</div>
                      <div class="supply-sub" style="margin:2px 0 0;">1 scoop = ${formatGrams(
                        scoopGr
                      )} (rinde ${yieldMl} ml) · ${f.active ? 'Vinculada a comidas e indicaciones' : 'Secundaria'}</div>
                    </div>
                    <div class="supply-top-right">
                      ${f.active ? '<span class="status-tag pending">Activa</span>' : ''}
                      <span class="status-tag ${fLow ? 'overdue' : 'done'}">${
                fLow ? (fClosed > 0 ? 'Abrir tarro' : 'Comprar') : 'OK'
              }</span>
                    </div>
                  </div>
                  <div class="supply-split-stats">
                    <div class="supply-stat-pill">
                      <span>Tarro abierto</span>
                      <strong class="num">${formatGrams(fOpen)}</strong>
                      <small>≈ ${scoopsLeft} scoops restantes</small>
                    </div>
                    <div class="supply-stat-pill">
                      <span>Tarros cerrados</span>
                      <strong class="num">${fClosed} tarro(s)</strong>
                      <small>${formatGrams(fCan)} c/u · Total ${formatGrams(fTotalGr)}</small>
                    </div>
                  </div>
                  <div class="progress-wrap" style="margin:6px 0;">
                    <div class="progress-track"><div class="progress-fill" style="width:${fPct}%"></div></div>
                  </div>
                  <div class="formula-guide-box">
                    <div class="formula-guide-head">
                      <strong>📘 Instrucciones de preparación</strong>
                      <span class="status-tag pending num">1 scoop = ${formatGrams(scoopGr)} → ${yieldMl} ml</span>
                    </div>
                    <p class="formula-guide-text">${escapeHtml(
                      f.instructions || `Usar 1 scoop (${formatGrams(scoopGr)}) por cada ${yieldMl} ml de agua.`
                    )}</p>
                  </div>
                  <div class="supply-actions">
                    <button type="button" class="btn btn-primary btn-xs" data-supply-item-act="open" data-supply-type="formula" data-supply-id="${f.id}">Abrir tarro (+${formatGrams(fCan)})</button>
                    <button type="button" class="btn btn-secondary btn-xs" data-supply-item-act="add-closed" data-supply-type="formula" data-supply-id="${f.id}">+1 cerrado</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="minus" data-supply-type="formula" data-supply-id="${f.id}">-1 scoop (-${formatGrams(scoopGr)})</button>
                    ${
                      !f.active && sup.formulas.length > 1
                        ? `<button type="button" class="btn btn-secondary btn-xs" data-supply-item-act="set-active" data-supply-type="formula" data-supply-id="${f.id}">Usar activa</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="remind" data-supply-type="formula" data-supply-id="${f.id}">🛒 Recordar</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-supply-item-act="edit" data-supply-type="formula" data-supply-id="${f.id}">Editar</button>
                    <button type="button" class="btn btn-danger-soft btn-xs" data-supply-item-act="delete" data-supply-type="formula" data-supply-id="${f.id}">Eliminar</button>
                  </div>
                </article>`;
            })
            .join('')}</div>`;

    container.innerHTML = `
      <div class="supply-group-block">
        <div class="supply-group-head">
          <h3>🧷 Pañales (${sup.diapers.length})</h3>
          <span class="card-meta">Separados por marca y talla</span>
        </div>
        ${diapersHtml}
      </div>

      <div class="supply-group-block">
        <div class="supply-group-head">
          <h3>🧻 Toallas húmedas (${sup.wipes.length})</h3>
          <span class="card-meta">Separadas por marca</span>
        </div>
        ${wipesHtml}
      </div>

      <div class="supply-group-block">
        <div class="supply-group-head">
          <h3>🍼 Fórmula (${sup.formulas.length})</h3>
          <span class="card-meta">En gramos y scoops</span>
        </div>
        ${formulasHtml}
      </div>
    `;

    renderSuppliesShoppingList();
  }

  function renderSuppliesShoppingList() {
    const listEl = $('supplies-shopping-list');
    const countEl = $('supplies-shopping-count');
    if (!listEl || !state.data) return;

    const shoppingNotes = (state.data.notes || []).filter((n) => n.category === 'compras');
    const pending = shoppingNotes.filter((n) => !n.done);
    if (countEl) {
      countEl.textContent = `${pending.length} pendiente(s) por comprar`;
    }

    if (pending.length === 0) {
      listEl.innerHTML = `<div class="empty-state" style="padding:14px 8px;">Sin compras pendientes. Usa el botón <strong>🛒 Recordar</strong> en cualquier insumo o escribe arriba.</div>`;
      return;
    }

    listEl.innerHTML = pending
      .map(
        (n) => `
        <div class="item-row">
          <div class="item-row-info">
            <strong>🛒 ${escapeHtml(n.content)}</strong>
            <span>Por ${escapeHtml(n.authorName)} · ${formatShortDate(n.updatedAt || n.createdAt)}</span>
          </div>
          <div class="item-row-actions">
            <button type="button" class="btn btn-success btn-xs" data-note-toggle-done="${n.id}">Comprado ✓</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-note-delete="${n.id}">×</button>
          </div>
        </div>`
      )
      .join('');
  }

  // ==========================================================================
  // #7 Odontograma Interactivo del Bebé (20 dientecitos de leche)
  // ==========================================================================
  function renderTeethChart() {
    const wrap = $('teeth-chart-wrap');
    const listEl = $('teeth-erupted-list');
    if (!wrap || !state.data) return;

    const teeth = state.data.teeth || [];
    const upper = teeth.filter((t) => t.arch === 'upper').sort((a, b) => a.positionIndex - b.positionIndex);
    const lower = teeth.filter((t) => t.arch === 'lower').sort((a, b) => a.positionIndex - b.positionIndex);
    const eruptedList = teeth
      .filter((t) => t.erupted)
      .sort((a, b) => String(b.eruptedAt || '').localeCompare(String(a.eruptedAt || '')));

    const pct = teeth.length > 0 ? Math.round((eruptedList.length / teeth.length) * 100) : 0;
    if ($('teeth-progress-meta')) {
      $('teeth-progress-meta').textContent = `${eruptedList.length} de ${teeth.length || 20} dientecitos`;
    }
    if ($('teeth-progress-fill')) {
      $('teeth-progress-fill').style.width = `${pct}%`;
    }

    // Coordenadas anatómicas en arco elíptico para los 10 superiores y 10 inferiores
    const cx = 160;
    const renderArchSvg = (items, isUpper) => {
      const cy = isUpper ? 104 : 122;
      const rx = 114;
      const ry = 76;
      return items
        .map((t, idx) => {
          const frac = items.length > 1 ? idx / (items.length - 1) : 0.5;
          // Ángulo de izquierda (PI * 0.96) a derecha (PI * 0.04)
          const angle = Math.PI * (0.94 - frac * 0.88);
          const x = cx + Math.cos(angle) * rx;
          const y = isUpper ? cy - Math.sin(angle) * ry : cy + Math.sin(angle) * ry;
          const isCentral = idx === 4 || idx === 5;
          const isMolar = idx <= 1 || idx >= 8;
          const tw = isMolar ? 23 : isCentral ? 22 : 19;
          const th = isMolar ? 20 : 22;
          const shortCode = t.code.replace(/^[UL]/, '');
          return `
            <g class="tooth-node ${t.erupted ? 'erupted' : ''}" data-tooth-id="${t.id}" role="button" tabindex="0" aria-label="${escapeHtml(t.name)}">
              <rect class="tooth-shape" x="${(x - tw / 2).toFixed(1)}" y="${(y - th / 2).toFixed(1)}" width="${tw}" height="${th}" rx="7" />
              <text class="tooth-label-num" x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle">${t.erupted ? '✓' : shortCode}</text>
            </g>
          `;
        })
        .join('');
    };

    wrap.innerHTML = `
      <svg class="teeth-svg" viewBox="0 0 320 226" xmlns="http://www.w3.org/2000/svg" aria-label="Mapa de los 20 dientes de leche">
        <path d="M 38 106 Q 160 8 282 106" fill="none" stroke="rgba(191,165,122,0.28)" stroke-width="26" stroke-linecap="round" />
        <path d="M 38 120 Q 160 218 282 120" fill="none" stroke="rgba(191,165,122,0.28)" stroke-width="26" stroke-linecap="round" />
        <text x="160" y="92" text-anchor="middle" font-size="9.5" font-weight="800" fill="#7c8d9c" letter-spacing="0.08em">SUPERIOR</text>
        <text x="160" y="141" text-anchor="middle" font-size="9.5" font-weight="800" fill="#7c8d9c" letter-spacing="0.08em">INFERIOR</text>
        ${renderArchSvg(upper, true)}
        ${renderArchSvg(lower, false)}
      </svg>
    `;

    if (listEl) {
      if (eruptedList.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:10px 6px;">Aún sin dientecitos. Toca cualquier diente en el mapa cuando empiece a asomarse (normalmente desde los 6 meses).</div>`;
      } else {
        listEl.innerHTML = eruptedList
          .map(
            (t) => `
            <button type="button" class="item-row" data-tooth-id="${t.id}" style="width:100%; text-align:left;">
              <div class="item-row-info">
                <strong>🦷 ${escapeHtml(t.name)}</strong>
                <span>${t.eruptedAt ? `Salió ${formatShortDate(t.eruptedAt + 'T12:00:00')}` : 'Registrado'}${
              t.note ? ` · ${escapeHtml(t.note)}` : ''
            }</span>
              </div>
              <span class="status-tag done">Salió</span>
            </button>`
          )
          .join('');
      }
    }
  }

  function renderCheckupsList(realDays) {
    const checkups = state.data?.checkups || [];
    const doneCount = checkups.filter((c) => c.done).length;
    const pct = checkups.length > 0 ? Math.round((doneCount / checkups.length) * 100) : 0;

    if ($('checkups-progress-meta')) {
      $('checkups-progress-meta').textContent = `${doneCount} de ${checkups.length} completados (${pct}%)`;
    }
    if ($('checkups-progress-fill')) {
      $('checkups-progress-fill').style.width = `${pct}%`;
    }

    const listEl = $('checkups-list');
    if (!listEl) return;

    const catNames = { control: 'Control', vacuna: 'Vacuna', examen: 'Examen' };
    listEl.innerHTML = checkups
      .map((c) => {
        const isNext = !c.done && c.targetDays <= realDays + 20;
        return `
          <button type="button" class="milestone-row ${c.done ? 'achieved' : ''}" data-toggle-checkup="${c.id}">
            <span class="milestone-check" aria-hidden="true">${c.done ? '✓' : ''}</span>
            <span class="milestone-copy">
              <strong>
                <span class="checkup-cat-tag ${isNext ? 'next-due' : ''}">${
          isNext ? 'Próximo' : catNames[c.category] || 'Control'
        }</span>${escapeHtml(c.title)}
              </strong>
              <span>${escapeHtml(c.targetAgeLabel)}${c.description ? ` · ${escapeHtml(c.description)}` : ''}${
          c.done && c.doneDate ? ` · Hecho ${formatShortDate(c.doneDate + 'T12:00:00')}` : ''
        }</span>
            </span>
          </button>
        `;
      })
      .join('');
  }

  function renderWonderWeeks(realDays) {
    const card = $('wonder-weeks-card');
    if (!card) return;
    const currentWeek = Math.max(1, Math.floor(realDays / 7) + 1);
    const nextLeap = WONDER_LEAPS.find((l) => l.week >= currentWeek) || WONDER_LEAPS[WONDER_LEAPS.length - 1];
    const daysUntil = Math.max(0, nextLeap.week * 7 - realDays);
    const inLeapNow = Math.abs(currentWeek - nextLeap.week) <= 1;

    card.innerHTML = `
      <div class="card-head" style="margin-bottom:6px;">
        <div>
          <h2>✨ Semanas Mágicas · Semana ${currentWeek}</h2>
          <span class="card-meta">${inLeapNow ? 'En ventana de salto mental' : `Próximo salto en aprox. ${daysUntil} días`}</span>
        </div>
      </div>
      <div style="font-size:0.88rem; font-weight:800; color:var(--text-primary); margin-bottom:4px;">${escapeHtml(nextLeap.name)} (Sem. ${nextLeap.week})</div>
      <div style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(nextLeap.tip)}</div>
    `;
  }

  function renderWhiteNoiseState() {
    const wn = CB.whitenoise.getState();
    const label = $('wn-status-label');
    const controls = $('wn-controls');
    const names = { womb: 'Útero', white: 'Ruido blanco', rain: 'Lluvia suave', fan: 'Brisa' };

    document.querySelectorAll('[data-wn-sound]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.wnSound === wn.activeSound);
    });

    if (wn.activeSound) {
      if (label) label.textContent = `Sonando: ${names[wn.activeSound] || wn.activeSound} (${wn.remainingMin} min)`;
      controls?.classList.remove('hidden');
    } else {
      if (label) label.textContent = 'Apagado';
      controls?.classList.add('hidden');
    }
  }

  function tempSeverity(tempC) {
    const t = Number(tempC);
    if (!Number.isFinite(t)) return null;
    if (t >= 38.0) return { cls: 'fever', label: 'Fiebre ⚠️' };
    if (t >= 37.5) return { cls: 'mild', label: 'Febrícula' };
    return { cls: 'normal', label: 'Normal' };
  }

  function computeAgeMonthsAtDate(birthDateStr, isoOrDate) {
    if (!birthDateStr || !isoOrDate) return 0;
    const [y, m, d] = String(birthDateStr).split('-').map(Number);
    if (!y || !m || !d) return 0;
    const birthMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const targetMs = new Date(isoOrDate).getTime();
    if (Number.isNaN(targetMs)) return 0;
    return Math.max(0, (targetMs - birthMs) / (86400000 * 30.4375));
  }

  function renderGrowthWhoCharts() {
    if (!state.data) return;
    const birthDate = state.data.settings?.babyBirthDate || '2026-12-22';
    const growth = (state.data.growth || []).slice().sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt));
    const sex = state.whoSex === 'girl' ? 'girl' : 'boy';
    const maxMonths = state.whoZoomMonths === 24 ? 24 : 6;

    $('who-zoom-chips')
      ?.querySelectorAll('[data-who-zoom]')
      .forEach((b) => b.classList.toggle('selected', Number(b.dataset.whoZoom) === maxMonths));
    $('who-sex-chips')
      ?.querySelectorAll('[data-who-sex]')
      .forEach((b) => b.classList.toggle('selected', b.dataset.whoSex === sex));

    const weightPts = [];
    const lengthPts = [];
    for (const g of growth) {
      const ageM = computeAgeMonthsAtDate(birthDate, g.measuredAt);
      if (g.weightKg != null) weightPts.push({ ageMonths: ageM, value: Number(g.weightKg), date: g.measuredAt });
      if (g.heightCm != null) lengthPts.push({ ageMonths: ageM, value: Number(g.heightCm), date: g.measuredAt });
    }

    drawWhoGrowthChart($('chart-who-weight'), { metric: 'weight', sex, maxMonths, points: weightPts });
    drawWhoGrowthChart($('chart-who-length'), { metric: 'length', sex, maxMonths, points: lengthPts });

    const lastW = weightPts[weightPts.length - 1];
    const lastL = lengthPts[lengthPts.length - 1];
    if ($('who-weight-status')) {
      if (lastW) {
        const cls = classifyWhoValue('weight', sex, lastW.ageMonths, lastW.value);
        $('who-weight-status').textContent = `Último: ${lastW.value.toFixed(2)} kg · ${cls.label}`;
      } else {
        $('who-weight-status').textContent = 'Sin registros de peso todavía';
      }
    }
    if ($('who-length-status')) {
      if (lastL) {
        const cls = classifyWhoValue('length', sex, lastL.ageMonths, lastL.value);
        $('who-length-status').textContent = `Último: ${lastL.value.toFixed(1)} cm · ${cls.label}`;
      } else {
        $('who-length-status').textContent = 'Sin registros de longitud todavía';
      }
    }

    const tableWrap = $('growth-records-table-wrap');
    if (tableWrap) {
      if (growth.length === 0) {
        tableWrap.innerHTML = '';
      } else {
        const rowsHtml = growth
          .slice()
          .reverse()
          .map((g) => {
            const ageM = computeAgeMonthsAtDate(birthDate, g.measuredAt);
            const ageTxt = formatBabyAgeAtDate(birthDate, g.measuredAt) || 'RN';
            const wCls = g.weightKg != null ? classifyWhoValue('weight', sex, ageM, g.weightKg) : null;
            const lCls = g.heightCm != null ? classifyWhoValue('length', sex, ageM, g.heightCm) : null;
            const dateLbl = new Date(g.measuredAt).toLocaleDateString('es-CL', {
              day: '2-digit',
              month: 'short',
              year: '2-digit',
            });
            return `
              <tr>
                <td class="num"><strong>${escapeHtml(dateLbl)}</strong><div style="font-size:0.69rem; color:var(--text-muted);">${escapeHtml(ageTxt)}</div></td>
                <td class="num">${
                  g.weightKg != null
                    ? `<strong>${g.weightKg.toFixed(2)} kg</strong><div class="who-zone-tag tone-${wCls.tone}">${escapeHtml(wCls.label)}</div>`
                    : '—'
                }</td>
                <td class="num">${
                  g.heightCm != null
                    ? `<strong>${g.heightCm.toFixed(1)} cm</strong><div class="who-zone-tag tone-${lCls.tone}">${escapeHtml(lCls.label)}</div>`
                    : '—'
                }</td>
                <td class="num">${g.headCm != null ? `${g.headCm.toFixed(1)} cm` : '—'}</td>
              </tr>`;
          })
          .join('');
        tableWrap.innerHTML = `
          <div class="summary-table-wrap" style="margin-bottom:12px;">
            <table class="summary-table">
              <thead>
                <tr>
                  <th>Fecha / Edad</th>
                  <th>Peso (OMS)</th>
                  <th>Longitud (OMS)</th>
                  <th>Cabeza</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
      }
    }
  }

  function estimateVaccineDateStr(birthDateStr, targetMonths) {
    if (!birthDateStr || !targetMonths || targetMonths <= 0) return '';
    const [y, m, d] = String(birthDateStr).split('-').map(Number);
    if (!y || !m || !d) return '';
    const dt = new Date(y, m - 1 + Number(targetMonths), d);
    return dt.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function renderVaccinesBoard() {
    const board = $('vaccines-board');
    if (!board || !state.data) return;
    const all = state.data.vaccines || [];
    const birthDate = state.data.settings?.babyBirthDate || '2026-12-22';

    const requiredList = all.filter((v) => !v.optionalPremature || v.applied);
    const appliedList = all.filter((v) => v.applied);
    const pendingList = all.filter((v) => !v.applied);

    const pct = requiredList.length > 0 ? Math.round((appliedList.length / requiredList.length) * 100) : 0;
    if ($('vaccines-progress-meta')) {
      $('vaccines-progress-meta').textContent = `${appliedList.length} aplicadas · ${pendingList.length} faltantes (${pct}%)`;
    }
    if ($('vaccines-progress-fill')) {
      $('vaccines-progress-fill').style.width = `${pct}%`;
    }

    const filterWrap = $('vaccines-filter-chips');
    if (filterWrap) {
      const bAll = filterWrap.querySelector('[data-vac-filter="all"]');
      const bApp = filterWrap.querySelector('[data-vac-filter="applied"]');
      const bPen = filterWrap.querySelector('[data-vac-filter="pending"]');
      if (bAll) bAll.textContent = `Todas (${all.length})`;
      if (bApp) bApp.textContent = `Aplicadas ✓ (${appliedList.length})`;
      if (bPen) bPen.textContent = `Faltantes (${pendingList.length})`;
      filterWrap.querySelectorAll('[data-vac-filter]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.vacFilter === state.vaccineFilter);
      });
    }

    if (all.length === 0) {
      board.innerHTML = `<div class="empty-state">Sin vacunas registradas aún.</div>`;
      return;
    }

    const renderVacCard = (v) => {
      const estDate = v.targetMonths > 0 ? estimateVaccineDateStr(birthDate, v.targetMonths) : '';
      const appliedDateTxt = v.appliedDate
        ? new Date(`${v.appliedDate}T12:00:00`).toLocaleDateString('es-CL', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : '';
      return `
        <button type="button" class="vaccine-row ${v.applied ? 'is-applied' : 'is-pending'}" data-vaccine-id="${v.id}">
          <span class="vaccine-status-icon" aria-hidden="true">${v.applied ? '✓' : '💉'}</span>
          <span class="vaccine-copy">
            <span class="vaccine-head">
              <strong>${escapeHtml(v.name)}</strong>
              <span class="vaccine-dose-pill">${escapeHtml(v.doseLabel)} · ${escapeHtml(v.ageLabel)}</span>
            </span>
            ${v.protects ? `<span class="vaccine-protects">${escapeHtml(v.protects)}</span>` : ''}
            <span class="vaccine-meta num">
              ${
                v.applied
                  ? `✅ Aplicada el <strong>${escapeHtml(appliedDateTxt || 'Registrada')}</strong>${
                      v.lotNumber ? ` · Lote: <strong>${escapeHtml(v.lotNumber)}</strong>` : ''
                    }${v.note ? ` · ${escapeHtml(v.note)}` : ''}`
                  : `⏳ Pendiente${estDate ? ` · Fecha aprox.: <strong>${escapeHtml(estDate)}</strong>` : ' · Recién nacido'}${
                      v.optionalPremature ? ' · Solo prematuros' : ''
                    }`
              }
            </span>
          </span>
        </button>
      `;
    };

    const blocks = [];

    // 1. Vacunas aplicadas (con fecha y lote)
    if ((state.vaccineFilter === 'all' || state.vaccineFilter === 'applied') && appliedList.length > 0) {
      const sortedApplied = appliedList
        .slice()
        .sort((a, b) => String(b.appliedDate || '').localeCompare(String(a.appliedDate || '')));
      blocks.push(`
        <div class="vac-section-block">
          <div class="vac-section-head">
            <span class="status-tag done">✅ Aplicadas (${appliedList.length})</span>
            <span class="card-meta">Toca para editar fecha o lote</span>
          </div>
          <div class="vac-list">${sortedApplied.map(renderVacCard).join('')}</div>
        </div>
      `);
    } else if (state.vaccineFilter === 'applied' && appliedList.length === 0) {
      blocks.push(`<div class="empty-state">Aún no hay vacunas marcadas como aplicadas.</div>`);
    }

    // 2. Vacunas faltantes agrupadas por etapa / edad
    if (state.vaccineFilter === 'all' || state.vaccineFilter === 'pending') {
      if (pendingList.length === 0) {
        blocks.push(`<div class="empty-state"><strong>¡Calendario completo!</strong>No quedan vacunas pendientes.</div>`);
      } else {
        const groups = new Map();
        for (const v of pendingList) {
          const gKey = v.targetMonths >= 72 ? 'escolar' : String(v.targetMonths);
          if (!groups.has(gKey)) {
            const title =
              v.targetMonths === 0
                ? 'Recién nacido (RN)'
                : v.targetMonths >= 72
                ? 'Etapa escolar (1° a 8° Básico)'
                : `${v.targetMonths} meses`;
            const est = v.targetMonths > 0 && v.targetMonths < 72 ? estimateVaccineDateStr(birthDate, v.targetMonths) : '';
            groups.set(gKey, { title, est, items: [] });
          }
          groups.get(gKey).items.push(v);
        }

        const pendingHtml = Array.from(groups.values())
          .map(
            (g) => `
            <div class="vac-age-group">
              <div class="vac-age-head">
                <strong>${escapeHtml(g.title)}</strong>
                ${g.est ? `<span class="vac-est-pill num">~ ${escapeHtml(g.est)}</span>` : '<span class="card-meta">Etapa actual</span>'}
              </div>
              <div class="vac-list">${g.items.map(renderVacCard).join('')}</div>
            </div>`
          )
          .join('');

        blocks.push(`
          <div class="vac-section-block">
            <div class="vac-section-head">
              <span class="ev-badge ev-badge-control">⏳ Faltantes (${pendingList.length})</span>
              <span class="card-meta">Toca cuando se vacune</span>
            </div>
            ${pendingHtml}
          </div>
        `);
      }
    }

    board.innerHTML = blocks.join('');
  }

  function renderPlanHealthView() {
    if (!state.data) return;

    // 1. Crecimiento + 2 Gráficas Oficiales OMS/MINSAL
    const growth = state.data.growth || [];
    requestAnimationFrame(() => renderGrowthWhoCharts());
    const kpiEl = $('growth-kpi-strip');
    const listEl = $('growth-history-list');
    const latestMeta = $('growth-latest-meta');

    const latestWeight = growth.find((g) => g.weightKg != null);
    const prevWeight = growth.filter((g) => g.weightKg != null)[1] || null;
    const latestHeight = growth.find((g) => g.heightCm != null);
    const prevHeight = growth.filter((g) => g.heightCm != null)[1] || null;
    const latestHead = growth.find((g) => g.headCm != null);
    const prevHead = growth.filter((g) => g.headCm != null)[1] || null;

    if (latestMeta) {
      latestMeta.textContent =
        growth.length > 0
          ? `Último control: ${formatShortDate(growth[0].measuredAt)}`
          : 'Registra controles de pediatra (peso, talla, cabeza)';
    }

    if (kpiEl) {
      const wDelta =
        latestWeight && prevWeight
          ? Math.round((latestWeight.weightKg - prevWeight.weightKg) * 1000)
          : null;
      const hDelta =
        latestHeight && prevHeight
          ? Number((latestHeight.heightCm - prevHeight.heightCm).toFixed(1))
          : null;
      const cDelta =
        latestHead && prevHead
          ? Number((latestHead.headCm - prevHead.headCm).toFixed(1))
          : null;

      kpiEl.innerHTML = `
        <div class="growth-kpi-box">
          <div class="kpi-label">Peso</div>
          <div class="kpi-value num">${latestWeight ? `${latestWeight.weightKg.toFixed(2)} kg` : '—'}</div>
          <div class="growth-delta num">${
            wDelta != null ? `${wDelta >= 0 ? '+' : ''}${wDelta} g` : latestWeight ? 'Primer dato' : 'Sin dato'
          }</div>
        </div>
        <div class="growth-kpi-box">
          <div class="kpi-label">Talla</div>
          <div class="kpi-value num">${latestHeight ? `${latestHeight.heightCm.toFixed(1)} cm` : '—'}</div>
          <div class="growth-delta num">${
            hDelta != null ? `${hDelta >= 0 ? '+' : ''}${hDelta} cm` : latestHeight ? 'Primer dato' : 'Sin dato'
          }</div>
        </div>
        <div class="growth-kpi-box">
          <div class="kpi-label">Cabeza</div>
          <div class="kpi-value num">${latestHead ? `${latestHead.headCm.toFixed(1)} cm` : '—'}</div>
          <div class="growth-delta num">${
            cDelta != null ? `${cDelta >= 0 ? '+' : ''}${cDelta} cm` : latestHead ? 'Primer dato' : 'Sin dato'
          }</div>
        </div>
      `;
    }

    if (listEl) {
      if (growth.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:14px 10px;">Sin mediciones aún. Toca <strong>+ Medición</strong> para registrar peso y talla.</div>`;
      } else {
        listEl.innerHTML = growth
          .slice(0, 12)
          .map((g) => {
            const parts = [];
            if (g.weightKg != null) parts.push(`Peso: ${g.weightKg.toFixed(2)} kg`);
            if (g.heightCm != null) parts.push(`Talla: ${g.heightCm.toFixed(1)} cm`);
            if (g.headCm != null) parts.push(`Cabeza: ${g.headCm.toFixed(1)} cm`);
            return `
              <div class="item-row">
                <div class="item-row-info">
                  <strong class="num">${escapeHtml(parts.join(' · '))}</strong>
                  <span>${formatShortDate(g.measuredAt)} ${formatTime(g.measuredAt)} · ${escapeHtml(g.caregiver)}${
              g.note ? ` · ${escapeHtml(g.note)}` : ''
            }</span>
                </div>
                <button type="button" class="btn btn-danger-soft btn-xs" data-delete-growth="${g.id}">Eliminar</button>
              </div>
            `;
          })
          .join('');
      }
    }

    // 2. Temperaturas y síntomas recientes
    const healthList = $('health-recent-list');
    if (healthList) {
      const healthLogs = state.data.logs.filter((l) => l.type === 'health').slice(0, 10);
      if (healthLogs.length === 0) {
        healthList.innerHTML = `<div class="empty-state" style="padding:14px 10px;">Sin registros de temperatura o síntomas.</div>`;
      } else {
        healthList.innerHTML = healthLogs.map(renderLogItemHtml).join('');
      }
    }

    // 3. Hitos de desarrollo
    const milestones = state.data.milestones || [];
    const achievedCount = milestones.filter((m) => m.achieved).length;
    const pct = milestones.length > 0 ? Math.round((achievedCount / milestones.length) * 100) : 0;
    if ($('milestones-progress-meta')) {
      $('milestones-progress-meta').textContent = `${achievedCount} de ${milestones.length} logrados (${pct}%)`;
    }
    if ($('milestones-progress-fill')) {
      $('milestones-progress-fill').style.width = `${pct}%`;
    }
    const msList = $('milestones-list');
    if (msList) {
      msList.innerHTML = milestones
        .map(
          (m) => `
          <button type="button" class="milestone-row ${m.achieved ? 'achieved' : ''}" data-toggle-milestone="${m.id}">
            <span class="milestone-check" aria-hidden="true">${m.achieved ? '✓' : ''}</span>
            <span class="milestone-copy">
              <strong>${escapeHtml(m.title)}</strong>
              <span>${escapeHtml(m.ageRange)}${
            m.achieved && m.achievedAt ? ` · Logrado ${formatShortDate(m.achievedAt + 'T12:00:00')}` : ''
          }${m.achieved && m.caregiver ? ` (${escapeHtml(m.caregiver)})` : ''}</span>
            </span>
          </button>`
        )
        .join('');
    }
  }

  // ==========================================================================
  // Reporte Rápido para el Pediatra (24h / 7 días) — Baby Tracker / Sprout
  // ==========================================================================
  function renderPediatricReport() {
    if (!state.data) return;
    const days = state.reportDays === 7 ? 7 : 1;
    const nowMs = Date.now();
    const cutoffMs = nowMs - days * 24 * 3600 * 1000;
    const periodLogs = state.data.logs.filter((l) => new Date(l.timestamp).getTime() >= cutoffMs);

    document.querySelectorAll('[data-report-days]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.reportDays) === days);
    });

    const age = computeBabyAge(state.data.settings.babyBirthDate);
    const feedings = periodLogs.filter((l) => l.type === 'feeding');
    const diapers = periodLogs.filter((l) => l.type === 'diaper');
    const pee = diapers.filter((d) => d.pee).length;
    const poop = diapers.filter((d) => d.poop).length;
    const sleepLogs = periodLogs.filter((l) => l.type === 'sleep');
    const sleepMin = sleepLogs.reduce((acc, s) => acc + Number(s.sleepMinutes || 0), 0);
    const tummyLogs = periodLogs.filter((l) => l.type === 'tummy');
    const tummyMin = tummyLogs.reduce((acc, t) => acc + Number(t.durationMinutes || 0), 0);
    const healthLogs = periodLogs.filter((l) => l.type === 'health');
    const latestGrowth = (state.data.growth || [])[0] || null;
    const activeMeds = (state.data.schedules || []).map((s) => `${s.name}${s.dosage ? ` (${s.dosage})` : ''} c/${s.intervalHours}h`);

    const periodTitle = days === 1 ? 'Últimas 24 horas' : 'Últimos 7 días';
    const avgFeed = days > 1 ? ` (prom ${(feedings.length / days).toFixed(1)}/día)` : '';
    const avgPee = days > 1 ? ` (prom ${(pee / days).toFixed(1)}/día)` : '';
    const avgPoop = days > 1 ? ` (prom ${(poop / days).toFixed(1)}/día)` : '';
    const avgSleep = days > 1 ? ` · Prom ${formatSleepDuration(Math.round(sleepMin / days))}/día` : '';

    const healthTxt =
      healthLogs.length > 0
        ? healthLogs
            .slice(0, 5)
            .map((h) => {
              const tPart = h.temperatureC != null ? `${h.temperatureC.toFixed(1)} °C` : 'Sin temp.';
              const sPart = h.symptoms?.length ? ` · ${h.symptoms.join(', ')}` : '';
              return `• ${formatShortDate(h.timestamp)} ${formatTime(h.timestamp)}: ${tPart}${sPart}${
                h.note ? ` (${h.note})` : ''
              }`;
            })
            .join('\n')
        : 'Sin fiebre ni síntomas registrados en este período.';

    const medsTxt = activeMeds.length > 0 ? activeMeds.join('\n• ') : 'Sin indicaciones activas.';

    const cardsEl = $('pediatric-report-cards');
    if (cardsEl) {
      cardsEl.innerHTML = `
        <div class="report-block">
          <h4>Resumen diario · ${escapeHtml(periodTitle)}</h4>
          <p><strong>${BABY_PROFILE.name}</strong>${age ? ` · Edad: ${escapeHtml(age.detailLabel)}` : ''}\n(Peso, estatura y circunferencia en la pestaña Control)</p>
        </div>
        <div class="report-block">
          <h4>Alimentación y Pañales</h4>
          <p>🍼 Tomas: <strong>${feedings.length}</strong>${escapeHtml(avgFeed)}\n💧 Pipí: <strong>${pee}</strong>${escapeHtml(avgPee)} · 💩 Caca: <strong>${poop}</strong>${escapeHtml(avgPoop)}</p>
        </div>
        <div class="report-block">
          <h4>Sueño</h4>
          <p>😴 Sueño total: <strong>${formatSleepDuration(sleepMin)}</strong> (${sleepLogs.length} bloques)${escapeHtml(avgSleep)}</p>
        </div>
        <div class="report-block">
          <h4>Temperatura, Síntomas e Indicaciones</h4>
          <p>${escapeHtml(healthTxt)}\n\n💊 Indicaciones: ${activeMeds.length > 0 ? `\n• ${escapeHtml(medsTxt)}` : escapeHtml(medsTxt)}</p>
        </div>
      `;
    }

    state.lastReportText = [
      `📋 Resumen de Cuidado — ${BABY_PROFILE.name} (${periodTitle})`,
      age ? `Edad: ${age.detailLabel}` : null,
      `🍼 Comidas: ${feedings.length}${avgFeed}`,
      `🧷 Pañales: ${pee} pipí${avgPee} · ${poop} caca${avgPoop}`,
      `😴 Sueño: ${formatSleepDuration(sleepMin)} (${sleepLogs.length} bloques)${avgSleep}`,
      `🌡️ Salud:\n${healthTxt}`,
      `💊 Indicaciones: ${activeMeds.length > 0 ? activeMeds.join(', ') : 'Ninguna'}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  function openPediatricReportModal() {
    renderPediatricReport();
    $('pediatric-report-backdrop')?.classList.remove('hidden');
  }

  function closePediatricReportModal() {
    $('pediatric-report-backdrop')?.classList.add('hidden');
  }

  function renderSharedNotes() {
    renderSuppliesShoppingList();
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
    const nowMs = Date.now();
    const todayKey = getDateKey(new Date(nowMs));
    const window6hMs = 6 * 3600 * 1000;

    const items = [];
    for (const sched of state.data?.schedules || []) {
      for (const dose of sched.doses || []) {
        const schedMs = new Date(dose.scheduledISO).getTime();
        const isToday = getDateKey(dose.scheduledISO) === todayKey;
        const isPendingOverdueWithin6h =
          dose.status === 'pending' && schedMs < nowMs && nowMs - schedMs <= window6hMs;
        const isPendingUpcomingWithin6h =
          dose.status === 'pending' && schedMs >= nowMs && schedMs - nowMs <= window6hMs;
        const isStalePending =
          dose.status === 'pending' && schedMs < nowMs && nowMs - schedMs > window6hMs;

        if ((isToday && !isStalePending) || isPendingOverdueWithin6h || isPendingUpcomingWithin6h) {
          items.push({ sched, dose });
        }
      }
    }
    items.sort(
      (a, b) => new Date(a.dose.scheduledISO).getTime() - new Date(b.dose.scheduledISO).getTime()
    );

    if (items.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          Sin indicaciones programadas para hoy. Agrega una en la pestaña Indicaciones.
        </div>
      `;
      return;
    }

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
      const sideText =
        log.breastSide === 'left'
          ? ' · Pecho izq.'
          : log.breastSide === 'right'
          ? ' · Pecho der.'
          : log.breastSide === 'both'
          ? ' · Ambos pechos'
          : '';
      const amtAlreadyHasSide = log.amount && /izq|der|pecho/i.test(log.amount);
      title = `${label}${log.amount ? ` · ${escapeHtml(log.amount)}` : ''}${
        sideText && !amtAlreadyHasSide ? sideText : ''
      }`;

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
    } else if (log.type === 'tummy') {
      title = `👶 Boca abajo · ${log.durationMinutes || 5} min`;
    } else if (log.type === 'health') {
      const sev = log.temperatureC != null ? tempSeverity(log.temperatureC) : null;
      const tempHtml =
        log.temperatureC != null
          ? `🌡️ ${log.temperatureC.toFixed(1)} °C <span class="temp-badge ${sev.cls}">${sev.label}</span>`
          : '🩺 Registro de salud';
      title = tempHtml;
      if (Array.isArray(log.symptoms) && log.symptoms.length > 0) {
        extraMeta = ` · ${escapeHtml(log.symptoms.join(', '))}`;
      }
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
      breastSide:
        editLog?.breastSide ||
        (state.data?.settings?.lastBreastSide === 'left'
          ? 'right'
          : state.data?.settings?.lastBreastSide === 'right'
          ? 'left'
          : ''),
      healthSymptoms: Array.isArray(editLog?.symptoms) ? editLog.symptoms.slice() : [],
      tummyMinutes: editLog?.durationMinutes || 10,
      mediaCategory: options.mediaCategory || 'recuerdo',
      selectedMediaItems: [],
    };

    const submitBtn = $('submit-log-modal');
    if (submitBtn) submitBtn.textContent = kind === 'media' || kind === 'photo' ? 'Subir' : 'Guardar';

    const titleEl = $('log-modal-title');
    const bodyEl = $('log-modal-body');

    if (kind === 'feeding') {
      const activeF = getActiveFormula();
      const yieldHint = activeF ? `1 scoop (${activeF.scoopYieldMl} ml)` : '1 scoop (60 ml)';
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

        <div id="formula-guide-wrap" class="${state.modalContext.subType === 'formula' ? '' : 'hidden'}">
          ${buildFormulaGuideHtml(null, true)}
        </div>

        <div id="breast-side-wrap" class="field ${state.modalContext.subType === 'pecho' ? '' : 'hidden'}">
          <label>Lado del pecho</label>
          <div class="chip-group" id="modal-breast-side-chips">
            <button type="button" class="chip ${state.modalContext.breastSide === 'left' ? 'selected' : ''}" data-breast-side="left">Izquierdo</button>
            <button type="button" class="chip ${state.modalContext.breastSide === 'right' ? 'selected' : ''}" data-breast-side="right">Derecho</button>
            <button type="button" class="chip ${state.modalContext.breastSide === 'both' ? 'selected' : ''}" data-breast-side="both">Ambos</button>
          </div>
        </div>

        <div class="field">
          <label for="modal-amount">Cantidad o duración (opcional)</label>
          <input id="modal-amount" class="input" type="text" value="${escapeHtml(editLog?.amount || '')}" placeholder="Ej. ${escapeHtml(yieldHint)}, 15 min" />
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
    } else if (kind === 'health') {
      titleEl.textContent = isEdit ? '🌡️ Editar temperatura / salud' : '🌡️ Registrar temperatura o síntoma';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="modal-temp-c">Temperatura en °C (opcional)</label>
          <input id="modal-temp-c" class="input num" type="number" step="0.1" min="34" max="42" value="${
            editLog?.temperatureC != null ? editLog.temperatureC : ''
          }" placeholder="Ej. 36.8" />
          <div class="chip-group" id="modal-temp-presets" style="margin-top:8px;">
            ${['36.5', '37.0', '37.5', '38.0', '38.5']
              .map((t) => `<button type="button" class="chip" data-temp-preset="${t}">${t} °C</button>`)
              .join('')}
          </div>
        </div>

        <div class="field">
          <label>Síntomas observados (puedes marcar varios)</label>
          <div class="chip-group" id="modal-health-symptoms">
            ${HEALTH_SYMPTOM_OPTIONS.map(
              (sym) =>
                `<button type="button" class="chip ${
                  state.modalContext.healthSymptoms.includes(sym) ? 'selected' : ''
                }" data-symptom-opt="${escapeHtml(sym)}">${escapeHtml(sym)}</button>`
            ).join('')}
          </div>
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="field">
          <label for="modal-note">Observación o indicación médica (opcional)</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(editLog?.note || '')}" placeholder="Ej. Se tomó axilar, luego bajó con pañito" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'growth') {
      titleEl.textContent = '📏 Registrar peso y talla';
      bodyEl.innerHTML = `
        <div class="field-row">
          <div class="field">
            <label for="modal-growth-weight">Peso (kg)</label>
            <input id="modal-growth-weight" class="input num" type="number" step="0.01" min="0.5" max="30" placeholder="Ej. 4.35" />
          </div>
          <div class="field">
            <label for="modal-growth-height">Talla (cm)</label>
            <input id="modal-growth-height" class="input num" type="number" step="0.1" min="25" max="130" placeholder="Ej. 54.5" />
          </div>
        </div>
        <div class="field">
          <label for="modal-growth-head">Perímetro cefálico (cm, opcional)</label>
          <input id="modal-growth-head" class="input num" type="number" step="0.1" min="20" max="65" placeholder="Ej. 37.2" />
        </div>
        ${timeFieldHtml(nowParts.date, nowParts.time, 'Fecha del control')}
        <div class="field">
          <label for="modal-note">Nota del control (opcional)</label>
          <input id="modal-note" class="input" type="text" placeholder="Ej. Control sano mes 1, todo excelente" />
        </div>
      `;
    } else if (kind === 'tummy') {
      titleEl.textContent = isEdit ? '👶 Editar boca abajo' : '👶 Tiempo boca abajo (Tummy time)';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="modal-tummy-mins">Duración (minutos)</label>
          <input id="modal-tummy-mins" class="input num" type="number" min="1" max="120" value="${state.modalContext.tummyMinutes}" required />
          <div class="chip-group" id="modal-tummy-presets" style="margin-top:8px;">
            ${[3, 5, 10, 15, 20]
              .map(
                (m) =>
                  `<button type="button" class="chip ${
                    state.modalContext.tummyMinutes === m ? 'selected' : ''
                  }" data-tummy-mins="${m}">${m} min</button>`
              )
              .join('')}
          </div>
        </div>
        ${timeFieldHtml(nowParts.date, nowParts.time)}
        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(editLog?.note || '')}" placeholder="Ej. Levantó muy bien la cabecita" />
        </div>
        ${mediaPickerHtml(false)}
      `;
    } else if (kind === 'supply-diaper') {
      const sup = getSuppliesState();
      const item = options.supplyId ? sup.diapers.find((d) => d.id === options.supplyId) : null;
      state.modalContext.supplyId = item ? item.id : null;
      titleEl.textContent = item ? '🧷 Editar pañales' : '🧷 Agregar pañales (marca y talla)';
      bodyEl.innerHTML = `
        <div class="field-row">
          <div class="field">
            <label for="sup-diapers-brand">Marca</label>
            <input id="sup-diapers-brand" class="input" type="text" value="${escapeHtml(item?.brand || '')}" placeholder="Ej. Pampers, Huggies, Emubaby..." required />
          </div>
          <div class="field">
            <label for="sup-diapers-size">Talla</label>
            <input id="sup-diapers-size" class="input" type="text" value="${escapeHtml(item?.size || 'RN')}" placeholder="RN, P, M, G, XG..." required />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-diapers-open">Abierto (unidades)</label>
            <input id="sup-diapers-open" class="input num" type="number" min="0" max="500" value="${item ? item.openCount : 0}" required />
          </div>
          <div class="field">
            <label for="sup-diapers-closed">Cerrados (paquetes)</label>
            <input id="sup-diapers-closed" class="input num" type="number" min="0" max="100" value="${item ? item.closedPacks : 1}" required />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-diapers-pack">Unid. por paquete cerrado</label>
            <input id="sup-diapers-pack" class="input num" type="number" min="1" max="200" value="${item ? item.packSize : 40}" required />
          </div>
          <div class="field">
            <label for="sup-diapers-low">Avisar si abierto ≤</label>
            <input id="sup-diapers-low" class="input num" type="number" min="1" max="100" value="${item ? item.lowThreshold : 15}" required />
          </div>
        </div>
      `;
    } else if (kind === 'supply-wipes') {
      const sup = getSuppliesState();
      const item = options.supplyId ? sup.wipes.find((w) => w.id === options.supplyId) : null;
      state.modalContext.supplyId = item ? item.id : null;
      titleEl.textContent = item ? '🧻 Editar toallas húmedas' : '🧻 Agregar toallas húmedas';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="sup-wipes-brand">Marca</label>
          <input id="sup-wipes-brand" class="input" type="text" value="${escapeHtml(item?.brand || '')}" placeholder="Ej. WaterWipes, Huggies, Emubaby..." required />
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-wipes-open">Abierto (unidades)</label>
            <input id="sup-wipes-open" class="input num" type="number" min="0" max="500" value="${item ? item.openCount : 0}" required />
          </div>
          <div class="field">
            <label for="sup-wipes-closed">Cerrados (paquetes)</label>
            <input id="sup-wipes-closed" class="input num" type="number" min="0" max="100" value="${item ? item.closedPacks : 1}" required />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-wipes-pack">Unid. por paquete cerrado</label>
            <input id="sup-wipes-pack" class="input num" type="number" min="1" max="300" value="${item ? item.packSize : 60}" required />
          </div>
          <div class="field">
            <label for="sup-wipes-low">Avisar si abierto ≤</label>
            <input id="sup-wipes-low" class="input num" type="number" min="1" max="150" value="${item ? item.lowThreshold : 20}" required />
          </div>
        </div>
      `;
    } else if (kind === 'supply-formula') {
      const sup = getSuppliesState();
      const item = options.supplyId ? sup.formulas.find((f) => f.id === options.supplyId) : null;
      state.modalContext.supplyId = item ? item.id : null;
      titleEl.textContent = item ? '🍼 Editar fórmula' : '🍼 Agregar fórmula (gramos y scoops)';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="sup-formula-brand">Marca / Fórmula</label>
          <input id="sup-formula-brand" class="input" type="text" value="${escapeHtml(item?.brand || '')}" placeholder="Ej. SIMILAC 1, NAN Pro..." required />
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-formula-open-gr">Tarro abierto (gramos)</label>
            <input id="sup-formula-open-gr" class="input num" type="number" step="0.1" min="0" max="5000" value="${item ? item.openRemainingGr : 400}" required />
          </div>
          <div class="field">
            <label for="sup-formula-closed">Tarros cerrados</label>
            <input id="sup-formula-closed" class="input num" type="number" min="0" max="50" value="${item ? item.closedCans : 0}" required />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-formula-can-gr">Gramos por tarro (g)</label>
            <input id="sup-formula-can-gr" class="input num" type="number" step="1" min="50" max="5000" value="${item ? item.canGrams : 400}" required />
          </div>
          <div class="field">
            <label for="sup-formula-low-gr">Avisar si abierto ≤ (g)</label>
            <input id="sup-formula-low-gr" class="input num" type="number" step="1" min="10" max="2000" value="${item ? item.lowThresholdGr : 100}" required />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="sup-formula-scoop-gr">Gramos por 1 scoop (g)</label>
            <input id="sup-formula-scoop-gr" class="input num" type="number" step="0.1" min="0.5" max="50" value="${item ? item.scoopGrams : 8.8}" required />
          </div>
          <div class="field">
            <label for="sup-formula-yield-ml">1 scoop rinde (ml)</label>
            <input id="sup-formula-yield-ml" class="input num" type="number" min="10" max="250" value="${item ? item.scoopYieldMl : 60}" required />
          </div>
        </div>
        <div class="field">
          <label for="sup-formula-instructions">Instrucciones de uso y preparación (se vincula al dar fórmula)</label>
          <textarea id="sup-formula-instructions" class="input" style="min-height:86px;" placeholder="Ej. 1 scoop raso (8.8 g) en 60 ml de agua hervida tibia (40 °C). Agitar bien y probar temperatura.">${escapeHtml(
            item?.instructions || ''
          )}</textarea>
        </div>
      `;
    } else if (kind === 'edit-baby-card') {
      const c = state.data?.settings?.babyCard || {};
      titleEl.textContent = '🪪 Editar datos básicos';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="bc-full-name">Nombre completo del bebé</label>
          <input id="bc-full-name" class="input" type="text" value="${escapeHtml(c.fullName || '')}" required />
        </div>
        <div class="field-row">
          <div class="field">
            <label for="bc-rut">RUT bebé</label>
            <input id="bc-rut" class="input num" type="text" value="${escapeHtml(c.rut || '')}" />
          </div>
          <div class="field">
            <label for="bc-blood">Grupo sanguíneo</label>
            <input id="bc-blood" class="input" type="text" value="${escapeHtml(c.bloodType || '')}" />
          </div>
        </div>
        <hr style="border:none; border-top:1px solid var(--border-hairline); margin:10px 0;" />
        <div class="field">
          <label for="bc-health-center">Centro de Salud (CESFAM)</label>
          <input id="bc-health-center" class="input" type="text" value="${escapeHtml(c.healthCenter || '')}" />
        </div>
        <div class="field-row">
          <div class="field">
            <label for="bc-sector">Sector</label>
            <input id="bc-sector" class="input" type="text" value="${escapeHtml(c.sector || '')}" />
          </div>
          <div class="field">
            <label for="bc-folder">Carpeta</label>
            <input id="bc-folder" class="input num" type="text" value="${escapeHtml(c.folderNumber || '')}" />
          </div>
        </div>
        <hr style="border:none; border-top:1px solid var(--border-hairline); margin:10px 0;" />
        <div class="field-row">
          <div class="field">
            <label for="bc-birth-date">Fecha nacimiento</label>
            <input id="bc-birth-date" class="input num" type="text" value="${escapeHtml(c.birthDate || '')}" placeholder="22-12-2026" />
          </div>
          <div class="field">
            <label for="bc-birth-time">Hora nacimiento</label>
            <input id="bc-birth-time" class="input num" type="text" value="${escapeHtml(c.birthTime || '')}" placeholder="13:49" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="bc-birth-weight">Peso al nacer (kg)</label>
            <input id="bc-birth-weight" class="input num" type="text" value="${escapeHtml(c.birthWeightKg || '')}" placeholder="3.775" />
          </div>
          <div class="field">
            <label for="bc-birth-height">Talla al nacer (cm)</label>
            <input id="bc-birth-height" class="input num" type="text" value="${escapeHtml(c.birthHeightCm || '')}" placeholder="52" />
          </div>
        </div>
        <div class="field">
          <label for="bc-hospital">Hospital de nacimiento</label>
          <input id="bc-hospital" class="input" type="text" value="${escapeHtml(c.hospital || '')}" />
        </div>
        <hr style="border:none; border-top:1px solid var(--border-hairline); margin:10px 0;" />
        <div class="field">
          <label for="bc-father-name">Nombre Papá</label>
          <input id="bc-father-name" class="input" type="text" value="${escapeHtml(c.fatherName || '')}" />
        </div>
        <div class="field">
          <label for="bc-father-rut">RUT Papá</label>
          <input id="bc-father-rut" class="input num" type="text" value="${escapeHtml(c.fatherRut || '')}" />
        </div>
        <div class="field">
          <label for="bc-mother-name">Nombre Mamá</label>
          <input id="bc-mother-name" class="input" type="text" value="${escapeHtml(c.motherName || '')}" />
        </div>
        <div class="field">
          <label for="bc-mother-rut">RUT Mamá</label>
          <input id="bc-mother-rut" class="input num" type="text" value="${escapeHtml(c.motherRut || '')}" />
        </div>
      `;
    } else if (kind === 'vaccine-edit') {
      const vac = (state.data?.vaccines || []).find((v) => v.id === options.vaccineId);
      if (!vac) return;
      state.modalContext.vaccineId = vac.id;
      state.modalContext.vacApplied = Boolean(vac.applied);
      const isCustom = !vac.key;
      titleEl.textContent = `💉 ${vac.name} (${vac.doseLabel})`;
      bodyEl.innerHTML = `
        <p style="margin:0 0 12px; font-size:0.83rem; color:var(--text-secondary);">
          <strong>${escapeHtml(vac.ageLabel)}</strong>${vac.protects ? ` · Protege: ${escapeHtml(vac.protects)}` : ''}
        </p>
        <div class="field">
          <label>Estado de la vacuna</label>
          <div class="chip-group" id="modal-vac-state-chips">
            <button type="button" class="chip ${vac.applied ? 'selected' : ''}" data-vac-applied="yes">✓ Aplicada</button>
            <button type="button" class="chip ${!vac.applied ? 'selected' : ''}" data-vac-applied="no">Pendiente</button>
          </div>
        </div>
        <div id="modal-vac-applied-fields" class="${vac.applied ? '' : 'hidden'}">
          <div class="field-row">
            <div class="field">
              <label for="modal-vac-date">Fecha de vacunación</label>
              <input id="modal-vac-date" class="input num" type="date" value="${vac.appliedDate || getDateKey(new Date())}" />
            </div>
            <div class="field">
              <label for="modal-vac-lot">N° de Lote</label>
              <input id="modal-vac-lot" class="input" type="text" value="${escapeHtml(vac.lotNumber || '')}" placeholder="Ej. AHBVD238AD" />
            </div>
          </div>
        </div>
        <div class="field">
          <label for="modal-vac-note">CESFAM / Nota o reacción (opcional)</label>
          <input id="modal-vac-note" class="input" type="text" value="${escapeHtml(vac.note || '')}" placeholder="Ej. CESFAM, sin fiebre" />
        </div>
        ${
          isCustom
            ? `<div style="margin-top:8px;">
                 <button type="button" class="btn btn-danger-soft btn-xs" data-delete-custom-vaccine="${vac.id}">Eliminar vacuna extra</button>
               </div>`
            : ''
        }
      `;
    } else if (kind === 'vaccine-add') {
      state.modalContext.vacApplied = true;
      titleEl.textContent = '💉 Agregar vacuna (Influenza u otra)';
      bodyEl.innerHTML = `
        <div class="field">
          <label for="modal-vac-name">Nombre de la vacuna</label>
          <input id="modal-vac-name" class="input" type="text" placeholder="Ej. INFLUENZA, ROTAVIRUS..." required />
        </div>
        <div class="field-row">
          <div class="field">
            <label for="modal-vac-dose">Dosis</label>
            <input id="modal-vac-dose" class="input" type="text" value="1ª dosis" placeholder="1ª dosis, 2ª dosis..." required />
          </div>
          <div class="field">
            <label for="modal-vac-age-m">Edad (meses)</label>
            <input id="modal-vac-age-m" class="input num" type="number" min="0" max="180" value="6" />
          </div>
        </div>
        <div class="field">
          <label for="modal-vac-protects">Protege contra (opcional)</label>
          <input id="modal-vac-protects" class="input" type="text" placeholder="Ej. Influenza estacional" />
        </div>
        <div class="field">
          <label>Estado</label>
          <div class="chip-group" id="modal-vac-state-chips">
            <button type="button" class="chip selected" data-vac-applied="yes">✓ Ya aplicada</button>
            <button type="button" class="chip" data-vac-applied="no">Pendiente</button>
          </div>
        </div>
        <div id="modal-vac-applied-fields">
          <div class="field-row">
            <div class="field">
              <label for="modal-vac-date">Fecha aplicada</label>
              <input id="modal-vac-date" class="input num" type="date" value="${getDateKey(new Date())}" />
            </div>
            <div class="field">
              <label for="modal-vac-lot">N° de Lote</label>
              <input id="modal-vac-lot" class="input" type="text" placeholder="Ej. LOTE1234" />
            </div>
          </div>
        </div>
        <div class="field">
          <label for="modal-vac-note">Nota opcional</label>
          <input id="modal-vac-note" class="input" type="text" placeholder="Ej. Campaña invierno" />
        </div>
      `;
    } else if (kind === 'tooth') {
      const tooth = (state.data?.teeth || []).find((t) => t.id === options.toothId);
      if (!tooth) return;
      state.modalContext.toothId = tooth.id;
      state.modalContext.toothErupted = Boolean(tooth.erupted);
      titleEl.textContent = `🦷 ${tooth.name}`;
      bodyEl.innerHTML = `
        <p style="margin:0 0 12px; font-size:0.84rem; color:var(--text-secondary);">
          Edad habitual de erupción: <strong>${escapeHtml(tooth.typicalAge)}</strong>
        </p>
        <div class="field">
          <label>Estado del dientecito</label>
          <div class="chip-group" id="modal-tooth-state-chips">
            <button type="button" class="chip ${tooth.erupted ? 'selected' : ''}" data-tooth-erupted="yes">✓ Ya salió</button>
            <button type="button" class="chip ${!tooth.erupted ? 'selected' : ''}" data-tooth-erupted="no">Aún no sale</button>
          </div>
        </div>
        <div id="modal-tooth-date-wrap" class="field ${tooth.erupted ? '' : 'hidden'}">
          <label for="modal-tooth-date">Fecha en que salió</label>
          <input id="modal-tooth-date" class="input num" type="date" value="${tooth.eruptedAt || getDateKey(new Date())}" />
        </div>
        <div class="field">
          <label for="modal-tooth-note">Síntoma o recuerdo (opcional)</label>
          <input id="modal-tooth-note" class="input" type="text" value="${escapeHtml(tooth.note || '')}" placeholder="Ej. Mucho babeo, mordía todo" />
          <div class="chip-group" style="margin-top:8px;">
            ${['Babeo', 'Encía inflamada', 'Mordisquea todo', 'Inquieto']
              .map((s) => `<button type="button" class="chip chip-sm" data-tooth-sym="${escapeHtml(s)}">${escapeHtml(s)}</button>`)
              .join('')}
          </div>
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

      if (ctx.kind === 'supply-diaper' || ctx.kind === 'supply-wipes' || ctx.kind === 'supply-formula') {
        const sup = JSON.parse(JSON.stringify(getSuppliesState()));
        if (ctx.kind === 'supply-diaper') {
          const entry = {
            id: ctx.supplyId || uid('dip'),
            brand: ($('sup-diapers-brand')?.value || '').trim(),
            size: ($('sup-diapers-size')?.value || 'RN').trim() || 'RN',
            openCount: Math.max(0, Math.round(Number($('sup-diapers-open')?.value || 0))),
            closedPacks: Math.max(0, Math.round(Number($('sup-diapers-closed')?.value || 0))),
            packSize: Math.max(1, Math.round(Number($('sup-diapers-pack')?.value || 40))),
            lowThreshold: Math.max(1, Math.round(Number($('sup-diapers-low')?.value || 15))),
          };
          const idx = sup.diapers.findIndex((d) => d.id === entry.id);
          if (idx >= 0) sup.diapers[idx] = entry;
          else sup.diapers.push(entry);
        } else if (ctx.kind === 'supply-wipes') {
          const entry = {
            id: ctx.supplyId || uid('wip'),
            brand: ($('sup-wipes-brand')?.value || '').trim(),
            openCount: Math.max(0, Math.round(Number($('sup-wipes-open')?.value || 0))),
            closedPacks: Math.max(0, Math.round(Number($('sup-wipes-closed')?.value || 0))),
            packSize: Math.max(1, Math.round(Number($('sup-wipes-pack')?.value || 60))),
            lowThreshold: Math.max(1, Math.round(Number($('sup-wipes-low')?.value || 20))),
          };
          const idx = sup.wipes.findIndex((w) => w.id === entry.id);
          if (idx >= 0) sup.wipes[idx] = entry;
          else sup.wipes.push(entry);
        } else if (ctx.kind === 'supply-formula') {
          const existing = ctx.supplyId ? sup.formulas.find((f) => f.id === ctx.supplyId) : null;
          const entry = {
            id: ctx.supplyId || uid('frm'),
            brand: ($('sup-formula-brand')?.value || '').trim() || 'Fórmula',
            openRemainingGr: Math.max(0, Math.round(Number($('sup-formula-open-gr')?.value || 0) * 10) / 10),
            closedCans: Math.max(0, Math.round(Number($('sup-formula-closed')?.value || 0))),
            canGrams: Math.max(50, Math.round(Number($('sup-formula-can-gr')?.value || 400))),
            scoopGrams: Math.max(0.5, Math.round(Number($('sup-formula-scoop-gr')?.value || 8.8) * 10) / 10),
            scoopYieldMl: Math.max(10, Math.round(Number($('sup-formula-yield-ml')?.value || 60))),
            lowThresholdGr: Math.max(10, Math.round(Number($('sup-formula-low-gr')?.value || 100))),
            instructions: ($('sup-formula-instructions')?.value || '').trim(),
            active: existing ? Boolean(existing.active) : sup.formulas.length === 0,
          };
          const idx = sup.formulas.findIndex((f) => f.id === entry.id);
          if (idx >= 0) sup.formulas[idx] = entry;
          else sup.formulas.push(entry);
          if (sup.formulas.length > 0 && !sup.formulas.some((f) => f.active)) {
            sup.formulas[0].active = true;
          }
        }
        await updateSupplies(sup);
        closeLogModal();
        await refreshFromCloud(true);
        showToast(ctx.supplyId ? 'Insumo actualizado' : 'Insumo agregado');
        return;
      }

      if (ctx.kind === 'edit-baby-card') {
        const nextCard = {
          fullName: ($('bc-full-name')?.value || '').trim(),
          rut: ($('bc-rut')?.value || '').trim(),
          bloodType: ($('bc-blood')?.value || '').trim(),
          healthCenter: ($('bc-health-center')?.value || '').trim(),
          sector: ($('bc-sector')?.value || '').trim(),
          folderNumber: ($('bc-folder')?.value || '').trim(),
          birthDate: ($('bc-birth-date')?.value || '').trim(),
          birthTime: ($('bc-birth-time')?.value || '').trim(),
          birthWeightKg: ($('bc-birth-weight')?.value || '').trim(),
          birthHeightCm: ($('bc-birth-height')?.value || '').trim(),
          hospital: ($('bc-hospital')?.value || '').trim(),
          fatherName: ($('bc-father-name')?.value || '').trim(),
          fatherRut: ($('bc-father-rut')?.value || '').trim(),
          motherName: ($('bc-mother-name')?.value || '').trim(),
          motherRut: ($('bc-mother-rut')?.value || '').trim(),
        };
        await updateBabyCard(nextCard);
        closeLogModal();
        await refreshFromCloud(true);
        showToast('Datos básicos actualizados');
        return;
      }

      if (ctx.kind === 'vaccine-edit') {
        const applied = Boolean(ctx.vacApplied);
        const appliedDate = applied ? $('modal-vac-date')?.value || getDateKey(new Date()) : null;
        const lotNumber = $('modal-vac-lot')?.value?.trim() || '';
        const vNote = $('modal-vac-note')?.value?.trim() || '';
        await updateVaccine(ctx.vaccineId, {
          applied,
          appliedDate,
          lotNumber,
          note: vNote,
          caregiverName: state.user.name,
        });
        closeLogModal();
        await refreshFromCloud(true);
        showToast(applied ? '💉 Vacuna registrada como aplicada' : 'Vacuna marcada como pendiente');
        return;
      }

      if (ctx.kind === 'vaccine-add') {
        const name = ($('modal-vac-name')?.value || '').trim();
        if (!name) {
          showToast('Escribe el nombre de la vacuna');
          return;
        }
        const applied = Boolean(ctx.vacApplied);
        const targetMonths = Math.max(0, Math.round(Number($('modal-vac-age-m')?.value || 0)));
        const ageLabel = targetMonths === 0 ? 'RN' : `${targetMonths} meses`;
        await insertVaccine({
          name,
          protects: ($('modal-vac-protects')?.value || '').trim(),
          doseLabel: ($('modal-vac-dose')?.value || '1ª dosis').trim(),
          ageLabel,
          targetMonths,
          applied,
          appliedDate: applied ? $('modal-vac-date')?.value || getDateKey(new Date()) : null,
          lotNumber: ($('modal-vac-lot')?.value || '').trim(),
          note: ($('modal-vac-note')?.value || '').trim(),
          caregiverName: state.user.name,
        });
        closeLogModal();
        await refreshFromCloud(true);
        showToast('💉 Vacuna agregada al calendario');
        return;
      }

      if (ctx.kind === 'tooth') {
        const erupted = Boolean(ctx.toothErupted);
        const eruptedAt = erupted ? $('modal-tooth-date')?.value || getDateKey(new Date()) : null;
        const tNote = $('modal-tooth-note')?.value?.trim() || '';
        await updateTooth(ctx.toothId, {
          erupted,
          eruptedAt,
          note: tNote,
          caregiverName: state.user.name,
        });
        closeLogModal();
        await refreshFromCloud(true);
        showToast(erupted ? '🦷 ¡Dientecito registrado!' : 'Dientecito actualizado');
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
      const createEntry = async (entry, owner) => {
        if (mediaItems.length || !CB.outbox.supports(entry.type)) return insertLog(entry, owner);
        const id = crypto.randomUUID();
        if (navigator.onLine) {
          try { return await insertLog(entry, owner, id); }
          catch (err) { if (!err.network) throw err; }
        }
        await CB.outbox.enqueue(entry, owner, id);
        throw Object.assign(new Error('Guardado en este dispositivo. Pendiente de sincronizar.'), { queued: true });
      };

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
        const breastSide = ctx.subType === 'pecho' && ctx.breastSide ? ctx.breastSide : null;
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            subType: ctx.subType,
            breastSide,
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
              breastSide,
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
          if (ctx.subType === 'formula') {
            await consumeSupply('formula', { amountText: amount });
          }
        }
        if (breastSide === 'left' || breastSide === 'right') {
          await updateBabyProfileAndTimers({ lastBreastSide: breastSide }).catch(() => {});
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
        await refreshFromCloud(true, ['care_logs', 'elian_settings']);
        const createdIdForUndo = !ctx.editLogId && mediaItems.length === 0 ? targetId : null;
        showToast(
          ctx.editLogId
            ? 'Alimentación actualizada'
            : mediaItems.length > 0
            ? `Alimentación y ${mediaItems.length} archivo(s) guardados`
            : 'Alimentación registrada',
          createdIdForUndo
            ? {
                actionLabel: 'Deshacer',
                onAction: async () => {
                  await deleteLog(createdIdForUndo);
                  await refreshFromCloud(true, ['care_logs']);
                  showToast('Registro deshecho');
                },
              }
            : undefined
        );
      } else if (ctx.kind === 'health') {
        const rawTemp = $('modal-temp-c')?.value;
        const tempVal = rawTemp !== '' && rawTemp != null ? Number(rawTemp) : null;
        const symptoms = Array.isArray(ctx.healthSymptoms) ? ctx.healthSymptoms : [];
        if (tempVal == null && symptoms.length === 0 && !note) {
          showToast('Ingresa una temperatura, síntoma o nota');
          return;
        }
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            temperatureC: tempVal,
            symptoms,
            timestamp,
            note,
          });
        } else {
          const created = await createEntry(
            {
              type: 'health',
              temperatureC: tempVal,
              symptoms,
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
            category: 'recuerdo',
            caption: note || (tempVal != null ? `Temperatura ${tempVal.toFixed(1)} °C` : 'Registro de salud'),
            logId: targetId,
            takenAt: timestamp,
          });
        }
        closeLogModal();
        await refreshFromCloud(true);
        showToast(tempVal != null && tempVal >= 38 ? `⚠️ Fiebre registrada (${tempVal.toFixed(1)} °C)` : 'Registro de salud guardado');
      } else if (ctx.kind === 'growth') {
        const weightKg = $('modal-growth-weight')?.value;
        const heightCm = $('modal-growth-height')?.value;
        const headCm = $('modal-growth-head')?.value;
        if (!weightKg && !heightCm && !headCm) {
          showToast('Ingresa al menos peso, talla o perímetro cefálico');
          return;
        }
        await insertGrowthRecord({
          measuredAt: timestamp,
          weightKg,
          heightCm,
          headCm,
          note,
          caregiver: state.user.name,
          userId: state.user.id,
        });
        closeLogModal();
        await refreshFromCloud(true);
        showToast('Medición de crecimiento guardada');
      } else if (ctx.kind === 'tummy') {
        const mins = Math.max(1, Math.round(Number($('modal-tummy-mins')?.value || 5)));
        let targetId = ctx.editLogId;
        if (targetId) {
          await updateLog(targetId, {
            durationMinutes: mins,
            timestamp,
            note,
          });
        } else {
          const created = await createEntry(
            {
              type: 'tummy',
              durationMinutes: mins,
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
            category: 'recuerdo',
            caption: note || `Boca abajo · ${mins} min`,
            logId: targetId,
            takenAt: timestamp,
          });
        }
        closeLogModal();
        await refreshFromCloud(true);
        showToast(`Boca abajo guardado (${mins} min)`);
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
          await consumeSupply('diaper', { poop });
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
          const created = await createEntry(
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
          const created = await createEntry(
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
      if (err.queued) {
        closeLogModal();
        void syncPending(false);
      }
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

    const visual = classifyEventKind({ kind: 'dose', category: sched.category, name: sched.name });
    const isFormula = isFormulaSchedule(sched);
    const f = isFormula ? getActiveFormula() : null;
    const doseScoops = f ? computeScoopsFromAmount(sched.dosage, f) : 0;
    const doseGr = f ? Math.round(doseScoops * (Number(f.scoopGrams) || 11) * 10) / 10 : 0;
    const formulaDoseLine =
      showSchedName && f
        ? `<div class="dose-formula-link" style="margin-top:4px; font-size:0.75rem; color:var(--accent); font-weight:700;">📘 ${escapeHtml(
            f.brand
          )} · ${formatScoopCount(doseScoops)} (${formatGrams(doseGr)} → ${Math.round(
            doseScoops * (Number(f.scoopYieldMl) || 60)
          )} ml)${
            f.instructions ? ` — <span style="font-weight:500; color:var(--text-secondary);">${escapeHtml(f.instructions)}</span>` : ''
          }</div>`
        : '';
    const takeLabel = isFormula && f ? `Tomada (-${formatGrams(doseGr)})` : 'Tomada';

    return `
      <div class="dose-card ev-${visual.key} ${cardClass}">
        <div class="dose-top">
          <div>
            ${showSchedName ? `<span class="ev-badge ev-badge-${visual.key}" style="margin-bottom:4px;">${escapeHtml(visual.label)}</span>` : ''}
            <div class="dose-time num">${formatShortDate(dose.scheduledISO)} · ${formatTime(dose.scheduledISO)}</div>
            <div class="dose-sub">
              ${
                showSchedName
                  ? `<strong>${escapeHtml(sched.name)}</strong>${sched.dosage ? ` (${escapeHtml(sched.dosage)})` : ''} · `
                  : ''
              }Dosis #${dose.index}
            </div>
            ${formulaDoseLine}
          </div>
          ${statusBadge}
        </div>
        <div class="dose-actions">
          ${
            dose.status !== 'taken'
              ? `<button type="button" class="btn btn-success btn-xs" data-dose-status="taken" data-sched-id="${sched.id}" data-dose-id="${dose.id}">${escapeHtml(takeLabel)}</button>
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
    const fixedReminders = state.data?.settings?.fixedReminders || [];

    if (schedules.length === 0 && fixedReminders.length === 0) {
      container.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <strong>Sin indicaciones activas</strong>
            Agrega fórmula, controles médicos o medicamentos en el botón "+ Nueva indicación".
          </div>
        </div>
      `;
      return;
    }

    const nowMs = Date.now();
    const todayKey = getDateKey(new Date(nowMs));
    const tomorrow = new Date(nowMs + 86400000);
    const tomorrowKey = getDateKey(tomorrow);
    const overdueLimitMs = 6 * 3600 * 1000;

    // Clasificar y agrupar por tipo: Fórmula (Azul), Controles/Citas (Ámbar), Medicamentos (Violeta), Crema/Rutinas (Turquesa)
    const formulaScheds = [];
    const controlScheds = [];
    const medScheds = [];

    for (const sched of schedules) {
      const v = classifyEventKind({ kind: 'dose', category: sched.category, name: sched.name });
      if (v.key === 'formula') formulaScheds.push(sched);
      else if (v.key === 'control' || (sched.doses.length === 1 && sched.durationMode !== 'permanent')) {
        controlScheds.push(sched);
      } else {
        medScheds.push(sched);
      }
    }

    const renderRecurringScheduleCard = (sched, visualKey) => {
      const isPermanent = sched.durationMode === 'permanent';
      const visibleDoses = isPermanent
        ? sched.doses.filter((d) => {
            const dk = getDateKey(d.scheduledISO);
            const sMs = new Date(d.scheduledISO).getTime();
            const isOverdue6h = d.status === 'pending' && sMs < nowMs && nowMs - sMs <= overdueLimitMs;
            const isStalePending = d.status === 'pending' && sMs < nowMs && nowMs - sMs > overdueLimitMs;
            return isOverdue6h || ((dk === todayKey || dk === tomorrowKey) && !isStalePending);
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
        : `Cada ${sched.intervalHours} h · Inicio ${formatShortDate(sched.startISO)} ${formatTime(sched.startISO)}`;

      const isFormula = isFormulaSchedule(sched);
      const activeF = isFormula ? getActiveFormula() : null;
      const stockMeta = activeF
        ? ` · Stock abierto: ${formatGrams(activeF.openRemainingGr)} (≈ ${Math.floor(
            Number(activeF.openRemainingGr || 0) / Math.max(0.5, Number(activeF.scoopGrams) || 11)
          )} scoops)`
        : '';

      return `
        <article class="schedule-card ev-${visualKey}">
          <div class="schedule-header">
            <div class="schedule-meta">
              <h3>${escapeHtml(sched.name)}${sched.dosage ? ` · ${escapeHtml(sched.dosage)}` : ''}</h3>
              <p class="num">
                ${modeDesc} · Avisos: ${escapeHtml(formatOffsetsSummary(sched.notifyOffsets))}${escapeHtml(stockMeta)}${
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

          ${isFormula ? buildFormulaGuideHtml(sched.dosage || '1 scoop', false) : ''}

          <div class="doses-list">
            ${(visibleDoses.length > 0 ? visibleDoses : sched.doses.slice(0, 8))
              .map((d) => renderDoseCardHtml(sched, d, nowMs, false))
              .join('')}
          </div>
        </article>
      `;
    };

    const sectionsHtml = [];

    // 1. 🔵 Fórmula y Alimentación recurrente (un solo bloque azul)
    if (formulaScheds.length > 0) {
      sectionsHtml.push(`
        <section class="plan-group-section plan-group-formula">
          <div class="plan-group-header">
            <span class="ev-badge ev-badge-formula">🍼 Fórmula y Tomas (${formulaScheds.length})</span>
            <span class="card-meta">Descuenta gramos automáticamente</span>
          </div>
          ${formulaScheds.map((s) => renderRecurringScheduleCard(s, 'formula')).join('')}
        </section>
      `);
    }

    // 2. 🟠 Controles y Citas Médicas (TODOS agrupados en 1 sola tarjeta para verlos de un vistazo)
    if (controlScheds.length > 0) {
      const flattened = controlScheds
        .map((sched) => {
          const dose = (sched.doses || [])[0] || {
            id: '',
            index: 1,
            scheduledISO: sched.startISO,
            status: 'pending',
            actualISO: null,
          };
          const ms = new Date(dose.scheduledISO).getTime();
          return { sched, dose, ms };
        })
        .sort((a, b) => a.ms - b.ms);

      const upcomingControls = flattened.filter((x) => x.dose.status === 'pending' && x.ms >= nowMs - overdueLimitMs);
      const pastOrDoneControls = flattened.filter((x) => !(x.dose.status === 'pending' && x.ms >= nowMs - overdueLimitMs));

      const renderControlRow = ({ sched, dose, ms }) => {
        const diffMin = Math.round((ms - nowMs) / 60000);
        const dateObj = new Date(ms);
        const datePretty = dateObj.toLocaleDateString('es-CL', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        });
        let badgeHtml = '';
        if (dose.status === 'taken') {
          badgeHtml = `<span class="status-tag done">Listo ✓</span>`;
        } else if (dose.status === 'missed') {
          badgeHtml = `<span class="status-tag overdue">No asistió</span>`;
        } else if (diffMin < 0) {
          badgeHtml = `<span class="status-tag overdue">Hace ${formatDurationEs(diffMin)}</span>`;
        } else {
          badgeHtml = `<span class="ev-badge ev-badge-control num">En ${formatDurationEs(diffMin)}</span>`;
        }

        return `
          <div class="control-event-row ${dose.status === 'taken' ? 'is-done' : ''}">
            <div class="control-date-pill num">
              <span class="control-date-day">${escapeHtml(datePretty)}</span>
              <strong>${formatTime(dose.scheduledISO)}</strong>
            </div>
            <div class="control-event-info">
              <div class="control-event-top">
                <strong>${escapeHtml(sched.name)}</strong>
                ${badgeHtml}
              </div>
              ${
                sched.dosage || sched.notes
                  ? `<div class="control-event-meta">${escapeHtml(
                      [sched.dosage, sched.notes].filter(Boolean).join(' · ')
                    )}</div>`
                  : ''
              }
              <div class="control-event-actions">
                ${
                  dose.id && dose.status !== 'taken'
                    ? `<button type="button" class="btn btn-success btn-xs" data-dose-status="taken" data-sched-id="${sched.id}" data-dose-id="${dose.id}">Marcar listo</button>`
                    : dose.id
                    ? `<button type="button" class="btn btn-ghost btn-xs" data-dose-status="pending" data-sched-id="${sched.id}" data-dose-id="${dose.id}">Pendiente</button>`
                    : ''
                }
                <button type="button" class="btn btn-danger-soft btn-xs" data-delete-schedule="${sched.id}">Eliminar</button>
              </div>
            </div>
          </div>
        `;
      };

      sectionsHtml.push(`
        <section class="plan-group-section plan-group-control">
          <div class="plan-group-header">
            <span class="ev-badge ev-badge-control">🩺 Controles y Citas (${controlScheds.length})</span>
            <span class="card-meta">${upcomingControls.length} próximo(s)</span>
          </div>
          <article class="controls-unified-card ev-control">
            ${
              upcomingControls.length > 0
                ? `<div class="controls-list">${upcomingControls.map(renderControlRow).join('')}</div>`
                : `<div style="font-size:0.82rem; color:var(--text-secondary); padding:4px 0 8px;">Sin controles próximos pendientes.</div>`
            }
            ${
              pastOrDoneControls.length > 0
                ? `<div class="controls-past-divider">Anteriores / Completados (${pastOrDoneControls.length})</div>
                   <div class="controls-list controls-list-past">${pastOrDoneControls.map(renderControlRow).join('')}</div>`
                : ''
            }
          </article>
        </section>
      `);
    }

    // 3. 🟣 Medicamentos y Gotas (solo si existen)
    if (medScheds.length > 0) {
      sectionsHtml.push(`
        <section class="plan-group-section plan-group-med">
          <div class="plan-group-header">
            <span class="ev-badge ev-badge-med">💊 Medicamentos (${medScheds.length})</span>
          </div>
          ${medScheds.map((s) => renderRecurringScheduleCard(s, 'med')).join('')}
        </section>
      `);
    }

    // 4. 🟢 Crema y Recordatorios Diarios agrupados (ej. Cremita en 1 solo bloque con sus 3 horarios)
    if (fixedReminders.length > 0) {
      const groupedRem = new Map();
      for (const r of fixedReminders) {
        const key = String(r.title || 'Recordatorio').trim().toLowerCase();
        if (!groupedRem.has(key)) groupedRem.set(key, { title: r.title, items: [] });
        groupedRem.get(key).items.push(r);
      }

      const remCardsHtml = Array.from(groupedRem.values())
        .map((grp) => {
          const sorted = grp.items.slice().sort((a, b) => a.time.localeCompare(b.time));
          const v = classifyEventKind({ kind: 'reminder', name: grp.title });
          const doneCount = sorted.filter((r) => (r.lastCompletedDate || '') >= todayKey).length;
          return `
            <div class="rem-group-card ev-${v.key}">
              <div class="rem-group-top">
                <div>
                  <strong>${escapeHtml(grp.title)}</strong>
                  <span class="card-meta" style="display:block;">${doneCount} de ${sorted.length} hechos hoy</span>
                </div>
                <span class="ev-badge ev-badge-${v.key}">${escapeHtml(v.label)}</span>
              </div>
              <div class="rem-times-row">
                ${sorted
                  .map((r) => {
                    const isDone = (r.lastCompletedDate || '') >= todayKey;
                    return `
                      <button
                        type="button"
                        class="rem-time-chip num ${isDone ? 'is-done' : ''}"
                        data-alert-action="complete-reminder"
                        data-reminder-id="${r.id}"
                        data-reminder-date="${todayKey}"
                        ${isDone ? 'disabled' : ''}
                        title="${isDone ? 'Completado hoy' : 'Tocar para marcar listo'}"
                      >${escapeHtml(r.time)} ${isDone ? '✓' : '· Marcar'}</button>`;
                  })
                  .join('')}
              </div>
            </div>
          `;
        })
        .join('');

      sectionsHtml.push(`
        <section class="plan-group-section plan-group-cream">
          <div class="plan-group-header">
            <span class="ev-badge ev-badge-cream">🧴 Crema y Rutinas Diarias (${fixedReminders.length})</span>
            <span class="card-meta">Agrupados por nombre</span>
          </div>
          ${remCardsHtml}
        </section>
      `);
    }

    container.innerHTML = sectionsHtml.join('');
  }

  const savingDoses = new Set();
  async function markDoseStatus(scheduleId, doseId, status, customISO = null) {
    const sched = state.data.schedules.find((s) => s.id === scheduleId);
    if (!sched) return;
    const dose = sched.doses.find((d) => d.id === doseId);
    if (!dose) return;

    // Capturar estado previo y tipo ANTES de cualquier await (evita condiciones de carrera con Realtime)
    const prevStatus = dose.status;
    const formulaMatch = isFormulaSchedule(sched);
    const schedName = sched.name;
    const schedDosage = sched.dosage;
    const doseIndex = dose.index;

    const actualISO = status === 'pending' ? null : customISO || new Date().toISOString();
    const caregiver = status === 'pending' ? null : state.user.name;
    if (savingDoses.has(doseId) || (status === prevStatus && !customISO)) return;
    savingDoses.add(doseId);
    try {
      const changeStock = (formulaMatch || dose.inventoryChange) && ((status === 'taken') !== (prevStatus === 'taken'));
      const res = await updateDose(doseId, {
        status, actualISO, caregiver, previous: dose,
        formula: changeStock ? { amountText: schedDosage, refund: prevStatus === 'taken' } : null
      });
      const stockNote = res ? ' · ' + (res.refunded ? '+' : '−') + formatGrams(res.grams) + ' ' + res.brand : '';

      await refreshFromCloud(true);
      if (status === 'taken') showToast(`${schedName} (#${doseIndex}) marcada como tomada${stockNote}`);
      else if (status === 'missed') showToast(`${schedName} (#${doseIndex}) marcada como no tomada${stockNote}`);
      else showToast(`Dosis #${doseIndex} vuelta a pendiente${stockNote}`);
    } catch (err) {
      await refreshFromCloud(true);
      showToast(err.message);
    } finally {
      savingDoses.delete(doseId);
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
    const birthDate = state.data?.settings?.babyBirthDate || null;
    const commentsMap = state.data?.photoCommentsByPhoto || {};

    for (const [dateKey, items] of groups.entries()) {
      const tilesHtml = items
        .map((p) => {
          const catLabel = PHOTO_CATEGORY_LABELS[p.category] || 'Recuerdo';
          const isVideo = p.mediaType === 'video';
          const durLabel = isVideo && p.durationSeconds ? formatVideoDuration(p.durationSeconds) : '';
          const ageBadge = formatBabyAgeAtDate(birthDate, p.takenAt);
          const totalReacts = Object.values(p.reactions || {}).reduce(
            (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
            0
          );
          const totalComments = (commentsMap[p.id] || []).length;
          const socialParts = [];
          if (totalReacts > 0) socialParts.push(`❤️ ${totalReacts}`);
          if (totalComments > 0) socialParts.push(`💬 ${totalComments}`);

          return `
            <button type="button" class="photo-tile ${isVideo ? 'is-video' : ''}" data-open-photo="${p.id}">
              <div class="photo-tile-media">
                ${
                  p.thumbDataUrl
                    ? `<img src="${escapeHtml(p.thumbDataUrl)}" alt="${escapeHtml(p.caption || 'Recuerdo de Elian')}" loading="lazy" />`
                    : `<div class="video-fallback-tile" aria-hidden="true"><span>Video</span></div>`
                }
                ${ageBadge ? `<span class="photo-age-badge">${escapeHtml(ageBadge)}</span>` : ''}
                ${
                  socialParts.length > 0
                    ? `<span class="photo-social-pill num">${escapeHtml(socialParts.join(' · '))}</span>`
                    : ''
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

  const REACTION_EMOJIS = ['❤️', '😍', '🥹', '👏'];

  function renderPhotoViewerSocial(photoId) {
    const item = (state.data?.photos || []).find((p) => p.id === photoId);
    const reactEl = $('photo-viewer-reactions');
    const commentsEl = $('photo-viewer-comments-list');
    if (!item || !reactEl || !commentsEl) return;

    const myName = state.user?.name || 'Cuidador';
    const reactions = item.reactions || {};

    reactEl.innerHTML = REACTION_EMOJIS.map((emoji) => {
      const people = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
      const didReact = people.includes(myName);
      return `
        <button type="button" class="reaction-btn ${didReact ? 'reacted' : ''}" data-react-emoji="${emoji}" title="${escapeHtml(
        people.join(', ')
      )}">
          <span>${emoji}</span>
          ${people.length > 0 ? `<span class="num">${people.length}</span>` : ''}
        </button>
      `;
    }).join('');

    const comments = (state.data?.photoCommentsByPhoto || {})[photoId] || [];
    if (comments.length === 0) {
      commentsEl.innerHTML = `<div style="font-size:0.78rem; color:var(--text-muted); padding:2px 0;">Aún sin comentarios familiares. ¡Deja el primero!</div>`;
    } else {
      commentsEl.innerHTML = comments
        .map(
          (c) => `
          <div class="photo-comment-item">
            <div class="photo-comment-copy">
              <div class="photo-comment-author">${escapeHtml(c.authorName)} · <span class="num" style="font-weight:500; color:var(--text-muted);">${formatShortDate(
            c.createdAt
          )} ${formatTime(c.createdAt)}</span></div>
              <div class="photo-comment-text">${escapeHtml(c.comment)}</div>
            </div>
            <button type="button" class="btn btn-ghost btn-xs" data-delete-comment="${c.id}" aria-label="Eliminar comentario">×</button>
          </div>`
        )
        .join('');
    }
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

    const ageAtPhoto = formatBabyAgeAtDate(state.data?.settings?.babyBirthDate, item.takenAt);
    $('photo-viewer-title').textContent = item.caption || (isVideo ? 'Video de Elian' : catLabel);
    const metaParts = [
      ageAtPhoto ? `Elian: ${ageAtPhoto}` : null,
      isVideo ? 'Video' : catLabel,
      `${formatShortDate(item.takenAt)} ${formatTime(item.takenAt)}`,
      `Por ${item.caregiver}`,
    ].filter(Boolean);
    if (isVideo && item.durationSeconds) metaParts.push(formatVideoDuration(item.durationSeconds));
    if (item.fileSize) metaParts.push(formatFileSizeShort(item.fileSize));
    $('photo-viewer-meta').textContent = metaParts.join(' · ');

    renderPhotoViewerSocial(item.id);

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
    const bdInput = $('baby-birth-date');
    if (bdInput) {
      bdInput.value = state.data.settings.babyBirthDate || '';
    }
    const ageMeta = $('baby-age-detail-meta');
    if (ageMeta) {
      const age = computeBabyAge(state.data.settings.babyBirthDate);
      ageMeta.textContent = age
        ? `Edad actual: ${age.detailLabel}`
        : 'Agrega la fecha de nacimiento para calcular edad y ventana de sueño';
    }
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
    const grouped = new Map();
    for (const r of list) {
      const key = String(r.title || 'Recordatorio').trim().toLowerCase();
      if (!grouped.has(key)) grouped.set(key, { title: r.title, items: [] });
      grouped.get(key).items.push(r);
    }

    container.innerHTML = Array.from(grouped.values())
      .map((grp) => {
        const sorted = grp.items.slice().sort((a, b) => a.time.localeCompare(b.time));
        const v = classifyEventKind({ kind: 'reminder', name: grp.title });
        return `
          <div class="rem-group-card ev-${v.key}">
            <div class="rem-group-top">
              <strong>${escapeHtml(grp.title)}</strong>
              <span class="ev-badge ev-badge-${v.key}">${escapeHtml(v.label)}</span>
            </div>
            <div class="rem-slots-list">
              ${sorted
                .map((r) => {
                  const isDone = (r.lastCompletedDate || '') >= todayKey;
                  return `
                    <div class="rem-slot-row">
                      <div>
                        <strong class="num">${escapeHtml(r.time)}</strong>
                        <span class="card-meta"> · ${isDone ? 'Hecho hoy ✓' : 'Pendiente'} · ${escapeHtml(
                    formatOffsetsSummary(r.notifyOffsets || [60, 30, 0])
                  )}</span>
                      </div>
                      <button type="button" class="btn btn-danger-soft btn-xs" data-delete-reminder="${r.id}">Eliminar</button>
                    </div>`;
                })
                .join('')}
            </div>
          </div>
        `;
      })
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

    // Cronómetros en vivo compartidos
    $('btn-timer-sleep')?.addEventListener('click', () => startLiveTimer('sleep'));
    $('btn-timer-feed-left')?.addEventListener('click', () => startLiveTimer('feeding', { side: 'left' }));
    $('btn-timer-feed-right')?.addEventListener('click', () => startLiveTimer('feeding', { side: 'right' }));

    // Botones de barra superior (Ajustes) y volver
    $('btn-open-settings')?.addEventListener('click', () => {
      switchTab(state.activeTab === 'settings' ? 'dashboard' : 'settings');
    });
    $('btn-settings-back')?.addEventListener('click', () => switchTab('dashboard'));

    // Subvistas de Control Elian + Simulador de crecimiento 3D + accesos rápidos
    document.querySelectorAll('[data-control-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchControlView(btn.dataset.controlView));
    });
    refreshStudio = CB.dashboard.studio({
      data: () => state.data,

      add: () => openLogModal('growth'),
      simulate: days => { state.baby3dSimulatedDays = days; renderControlElian(); }
    });
    let stageFrame;
    $('baby3d-age-slider')?.addEventListener('input', (e) => {
      state.baby3dSimulatedDays = Number(e.target.value);
      cancelAnimationFrame(stageFrame);
      stageFrame = requestAnimationFrame(renderControlElian);

    });
    $('btn-baby3d-reset-age')?.addEventListener('click', () => {
      state.baby3dSimulatedDays = null;
      renderControlElian();
    });
    ['ctrl-pill-weight', 'ctrl-pill-height', 'ctrl-pill-head'].forEach((id) => {
      $(id)?.addEventListener('click', () => openLogModal('growth'));
    });
    $('ctrl-pill-temp')?.addEventListener('click', () => openLogModal('health'));

    // Reproductor de Ruido Blanco / Sonidos Relajantes
    $('wn-sound-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-wn-sound]');
      if (!chip) return;
      const sound = chip.dataset.wnSound;
      const cur = CB.whitenoise.getState().activeSound;
      if (cur === sound) {
        CB.whitenoise.stop();
        renderWhiteNoiseState();
        return;
      }
      const vol = Number($('wn-volume')?.value || 45) / 100;
      const mins = Number($('wn-timer-mins')?.value || 30);
      try {
        CB.whitenoise.start(sound, vol, mins, () => renderWhiteNoiseState());
        renderWhiteNoiseState();
      } catch (err) {
        showToast(err.message);
      }
    });
    $('wn-volume')?.addEventListener('input', (e) => {
      CB.whitenoise.setVolume(Number(e.target.value) / 100);
    });
    $('wn-timer-mins')?.addEventListener('change', () => {
      const cur = CB.whitenoise.getState().activeSound;
      if (!cur) return;
      const vol = Number($('wn-volume')?.value || 45) / 100;
      const mins = Number($('wn-timer-mins')?.value || 30);
      CB.whitenoise.start(cur, vol, mins, () => renderWhiteNoiseState());
      renderWhiteNoiseState();
    });
    $('btn-wn-stop')?.addEventListener('click', () => {
      CB.whitenoise.stop();
      renderWhiteNoiseState();
    });

    // Botones rápidos de Salud, Crecimiento, Curvas OMS y Vacunas dentro de Control Elian
    $('btn-add-growth')?.addEventListener('click', () => openLogModal('growth'));
    $('btn-add-health-log')?.addEventListener('click', () => openLogModal('health'));
    $('btn-add-vaccine')?.addEventListener('click', () => openLogModal('vaccine-add'));

    $('who-zoom-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-who-zoom]');
      if (!chip) return;
      state.whoZoomMonths = Number(chip.dataset.whoZoom) === 24 ? 24 : 6;
      renderGrowthWhoCharts();
    });

    $('who-sex-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-who-sex]');
      if (!chip) return;
      state.whoSex = chip.dataset.whoSex === 'girl' ? 'girl' : 'boy';
      renderGrowthWhoCharts();
    });

    $('vaccines-filter-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-vac-filter]');
      if (!chip) return;
      state.vaccineFilter = chip.dataset.vacFilter || 'all';
      renderVaccinesBoard();
    });

    // Perfil del bebé (fecha de nacimiento)
    $('baby-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const dateVal = $('baby-birth-date')?.value || null;
      try {
        await updateBabyProfileAndTimers({ babyBirthDate: dateVal });
        await refreshFromCloud(true);
        showToast(dateVal ? 'Fecha de nacimiento guardada' : 'Fecha limpiada');
      } catch (err) {
        showToast(err.message);
      }
    });

    // Reporte rápido para el Pediatra
    $('btn-pediatric-report')?.addEventListener('click', openPediatricReportModal);
    $('close-pediatric-report')?.addEventListener('click', closePediatricReportModal);
    $('btn-close-report-bottom')?.addEventListener('click', closePediatricReportModal);
    $('pediatric-report-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'pediatric-report-backdrop') closePediatricReportModal();
    });
    document.querySelectorAll('[data-report-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.reportDays = Number(btn.dataset.reportDays) === 7 ? 7 : 1;
        renderPediatricReport();
      });
    });
    $('btn-print-pediatric-report')?.addEventListener('click', () => {
      window.print();
    });
    $('btn-copy-pediatric-report')?.addEventListener('click', async () => {
      const text = state.lastReportText || '';
      if (!text) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        showToast('Resumen copiado — listo para pegar en WhatsApp');
      } catch {
        showToast('No se pudo copiar automáticamente');
      }
    });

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
      if (state.activeTab === 'control' && state.controlView === 'metrics') renderGrowthWhoCharts();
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
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.activeTab === 'history' && state.historyView === 'analytics') {
          renderAnalyticsDashboard();
        } else if (state.activeTab === 'control' && state.controlView === 'metrics') {
          renderGrowthWhoCharts();
        }
      }, 150);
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
        $('breast-side-wrap')?.classList.toggle('hidden', state.modalContext.subType !== 'pecho');
        $('formula-guide-wrap')?.classList.toggle('hidden', state.modalContext.subType !== 'formula');
        return;
      }

      const formulaPreset = e.target.closest('[data-formula-preset-text]');
      if (formulaPreset) {
        const txt = formulaPreset.dataset.formulaPresetText;
        const inp = $('modal-amount');
        if (inp && txt) inp.value = txt;
        formulaPreset
          .closest('.formula-ratio-chips')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === formulaPreset));
        return;
      }

      const breastChip = e.target.closest('[data-breast-side]');
      if (breastChip) {
        state.modalContext.breastSide = breastChip.dataset.breastSide;
        $('modal-breast-side-chips')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === breastChip));
        return;
      }

      const tempPreset = e.target.closest('[data-temp-preset]');
      if (tempPreset) {
        const inp = $('modal-temp-c');
        if (inp) inp.value = tempPreset.dataset.tempPreset;
        $('modal-temp-presets')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === tempPreset));
        return;
      }

      const symChip = e.target.closest('[data-symptom-opt]');
      if (symChip) {
        const sym = symChip.dataset.symptomOpt;
        const list = state.modalContext.healthSymptoms || [];
        const idx = list.indexOf(sym);
        if (idx >= 0) list.splice(idx, 1);
        else list.push(sym);
        state.modalContext.healthSymptoms = list;
        symChip.classList.toggle('selected', idx < 0);
        return;
      }

      const vacStateChip = e.target.closest('[data-vac-applied]');
      if (vacStateChip) {
        const isYes = vacStateChip.dataset.vacApplied === 'yes';
        state.modalContext.vacApplied = isYes;
        $('modal-vac-state-chips')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === vacStateChip));
        $('modal-vac-applied-fields')?.classList.toggle('hidden', !isYes);
        return;
      }

      const delCustomVacBtn = e.target.closest('[data-delete-custom-vaccine]');
      if (delCustomVacBtn) {
        if (confirm('¿Eliminar esta vacuna extra del calendario?')) {
          deleteVaccine(delCustomVacBtn.dataset.deleteCustomVaccine)
            .then(() => {
              closeLogModal();
              return refreshFromCloud(true);
            })
            .then(() => showToast('Vacuna eliminada'))
            .catch((err) => showToast(err.message));
        }
        return;
      }

      const toothStateChip = e.target.closest('[data-tooth-erupted]');
      if (toothStateChip) {
        const isYes = toothStateChip.dataset.toothErupted === 'yes';
        state.modalContext.toothErupted = isYes;
        $('modal-tooth-state-chips')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === toothStateChip));
        $('modal-tooth-date-wrap')?.classList.toggle('hidden', !isYes);
        return;
      }

      const toothSymChip = e.target.closest('[data-tooth-sym]');
      if (toothSymChip) {
        const inp = $('modal-tooth-note');
        if (inp) {
          const cur = inp.value.trim();
          const sym = toothSymChip.dataset.toothSym;
          inp.value = cur ? `${cur}, ${sym}` : sym;
        }
        return;
      }

      const tummyPreset = e.target.closest('[data-tummy-mins]');
      if (tummyPreset) {
        const mins = Number(tummyPreset.dataset.tummyMins);
        state.modalContext.tummyMinutes = mins;
        const inp = $('modal-tummy-mins');
        if (inp) inp.value = mins;
        $('modal-tummy-presets')
          ?.querySelectorAll('.chip')
          .forEach((c) => c.classList.toggle('selected', c === tummyPreset));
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

    // Botones para agregar/limpiar insumos y formulario rápido de recordatorios de compra
    $('btn-add-supply-diaper')?.addEventListener('click', () => openLogModal('supply-diaper'));
    $('btn-add-supply-wipes')?.addEventListener('click', () => openLogModal('supply-wipes'));
    $('btn-add-supply-formula')?.addEventListener('click', () => openLogModal('supply-formula'));
    $('btn-clear-all-supplies')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar todos los insumos registrados (pañales, toallas y fórmula)?')) return;
      const emptySup = { version: 2, diapers: [], wipes: [], formulas: [] };
      state.data.settings.supplies = emptySup;
      renderSuppliesView();
      renderLowStockBanner();
      try {
        await updateSupplies(emptySup);
        await refreshFromCloud(true);
        showToast('Todos los insumos fueron eliminados');
      } catch (err) {
        showToast(err.message);
        await refreshFromCloud(true);
      }
    });
    $('supplies-shopping-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = $('supplies-shopping-input');
      const content = inp?.value?.trim() || '';
      if (!content) return;
      const btn = $('supplies-shopping-form').querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        await createSharedNote({
          content,
          category: 'compras',
          pinned: true,
          authorName: state.user.name,
          userId: state.user.id,
        });
        inp.value = '';
        await refreshFromCloud(true);
        showToast('Recordatorio de compra agregado');
      } catch (err) {
        showToast(err.message);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // Comentarios familiares en visor de galería
    $('photo-comment-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const photoId = state.viewerPhotoId;
      const inp = $('photo-comment-input');
      const text = inp?.value?.trim() || '';
      if (!photoId || !text) return;
      const btn = $('photo-comment-form').querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        await insertPhotoComment({
          photoId,
          comment: text,
          authorName: state.user.name,
          userId: state.user.id,
        });
        inp.value = '';
        await refreshFromCloud(true);
        renderPhotoViewerSocial(photoId);
      } catch (err) {
        showToast(err.message);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // Delegación global de clics
    document.addEventListener('click', async (e) => {
      const reactBtn = e.target.closest('[data-react-emoji]');
      if (reactBtn && state.viewerPhotoId) {
        const item = (state.data?.photos || []).find((p) => p.id === state.viewerPhotoId);
        if (item) {
          const emoji = reactBtn.dataset.reactEmoji;
          const myName = state.user?.name || 'Cuidador';
          const next = JSON.parse(JSON.stringify(item.reactions || {}));
          const list = Array.isArray(next[emoji]) ? next[emoji] : [];
          const idx = list.indexOf(myName);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(myName);
          if (list.length > 0) next[emoji] = list;
          else delete next[emoji];
          item.reactions = next;
          renderPhotoViewerSocial(item.id);
          renderPhotosGallery();
          try {
            await updatePhotoReactions(item.id, next);
          } catch (err) {
            showToast(err.message);
            await refreshFromCloud(true);
          }
        }
        return;
      }

      const delCommentBtn = e.target.closest('[data-delete-comment]');
      if (delCommentBtn) {
        if (confirm('¿Eliminar este comentario?')) {
          try {
            await deletePhotoComment(delCommentBtn.dataset.deleteComment);
            await refreshFromCloud(true);
            if (state.viewerPhotoId) renderPhotoViewerSocial(state.viewerPhotoId);
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      if (e.target.closest('#btn-edit-baby-card')) {
        openLogModal('edit-baby-card');
        return;
      }

      if (e.target.closest('#btn-copy-baby-card')) {
        const txt = formatBabyCardPlainText(state.data?.settings?.babyCard);
        if (txt) {
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(txt);
            else {
              const ta = document.createElement('textarea');
              ta.value = txt;
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              ta.remove();
            }
            showToast('Ficha básica copiada');
          } catch {
            showToast('No se pudo copiar');
          }
        }
        return;
      }

      const copyPill = e.target.closest('[data-copy-text]');
      if (copyPill) {
        const txt = copyPill.dataset.copyText || '';
        if (txt) {
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(txt);
            else {
              const ta = document.createElement('textarea');
              ta.value = txt;
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              ta.remove();
            }
            showToast(`Copiado: ${txt}`);
          } catch {
            showToast('No se pudo copiar');
          }
        }
        return;
      }

      const vacEl = e.target.closest('[data-vaccine-id]');
      if (vacEl) {
        openLogModal('vaccine-edit', { vaccineId: vacEl.dataset.vaccineId });
        return;
      }

      const toothEl = e.target.closest('[data-tooth-id]');
      if (toothEl) {
        openLogModal('tooth', { toothId: toothEl.dataset.toothId });
        return;
      }

      if (e.target.closest('#btn-lowstock-goto')) {
        state.planView = 'supplies';
        switchTab('schedules');
        return;
      }

      if (e.target.closest('#btn-lowstock-note')) {
        const sup = getSuppliesState();
        const toBuy = [];
        for (const d of sup.diapers) {
          if (Number(d.openCount || 0) <= Number(d.lowThreshold || 15)) {
            toBuy.push(`pañales ${[d.brand, `talla ${d.size}`].filter(Boolean).join(' ')}`);
          }
        }
        for (const w of sup.wipes) {
          if (Number(w.openCount || 0) <= Number(w.lowThreshold || 20)) {
            toBuy.push(`toallas húmedas${w.brand ? ` ${w.brand}` : ''}`);
          }
        }
        for (const f of sup.formulas) {
          if (Number(f.openRemainingGr ?? 0) <= Number(f.lowThresholdGr ?? 100)) {
            toBuy.push(`fórmula ${f.brand} (${f.canGrams} g)`);
          }
        }
        if (toBuy.length > 0) {
          try {
            await createSharedNote({
              content: `Comprar ${toBuy.join(', ')}`,
              category: 'compras',
              pinned: true,
              authorName: state.user.name,
              userId: state.user.id,
            });
            await refreshFromCloud(true);
            showToast('Agregado a Recordatorios de compra');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const quickAddSupplyBtn = e.target.closest('[data-quick-add-supply]');
      if (quickAddSupplyBtn) {
        const t = quickAddSupplyBtn.dataset.quickAddSupply;
        if (t === 'diaper') openLogModal('supply-diaper');
        else if (t === 'wipes') openLogModal('supply-wipes');
        else if (t === 'formula') openLogModal('supply-formula');
        return;
      }

      const supplyItemBtn = e.target.closest('[data-supply-item-act]');
      if (supplyItemBtn) {
        const act = supplyItemBtn.dataset.supplyItemAct;
        const type = supplyItemBtn.dataset.supplyType;
        const id = supplyItemBtn.dataset.supplyId;
        const sup = JSON.parse(JSON.stringify(getSuppliesState()));
        const listKey = type === 'diaper' ? 'diapers' : type === 'wipes' ? 'wipes' : 'formulas';
        const list = sup[listKey];
        const idx = list.findIndex((x) => x.id === id);
        if (idx < 0) return;
        const item = list[idx];

        if (act === 'edit') {
          openLogModal(type === 'diaper' ? 'supply-diaper' : type === 'wipes' ? 'supply-wipes' : 'supply-formula', {
            supplyId: id,
          });
          return;
        }

        if (act === 'remind') {
          let itemText = '';
          if (type === 'diaper') {
            itemText = `Comprar pañales ${[item.brand, `talla ${item.size}`].filter(Boolean).join(' ')}`;
          } else if (type === 'wipes') {
            itemText = `Comprar toallas húmedas${item.brand ? ` ${item.brand}` : ''}`;
          } else {
            itemText = `Comprar fórmula ${item.brand} (${item.canGrams} g)`;
          }
          try {
            await createSharedNote({
              content: itemText.trim(),
              category: 'compras',
              pinned: true,
              authorName: state.user.name,
              userId: state.user.id,
            });
            await refreshFromCloud(true);
            showToast(`Recordatorio creado: ${itemText.trim()}`);
          } catch (err) {
            showToast(err.message);
          }
          return;
        }

        if (act === 'delete') {
          const label =
            type === 'diaper'
              ? `${item.brand || 'Pañales'} talla ${item.size}`
              : type === 'wipes'
              ? item.brand || 'Toallas húmedas'
              : item.brand;
          if (!confirm(`¿Eliminar "${label}" de tus insumos?`)) return;
          list.splice(idx, 1);
          if (type === 'formula' && list.length > 0 && !list.some((f) => f.active)) {
            list[0].active = true;
          }
          state.data.settings.supplies = sup;
          renderSuppliesView();
          renderLowStockBanner();
          try {
            await updateSupplies(sup);
            await refreshFromCloud(true);
            showToast('Insumo eliminado');
          } catch (err) {
            showToast(err.message);
            await refreshFromCloud(true);
          }
          return;
        }

        let toastMsg = 'Stock actualizado';
        if (type === 'diaper' || type === 'wipes') {
          const pack = Math.max(1, Number(item.packSize || (type === 'diaper' ? 40 : 60)));
          if (act === 'open') {
            item.openCount = Number(item.openCount || 0) + pack;
            if (Number(item.closedPacks || 0) > 0) item.closedPacks = Number(item.closedPacks) - 1;
            toastMsg = `Paquete abierto (+${pack} u.)`;
          } else if (act === 'add-closed') {
            item.closedPacks = Number(item.closedPacks || 0) + 1;
            toastMsg = '+1 paquete cerrado';
          } else if (act === 'minus') {
            item.openCount = Math.max(0, Number(item.openCount || 0) - 1);
            toastMsg = type === 'diaper' ? '-1 pañal' : '-1 toallita';
          }
        } else if (type === 'formula') {
          const canGr = Math.max(50, Number(item.canGrams || 400));
          const scoopGr = Math.max(0.5, Number(item.scoopGrams || 8.8));
          if (act === 'open') {
            item.openRemainingGr = Math.round((Number(item.openRemainingGr ?? 0) + canGr) * 10) / 10;
            if (Number(item.closedCans || 0) > 0) item.closedCans = Number(item.closedCans) - 1;
            toastMsg = `Tarro abierto (+${formatGrams(canGr)})`;
          } else if (act === 'add-closed') {
            item.closedCans = Number(item.closedCans || 0) + 1;
            toastMsg = '+1 tarro cerrado';
          } else if (act === 'minus') {
            item.openRemainingGr = Math.max(
              0,
              Math.round((Number(item.openRemainingGr ?? 0) - scoopGr) * 10) / 10
            );
            toastMsg = `-1 scoop (-${formatGrams(scoopGr)})`;
          } else if (act === 'set-active') {
            list.forEach((f) => {
              f.active = f.id === id;
            });
            toastMsg = `${item.brand} seleccionada como fórmula activa`;
          }
        }

        state.data.settings.supplies = sup;
        renderSuppliesView();
        renderLowStockBanner();
        try {
          await updateSupplies(sup);
          showToast(toastMsg);
        } catch (err) {
          showToast(err.message);
          await refreshFromCloud(true);
        }
        return;
      }

      const stopTimerBtn = e.target.closest('[data-stop-timer]');
      if (stopTimerBtn) {
        await stopAndSaveLiveTimer(stopTimerBtn.dataset.stopTimer);
        return;
      }

      const cancelTimerBtn = e.target.closest('[data-cancel-timer]');
      if (cancelTimerBtn) {
        await cancelLiveTimer(cancelTimerBtn.dataset.cancelTimer);
        return;
      }

      const quickSleepBtn = e.target.closest('[data-quick-start-sleep]');
      if (quickSleepBtn) {
        await startLiveTimer('sleep');
        return;
      }

      const delGrowthBtn = e.target.closest('[data-delete-growth]');
      if (delGrowthBtn) {
        if (confirm('¿Eliminar esta medición de crecimiento?')) {
          try {
            await deleteGrowthRecord(delGrowthBtn.dataset.deleteGrowth);
            await refreshFromCloud(true);
            showToast('Medición eliminada');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const checkupBtn = e.target.closest('[data-toggle-checkup]');
      if (checkupBtn) {
        const ck = (state.data?.checkups || []).find((c) => c.id === checkupBtn.dataset.toggleCheckup);
        if (ck) {
          try {
            const nextDone = !ck.done;
            await updateCheckup(ck.id, {
              done: nextDone,
              doneDate: nextDone ? getDateKey(new Date()) : null,
              caregiverName: state.user.name,
            });
            await refreshFromCloud(true);
            showToast(nextDone ? `✅ Control completado: ${ck.title}` : 'Control vuelto a pendiente');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

      const milestoneBtn = e.target.closest('[data-toggle-milestone]');
      if (milestoneBtn) {
        const ms = (state.data?.milestones || []).find((m) => m.id === milestoneBtn.dataset.toggleMilestone);
        if (ms) {
          try {
            const nextAchieved = !ms.achieved;
            await updateMilestone(ms.id, {
              achieved: nextAchieved,
              achievedAt: nextAchieved ? getDateKey(new Date()) : null,
              caregiverName: state.user.name,
            });
            await refreshFromCloud(true);
            showToast(nextAchieved ? `🎉 Hito logrado: ${ms.title}` : 'Hito desmarcado');
          } catch (err) {
            showToast(err.message);
          }
        }
        return;
      }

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
            await refreshFromCloud(true, ['care_logs', 'daily_routines']);
            const deletedSnapshot = { ...targetLog };
            showToast('Registro eliminado', {
              actionLabel: 'Deshacer',
              onAction: async () => {
                await insertLog(
                  {
                    type: deletedSnapshot.type,
                    subType: deletedSnapshot.subType || null,
                    breastSide: deletedSnapshot.breastSide || null,
                    amount: deletedSnapshot.amount || '',
                    burp: deletedSnapshot.burp ?? null,
                    gas: deletedSnapshot.gas ?? null,
                    diaperKind: deletedSnapshot.diaperKind || null,
                    diaperColor: deletedSnapshot.diaperColor || null,
                    diaperTexture: deletedSnapshot.diaperTexture || null,
                    sleepDurationMin: deletedSnapshot.sleepDurationMin ?? null,
                    tummyDurationMin: deletedSnapshot.tummyDurationMin ?? null,
                    temperatureC: deletedSnapshot.temperatureC ?? null,
                    symptoms: deletedSnapshot.symptoms || [],
                    routineType: deletedSnapshot.routineType || null,
                    timestamp: deletedSnapshot.timestamp,
                    note: deletedSnapshot.note || '',
                    caregiver: deletedSnapshot.caregiver || state.user.name,
                  },
                  state.user.id
                );
                await refreshFromCloud(true, ['care_logs', 'daily_routines']);
                showToast('Registro restaurado');
              },
            });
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

    $('btn-enable-notif').addEventListener('click', () => {
      if (isIOSDevice() && !isStandalonePwa()) {
        showToast('Primero agrega Elian a la pantalla de inicio desde Safari y ábrela desde ese ícono');
        renderNotificationStatus();
        return;
      }
      if (!('Notification' in window)) {
        showToast('Este navegador no soporta notificaciones (en iPhone requiere iOS 16.4+)');
        return;
      }

      // CRÍTICO PARA iPHONE (iOS Safari/WebKit):
      // Notification.requestPermission() DEBE llamarse síncronamente como PRIMERA acción del toque,
      // SIN ningún 'await' previo, o iOS invalida el gesto del usuario y bloquea el permiso.
      const btn = $('btn-enable-notif');
      btn.disabled = true;
      btn.textContent = 'Solicitando permiso...';

      const permPromise =
        Notification.permission === 'granted'
          ? Promise.resolve('granted')
          : Notification.requestPermission();

      permPromise
        .then(async (perm) => {
          renderNotificationStatus();
          if (perm !== 'granted') {
            showToast('Permiso de notificaciones denegado');
            return;
          }
          btn.textContent = 'Activando Push en segundo plano...';
          await registerServiceWorker();
          await syncAuthToServiceWorker();
          try {
            await subscribeCurrentDeviceToPush();
            renderNotificationStatus();
            await sendTestPush({ endpoint: state.pushStatus.endpoint, delaySeconds: 0 });
            renderLiveAlerts();
            showToast('Push en segundo plano activado (funciona con pantalla bloqueada)');
          } catch (pushErr) {
            renderNotificationStatus();
            await deliverDeviceNotification(
              'Elian',
              'Notificaciones locales activadas en este dispositivo.',
              'elian-welcome'
            );
            showToast(pushErr.message || 'Activado en modo local (no se pudo suscribir Push)');
          }
        })
        .catch((err) => {
          showToast(err?.message || 'No se pudieron activar las notificaciones');
        })
        .finally(() => {
          btn.disabled = false;
          renderNotificationStatus();
        });
    });

    $('btn-test-notif').addEventListener('click', async () => {
      const btn = $('btn-test-notif');
      btn.disabled = true;
      try {
        if (state.pushStatus?.subscribed) {
          await sendTestPush({ endpoint: state.pushStatus.endpoint, delaySeconds: 0 });
          showToast('Push real enviado desde el servidor');
        } else {
          const ok = await deliverDeviceNotification(
            'Elian — Prueba',
            'Las notificaciones están funcionando en este dispositivo.',
            `elian-test-${Date.now()}`
          );
          showToast(ok ? 'Notificación local enviada' : 'No se pudo mostrar la notificación');
        }
      } catch (err) {
        showToast(err.message || 'No se pudo enviar la prueba push');
      } finally {
        btn.disabled = false;
      }
    });

    $('btn-test-push-delayed')?.addEventListener('click', async () => {
      if (!state.pushStatus?.subscribed) {
        showToast('Primero activa Push en segundo plano arriba');
        return;
      }
      const btn = $('btn-test-push-delayed');
      btn.disabled = true;
      btn.textContent = 'Enviando en 5s...';
      showToast('¡Bloquea la pantalla ahora! Llegará el aviso en 5 segundos');
      try {
        await sendTestPush({ endpoint: state.pushStatus.endpoint, delaySeconds: 5 });
      } catch (err) {
        showToast(err.message || 'No se pudo enviar el push diferido');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Probar en 5s (bloquea pantalla)';
      }
    });

    $('btn-disable-push')?.addEventListener('click', async () => {
      try {
        const reg = state.swRegistration || (await navigator.serviceWorker?.getRegistration());
        const sub = await reg?.pushManager?.getSubscription();
        const endpoint = sub?.endpoint || state.pushStatus.endpoint;
        if (sub) await sub.unsubscribe();
        if (endpoint) await unsubscribeDevicePush(endpoint);
        state.pushStatus.subscribed = false;
        state.pushStatus.endpoint = '';
        renderNotificationStatus();
        showToast('Push desactivado en este dispositivo');
      } catch (err) {
        showToast(err.message || 'No se pudo desactivar');
      }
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

  async function syncPending(send = true) {
    const owner = state.user?.id;
    if (!owner) return;
    const banner = $('pending-sync');
    let failed = false;
    try {
      let sent = false;
      if (send && navigator.onLine) {
        await CB.outbox.flush(owner, async (...args) => {
          if (owner !== state.user?.id) throw new Error('Sesión cambiada');
          await insertLog(...args);
          sent = true;
        }).catch(() => { failed = true; });
      }
      const pending = await CB.outbox.list(owner);
      if (owner !== state.user?.id) return;
      banner.hidden = !pending.length;
      banner.textContent = pending.length + ' pendientes en este equipo · ' +
        (failed ? 'Falló la sincronización. Reintentar' : 'Sincronizar');
      return sent;
    } catch {
      if (owner === state.user?.id) {
        banner.hidden = false;
        banner.textContent = 'Almacenamiento local no disponible · Reintentar';
      }
    }
  }

  async function bootstrap() {
    $('pending-sync').onclick = async () => { await syncPending(); await refreshFromCloud(true); };
    applyTheme(getSavedTheme());
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const button = document.createElement('button');
        button.className = 'btn btn-primary';
        button.textContent = 'Nueva versión · Actualizar';
        button.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99999';
        button.onclick = () => location.reload();
        document.body.append(button);
      }, {once:true});
    }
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
