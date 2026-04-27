(function () {
  const STORE_KEY = "shlen-ai-state-v4";
  const AUTH_TOKEN_KEY = "shlen-auth-token-v1";
  const THEME_KEY = "shlen-theme-v1";
  const THEME_ORDER = ["ocean", "jungle", "mist"];
  const THEME_NAMES = {
    ocean: "Ocean",
    jungle: "Jungle",
    mist: "Mist"
  };
  const DEFAULT_DAYS = 100;
  const GIFT_TARGET = 20;
  const APP_DATA_KEYS = [
    "energy",
    "aura",
    "planStartDate",
    "totalDays",
    "rewardHistory",
    "streak",
    "plannerPreferences",
    "workoutProfile",
    "workoutPlan",
    "workoutDayStatus",
    "nutritionTargets",
    "nutritionLogs",
    "reminders",
    "dietProfile",
    "dietPlan",
    "vibeState"
  ];

  const defaults = {
    energy: 0,
    aura: "Spark",
    planStartDate: utcDayKey(new Date()),
    totalDays: DEFAULT_DAYS,
    rewardHistory: [],
    streak: {
      current: 0,
      best: 0,
      lastCompletionDate: null,
      restoreCredits: 0,
      recoverable: 0,
      needsRestore: false
    },
    plannerPreferences: {
      workout: {
        level: "beginner",
        days: DEFAULT_DAYS,
        goal: "strength"
      },
      diet: {
        level: "beginner",
        days: DEFAULT_DAYS,
        goal: "lean-muscle"
      }
    },
    workoutProfile: {
      age: 17,
      gender: "male",
      weightKg: 68,
      heightCm: 172,
      goal: "strength",
      level: "beginner",
      daysPerWeek: 5,
      sessionMinutes: 60,
      equipment: "gym",
      injuryNotes: ""
    },
    workoutPlan: [],
    workoutDayStatus: {},
    nutritionTargets: {
      calories: 2400,
      protein: 130,
      carbs: 290,
      fat: 70,
      water: 2.8
    },
    nutritionLogs: {},
    reminders: {
      enabled: false,
      time: "19:00",
      permission: "default",
      lastSentDate: null
    },
    dietProfile: {
      goal: "lean-muscle",
      style: "balanced",
      mealsPerDay: 4,
      budget: "medium",
      avoid: ""
    },
    dietPlan: [],
    vibeState: {
      mood: "locked-in",
      energy: 7,
      language: "English",
      genre: "Workout",
      size: 16,
      lastProvider: "none",
      lastFetchedAt: null,
      lastPlaylists: [],
      chatHistory: []
    },
    account: {
      ownerUserId: null,
      currentUserId: null,
      users: []
    }
  };

  const state = loadState();
  const toastNode = document.querySelector("[data-toast]");
  let reminderTicker = null;
  let appDataSyncTimer = null;

  document.addEventListener("DOMContentLoaded", async function () {
    setupThemeToggle();
    applyTheme(loadTheme(), false);

    migrateAuthAndLegacyState();
    await restoreServerSession();
    ensureGuestSession();
    hydrateCurrentUserSnapshot();

    if (enforceAuthGate()) {
      return;
    }

    ensureCoreData();
    protectStreakOnLoad();
    renderSharedState();
    updateClock();
    setInterval(updateClock, 1000);
    setupAuthEntry();
    setupPlannerCards();
    setupRoadmap();
    setupProfilePage();
    setupAdminPage();
    setupServerPage();
    setupPlannerPage();
    setupDietPage();
    setupVibePage();
    renderSavedSettings();
    startReminderTicker();
  });

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      return mergeDeep(clone(defaults), saved || {});
    } catch (error) {
      return clone(defaults);
    }
  }

  function saveState() {
    persistCurrentUserSnapshot();
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    renderSharedState();
    setupAuthEntry();
    scheduleServerAppDataSync();
  }

  function mergeDeep(target, source) {
    Object.keys(source || {}).forEach(function (key) {
      const value = source[key];
      if (value && typeof value === "object" && !Array.isArray(value)) {
        target[key] = mergeDeep(target[key] || {}, value);
        return;
      }
      target[key] = value;
    });
    return target;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function utcDayKey(date) {
    return date.toISOString().slice(0, 10);
  }

  function localDayKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function parseUtcDay(dayKey) {
    return new Date(dayKey + "T00:00:00.000Z");
  }

  function daysBetween(startKey, endKey) {
    return Math.round((parseUtcDay(endKey) - parseUtcDay(startKey)) / 86400000);
  }

  function clamp(value, min, max) {
    if (Number.isNaN(value)) {
      return min;
    }
    return Math.min(Math.max(value, min), max);
  }

  function createRng(seed) {
    let value = Math.floor(seed) % 2147483647;
    if (value <= 0) {
      value += 2147483646;
    }
    return function () {
      value = (value * 16807) % 2147483647;
      return (value - 1) / 2147483646;
    };
  }

  function shuffleCopy(list, rng) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const temp = arr[i];
      arr[i] = arr[j];
      arr[j] = temp;
    }
    return arr;
  }

  function setText(selector, value) {
    document.querySelectorAll(selector).forEach(function (node) {
      node.textContent = value;
    });
  }

  function currentPlanDay() {
    const raw = daysBetween(state.planStartDate, utcDayKey(new Date())) + 1;
    return clamp(raw, 1, state.totalDays || DEFAULT_DAYS);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function getAuthToken() {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
  }

  function setAuthToken(token) {
    if (!token) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      return;
    }
    localStorage.setItem(AUTH_TOKEN_KEY, token);
  }

  function authHeaders() {
    const token = getAuthToken();
    if (!token) {
      return {};
    }
    return { Authorization: "Bearer " + token };
  }

  async function apiRequest(path, options) {
    const config = Object.assign(
      {
        method: "GET",
        headers: { "Content-Type": "application/json" }
      },
      options || {}
    );

    config.headers = Object.assign({}, config.headers || {}, authHeaders());

    const response = await fetch(path, config);
    let payload = {};
    try {
      payload = await response.json();
    } catch (error) {
      payload = {};
    }

    if (!response.ok) {
      const message = payload && payload.error ? payload.error : "Request failed";
      throw new Error(message);
    }

    return payload;
  }

  async function restoreServerSession() {
    const token = getAuthToken();
    if (!token) {
      return;
    }

    try {
      const data = await apiRequest("/api/auth/me");
      if (!data || !data.user) {
        return;
      }
      let appData = data.appData || {};
      if (!appData || Object.keys(appData).length === 0) {
        try {
          const appDataResponse = await apiRequest("/api/user-app-data");
          appData = appDataResponse.appData || {};
        } catch (error) {
          appData = {};
        }
      }
      const mapped = upsertLocalUserFromServer(data.user, appData);
      state.account.currentUserId = mapped.id;
      saveState();
    } catch (error) {
      setAuthToken("");
    }
  }

  function getCurrentUser() {
    return state.account.users.find(function (user) {
      return user.id === state.account.currentUserId;
    }) || null;
  }

  function ensureGuestSession() {
    const current = getCurrentUser();
    if (current) {
      return current;
    }

    let guest = state.account.users.find(function (user) {
      return user.role === "guest" || user.usernameLower === "guest";
    });

    if (!guest) {
      guest = createUser(
        {
          username: "guest",
          identifier: "guest@shlen.local",
          password: "guest-mode",
          name: "Guest",
          role: "guest"
        },
        appSnapshotFromState()
      );
      guest.contactDisplay = "Local device";
      guest.contactType = "local";
      guest.contactNorm = "guest-local";
      guest.planTier = "local-free";
      state.account.users.push(guest);
    }

    state.account.currentUserId = guest.id;
    saveState();
    return guest;
  }

  function upsertLocalUserFromServer(serverUser, appData) {
    const localId = "srv-" + serverUser.id;
    const existing = state.account.users.find(function (user) {
      return user.id === localId || user.usernameLower === String(serverUser.username || "").toLowerCase();
    });

    const mapped = {
      id: localId,
      username: serverUser.username,
      usernameLower: String(serverUser.username || "").toLowerCase(),
      contactDisplay: serverUser.identifier,
      contactNorm: normalizeIdentifier(serverUser.identifier).value,
      contactType: normalizeIdentifier(serverUser.identifier).type,
      password: existing ? existing.password : "server-managed",
      role: serverUser.role || "member",
      planTier: serverUser.planTier || "free",
      createdAt: serverUser.createdAt || nowIso(),
      updatedAt: nowIso(),
      profile: {
        name: serverUser.profile && serverUser.profile.name ? serverUser.profile.name : serverUser.username,
        age: serverUser.profile && serverUser.profile.age ? serverUser.profile.age : 17,
        gender: serverUser.profile && serverUser.profile.gender ? serverUser.profile.gender : "male",
        heightCm: serverUser.profile && serverUser.profile.heightCm ? serverUser.profile.heightCm : 172,
        weightKg: serverUser.profile && serverUser.profile.weightKg ? serverUser.profile.weightKg : 68,
        budget: serverUser.profile && serverUser.profile.budget ? serverUser.profile.budget : "medium",
        targets: serverUser.profile && Array.isArray(serverUser.profile.targets) ? serverUser.profile.targets : []
      },
      appData: clone(appData && Object.keys(appData).length > 0 ? appData : existing && existing.appData ? existing.appData : defaults)
    };

    if (existing) {
      const index = state.account.users.indexOf(existing);
      state.account.users[index] = mapped;
      return mapped;
    }

    state.account.users.push(mapped);
    return mapped;
  }

  function scheduleServerAppDataSync() {
    if (!getAuthToken() || !getCurrentUser()) {
      return;
    }
    if (appDataSyncTimer) {
      clearTimeout(appDataSyncTimer);
    }
    appDataSyncTimer = setTimeout(function () {
      pushAppDataToServer();
    }, 600);
  }

  async function pushAppDataToServer() {
    if (!getAuthToken() || !getCurrentUser()) {
      return;
    }
    try {
      await apiRequest("/api/user-app-data", {
        method: "PUT",
        body: JSON.stringify({
          appData: appSnapshotFromState()
        })
      });
    } catch (error) {
      // Silent to avoid noisy toasts during normal app use.
    }
  }

  function appSnapshotFromState() {
    const snapshot = {};
    APP_DATA_KEYS.forEach(function (key) {
      snapshot[key] = clone(state[key]);
    });
    return snapshot;
  }

  function applySnapshotToState(snapshot) {
    APP_DATA_KEYS.forEach(function (key) {
      state[key] = clone(snapshot && snapshot[key] != null ? snapshot[key] : defaults[key]);
    });
  }

  function persistCurrentUserSnapshot() {
    const user = getCurrentUser();
    if (!user) {
      return;
    }
    user.appData = appSnapshotFromState();
    user.updatedAt = nowIso();
  }

  function hydrateCurrentUserSnapshot() {
    const user = getCurrentUser();
    if (!user) {
      applySnapshotToState({});
      return;
    }
    applySnapshotToState(user.appData || {});
  }

  function createUser(payload, appData) {
    const contactInfo = normalizeIdentifier(payload.identifier);
    return {
      id: "u-" + Date.now() + "-" + Math.floor(Math.random() * 100000),
      username: payload.username.trim(),
      usernameLower: payload.username.trim().toLowerCase(),
      contactDisplay: payload.identifier.trim(),
      contactNorm: contactInfo.value,
      contactType: contactInfo.type,
      password: payload.password,
      role: payload.role || "member",
      planTier: payload.role === "owner" ? "owner-free" : "free",
      createdAt: nowIso(),
      updatedAt: nowIso(),
      profile: {
        name: payload.name || payload.username.trim(),
        age: 17,
        gender: "male",
        heightCm: 172,
        weightKg: 68,
        budget: "medium",
        targets: []
      },
      appData: clone(appData || defaults)
    };
  }

  function normalizeIdentifier(identifier) {
    const raw = String(identifier || "").trim();
    if (/@/.test(raw)) {
      return { type: "email", value: raw.toLowerCase() };
    }
    const digits = raw.replace(/\D/g, "");
    return { type: "phone", value: digits };
  }

  function findUserByIdentifier(identifier) {
    const normalized = normalizeIdentifier(identifier);
    return state.account.users.find(function (user) {
      return user.contactNorm === normalized.value || user.usernameLower === String(identifier).trim().toLowerCase();
    }) || null;
  }

  function migrateAuthAndLegacyState() {
    state.totalDays = clamp(Number(state.totalDays || DEFAULT_DAYS), 7, 365);
    state.plannerPreferences.workout.days = clamp(Number(state.plannerPreferences.workout.days || state.totalDays), 7, 365);
    state.plannerPreferences.diet.days = clamp(Number(state.plannerPreferences.diet.days || state.totalDays), 7, 365);
    state.workoutProfile.goal = state.workoutProfile.goal || state.plannerPreferences.workout.goal;
    state.workoutProfile.level = state.workoutProfile.level || state.plannerPreferences.workout.level;
    state.dietProfile.goal = state.dietProfile.goal || state.plannerPreferences.diet.goal;

    if (!Array.isArray(state.account.users)) {
      state.account.users = [];
    }
    if (state.account.users.length === 0) {
      const owner = createUser(
        {
          username: "owner",
          identifier: "owner@shlen.local",
          password: "owner-mode",
          name: "Shlen Owner",
          role: "owner"
        },
        appSnapshotFromState()
      );
      state.account.users.push(owner);
      state.account.ownerUserId = owner.id;
    }

    saveState();
  }

  function enforceAuthGate() {
    const page = document.body.dataset.page;
    if (page === "admin" || page === "server") {
      window.location.href = "index.html";
      return true;
    }
    return false;
  }

  function ensureCoreData() {
    if (!Array.isArray(state.workoutPlan) || state.workoutPlan.length !== state.totalDays) {
      state.workoutPlan = generateUniqueWorkoutPlan(state.workoutProfile, state.totalDays, state.workoutPlan);
      state.workoutDayStatus = {};
      state.planStartDate = utcDayKey(new Date());
    }

    if (!Array.isArray(state.dietPlan) || state.dietPlan.length === 0) {
      state.dietPlan = generateUniqueDietPlan(state.dietProfile, state.dietPlan);
    }

    if (!state.nutritionTargets || !state.nutritionTargets.calories) {
      state.nutritionTargets = buildNutritionTargets(effectivePersona());
    }

    saveState();
  }

  function protectStreakOnLoad() {
    if (!state.streak.lastCompletionDate || state.streak.current <= 0) {
      return;
    }

    const gap = daysBetween(state.streak.lastCompletionDate, utcDayKey(new Date()));
    if (gap <= 1) {
      return;
    }

    if (!state.streak.needsRestore) {
      state.streak.recoverable = state.streak.current;
      state.streak.needsRestore = true;
    }

    state.streak.current = 0;
    saveState();
  }

  function renderSharedState() {
    const giftProgress = Math.min((state.energy % GIFT_TARGET) / GIFT_TARGET, 1);
    setText("[data-energy-count]", state.energy);
    setText("[data-streak-count]", state.streak.current);
    setText("[data-best-streak]", state.streak.best);
    setText("[data-recoverable-streak]", state.streak.recoverable);
    setText("[data-aura]", state.aura);
    setText("[data-current-day]", currentPlanDay());
    setText("[data-total-days]", state.totalDays);
    setText("[data-gift-left]", GIFT_TARGET - (state.energy % GIFT_TARGET));
    setText("[data-restore-credits]", state.streak.restoreCredits);
    document.querySelectorAll("[data-gift-progress]").forEach(function (node) {
      node.style.width = Math.round(giftProgress * 100) + "%";
    });
  }

  function updateClock() {
    const now = new Date();
    const utcTime = new Intl.DateTimeFormat("en", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "UTC"
    }).format(now);
    const localDate = new Intl.DateTimeFormat("en", {
      weekday: "short",
      day: "2-digit",
      month: "short"
    }).format(now);
    setText("[data-world-clock]", "UTC " + utcTime);
    setText("[data-local-date]", localDate);
  }

  function setupAuthEntry() {
    const user = getCurrentUser();
    document.querySelectorAll("[data-auth-entry]").forEach(function (node) {
      if (user && user.role === "guest") {
        node.textContent = "Guest";
      } else if (user) {
        node.textContent = "@" + user.username;
      } else {
        node.textContent = "Guest";
      }
      node.setAttribute("href", "profile.html");
    });
  }

  function setupThemeToggle() {
    const actions = document.querySelector(".topActions");
    if (actions && !actions.querySelector("[data-theme-toggle]")) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "themeBtn";
      button.setAttribute("data-theme-toggle", "");
      button.setAttribute("aria-label", "Change color theme");
      button.innerHTML = "<span class='themeSwatch' aria-hidden='true'></span><span data-theme-label>Theme</span>";
      actions.insertBefore(button, actions.firstChild || null);
    }

    document.querySelectorAll("[data-theme-toggle]").forEach(function (button) {
      button.addEventListener("click", function () {
        const current = loadTheme();
        const index = THEME_ORDER.indexOf(current);
        const next = THEME_ORDER[(index + 1 + THEME_ORDER.length) % THEME_ORDER.length];
        applyTheme(next, true);
      });
    });
  }

  function loadTheme() {
    const raw = String(localStorage.getItem(THEME_KEY) || "").trim().toLowerCase();
    if (THEME_ORDER.includes(raw)) {
      return raw;
    }
    return THEME_ORDER[0];
  }

  function applyTheme(theme, showFeedback) {
    const nextTheme = THEME_ORDER.includes(theme) ? theme : THEME_ORDER[0];
    document.body.dataset.theme = nextTheme;
    localStorage.setItem(THEME_KEY, nextTheme);
    document.querySelectorAll("[data-theme-label]").forEach(function (node) {
      node.textContent = THEME_NAMES[nextTheme] || "Theme";
    });
    if (showFeedback) {
      showToast("Theme switched to " + (THEME_NAMES[nextTheme] || nextTheme) + ".");
    }
  }

  function setupPlannerCards() {
    document.querySelectorAll("[data-planner-card]").forEach(function (card) {
      const kind = card.dataset.plannerCard;
      const prefs = state.plannerPreferences[kind];
      const daysInput = card.querySelector("[data-days-input]");
      const goalSelect = card.querySelector("[data-goal-select]");
      const submitButton = card.querySelector("[data-plan-submit]");

      if (daysInput) {
        daysInput.value = prefs.days;
      }
      if (goalSelect) {
        goalSelect.value = prefs.goal;
      }

      card.querySelectorAll("[data-level]").forEach(function (button) {
        const selected = button.dataset.level === prefs.level;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
        button.addEventListener("click", function () {
          card.querySelectorAll("[data-level]").forEach(function (item) {
            item.classList.remove("selected");
            item.setAttribute("aria-pressed", "false");
          });
          button.classList.add("selected");
          button.setAttribute("aria-pressed", "true");
        });
      });

      if (!submitButton) {
        return;
      }

      submitButton.addEventListener("click", function () {
        const selectedLevel = card.querySelector("[data-level].selected");
        const days = clamp(Number(daysInput.value || DEFAULT_DAYS), 7, 365);
        const level = selectedLevel ? selectedLevel.dataset.level : "beginner";
        const goal = goalSelect.value;

        state.plannerPreferences[kind] = {
          level: level,
          days: days,
          goal: goal
        };

        if (kind === "workout") {
          state.totalDays = days;
          state.workoutProfile.level = level;
          state.workoutProfile.goal = goal;
          state.workoutPlan = generateUniqueWorkoutPlan(effectivePersona(), state.totalDays, state.workoutPlan);
          state.workoutDayStatus = {};
          state.planStartDate = utcDayKey(new Date());
          state.nutritionTargets = buildNutritionTargets(effectivePersona());
        } else {
          state.dietProfile.goal = goal;
          state.dietPlan = generateUniqueDietPlan(state.dietProfile, state.dietPlan);
        }

        saveState();
        showToast(kind === "workout" ? "Workout plan refreshed by AI." : "Diet plan refreshed by AI.");
        setTimeout(function () {
          window.location.href = kind === "workout" ? "planner.html" : "diet.html";
        }, 230);
      });
    });
  }

  function setupRoadmap() {
    const toggle = document.querySelector("[data-roadmap-toggle]");
    const panel = document.querySelector("[data-roadmap-panel]");
    const grid = document.querySelector("[data-roadmap-days]");
    if (!toggle || !panel || !grid) {
      return;
    }

    renderHomeRoadmap(grid);
    toggle.addEventListener("click", function () {
      const open = !panel.hidden;
      panel.hidden = open;
      toggle.setAttribute("aria-expanded", String(!open));
      toggle.textContent = open ? "Open" : "Hide";
    });
  }

  function renderHomeRoadmap(grid) {
    const day = currentPlanDay();
    const total = Math.max(state.totalDays, DEFAULT_DAYS);
    const fragment = document.createDocumentFragment();
    grid.textContent = "";
    for (let i = 1; i <= total; i += 1) {
      const chip = document.createElement("span");
      chip.className = "dayChip";
      chip.textContent = i;
      if (i < day) {
        chip.classList.add("past");
      }
      if (i === day) {
        chip.classList.add("current");
      }
      fragment.appendChild(chip);
    }
    grid.appendChild(fragment);
  }

  function readInput(selector) {
    const node = document.querySelector(selector);
    return String(node ? node.value : "").trim();
  }

  function setupProfilePage() {
    if (document.body.dataset.page !== "profile") {
      return;
    }

    const user = ensureGuestSession();

    renderProfilePage();

    const saveButton = document.querySelector("[data-save-profile]");
    if (saveButton) {
      saveButton.addEventListener("click", async function () {
        const profile = user.profile;
        profile.name = readInput("[data-profile-input='name']") || profile.name;
        profile.age = clamp(Number(readInput("[data-profile-input='age']") || profile.age), 13, 80);
        profile.gender = readInput("[data-profile-input='gender']") || profile.gender;
        profile.heightCm = clamp(Number(readInput("[data-profile-input='heightCm']") || profile.heightCm), 130, 230);
        profile.weightKg = clamp(Number(readInput("[data-profile-input='weightKg']") || profile.weightKg), 35, 220);
        profile.budget = readInput("[data-profile-input='budget']") || profile.budget;

        syncWorkoutProfileFromAccount();
        state.nutritionTargets = buildNutritionTargets(effectivePersona());
        state.dietProfile.budget = profile.budget || state.dietProfile.budget;
        saveState();
        await pushProfileToServer();
        renderProfilePage();
        showToast("Profile saved.");
      });
    }

    const addTarget = document.querySelector("[data-add-target]");
    if (addTarget) {
      addTarget.addEventListener("click", async function () {
        const input = document.querySelector("[data-target-input]");
        const text = String(input ? input.value : "").trim();
        if (!text) {
          showToast("Write a target before adding.");
          return;
        }
        if (user.profile.targets.includes(text)) {
          showToast("Target already exists.");
          return;
        }
        user.profile.targets.push(text);
        if (input) {
          input.value = "";
        }
        saveState();
        await addTargetToServer(text);
        renderProfileTargets();
        renderProfilePageMeta();
        showToast("Target added to your profile vault.");
      });
    }

    const logoutButton = document.querySelector("[data-logout-user]");
    if (logoutButton) {
      logoutButton.addEventListener("click", async function () {
        persistCurrentUserSnapshot();
        await apiLogoutSafe();
        setAuthToken("");
        state.account.currentUserId = null;
        ensureGuestSession();
        saveState();
        showToast("Switched to guest mode.");
        setTimeout(function () {
          window.location.href = "profile.html";
        }, 260);
      });
    }

  }

  function setupAdminPage() {
    if (document.body.dataset.page !== "admin") {
      return;
    }
    window.location.href = "index.html";
  }

  function setupServerPage() {
    if (document.body.dataset.page !== "server") {
      return;
    }
    window.location.href = "index.html";
  }

  async function loadServerConsole() {
    setText("[data-server-origin]", window.location.origin);
    setText("[data-server-store]", "server-data/store.json");
    const healthNode = document.querySelector("[data-server-health]");
    const usersNode = document.querySelector("[data-server-users]");
    const auditNode = document.querySelector("[data-server-audit]");
    if (healthNode) {
      healthNode.textContent = "Checking...";
    }
    if (usersNode) {
      usersNode.textContent = "Checking...";
    }
    if (auditNode) {
      auditNode.textContent = "Loading...";
    }
    try {
      const health = await apiRequest("/api/health");
      if (healthNode) {
        healthNode.textContent = "Online | " + health.at;
      }
    } catch (error) {
      if (healthNode) {
        healthNode.textContent = "Offline";
      }
    }
    try {
      const usersData = await apiRequest("/api/admin/users");
      const users = Array.isArray(usersData.users) ? usersData.users : [];
      if (usersNode) {
        usersNode.textContent = String(users.length);
      }
    } catch (error) {
      if (usersNode) {
        usersNode.textContent = "n/a";
      }
    }
    try {
      const auditData = await apiRequest("/api/admin/audit");
      const events = Array.isArray(auditData.events) ? auditData.events : [];
      if (auditNode) {
        if (events.length === 0) {
          auditNode.textContent = "No recent events.";
        } else {
          auditNode.textContent = events
            .slice(0, 18)
            .map(function (item) {
              return item.at + " | " + item.type;
            })
            .join("\n");
        }
      }
    } catch (error) {
      if (auditNode) {
        auditNode.textContent = "Unable to load audit log.";
      }
    }
  }

  function renderProfilePage() {
    const user = getCurrentUser();
    if (!user) {
      return;
    }

    setText("[data-profile-username]", "@" + user.username);
    setText("[data-profile-contact]", user.contactDisplay);

    setInputValue("[data-profile-input='name']", user.profile.name);
    setInputValue("[data-profile-input='age']", user.profile.age);
    setInputValue("[data-profile-input='gender']", user.profile.gender);
    setInputValue("[data-profile-input='heightCm']", user.profile.heightCm);
    setInputValue("[data-profile-input='weightKg']", user.profile.weightKg);
    setInputValue("[data-profile-input='budget']", user.profile.budget || "medium");

    renderProfileTargets();
    renderProfilePageMeta();
  }

  function renderProfileTargets() {
    const user = getCurrentUser();
    const list = document.querySelector("[data-target-list]");
    if (!user || !list) {
      return;
    }

    list.textContent = "";
    if (!Array.isArray(user.profile.targets) || user.profile.targets.length === 0) {
      const empty = document.createElement("span");
      empty.className = "miniCopy";
      empty.textContent = "No targets saved yet.";
      list.appendChild(empty);
      return;
    }

    user.profile.targets.forEach(function (target, index) {
      const tag = document.createElement("span");
      tag.className = "targetTag";
      tag.textContent = target;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "x";
      remove.setAttribute("aria-label", "Remove target");
      remove.addEventListener("click", async function () {
        user.profile.targets.splice(index, 1);
        saveState();
        await removeTargetFromServer(target);
        renderProfileTargets();
        renderProfilePageMeta();
      });

      tag.appendChild(remove);
      list.appendChild(tag);
    });
  }

  function renderProfilePageMeta() {
    const user = getCurrentUser();
    if (!user) {
      return;
    }
    setText("[data-profile-target-count]", user.profile.targets.length);
    setText("[data-profile-tier]", prettify(user.planTier || "free"));
    setText("[data-profile-reminder]", state.reminders.enabled ? "On" : "Off");
    setText("[data-profile-remembered]", state.account.currentUserId ? "Yes" : "No");
  }

  async function pushProfileToServer() {
    const user = getCurrentUser();
    if (!user || !getAuthToken()) {
      return;
    }
    try {
      await apiRequest("/api/profile", {
        method: "PUT",
        body: JSON.stringify({
          profile: clone(user.profile)
        })
      });
    } catch (error) {
      showToast("Profile saved locally. Backend sync pending.");
    }
  }

  async function addTargetToServer(target) {
    if (!getAuthToken()) {
      return;
    }
    try {
      await apiRequest("/api/profile/targets", {
        method: "POST",
        body: JSON.stringify({ target: target })
      });
    } catch (error) {
      showToast("Target saved locally. Backend sync pending.");
    }
  }

  async function removeTargetFromServer(target) {
    if (!getAuthToken()) {
      return;
    }
    try {
      await apiRequest("/api/profile/targets", {
        method: "DELETE",
        body: JSON.stringify({ target: target })
      });
    } catch (error) {
      showToast("Target removed locally. Backend sync pending.");
    }
  }

  async function apiLogoutSafe() {
    if (!getAuthToken()) {
      return;
    }
    try {
      await apiRequest("/api/auth/logout", {
        method: "POST"
      });
    } catch (error) {
      // Ignore network errors during logout.
    }
  }

  async function loadOwnerUsersPanel() {
    const panel = document.querySelector("[data-owner-panel]");
    const list = document.querySelector("[data-owner-users]");
    const user = getCurrentUser();
    if (!panel || !list) {
      return;
    }

    if (!user || user.role !== "owner") {
      panel.hidden = true;
      return;
    }

    panel.hidden = false;
    if (!getAuthToken()) {
      list.textContent = "Owner session token missing. Log in again.";
      return;
    }

    list.textContent = "Loading users...";
    try {
      const data = await apiRequest("/api/admin/users");
      const users = Array.isArray(data.users) ? data.users : [];
      if (users.length === 0) {
        list.textContent = "No members registered yet.";
        return;
      }

      list.textContent = "";
      users.forEach(function (item) {
        const row = document.createElement("article");
        row.className = "mealItem";
        row.innerHTML =
          "<div><strong>@" + item.username + "</strong><small>" + item.identifier + " | " + prettify(item.planTier || "free") + "</small></div>" +
          "<button class='miniGhost' type='button'>" + (item.profile && item.profile.targets ? item.profile.targets.length : 0) + " targets</button>";
        list.appendChild(row);
      });
    } catch (error) {
      list.textContent = "Backend unavailable or unauthorized.";
    }
  }

  function syncWorkoutProfileFromAccount() {
    const user = getCurrentUser();
    if (!user) {
      return;
    }
    state.workoutProfile.age = clamp(Number(user.profile.age || state.workoutProfile.age), 13, 80);
    state.workoutProfile.gender = user.profile.gender || state.workoutProfile.gender;
    state.workoutProfile.heightCm = clamp(Number(user.profile.heightCm || state.workoutProfile.heightCm), 130, 230);
    state.workoutProfile.weightKg = clamp(Number(user.profile.weightKg || state.workoutProfile.weightKg), 35, 220);
    state.dietProfile.budget = user.profile.budget || state.dietProfile.budget;
  }

  function effectivePersona() {
    const user = getCurrentUser();
    if (!user) {
      return clone(state.workoutProfile);
    }
    return {
      age: clamp(Number(user.profile.age || state.workoutProfile.age), 13, 80),
      gender: user.profile.gender || state.workoutProfile.gender,
      weightKg: clamp(Number(user.profile.weightKg || state.workoutProfile.weightKg), 35, 220),
      heightCm: clamp(Number(user.profile.heightCm || state.workoutProfile.heightCm), 130, 230),
      goal: state.workoutProfile.goal,
      level: state.workoutProfile.level,
      daysPerWeek: state.workoutProfile.daysPerWeek,
      sessionMinutes: state.workoutProfile.sessionMinutes,
      equipment: state.workoutProfile.equipment,
      injuryNotes: state.workoutProfile.injuryNotes
    };
  }

  function setupPlannerPage() {
    if (document.body.dataset.page !== "planner") {
      return;
    }

    syncWorkoutProfileFromAccount();
    bindWorkoutProfileForm();
    bindWorkoutButtons();
    bindNutritionControls();
    bindReminderControls();
    bindWorkoutModal();
    renderPlannerPage();
  }

  function bindWorkoutProfileForm() {
    document.querySelectorAll("[data-profile-field]").forEach(function (input) {
      const key = input.dataset.profileField;
      input.value = state.workoutProfile[key] == null ? "" : state.workoutProfile[key];

      input.addEventListener("change", function () {
        state.workoutProfile[key] = readWorkoutField(key, input.value);
        if (key === "goal") {
          state.plannerPreferences.workout.goal = state.workoutProfile.goal;
        }
        if (key === "level") {
          state.plannerPreferences.workout.level = state.workoutProfile.level;
        }
        saveState();
      });
    });
  }

  function readWorkoutField(key, raw) {
    const numericFields = ["age", "weightKg", "heightCm", "daysPerWeek", "sessionMinutes"];
    if (numericFields.includes(key)) {
      const value = Number(raw);
      if (key === "age") {
        return clamp(value, 13, 80);
      }
      if (key === "weightKg") {
        return clamp(value, 35, 220);
      }
      if (key === "heightCm") {
        return clamp(value, 130, 230);
      }
      if (key === "daysPerWeek") {
        return clamp(value, 3, 6);
      }
      if (key === "sessionMinutes") {
        return clamp(value, 25, 120);
      }
      return value;
    }
    return String(raw || "").trim();
  }

  function bindWorkoutButtons() {
    document.querySelectorAll("[data-generate-workout]").forEach(function (button) {
      button.addEventListener("click", function () {
        state.workoutPlan = generateUniqueWorkoutPlan(effectivePersona(), state.totalDays, state.workoutPlan);
        state.workoutDayStatus = {};
        state.planStartDate = utcDayKey(new Date());
        state.nutritionTargets = buildNutritionTargets(effectivePersona());
        saveState();
        renderPlannerPage();
        showToast("New randomized workout plan generated.");
      });
    });

    const doneButton = document.querySelector("[data-mark-day-done]");
    if (doneButton) {
      doneButton.addEventListener("click", markCurrentDayComplete);
    }

    const toggle = document.querySelector("[data-plan-toggle]");
    if (toggle) {
      toggle.addEventListener("click", function () {
        const panel = document.querySelector("[data-plan-panel]");
        const open = !panel.hidden;
        panel.hidden = open;
        toggle.setAttribute("aria-expanded", String(!open));
        toggle.textContent = open ? "Open full map" : "Hide full map";
      });
    }

    const restoreButton = document.querySelector("[data-restore-streak]");
    if (restoreButton) {
      restoreButton.addEventListener("click", restoreStreak);
    }

    const copyButton = document.querySelector("[data-copy-report]");
    if (copyButton) {
      copyButton.addEventListener("click", copyDailySummary);
    }
  }

  function generateUniqueWorkoutPlan(profile, totalDays, previousPlan) {
    const oldSignature = workoutSignature(previousPlan || []);
    let selected = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const seed = Date.now() + Math.floor(Math.random() * 1000000) + attempt * 997;
      const candidate = buildWorkoutPlan(profile, totalDays, seed);
      if (workoutSignature(candidate) !== oldSignature || attempt === 4) {
        selected = candidate;
        break;
      }
    }
    return selected;
  }

  function buildWorkoutPlan(profile, totalDays, seed) {
    const rng = createRng(seed || Date.now());
    const baseTemplates = workoutTemplates(profile.goal);
    let templates = shuffleCopy(baseTemplates, rng);
    const plan = [];
    let trainingIndex = 0;

    for (let day = 1; day <= totalDays; day += 1) {
      const weekSlot = (day - 1) % 7;
      const trainToday = weekSlot < clamp(Number(profile.daysPerWeek || 5), 3, 6);

      if (!trainToday) {
        plan.push({
          day: day,
          title: "Recovery and Mobility",
          focus: "Active recovery",
          intensity: "Low",
          duration: 28 + Math.floor(rng() * 12),
          exercises: [
            { name: "Mobility flow", sets: 1, reps: "15 min" },
            { name: "Core breathing", sets: 2, reps: "8 slow reps" },
            { name: "Brisk walk", sets: 1, reps: "20 min" }
          ]
        });
        continue;
      }

      if (trainingIndex > 0 && trainingIndex % templates.length === 0) {
        templates = shuffleCopy(baseTemplates, rng);
      }

      const template = templates[trainingIndex % templates.length];
      const sortedExercises = shuffleCopy(template.exercises, rng).slice(0, 4);
      const exercises = sortedExercises.map(function (exercise) {
        return adaptExercise(exercise, profile, rng);
      });

      plan.push({
        day: day,
        title: template.title,
        focus: template.focus,
        intensity: levelLabel(profile.level),
        duration: clamp(Number(profile.sessionMinutes || 60), 25, 120),
        exercises: exercises
      });
      trainingIndex += 1;
    }

    return plan;
  }

  function workoutSignature(plan) {
    return (plan || [])
      .slice(0, 18)
      .map(function (day) {
        const first = day.exercises && day.exercises[0] ? day.exercises[0].name : "";
        return day.title + ":" + first;
      })
      .join("|");
  }

  function workoutTemplates(goal) {
    const library = {
      strength: [
        {
          title: "Upper Push Strength",
          focus: "Chest / Shoulders / Triceps",
          exercises: [
            { name: "Barbell bench press", sets: 4, reps: "5" },
            { name: "Incline dumbbell press", sets: 3, reps: "6-8" },
            { name: "Overhead press", sets: 3, reps: "6" },
            { name: "Cable triceps pressdown", sets: 3, reps: "10-12" },
            { name: "Close grip push-up", sets: 3, reps: "12" }
          ]
        },
        {
          title: "Lower Body Strength",
          focus: "Quads / Glutes / Core",
          exercises: [
            { name: "Back squat", sets: 4, reps: "5" },
            { name: "Romanian deadlift", sets: 3, reps: "6-8" },
            { name: "Walking lunges", sets: 3, reps: "10 each leg" },
            { name: "Leg extension", sets: 3, reps: "12" },
            { name: "Plank hold", sets: 3, reps: "45 sec" }
          ]
        },
        {
          title: "Upper Pull Strength",
          focus: "Back / Biceps",
          exercises: [
            { name: "Deadlift", sets: 3, reps: "4-5" },
            { name: "Weighted pull-up", sets: 3, reps: "5-8" },
            { name: "Chest supported row", sets: 3, reps: "8" },
            { name: "Face pull", sets: 3, reps: "14" },
            { name: "Hammer curl", sets: 3, reps: "10" }
          ]
        },
        {
          title: "Power and Core",
          focus: "Power output",
          exercises: [
            { name: "Trap bar jump", sets: 4, reps: "4" },
            { name: "Kettlebell swing", sets: 4, reps: "12" },
            { name: "Pallof press", sets: 3, reps: "12 each side" },
            { name: "Sled push", sets: 5, reps: "20 m" },
            { name: "Farmer carry", sets: 3, reps: "30 m" }
          ]
        },
        {
          title: "Full Body Strength",
          focus: "Compound volume",
          exercises: [
            { name: "Front squat", sets: 4, reps: "6" },
            { name: "Dumbbell incline bench", sets: 3, reps: "8" },
            { name: "Barbell row", sets: 3, reps: "8" },
            { name: "Hip thrust", sets: 3, reps: "10" },
            { name: "Cable crunch", sets: 3, reps: "12" }
          ]
        }
      ],
      "lean-muscle": [
        {
          title: "Push Hypertrophy",
          focus: "Upper body growth",
          exercises: [
            { name: "Dumbbell bench press", sets: 4, reps: "8-10" },
            { name: "Incline machine press", sets: 3, reps: "10-12" },
            { name: "Lateral raise", sets: 4, reps: "12-15" },
            { name: "Cable fly", sets: 3, reps: "14" },
            { name: "Overhead triceps extension", sets: 3, reps: "12" }
          ]
        },
        {
          title: "Leg Hypertrophy",
          focus: "Lower body growth",
          exercises: [
            { name: "Leg press", sets: 4, reps: "10-12" },
            { name: "Romanian deadlift", sets: 3, reps: "10" },
            { name: "Bulgarian split squat", sets: 3, reps: "10 each leg" },
            { name: "Hamstring curl", sets: 3, reps: "12" },
            { name: "Hanging knee raise", sets: 3, reps: "12" }
          ]
        },
        {
          title: "Pull Hypertrophy",
          focus: "Back detail",
          exercises: [
            { name: "Lat pulldown", sets: 4, reps: "10" },
            { name: "Seated cable row", sets: 3, reps: "10-12" },
            { name: "Rear delt fly", sets: 3, reps: "14" },
            { name: "Straight arm pulldown", sets: 3, reps: "12" },
            { name: "EZ bar curl", sets: 3, reps: "12" }
          ]
        },
        {
          title: "Core and Conditioning",
          focus: "Midline + engine",
          exercises: [
            { name: "Treadmill incline walk", sets: 1, reps: "20 min" },
            { name: "Ab wheel rollout", sets: 3, reps: "10" },
            { name: "Cable chop", sets: 3, reps: "12 each side" },
            { name: "Battle ropes", sets: 6, reps: "20 sec" },
            { name: "Dead bug", sets: 3, reps: "10 each side" }
          ]
        },
        {
          title: "Full Pump Session",
          focus: "Total body volume",
          exercises: [
            { name: "Goblet squat", sets: 3, reps: "12" },
            { name: "Push-up", sets: 3, reps: "12-15" },
            { name: "Dumbbell row", sets: 3, reps: "12 each side" },
            { name: "Face pull", sets: 3, reps: "15" },
            { name: "Seated calf raise", sets: 3, reps: "14" }
          ]
        }
      ],
      "fat-loss": [
        {
          title: "Metabolic Circuit",
          focus: "Calorie burn",
          exercises: [
            { name: "Bodyweight squat", sets: 4, reps: "20" },
            { name: "Push-up", sets: 4, reps: "12" },
            { name: "Mountain climber", sets: 4, reps: "30 sec" },
            { name: "Row erg", sets: 4, reps: "250 m" },
            { name: "Jump rope", sets: 4, reps: "60 sec" }
          ]
        },
        {
          title: "Lower Burn",
          focus: "Leg endurance",
          exercises: [
            { name: "Goblet squat", sets: 4, reps: "15" },
            { name: "Step-up", sets: 3, reps: "12 each leg" },
            { name: "Kettlebell deadlift", sets: 3, reps: "15" },
            { name: "Bike sprint", sets: 8, reps: "20 sec" },
            { name: "Plank hold", sets: 3, reps: "40 sec" }
          ]
        },
        {
          title: "Upper Burn",
          focus: "Upper tone",
          exercises: [
            { name: "Incline push-up", sets: 4, reps: "15" },
            { name: "Single arm row", sets: 4, reps: "12 each side" },
            { name: "Medicine ball slam", sets: 4, reps: "12" },
            { name: "Jump rope", sets: 5, reps: "60 sec" },
            { name: "Band pull-apart", sets: 3, reps: "16" }
          ]
        },
        {
          title: "HIIT and Core",
          focus: "Conditioning",
          exercises: [
            { name: "Assault bike", sets: 10, reps: "15 sec" },
            { name: "Russian twist", sets: 4, reps: "20" },
            { name: "Plank shoulder tap", sets: 3, reps: "24" },
            { name: "Walking cool down", sets: 1, reps: "12 min" },
            { name: "Bird dog", sets: 3, reps: "10 each side" }
          ]
        },
        {
          title: "Full Body Flow",
          focus: "Steady burn",
          exercises: [
            { name: "Dumbbell thruster", sets: 4, reps: "12" },
            { name: "TRX row", sets: 4, reps: "12" },
            { name: "Walking lunge", sets: 3, reps: "14 each leg" },
            { name: "Farmer carry", sets: 3, reps: "25 m" },
            { name: "Mountain climber", sets: 3, reps: "30 sec" }
          ]
        }
      ],
      athletic: [
        {
          title: "Speed and Power",
          focus: "Explosive output",
          exercises: [
            { name: "Box jump", sets: 5, reps: "5" },
            { name: "Hang clean pull", sets: 4, reps: "4" },
            { name: "Sprint run", sets: 8, reps: "40 m" },
            { name: "Med ball throw", sets: 4, reps: "8" },
            { name: "Skater hop", sets: 4, reps: "10 each side" }
          ]
        },
        {
          title: "Strength Base",
          focus: "Compound strength",
          exercises: [
            { name: "Front squat", sets: 4, reps: "5" },
            { name: "Bench press", sets: 4, reps: "5" },
            { name: "Pendlay row", sets: 4, reps: "6" },
            { name: "Pallof press", sets: 3, reps: "12" },
            { name: "Chin-up", sets: 4, reps: "6-8" }
          ]
        },
        {
          title: "Agility and Core",
          focus: "Movement quality",
          exercises: [
            { name: "Ladder drill", sets: 6, reps: "1 pass" },
            { name: "Skater hop", sets: 4, reps: "10 each side" },
            { name: "Bear crawl", sets: 4, reps: "20 m" },
            { name: "Dead bug", sets: 3, reps: "10 each side" },
            { name: "Side plank", sets: 3, reps: "30 sec each side" }
          ]
        },
        {
          title: "Conditioning Engine",
          focus: "Work capacity",
          exercises: [
            { name: "Row erg", sets: 5, reps: "500 m" },
            { name: "Kettlebell swing", sets: 5, reps: "15" },
            { name: "Burpee broad jump", sets: 4, reps: "8" },
            { name: "Bike cool down", sets: 1, reps: "10 min" },
            { name: "Sled drag", sets: 4, reps: "25 m" }
          ]
        },
        {
          title: "Hybrid Full Body",
          focus: "Athletic blend",
          exercises: [
            { name: "Trap bar deadlift", sets: 4, reps: "5" },
            { name: "Landmine press", sets: 3, reps: "8 each side" },
            { name: "Chin-up", sets: 4, reps: "6-8" },
            { name: "Sled drag", sets: 4, reps: "25 m" },
            { name: "Farmer carry", sets: 4, reps: "30 m" }
          ]
        }
      ]
    };
    return library[goal] || library["lean-muscle"];
  }

  function adaptExercise(exercise, profile, rng) {
    let name = exercise.name;
    const equipment = profile.equipment;
    const notes = String(profile.injuryNotes || "").toLowerCase();
    const age = clamp(Number(profile.age || 17), 13, 80);

    if (equipment !== "gym") {
      const homeSwap = {
        "Barbell bench press": "Push-up variation",
        "Back squat": "Bodyweight squat",
        "Deadlift": "Hip hinge with backpack",
        "Lat pulldown": "Resistance band pulldown",
        "Leg press": "Split squat",
        "Bench press": "Push-up with tempo",
        "Pendlay row": "Resistance band row",
        "Trap bar deadlift": "Kettlebell deadlift"
      };
      name = homeSwap[name] || name;
    }

    if (notes.includes("knee") && /squat|lunge|jump|step-up/i.test(name)) {
      name = "Glute bridge and hip thrust focus";
    }
    if (notes.includes("shoulder") && /press|raise|throw/i.test(name)) {
      name = "Pain-free neutral grip press";
    }
    if (notes.includes("back") && /deadlift|row|carry/i.test(name)) {
      name = "Supported hinge and core bracing drill";
    }

    if (age < 18 && /deadlift|clean|jump|slam/i.test(name)) {
      name = "Technique-focused " + name;
    }
    if (age > 45 && /sprint|jump|burpee/i.test(name)) {
      name = "Low-impact cardio intervals";
    }

    const repBoost = rng() > 0.64 ? 1 : 0;
    return {
      name: name,
      sets: tuneSets(exercise.sets, profile.level),
      reps: tuneReps(exercise.reps, profile.level, repBoost)
    };
  }

  function tuneSets(baseSets, level) {
    if (level === "beginner") {
      return Math.max(2, baseSets - 1);
    }
    if (level === "professional") {
      return baseSets + 1;
    }
    return baseSets;
  }

  function tuneReps(reps, level, repBoost) {
    if (typeof reps !== "string") {
      return reps;
    }
    if (level === "professional" && /^\d+$/.test(reps)) {
      return String(Number(reps) + 2 + repBoost);
    }
    if (level === "intermediate" && /^\d+$/.test(reps)) {
      return String(Number(reps) + repBoost);
    }
    return reps;
  }

  function levelLabel(level) {
    if (level === "beginner") {
      return "Controlled";
    }
    if (level === "professional") {
      return "High";
    }
    return "Medium";
  }

  function renderPlannerPage() {
    if (document.body.dataset.page !== "planner") {
      return;
    }
    renderTodayWorkoutCard();
    renderTimeline();
    renderNutritionCard();
    renderReminderCard();
  }

  function ensureDayStatus(day, exerciseCount) {
    const key = String(day);
    if (!state.workoutDayStatus[key]) {
      state.workoutDayStatus[key] = {
        done: Array(exerciseCount).fill(false),
        completed: false,
        completedDate: null
      };
    }
    if (!Array.isArray(state.workoutDayStatus[key].done)) {
      state.workoutDayStatus[key].done = Array(exerciseCount).fill(false);
    }
    if (state.workoutDayStatus[key].done.length !== exerciseCount) {
      const resized = Array(exerciseCount).fill(false);
      state.workoutDayStatus[key].done.forEach(function (value, index) {
        if (index < resized.length) {
          resized[index] = Boolean(value);
        }
      });
      state.workoutDayStatus[key].done = resized;
    }
    return state.workoutDayStatus[key];
  }

  function renderTodayWorkoutCard() {
    const day = currentPlanDay();
    const entry = state.workoutPlan[day - 1];
    if (!entry) {
      return;
    }

    setText("[data-workout-focus]", entry.focus);
    setText("[data-workout-intensity]", entry.intensity);
    setText("[data-current-title]", entry.title);

    const status = ensureDayStatus(day, entry.exercises.length);
    const list = document.querySelector("[data-workout-list]");
    if (!list) {
      return;
    }

    list.textContent = "";
    entry.exercises.forEach(function (exercise, index) {
      const row = document.createElement("article");
      row.className = "missionItem";
      if (status.done[index]) {
        row.classList.add("done");
      }

      const orb = document.createElement("button");
      orb.type = "button";
      orb.className = "taskOrb";
      if (status.done[index]) {
        orb.classList.add("done");
      }
      orb.setAttribute("aria-label", "Toggle exercise done");
      orb.setAttribute("aria-pressed", String(Boolean(status.done[index])));
      orb.addEventListener("click", function () {
        if (status.completed) {
          showToast("This day is locked as completed.");
          return;
        }
        status.done[index] = !status.done[index];
        saveState();
        renderTodayWorkoutCard();
      });

      const copy = document.createElement("div");
      copy.className = "missionCopy";
      copy.innerHTML = "<strong>" + exercise.name + "</strong><small>" + exercise.sets + " sets x " + exercise.reps + " reps</small>";

      const guideButton = document.createElement("button");
      guideButton.type = "button";
      guideButton.className = "miniGhost";
      guideButton.textContent = "Form";
      guideButton.addEventListener("click", function () {
        openWorkoutModal(exercise.name);
      });

      row.appendChild(orb);
      row.appendChild(copy);
      row.appendChild(guideButton);
      list.appendChild(row);
    });

    const doneCount = status.done.filter(Boolean).length;
    const percent = entry.exercises.length > 0 ? Math.round((doneCount / entry.exercises.length) * 100) : 0;
    const fill = document.querySelector("[data-day-progress-fill]");
    const text = document.querySelector("[data-day-progress-text]");
    if (fill) {
      fill.style.width = percent + "%";
    }
    if (text) {
      text.textContent = doneCount + " / " + entry.exercises.length + " exercises";
    }

    const feedback = document.querySelector("[data-completion-feedback]");
    if (feedback) {
      feedback.hidden = !status.completed;
    }
  }

  function markCurrentDayComplete() {
    const day = currentPlanDay();
    const entry = state.workoutPlan[day - 1];
    if (!entry) {
      return;
    }
    const status = ensureDayStatus(day, entry.exercises.length);

    if (!status.done.every(Boolean)) {
      status.done = status.done.map(function () {
        return true;
      });
    }

    if (!status.completed) {
      status.completed = true;
      status.completedDate = utcDayKey(new Date());
      updateStreakForCompletion(status.completedDate);
      updateAura();
      showToast("Day complete. Aura boosted.");
    } else {
      showToast("This day was already completed.");
    }

    saveState();
    renderPlannerPage();
  }

  function updateStreakForCompletion(dateKey) {
    if (state.streak.lastCompletionDate === dateKey) {
      return;
    }
    const previous = state.streak.current;
    if (!state.streak.lastCompletionDate) {
      state.streak.current = 1;
    } else {
      const gap = daysBetween(state.streak.lastCompletionDate, dateKey);
      if (gap === 1) {
        state.streak.current += 1;
      } else {
        if (previous > 0 && !state.streak.needsRestore) {
          state.streak.recoverable = previous;
          state.streak.needsRestore = true;
        }
        state.streak.current = 1;
      }
    }

    state.streak.lastCompletionDate = dateKey;
    state.streak.best = Math.max(state.streak.best, state.streak.current);

    if (state.streak.current % 7 === 0) {
      if (state.rewardHistory[state.rewardHistory.length - 1] !== dateKey) {
        state.energy += 1;
        state.rewardHistory.push(dateKey);
        showToast("Weekly reward unlocked: +1 discipline point.");
      }
    }

    if (state.streak.current % 14 === 0) {
      state.streak.restoreCredits += 1;
      showToast("Consistency bonus: +1 restore credit.");
    }
  }

  function restoreStreak() {
    if (state.streak.restoreCredits <= 0) {
      showToast("No restore credits available.");
      return;
    }
    if (!state.streak.needsRestore || state.streak.recoverable <= 0) {
      showToast("No broken streak to restore.");
      return;
    }

    state.streak.restoreCredits -= 1;
    state.streak.current = Math.max(state.streak.current, state.streak.recoverable);
    state.streak.recoverable = 0;
    state.streak.needsRestore = false;
    state.streak.lastCompletionDate = utcDayKey(new Date());
    state.streak.best = Math.max(state.streak.best, state.streak.current);
    saveState();
    renderPlannerPage();
    showToast("Streak restored successfully.");
  }

  function updateAura() {
    const current = state.streak.current;
    let aura = "Spark";
    if (current >= 30) {
      aura = "Legend";
    } else if (current >= 14) {
      aura = "Nova";
    } else if (current >= 7) {
      aura = "Pulse";
    }
    state.aura = aura;
  }

  function renderTimeline() {
    const grid = document.querySelector("[data-plan-grid]");
    const preview = document.querySelector("[data-plan-preview]");
    if (!grid || !preview) {
      return;
    }
    const dayNow = currentPlanDay();
    const fragment = document.createDocumentFragment();
    grid.textContent = "";
    state.workoutPlan.forEach(function (entry) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "timelineChip";
      chip.textContent = entry.day;
      if (entry.day < dayNow) {
        chip.classList.add("past");
      }
      if (entry.day === dayNow) {
        chip.classList.add("current");
      }
      chip.addEventListener("click", function () {
        const topMoves = entry.exercises.slice(0, 3).map(function (item) {
          return item.name;
        }).join(" | ");
        preview.textContent = "Day " + entry.day + ": " + entry.title + " - " + topMoves;
      });
      fragment.appendChild(chip);
    });
    grid.appendChild(fragment);
  }

  function buildNutritionTargets(persona) {
    const weight = clamp(Number(persona.weightKg || 68), 35, 220);
    const age = clamp(Number(persona.age || 17), 13, 80);
    const gender = persona.gender || "male";
    const goal = persona.goal || "lean-muscle";

    const genderFactor = gender === "female" ? -90 : gender === "non-binary" ? 0 : 80;
    const ageFactor = age < 19 ? 170 : age > 45 ? -140 : 0;
    const goalAdjust = {
      strength: 320,
      "lean-muscle": 180,
      "fat-loss": -360,
      athletic: 240
    };

    const calories = Math.round(weight * 30 + genderFactor + ageFactor + (goalAdjust[goal] || 0));
    const protein = Math.round(weight * (goal === "fat-loss" ? 2.0 : 1.8));
    const fat = Math.round(weight * 0.8);
    const carbs = Math.max(90, Math.round((calories - protein * 4 - fat * 9) / 4));
    const water = Number(Math.max(2.3, weight * 0.035).toFixed(1));

    return {
      calories: calories,
      protein: protein,
      carbs: carbs,
      fat: fat,
      water: water
    };
  }

  function bindNutritionControls() {
    const saveButton = document.querySelector("[data-save-nutrition]");
    if (saveButton) {
      saveButton.addEventListener("click", saveNutritionLog);
    }

    const fillButton = document.querySelector("[data-autofill-nutrition]");
    if (fillButton) {
      fillButton.addEventListener("click", function () {
        const targets = state.nutritionTargets;
        setInputValue("[data-log-field='calories']", targets.calories);
        setInputValue("[data-log-field='protein']", targets.protein);
        setInputValue("[data-log-field='carbs']", targets.carbs);
        setInputValue("[data-log-field='fat']", targets.fat);
        setInputValue("[data-log-field='water']", targets.water);
        saveNutritionLog();
      });
    }
  }

  function setInputValue(selector, value) {
    const node = document.querySelector(selector);
    if (node) {
      node.value = value;
    }
  }

  function readTodayNutritionLog() {
    return state.nutritionLogs[utcDayKey(new Date())] || {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      water: 0
    };
  }

  function saveNutritionLog() {
    const log = {
      calories: readNumberInput("[data-log-field='calories']", 0, 10000),
      protein: readNumberInput("[data-log-field='protein']", 0, 500),
      carbs: readNumberInput("[data-log-field='carbs']", 0, 800),
      fat: readNumberInput("[data-log-field='fat']", 0, 300),
      water: readNumberInput("[data-log-field='water']", 0, 15)
    };
    state.nutritionLogs[utcDayKey(new Date())] = log;
    updateAuraByNutrition(log);
    saveState();
    renderNutritionCard();
    showToast("Nutrition log saved.");
  }

  function readNumberInput(selector, min, max) {
    const node = document.querySelector(selector);
    const value = Number(node ? node.value : 0);
    return clamp(value, min, max);
  }

  function nutritionScore(log, targets) {
    const keys = ["calories", "protein", "carbs", "fat", "water"];
    const ratio = keys.reduce(function (sum, key) {
      const target = Number(targets[key] || 1);
      const value = Number(log[key] || 0);
      return sum + Math.min(value / target, 1);
    }, 0);
    return Math.round((ratio / keys.length) * 100);
  }

  function updateAuraByNutrition(log) {
    const score = nutritionScore(log, state.nutritionTargets);
    if (score >= 90 && state.aura === "Spark") {
      state.aura = "Pulse";
    }
  }

  function renderNutritionCard() {
    const targets = state.nutritionTargets;
    setText("[data-target-calories]", targets.calories);
    setText("[data-target-protein]", targets.protein + " g");
    setText("[data-target-carbs]", targets.carbs + " g");
    setText("[data-target-fat]", targets.fat + " g");
    setText("[data-target-water]", targets.water + " L");

    const log = readTodayNutritionLog();
    setInputValue("[data-log-field='calories']", log.calories);
    setInputValue("[data-log-field='protein']", log.protein);
    setInputValue("[data-log-field='carbs']", log.carbs);
    setInputValue("[data-log-field='fat']", log.fat);
    setInputValue("[data-log-field='water']", log.water);

    const score = nutritionScore(log, targets);
    setText("[data-nutrition-score]", score + "%");

    ["calories", "protein", "carbs", "fat", "water"].forEach(function (key) {
      const target = Number(targets[key] || 1);
      const value = Number(log[key] || 0);
      const pct = Math.round(Math.min(value / target, 1) * 100);
      document.querySelectorAll("[data-macro-fill='" + key + "']").forEach(function (bar) {
        bar.style.width = pct + "%";
      });
    });
  }

  function bindReminderControls() {
    const input = document.querySelector("[data-reminder-time]");
    if (input) {
      input.value = state.reminders.time || "19:00";
      input.addEventListener("change", function () {
        state.reminders.time = input.value || "19:00";
        saveState();
        renderReminderCard();
      });
    }

    const toggle = document.querySelector("[data-toggle-reminder]");
    if (toggle) {
      toggle.addEventListener("click", toggleReminder);
    }

    const test = document.querySelector("[data-test-reminder]");
    if (test) {
      test.addEventListener("click", function () {
        fireReminder(buildReminderMessage("Test reminder"));
      });
    }
  }

  function renderReminderCard() {
    const status = document.querySelector("[data-reminder-status]");
    const button = document.querySelector("[data-toggle-reminder]");
    if (!status || !button) {
      return;
    }

    const permission = ("Notification" in window) ? Notification.permission : "unsupported";
    state.reminders.permission = permission;
    button.textContent = state.reminders.enabled ? "Disable" : "Enable";

    if (permission === "unsupported") {
      status.textContent = "Browser notifications are not supported on this device.";
      return;
    }
    if (!state.reminders.enabled) {
      status.textContent = "Reminders are off. Enable whenever you want.";
      return;
    }
    status.textContent = "Reminder active at " + state.reminders.time + ". Permission: " + permission + ".";
  }

  async function toggleReminder() {
    const input = document.querySelector("[data-reminder-time]");
    state.reminders.time = input ? (input.value || state.reminders.time) : state.reminders.time;

    if (state.reminders.enabled) {
      state.reminders.enabled = false;
      saveState();
      renderReminderCard();
      showToast("Reminder disabled.");
      return;
    }

    if (!("Notification" in window)) {
      showToast("Notifications unsupported in this browser.");
      renderReminderCard();
      return;
    }

    let permission = Notification.permission;
    if (permission !== "granted") {
      permission = await Notification.requestPermission();
    }

    state.reminders.permission = permission;
    state.reminders.enabled = permission === "granted";
    saveState();
    renderReminderCard();

    if (state.reminders.enabled) {
      showToast("Reminder enabled at " + state.reminders.time + ".");
      checkReminderDue(true);
    } else {
      showToast("Notification permission denied.");
    }
  }

  function startReminderTicker() {
    if (reminderTicker) {
      clearInterval(reminderTicker);
    }
    reminderTicker = setInterval(checkReminderDue, 30000);
    checkReminderDue(false);
  }

  function checkReminderDue(force) {
    if (!state.reminders.enabled) {
      return;
    }
    const now = new Date();
    const today = localDayKey(now);
    const parts = String(state.reminders.time || "19:00").split(":");
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const due = now.getHours() === h && now.getMinutes() === m;
    if ((force || due) && state.reminders.lastSentDate !== today) {
      state.reminders.lastSentDate = today;
      saveState();
      fireReminder(buildReminderMessage("Workout reminder"));
    }
  }

  function buildReminderMessage(prefix) {
    const user = getCurrentUser();
    const name = user ? user.profile.name : "Champion";
    const messages = [
      prefix + ": " + name + ", your streak is waiting.",
      prefix + ": Day " + currentPlanDay() + " needs your focus.",
      prefix + ": protect your aura and lock another win.",
      prefix + ": small action today, big change in 100 days."
    ];
    return messages[Math.floor(Math.random() * messages.length)];
  }

  function fireReminder(message) {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Shlen AI", { body: message });
      showToast("Notification sent.");
      return;
    }
    showToast(message);
  }

  async function copyDailySummary() {
    const day = currentPlanDay();
    const entry = state.workoutPlan[day - 1];
    const status = ensureDayStatus(day, entry.exercises.length);
    const log = readTodayNutritionLog();
    const doneCount = status.done.filter(Boolean).length;

    const text = [
      "Shlen AI Daily Summary",
      "User: @" + (getCurrentUser() ? getCurrentUser().username : "guest"),
      "Day " + day + "/" + state.totalDays + " - " + entry.title,
      "Focus: " + entry.focus + " | Intensity: " + entry.intensity,
      "Workout progress: " + doneCount + "/" + entry.exercises.length,
      "Streak: " + state.streak.current + " | Discipline: " + state.energy,
      "Nutrition: " + log.calories + " kcal | P " + log.protein + "g | C " + log.carbs + "g | F " + log.fat + "g | Water " + log.water + "L"
    ].join("\n");

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast("Daily summary copied.");
        return;
      }
      showToast("Clipboard unavailable in this browser.");
    } catch (error) {
      showToast("Clipboard permission denied.");
    }
  }

  function bindWorkoutModal() {
    const closeButton = document.querySelector("[data-close-workout-modal]");
    if (closeButton) {
      closeButton.addEventListener("click", closeWorkoutModal);
    }
    const modal = document.querySelector("[data-workout-modal]");
    if (modal) {
      modal.addEventListener("click", function (event) {
        if (event.target === modal) {
          closeWorkoutModal();
        }
      });
    }
  }

  function openWorkoutModal(exerciseName) {
    const modal = document.querySelector("[data-workout-modal]");
    if (!modal) {
      return;
    }

    const guide = workoutGuide(exerciseName);
    setText("[data-workout-modal-title]", exerciseName);
    setText("[data-workout-modal-summary]", guide.summary);
    const image = document.querySelector("[data-workout-modal-image]");
    if (image) {
      image.src = guide.image;
    }

    const stepsNode = document.querySelector("[data-workout-modal-steps]");
    const mistakesNode = document.querySelector("[data-workout-modal-mistakes]");
    if (stepsNode) {
      stepsNode.textContent = "";
      guide.steps.forEach(function (step) {
        const item = document.createElement("li");
        item.textContent = step;
        stepsNode.appendChild(item);
      });
    }
    if (mistakesNode) {
      mistakesNode.textContent = "";
      guide.mistakes.forEach(function (mistake) {
        const item = document.createElement("li");
        item.textContent = mistake;
        mistakesNode.appendChild(item);
      });
    }

    if (typeof modal.showModal === "function") {
      modal.showModal();
    } else {
      modal.setAttribute("open", "open");
    }
  }

  function closeWorkoutModal() {
    const modal = document.querySelector("[data-workout-modal]");
    if (!modal) {
      return;
    }
    if (typeof modal.close === "function") {
      modal.close();
    } else {
      modal.removeAttribute("open");
    }
  }

  function workoutGuide(name) {
    const key = String(name || "").toLowerCase();
    const guides = [
      {
        match: /squat/,
        image: "https://source.unsplash.com/1000x620/?gym,squat",
        summary: "Brace core, track knees over toes, and drive from mid-foot.",
        steps: [
          "Stand shoulder-width and lock your core before descending.",
          "Drop hips back and down while keeping chest lifted.",
          "Reach parallel depth if pain-free, then drive up smoothly."
        ],
        mistakes: [
          "Knees collapsing inward",
          "Heels lifting off the floor",
          "Rounding lower back at bottom"
        ]
      },
      {
        match: /deadlift|hinge/,
        image: "https://source.unsplash.com/1000x620/?deadlift,gym",
        summary: "Hinge from hips with a neutral spine and strong lat tension.",
        steps: [
          "Set feet hip-width and grip the bar close to shins.",
          "Brace and create tension before the pull.",
          "Stand tall without over-leaning back at lockout."
        ],
        mistakes: [
          "Jerking from the floor",
          "Bar drifting away from body",
          "Overextending at top"
        ]
      },
      {
        match: /press|bench|push-up/,
        image: "https://source.unsplash.com/1000x620/?bench-press,fitness",
        summary: "Keep shoulders packed and press in a controlled path.",
        steps: [
          "Set shoulder blades and keep wrists stacked.",
          "Lower with control to your safe range.",
          "Press up while keeping core and glutes engaged."
        ],
        mistakes: [
          "Elbows flaring too wide",
          "Bouncing the weight",
          "Losing shoulder position"
        ]
      },
      {
        match: /row|pull/,
        image: "https://source.unsplash.com/1000x620/?row,back-workout",
        summary: "Lead with elbows and squeeze shoulder blades each rep.",
        steps: [
          "Set torso stable and brace core.",
          "Pull handle or bar toward lower rib area.",
          "Pause briefly and lower with control."
        ],
        mistakes: [
          "Using momentum only",
          "Shrugging shoulders up",
          "Cutting range of motion"
        ]
      }
    ];

    const found = guides.find(function (guide) {
      return guide.match.test(key);
    });
    if (found) {
      return found;
    }

    return {
      image: "https://source.unsplash.com/1000x620/?fitness,workout",
      summary: "Move with controlled tempo, stable core, and pain-free range.",
      steps: [
        "Set posture and brace core before each rep.",
        "Use full, controlled range without rushing.",
        "Stop or reduce load if sharp discomfort appears."
      ],
      mistakes: [
        "Chasing speed over control",
        "Ignoring setup position",
        "Training through pain"
      ]
    };
  }

  function setupDietPage() {
    if (document.body.dataset.page !== "diet") {
      return;
    }

    syncWorkoutProfileFromAccount();
    bindDietForm();
    bindDietButtons();
    bindMealModal();
    renderDietPage();
  }

  function bindDietForm() {
    document.querySelectorAll("[data-diet-field]").forEach(function (input) {
      const key = input.dataset.dietField;
      input.value = state.dietProfile[key] == null ? "" : state.dietProfile[key];
      input.addEventListener("change", function () {
        state.dietProfile[key] = readDietField(key, input.value);
        if (key === "goal") {
          state.plannerPreferences.diet.goal = state.dietProfile.goal;
        }
        saveState();
      });
    });
  }

  function readDietField(key, raw) {
    if (key === "mealsPerDay") {
      return clamp(Number(raw), 3, 6);
    }
    return String(raw || "").trim();
  }

  function bindDietButtons() {
    document.querySelectorAll("[data-generate-diet]").forEach(function (button) {
      button.addEventListener("click", function () {
        state.dietPlan = generateUniqueDietPlan(state.dietProfile, state.dietPlan);
        saveState();
        renderDietPage();
        showToast("New randomized Indian-friendly meal plan generated.");
      });
    });

    const mapToggle = document.querySelector("[data-meal-map-toggle]");
    if (mapToggle) {
      mapToggle.addEventListener("click", function () {
        const panel = document.querySelector("[data-meal-map-panel]");
        const open = !panel.hidden;
        panel.hidden = open;
        mapToggle.setAttribute("aria-expanded", String(!open));
        mapToggle.textContent = open ? "Open map" : "Hide map";
      });
    }

    const copyButton = document.querySelector("[data-copy-diet-plan]");
    if (copyButton) {
      copyButton.addEventListener("click", copyDietPlan);
    }

    const openPlanner = document.querySelector("[data-open-planner]");
    if (openPlanner) {
      openPlanner.addEventListener("click", function () {
        window.location.href = "planner.html";
      });
    }
  }

  function generateUniqueDietPlan(profile, previousPlan) {
    const oldSignature = dietSignature(previousPlan || []);
    let selected = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const candidate = buildDietPlan(profile, Date.now() + Math.floor(Math.random() * 1000000) + attempt * 331);
      if (dietSignature(candidate) !== oldSignature || attempt === 5) {
        selected = candidate;
        break;
      }
    }
    return selected;
  }

  function dietSignature(plan) {
    return (plan || [])
      .map(function (day) {
        return day.meals[0] ? day.meals[0].name : "";
      })
      .join("|");
  }

  function buildDietPlan(profile, seed) {
    const rng = createRng(seed || Date.now());
    const mealsPerDay = clamp(Number(profile.mealsPerDay || 4), 3, 6);
    const pool = filterMealPool(profile);
    const plan = [];

    for (let day = 1; day <= 7; day += 1) {
      const rotated = shuffleCopy(pool, rng);
      const chosen = rotated.slice(0, mealsPerDay).map(function (meal) {
        return clone(meal);
      });
      plan.push({
        day: day,
        label: "Day " + day + " - " + prettify(profile.goal),
        meals: chosen
      });
    }

    return plan;
  }

  function filterMealPool(profile) {
    const avoidTerms = String(profile.avoid || "")
      .toLowerCase()
      .split(",")
      .map(function (term) {
        return term.trim();
      })
      .filter(Boolean);

    const budgetAllowed = profile.budget === "low" ? ["low"] : profile.budget === "medium" ? ["low", "medium"] : ["low", "medium", "high"];

    const filtered = indianMealLibrary().filter(function (meal) {
      const styleMatch = meal.styles.includes(profile.style) || meal.styles.includes("balanced");
      const budgetMatch = budgetAllowed.includes(meal.budget);
      const blocked = avoidTerms.some(function (term) {
        return meal.name.toLowerCase().includes(term) || meal.ingredients.join(" ").toLowerCase().includes(term);
      });
      return styleMatch && budgetMatch && !blocked;
    });

    if (filtered.length === 0) {
      return indianMealLibrary().filter(function (meal) {
        return meal.styles.includes("balanced");
      });
    }
    return filtered;
  }

  function indianMealLibrary() {
    return [
      {
        name: "Paneer Bhurji Roti Plate",
        budget: "medium",
        styles: ["balanced", "high-protein", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?paneer,indian-food",
        ingredients: ["Paneer", "Onion", "Tomato", "Capsicum", "Whole wheat roti", "Ghee"],
        steps: ["Saute onion and tomato in ghee.", "Crumble paneer and cook 4 minutes.", "Serve with warm roti and cucumber salad."]
      },
      {
        name: "Chicken Rice Bowl",
        budget: "medium",
        styles: ["balanced", "high-protein"],
        image: "https://source.unsplash.com/1000x620/?chicken,rice,bowl",
        ingredients: ["Chicken breast", "Rice", "Curd", "Turmeric", "Green beans", "Carrot"],
        steps: ["Marinate chicken in curd and spices.", "Grill or pan-sear chicken.", "Serve over rice with sauteed vegetables."]
      },
      {
        name: "Moong Dal Chilla and Curd",
        budget: "low",
        styles: ["balanced", "high-protein", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?indian,breakfast",
        ingredients: ["Moong dal batter", "Onion", "Coriander", "Curd", "Mint chutney"],
        steps: ["Blend soaked moong dal into smooth batter.", "Cook chilla both sides on tawa.", "Serve with curd and chutney."]
      },
      {
        name: "Rajma Chawal High Fiber",
        budget: "low",
        styles: ["balanced", "vegetarian", "vegan"],
        image: "https://source.unsplash.com/1000x620/?rajma,chawal",
        ingredients: ["Kidney beans", "Rice", "Onion", "Tomato", "Ginger garlic", "Cumin"],
        steps: ["Pressure cook rajma till soft.", "Cook masala and simmer rajma.", "Serve with rice and lemon."]
      },
      {
        name: "Egg Bhurji Toast Combo",
        budget: "low",
        styles: ["balanced", "high-protein"],
        image: "https://source.unsplash.com/1000x620/?egg,toast",
        ingredients: ["Eggs", "Onion", "Tomato", "Chilli", "Whole grain bread"],
        steps: ["Saute onion and tomato.", "Add beaten eggs and scramble.", "Serve with toasted bread."]
      },
      {
        name: "Tofu Stir Fry Millet",
        budget: "medium",
        styles: ["balanced", "vegan", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?tofu,stir-fry",
        ingredients: ["Tofu", "Millet", "Bell peppers", "Soy sauce", "Garlic", "Sesame"],
        steps: ["Pan-sear tofu cubes.", "Stir fry veggies with garlic.", "Mix with cooked millet and tofu."]
      },
      {
        name: "Fish Curry and Rice",
        budget: "high",
        styles: ["balanced", "high-protein", "performance"],
        image: "https://source.unsplash.com/1000x620/?fish,curry",
        ingredients: ["Fish fillet", "Onion", "Tomato", "Coconut milk", "Rice", "Mustard seeds"],
        steps: ["Cook curry base with onion and tomato.", "Add fish and simmer gently.", "Serve with rice."]
      },
      {
        name: "Chickpea Salad Chaat",
        budget: "low",
        styles: ["fat-loss", "balanced", "vegan", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?chickpea,salad",
        ingredients: ["Boiled chickpeas", "Onion", "Tomato", "Cucumber", "Lemon", "Chaat masala"],
        steps: ["Mix all chopped ingredients.", "Season with lemon and masala.", "Serve fresh with roasted peanuts."]
      },
      {
        name: "Oats Upma Bowl",
        budget: "low",
        styles: ["balanced", "fat-loss", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?oats,upma",
        ingredients: ["Rolled oats", "Mustard seeds", "Onion", "Peas", "Carrot", "Curry leaves"],
        steps: ["Dry roast oats lightly.", "Cook vegetables with tempering.", "Add oats and water, simmer until fluffy."]
      },
      {
        name: "Soya Chunk Pulao",
        budget: "medium",
        styles: ["high-protein", "vegetarian", "balanced"],
        image: "https://source.unsplash.com/1000x620/?soya,pulao",
        ingredients: ["Soya chunks", "Basmati rice", "Onion", "Peas", "Spices", "Coriander"],
        steps: ["Boil and squeeze soya chunks.", "Saute masala and add rice.", "Cook rice with soya and garnish."]
      },
      {
        name: "Masala Dosa with Sambar",
        budget: "medium",
        styles: ["balanced", "vegetarian", "performance"],
        image: "https://source.unsplash.com/1000x620/?masala,dosa",
        ingredients: ["Dosa batter", "Potato masala", "Lentil sambar", "Coconut chutney"],
        steps: ["Spread batter on hot tawa.", "Add potato masala and fold.", "Serve with sambar and chutney."]
      },
      {
        name: "Grilled Chicken Wrap",
        budget: "medium",
        styles: ["high-protein", "balanced", "fat-loss"],
        image: "https://source.unsplash.com/1000x620/?grilled,chicken,wrap",
        ingredients: ["Whole wheat wrap", "Chicken strips", "Lettuce", "Onion", "Hung curd dip"],
        steps: ["Grill marinated chicken strips.", "Layer wrap with chicken and salad.", "Roll tight and toast lightly."]
      },
      {
        name: "Poha Peanut Protein Add-on",
        budget: "low",
        styles: ["balanced", "fat-loss", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?poha,indian",
        ingredients: ["Poha", "Peanuts", "Onion", "Green peas", "Lemon", "Curry leaves"],
        steps: ["Rinse poha quickly.", "Cook onion and peas with peanuts.", "Add poha, steam 3 minutes, finish with lemon."]
      },
      {
        name: "Curd Rice and Veggies",
        budget: "low",
        styles: ["balanced", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?curd,rice",
        ingredients: ["Cooked rice", "Curd", "Cucumber", "Carrot", "Mustard", "Curry leaves"],
        steps: ["Mix cooled rice with curd.", "Add chopped veggies.", "Temper mustard and curry leaves, pour on top."]
      },
      {
        name: "Dal Tadka and Jeera Rice",
        budget: "low",
        styles: ["balanced", "vegan", "vegetarian"],
        image: "https://source.unsplash.com/1000x620/?dal,tadka",
        ingredients: ["Toor dal", "Onion", "Tomato", "Garlic", "Cumin rice", "Coriander"],
        steps: ["Pressure cook dal soft.", "Prepare tadka and combine.", "Serve hot with jeera rice."]
      },
      {
        name: "Sprouts Bhel Protein Bowl",
        budget: "low",
        styles: ["fat-loss", "vegetarian", "vegan"],
        image: "https://source.unsplash.com/1000x620/?sprouts,bowl",
        ingredients: ["Mixed sprouts", "Onion", "Tomato", "Sev light", "Lemon", "Coriander"],
        steps: ["Steam sprouts lightly.", "Mix all ingredients with lemon.", "Serve immediately for crunch."]
      }
    ];
  }

  function renderDietPage() {
    if (document.body.dataset.page !== "diet") {
      return;
    }

    setText("[data-diet-goal-label]", prettify(state.dietProfile.goal));
    setText("[data-diet-meals-day]", state.dietProfile.mealsPerDay);
    renderDietTodayMeals();
    renderMealMap();
    renderNutritionCard();
  }

  function renderDietTodayMeals() {
    const list = document.querySelector("[data-today-meals]");
    if (!list) {
      return;
    }
    const dayIndex = (currentPlanDay() - 1) % 7;
    const entry = state.dietPlan[dayIndex] || state.dietPlan[0];
    if (!entry) {
      return;
    }

    list.textContent = "";
    entry.meals.forEach(function (meal, index) {
      const row = document.createElement("article");
      row.className = "mealItem";

      const copy = document.createElement("div");
      copy.innerHTML = "<strong>Meal " + (index + 1) + ": " + meal.name + "</strong><small>Budget: " + prettify(meal.budget) + " | Indian friendly</small>";

      const button = document.createElement("button");
      button.type = "button";
      button.className = "miniGhost";
      button.textContent = "Recipe";
      button.addEventListener("click", function () {
        openMealModal(meal);
      });

      const spacer = document.createElement("span");
      spacer.className = "energyBubble";
      spacer.style.width = "28px";
      spacer.style.height = "28px";
      spacer.textContent = String(index + 1);

      row.appendChild(spacer);
      row.appendChild(copy);
      row.appendChild(button);
      list.appendChild(row);
    });
  }

  function renderMealMap() {
    const grid = document.querySelector("[data-meal-map-grid]");
    const preview = document.querySelector("[data-meal-preview]");
    if (!grid || !preview) {
      return;
    }
    grid.textContent = "";
    const fragment = document.createDocumentFragment();

    state.dietPlan.forEach(function (entry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mealDayChip";
      button.textContent = "Day " + entry.day;
      button.addEventListener("click", function () {
        const mealNames = entry.meals.map(function (meal) {
          return meal.name;
        }).join(" | ");
        preview.textContent = entry.label + ": " + mealNames;
      });
      fragment.appendChild(button);
    });

    grid.appendChild(fragment);
  }

  async function copyDietPlan() {
    const lines = ["Shlen AI 7-Day Indian-Friendly Meal Plan"];
    state.dietPlan.forEach(function (entry) {
      lines.push(entry.label + " -> " + entry.meals.map(function (meal) {
        return meal.name;
      }).join(" | "));
    });
    const payload = lines.join("\n");

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(payload);
        showToast("7-day meal plan copied.");
        return;
      }
      showToast("Clipboard unavailable in this browser.");
    } catch (error) {
      showToast("Clipboard permission denied.");
    }
  }

  function bindMealModal() {
    const close = document.querySelector("[data-close-meal-modal]");
    if (close) {
      close.addEventListener("click", closeMealModal);
    }
    const modal = document.querySelector("[data-meal-modal]");
    if (modal) {
      modal.addEventListener("click", function (event) {
        if (event.target === modal) {
          closeMealModal();
        }
      });
    }
  }

  function openMealModal(meal) {
    const modal = document.querySelector("[data-meal-modal]");
    if (!modal || !meal) {
      return;
    }
    setText("[data-meal-modal-title]", meal.name);
    setText("[data-meal-modal-budget]", "Budget: " + prettify(meal.budget) + " | Easy Indian ingredients");
    const image = document.querySelector("[data-meal-modal-image]");
    if (image) {
      image.src = meal.image;
    }

    const ingredients = document.querySelector("[data-meal-modal-ingredients]");
    const steps = document.querySelector("[data-meal-modal-steps]");

    if (ingredients) {
      ingredients.textContent = "";
      meal.ingredients.forEach(function (item) {
        const li = document.createElement("li");
        li.textContent = item;
        ingredients.appendChild(li);
      });
    }
    if (steps) {
      steps.textContent = "";
      meal.steps.forEach(function (item) {
        const li = document.createElement("li");
        li.textContent = item;
        steps.appendChild(li);
      });
    }

    if (typeof modal.showModal === "function") {
      modal.showModal();
    } else {
      modal.setAttribute("open", "open");
    }
  }

  function closeMealModal() {
    const modal = document.querySelector("[data-meal-modal]");
    if (!modal) {
      return;
    }
    if (typeof modal.close === "function") {
      modal.close();
    } else {
      modal.removeAttribute("open");
    }
  }

  function setupVibePage() {
    if (document.body.dataset.page !== "vibe") {
      return;
    }

    syncWorkoutProfileFromAccount();
    normalizeVibeState();
    bindVibeForm();
    bindVibeButtons();
    renderVibePage();
  }

  function normalizeVibeState() {
    if (!state.vibeState || typeof state.vibeState !== "object") {
      state.vibeState = clone(defaults.vibeState);
    }
    state.vibeState.mood = String(state.vibeState.mood || defaults.vibeState.mood);
    state.vibeState.energy = clamp(Number(state.vibeState.energy || defaults.vibeState.energy), 1, 10);
    state.vibeState.language = String(state.vibeState.language || defaults.vibeState.language).trim().slice(0, 32) || defaults.vibeState.language;
    state.vibeState.genre = String(state.vibeState.genre || defaults.vibeState.genre).trim().slice(0, 40) || defaults.vibeState.genre;
    state.vibeState.size = clamp(Number(state.vibeState.size || defaults.vibeState.size), 8, 40);
    state.vibeState.lastProvider = String(state.vibeState.lastProvider || "none");
    state.vibeState.lastFetchedAt = state.vibeState.lastFetchedAt || null;
    if (!Array.isArray(state.vibeState.lastPlaylists) && Array.isArray(state.vibeState.lastTracks)) {
      state.vibeState.lastPlaylists = state.vibeState.lastTracks.slice(0, 40);
    }
    state.vibeState.lastPlaylists = Array.isArray(state.vibeState.lastPlaylists) ? state.vibeState.lastPlaylists.slice(0, 40) : [];
    state.vibeState.chatHistory = Array.isArray(state.vibeState.chatHistory) ? state.vibeState.chatHistory.slice(-80) : [];
  }

  function bindVibeForm() {
    document.querySelectorAll("[data-vibe-field]").forEach(function (input) {
      const key = input.dataset.vibeField;
      if (key === "energy" || key === "size") {
        input.value = String(Number(state.vibeState[key] || defaults.vibeState[key]));
      } else {
        input.value = state.vibeState[key] == null ? "" : state.vibeState[key];
      }

      input.addEventListener("change", function () {
        if (key === "energy" || key === "size") {
          state.vibeState[key] = clamp(Number(input.value), key === "energy" ? 1 : 8, key === "energy" ? 10 : 40);
        } else {
          state.vibeState[key] = String(input.value || "").trim();
        }
        normalizeVibeState();
        saveState();
        renderVibePage();
      });
    });
  }

  function bindVibeButtons() {
    const generate = document.querySelector("[data-vibe-generate]");
    if (generate) {
      generate.addEventListener("click", function () {
        generateVibePlaylist();
      });
    }

    const syncWorkout = document.querySelector("[data-vibe-sync-workout]");
    if (syncWorkout) {
      syncWorkout.addEventListener("click", function () {
        applyVibeToWorkout();
      });
    }

    bindVibeChat();
  }

  function vibeSuggestion(vibe) {
    const moodPlan = {
      "locked-in": {
        goal: "athletic",
        level: "intermediate",
        sessionMinutes: 64,
        daysPerWeek: 5,
        focus: "Athletic tempo blocks with clean form."
      },
      aggressive: {
        goal: "strength",
        level: "professional",
        sessionMinutes: 72,
        daysPerWeek: 5,
        focus: "Heavy compounds with long rest and intent."
      },
      uplifted: {
        goal: "lean-muscle",
        level: "intermediate",
        sessionMinutes: 62,
        daysPerWeek: 5,
        focus: "Hypertrophy volume with controlled burn."
      },
      "calm-focus": {
        goal: "lean-muscle",
        level: "beginner",
        sessionMinutes: 54,
        daysPerWeek: 4,
        focus: "Technique-first training and balanced pacing."
      },
      recovery: {
        goal: "fat-loss",
        level: "beginner",
        sessionMinutes: 42,
        daysPerWeek: 4,
        focus: "Recovery cardio, mobility, and light resistance."
      }
    };

    const base = moodPlan[vibe.mood] || moodPlan["locked-in"];
    const energy = clamp(Number(vibe.energy || 7), 1, 10);
    const adjusted = clone(base);

    if (energy >= 9) {
      adjusted.level = "professional";
      adjusted.sessionMinutes = clamp(adjusted.sessionMinutes + 10, 30, 110);
      adjusted.daysPerWeek = clamp(adjusted.daysPerWeek + 1, 3, 6);
    } else if (energy >= 7) {
      adjusted.level = adjusted.level === "beginner" ? "intermediate" : adjusted.level;
      adjusted.sessionMinutes = clamp(adjusted.sessionMinutes + 4, 30, 110);
    } else if (energy <= 3) {
      adjusted.level = "beginner";
      adjusted.sessionMinutes = clamp(adjusted.sessionMinutes - 10, 30, 110);
      adjusted.daysPerWeek = clamp(adjusted.daysPerWeek - 1, 3, 6);
    }

    adjusted.tags = [
      "Mood: " + prettify(vibe.mood),
      "Energy: " + energy + "/10",
      "Goal: " + prettify(adjusted.goal),
      "Session: " + adjusted.sessionMinutes + " min",
      "Days/week: " + adjusted.daysPerWeek
    ];

    return adjusted;
  }

  function renderVibePage() {
    if (document.body.dataset.page !== "vibe") {
      return;
    }

    normalizeVibeState();
    const suggestion = vibeSuggestion(state.vibeState);
    setText("[data-vibe-current-mood]", prettify(state.vibeState.mood));
    setText("[data-vibe-current-energy]", state.vibeState.energy);
    setText("[data-vibe-provider-label]", prettify(state.vibeState.lastProvider || "not generated"));
    setText("[data-vibe-provider]", prettify(state.vibeState.lastProvider || "waiting"));
    setText("[data-vibe-workout-level]", prettify(suggestion.level));
    setText("[data-vibe-workout-copy]", suggestion.focus);

    const status = document.querySelector("[data-vibe-status]");
    if (status) {
      status.textContent = state.vibeState.lastFetchedAt
        ? "Last generated at " + new Date(state.vibeState.lastFetchedAt).toLocaleString()
        : "Ready. Generate your first mood playlist.";
    }

    const tags = document.querySelector("[data-vibe-workout-tags]");
    if (tags) {
      tags.textContent = "";
      suggestion.tags.forEach(function (item) {
        const chip = document.createElement("span");
        chip.className = "targetTag";
        chip.textContent = item;
        tags.appendChild(chip);
      });
    }

    renderVibePlaylists(state.vibeState.lastPlaylists || []);
    renderVibeChat();
  }

  function mapVibePlaylist(item, index) {
    const title = String(item.title || item.name || "Playlist " + (index + 1)).trim().slice(0, 120);
    return {
      id: String(item.id || "playlist-" + index),
      title: title || "Playlist " + (index + 1),
      owner: String(item.owner || "Spotify").trim().slice(0, 80),
      description: String(item.description || "").trim().slice(0, 220),
      url: String(item.url || item.externalUrl || "").trim(),
      cover: String(item.cover || "").trim(),
      source: String(item.source || "spotify-search").trim()
    };
  }

  async function generateVibePlaylist() {
    normalizeVibeState();
    const status = document.querySelector("[data-vibe-status]");
    if (status) {
      status.textContent = "Generating internet playlist links...";
    }

    const playlists = buildInternetPlaylistLinks(state.vibeState);
    state.vibeState.lastPlaylists = playlists.map(mapVibePlaylist).slice(0, clamp(Number(state.vibeState.size), 8, 40));
    state.vibeState.lastProvider = "spotify-web-links";
    state.vibeState.lastFetchedAt = nowIso();
    saveState();
    renderVibePage();
    showToast("Playlist links ready.");
  }

  function vibeMoodKeywords(mood) {
    const map = {
      "locked-in": ["focus", "gym motivation", "beast mode", "high intensity"],
      aggressive: ["hardcore workout", "rage gym", "power training", "intense"],
      uplifted: ["happy workout", "feel good", "dance energy", "positive"],
      "calm-focus": ["lofi focus", "deep focus", "calm beats", "mindful training"],
      recovery: ["chill recovery", "soft beats", "relax", "healing vibes"]
    };
    return map[mood] || map["locked-in"];
  }

  function toSearchToken(value, fallback) {
    const safe = String(value || "").trim();
    if (!safe) {
      return fallback;
    }
    return safe.replace(/\s+/g, " ").slice(0, 40);
  }

  function buildInternetPlaylistLinks(vibe) {
    const limit = clamp(Number(vibe.size || 16), 8, 40);
    const mood = String(vibe.mood || "locked-in");
    const moodTerms = vibeMoodKeywords(mood);
    const language = toSearchToken(vibe.language, "English");
    const genre = toSearchToken(vibe.genre, "workout");
    const energy = clamp(Number(vibe.energy || 7), 1, 10);
    const energyTerm = energy >= 8 ? "high energy" : energy <= 3 ? "low energy" : "medium energy";
    const baseTerms = [
      language,
      genre,
      energyTerm,
      prettify(mood),
      "gym",
      "playlist"
    ];

    const querySet = new Set();
    for (let i = 0; i < moodTerms.length; i += 1) {
      querySet.add([language, genre, moodTerms[i], "playlist"].join(" "));
      querySet.add([genre, moodTerms[i], energyTerm, "mix"].join(" "));
      querySet.add([language, moodTerms[i], "spotify playlist"].join(" "));
    }

    for (let j = 0; j < baseTerms.length; j += 1) {
      querySet.add([language, baseTerms[j], genre, "playlist"].join(" "));
    }

    const queries = Array.from(querySet);
    const rng = createRng(Date.now() + energy * 97);
    const mixed = shuffleCopy(queries, rng);
    const selected = [];
    let index = 0;
    while (selected.length < limit) {
      const query = mixed[index % mixed.length] || [language, genre, "playlist"].join(" ");
      selected.push({
        id: "web-" + Date.now() + "-" + selected.length,
        title: prettify(mood) + " " + prettify(genre) + " Mix " + (selected.length + 1),
        owner: "Spotify Web",
        description: "Open internet search playlist for: " + query,
        url: "https://open.spotify.com/search/" + encodeURIComponent(query),
        source: "internet-search"
      });
      index += 1;
    }
    return selected;
  }

  function renderVibePlaylists(playlists) {
    const list = document.querySelector("[data-vibe-playlist-list]");
    if (!list) {
      return;
    }

    list.textContent = "";
    if (!Array.isArray(playlists) || playlists.length === 0) {
      const empty = document.createElement("p");
      empty.className = "miniCopy";
      empty.textContent = "No playlist links yet. Generate to get mood-based Spotify links.";
      list.appendChild(empty);
      return;
    }

    playlists.forEach(function (rawItem, index) {
      const playlist = mapVibePlaylist(rawItem, index);
      const row = document.createElement("article");
      row.className = "vibeTrack";

      const top = document.createElement("div");
      top.className = "vibeTrackTop";

      const meta = document.createElement("div");
      meta.className = "vibeTrackMeta";
      const title = document.createElement("strong");
      title.textContent = (index + 1) + ". " + playlist.title;
      const subtitle = document.createElement("small");
      subtitle.textContent = playlist.description
        ? playlist.owner + " | " + playlist.description
        : playlist.owner;
      meta.appendChild(title);
      meta.appendChild(subtitle);

      const actions = document.createElement("div");
      actions.className = "vibeTrackActions";
      const source = document.createElement("span");
      source.className = "miniGhost";
      source.textContent = prettify(playlist.source);
      actions.appendChild(source);
      if (playlist.url) {
        const open = document.createElement("a");
        open.className = "actionBtn";
        open.href = playlist.url;
        open.target = "_blank";
        open.rel = "noopener noreferrer";
        open.textContent = "Open in Spotify";
        actions.appendChild(open);
      }

      top.appendChild(meta);
      top.appendChild(actions);
      row.appendChild(top);

      list.appendChild(row);
    });
  }

  function bindVibeChat() {
    const form = document.querySelector("[data-vibe-chat-form]");
    const input = document.querySelector("[data-vibe-chat-input]");
    if (!form || !input) {
      return;
    }
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      const text = String(input.value || "").trim();
      if (!text) {
        return;
      }
      input.value = "";
      appendVibeChat("user", text);
      renderVibeChat();
      const reply = generateLocalVibeReply(text, state.vibeState);
      appendVibeChat("ai", reply);
      saveState();
      renderVibeChat();
    });
  }

  function generateLocalVibeReply(message, vibe) {
    const text = String(message || "").trim();
    const lower = text.toLowerCase();
    const mood = prettify(vibe && vibe.mood ? vibe.mood : "locked-in");
    const energy = clamp(Number(vibe && vibe.energy ? vibe.energy : 7), 1, 10);

    if (!text) {
      return "I am here. Tell me how you are feeling and I will help.";
    }
    if (/hi|hello|hey|yo/.test(lower)) {
      return "Hey! I am with you. Mood looks " + mood + " and energy is " + energy + "/10. Want playlists, workout, or both?";
    }
    if (/sad|down|depress|cry|lonely|heartbroken/.test(lower)) {
      return "I hear you. Take one small step right now: drink water, slow breathing for 60 seconds, then play a calm playlist. I am here with you.";
    }
    if (/anxious|panic|stress|overwhelm/.test(lower)) {
      return "Lets slow it down. Inhale 4 seconds, exhale 6 seconds for 8 rounds. Then start with a 10 minute walk playlist.";
    }
    if (/study|exam|focus|work/.test(lower)) {
      return "For focus mode: low lyric tracks, 25 minute work blocks, 5 minute breaks. I can generate a calm-focus playlist now.";
    }
    if (/sleep|insomnia|tired/.test(lower)) {
      return "Try a recovery playlist at low volume, no screen brightness spikes, and a fixed sleep time tonight.";
    }
    if (/workout|gym|exercise|training/.test(lower)) {
      return "For todays " + mood + " mood and " + energy + "/10 energy, go with a structured session and keep form clean. Want strength, hypertrophy, or fat-loss focus?";
    }
    if (/playlist|song|music|spotify/.test(lower)) {
      return "Done. Hit Generate Playlist and I will create fresh Spotify internet links based on your mood, language, and genre.";
    }
    if (/diet|meal|protein|calorie/.test(lower)) {
      return "Keep it simple: protein in each meal, enough water, and steady calories. If you want, I can align this with your workout intensity.";
    }
    if (/\?$/.test(text)) {
      return "Good question. I can help with mood, workouts, diet, and playlist planning. Tell me your exact goal for today and I will break it down.";
    }
    return "Got you. Based on your " + mood + " vibe, take one clear action now and I will help you with the next step.";
  }

  function appendVibeChat(role, text) {
    state.vibeState.chatHistory = Array.isArray(state.vibeState.chatHistory) ? state.vibeState.chatHistory : [];
    state.vibeState.chatHistory.push({
      role: role,
      text: String(text || "").slice(0, 2200),
      at: nowIso()
    });
    state.vibeState.chatHistory = state.vibeState.chatHistory.slice(-80);
  }

  function renderVibeChat() {
    const log = document.querySelector("[data-vibe-chat-log]");
    if (!log) {
      return;
    }
    const history = Array.isArray(state.vibeState.chatHistory) ? state.vibeState.chatHistory : [];
    log.textContent = "";
    if (history.length === 0) {
      const starter = document.createElement("p");
      starter.className = "miniCopy";
      starter.textContent = "Start chatting with Shlen AI. It can handle mood, life, gym, and focus support.";
      log.appendChild(starter);
      return;
    }
    history.slice(-20).forEach(function (item) {
      const bubble = document.createElement("article");
      bubble.className = "chatBubble " + (item.role === "user" ? "user" : "ai");
      const role = document.createElement("strong");
      role.textContent = item.role === "user" ? "You" : "Shlen AI";
      const text = document.createElement("p");
      text.textContent = String(item.text || "");
      bubble.appendChild(role);
      bubble.appendChild(text);
      log.appendChild(bubble);
    });
    log.scrollTop = log.scrollHeight;
  }

  function applyVibeToWorkout() {
    const suggestion = vibeSuggestion(state.vibeState);
    state.workoutProfile.goal = suggestion.goal;
    state.workoutProfile.level = suggestion.level;
    state.workoutProfile.sessionMinutes = suggestion.sessionMinutes;
    state.workoutProfile.daysPerWeek = suggestion.daysPerWeek;
    state.plannerPreferences.workout.goal = suggestion.goal;
    state.plannerPreferences.workout.level = suggestion.level;
    state.nutritionTargets = buildNutritionTargets(effectivePersona());
    state.workoutPlan = generateUniqueWorkoutPlan(effectivePersona(), state.totalDays, state.workoutPlan);
    state.workoutDayStatus = {};
    state.planStartDate = utcDayKey(new Date());
    saveState();
    renderVibePage();
    showToast("Workout synced to current vibe.");
  }

  function renderSavedSettings() {
    document.querySelectorAll("[data-saved-kind]").forEach(function (container) {
      const kind = container.dataset.savedKind;
      const prefs = state.plannerPreferences[kind] || {};
      container.querySelectorAll("[data-saved-field]").forEach(function (field) {
        const key = field.dataset.savedField;
        field.textContent = prettify(prefs[key] || "not-set");
      });
    });
  }

  function prettify(value) {
    return String(value)
      .split("-")
      .map(function (part) {
        return part.charAt(0).toUpperCase() + part.slice(1);
      })
      .join(" ");
  }

  function showToast(message) {
    const toast = document.querySelector("[data-toast]") || toastNode;
    if (!toast) {
      return;
    }
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () {
      toast.classList.remove("visible");
    }, 2000);
  }
})();
