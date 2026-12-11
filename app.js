/* ==========================================================================
   FPL COMMAND CENTER 2.0 — app.js
   Main Application Controller, 9-Section Router, Official FPL Sync Lifecycle
   (with Free Hit Permanent Squad Resolution), My Team View, Official &
   Multilingual News, Settings, Supabase Cloud Sync UI & Data Safety
   ========================================================================== */

let state = null;
let teamId = null;
let pickedId = null;
let liveDataCache = {};
let isSyncing = false;
let syncTimer = null;
let currentViewName = 'dashboard';
let myTeamDisplayMode = 'live'; // 'live' (current GW squad, e.g. FH) | 'permanent' (next GW returning squad)
let newsSubTab = 'official';
let newsCache = { tweets: [], lastFetch: 0, filter: 'all' };
let newsLoading = false;

let squadView = localStorage.getItem('fpl-cc-squad-view') || 'pitch';
let pitch3D = localStorage.getItem('fpl-cc-pitch-3d') !== 'false';

const NITTER_INSTANCES = [
  'https://nitter.kareem.one',
  'https://nitter.meowing.monster',
  'https://xcancel.com',
];

const NEWS_ACCOUNTS = [
  { handle: 'OfficialFPL',     lang: 'en', flag: '🇬🇧', label: 'Fantasy Premier League' },
  { handle: 'FFScout',         lang: 'en', flag: '🇬🇧', label: 'Fantasy Football Scout' },
  { handle: 'FPLStatus',       lang: 'en', flag: '🇬🇧', label: 'FPL Status' },
  { handle: 'FPLPriceChanges', lang: 'en', flag: '🇬🇧', label: 'FPL Price Changes' },
  { handle: 'zaghal2001',      lang: 'ar', flag: '🇸🇦', label: 'Zaghal FPL' },
  { handle: 'FPL_UCF',         lang: 'ar', flag: '🇸🇦', label: 'FPL UCF' },
  { handle: 'FantasyplMania',  lang: 'ar', flag: '🇸🇦', label: 'FantasyPL Mania' },
  { handle: 'alkufani',        lang: 'ar', flag: '🇸🇦', label: 'Ali Adam' },
  { handle: 'OnsOranje',       lang: 'nl', flag: '🇳🇱', label: 'Ons Oranje' },
  { handle: 'OpaToivonen',     lang: 'nl', flag: '🇳🇱', label: 'Opa Toivonen' },
];

function saveState() {
  if (!teamId || !state) return;
  saveManagerState(teamId, state);
}

/* ==========================================================================
   THEME & APPEARANCE
   ========================================================================== */
function applyTheme(mode) {
  const isLight = mode === 'light';
  document.documentElement.classList.toggle('light-mode', isLight);
  document.body.classList.toggle('light-mode', isLight);
  const welcomeBtn = document.getElementById('theme-toggle-welcome');
  const appBtn = document.getElementById('theme-toggle-app');
  if (welcomeBtn) welcomeBtn.textContent = isLight ? '☀️ Light' : '🌙 Dark';
  if (appBtn) appBtn.textContent = isLight ? '☀️' : '🌙';
  const setSel = document.getElementById('set-theme');
  if (setSel) setSel.value = isLight ? 'light' : 'dark';
}

function toggleTheme() {
  const next = document.body.classList.contains('light-mode') ? 'dark' : 'light';
  localStorage.setItem('fpl-cc-theme', next);
  applyTheme(next);
  toast(next === 'light' ? '☀️ Switched to Daylight theme' : '🌙 Switched to Dark Navy theme');
}

function applyThemeFromSettings(mode) {
  localStorage.setItem('fpl-cc-theme', mode);
  applyTheme(mode);
}

(function initThemeOnLoad() {
  const saved = localStorage.getItem('fpl-cc-theme');
  applyTheme(saved || 'dark');
})();

function toggleSquadView() {
  squadView = squadView === 'pitch' ? 'list' : 'pitch';
  localStorage.setItem('fpl-cc-squad-view', squadView);
  updateViewToggleButtons();
  renderTeamView();
}

function updateViewToggleButtons() {
  const btn = document.getElementById('view-toggle-team');
  if (btn) btn.textContent = squadView === 'pitch' ? '📋 List View' : '⚽ Pitch View';
  const btn3d = document.getElementById('pitch-3d-btn-team');
  if (btn3d) btn3d.textContent = pitch3D ? '🏟️ 3D Pitch' : '📋 2D Board';
}

function togglePitch3D() {
  pitch3D = !pitch3D;
  localStorage.setItem('fpl-cc-pitch-3d', String(pitch3D));
  updateViewToggleButtons();
  renderTeamView();
  if (currentViewName === 'planner') renderSeasonPlanner();
}

/* ==========================================================================
   WELCOME & AUTH LIFECYCLE
   ========================================================================== */
function renderManagerPicker() {
  const wrap = document.getElementById('manager-picker');
  if (!wrap) return;
  wrap.innerHTML = FAMILY.map(m => `
    <button class="manager-pill" data-id="${m.id}" onclick="pickManager('${m.id}', this)">
      <div class="manager-avatar">${m.emoji}</div>
      <div class="manager-pill-info">
        <div class="manager-pill-name">${escapeHtml(m.name)}</div>
        <small>ID ${m.id} · ${escapeHtml(NICKNAMES[m.id] || '')}</small>
      </div>
    </button>
  `).join('');

  const cloudBadge = document.getElementById('welcome-cloud-badge');
  if (cloudBadge) {
    const cfg = CloudSync.getConfig();
    const sess = CloudSync.getSession();
    if (cfg && sess) {
      cloudBadge.className = 'badge mint';
      cloudBadge.textContent = '☁️ Family Cloud Sync Connected';
    } else if (cfg) {
      cloudBadge.className = 'badge cyan';
      cloudBadge.textContent = '☁️ Cloud Ready (Sign in via Settings)';
    }
  }
}

function pickManager(id, el) {
  pickedId = id;
  document.querySelectorAll('.manager-pill').forEach(p => p.classList.remove('selected'));
  if (el) el.classList.add('selected');
  const inp = document.getElementById('welcome-team-id');
  if (inp) inp.value = id;
}

function startApp() {
  const inpVal = document.getElementById('welcome-team-id')?.value?.trim() || '';
  const id = inpVal || pickedId;
  if (!id) return toast('Select a family manager or enter an FPL Team ID', true);
  if (!/^\d+$/.test(id)) return toast('FPL Team ID must contain numbers only', true);

  teamId = id;
  captainHistoryCache = null;
  state = loadManagerState(id);
  const fam = FAMILY.find(f => f.id === id);
  if (fam && !state.managerName) state.managerName = fam.name;

  localStorage.setItem('fpl-cc-last-team', id);
  document.getElementById('welcome').style.display = 'none';
  document.getElementById('app').style.display = 'block';

  updateViewToggleButtons();
  renderAll();
  startAutoSync();
  syncAll(false);
}

async function logout() {
  const ok = await askConfirm({
    title: 'Switch Manager',
    message: 'Return to the manager selection screen? All your scenarios and settings are saved.',
    confirmText: 'Switch Manager',
    danger: false,
  });
  if (!ok) return;
  saveState();
  teamId = null;
  state = null;
  pickedId = null;
  document.getElementById('app').style.display = 'none';
  document.getElementById('welcome').style.display = 'flex';
  renderManagerPicker();
}

/* ==========================================================================
   9-SECTION NAVIGATION ROUTER
   ========================================================================== */
