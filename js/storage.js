/* ==========================================================================
   FPL COMMAND CENTER 2.0 — js/storage.js
   Core Constants, Safe Utilities, Non-Destructive v13->v2.0 Migration,
   Validated JSON Backup/Restore & Supabase Cloud Sync Adapter
   ========================================================================== */

const PROXY = 'https://fplworker.adyb-saliki.workers.dev/?url=';
const FPL_API = 'https://fantasy.premierleague.com/api';
const IMG_BASE = 'https://resources.premierleague.com/premierleague/photos/players/110x140';
const BADGE_BASE = 'https://resources.premierleague.com/premierleague/badges';
const FALLBACK_AVATAR_SVG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%231e293b'/%3E%3Ccircle cx='32' cy='23' r='11' fill='%2338bdf8' opacity='0.85'/%3E%3Cpath d='M14 56c2-11 10-17 18-17s16 6 18 17' fill='%2338bdf8' opacity='0.85'/%3E%3C/svg%3E";

/* Preserve exact 5 Saliki Family Managers & Official FPL Team IDs */
const FAMILY = [
  { id: '1115676', name: 'Adyb Saliki',   emoji: '🧠', color: '#22d3ee' },
  { id: '3719511', name: 'Yassine Saied', emoji: '🚀', color: '#34d399' },
  { id: '3844150', name: 'Ismail Saliki', emoji: '🎲', color: '#fbbf24' },
  { id: '1115993', name: 'Youssef Said',  emoji: '🐢', color: '#a78bfa' },
  { id: '6849321', name: 'Zakaria Said',  emoji: '😎', color: '#fb7185' },
];

const DEFAULT_NICKNAMES = {
  '1115676': 'The Tactician 🧠',
  '3719511': 'The Rocket 🚀',
  '3844150': 'The Gambler 🎲',
  '1115993': 'The Turtle 🐢',
  '6849321': 'The Vibes Merchant 😎',
};
let NICKNAMES = { ...DEFAULT_NICKNAMES };

const POS_MAP = { 1: 'GK', 2: 'DEF', 3: 'MID', 4: 'FWD' };
const POS_ORDER = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
const VALID_FORMATIONS = [
  [3, 4, 3], [3, 5, 2], [4, 4, 2], [4, 3, 3],
  [4, 5, 1], [5, 3, 2], [5, 4, 1], [5, 2, 3],
];

const CHIP_EMOJI = { wildcard: '🃏', bboost: '🎲', '3xc': '⚡', freehit: '🏠' };
const CHIP_NAME = { wildcard: 'Wildcard', bboost: 'Bench Boost', '3xc': 'Triple Captain', freehit: 'Free Hit' };
const CHIP_SHORT_TO_API = { WC: 'wildcard', BB: 'bboost', TC: '3xc', FH: 'freehit' };
const CHIP_API_TO_SHORT = { wildcard: 'WC', bboost: 'BB', '3xc': 'TC', freehit: 'FH' };
const CHIP_EMOJI_SHORT = { WC: '🃏', BB: '🎲', TC: '⚡', FH: '🏠' };
const CHIP_NAME_SHORT = { WC: 'Wildcard', BB: 'Bench Boost', TC: 'Triple Captain', FH: 'Free Hit' };

