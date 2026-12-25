// ==========================================================================
// storage.js — Bitácora compartida única de Elian y gestión de usuarios (Admin)
// ==========================================================================
(function (global) {
  'use strict';

  const CB = (global.CuidadoBebe = global.CuidadoBebe || {});
  const { uid } = CB.schedule;

  const USERS_KEY = 'elian_users_v2';
  const SESSION_KEY = 'elian_session_v2';
  const SHARED_DATA_KEY = 'elian_shared_data_v2';
  const THEME_KEY = 'elian_theme_v2';

  // Perfil fijo y único del bebé
  const BABY_PROFILE = Object.freeze({
    name: 'Elian',
  });

  async function hashPassword(password) {
    const text = `elian_salt_v2::${password}`;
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

  function getUsers() {
    try {
      const parsed = JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  }

  // Garantiza la existencia del Administrador inicial (admin / elian2026)
  async function ensureInitialAdmin() {
    const users = getUsers();
    if (users.length === 0) {
      const adminHash = await hashPassword('elian2026');
      const initialAdmin = {
        id: 'usr_admin_elian',
        username: 'admin',
        name: 'Administrador',
        role: 'admin',
        active: true,
        passwordHash: adminHash,
        createdAt: new Date().toISOString(),
      };
      saveUsers([initialAdmin]);
    }
  }

  function getDefaultSharedData() {
    return {
      baby: BABY_PROFILE.name,
      logs: [],
      dailyRoutine: {},
      schedules: [],
      settings: {
        feedReminderEnabled: true,
        feedReminderLabel: 'tomar leche',
        feedReminderHours: 3,
        alertWindowMinutes: 60,
        fixedReminders: [],
      },
    };
  }

  function loadSharedData() {
    try {
      const raw = localStorage.getItem(SHARED_DATA_KEY);
      if (!raw) return getDefaultSharedData();
      const parsed = JSON.parse(raw);
      const defaults = getDefaultSharedData();
      return {
        baby: BABY_PROFILE.name,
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
      return getDefaultSharedData();
    }
  }

  function saveSharedData(data) {
    localStorage.setItem(SHARED_DATA_KEY, JSON.stringify(data));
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

  function getSavedTheme() {
    return localStorage.getItem(THEME_KEY) === 'night' ? 'night' : 'day';
  }

  function saveTheme(theme) {
    localStorage.setItem(THEME_KEY, theme === 'night' ? 'night' : 'day');
  }

  function setSession(userId) {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ userId, loggedAt: new Date().toISOString() })
    );
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function getActiveUser() {
    try {
      const session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!session?.userId) return null;
      const user = getUsers().find((u) => u.id === session.userId);
      if (!user || !user.active) return null;
      return user;
    } catch {
      return null;
    }
  }

  async function loginUser(username, password) {
    await ensureInitialAdmin();
    const normalized = String(username || '').trim().toLowerCase();
    const user = getUsers().find((u) => u.username === normalized);
    if (!user) {
      throw new Error('Usuario o contraseña incorrectos.');
    }
    if (!user.active) {
      throw new Error('Este usuario está desactivado. Consulta al administrador.');
    }
    const hash = await hashPassword(password);
    if (user.passwordHash !== hash) {
      throw new Error('Usuario o contraseña incorrectos.');
    }
    setSession(user.id);
    return user;
  }

  // Operaciones exclusivas de Administrador
  async function createUserByAdmin(actingUser, { name, username, password, role }) {
    if (!actingUser || actingUser.role !== 'admin') {
      throw new Error('Solo el administrador puede crear usuarios.');
    }
    const normalized = String(username || '').trim().toLowerCase();
    if (!normalized || normalized.length < 2) {
      throw new Error('Ingresa un nombre de usuario válido.');
    }
    if (!password || password.length < 4) {
      throw new Error('La contraseña debe tener al menos 4 caracteres.');
    }
    const users = getUsers();
    if (users.some((u) => u.username === normalized)) {
      throw new Error('Ese usuario ya existe.');
    }
    const user = {
      id: uid('usr'),
      username: normalized,
      name: String(name || '').trim(),
      role: role === 'admin' ? 'admin' : 'caregiver',
      active: true,
      passwordHash: await hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    saveUsers(users);
    return user;
  }

  async function changeUserPasswordByAdmin(actingUser, targetUserId, newPassword) {
    if (!actingUser || actingUser.role !== 'admin') {
      throw new Error('Solo el administrador puede cambiar contraseñas.');
    }
    if (!newPassword || newPassword.length < 4) {
      throw new Error('La contraseña debe tener al menos 4 caracteres.');
    }
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target) throw new Error('Usuario no encontrado.');
    target.passwordHash = await hashPassword(newPassword);
    saveUsers(users);
    return target;
  }

  function toggleUserActiveByAdmin(actingUser, targetUserId) {
    if (!actingUser || actingUser.role !== 'admin') {
      throw new Error('Solo el administrador puede modificar usuarios.');
    }
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target) throw new Error('Usuario no encontrado.');

    if (target.role === 'admin' && target.active) {
      const otherActiveAdmins = users.filter((u) => u.role === 'admin' && u.active && u.id !== target.id);
      if (otherActiveAdmins.length === 0) {
        throw new Error('Debe permanecer al menos un administrador activo.');
      }
    }
    target.active = !target.active;
    saveUsers(users);
    return target;
  }

  function deleteUserByAdmin(actingUser, targetUserId) {
    if (!actingUser || actingUser.role !== 'admin') {
      throw new Error('Solo el administrador puede eliminar usuarios.');
    }
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target) throw new Error('Usuario no encontrado.');
    if (target.id === actingUser.id) {
      throw new Error('No puedes eliminar tu propia sesión activa.');
    }
    if (target.role === 'admin') {
      const otherAdmins = users.filter((u) => u.role === 'admin' && u.active && u.id !== target.id);
      if (otherAdmins.length === 0) {
        throw new Error('Debe existir al menos un administrador activo.');
      }
    }
    saveUsers(users.filter((u) => u.id !== targetUserId));
  }

  CB.storage = {
    BABY_PROFILE,
    ensureInitialAdmin,
    getUsers,
    saveUsers,
    loadSharedData,
    saveSharedData,
    ensureDayRoutine,
    getSavedTheme,
    saveTheme,
    loginUser,
    clearSession,
    getActiveUser,
    createUserByAdmin,
    changeUserPasswordByAdmin,
    toggleUserActiveByAdmin,
    deleteUserByAdmin,
  };
})(window);