function switchView(name, btnEl = null) {
  currentViewName = name;
  document.querySelectorAll('.main-tab').forEach(t => {
    t.classList.toggle('active', t.getAttribute('data-view') === name);
  });
  if (btnEl) btnEl.classList.add('active');

  document.querySelectorAll('.view').forEach(v => { v.style.display = 'none'; });
  const target = document.getElementById('view-' + name);
  if (target) target.style.display = 'block';

  if (name === 'dashboard') renderDashboard();
  else if (name === 'team') renderTeamView();
  else if (name === 'planner') renderSeasonPlanner();
  else if (name === 'players') {
    if (playerSubTab === 'search') renderPlayers();
    else if (playerSubTab === 'compare') renderPlayerComparison();
    else renderRecommendationEngine();
  }
  else if (name === 'fixtures') renderFixtureExplorer();
  else if (name === 'leaderboard') renderLeaderboard();
  else if (name === 'history') renderHistory();
  else if (name === 'news') renderNewsTab();
  else if (name === 'settings') renderSettingsView();

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ==========================================================================
   CENTRALIZED OFFICIAL FPL SYNCHRONIZATION ENGINE
   ========================================================================== */
async function syncAll(showToast = true) {
  if (isSyncing || !teamId || !state) return;
  isSyncing = true;

  const dashBtn = document.getElementById('sync-btn');
  if (dashBtn) { dashBtn.disabled = true; dashBtn.textContent = '⏳ Syncing...'; }
  updateSyncIndicator();
  if (showToast) toast('↻ Synchronizing official FPL data...');

  try {
    // 1. Fetch Bootstrap & All 380 Fixtures in parallel
    const [boot, allFixtures] = await Promise.all([
      FplApi.fetchBootstrap(showToast),
      FplApi.fetchAllFixtures(showToast),
    ]);

    state.bootstrap = {
      elements: boot.elements || [],
      teams: boot.teams || [],
      events: boot.events || [],
      chips: boot.chips || [],
      game_settings: boot.game_settings || {},
    };
    state.allFixtures = Array.isArray(allFixtures) ? allFixtures : [];

    // Determine Current & Next Gameweek
    const liveEvent = boot.events.find(e => e.is_current);
    const nextEvent = boot.events.find(e => e.is_next);
    const finishedEvents = boot.events.filter(e => e.finished);

    let currentGW = 1;
    if (liveEvent) currentGW = liveEvent.id;
    else if (finishedEvents.length) currentGW = Math.max(...finishedEvents.map(e => e.id));
    else if (nextEvent) currentGW = Math.max(1, nextEvent.id - 1);

    state.currentGW = currentGW;
    state.nextGW = nextEvent?.id || Math.min(38, currentGW + 1);
    state.nextDeadline = nextEvent?.deadline_time || null;

    // 2. Fetch Live GW Points + All 5 Family Members + Active Manager Transfers
    const membersToFetch = [...FAMILY];
    if (!membersToFetch.some(m => m.id === teamId)) {
      membersToFetch.push({ id: teamId, name: state.managerName || 'Manager', emoji: '⚽', color: '#38bdf8' });
    }

    const [liveGwMap, myTransfers, familyResults] = await Promise.all([
      FplApi.fetchLiveGW(currentGW, showToast).catch(() => ({})),
      FplApi.fetchTransfers(teamId, showToast).catch(() => []),
      FplApi.runChunked(membersToFetch, async (m) => {
        const [picks, history, entry] = await Promise.all([
          FplApi.fetchPicks(m.id, currentGW, showToast).catch(() => null),
          FplApi.fetchHistory(m.id, showToast).catch(() => null),
          FplApi.fetchEntry(m.id, showToast).catch(() => null),
        ]);
        return { ...m, picks, history, entry };
      }, 3),
    ]);

    liveDataCache[currentGW] = liveGwMap;
    state.transferHistory = Array.isArray(myTransfers) ? myTransfers : [];
    state.familyData = familyResults;

    const mine = familyResults.find(f => f.id === teamId);
    if (mine?.entry) {
      const fullName = `${mine.entry.player_first_name || ''} ${mine.entry.player_last_name || ''}`.trim();
      if (fullName && (!state.managerName || state.managerName === 'Manager')) {
        state.managerName = fullName;
      }
    }

    state.usedChipsHistory = Array.isArray(mine?.history?.chips) ? mine.history.chips : [];

    // 3. Hydrate Live GW Squad AND Permanent Squad (Critical Free Hit Handling!)
    if (mine?.picks) {
      const activeChip = mine.picks.active_chip || state.usedChipsHistory.find(c => c.event === currentGW)?.name || null;
      state.currentGwActiveChip = activeChip;

      state.liveGwPlayers = FplData.hydrateSquadFromPicks(
        mine.picks,
        state.bootstrap,
        state.transferHistory,
        state.usedChipsHistory
      );
      state.liveBank = (mine.picks.entry_history?.bank || 0) / 10;

      if (activeChip === 'freehit' && currentGW > 1) {
        // Fetch pre-Free Hit permanent squad from (currentGW - 1)!
        const prevPicks = await FplApi.fetchPicks(teamId, currentGW - 1, showToast).catch(() => null);
        if (prevPicks?.picks?.length) {
          state.players = FplData.hydrateSquadFromPicks(
            prevPicks,
            state.bootstrap,
            state.transferHistory,
            state.usedChipsHistory
          );
          state.bank = (prevPicks.entry_history?.bank || 0) / 10;
          state.budget = prevPicks.entry_history?.value
            ? (prevPicks.entry_history.value / 10)
            : Number((state.bank + state.players.reduce((s, p) => s + p.currentPrice, 0)).toFixed(1));
        } else {
          state.players = state.liveGwPlayers.map(p => ({ ...p }));
          state.bank = state.liveBank;
        }
      } else {
        state.players = state.liveGwPlayers.map(p => ({ ...p }));
        state.bank = state.liveBank;
        state.budget = mine.picks.entry_history?.value
          ? (mine.picks.entry_history.value / 10)
          : Number((state.bank + state.players.reduce((s, p) => s + p.currentPrice, 0)).toFixed(1));
      }
    }

    // 4. Calculate Exact Entering Free Transfers for nextGW
    state.freeTransfers = FplData.calculateEnteringFreeTransfers(
      mine?.history?.current || [],
      state.usedChipsHistory,
      state.bootstrap.game_settings
    );

    // 5. Compute Market Price Risers & Fallers
    computeMarketMomentum(state.bootstrap.elements);

    state.lastSync = Date.now();
    state.lastKnownGW = currentGW;
    saveState();
    renderAll();

    const syncStatusEl = document.getElementById('sync-status');
    if (syncStatusEl) {
      syncStatusEl.textContent = `Last synced ${new Date(state.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · Official GW${currentGW} data active`;
    }
    if (showToast) toast(`✅ Synchronized GW${currentGW} official FPL data`);
  } catch (err) {
    console.error('Sync failed:', err);
    renderSystemBanner('error', `⚠️ Live FPL sync encountered an issue (${err.message}). Showing your latest cached data.`);
    if (showToast) toast(`Sync error: ${err.message}`, true);
  } finally {
    isSyncing = false;
    if (dashBtn) { dashBtn.disabled = false; dashBtn.textContent = '↻ Sync FPL Data'; }
    updateSyncIndicator();
  }
}

function computeMarketMomentum(elements) {
  if (!Array.isArray(elements)) return;
  const active = elements.filter(e => (e.minutes || 0) > 0);
  state.priceRisers = active
    .filter(e => e.cost_change_event > 0 || (e.transfers_in_event - e.transfers_out_event) > 35000)
    .sort((a, b) => ((b.transfers_in_event - b.transfers_out_event) + b.cost_change_event * 500000) - ((a.transfers_in_event - a.transfers_out_event) + a.cost_change_event * 500000))
    .slice(0, 5)
    .map(e => ({
      fplId: e.id,
      name: e.web_name,
      price: e.now_cost / 10,
      change: (e.cost_change_event || 0) / 10,
      net: (e.transfers_in_event || 0) - (e.transfers_out_event || 0),
    }));

  state.priceFallers = active
    .filter(e => e.cost_change_event < 0 || (e.transfers_out_event - e.transfers_in_event) > 35000)
    .sort((a, b) => ((b.transfers_out_event - b.transfers_in_event) - b.cost_change_event * 500000) - ((a.transfers_out_event - a.transfers_in_event) - a.cost_change_event * 500000))
    .slice(0, 5)
    .map(e => ({
      fplId: e.id,
      name: e.web_name,
      price: e.now_cost / 10,
      change: (e.cost_change_event || 0) / 10,
      net: (e.transfers_in_event || 0) - (e.transfers_out_event || 0),
    }));
}

function updateSyncIndicator() {
  const dot = document.getElementById('sync-dot');
  const lbl = document.getElementById('sync-label-top');
  if (!dot || !lbl) return;
  if (isSyncing) {
    dot.className = 'sync-dot syncing';
    lbl.textContent = 'Syncing...';
    return;
  }
  const last = state?.lastSync || 0;
  if (!last) {
    dot.className = 'sync-dot old';
    lbl.textContent = 'Not Synced';
    return;
  }
  const age = Date.now() - last;
  if (age < 30 * 60 * 1000) {
    dot.className = 'sync-dot fresh';
    lbl.textContent = timeAgo(last);
  } else if (age < 6 * 3600 * 1000) {
    dot.className = 'sync-dot stale';
    lbl.textContent = timeAgo(last);
  } else {
    dot.className = 'sync-dot old';
    lbl.textContent = 'Stale · ' + timeAgo(last);
  }
}

function renderSystemBanner(type = null, customMsg = null) {
  const wrap = document.getElementById('system-banner');
  if (!wrap || !state) return;

  if (customMsg) {
    wrap.style.display = 'block';
    wrap.innerHTML = `
      <div class="system-banner-inner ${type || ''}">
        <span>${escapeHtml(customMsg)}</span>
        <button class="btn small" onclick="syncAll(true)">Retry Sync</button>
      </div>
    `;
    return;
  }

  const age = state.lastSync ? (Date.now() - state.lastSync) : Infinity;
  if (state.lastSync && age > 6 * 3600 * 1000) {
    wrap.style.display = 'block';
    wrap.innerHTML = `
      <div class="system-banner-inner">
        <span>⚠️ Data was last synchronized ${timeAgo(state.lastSync)}. Prices, injury flags, or live points may have updated.</span>
        <button class="btn small primary" onclick="syncAll(true)">↻ Refresh Now</button>
      </div>
    `;
  } else if (state.currentGwActiveChip === 'freehit') {
    wrap.style.display = 'block';
    wrap.innerHTML = `
      <div class="system-banner-inner info">
        <span>🏠 <strong>Free Hit Active in GW${state.currentGW}:</strong> Live scores reflect your GW${state.currentGW} Free Hit picks, while your <strong>Advanced Planner</strong> automatically uses your returning GW${state.currentGW - 1} permanent squad for GW${state.nextGW || (state.currentGW + 1)}+.</span>
        <button class="btn small" onclick="document.getElementById('system-banner').style.display='none'">Dismiss</button>
      </div>
    `;
  } else {
    wrap.style.display = 'none';
  }
}

function startAutoSync() {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    if (!isSyncing && state && teamId && (Date.now() - (state.lastSync || 0) > 30 * 60 * 1000)) {
      syncAll(false);
    }
    updateSyncIndicator();
  }, 60 * 1000);
}