/* ========== UTILITIES ========== */
function uid() {
  return 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
function fmt(n) {
  return '£' + Number(n || 0).toFixed(1) + 'm';
}
function fmtSigned(n) {
  const val = Number(n || 0);
  if (Math.abs(val) < 0.001) return '£0.0m';
  return (val > 0 ? '+£' : '-£') + Math.abs(val).toFixed(1) + 'm';
}
function fmtRank(r) {
  if (!r || r <= 0) return '—';
  return '#' + Number(r).toLocaleString();
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function sanitizeUrl(u) {
  const s = String(u || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  return '#';
}
function timeAgo(ts) {
  if (!ts) return 'never';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + 'm ago';
  const h = Math.floor(min / 60);
  if (h < 24) return h + 'h ago';
  return Math.floor(h / 24) + 'd ago';
}
function timeAgoShort(dateStr) {
  if (!dateStr) return '';
  const ts = new Date(dateStr).getTime();
  if (isNaN(ts)) return '';
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return 'now';
  if (min < 60) return min + 'm';
  const h = Math.floor(min / 60);
  if (h < 24) return h + 'h';
  const d = Math.floor(h / 24);
  if (d < 7) return d + 'd';
  return Math.floor(d / 7) + 'w';
}

let toastTimer = null;
function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.className = 'toast' + (isError ? ' error' : '');
  requestAnimationFrame(() => t.classList.add('show'));
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3400);
}

/* Accessible Promise-Based Confirmation Modal */
let confirmResolver = null;
function askConfirm({ title = 'Confirm Action', message = 'Are you sure?', confirmText = 'Confirm', danger = true }) {
  return new Promise(resolve => {
    confirmResolver = resolve;
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('confirm-modal-ok');
    if (!modal || !titleEl || !msgEl || !okBtn) {
      resolve(window.confirm(message));
      return;
    }
    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = confirmText;
    okBtn.className = 'btn ' + (danger ? 'danger' : 'primary');
    modal.classList.add('active');
  });
}
function resolveConfirmModal(accepted) {
  const modal = document.getElementById('confirm-modal');
  if (modal) modal.classList.remove('active');
  if (confirmResolver) {
    const fn = confirmResolver;
    confirmResolver = null;
    fn(Boolean(accepted));
  }
}

/* ========== NICKNAMES PERSISTENCE ========== */
function restoreNicknamesFromStorage() {
  try {
    const saved = JSON.parse(localStorage.getItem('fpl-cc-nicknames') || '{}');
    NICKNAMES = { ...DEFAULT_NICKNAMES, ...saved };
  } catch (e) {
    NICKNAMES = { ...DEFAULT_NICKNAMES };
  }
}
restoreNicknamesFromStorage();

/* ========== PRE-UPGRADE V13 SNAPSHOT PROTECTION ========== */
const SNAPSHOT_KEY_V13 = 'fpl-cc-v13-snapshot';
function ensureV13BackupSnapshot() {
  try {
    if (localStorage.getItem(SNAPSHOT_KEY_V13)) return;
    const snapshot = { createdAt: Date.now(), keys: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('fpl-cc-v6:') || k === 'fpl-cc-nicknames' || k === 'fpl-cc-theme' || k === 'fpl-cc-last-team' || k === 'fpl-cc-squad-view' || k === 'fpl-cc-pitch-3d')) {
        snapshot.keys[k] = localStorage.getItem(k);
      }
    }
    if (Object.keys(snapshot.keys).length > 0) {
      localStorage.setItem(SNAPSHOT_KEY_V13, JSON.stringify(snapshot));
    }
  } catch (e) {
    console.warn('Snapshot creation skipped:', e);
  }
}
ensureV13BackupSnapshot();

/* ========== STATE STRUCTURE & NON-DESTRUCTIVE MIGRATION ========== */
function legacyStorageKey(id) { return `fpl-cc-v6:${id}`; }
function v20StorageKey(id) { return `fpl-cc-v20:${id}`; }

function createDefaultScenario(name = 'Main Season Plan', template = 'blank') {
  return {
    id: uid(),
    name,
    template,
    description: '',
    isPreferred: true,
    isShared: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    gwPlans: {}, // { [gw]: { transfers: [{id, outFplId, outName, outPrice, inFplId, inName, inPrice}], startersFplIds: [], benchFplIds: [], captainFplId: null, viceFplId: null, captainName: '', viceName: '', chip: '', note: '' } }
  };
}

function emptyManagerState() {
  const defaultSc = createDefaultScenario('Main Season Plan', 'blank');
  return {
    schemaVersion: 20,
    players: [],            // Permanent squad (used for future GW planning!)
    liveGwPlayers: [],      // Current GW active picks (differs from players if Free Hit active in currentGW)
    currentGwActiveChip: null,
    plans: [],              // Legacy v13 mirror
    plannedTeams: {},       // Legacy v13 mirror
    scenarios: [defaultSc],
    activeScenarioId: defaultSc.id,
    budget: 100,
    bank: 0,                // Permanent squad bank
    liveBank: 0,
    freeTransfers: 1,       // Auto-calculated entering nextGW
    ftManualOverride: null, // Optional user override
    bankManualOverride: null,
    plannerHorizon: 8,
    managerName: '',
    bootstrap: null,
    allFixtures: [],
    familyData: null,
    transferHistory: [],
    usedChipsHistory: [],   // [{ name: 'bboost', event: 1 }, ...]
    currentGW: null,
    nextGW: null,
    nextDeadline: null,
    lastSync: 0,
    lastKnownGW: 0,
    priceRisers: [],
    priceFallers: [],
  };
}

