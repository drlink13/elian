// ==========================================================================
// app.js — Controlador principal de Cuidado Bebé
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
    generateDoses,
    computeUpcomingAlerts,
  } = CB.schedule;

  const {
    loadAccountData,
    saveAccountData,
    ensureDayRoutine,
    registerAccount,
    loginAccount,
    loginDemoAccount,
    updateAccountProfile,
    clearSession,
    getActiveAccount,
  } = CB.storage;

  const state = {
    account: null,
    data: null,
    activeTab: 'dashboard',
    historyDate: getDateKey(new Date()),
    historyFilter: 'all',
    modalContext: null,
    clockTimer: null,
    notifiedAlertIds: new Set(),
  };

  const FEED_LABELS = {
    formula: { label: 'Fórmula', icon: '🍼' },
    pecho: { label: 'Leche materna (pecho)', icon: '🤱' },
    extraida: { label: 'Leche extraída', icon: '🥛' },
    comida: { label: 'Comida / Papilla', icon: '🥣' },
    agua: { label: 'Agua', icon: '💧' },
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
      el.style.transition = 'opacity 0.25s, transform 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3000);
  }

  function persist() {
    if (state.account && state.data) {
      saveAccountData(state.account.id, state.data);
    }
  }

  function formatBabyAge(dobStr) {
    if (!dobStr) return 'Bebé';
    const dob = new Date(`${dobStr}T00:00:00`);
    const now = new Date();
    const diffDays = Math.floor((now - dob) / 86400000);
    if (Number.isNaN(diffDays) || diffDays < 0) return 'Bebé';
    if (diffDays < 30) return `${diffDays} días`;
    const months = Math.floor(diffDays / 30.4375);
    if (months < 24) return months === 1 ? '1 mes' : `${months} meses`;
    const years = Math.floor(months / 12);
    const remMonths = months % 12;
    return remMonths > 0 ? `${years}a ${remMonths}m` : `${years} años`;
  }

  function applyTheme(theme) {
    const isNight = theme === 'night';
    document.documentElement.setAttribute('data-theme', isNight ? 'night' : 'day');
    const btn = $('btn-toggle-theme');
    if (btn) btn.textContent = isNight ? '☀️' : '🌙';
  }

  // ==========================================================================
  // Autenticación
  // ==========================================================================
  function initAuthEvents() {
    const tabLogin = $('tab-login-btn');
    const tabReg = $('tab-register-btn');
    const loginForm = $('login-form');
    const regForm = $('register-form');
    const errBox = $('auth-error');

    function showError(msg) {
      errBox.textContent = msg;
      errBox.classList.remove('hidden');
    }
    function clearError() {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }

    tabLogin.addEventListener('click', () => {
      clearError();
      tabLogin.classList.add('active');
      tabReg.classList.remove('active');
      tabLogin.setAttribute('aria-selected', 'true');
      tabReg.setAttribute('aria-selected', 'false');
      loginForm.classList.remove('hidden');
      regForm.classList.add('hidden');
    });

    tabReg.addEventListener('click', () => {
      clearError();
      tabReg.classList.add('active');
      tabLogin.classList.remove('active');
      tabReg.setAttribute('aria-selected', 'true');
      tabLogin.setAttribute('aria-selected', 'false');
      regForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      try {
        const email = $('login-email').value;
        const password = $('login-password').value;
        const account = await loginAccount(email, password);
        enterApp(account, true);
      } catch (err) {
        showError(err.message);
      }
    });

    regForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      try {
        const account = await registerAccount({
          name: $('reg-name').value,
          babyName: $('reg-baby').value,
          babyDob: $('reg-dob').value,
          email: $('reg-email').value,
          password: $('reg-password').value,
        });
        enterApp(account, true);
        showToast(`¡Bienvenido/a, ${account.name}!`);
      } catch (err) {
        showError(err.message);
      }
    });

    $('demo-login-btn').addEventListener('click', async () => {
      clearError();
      const demoAccount = await loginDemoAccount();
      enterApp(demoAccount, true);
      showToast('Sesión demo iniciada con alertas activas');
    });
  }

  function enterApp(account, showLoginAlerts = false) {
    state.account = account;
    state.data = loadAccountData(account.id);
    state.historyDate = getDateKey(new Date());
    state.notifiedAlertIds.clear();

    applyTheme(state.data.settings.theme || 'day');

    $('auth-screen').classList.add('hidden');
    $('app-screen').classList.remove('hidden');

    initScheduleFormDefaults();
    syncSettingsForms();
    renderAll();

    if (state.clockTimer) clearInterval(state.clockTimer);
    state.clockTimer = setInterval(() => {
      renderLiveAlerts();
      renderDashboardDoses();
      if (state.activeTab === 'schedules') renderSchedulesList();
    }, 30000);

    if (showLoginAlerts) {
      openLoginAlertsModal();
    }
  }

  function logout() {
    if (state.clockTimer) {
      clearInterval(state.clockTimer);
      state.clockTimer = null;
    }
    clearSession();
    state.account = null;
    state.data = null;
    $('app-screen').classList.add('hidden');
    $('auth-screen').classList.remove('hidden');
    $('login-password').value = '';
    showToast('Sesión cerrada');
  }

  // ==========================================================================
  // Navegación y Renderizado General
  // ==========================================================================
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
    });

    if (tabName === 'schedules') {
      renderSchedulePreview();
      renderSchedulesList();
    } else if (tabName === 'history') {
      $('history-date').value = state.historyDate;
      renderHistory();
    } else if (tabName === 'settings') {
      syncSettingsForms();
      renderFixedReminders();
    } else {
      renderDashboard();
    }
  }

  function renderAll() {
    renderHeader();
    renderLiveAlerts();
    renderDashboard();
    renderSchedulesList();
    renderHistory();
    renderFixedReminders();
  }

  function renderHeader() {
    const acc = state.account;
    if (!acc) return;
    $('header-baby-name').textContent = acc.babyName || 'Mi Bebé';
    $('header-baby-age').textContent = formatBabyAge(acc.babyDob);
    $('header-user-name').textContent = acc.name;
    $('header-today-date').textContent = new Date().toLocaleDateString('es-CL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  }

  // ==========================================================================
  // Alertas en Vivo y Modal de Alertas al Iniciar Sesión
  // ==========================================================================
  function renderLiveAlerts() {
    if (!state.data) return;
    const now = new Date();
    $('live-clock').textContent = formatTime(now);

    const alerts = computeUpcomingAlerts(state.data, now);
    const badge = $('alerts-badge');
    const urgentOrSoonCount = alerts.filter((a) => a.severity === 'urgent' || a.severity === 'soon').length;

    if (alerts.length > 0) {
      badge.textContent = urgentOrSoonCount > 0 ? urgentOrSoonCount : alerts.length;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    if ('Notification' in window && Notification.permission === 'granted') {
      for (const a of alerts) {
        if (a.diffMin <= 20 && !state.notifiedAlertIds.has(a.id)) {
          state.notifiedAlertIds.add(a.id);
          try {
            new Notification(`Cuidado Bebé — ${state.account.babyName}`, {
              body: `${a.title}\n${a.subtitle}`,
            });
          } catch {
            // Ignorar si no es compatible en el entorno actual
          }
        }
      }
    }

    const listEl = $('live-alerts-list');
    if (alerts.length === 0) {
      listEl.innerHTML = `<div class="alert-empty">✅ Todo al día por ahora. No hay eventos atrasados ni próximos inmediatos.</div>`;
      return;
    }

    listEl.innerHTML = alerts
      .slice(0, 5)
      .map(
        (a) => `
        <div class="alert-item ${a.severity}">
          <div class="alert-info">
            <div class="alert-icon">${a.icon}</div>
            <div class="alert-text">
              <strong>${escapeHtml(a.title)}</strong>
              <span>${escapeHtml(a.subtitle)}</span>
            </div>
          </div>
          <div class="alert-actions">
            <button
              type="button"
              class="btn-alert-white"
              data-alert-action="${a.actionType}"
              data-schedule-id="${a.scheduleId || ''}"
              data-dose-id="${a.doseId || ''}"
              data-reminder-id="${a.reminderId || ''}"
            >${escapeHtml(a.actionLabel)}</button>
          </div>
        </div>`
      )
      .join('');
  }

  function openLoginAlertsModal() {
    if (!state.data || !state.account) return;
    const now = new Date();
    const alerts = computeUpcomingAlerts(state.data, now);
    const todayKey = getDateKey(now);
    const routine = ensureDayRoutine(state.data, todayKey);

    $('login-alerts-greeting').textContent = `¡Hola, ${state.account.name}! Esto es lo que toca pronto para ${state.account.babyName} (${formatTime(now)}):`;

    const itemsHtml = [];

    for (const a of alerts) {
      itemsHtml.push(`
        <div class="login-alert-row ${a.severity}">
          <div style="flex:1; min-width: 190px;">
            <div style="font-weight:800; font-size:0.93rem;">${a.icon} ${escapeHtml(a.title)}</div>
            <div style="font-size:0.8rem; color: var(--text-secondary); margin-top:2px;">${escapeHtml(a.subtitle)}</div>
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
            <div style="font-weight:800; font-size:0.9rem;">🛁 Baño diario pendiente</div>
            <div style="font-size:0.79rem; color: var(--text-secondary);">Aún no se registra el baño de hoy.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-quick-routine-modal="bath">Marcar ahora</button>
        </div>
      `);
    }

    if (!routine.hygiene.done) {
      itemsHtml.push(`
        <div class="login-alert-row">
          <div style="flex:1;">
            <div style="font-weight:800; font-size:0.9rem;">🧼 Aseo diario pendiente</div>
            <div style="font-size:0.79rem; color: var(--text-secondary);">Aún no se registra el aseo diario de hoy.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-quick-routine-modal="hygiene">Marcar ahora</button>
        </div>
      `);
    }

    if (itemsHtml.length === 0) {
      itemsHtml.push(`
        <div class="empty-state" style="padding: 20px;">
          <div class="empty-emoji">🌟</div>
          <strong>¡Todo al día!</strong>
          <p style="margin:6px 0 0; font-size:0.86rem;">No tienes alertas pendientes en este momento.</p>
        </div>
      `);
    }

    $('login-alerts-content').innerHTML = itemsHtml.join('');
    $('login-alerts-backdrop').classList.remove('hidden');
  }

  function closeLoginAlertsModal() {
    $('login-alerts-backdrop').classList.add('hidden');
  }

  function handleAlertAction(btn) {
    const action = btn.dataset.alertAction;
    const fromModal = btn.dataset.fromModal === 'true';

    if (action === 'log-feeding') {
      if (fromModal) closeLoginAlertsModal();
      const pref = state.data.settings.feedReminderLabel?.includes('fórmula') ? 'formula' : 'pecho';
      openLogModal('feeding', { defaultSubType: pref });
    } else if (action === 'take-dose') {
      markDoseStatus(btn.dataset.scheduleId, btn.dataset.doseId, 'taken');
      if (fromModal) openLoginAlertsModal();
    } else if (action === 'complete-reminder') {
      const rem = (state.data.settings.fixedReminders || []).find((r) => r.id === btn.dataset.reminderId);
      if (rem) {
        rem.lastCompletedDate = getDateKey(new Date());
        persist();
        renderAll();
        showToast(`Recordatorio "${rem.title}" marcado como listo`);
        if (fromModal) openLoginAlertsModal();
      }
    }
  }

  // ==========================================================================
  // Tab 1: Dashboard
  // ==========================================================================
  function renderDashboard() {
    if (!state.data) return;
    const todayKey = getDateKey(new Date());
    const todayLogs = state.data.logs
      .filter((l) => getDateKey(l.timestamp) === todayKey)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    const feedings = todayLogs.filter((l) => l.type === 'feeding');
    $('kpi-feedings').textContent = feedings.length;
    $('kpi-feedings-sub').textContent =
      feedings.length > 0 ? `Última a las ${formatTime(feedings[0].timestamp)}` : 'Sin tomas hoy';

    const diapers = todayLogs.filter((l) => l.type === 'diaper');
    const peeCount = diapers.filter((d) => d.pee).length;
    const poopCount = diapers.filter((d) => d.poop).length;
    $('kpi-diapers').textContent = diapers.length;
    $('kpi-diapers-sub').textContent = `${peeCount} pipí · ${poopCount} caca`;

    const routine = ensureDayRoutine(state.data, todayKey);
    const doneRoutine = (routine.bath.done ? 1 : 0) + (routine.hygiene.done ? 1 : 0);
    $('kpi-routine').textContent = `${doneRoutine} / 2`;
    $('kpi-routine-sub').textContent =
      doneRoutine === 2
        ? 'Baño y aseo listos ✓'
        : doneRoutine === 1
        ? routine.bath.done
          ? 'Falta aseo diario'
          : 'Falta baño diario'
        : 'Baño y aseo pendientes';

    const todayDoses = getDosesForDate(todayKey);
    const takenToday = todayDoses.filter((x) => x.dose.status === 'taken').length;
    $('kpi-meds').textContent = `${takenToday} / ${todayDoses.length}`;
    $('kpi-meds-sub').textContent =
      todayDoses.length === 0
        ? 'Sin indicaciones hoy'
        : `${todayDoses.filter((x) => x.dose.status === 'pending').length} pendientes hoy`;

    renderRoutineCards(todayKey);
    renderDashboardDoses();
    renderRecentLogs(todayLogs);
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
        >${checked ? '✓ ' : ''}${item.label}</button>
      `;
    }).join('');

    $('routine-grid').innerHTML = `
      <div class="routine-card ${bath.done ? 'done' : ''}">
        <div class="routine-top">
          <div class="routine-title">
            <div class="routine-emoji">🛁</div>
            <div>
              <h4>Baño diario</h4>
              <p>${
                bath.done
                  ? `Realizado a las ${formatTime(bath.timestamp)}${bath.note ? ` · ${escapeHtml(bath.note)}` : ''}`
                  : 'Aún no registrado hoy'
              }</p>
            </div>
          </div>
          <span class="status-pill ${bath.done ? 'done' : 'pending'}">
            ${bath.done ? '✓ Hecho' : 'Pendiente'}
          </span>
        </div>
        <div class="routine-actions">
          ${
            bath.done
              ? `<button type="button" class="btn btn-ghost btn-xs" data-routine-custom="bath">🕒 Cambiar hora / nota</button>
                 <button type="button" class="btn btn-danger-soft btn-xs" data-routine-undo="bath">Desmarcar</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-routine-now="bath">✓ Marcar hecho ahora</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-routine-custom="bath">🕒 Otra hora</button>`
          }
        </div>
      </div>

      <div class="routine-card ${hygiene.done ? 'done' : ''}">
        <div class="routine-top">
          <div class="routine-title">
            <div class="routine-emoji">🧼</div>
            <div>
              <h4>Aseo diario</h4>
              <p>${
                hygiene.done
                  ? `Realizado a las ${formatTime(hygiene.timestamp)}${hygiene.note ? ` · ${escapeHtml(hygiene.note)}` : ''}`
                  : 'Aún no registrado hoy'
              }</p>
            </div>
          </div>
          <span class="status-pill ${hygiene.done ? 'done' : 'pending'}">
            ${hygiene.done ? '✓ Hecho' : 'Pendiente'}
          </span>
        </div>
        <div class="subchecks">${hygieneChipsHtml}</div>
        <div class="routine-actions">
          ${
            hygiene.done
              ? `<button type="button" class="btn btn-ghost btn-xs" data-routine-custom="hygiene">🕒 Cambiar hora / nota</button>
                 <button type="button" class="btn btn-danger-soft btn-xs" data-routine-undo="hygiene">Desmarcar</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-routine-now="hygiene">✓ Marcar hecho ahora</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-routine-custom="hygiene">🕒 Otra hora</button>`
          }
        </div>
      </div>
    `;
  }

  function markRoutine(type, timestampISO, note = '') {
    const dateKey = getDateKey(timestampISO);
    const routine = ensureDayRoutine(state.data, dateKey);
    routine[type].done = true;
    routine[type].timestamp = timestampISO;
    routine[type].note = note;

    const existing = state.data.logs.find(
      (l) => l.type === 'routine' && l.routineType === type && getDateKey(l.timestamp) === dateKey
    );
    if (existing) {
      existing.timestamp = timestampISO;
      existing.note = note;
      existing.caregiver = state.account.name;
    } else {
      state.data.logs.push({
        id: uid('log'),
        type: 'routine',
        routineType: type,
        timestamp: timestampISO,
        note,
        caregiver: state.account.name,
      });
    }
    persist();
    renderAll();
    showToast(type === 'bath' ? '🛁 Baño diario registrado' : '🧼 Aseo diario registrado');
  }

  function undoRoutine(type) {
    const todayKey = getDateKey(new Date());
    const routine = ensureDayRoutine(state.data, todayKey);
    routine[type].done = false;
    routine[type].timestamp = null;
    routine[type].note = '';
    state.data.logs = state.data.logs.filter(
      (l) => !(l.type === 'routine' && l.routineType === type && getDateKey(l.timestamp) === todayKey)
    );
    persist();
    renderAll();
    showToast(type === 'bath' ? 'Baño diario desmarcado' : 'Aseo diario desmarcado');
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
        <div class="empty-state" style="grid-column: 1 / -1; padding: 18px;">
          No hay indicaciones programadas para hoy. Agrega una en <strong>Indicaciones</strong> (ej. pastilla cada 4 horas).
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
          <div class="empty-emoji">🍼</div>
          <strong>Aún no hay registros hoy</strong>
          <p style="margin:4px 0 0; font-size:0.85rem;">Usa los botones de arriba para registrar leche, pañal, chanchos o peos.</p>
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
    if (value === 'yes') return `✓ ${name}: Sí`;
    if (value === 'no') return `✕ ${name}: No`;
    return `⏳ ${name}: Pendiente (tocar)`;
  }

  function renderLogItemHtml(log) {
    let icon = '📝';
    let title = 'Registro';
    let extraMeta = '';
    let inlineControls = '';

    if (log.type === 'feeding') {
      const info = FEED_LABELS[log.subType] || { label: 'Alimentación', icon: '🍼' };
      icon = info.icon;
      title = `${info.label}${log.amount ? ` · ${escapeHtml(log.amount)}` : ''}`;

      const burpClass = log.burp === 'yes' ? 'yes' : log.burp === 'no' ? 'no' : '';
      const gasClass = log.gas === 'yes' ? 'yes' : log.gas === 'no' ? 'no' : '';
      inlineControls = `
        <div class="inline-gas-pills">
          <button type="button" class="gas-toggle-pill ${burpClass}" data-cycle-gas="burp" data-log-id="${log.id}" title="Toca para cambiar estado de chanchos">
            ${gasStateLabel('burp', log.burp)}
          </button>
          <button type="button" class="gas-toggle-pill ${gasClass}" data-cycle-gas="gas" data-log-id="${log.id}" title="Toca para cambiar estado de peos">
            ${gasStateLabel('gas', log.gas)}
          </button>
        </div>
      `;
    } else if (log.type === 'diaper') {
      icon = '🧷';
      if (log.pee && log.poop) title = 'Pañal: Pipí y Caca';
      else if (log.poop) title = 'Pañal: Hizo Caca';
      else title = 'Pañal: Hizo Pipí';
      if (log.poop && log.poopDetail) {
        extraMeta = `<span>· ${escapeHtml(log.poopDetail)}</span>`;
      }
    } else if (log.type === 'gas') {
      icon = '💨';
      if (log.burp && log.gas) title = 'Se tiró chanchos y peos';
      else if (log.burp) title = 'Se tiró chanchos (eructos)';
      else title = 'Se tiró peos (gases)';
    } else if (log.type === 'routine') {
      icon = log.routineType === 'bath' ? '🛁' : '🧼';
      title = log.routineType === 'bath' ? 'Baño diario realizado' : 'Aseo diario realizado';
    } else if (log.type === 'dose') {
      icon = '💊';
      title = `${escapeHtml(log.name)}${log.dosage ? ` (${escapeHtml(log.dosage)})` : ''} — ${
        log.status === 'taken' ? 'Tomada ✓' : 'No tomada ✕'
      }`;
    }

    return `
      <article class="log-item">
        <div class="log-left">
          <div class="log-badge-icon">${icon}</div>
          <div class="log-content">
            <h4>${title}</h4>
            <div class="log-meta">
              <strong>🕒 ${formatTime(log.timestamp)}</strong>
              <span>· ${formatShortDate(log.timestamp)}</span>
              ${extraMeta}
              ${log.caregiver ? `<span>· Por ${escapeHtml(log.caregiver)}</span>` : ''}
            </div>
            ${inlineControls}
            ${log.note ? `<div class="log-note">${escapeHtml(log.note)}</div>` : ''}
          </div>
        </div>
        <div class="log-right">
          ${
            log.type !== 'dose'
              ? `<button type="button" class="btn btn-ghost btn-xs" data-edit-log-time="${log.id}" title="Cambiar hora">🕒 Hora</button>
                 <button type="button" class="btn btn-danger-soft btn-xs" data-delete-log="${log.id}" title="Eliminar">🗑️</button>`
              : ''
          }
        </div>
      </article>
    `;
  }

  function cycleFeedingGas(logId, field) {
    const log = state.data.logs.find((l) => l.id === logId);
    if (!log) return;
    const order = ['pending', 'yes', 'no'];
    const current = log[field] || 'pending';
    log[field] = order[(order.indexOf(current) + 1) % order.length];
    persist();
    renderDashboard();
    if (state.activeTab === 'history') renderHistory();
    const label = field === 'burp' ? 'Chanchos' : 'Peos';
    const text = log[field] === 'yes' ? 'Sí ✓' : log[field] === 'no' ? 'No ✕' : 'Pendiente';
    showToast(`${label} actualizado a: ${text}`);
  }

  // ==========================================================================
  // Modal de Registro Rápido
  // ==========================================================================
  function timeFieldHtml(dateVal, timeVal, label = 'Hora del registro') {
    return `
      <div class="field">
        <label>${label} (toma la hora actual o cámbiala)</label>
        <div class="time-controls">
          <div class="field-row">
            <input id="modal-date" class="input" type="date" value="${dateVal}" required />
            <input id="modal-time" class="input" type="time" value="${timeVal}" required />
          </div>
          <div class="time-shortcuts">
            <button type="button" class="time-chip" data-time-offset="0">Ahora</button>
            <button type="button" class="time-chip" data-time-offset="-15">-15 min</button>
            <button type="button" class="time-chip" data-time-offset="-30">-30 min</button>
            <button type="button" class="time-chip" data-time-offset="-60">-1 hora</button>
          </div>
        </div>
      </div>
    `;
  }

  function openLogModal(kind, options = {}) {
    const nowParts = toLocalDateTimeInputs(options.initialDate || new Date());
    state.modalContext = {
      kind,
      ...options,
      subType: options.defaultSubType || 'formula',
      burp: 'pending',
      gas: 'pending',
      diaperMode: 'pee',
      poopDetail: 'Normal',
      gasMode: 'burp',
    };

    const titleEl = $('log-modal-title');
    const bodyEl = $('log-modal-body');

    if (kind === 'feeding') {
      titleEl.textContent = '🍼 Registrar alimentación';
      bodyEl.innerHTML = `
        <div class="field">
          <label>¿Qué comió o tomó el bebé?</label>
          <div class="chip-group" id="modal-feed-chips">
            ${Object.entries(FEED_LABELS)
              .map(
                ([k, v]) => `
              <button type="button" class="chip ${state.modalContext.subType === k ? 'selected' : ''}" data-feed-sub="${k}">
                ${v.icon} ${v.label}
              </button>`
              )
              .join('')}
          </div>
        </div>

        <div class="field">
          <label for="modal-amount">Cantidad o duración (opcional)</label>
          <input id="modal-amount" class="input" type="text" placeholder="Ej. 120 ml, 15 min, 1 porción" />
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="post-feed-box">
          <h4>💨 Después de comer (puedes actualizarlo también más tarde)</h4>
          <div class="tri-toggle-row">
            <span class="tri-toggle-label">¿Se tiró chanchos (eructos)?</span>
            <div class="tri-btns" data-tri-group="burp">
              <button type="button" class="tri-btn" data-val="yes">Sí</button>
              <button type="button" class="tri-btn" data-val="no">No</button>
              <button type="button" class="tri-btn active-pending" data-val="pending">Aún no</button>
            </div>
          </div>
          <div class="tri-toggle-row">
            <span class="tri-toggle-label">¿Se tiró peos (gases)?</span>
            <div class="tri-btns" data-tri-group="gas">
              <button type="button" class="tri-btn" data-val="yes">Sí</button>
              <button type="button" class="tri-btn" data-val="no">No</button>
              <button type="button" class="tri-btn active-pending" data-val="pending">Aún no</button>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" placeholder="Ej. Quedó satisfecho, tomó tranquilo..." />
        </div>
      `;
    } else if (kind === 'diaper') {
      titleEl.textContent = '🧷 Registrar pañal (pipí / caca)';
      bodyEl.innerHTML = `
        <div class="field">
          <label>¿Qué hizo el bebé?</label>
          <div class="chip-group" id="modal-diaper-chips">
            <button type="button" class="chip selected" data-diaper-mode="pee">💧 Hizo Pipí</button>
            <button type="button" class="chip" data-diaper-mode="poop">💩 Hizo Caca</button>
            <button type="button" class="chip" data-diaper-mode="both">💧💩 Pipí y Caca</button>
          </div>
        </div>

        <div id="poop-detail-wrap" class="field hidden">
          <label>Detalle de la caca (opcional)</label>
          <div class="chip-group" id="modal-poop-chips">
            <button type="button" class="chip selected" data-poop-detail="Normal">Normal</button>
            <button type="button" class="chip" data-poop-detail="Blanda">Blanda</button>
            <button type="button" class="chip" data-poop-detail="Líquida">Líquida</button>
            <button type="button" class="chip" data-poop-detail="Dura">Dura</button>
          </div>
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" placeholder="Ej. Se aplicó crema para coceduras..." />
        </div>
      `;
    } else if (kind === 'gas') {
      titleEl.textContent = '💨 Registrar chanchos o peos';
      bodyEl.innerHTML = `
        <div class="field">
          <label>¿Qué registró después de comer?</label>
          <div class="chip-group" id="modal-gas-chips">
            <button type="button" class="chip selected" data-gas-mode="burp">💨 Se tiró chanchos</button>
            <button type="button" class="chip" data-gas-mode="gas">💨 Se tiró peos</button>
            <button type="button" class="chip" data-gas-mode="both">💨 Chanchos y peos</button>
          </div>
        </div>

        ${timeFieldHtml(nowParts.date, nowParts.time)}

        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" placeholder="Ej. 10 minutos después de la mamadera" />
        </div>
      `;
    } else if (kind === 'routine') {
      const isBath = options.routineType === 'bath';
      const todayKey = getDateKey(new Date());
      const existing = ensureDayRoutine(state.data, todayKey)[options.routineType];
      const parts = existing.timestamp ? toLocalDateTimeInputs(existing.timestamp) : nowParts;

      titleEl.textContent = isBath ? '🛁 Registrar baño diario' : '🧼 Registrar aseo diario';
      bodyEl.innerHTML = `
        ${timeFieldHtml(parts.date, parts.time, isBath ? 'Hora del baño diario' : 'Hora del aseo diario')}
        <div class="field">
          <label for="modal-note">Nota opcional</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(existing.note || '')}" placeholder="${
        isBath ? 'Ej. Agua tibia, muy relajado' : 'Ej. Carita, cremita y cambio de ropa'
      }" />
        </div>
      `;
    } else if (kind === 'edit-log-time') {
      const log = state.data.logs.find((l) => l.id === options.logId);
      if (!log) return;
      const parts = toLocalDateTimeInputs(log.timestamp);
      titleEl.textContent = '🕒 Cambiar fecha y hora del registro';
      bodyEl.innerHTML = `
        ${timeFieldHtml(parts.date, parts.time, 'Nueva fecha y hora')}
        <div class="field">
          <label for="modal-note">Nota</label>
          <input id="modal-note" class="input" type="text" value="${escapeHtml(log.note || '')}" />
        </div>
      `;
    } else if (kind === 'edit-dose-time') {
      const sched = state.data.schedules.find((s) => s.id === options.scheduleId);
      const dose = sched?.doses.find((d) => d.id === options.doseId);
      if (!sched || !dose) return;
      const parts = toLocalDateTimeInputs(dose.actualISO || new Date());
      titleEl.textContent = `💊 Confirmar hora — ${sched.name}`;
      bodyEl.innerHTML = `
        <p style="margin:0 0 12px; font-size:0.86rem; color:var(--text-secondary);">
          Dosis #${dose.index} programada para las <strong>${formatTime(dose.scheduledISO)}</strong>.
        </p>
        ${timeFieldHtml(parts.date, parts.time, 'Hora en que tomó la pastilla / dosis')}
      `;
    }

    $('log-modal-backdrop').classList.remove('hidden');
  }

  function closeLogModal() {
    $('log-modal-backdrop').classList.add('hidden');
    state.modalContext = null;
  }

  function handleLogModalSubmit(e) {
    e.preventDefault();
    const ctx = state.modalContext;
    if (!ctx) return;

    const dateStr = $('modal-date').value;
    const timeStr = $('modal-time').value;
    const timestamp = combineDateTime(dateStr, timeStr).toISOString();
    const note = $('modal-note') ? $('modal-note').value.trim() : '';

    if (ctx.kind === 'feeding') {
      const amount = $('modal-amount').value.trim();
      state.data.logs.push({
        id: uid('log'),
        type: 'feeding',
        subType: ctx.subType,
        amount,
        burp: ctx.burp,
        gas: ctx.gas,
        timestamp,
        note,
        caregiver: state.account.name,
      });
      persist();
      showToast('🍼 Alimentación registrada');
    } else if (ctx.kind === 'diaper') {
      const pee = ctx.diaperMode === 'pee' || ctx.diaperMode === 'both';
      const poop = ctx.diaperMode === 'poop' || ctx.diaperMode === 'both';
      state.data.logs.push({
        id: uid('log'),
        type: 'diaper',
        pee,
        poop,
        poopDetail: poop ? ctx.poopDetail : '',
        timestamp,
        note,
        caregiver: state.account.name,
      });
      persist();
      showToast('🧷 Cambio de pañal registrado');
    } else if (ctx.kind === 'gas') {
      const burp = ctx.gasMode === 'burp' || ctx.gasMode === 'both';
      const gas = ctx.gasMode === 'gas' || ctx.gasMode === 'both';
      state.data.logs.push({
        id: uid('log'),
        type: 'gas',
        burp,
        gas,
        timestamp,
        note,
        caregiver: state.account.name,
      });
      persist();
      showToast('💨 Chanchos / peos registrados');
    } else if (ctx.kind === 'routine') {
      markRoutine(ctx.routineType, timestamp, note);
      closeLogModal();
      return;
    } else if (ctx.kind === 'edit-log-time') {
      const log = state.data.logs.find((l) => l.id === ctx.logId);
      if (log) {
        log.timestamp = timestamp;
        log.note = note;
        if (log.type === 'routine') {
          const r = ensureDayRoutine(state.data, getDateKey(timestamp));
          r[log.routineType].done = true;
          r[log.routineType].timestamp = timestamp;
          r[log.routineType].note = note;
        }
        persist();
        showToast('🕒 Hora del registro actualizada');
      }
    } else if (ctx.kind === 'edit-dose-time') {
      markDoseStatus(ctx.scheduleId, ctx.doseId, 'taken', timestamp);
      closeLogModal();
      return;
    }

    closeLogModal();
    renderAll();
  }

  // ==========================================================================
  // Tab 2: Indicaciones Médicas y Cálculo Automático
  // ==========================================================================
  function initScheduleFormDefaults() {
    $('sched-start-date').value = getDateKey(new Date());
    $('sched-start-time').value = '03:00';
    renderSchedulePreview();
  }

  function renderSchedulePreview() {
    const dateStr = $('sched-start-date').value || getDateKey(new Date());
    const timeStr = $('sched-start-time').value || '03:00';
    const interval = Number($('sched-interval').value || 4);
    const mode = $('sched-duration-mode').value;
    const val = Number($('sched-duration-value').value || 1);

    $('sched-duration-label').textContent =
      mode === 'count' ? 'Cantidad de tomas' : 'Durante cuántos días';

    const startISO = combineDateTime(dateStr, timeStr).toISOString();
    const doses = generateDoses(startISO, interval, mode, val);
    const previewEl = $('sched-preview-times');

    if (doses.length === 0) {
      previewEl.innerHTML = `<span style="font-size:0.84rem; color:var(--text-muted);">Ingresa una hora y frecuencia válidas.</span>`;
      return;
    }

    const maxShow = 18;
    const pills = doses
      .slice(0, maxShow)
      .map(
        (d) =>
          `<span class="preview-pill">#${d.index} · ${formatShortDate(d.scheduledISO)} ${formatTime(
            d.scheduledISO
          )}</span>`
      );

    if (doses.length > maxShow) {
      pills.push(`<span class="preview-pill">+ ${doses.length - maxShow} tomas más (total: ${doses.length})</span>`);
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
      statusBadge = `<span class="status-pill done">✓ Tomada ${dose.actualISO ? formatTime(dose.actualISO) : ''}</span>`;
    } else if (dose.status === 'missed') {
      cardClass = 'missed';
      statusBadge = `<span class="status-pill overdue">✕ No tomada</span>`;
    } else if (isOverdue) {
      cardClass = 'overdue';
      statusBadge = `<span class="status-pill overdue">⚠ Atrasada (${formatDurationEs(diffMin)})</span>`;
    } else {
      statusBadge = `<span class="status-pill pending">En ${formatDurationEs(diffMin)}</span>`;
    }

    return `
      <div class="dose-card ${cardClass}">
        <div class="dose-top">
          <div>
            <div class="dose-time">${formatShortDate(dose.scheduledISO)} · ${formatTime(dose.scheduledISO)}</div>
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
              ? `<button type="button" class="btn btn-success btn-xs" data-dose-status="taken" data-sched-id="${sched.id}" data-dose-id="${dose.id}">✓ Sí, la tomó</button>
                 <button type="button" class="btn btn-secondary btn-xs" data-dose-custom-time="true" data-sched-id="${sched.id}" data-dose-id="${dose.id}" title="Marcar tomada indicando otra hora">🕒 Hora</button>`
              : ''
          }
          ${
            dose.status !== 'missed'
              ? `<button type="button" class="btn btn-danger-soft btn-xs" data-dose-status="missed" data-sched-id="${sched.id}" data-dose-id="${dose.id}">✕ No la tomó</button>`
              : ''
          }
          ${
            dose.status !== 'pending'
              ? `<button type="button" class="btn btn-ghost btn-xs" data-dose-status="pending" data-sched-id="${sched.id}" data-dose-id="${dose.id}">↺ Pendiente</button>`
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
            <div class="empty-emoji">💊</div>
            <strong>No tienes indicaciones agregadas</strong>
            <p style="margin:6px 0 0; font-size:0.86rem;">Usa el formulario de arriba para calcular automáticamente horarios de pastillas, gotas o tomas programadas.</p>
          </div>
        </div>
      `;
      return;
    }

    const nowMs = Date.now();
    container.innerHTML = schedules
      .map((sched) => {
        const total = sched.doses.length;
        const taken = sched.doses.filter((d) => d.status === 'taken').length;
        const missed = sched.doses.filter((d) => d.status === 'missed').length;
        const pct = total > 0 ? Math.round((taken / total) * 100) : 0;
        const catIcon = sched.category === 'feeding' ? '🍼' : sched.category === 'care' ? '🩺' : '💊';

        return `
          <article class="schedule-card">
            <div class="schedule-header">
              <div class="schedule-meta">
                <h4>
                  ${catIcon} ${escapeHtml(sched.name)}
                  ${sched.dosage ? `<span class="baby-pill">${escapeHtml(sched.dosage)}</span>` : ''}
                </h4>
                <p>
                  Cada <strong>${sched.intervalHours} h</strong> · Inicio: ${formatShortDate(
          sched.startISO
        )} a las ${formatTime(sched.startISO)}
                  ${sched.notes ? ` · ${escapeHtml(sched.notes)}` : ''}
                </p>
              </div>
              <button type="button" class="btn btn-danger-soft btn-xs" data-delete-schedule="${sched.id}">
                🗑️ Eliminar
              </button>
            </div>

            <div class="progress-wrap">
              <div class="progress-info">
                <span>Progreso: ${taken} de ${total} tomadas${missed > 0 ? ` (${missed} no tomadas)` : ''}</span>
                <span>${pct}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width: ${pct}%"></div>
              </div>
            </div>

            <div class="doses-grid">
              ${sched.doses.map((d) => renderDoseCardHtml(sched, d, nowMs, false)).join('')}
            </div>
          </article>
        `;
      })
      .join('');
  }

  function markDoseStatus(scheduleId, doseId, status, customISO = null) {
    const sched = state.data.schedules.find((s) => s.id === scheduleId);
    if (!sched) return;
    const dose = sched.doses.find((d) => d.id === doseId);
    if (!dose) return;

    dose.status = status;
    if (status === 'taken') {
      dose.actualISO = customISO || new Date().toISOString();
      dose.caregiver = state.account.name;
      showToast(`💊 ${sched.name} (#${dose.index}) marcada como tomada`);
    } else if (status === 'missed') {
      dose.actualISO = new Date().toISOString();
      dose.caregiver = state.account.name;
      showToast(`Indicada como NO tomada: ${sched.name} (#${dose.index})`);
    } else {
      dose.actualISO = null;
      dose.caregiver = null;
      showToast(`Dosis #${dose.index} vuelta a pendiente`);
    }

    persist();
    renderAll();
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
          <div class="empty-emoji">📅</div>
          <strong>Sin registros para esta fecha</strong>
          <p style="margin:4px 0 0; font-size:0.85rem;">Prueba otro día o cambia el filtro superior.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(renderLogItemHtml).join('');
  }

  // ==========================================================================
  // Tab 4: Recordatorios, Perfil y Respaldo
  // ==========================================================================
  function syncSettingsForms() {
    if (!state.data || !state.account) return;
    const s = state.data.settings;
    $('set-feed-enabled').checked = Boolean(s.feedReminderEnabled);
    $('set-feed-label').value = s.feedReminderLabel || 'tomar leche';
    $('set-feed-hours').value = s.feedReminderHours || 3;
    $('set-alert-window').value = s.alertWindowMinutes || 60;

    $('prof-baby-name').value = state.account.babyName || '';
    $('prof-baby-dob').value = state.account.babyDob || '';
    $('prof-user-name').value = state.account.name || '';
  }

  function renderFixedReminders() {
    const list = state.data?.settings?.fixedReminders || [];
    const container = $('fixed-reminders-list');
    if (list.length === 0) {
      container.innerHTML = `<div style="font-size:0.84rem; color:var(--text-muted); padding:6px 0;">Aún no tienes recordatorios fijos diarios.</div>`;
      return;
    }
    const todayKey = getDateKey(new Date());
    container.innerHTML = list
      .slice()
      .sort((a, b) => a.time.localeCompare(b.time))
      .map(
        (r) => `
        <div class="reminder-item">
          <div>
            <strong>⏰ ${escapeHtml(r.time)} · ${escapeHtml(r.title)}</strong>
            <div style="font-size:0.78rem; color:var(--text-secondary);">
              ${r.lastCompletedDate === todayKey ? '✓ Completado hoy' : 'Activo todos los días'}
            </div>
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

    $('btn-goto-schedules').addEventListener('click', () => switchTab('schedules'));
    $('btn-goto-history').addEventListener('click', () => switchTab('history'));
    $('btn-logout').addEventListener('click', logout);
    $('btn-open-alerts').addEventListener('click', openLoginAlertsModal);

    $('btn-toggle-theme').addEventListener('click', () => {
      const next = state.data.settings.theme === 'night' ? 'day' : 'night';
      state.data.settings.theme = next;
      applyTheme(next);
      persist();
    });

    document.querySelectorAll('[data-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.quick;
        if (kind === 'new-schedule') {
          switchTab('schedules');
          $('sched-name').focus();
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

      const timeShortcut = e.target.closest('[data-time-offset]');
      if (timeShortcut) {
        const offsetMin = Number(timeShortcut.dataset.timeOffset);
        const d = new Date(Date.now() + offsetMin * 60000);
        const parts = toLocalDateTimeInputs(d);
        $('modal-date').value = parts.date;
        $('modal-time').value = parts.time;
      }
    });

    $('close-login-alerts').addEventListener('click', closeLoginAlertsModal);
    $('ok-login-alerts').addEventListener('click', closeLoginAlertsModal);
    $('login-alerts-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'login-alerts-backdrop') closeLoginAlertsModal();
    });

    document.addEventListener('click', (e) => {
      const alertBtn = e.target.closest('[data-alert-action]');
      if (alertBtn) {
        handleAlertAction(alertBtn);
        return;
      }

      const quickRoutineModal = e.target.closest('[data-quick-routine-modal]');
      if (quickRoutineModal) {
        markRoutine(quickRoutineModal.dataset.quickRoutineModal, new Date().toISOString());
        openLoginAlertsModal();
        return;
      }

      const routineNow = e.target.closest('[data-routine-now]');
      if (routineNow) {
        markRoutine(routineNow.dataset.routineNow, new Date().toISOString());
        return;
      }

      const routineCustom = e.target.closest('[data-routine-custom]');
      if (routineCustom) {
        openLogModal('routine', { routineType: routineCustom.dataset.routineCustom });
        return;
      }

      const routineUndo = e.target.closest('[data-routine-undo]');
      if (routineUndo) {
        undoRoutine(routineUndo.dataset.routineUndo);
        return;
      }

      const hygieneChip = e.target.closest('[data-hygiene-item]');
      if (hygieneChip) {
        const todayKey = getDateKey(new Date());
        const routine = ensureDayRoutine(state.data, todayKey);
        const key = hygieneChip.dataset.hygieneItem;
        routine.hygiene.items[key] = !routine.hygiene.items[key];
        persist();
        renderRoutineCards(todayKey);
        return;
      }

      const gasToggle = e.target.closest('[data-cycle-gas]');
      if (gasToggle) {
        cycleFeedingGas(gasToggle.dataset.logId, gasToggle.dataset.cycleGas);
        return;
      }

      const editLogBtn = e.target.closest('[data-edit-log-time]');
      if (editLogBtn) {
        openLogModal('edit-log-time', { logId: editLogBtn.dataset.editLogTime });
        return;
      }

      const delLogBtn = e.target.closest('[data-delete-log]');
      if (delLogBtn) {
        const id = delLogBtn.dataset.deleteLog;
        const targetLog = state.data.logs.find((l) => l.id === id);
        if (targetLog && confirm('¿Eliminar este registro de la bitácora?')) {
          state.data.logs = state.data.logs.filter((l) => l.id !== id);
          if (targetLog.type === 'routine') {
            const r = ensureDayRoutine(state.data, getDateKey(targetLog.timestamp));
            r[targetLog.routineType].done = false;
            r[targetLog.routineType].timestamp = null;
            r[targetLog.routineType].note = '';
          }
          persist();
          renderAll();
          showToast('Registro eliminado');
        }
        return;
      }

      const doseStatusBtn = e.target.closest('[data-dose-status]');
      if (doseStatusBtn) {
        markDoseStatus(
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
        if (confirm('¿Eliminar esta indicación y todas sus tomas calculadas?')) {
          state.data.schedules = state.data.schedules.filter((s) => s.id !== delSchedBtn.dataset.deleteSchedule);
          persist();
          renderAll();
          showToast('Indicación eliminada');
        }
        return;
      }

      const delRemBtn = e.target.closest('[data-delete-reminder]');
      if (delRemBtn) {
        state.data.settings.fixedReminders = state.data.settings.fixedReminders.filter(
          (r) => r.id !== delRemBtn.dataset.deleteReminder
        );
        persist();
        renderAll();
        showToast('Recordatorio eliminado');
      }
    });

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

    $('schedule-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('sched-name').value.trim();
      const category = $('sched-category').value;
      const dosage = $('sched-dosage').value.trim();
      const intervalHours = Number($('sched-interval').value);
      const startDate = $('sched-start-date').value;
      const startTime = $('sched-start-time').value;
      const durationMode = $('sched-duration-mode').value;
      const durationValue = Number($('sched-duration-value').value);
      const notes = $('sched-notes').value.trim();

      const startISO = combineDateTime(startDate, startTime).toISOString();
      const doses = generateDoses(startISO, intervalHours, durationMode, durationValue);

      if (doses.length === 0) {
        showToast('Revisa los valores de frecuencia y duración');
        return;
      }

      state.data.schedules.unshift({
        id: uid('sched'),
        name,
        category,
        dosage,
        intervalHours,
        startISO,
        durationMode,
        durationValue,
        notes,
        createdBy: state.account.name,
        doses,
      });

      persist();
      $('sched-name').value = '';
      $('sched-dosage').value = '';
      $('sched-notes').value = '';
      renderAll();
      showToast(`💊 Indicación guardada (${doses.length} tomas calculadas)`);
    });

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

    $('feeding-reminder-form').addEventListener('submit', (e) => {
      e.preventDefault();
      state.data.settings.feedReminderEnabled = $('set-feed-enabled').checked;
      state.data.settings.feedReminderLabel = $('set-feed-label').value;
      state.data.settings.feedReminderHours = Number($('set-feed-hours').value) || 3;
      state.data.settings.alertWindowMinutes = Number($('set-alert-window').value) || 60;
      persist();
      renderLiveAlerts();
      showToast('Alerta automática de alimentación guardada');
    });

    $('fixed-reminder-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = $('rem-title').value.trim();
      const time = $('rem-time').value;
      if (!title || !time) return;
      state.data.settings.fixedReminders.push({
        id: uid('rem'),
        title,
        time,
        lastCompletedDate: null,
      });
      persist();
      $('rem-title').value = '';
      $('rem-time').value = '';
      renderAll();
      showToast('Recordatorio diario agregado');
    });

    $('profile-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const updated = updateAccountProfile(state.account.id, {
        babyName: $('prof-baby-name').value,
        babyDob: $('prof-baby-dob').value,
        name: $('prof-user-name').value,
      });
      if (updated) {
        state.account = updated;
        renderHeader();
        showToast('Perfil actualizado');
      }
    });

    $('btn-enable-notif').addEventListener('click', async () => {
      if (!('Notification' in window)) {
        showToast('Este navegador no soporta notificaciones');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        showToast('🔔 Notificaciones activadas');
      } else {
        showToast('Permiso de notificaciones denegado');
      }
    });

    $('btn-export-json').addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        account: {
          name: state.account.name,
          babyName: state.account.babyName,
          babyDob: state.account.babyDob,
        },
        data: state.data,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `respaldo-cuidado-bebe-${getDateKey(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Respaldo JSON descargado');
    });

    $('input-import-json').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed.data || !Array.isArray(parsed.data.logs)) {
          throw new Error('Formato de respaldo inválido');
        }
        state.data = parsed.data;
        persist();
        syncSettingsForms();
        renderAll();
        showToast('Respaldo importado correctamente');
      } catch {
        showToast('No se pudo importar el archivo JSON');
      } finally {
        e.target.value = '';
      }
    });
  }

  function bootstrap() {
    initAuthEvents();
    initAppEvents();

    const existing = getActiveAccount();
    if (existing) {
      enterApp(existing, true);
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