/* ==========================================================================
   HEADER, DEADLINE COUNTDOWN & DASHBOARD RENDERERS
   ========================================================================== */
function renderAll() {
  if (!state) return;
  renderHeader();
  renderSystemBanner();
  updateTabBadges();

  if (currentViewName === 'dashboard') renderDashboard();
  else if (currentViewName === 'team') renderTeamView();
  else if (currentViewName === 'planner') renderSeasonPlanner();
  else if (currentViewName === 'players') setPlayerSubTab(playerSubTab);
  else if (currentViewName === 'fixtures') renderFixtureExplorer();
  else if (currentViewName === 'leaderboard') renderLeaderboard();
  else if (currentViewName === 'history') renderHistory();
  else if (currentViewName === 'news') renderNewsTab();
  else if (currentViewName === 'settings') renderSettingsView();
}

function renderHeader() {
  const mine = state.familyData?.find(f => f.id === teamId);
  const hist = mine?.history?.current || [];
  const latest = hist[hist.length - 1];
  const squadVal = state.players.reduce((s, p) => s + Number(p.currentPrice || p.price || 0), 0);

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('hdr-manager', state.managerName || '—');
  setTxt('hdr-points', latest?.total_points ?? '—');
  setTxt('hdr-rank', fmtRank(latest?.overall_rank || 0));
  setTxt('hdr-bank', fmt(state.bankManualOverride ?? state.bank));
  setTxt('hdr-value', fmt(latest?.value ? (latest.value / 10) : squadVal));
  setTxt('hdr-ft', String(state.ftManualOverride ?? state.freeTransfers ?? 1));
  if (state.nextGW) setTxt('hdr-deadline-lbl', `GW${state.nextGW} Deadline`);
}

function updateTabBadges() {
  const plannerTab = document.querySelector('[data-view="planner"]');
  if (!plannerTab || !state) return;
  const sc = PlannerEngine.getActiveScenario();
  const hasPlans = Object.values(sc?.gwPlans || {}).some(
    g => (g?.transfers?.length > 0) || Boolean(g?.chip)
  );
  plannerTab.classList.toggle('has-plan', hasPlans);
}

function startCountdown() {
  function tick() {
    if (document.visibilityState === 'hidden') return;
    const el = document.getElementById('hdr-deadline');
    const wrap = document.getElementById('hdr-deadline-wrap');
    if (!el) return;
    const dl = state?.nextDeadline;
    if (!dl) { el.textContent = '—'; return; }
    const diff = new Date(dl).getTime() - Date.now();
    if (diff <= 0) { el.textContent = 'LIVE'; return; }
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    el.textContent = d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
    if (wrap) wrap.classList.toggle('urgent', diff < 6 * 3600000);
  }
  tick();
  setInterval(tick, 1000);
}

function renderDashboard() {
  const titleEl = document.getElementById('dash-welcome-title');
  if (titleEl) {
    titleEl.textContent = state.managerName ? `Welcome back, ${state.managerName.split(' ')[0]}` : 'Command Overview';
  }
  const gwBadge = document.getElementById('dash-gw-badge');
  if (gwBadge && state.currentGW) {
    const ev = state.bootstrap?.events?.find(e => e.id === state.currentGW);
    const statusTxt = ev?.finished ? 'Final' : ev?.is_current ? 'Live' : 'Active';
    gwBadge.innerHTML = `<span class="badge cyan">GW${state.currentGW} · ${statusTxt}</span>`;
  }

  renderGWGlanceBanner();
  renderMiniLeaderboard();
  renderDashboardCaptainBox();
  renderMiniPlans();
  renderDashboardPriceChanges();
  renderOverviewStats();
}

function renderGWGlanceBanner() {
  const el = document.getElementById('gw-glance-banner');
  if (!el) return;
  const mine = state.familyData?.find(f => f.id === teamId);
  const hist = mine?.history?.current || [];
  const latest = hist[hist.length - 1];
  if (!latest) {
    el.innerHTML = '<div class="empty">Click <strong>Sync FPL Data</strong> to load your live gameweek dashboard.</div>';
    return;
  }

  const activeSquad = state.liveGwPlayers?.length ? state.liveGwPlayers : state.players;
  const liveMap = liveDataCache[state.currentGW] || {};
  const withPts = activeSquad.map(p => ({
    ...p,
    livePts: liveMap[p.fplId]?.stats?.total_points ?? p.gwPoints ?? 0,
  })).sort((a, b) => b.livePts - a.livePts);

  const topP = withPts[0];
  const cap = withPts.find(p => p.captain);
  const avg = FplData.getGlobalAverageForGW(state.bootstrap, latest.event);
  const diff = (latest.points || 0) - avg;

  el.innerHTML = `
    <div class="gw-glance-banner">
      <div class="glance-stat">
        <div class="label">GW${latest.event} Official Score</div>
        <div class="value cyan">${latest.points || 0} pts</div>
        <div class="sub" style="color:${diff >= 0 ? 'var(--mint)' : 'var(--red)'}">${diff >= 0 ? '+' + diff : diff} vs FPL Global Avg (${avg})</div>
      </div>
      <div class="glance-stat">
        <div class="label">Overall FPL Rank</div>
        <div class="value">${fmtRank(latest.overall_rank)}</div>
        <div class="sub">GW Rank: ${fmtRank(latest.rank)}${state.currentGwActiveChip ? ` · ${CHIP_NAME[state.currentGwActiveChip]}` : ''}</div>
      </div>
      <div class="glance-stat">
        <div class="label">Star Performer</div>
        <div class="value good">${topP ? topP.livePts + ' pts' : '—'}</div>
        <div class="sub">${topP ? `${escapeHtml(topP.name)} (${escapeHtml(topP.team)})` : '—'}</div>
      </div>
      <div class="glance-stat">
        <div class="label">Captain Return</div>
        <div class="value gold">${cap ? (cap.livePts * (cap.multiplier || 2)) + ' pts' : '—'}</div>
        <div class="sub">${cap ? `© ${escapeHtml(cap.name)} (${cap.livePts}×${cap.multiplier || 2})` : 'Not set'}</div>
      </div>
    </div>
  `;
}