function migrateLegacyPlansToScenario(legacyState) {
  const sc = createDefaultScenario('Main Season Plan', 'migrated');
  const legacyPlans = Array.isArray(legacyState.plans) ? legacyState.plans : [];
  const legacyTeams = legacyState.plannedTeams && typeof legacyState.plannedTeams === 'object' ? legacyState.plannedTeams : {};
  const legacyPlayers = Array.isArray(legacyState.players) ? legacyState.players : [];

  legacyPlans.forEach(lp => {
    const gw = parseInt(lp.gw, 10);
    if (!gw || gw < 1 || gw > 38) return;
    if (!sc.gwPlans[gw]) {
      sc.gwPlans[gw] = {
        transfers: [],
        startersFplIds: null,
        benchFplIds: null,
        captainFplId: null,
        viceFplId: null,
        captainName: '',
        viceName: '',
        chip: '',
        note: '',
      };
    }
    const gwp = sc.gwPlans[gw];
    if (lp.outName || lp.inName) {
      const matchedOut = legacyPlayers.find(p => p.name && lp.outName && p.name.toLowerCase() === lp.outName.toLowerCase());
      gwp.transfers.push({
        id: lp.id || uid(),
        outFplId: matchedOut?.fplId || null,
        outName: lp.outName || '',
        outPrice: Number(lp.outPrice) || matchedOut?.price || 0,
        inFplId: null, // Resolved against bootstrap elements once synced
        inName: lp.inName || '',
        inPrice: Number(lp.inPrice) || 0,
      });
    }
    if (lp.captain) gwp.captainName = lp.captain;
    if (lp.vice) gwp.viceName = lp.vice;
    if (lp.chip) gwp.chip = lp.chip;
    if (lp.note) gwp.note = gwp.note ? (gwp.note + (lp.note ? ' ' : '')) : lp.note;
  });

  // Migrate plannedTeams lineup arrangements (convert local player.id -> fplId)
  Object.entries(legacyTeams).forEach(([gwStr, pt]) => {
    const gw = parseInt(gwStr, 10);
    if (!gw || !pt) return;
    if (!sc.gwPlans[gw]) {
      sc.gwPlans[gw] = {
        transfers: [],
        startersFplIds: null,
        benchFplIds: null,
        captainFplId: null,
        viceFplId: null,
        captainName: '',
        viceName: '',
        chip: '',
        note: '',
      };
    }
    const mapToFplId = pid => legacyPlayers.find(x => x.id === pid)?.fplId || null;
    if (Array.isArray(pt.starters)) {
      const sIds = pt.starters.map(mapToFplId).filter(Boolean);
      if (sIds.length === 11) sc.gwPlans[gw].startersFplIds = sIds;
    }
    if (Array.isArray(pt.bench)) {
      const bIds = pt.bench.map(mapToFplId).filter(Boolean);
      if (bIds.length === 4) sc.gwPlans[gw].benchFplIds = bIds;
    }
    if (pt.captain) sc.gwPlans[gw].captainFplId = mapToFplId(pt.captain);
    if (pt.vice) sc.gwPlans[gw].viceFplId = mapToFplId(pt.vice);
  });

  return sc;
}

