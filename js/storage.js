// ==========================================================================
// storage.js — Persistencia local, autenticación y datos de demostración
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});
  const { uid, getDateKey, combineDateTime, generateDoses } = CB.schedule;

  const ACCOUNTS_KEY = 'cuidado_bebe_accounts_v1';
  const SESSION_KEY = 'cuidado_bebe_session_v1';
  const DATA_PREFIX = 'cuidado_bebe_data_v1_';

  // Hash SHA-256 con respaldo seguro para contextos file:// sin crypto.subtle
  async function hashPassword(password) {
    const text = `cb_salt_v1::${password}`;
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(text);
      const buffer = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }

  function getAccounts() {
    try {
      return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
    } catch {
      return [];
    }
  }

  function saveAccounts(accounts) {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  }

  function getDefaultData() {
    return {
      logs: [],
      dailyRoutine: {},
      schedules: [],
      settings: {
        feedReminderEnabled: true,
        feedReminderLabel: 'tomar leche',
        feedReminderHours: 3,
        alertWindowMinutes: 60,
        fixedReminders: [],
        theme: 'day',
      },
    };
  }

  function loadAccountData(accountId) {
    try {
      const raw = localStorage.getItem(`${DATA_PREFIX}${accountId}`);
      if (!raw) return getDefaultData();
      const parsed = JSON.parse(raw);
      const defaults = getDefaultData();
      return {
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        dailyRoutine: parsed.dailyRoutine && typeof parsed.dailyRoutine === 'object' ? parsed.dailyRoutine : {},
        schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
        settings: {
          ...defaults.settings,
          ...(parsed.settings || {}),
          fixedReminders: Array.isArray(parsed.settings?.fixedReminders)
            ? parsed.settings.fixedReminders
            : [],
        },
      };
    } catch {
      return getDefaultData();
    }
  }

  function saveAccountData(accountId, data) {
    localStorage.setItem(`${DATA_PREFIX}${accountId}`, JSON.stringify(data));
  }

  function ensureDayRoutine(data, dateKey) {
    if (!data.dailyRoutine[dateKey]) {
      data.dailyRoutine[dateKey] = {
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
    return data.dailyRoutine[dateKey];
  }

  function setSession(accountId) {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ accountId, loggedAt: new Date().toISOString() })
    );
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function getActiveAccount() {
    try {
      const session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!session?.accountId) return null;
      return getAccounts().find((a) => a.id === session.accountId) || null;
    } catch {
      return null;
    }
  }

  async function registerAccount({ name, babyName, babyDob, email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const accounts = getAccounts();
    if (accounts.some((a) => a.email === normalizedEmail)) {
      throw new Error('Ya existe una cuenta registrada con ese correo o usuario.');
    }
    const passwordHash = await hashPassword(password);
    const account = {
      id: uid('acc'),
      email: normalizedEmail,
      name: name.trim(),
      babyName: babyName.trim(),
      babyDob: babyDob || '',
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    accounts.push(account);
    saveAccounts(accounts);
    saveAccountData(account.id, getDefaultData());
    setSession(account.id);
    return account;
  }

  async function loginAccount(email, password) {
    const normalizedEmail = email.trim().toLowerCase();
    const accounts = getAccounts();
    const account = accounts.find((a) => a.email === normalizedEmail);
    if (!account) {
      throw new Error('No encontramos una cuenta con ese correo o usuario.');
    }
    const hash = await hashPassword(password);
    if (account.passwordHash !== hash) {
      throw new Error('Contraseña incorrecta. Intenta nuevamente.');
    }
    setSession(account.id);
    return account;
  }

  function updateAccountProfile(accountId, { name, babyName, babyDob }) {
    const accounts = getAccounts();
    const idx = accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return null;
    accounts[idx] = {
      ...accounts[idx],
      name: name.trim(),
      babyName: babyName.trim(),
      babyDob: babyDob || '',
    };
    saveAccounts(accounts);
    return accounts[idx];
  }

  async function loginDemoAccount() {
    const demoEmail = 'demo@cuidadobebe.app';
    const accounts = getAccounts();
    let demo = accounts.find((a) => a.email === demoEmail);
    if (!demo) {
      const dob = new Date();
      dob.setMonth(dob.getMonth() - 4);
      demo = {
        id: 'acc_demo_bebe',
        email: demoEmail,
        name: 'Mamá (Demo)',
        babyName: 'Mateo',
        babyDob: getDateKey(dob),
        passwordHash: await hashPassword('demo1234'),
        createdAt: new Date().toISOString(),
      };
      accounts.push(demo);
      saveAccounts(accounts);
    }

    const now = new Date();
    const todayKey = getDateKey(now);

    // Última fórmula hace 2h 40m -> alerta exacta "En 20 minutos debe tomar fórmula"
    const lastFeed = new Date(now.getTime() - (2 * 60 + 40) * 60 * 1000);
    const earlierFeed = new Date(now.getTime() - (5 * 60 + 45) * 60 * 1000);
    const lastDiaper = new Date(now.getTime() - 95 * 60 * 1000);

    // Ejemplo del usuario: pastilla cada 4 horas empezando a las 03:00
    const start3am = combineDateTime(todayKey, '03:00');
    const rawDoses = generateDoses(start3am.toISOString(), 4, 'days', 1);
    const doses = rawDoses.map((d) => {
      const dTime = new Date(d.scheduledISO).getTime();
      if (dTime < now.getTime() - 45 * 60 * 1000) {
        return {
          ...d,
          status: 'taken',
          actualISO: new Date(dTime + 3 * 60 * 1000).toISOString(),
          caregiver: 'Mamá (Demo)',
        };
      }
      return d;
    });

    const soonRemDate = new Date(now.getTime() + 35 * 60 * 1000);
    const soonRemTime = `${String(soonRemDate.getHours()).padStart(2, '0')}:${String(
      soonRemDate.getMinutes()
    ).padStart(2, '0')}`;

    const demoData = {
      logs: [
        {
          id: uid('log'),
          type: 'feeding',
          subType: 'formula',
          amount: '120 ml',
          burp: 'yes',
          gas: 'pending',
          timestamp: lastFeed.toISOString(),
          note: 'Tomó muy bien, falta confirmar si se tiró peos.',
          caregiver: 'Mamá (Demo)',
        },
        {
          id: uid('log'),
          type: 'diaper',
          pee: true,
          poop: true,
          poopDetail: 'Normal / blanda',
          timestamp: lastDiaper.toISOString(),
          note: 'Cambio completo con crema.',
          caregiver: 'Papá',
        },
        {
          id: uid('log'),
          type: 'feeding',
          subType: 'pecho',
          amount: '15 min',
          burp: 'yes',
          gas: 'yes',
          timestamp: earlierFeed.toISOString(),
          note: 'Se tiró chanchos y peos sin molestia.',
          caregiver: 'Mamá (Demo)',
        },
      ],
      dailyRoutine: {
        [todayKey]: {
          bath: { done: false, timestamp: null, note: '' },
          hygiene: {
            done: true,
            timestamp: new Date(now.getTime() - 120 * 60 * 1000).toISOString(),
            note: 'Carita, ropa limpia y cremita.',
            items: {
              face: true,
              clothes: true,
              cream: true,
              nose: false,
              nails: false,
            },
          },
        },
      },
      schedules: [
        {
          id: uid('sched'),
          name: 'Pastilla indicada (cada 4h)',
          category: 'medication',
          dosage: '1/2 pastilla disuelta',
          intervalHours: 4,
          startISO: start3am.toISOString(),
          durationMode: 'days',
          durationValue: 1,
          notes: 'Indicación médica: dar cada 4 horas desde las 03:00.',
          createdBy: 'Mamá (Demo)',
          doses,
        },
      ],
      settings: {
        feedReminderEnabled: true,
        feedReminderLabel: 'tomar fórmula',
        feedReminderHours: 3,
        alertWindowMinutes: 60,
        fixedReminders: [
          {
            id: uid('rem'),
            title: 'Tomar leche / refuerzo',
            time: soonRemTime,
            lastCompletedDate: null,
          },
        ],
        theme: 'day',
      },
    };

    saveAccountData(demo.id, demoData);
    setSession(demo.id);
    return demo;
  }

  CB.storage = {
    getDefaultData,
    loadAccountData,
    saveAccountData,
    ensureDayRoutine,
    registerAccount,
    loginAccount,
    loginDemoAccount,
    updateAccountProfile,
    clearSession,
    getActiveAccount,
  };
})(window);