function renderDashboardCaptainBox() {
  const el = document.getElementById('captain-suggestion');
  if (!el) return;
  if (!state.bootstrap || !state.players.length) {
    el.innerHTML = '<div class="empty">Sync to compute data-driven captain picks</div>';
    return;
  }
  const startGW = PlannerEngine.getPlannerStartGW();
  const candidates = state.players
    .filter(p => p.status === 'a')
    .map(p => {
      const fx = FplData.getTeamFixturesInRange(state.allFixtures, state.bootstrap, p.teamId, startGW, startGW)[startGW] || [];
      const est = FplData.estimatePlayerGWPoints(p, fx);
      const fixStr = fx.length ? fx.map(f => (f.isHome ? 'vs ' : '@ ') + f.oppShort).join(' + ') : 'BLANK';
      return { p, est, fixStr, diff: fx[0]?.difficulty || 5 };
    })
    .sort((a, b) => b.est - a.est)
    .slice(0, 4);

  const medals = ['🥇', '🥈', '🥉', '4'];
  el.innerHTML = `
    <div class="leaderboard-card">
      ${candidates.map((c, i) => `
        <div class="lb-row mini" onclick="openPlayerProfileByFplId(${c.p.fplId})">
          <div class="lb-rank">${medals[i]}</div>
          <div>
            <div class="lb-name">${escapeHtml(c.p.name)} <span class="pos-badge" data-pos="${c.p.pos}">${c.p.pos}</span></div>
            <div class="lb-teamname">${escapeHtml(c.p.team)} · Form ${c.p.form.toFixed(1)} · xGI ${c.p.xGI.toFixed(1)}</div>
          </div>
          <div class="lb-stat"><span class="fdr-cell" data-diff="${c.diff}" style="min-width:52px">${escapeHtml(c.fixStr)}</span></div>
          <div class="lb-stat" style="color:var(--cyan)">${c.est}<small>Est*</small></div>
        </div>
      `).join('')}
    </div>
  `;
}