function loadManagerState(id) {
  const base = emptyManagerState();
  try {
    const rawV20 = localStorage.getItem(v20StorageKey(id));
    if (rawV20) {
      const parsed = JSON.parse(rawV20);
      const scenarios = Array.isArray(parsed.scenarios) && parsed.scenarios.length
        ? parsed.scenarios
        : base.scenarios;
      const activeId = scenarios.some(s => s.id === parsed.activeScenarioId)
        ? parsed.activeScenarioId
        : scenarios[0].id;
      return {
        ...base,
        ...parsed,
        scenarios,
        activeScenarioId: activeId,
        bootstrap: null,
        allFixtures: [],
        familyData: null,
      };
    }

    // Migrate non-destructively from v13 (`fpl-cc-v6:{id}`)
    const rawLegacy = localStorage.getItem(legacyStorageKey(id));
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy);
      const migratedScenario = migrateLegacyPlansToScenario(legacy);
      return {
        ...base,
        players: Array.isArray(legacy.players) ? legacy.players : [],
        liveGwPlayers: Array.isArray(legacy.players) ? legacy.players : [],
        plans: Array.isArray(legacy.plans) ? legacy.plans : [],
        plannedTeams: legacy.plannedTeams || {},
        scenarios: [migratedScenario],
        activeScenarioId: migratedScenario.id,
        budget: Number(legacy.budget) || 100,
        bank: Number(legacy.bank) || 0,
        freeTransfers: Number(legacy.freeTransfers) || 1,
        managerName: legacy.managerName || '',
        lastKnownGW: legacy.lastKnownGW || 0,
        lastSync: legacy.lastSync || 0,
        currentGW: legacy.currentGW || null,
      };
    }
  } catch (e) {
    console.warn('State load error, using clean state:', e);
  }
  return base;
}

function syncLegacyPlansMirror(st) {
  // Keep legacy `plans` array updated from active scenario so v13 exports/mirrors remain compatible
  const active = st.scenarios?.find(s => s.id === st.activeScenarioId) || st.scenarios?.[0];
  if (!active || !active.gwPlans) return;
  const flat = [];
  Object.entries(active.gwPlans).forEach(([gwStr, gwp]) => {
    const gw = parseInt(gwStr, 10);
    if (!gwp) return;
    if (Array.isArray(gwp.transfers) && gwp.transfers.length > 0) {
      gwp.transfers.forEach((tr, idx) => {
        flat.push({
          id: tr.id || uid(),
          gw,
          outName: tr.outName || '',
          outPrice: tr.outPrice || 0,
          inName: tr.inName || '',
          inPrice: tr.inPrice || 0,
          chip: idx === 0 ? (gwp.chip || '') : '',
          captain: idx === 0 ? (gwp.captainName || '') : '',
          vice: idx === 0 ? (gwp.viceName || '') : '',
          note: idx === 0 ? (gwp.note || '') : '',
        });
      });
    } else if (gwp.chip || gwp.captainName || gwp.note) {
      flat.push({
        id: uid(),
        gw,
        outName: '',
        outPrice: 0,
        inName: '',
        inPrice: 0,
        chip: gwp.chip || '',
        captain: gwp.captainName || '',
        vice: gwp.viceName || '',
        note: gwp.note || '',
      });
    }
  });
  st.plans = flat;
}

function saveManagerState(id, st) {
  if (!id || !st) return;
  syncLegacyPlansMirror(st);

  const payloadV20 = {
    schemaVersion: 20,
    players: st.players,
    liveGwPlayers: st.liveGwPlayers,
    currentGwActiveChip: st.currentGwActiveChip,
    plans: st.plans,
    plannedTeams: st.plannedTeams || {},
    scenarios: st.scenarios,
    activeScenarioId: st.activeScenarioId,
    budget: st.budget,
    bank: st.bank,
    liveBank: st.liveBank,
    freeTransfers: st.freeTransfers,
    ftManualOverride: st.ftManualOverride,
    bankManualOverride: st.bankManualOverride,
    plannerHorizon: st.plannerHorizon || 8,
    managerName: st.managerName,
    usedChipsHistory: st.usedChipsHistory || [],
    lastKnownGW: st.lastKnownGW || 0,
    lastSync: st.lastSync || 0,
    currentGW: st.currentGW,
    nextGW: st.nextGW,
    nextDeadline: st.nextDeadline,
  };

  try {
    localStorage.setItem(v20StorageKey(id), JSON.stringify(payloadV20));
    // Also mirror lightweight legacy format so nothing in v13 storage is ever lost
    const legacyMirror = {
      players: st.players,
      plans: st.plans,
      budget: st.budget,
      bank: st.bank,
      freeTransfers: st.freeTransfers,
      managerName: st.managerName,
      plannedTeams: st.plannedTeams || {},
      lastKnownGW: st.lastKnownGW || 0,
      lastSync: st.lastSync || 0,
      currentGW: st.currentGW,
    };
    localStorage.setItem(legacyStorageKey(id), JSON.stringify(legacyMirror));
  } catch (e) {
    console.warn('Storage quota warning:', e);
    toast('Storage full — export a JSON backup in Settings', true);
  }
}