function renderDashboardPriceChanges() {
  const el = document.getElementById('price-changes');
  if (!el) return;
  const risers = state.priceRisers || [];
  const fallers = state.priceFallers || [];
  if (!risers.length && !fallers.length) {
    el.innerHTML = '<div class="empty">Sync to view market transfer momentum</div>';
    return;
  }
  const fmtNet = n => (n >= 0 ? '+' : '-') + Math.round(Math.abs(n) / 1000) + 'k';
  el.innerHTML = `
    <div class="grid-2" style="gap:12px">
      <div class="leaderboard-card">
        <div style="padding:8px 12px;font-size:0.72rem;font-weight:800;color:var(--mint);border-bottom:1px solid var(--border)">📈 TOP RISERS / INFLOWS</div>
        ${risers.map(r => `
          <div class="lb-row mini" style="grid-template-columns:1fr 56px 64px;padding:8px 12px" onclick="openPlayerProfileByFplId(${r.fplId})">
            <div><strong>${escapeHtml(r.name)}</strong></div>
            <div class="lb-stat">${fmt(r.price)}</div>
            <div class="lb-stat" style="color:var(--mint);font-size:0.78rem">${fmtNet(r.net)}</div>
          </div>
        `).join('')}
      </div>
      <div class="leaderboard-card">
        <div style="padding:8px 12px;font-size:0.72rem;font-weight:800;color:var(--red);border-bottom:1px solid var(--border)">📉 TOP FALLERS / OUTFLOWS</div>
        ${fallers.map(r => `
          <div class="lb-row mini" style="grid-template-columns:1fr 56px 64px;padding:8px 12px" onclick="openPlayerProfileByFplId(${r.fplId})">
            <div><strong>${escapeHtml(r.name)}</strong></div>
            <div class="lb-stat">${fmt(r.price)}</div>
            <div class="lb-stat" style="color:var(--red);font-size:0.78rem">${fmtNet(r.net)}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderOverviewStats() {
  const size = state.players.length;
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('stat-size', `${size}/15`);
  const injuredCount = state.players.filter(p => p.status && p.status !== 'a').length;
  setTxt('stat-size-sub', size === 15 ? (injuredCount ? `${injuredCount} fitness alert(s)` : 'All 15 fit & valid') : 'Sync to load');

  const mine = state.familyData?.find(f => f.id === teamId);
  const hist = mine?.history?.current || [];
  if (hist.length) {
    const latest = hist[hist.length - 1];
    const best = hist.reduce((m, g) => g.points > m.points ? g : m, hist[0]);
    const worst = hist.reduce((m, g) => g.points < m.points ? g : m, hist[0]);
    setTxt('stat-gwpts', String(latest.points));
    setTxt('stat-gwpts-sub', `GW${latest.event} · Bench: ${latest.points_on_bench || 0} pts`);
    setTxt('stat-best', `${best.points} pts`);
    setTxt('stat-best-sub', `Achieved in GW${best.event}`);
    setTxt('stat-worst', `${worst.points} pts`);
    setTxt('stat-worst-sub', `Recorded in GW${worst.event}`);
  }
}

/* ==========================================================================
   2. MY TEAM VIEW (LIVE MATCHDAY + PERMANENT SQUAD TOGGLE ON FREE HIT)
   ========================================================================== */
function setMyTeamDisplayMode(mode) {
  myTeamDisplayMode = mode;
  renderTeamView();
}

function renderTeamView() {
  const pitchEl = document.getElementById('pitch-view-team');
  const listEl = document.getElementById('list-view-team');
  const banner = document.getElementById('team-summary-banner');
  const fhWrap = document.getElementById('team-fh-toggle-wrap');
  if (!pitchEl || !listEl) return;

  const isFreeHitWeek = state?.currentGwActiveChip === 'freehit' && state.liveGwPlayers?.length && state.players?.length;
  if (fhWrap) {
    if (isFreeHitWeek) {
      fhWrap.style.display = 'inline-flex';
      fhWrap.innerHTML = `
        <div class="sub-tabs" style="margin-bottom:0">
          <button class="sub-tab ${myTeamDisplayMode === 'live' ? 'active' : ''}" onclick="setMyTeamDisplayMode('live')">🏠 GW${state.currentGW} Free Hit Squad</button>
          <button class="sub-tab ${myTeamDisplayMode === 'permanent' ? 'active' : ''}" onclick="setMyTeamDisplayMode('permanent')">🔄 Permanent Squad (GW${state.nextGW})</button>
        </div>
      `;
    } else {
      fhWrap.style.display = 'none';
      myTeamDisplayMode = 'live';
    }
  }

  const activeSquad = (isFreeHitWeek && myTeamDisplayMode === 'live')
    ? state.liveGwPlayers
    : (state?.players || []);

  if (!activeSquad.length) {
    pitchEl.style.display = 'block';
    listEl.style.display = 'none';
    pitchEl.innerHTML = '<div class="empty"><span class="emoji">⚽</span>Click <strong>Sync FPL Data</strong> to load your squad</div>';
    if (banner) banner.innerHTML = '';
    return;
  }

  const starters = activeSquad.filter(p => !p.bench);
  const bench = activeSquad.filter(p => p.bench);
  const defC = starters.filter(p => p.pos === 'DEF').length;
  const midC = starters.filter(p => p.pos === 'MID').length;
  const fwdC = starters.filter(p => p.pos === 'FWD').length;
  const formation = `${defC}-${midC}-${fwdC}`;
  const cap = starters.find(p => p.captain);
  const vc = starters.find(p => p.vice);
  const liveMap = liveDataCache[state.currentGW] || {};

  let totalLive = 0;
  starters.forEach(p => {
    const pts = liveMap[p.fplId]?.stats?.total_points ?? p.gwPoints ?? 0;
    totalLive += pts * (p.captain ? (p.multiplier || 2) : 1);
  });
  const benchLive = bench.reduce((s, p) => s + (liveMap[p.fplId]?.stats?.total_points ?? p.gwPoints ?? 0), 0);

  if (banner) {
    banner.innerHTML = `
      <div class="stat-card cyan">
        <div class="label">${myTeamDisplayMode === 'permanent' && isFreeHitWeek ? 'Squad Mode' : `GW${state.currentGW || ''} Live Points`}</div>
        <div class="value">${myTeamDisplayMode === 'permanent' && isFreeHitWeek ? 'Permanent' : `${totalLive} pts`}</div>
        <div class="sub">${myTeamDisplayMode === 'permanent' && isFreeHitWeek ? `Returning for GW${state.nextGW}` : `Bench: ${benchLive} pts`}</div>
      </div>
      <div class="stat-card">
        <div class="label">Formation</div>
        <div class="value">${formation}</div>
        <div class="sub">11 Starters · 4 Subs</div>
      </div>
      <div class="stat-card gold">
        <div class="label">Captain / Vice</div>
        <div class="value" style="font-size:1.15rem">👑 ${escapeHtml(cap?.name || '—')}</div>
        <div class="sub">🎗️ Vice: ${escapeHtml(vc?.name || '—')}</div>
      </div>
      <div class="stat-card mint">
        <div class="label">Total Selling Value</div>
        <div class="value">${fmt(activeSquad.reduce((s, p) => s + (p.sellingPrice ?? p.price), 0) + state.bank)}</div>
        <div class="sub">Bank: ${fmt(state.bank)} · ${state.freeTransfers} FT</div>
      </div>
    `;
  }

  if (squadView === 'list') {
    pitchEl.style.display = 'none';
    listEl.style.display = 'grid';
    renderMyTeamList(listEl, activeSquad, liveMap);
  } else {
    listEl.style.display = 'none';
    pitchEl.style.display = 'block';
    renderMyTeamPitch(pitchEl, starters, bench, formation, liveMap);
  }
}

function renderMyTeamPitch(container, starters, bench, formation, liveMap) {
  const gk = starters.filter(p => p.pos === 'GK');
  const def = starters.filter(p => p.pos === 'DEF');
  const mid = starters.filter(p => p.pos === 'MID');
  const fwd = starters.filter(p => p.pos === 'FWD');

  const renderCard = (p, isBench) => {
    const s = liveMap[p.fplId]?.stats || {};
    const rawPts = s.total_points ?? p.gwPoints ?? 0;
    const mult = (!isBench && p.captain) ? (p.multiplier || 2) : 1;
    const pts = rawPts * mult;
    const injury = p.status && p.status !== 'a';
    const events = [];
    if (s.goals_scored) events.push(`⚽${s.goals_scored > 1 ? s.goals_scored : ''}`);
    if (s.assists) events.push(`👟${s.assists > 1 ? s.assists : ''}`);
    if (s.bonus) events.push(`🅱️${s.bonus}`);

    return `
      <div class="pitch-card ${p.captain ? 'captain' : ''} ${p.vice ? 'vice' : ''} ${injury ? 'injured' : ''}"
           onclick="openPlayerProfileByFplId(${p.fplId})">
        ${p.captain ? '<div class="pitch-badge-c">C</div>' : ''}
        ${!p.captain && p.vice ? '<div class="pitch-badge-v">V</div>' : ''}
        ${injury ? `<div class="pitch-badge-inj" title="${escapeHtml(p.news)}">!</div>` : ''}
        <div class="pitch-card-body">
          <div class="pitch-card-img-wrap">
            <img class="player-photo" src="${p.photo || FALLBACK_AVATAR_SVG}" alt="" onerror="this.onerror=null;this.src=FALLBACK_AVATAR_SVG;">
            ${p.badge ? `<img class="pitch-club-badge" src="${p.badge}" alt="" onerror="this.style.display='none'">` : ''}
            <span class="pitch-price-tag">£${(p.sellingPrice ?? p.price).toFixed(1)}</span>
          </div>
          <div class="pitch-name">${escapeHtml(p.name)}</div>
          <div class="pitch-pts ${pts >= 10 ? 'haul' : ''}">${pts} pts</div>
          ${events.length ? `<div class="pitch-events">${events.join(' ')}</div>` : ''}
        </div>
      </div>
    `;
  };

  const benchLabels = ['GK Sub', '1st Sub', '2nd Sub', '3rd Sub'];
  container.innerHTML = `
    <div class="pitch-stadium-wrap">
      <div class="pitch-view ${pitch3D ? 'pitch-3d' : 'pitch-2d'}">
        <div class="pitch-grass"></div>
        <div class="pitch-lines"></div>
        <div class="pitch-center-circle"></div>
        <div class="pitch-penalty-top"></div>
        <div class="pitch-penalty-bottom"></div>
        <div class="pitch-rows">
          <div class="pitch-row fwd">${fwd.map(p => renderCard(p, false)).join('')}</div>
          <div class="pitch-row mid">${mid.map(p => renderCard(p, false)).join('')}</div>
          <div class="pitch-row def">${def.map(p => renderCard(p, false)).join('')}</div>
          <div class="pitch-row gk">${gk.map(p => renderCard(p, false)).join('')}</div>
        </div>
      </div>
      <div class="pitch-dugout">
        <div class="pitch-dugout-header">
          <span>Substitutes Bench</span>
          <span>Click any player for full season & matchday breakdown</span>
        </div>
        <div class="pitch-bench-row">
          ${bench.map((p, idx) => `
            <div class="pitch-bench-slot">
              <span class="pitch-bench-tag">${benchLabels[idx] || ('Sub ' + idx)}</span>
              ${renderCard(p, true)}
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderMyTeamList(container, squad, liveMap) {
  container.innerHTML = squad.map(p => {
    const pts = liveMap[p.fplId]?.stats?.total_points ?? p.gwPoints ?? 0;
    return `
      <div class="player-card ${p.bench ? 'bench' : ''} ${p.captain ? 'captain-card' : ''}" onclick="openPlayerProfileByFplId(${p.fplId})">
        <div class="player-card-top">
          <img class="player-card-photo" src="${p.photo || FALLBACK_AVATAR_SVG}" alt="" onerror="this.onerror=null;this.src=FALLBACK_AVATAR_SVG;">
          <div style="flex:1;min-width:0">
            <div style="font-weight:800;display:flex;justify-content:space-between;align-items:center;gap:6px">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.name)}</span>
              <span class="pos-badge" data-pos="${p.pos}">${p.pos}</span>
            </div>
            <div style="font-size:0.76rem;color:var(--muted);margin-top:2px">
              ${escapeHtml(p.team)} · Sell <strong>${fmt(p.sellingPrice ?? p.price)}</strong> / Now ${fmt(p.currentPrice ?? p.price)}
            </div>
            <div style="margin-top:4px;display:flex;gap:4px">
              ${p.captain ? '<span class="badge gold">👑 Captain</span>' : ''}
              ${p.vice ? '<span class="badge">🎗️ Vice</span>' : ''}
              ${p.bench ? '<span class="badge">Bench</span>' : '<span class="badge cyan">Starter</span>'}
            </div>
          </div>
        </div>
        <div class="player-card-stats">
          <div class="player-stat"><div class="stat-val">${pts}</div><div class="stat-lbl">GW</div></div>
          <div class="player-stat"><div class="stat-val">${p.totalPoints}</div><div class="stat-lbl">Total</div></div>
          <div class="player-stat"><div class="stat-val">${p.form.toFixed(1)}</div><div class="stat-lbl">Form</div></div>
          <div class="player-stat"><div class="stat-val">${p.xGI.toFixed(1)}</div><div class="stat-lbl">xGI</div></div>
        </div>
      </div>
    `;
  }).join('');
}

function optimizeCurrentOrPlannerXI() {
  const startGW = PlannerEngine.getPlannerStartGW();
  selectedPlannerGW = startGW;
  switchView('planner');
  setPlannerSubTab('workspace');
  autoOptimizePlannerGW();
}

/* ==========================================================================
   8. NEWS & UPDATES (OFFICIAL FPL INJURY FEED + MULTILINGUAL COMMUNITY)
   ========================================================================== */
function setNewsSubTab(tab) {
  newsSubTab = tab;
  document.querySelectorAll('[data-news-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-news-tab') === tab);
  });
  document.getElementById('news-sub-official').style.display = (tab === 'official') ? 'block' : 'none';
  document.getElementById('news-sub-community').style.display = (tab === 'community') ? 'block' : 'none';
  renderNewsTab();
}

function renderNewsTab() {
  if (newsSubTab === 'official') {
    renderOfficialInjuryNews();
  } else {
    renderCommunityNews();
  }
}

function renderOfficialInjuryNews() {
  const grid = document.getElementById('official-news-grid');
  if (!grid) return;
  if (!state?.bootstrap) {
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1">Sync FPL data to load official Premier League team & injury news.</div>';
    return;
  }

  const filterMode = document.getElementById('official-news-filter')?.value || 'mysquad';
  const teamMap = FplData.getTeamMap(state.bootstrap);
  const myIds = new Set((state.players || []).map(p => p.fplId));

  let items = state.bootstrap.elements
    .filter(e => e.news && e.news.trim().length > 0)
    .map(e => ({
      fplId: e.id,
      name: `${e.first_name} ${e.second_name}`,
      webName: e.web_name,
      pos: POS_MAP[e.element_type],
      team: teamMap[e.team] || { name: '?', short: '?', badge: '' },
      news: e.news,
      newsAdded: e.news_added || '',
      chance: e.chance_of_playing_next_round,
      own: parseFloat(e.selected_by_percent) || 0,
      price: e.now_cost / 10,
      inMySquad: myIds.has(e.id),
    }));

  if (filterMode === 'highown') {
    items = items.filter(x => x.own >= 5.0 || x.inMySquad).sort((a, b) => b.own - a.own);
  } else if (filterMode === 'recent') {
    items.sort((a, b) => new Date(b.newsAdded || 0) - new Date(a.newsAdded || 0));
  } else {
    items.sort((a, b) => (Number(b.inMySquad) - Number(a.inMySquad)) || (b.own - a.own));
  }

  items = items.slice(0, 48);
  if (!items.length) {
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1">No active Premier League injury bulletins at this moment.</div>';
    return;
  }

  grid.innerHTML = items.map(it => {
    const chanceBadge = it.chance === 0
      ? '<span class="badge red">0% Chance</span>'
      : typeof it.chance === 'number'
        ? `<span class="badge gold">${it.chance}% Chance</span>`
        : '<span class="badge">Status Note</span>';
    return `
      <div class="news-card" onclick="openPlayerProfileByFplId(${it.fplId})" style="${it.inMySquad ? 'border-color:var(--red)' : ''}">
        <div class="news-card-header">
          <div class="news-avatar">
            <img src="${it.team.badge}" style="width:24px;height:24px" alt="" onerror="this.style.display='none'">
          </div>
          <div>
            <div class="news-author-name">
              ${escapeHtml(it.webName)}
              <span class="pos-badge" data-pos="${it.pos}">${it.pos}</span>
              ${it.inMySquad ? '<span class="badge red">IN YOUR SQUAD</span>' : ''}
            </div>
            <div class="news-author-handle">${escapeHtml(it.team.name)} · ${fmt(it.price)} · ${it.own.toFixed(1)}% owned</div>
          </div>
          <div class="news-time">${timeAgoShort(it.newsAdded)}</div>
        </div>
        <div class="news-content">${escapeHtml(it.news)}</div>
        <div class="news-footer">
          ${chanceBadge}
          <span style="color:var(--cyan);font-weight:600">Official Premier League Feed →</span>
        </div>
      </div>
    `;
  }).join('');
}

async function fetchAccountTweets(account) {
  for (const instance of NITTER_INSTANCES) {
    try {
      const xml = await FplApi.proxyText(`${instance}/${account.handle}/rss`);
      if (!xml || !xml.includes('<item>')) continue;
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const items = doc.querySelectorAll('item');
      const list = [];
      items.forEach((item, idx) => {
        if (idx >= 3) return;
        const rawTitle = item.querySelector('title')?.textContent || '';
        const link = item.querySelector('link')?.textContent || `https://x.com/${account.handle}`;
        const pubDate = item.querySelector('pubDate')?.textContent || '';
        const clean = rawTitle.trim();
        if (clean.length < 5) return;
        list.push({
          author: `@${account.handle}`,
          authorName: account.label,
          text: clean,
          url: sanitizeUrl(link),
          time: pubDate,
          lang: account.lang,
          flag: account.flag,
        });
      });
      if (list.length) return list;
    } catch (e) {}
  }
  return [];
}

async function refreshNews(manual = true) {
  renderOfficialInjuryNews();
  if (newsLoading) return;
  newsLoading = true;
  const btn = document.getElementById('news-refresh-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Refreshing...'; }

  try {
    const results = await FplApi.runChunked(NEWS_ACCOUNTS, acc => fetchAccountTweets(acc), 3);
    const tweets = results.flat().sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
    newsCache = { tweets, lastFetch: Date.now(), filter: newsCache.filter };
    if (newsSubTab === 'community') renderCommunityNews();
    if (manual) toast(tweets.length ? `↻ Loaded ${tweets.length} community posts` : 'Official news updated (RSS mirrors currently rate-limited)');
  } finally {
    newsLoading = false;
    if (btn) { btn.disabled = false; btn.textContent = '↻ Refresh Feeds'; }
  }
}

function filterNews(lang, btn) {
  newsCache.filter = lang;
  document.querySelectorAll('.news-filter').forEach(b => {
    b.classList.remove('active', 'primary');
  });
  if (btn) btn.classList.add('active', 'primary');
  renderCommunityNews();
}

function renderCommunityNews() {
  const grid = document.getElementById('news-grid');
  const updated = document.getElementById('news-updated');
  if (!grid) return;

  if (!newsCache.lastFetch && !newsLoading) {
    refreshNews(false);
    grid.innerHTML = '<div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>';
    return;
  }

  if (updated && newsCache.lastFetch) {
    updated.textContent = `Checked ${timeAgo(newsCache.lastFetch)}`;
  }

  let list = newsCache.tweets;
  if (newsCache.filter !== 'all') list = list.filter(t => t.lang === newsCache.filter);

  if (!list.length) {
    grid.innerHTML = `
      <div class="empty" style="grid-column:1/-1">
        <div>Public X/Nitter RSS mirrors are temporarily rate-limited.</div>
        <div style="font-size:0.8rem;margin-top:4px">Switch to the <strong>Official FPL Team & Injury News</strong> tab above for live Premier League updates.</div>
      </div>
    `;
    return;
  }

  grid.innerHTML = list.map(t => `
    <div class="news-card" data-url="${escapeHtml(t.url)}" onclick="const u=this.getAttribute('data-url');if(u&&u!=='#')window.open(u,'_blank','noopener')">
      <div class="news-card-header">
        <div class="news-avatar">${t.flag}</div>
        <div>
          <div class="news-author-name">${escapeHtml(t.authorName)}</div>
          <div class="news-author-handle">${escapeHtml(t.author)}</div>
        </div>
        <div class="news-time">${timeAgoShort(t.time)}</div>
      </div>
      <div class="news-content" ${t.lang === 'ar' ? 'dir="rtl"' : ''}>${escapeHtml(t.text)}</div>
      <div class="news-footer">
        <span class="badge">${t.lang.toUpperCase()}</span>
        <span style="color:var(--cyan);font-weight:600">Open Post →</span>
      </div>
    </div>
  `).join('');
}

/* ==========================================================================
   9. SETTINGS, NICKNAMES, BACKUP/RESTORE & SUPABASE CLOUD SYNC UI
   ========================================================================== */