/* ========== VALIDATED JSON BACKUP & RESTORE ========== */
function buildFullExportPayload(currentTeamId, currentState) {
  if (currentTeamId && currentState) {
    saveManagerState(currentTeamId, currentState);
  }
  const allManagers = {};
  const ids = new Set([...FAMILY.map(f => f.id), currentTeamId].filter(Boolean));
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('fpl-cc-v20:')) ids.add(k.split(':')[1]);
    if (k && k.startsWith('fpl-cc-v6:')) ids.add(k.split(':')[1]);
  }
  ids.forEach(id => {
    const st = (id === currentTeamId && currentState) ? currentState : loadManagerState(id);
    allManagers[id] = {
      players: st.players,
      scenarios: st.scenarios,
      activeScenarioId: st.activeScenarioId,
      plans: st.plans,
      plannedTeams: st.plannedTeams,
      budget: st.budget,
      bank: st.bank,
      freeTransfers: st.freeTransfers,
      ftManualOverride: st.ftManualOverride,
      bankManualOverride: st.bankManualOverride,
      plannerHorizon: st.plannerHorizon,
      managerName: st.managerName,
    };
  });

  return {
    app: 'FPL Command Center',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    activeTeamId: currentTeamId,
    nicknames: { ...NICKNAMES },
    preferences: {
      theme: localStorage.getItem('fpl-cc-theme') || 'dark',
      squadView: localStorage.getItem('fpl-cc-squad-view') || 'pitch',
      pitch3D: localStorage.getItem('fpl-cc-pitch-3d') !== 'false',
    },
    // Top-level fields for v13 single-team compatibility
    teamId: currentTeamId,
    players: currentState?.players || [],
    plans: currentState?.plans || [],
    scenarios: currentState?.scenarios || [],
    managers: allManagers,
  };
}