function renderSettingsView() {
  if (!state) return;
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
  setVal('set-manager-name', state.managerName || '');
  setVal('set-team-id', teamId || '');
  setVal('set-horizon', String(state.plannerHorizon || 8));
  setVal('set-theme', document.body.classList.contains('light-mode') ? 'light' : 'dark');
  setVal('set-pitch-style', pitch3D ? '3d' : '2d');
  setVal('set-ft-override', state.ftManualOverride ?? '');
  setVal('set-bank-override', state.bankManualOverride ?? '');

  // Storage health diagnostics
  const healthEl = document.getElementById('storage-health-box');
  if (healthEl) {
    let usedBytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      usedBytes += ((k?.length || 0) + (localStorage.getItem(k)?.length || 0)) * 2;
    }
    const hasSnap = Boolean(localStorage.getItem(SNAPSHOT_KEY_V13));
    healthEl.innerHTML = `
      <div style="padding:12px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:8px;font-size:0.78rem;color:var(--muted)">
        <div>Local Storage Usage: <strong style="color:var(--text)">${(usedBytes / 1024).toFixed(1)} KB</strong> · Saved Scenarios: <strong style="color:var(--text)">${state.scenarios?.length || 1}</strong></div>
        <div style="margin-top:4px">Pre-Upgrade v13 Safety Snapshot: <strong style="color:${hasSnap ? 'var(--mint)' : 'var(--muted)'}">${hasSnap ? 'Protected & Available' : 'Clean Install'}</strong></div>
      </div>
    `;
  }

  renderSupabaseSettingsPanel();
}

function saveSettingsProfile() {
  const newName = document.getElementById('set-manager-name')?.value?.trim();
  const newId = document.getElementById('set-team-id')?.value?.trim();
  const horizon = parseInt(document.getElementById('set-horizon')?.value || '8', 10);
  const pStyle = document.getElementById('set-pitch-style')?.value || '3d';
  const ftRaw = document.getElementById('set-ft-override')?.value?.trim();
  const bankRaw = document.getElementById('set-bank-override')?.value?.trim();

  if (newName) state.managerName = newName;
  state.plannerHorizon = horizon;
  state.ftManualOverride = ftRaw === '' ? null : Math.max(1, Math.min(5, parseInt(ftRaw, 10)));
  state.bankManualOverride = bankRaw === '' ? null : parseFloat(bankRaw);

  pitch3D = (pStyle === '3d');
  localStorage.setItem('fpl-cc-pitch-3d', String(pitch3D));

  saveState();

  if (newId && /^\d+$/.test(newId) && newId !== teamId) {
    teamId = newId;
    localStorage.setItem('fpl-cc-last-team', newId);
    state = loadManagerState(newId);
    syncAll(true);
    toast(`Switched active Team ID to ${newId}`);
    return;
  }

  renderAll();
  toast('✅ Settings & preferences saved');
}

/* Nicknames Modal */
function openNicknamesModal() {
  const form = document.getElementById('nicknames-form');
  if (!form) return;
  form.innerHTML = FAMILY.map(m => `
    <div class="field">
      <label>${m.emoji} ${escapeHtml(m.name)} (ID ${m.id})</label>
      <input type="text" data-nick-id="${m.id}" value="${escapeHtml(NICKNAMES[m.id] || m.name)}" maxlength="34">
    </div>
  `).join('');
  document.getElementById('nicknames-modal').classList.add('active');
}

function saveNicknames() {
  document.querySelectorAll('[data-nick-id]').forEach(inp => {
    const id = inp.getAttribute('data-nick-id');
    NICKNAMES[id] = inp.value.trim() || DEFAULT_NICKNAMES[id] || id;
  });
  localStorage.setItem('fpl-cc-nicknames', JSON.stringify(NICKNAMES));
  closeModal('nicknames-modal');
  renderAll();
  toast('✏️ Family nicknames updated');
}

async function resetNicknames() {
  const ok = await askConfirm({
    title: 'Reset Nicknames',
    message: 'Restore default Saliki Family League nicknames?',
    confirmText: 'Restore Defaults',
    danger: false,
  });
  if (!ok) return;
  NICKNAMES = { ...DEFAULT_NICKNAMES };
  localStorage.removeItem('fpl-cc-nicknames');
  openNicknamesModal();
  renderAll();
  toast('↺ Default nicknames restored');
}

/* Data Backup, Validated Restore & Safe Reset */
function exportData() {
  const payload = buildFullExportPayload(teamId, state);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fpl-command-center-backup-${teamId || 'all'}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('⬇ Complete JSON backup exported');
}

async function handleImportFile(ev) {
  const file = ev.target?.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const ok = await askConfirm({
      title: 'Restore JSON Backup',
      message: `Validate and merge scenarios/settings from "${file.name}"? An automatic rollback recovery point will be created first.`,
      confirmText: 'Validate & Restore',
      danger: false,
    });
    if (!ok) { ev.target.value = ''; return; }

    const res = validateAndImportBackup(text, teamId);
    state = loadManagerState(teamId);
    applyTheme(localStorage.getItem('fpl-cc-theme') || 'dark');
    toast(`✅ Restored data across ${res.importedTeams} manager profile(s)`);
    syncAll(false);
    renderAll();
  } catch (err) {
    toast(`Restore aborted & rolled back: ${err.message}`, true);
  } finally {
    ev.target.value = '';
  }
}

async function restoreV13Snapshot() {
  const raw = localStorage.getItem(SNAPSHOT_KEY_V13);
  if (!raw) return toast('No pre-upgrade v13 snapshot exists on this browser', true);
  const ok = await askConfirm({
    title: 'Recover Pre-Upgrade v13 Data',
    message: 'Re-import plans and nicknames from your automatic pre-upgrade v13 snapshot into your current profile without deleting new scenarios?',
    confirmText: 'Recover v13 Plans',
    danger: false,
  });
  if (!ok) return;
  try {
    const snap = JSON.parse(raw);
    const legacyRaw = snap.keys?.[`fpl-cc-v6:${teamId}`];
    if (legacyRaw) {
      const mig = migrateLegacyPlansToScenario(JSON.parse(legacyRaw));
      mig.name = 'Recovered v13 Plan';
      state.scenarios = mergeScenariosDeduplicated(state.scenarios || [], [mig]);
      saveState();
      renderAll();
      toast('✅ Recovered v13 plans into Scenarios');
    } else {
      toast('No v13 plans found for Team ID ' + teamId, true);
    }
  } catch (e) {
    toast('Snapshot recovery failed: ' + e.message, true);
  }
}

async function confirmSafeReset() {
  const ok = await askConfirm({
    title: 'Reset Current Manager Plans',
    message: 'Reset your custom scenarios and manual overrides for this manager? Your Team ID, nicknames, and other family profiles remain untouched.',
    confirmText: 'Reset Plans',
    danger: true,
  });
  if (!ok) return;
  const fresh = createDefaultScenario('Main Season Plan', 'blank');
  state.scenarios = [fresh];
  state.activeScenarioId = fresh.id;
  state.plans = [];
  state.plannedTeams = {};
  state.ftManualOverride = null;
  state.bankManualOverride = null;
  saveState();
  renderAll();
  toast('↺ Manager plans reset cleanly');
}