function validateAndImportBackup(rawText, currentTeamId) {
  // Save recovery point before import
  const preImportRecovery = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('fpl-cc-')) preImportRecovery[k] = localStorage.getItem(k);
  }
  try {
    localStorage.setItem('fpl-cc-pre-import-recovery', JSON.stringify(preImportRecovery));
  } catch (e) {}

  let data;
  try {
    data = JSON.parse(rawText);
  } catch (e) {
    throw new Error('Invalid JSON file — could not parse content.');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Backup file does not contain a valid JSON object.');
  }

  const isV20Multi = data.managers && typeof data.managers === 'object';
  const isV13Single = Array.isArray(data.players) || Array.isArray(data.plans) || Array.isArray(data.scenarios);
  if (!isV20Multi && !isV13Single) {
    throw new Error('Unrecognized backup structure — missing managers, scenarios, or plans.');
  }

  try {
    if (data.nicknames && typeof data.nicknames === 'object') {
      NICKNAMES = { ...DEFAULT_NICKNAMES, ...data.nicknames };
      localStorage.setItem('fpl-cc-nicknames', JSON.stringify(NICKNAMES));
    }
    if (data.preferences) {
      if (data.preferences.theme) localStorage.setItem('fpl-cc-theme', data.preferences.theme);
      if (data.preferences.squadView) localStorage.setItem('fpl-cc-squad-view', data.preferences.squadView);
      if (typeof data.preferences.pitch3D === 'boolean') localStorage.setItem('fpl-cc-pitch-3d', String(data.preferences.pitch3D));
    }

    let importedTeams = 0;
    if (isV20Multi) {
      Object.entries(data.managers).forEach(([id, mData]) => {
        if (!/^\d+$/.test(String(id))) return;
        const existing = loadManagerState(id);
        const mergedScenarios = mergeScenariosDeduplicated(existing.scenarios || [], mData.scenarios || []);
        const nextState = {
          ...existing,
          ...mData,
          scenarios: mergedScenarios.length ? mergedScenarios : existing.scenarios,
          activeScenarioId: mData.activeScenarioId && mergedScenarios.some(s => s.id === mData.activeScenarioId)
            ? mData.activeScenarioId
            : (mergedScenarios[0]?.id || existing.activeScenarioId),
        };
        saveManagerState(id, nextState);
        importedTeams++;
      });
    } else if (isV13Single) {
      const targetId = String(data.teamId || currentTeamId || '');
      if (!/^\d+$/.test(targetId)) {
        throw new Error('Backup file has no numeric Team ID.');
      }
      const existing = loadManagerState(targetId);
      let incomingScenarios = Array.isArray(data.scenarios) ? data.scenarios : [];
      if (!incomingScenarios.length && (Array.isArray(data.plans) || data.plannedTeams)) {
        const mig = migrateLegacyPlansToScenario(data);
        mig.name = 'Imported Plan (' + new Date().toLocaleDateString() + ')';
        incomingScenarios = [mig];
      }
      const mergedScenarios = mergeScenariosDeduplicated(existing.scenarios || [], incomingScenarios);
      const nextState = {
        ...existing,
        players: Array.isArray(data.players) && data.players.length ? data.players : existing.players,
        budget: Number(data.budget) || existing.budget,
        bank: typeof data.bank === 'number' ? data.bank : existing.bank,
        freeTransfers: Number(data.freeTransfers) || existing.freeTransfers,
        managerName: data.managerName || existing.managerName,
        scenarios: mergedScenarios,
        activeScenarioId: incomingScenarios[0]?.id || existing.activeScenarioId,
      };
      saveManagerState(targetId, nextState);
      importedTeams = 1;
    }

    return { importedTeams };
  } catch (err) {
    // Rollback from preImportRecovery
    try {
      Object.entries(preImportRecovery).forEach(([k, v]) => {
        if (v !== null) localStorage.setItem(k, v);
      });
    } catch (re) {}
    throw err;
  }
}

function mergeScenariosDeduplicated(existingList, incomingList) {
  const map = new Map();
  existingList.forEach(s => { if (s && s.id) map.set(s.id, s); });
  incomingList.forEach(s => {
    if (!s || typeof s !== 'object') return;
    const id = s.id || uid();
    const signature = JSON.stringify(s.gwPlans || {});
    const duplicateByContent = Array.from(map.values()).find(
      ex => ex.name === s.name && JSON.stringify(ex.gwPlans || {}) === signature
    );
    if (!duplicateByContent) {
      map.set(id, { ...s, id, gwPlans: s.gwPlans || {} });
    }
  });
  return Array.from(map.values());
}

/* ========== SUPABASE CLOUD SYNC ADAPTER (ZERO SECRET EXPOSURE) ========== */
const SUPA_CFG_KEY = 'fpl-cc-supabase-cfg';
const SUPA_SESSION_KEY = 'fpl-cc-supabase-session';