/* Supabase Cloud Sync UI */
function renderSupabaseSettingsPanel() {
  const cfg = CloudSync.getConfig();
  const sess = CloudSync.getSession();
  const pill = document.getElementById('cloud-sync-status-pill');
  const panel = document.getElementById('supabase-auth-panel');
  const urlInp = document.getElementById('supa-url');
  const keyInp = document.getElementById('supa-anon-key');

  if (urlInp && cfg?.url) urlInp.value = cfg.url;
  if (keyInp && cfg?.anonKey) keyInp.value = cfg.anonKey;

  if (pill) {
    if (cfg && sess) pill.innerHTML = `<span class="badge mint">☁️ Authenticated (${escapeHtml(sess.user.email)})</span>`;
    else if (cfg) pill.innerHTML = `<span class="badge gold">☁️ Endpoint Configured · Sign In Required</span>`;
    else pill.innerHTML = `<span class="badge">Local Mode Active</span>`;
  }

  if (!panel) return;
  if (!cfg) {
    panel.innerHTML = `
      <div style="font-weight:800;margin-bottom:8px">Individual Mode + Live FPL Shared Standings Active</div>
      <p style="font-size:0.8rem;color:var(--muted);line-height:1.55">
        No backend configuration is required to enjoy live Saliki Family standings, H2H, awards, and local multi-GW planning.<br><br>
        To sync private and shared scenarios across devices:
      </p>
      <ol style="font-size:0.78rem;color:var(--text-secondary);margin:8px 0 0 18px;line-height:1.6">
        <li>Create a free project at <strong>supabase.com</strong>.</li>
        <li>Click <strong>Download supabase_schema.sql</strong> on the left and run it in Supabase SQL Editor.</li>
        <li>Paste your Project URL and Publishable <code>anon</code> key on the left.</li>
      </ol>
    `;
    return;
  }

  if (!sess) {
    panel.innerHTML = `
      <div style="font-weight:800;margin-bottom:10px">Family Manager Cloud Account</div>
      <div class="field">
        <label>Email Address</label>
        <input type="email" id="supa-auth-email" placeholder="manager@family.com">
      </div>
      <div class="field">
        <label>Password</label>
        <input type="password" id="supa-auth-pass" placeholder="••••••••">
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn primary" onclick="handleSupabaseSignIn()">Sign In</button>
        <button class="btn" onclick="handleSupabaseSignUp()">Create Account for ID ${escapeHtml(teamId)}</button>
      </div>
    `;
    return;
  }

  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <div>
        <div style="font-weight:800">Signed in as ${escapeHtml(sess.user.email)}</div>
        <div style="font-size:0.75rem;color:var(--muted)">Linked FPL Team ID: ${escapeHtml(teamId)} · RLS Protected</div>
      </div>
      <button class="btn small" onclick="handleSupabaseSignOut()">Sign Out</button>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
      <button class="btn small primary" onclick="pushPlansToCloud()">⬆ Push My Scenarios to Cloud</button>
      <button class="btn small mint" onclick="pullPlansFromCloud()">⬇ Pull My & Family Shared Plans</button>
    </div>
    <div id="family-shared-scenarios-box" style="font-size:0.8rem;color:var(--muted)">
      Click <strong>Pull</strong> to load your private plans across devices and view any scenarios family members chose to share.
    </div>
  `;
}

function saveSupabaseConfig() {
  try {
    const url = document.getElementById('supa-url')?.value;
    const key = document.getElementById('supa-anon-key')?.value;
    CloudSync.saveConfig(url, key);
    renderSupabaseSettingsPanel();
    toast('☁️ Supabase connection saved');
  } catch (e) {
    toast(e.message, true);
  }
}

async function disconnectSupabase() {
  const ok = await askConfirm({
    title: 'Disconnect Cloud Sync',
    message: 'Remove Supabase connection from this browser? Your local scenarios stay saved.',
    confirmText: 'Disconnect',
    danger: true,
  });
  if (!ok) return;
  CloudSync.clearConfig();
  renderSupabaseSettingsPanel();
  toast('Cloud connection removed');
}

async function handleSupabaseSignIn() {
  const email = document.getElementById('supa-auth-email')?.value?.trim();
  const pass = document.getElementById('supa-auth-pass')?.value;
  if (!email || !pass) return toast('Enter email and password', true);
  try {
    await CloudSync.signIn(email, pass);
    await CloudSync.upsertProfile(teamId, state.managerName).catch(() => {});
    renderSupabaseSettingsPanel();
    toast('✅ Signed in to Family Cloud');
  } catch (e) {
    toast('Sign-in failed: ' + e.message, true);
  }
}

async function handleSupabaseSignUp() {
  const email = document.getElementById('supa-auth-email')?.value?.trim();
  const pass = document.getElementById('supa-auth-pass')?.value;
  if (!email || !pass || pass.length < 6) return toast('Enter a valid email and 6+ char password', true);
  try {
    await CloudSync.signUp(email, pass, teamId, state.managerName);
    renderSupabaseSettingsPanel();
    toast('✅ Account created! (Check email if confirmation is enabled in Supabase)');
  } catch (e) {
    toast('Sign-up failed: ' + e.message, true);
  }
}

function handleSupabaseSignOut() {
  CloudSync.signOut();
  renderSupabaseSettingsPanel();
  toast('Signed out of cloud sync');
}

async function pushPlansToCloud() {
  try {
    await CloudSync.pushScenarios(teamId, state.scenarios);
    toast('☁️ Scenarios & nicknames synced to cloud');
  } catch (e) {
    toast('Cloud push failed: ' + e.message, true);
  }
}

async function pullPlansFromCloud() {
  try {
    const { myScenarios, familySharedScenarios } = await CloudSync.pullScenariosAndShared(teamId);
    if (myScenarios.length) {
      state.scenarios = mergeScenariosDeduplicated(state.scenarios || [], myScenarios);
      saveState();
    }
    const box = document.getElementById('family-shared-scenarios-box');
    if (box) {
      box.innerHTML = familySharedScenarios.length
        ? `<div style="font-weight:700;color:var(--text);margin-bottom:6px">Shared Family Scenarios (${familySharedScenarios.length}):</div>` +
          familySharedScenarios.map(s => {
            const ownerName = FAMILY.find(f => f.id === String(s.fplTeamId))?.name || `Team ${s.fplTeamId}`;
            return `<div style="padding:6px 8px;background:var(--bg-card);border-radius:6px;margin-bottom:4px">🌐 <strong>${escapeHtml(s.name)}</strong> by ${escapeHtml(ownerName)}</div>`;
          }).join('')
        : 'No family members have marked a scenario as Shared yet.';
    }
    renderAll();
    toast(`☁️ Pulled ${myScenarios.length} personal scenario(s)`);
  } catch (e) {
    toast('Cloud pull failed: ' + e.message, true);
  }
}

async function downloadSupabaseSchema() {
  try {
    const res = await fetch('supabase_schema.sql');
    if (!res.ok) throw new Error('Fallback');
    const sql = await res.text();
    triggerSqlDownload(sql);
  } catch (e) {
    // Inline fallback if opened via file://
    const fallbackSql = `-- Run supabase_schema.sql from the repository root in your Supabase SQL Editor.`;
    triggerSqlDownload(fallbackSql);
  }
}

function triggerSqlDownload(sqlText) {
  const blob = new Blob([sqlText], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'supabase_schema.sql';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('⬇ Downloaded supabase_schema.sql');
}

/* ==========================================================================
   MODAL HELPERS, KEYBOARD SHORTCUTS & BOOTSTRAP
   ========================================================================== */
function showHelp() { document.getElementById('help-modal')?.classList.add('active'); }
function showShortcuts() { document.getElementById('shortcuts-modal')?.classList.add('active'); }
function closeModal(id) { document.getElementById(id)?.classList.remove('active'); }

document.addEventListener('click', e => {
  if (e.target.classList?.contains('modal-overlay')) {
    if (e.target.id === 'confirm-modal') resolveConfirmModal(false);
    else e.target.classList.remove('active');
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (document.getElementById('confirm-modal')?.classList.contains('active')) {
      resolveConfirmModal(false);
      return;
    }
    document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
    return;
  }
  if (document.querySelector('.modal-overlay.active')) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!teamId || !state) return;

  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); syncAll(true); }
  else if (k === '1' || k === 'd') { e.preventDefault(); switchView('dashboard'); }
  else if (k === '2' || k === 't') { e.preventDefault(); switchView('team'); }
  else if (k === '3' || k === 'p') { e.preventDefault(); switchView('planner'); }
  else if (k === '4') { e.preventDefault(); switchView('players'); }
  else if (k === '5' || k === 'f') { e.preventDefault(); switchView('fixtures'); }
  else if (k === '6' || k === 'l') { e.preventDefault(); switchView('leaderboard'); }
  else if (k === '7' || k === 'h') { e.preventDefault(); switchView('history'); }
  else if (k === '8') { e.preventDefault(); switchView('news'); }
  else if (k === '9') { e.preventDefault(); switchView('settings'); }
  else if (k === 'v') { e.preventDefault(); toggleSquadView(); }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state && teamId) {
    if (Date.now() - (state.lastSync || 0) > 30 * 60 * 1000 && !isSyncing) {
      syncAll(false);
    }
    updateSyncIndicator();
  }
});

window.addEventListener('DOMContentLoaded', () => {
  renderManagerPicker();
  const last = localStorage.getItem('fpl-cc-last-team');
  if (last) {
    const inp = document.getElementById('welcome-team-id');
    if (inp) inp.value = last;
    pickManager(last, document.querySelector(`.manager-pill[data-id="${last}"]`));
  }
  startCountdown();
  updateSyncIndicator();
});