const CloudSync = {
  getConfig() {
    try {
      const cfg = JSON.parse(localStorage.getItem(SUPA_CFG_KEY) || 'null');
      if (cfg && cfg.url && cfg.anonKey) return cfg;
    } catch (e) {}
    return null;
  },
  saveConfig(url, anonKey) {
    const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
    const cleanKey = String(anonKey || '').trim();
    if (!cleanUrl || !cleanKey) throw new Error('Enter both Supabase Project URL and Publishable Anon Key.');
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cleanUrl) && !/^https?:\/\//i.test(cleanUrl)) {
      throw new Error('Supabase Project URL must start with https://');
    }
    // Guard against accidentally pasting service_role secret key
    try {
      const parts = cleanKey.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(atob(parts[1]));
        if (payload.role === 'service_role') {
          throw new Error('Security Block: Never use a service_role secret key in the browser! Use the public anon key.');
        }
      }
    } catch (e) {
      if (e.message.startsWith('Security Block')) throw e;
    }
    localStorage.setItem(SUPA_CFG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
  },
  clearConfig() {
    localStorage.removeItem(SUPA_CFG_KEY);
    localStorage.removeItem(SUPA_SESSION_KEY);
  },
  getSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SUPA_SESSION_KEY) || 'null');
      if (s && s.access_token && s.user) return s;
    } catch (e) {}
    return null;
  },
  async request(path, { method = 'GET', body = null, auth = true, prefer = '' } = {}) {
    const cfg = this.getConfig();
    if (!cfg) throw new Error('Supabase is not configured.');
    const session = this.getSession();
    const headers = {
      'apikey': cfg.anonKey,
      'Content-Type': 'application/json',
    };
    if (auth && session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    } else {
      headers['Authorization'] = `Bearer ${cfg.anonKey}`;
    }
    if (prefer) headers['Prefer'] = prefer;
    const res = await fetch(`${cfg.url}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : null,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) {}
    if (!res.ok) {
      const msg = json?.error_description || json?.msg || json?.message || ('HTTP ' + res.status);
      throw new Error(msg);
    }
    return json;
  },
  async signIn(email, password) {
    const data = await this.request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      auth: false,
      body: { email, password },
    });
    localStorage.setItem(SUPA_SESSION_KEY, JSON.stringify(data));
    return data;
  },
  async signUp(email, password, fplTeamId, displayName) {
    const data = await this.request('/auth/v1/signup', {
      method: 'POST',
      auth: false,
      body: { email, password, data: { fpl_team_id: fplTeamId, display_name: displayName } },
    });
    if (data?.access_token) {
      localStorage.setItem(SUPA_SESSION_KEY, JSON.stringify(data));
      await this.upsertProfile(fplTeamId, displayName).catch(() => {});
    }
    return data;
  },
  signOut() {
    localStorage.removeItem(SUPA_SESSION_KEY);
  },
  async upsertProfile(fplTeamId, displayName) {
    const session = this.getSession();
    if (!session?.user?.id) return;
    await this.request('/rest/v1/manager_profiles', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: {
        user_id: session.user.id,
        fpl_team_id: String(fplTeamId),
        display_name: displayName || 'Manager',
        updated_at: new Date().toISOString(),
      },
    });
  },
  async pushScenarios(fplTeamId, scenarios) {
    const session = this.getSession();
    if (!session?.user?.id) throw new Error('Sign in first to sync scenarios to the cloud.');
    const rows = (scenarios || []).map(sc => ({
      id: sc.id,
      user_id: session.user.id,
      fpl_team_id: String(fplTeamId),
      name: sc.name,
      is_shared: Boolean(sc.isShared),
      is_preferred: Boolean(sc.isPreferred),
      payload: sc,
      updated_at: new Date().toISOString(),
    }));
    if (rows.length) {
      await this.request('/rest/v1/manager_scenarios', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates',
        body: rows,
      });
    }
    // Also push shared nicknames
    await this.request('/rest/v1/family_shared_meta', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: {
        key: 'nicknames',
        payload: NICKNAMES,
        updated_by: session.user.id,
        updated_at: new Date().toISOString(),
      },
    }).catch(() => {});
  },
  async pullScenariosAndShared(fplTeamId) {
    const session = this.getSession();
    if (!session?.user?.id) throw new Error('Sign in first to pull cloud plans.');
    const rows = await this.request(`/rest/v1/manager_scenarios?select=*`);
    const myScenarios = [];
    const familySharedScenarios = [];
    (rows || []).forEach(r => {
      if (r.user_id === session.user.id && String(r.fpl_team_id) === String(fplTeamId)) {
        if (r.payload) myScenarios.push(r.payload);
      } else if (r.is_shared && r.payload) {
        familySharedScenarios.push({
          ...r.payload,
          fplTeamId: r.fpl_team_id,
        });
      }
    });
    const meta = await this.request(`/rest/v1/family_shared_meta?key=eq.nicknames&select=*`).catch(() => []);
    if (Array.isArray(meta) && meta[0]?.payload) {
      NICKNAMES = { ...DEFAULT_NICKNAMES, ...meta[0].payload };
      localStorage.setItem('fpl-cc-nicknames', JSON.stringify(NICKNAMES));
    }
    return { myScenarios, familySharedScenarios };
  }
};
