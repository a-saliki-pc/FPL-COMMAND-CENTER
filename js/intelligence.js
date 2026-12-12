/* ==========================================================================
   FPL COMMAND CENTER 2.0 — js/intelligence.js
   Intelligent Player Database, 2–4 Player Comparison, Live Element Profile,
   Transparent 9-Category Recommendation Engine & Premier League Fixture Explorer
   ========================================================================== */

let playerSubTab = 'search';
let comparePlayerIds = [];
let activeRecCategory = 'overall';
let fixtureSubTab = 'ticker';
let fixtureHorizon = 6;
let fixtureTickerMetric = 'combined'; // 'combined' | 'cs' | 'goals' | 'fdr'
let fixtureSortMode = 'easiest';      // 'easiest' | 'most_goals' | 'most_cs' | 'hardest' | 'alpha'
let selectedProjectionGW = null;
let clubCompA = 1;
let clubCompB = 2;
let clubCompSpan = 5;
let selectedMatchweekGW = null;

/* ==========================================================================
   5. INTELLIGENT PLAYER DATABASE
   ========================================================================== */

function setPlayerSubTab(tab) {
  playerSubTab = tab;
  document.querySelectorAll('[data-pldb-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-pldb-tab') === tab);
  });
  ['search', 'compare', 'recs'].forEach(k => {
    const el = document.getElementById('players-sub-' + k);
    if (el) el.style.display = (k === tab) ? 'block' : 'none';
  });
  if (tab === 'search') renderPlayers();
  if (tab === 'compare') renderPlayerComparison();
  if (tab === 'recs') renderRecommendationEngine();
}

function populateClubFilterIfNeeded() {
  const sel = document.getElementById('player-filter-club');
  if (!sel || !state?.bootstrap?.teams) return;
  if (sel.options.length > 1) return;
  const sorted = [...state.bootstrap.teams].sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = `<option value="">All 20 Clubs</option>` +
    sorted.map(t => `<option value="${t.id}">${escapeHtml(t.name)} (${escapeHtml(t.short_name)})</option>`).join('');
}

function resetPlayerFilters() {
  const ids = {
    'player-search': '',
    'player-filter-pos': '',
    'player-filter-club': '',
    'player-filter-max-price': '99',
    'player-filter-min-price': '0',
    'player-filter-own': '',
    'player-filter-mins': '0',
    'player-filter-form': '0',
    'player-sort': 'total_points',
  };
  Object.entries(ids).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  });
  renderPlayers();
}

function setPlayerSortColumn(colKey) {
  const sel = document.getElementById('player-sort');
  if (sel) {
    sel.value = colKey;
    renderPlayers();
  }
}

function renderPlayers() {
  const container = document.getElementById('players-table-container');
  const summaryEl = document.getElementById('players-result-summary');
  renderCompareTray();
  if (!container) return;

  if (!state?.bootstrap) {
    container.innerHTML = '<div class="empty" style="margin:12px"><span class="emoji">🔍</span>Click <strong>Sync FPL Data</strong> to load all Premier League player statistics.</div>';
    return;
  }

  populateClubFilterIfNeeded();

  const q = (document.getElementById('player-search')?.value || '').trim().toLowerCase();
  const posFilter = document.getElementById('player-filter-pos')?.value || '';
  const clubFilter = document.getElementById('player-filter-club')?.value || '';
  const maxPrice = parseFloat(document.getElementById('player-filter-max-price')?.value || '99');
  const minPrice = parseFloat(document.getElementById('player-filter-min-price')?.value || '0');
  const ownFilter = document.getElementById('player-filter-own')?.value || '';
  const minMins = parseInt(document.getElementById('player-filter-mins')?.value || '0', 10);
  const minForm = parseFloat(document.getElementById('player-filter-form')?.value || '0');
  const sortBy = document.getElementById('player-sort')?.value || 'total_points';

  const teamMap = FplData.getTeamMap(state.bootstrap);
  const mySquadIds = new Set((state.players || []).map(p => p.fplId));
  const startGW = PlannerEngine.getPlannerStartGW();

  // Precompute next 3 GW fixture labels per team
  const next3FixByTeam = {};
  state.bootstrap.teams.forEach(t => {
    const byGW = FplData.getTeamFixturesInRange(state.allFixtures, state.bootstrap, t.id, startGW, Math.min(38, startGW + 2));
    const pills = [];
    for (let g = startGW; g <= Math.min(38, startGW + 2); g++) {
      const fl = byGW[g] || [];
      if (!fl.length) pills.push(`<span class="fdr-cell blank" style="min-width:38px;padding:2px 4px;font-size:0.64rem">—</span>`);
      else {
        const diff = Math.round(fl.reduce((s, x) => s + x.difficulty, 0) / fl.length);
        const txt = fl.map(x => (x.isHome ? 'v' : '@') + x.oppShort).join('+');
        pills.push(`<span class="fdr-cell" data-diff="${diff}" style="min-width:42px;padding:2px 5px;font-size:0.64rem">${escapeHtml(txt)}</span>`);
      }
    }
    next3FixByTeam[t.id] = pills.join(' ');
  });

  let rows = state.bootstrap.elements.map(el => {
    const price = Number((el.now_cost / 10).toFixed(1));
    const pts = el.total_points || 0;
    const form = parseFloat(el.form) || 0;
    const ppg = parseFloat(el.points_per_game) || 0;
    const own = parseFloat(el.selected_by_percent) || 0;
    const xG = parseFloat(el.expected_goals);
    const xA = parseFloat(el.expected_assists);
    const xGI = parseFloat(el.expected_goal_involvements);
    const ict = parseFloat(el.ict_index);
    const tInfo = teamMap[el.team] || { short: '?', name: '?', badge: '' };
    return {
      fplId: el.id,
      name: el.web_name,
      fullName: `${el.first_name} ${el.second_name}`,
      pos: POS_MAP[el.element_type],
      teamId: el.team,
      teamShort: tInfo.short,
      teamName: tInfo.name,
      badge: tInfo.badge,
      photo: FplData.playerImgUrl(el),
      price,
      priceChangeStart: Number(((el.cost_change_start || 0) / 10).toFixed(1)),
      points: pts,
      ppg,
      form,
      own,
      minutes: el.minutes || 0,
      goals: el.goals_scored || 0,
      assists: el.assists || 0,
      cleanSheets: el.clean_sheets || 0,
      bonus: el.bonus || 0,
      xG: isNaN(xG) ? null : xG,
      xA: isNaN(xA) ? null : xA,
      xGI: isNaN(xGI) ? null : xGI,
      ict: isNaN(ict) ? null : ict,
      valueScore: price > 0 ? Number((pts / price).toFixed(2)) : 0,
      status: el.status,
      news: el.news || '',
      inMySquad: mySquadIds.has(el.id),
    };
  });

  if (q) {
    rows = rows.filter(r =>
      r.fullName.toLowerCase().includes(q) ||
      r.name.toLowerCase().includes(q) ||
      r.teamShort.toLowerCase().includes(q) ||
      r.teamName.toLowerCase().includes(q)
    );
  }
  if (posFilter) rows = rows.filter(r => r.pos === posFilter);
  if (clubFilter) rows = rows.filter(r => String(r.teamId) === String(clubFilter));
  if (maxPrice < 99) rows = rows.filter(r => r.price <= maxPrice + 0.001);
  if (minPrice > 0) rows = rows.filter(r => r.price >= minPrice - 0.001);
  if (ownFilter === 'diff5') rows = rows.filter(r => r.own <= 5.0);
  else if (ownFilter === 'diff10') rows = rows.filter(r => r.own <= 10.0);
  else if (ownFilter === 'diff20') rows = rows.filter(r => r.own <= 20.0);
  else if (ownFilter === 'template') rows = rows.filter(r => r.own >= 25.0);
  if (minMins > 0) rows = rows.filter(r => r.minutes >= minMins);
  if (minForm > 0) rows = rows.filter(r => r.form >= minForm);

  const metricGetter = {
    total_points: r => r.points,
    form: r => r.form,
    points_per_game: r => r.ppg,
    expected_goal_involvements: r => r.xGI ?? -1,
    expected_goals: r => r.xG ?? -1,
    expected_assists: r => r.xA ?? -1,
    ict_index: r => r.ict ?? -1,
    now_cost: r => r.price,
    selected_by_percent: r => r.own,
    minutes: r => r.minutes,
    value_score: r => r.valueScore,
    bonus: r => r.bonus,
    clean_sheets: r => r.cleanSheets,
  }[sortBy] || (r => r.points);

  rows.sort((a, b) => metricGetter(b) - metricGetter(a) || b.points - a.points);

  const totalMatches = rows.length;
  const visible = rows.slice(0, 120);
  if (summaryEl) {
    summaryEl.innerHTML = `Showing <strong>${visible.length}</strong> of <strong>${totalMatches}</strong> matching Premier League players · Click any player for full match & price history`;
  }

  if (!visible.length) {
    container.innerHTML = '<div class="empty" style="margin:12px">No players match your active filters.</div>';
    return;
  }

  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Player</th>
          <th>Pos</th>
          <th class="num" onclick="setPlayerSortColumn('now_cost')">Price</th>
          <th class="num" onclick="setPlayerSortColumn('selected_by_percent')">Own%</th>
          <th class="num" onclick="setPlayerSortColumn('total_points')">Pts</th>
          <th class="num" onclick="setPlayerSortColumn('form')">Form</th>
          <th class="num" onclick="setPlayerSortColumn('points_per_game')">PPG</th>
          <th class="num" onclick="setPlayerSortColumn('minutes')">Mins</th>
          <th class="num">G / A</th>
          <th class="num" onclick="setPlayerSortColumn('clean_sheets')">CS</th>
          <th class="num" onclick="setPlayerSortColumn('expected_goals')">xG</th>
          <th class="num" onclick="setPlayerSortColumn('expected_assists')">xA</th>
          <th class="num" onclick="setPlayerSortColumn('expected_goal_involvements')">xGI</th>
          <th class="num" onclick="setPlayerSortColumn('ict_index')">ICT</th>
          <th class="num" onclick="setPlayerSortColumn('bonus')">BPS+</th>
          <th>Next 3 GWs</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${visible.map(r => {
          const inComp = comparePlayerIds.includes(r.fplId);
          const statusDot = r.status !== 'a'
            ? `<span title="${escapeHtml(r.news || 'Fitness alert')}" style="color:var(--red);margin-right:4px">⚠️</span>`
            : '';
          const deltaStr = r.priceChangeStart > 0 ? `+${r.priceChangeStart.toFixed(1)}` : r.priceChangeStart < 0 ? r.priceChangeStart.toFixed(1) : '';
          return `
            <tr>
              <td onclick="openPlayerProfileByFplId(${r.fplId})" style="cursor:pointer;min-width:170px">
                <div style="display:flex;align-items:center;gap:8px">
                  <img src="${r.badge}" style="width:18px;height:18px" alt="" onerror="this.style.display='none'">
                  <div>
                    <div style="font-weight:700;color:var(--text)">
                      ${statusDot}${escapeHtml(r.name)}
                      ${r.inMySquad ? '<span class="badge mint" style="font-size:0.58rem;padding:1px 5px;margin-left:4px">OWNED</span>' : ''}
                    </div>
                    <div style="font-size:0.7rem;color:var(--muted)">${escapeHtml(r.teamShort)}</div>
                  </div>
                </div>
              </td>
              <td><span class="pos-badge" data-pos="${r.pos}">${r.pos}</span></td>
              <td class="num">
                <strong>${fmt(r.price)}</strong>
                ${deltaStr ? `<div style="font-size:0.65rem;color:${r.priceChangeStart > 0 ? 'var(--mint)' : 'var(--red)'}">${deltaStr}</div>` : ''}
              </td>
              <td class="num">${r.own.toFixed(1)}%</td>
              <td class="num"><strong style="color:var(--cyan)">${r.points}</strong></td>
              <td class="num">${r.form.toFixed(1)}</td>
              <td class="num">${r.ppg.toFixed(1)}</td>
              <td class="num">${r.minutes}</td>
              <td class="num">${r.goals} / ${r.assists}</td>
              <td class="num">${r.cleanSheets}</td>
              <td class="num">${r.xG !== null ? r.xG.toFixed(2) : 'N/A'}</td>
              <td class="num">${r.xA !== null ? r.xA.toFixed(2) : 'N/A'}</td>
              <td class="num"><strong>${r.xGI !== null ? r.xGI.toFixed(2) : 'N/A'}</strong></td>
              <td class="num">${r.ict !== null ? r.ict.toFixed(1) : 'N/A'}</td>
              <td class="num">${r.bonus}</td>
              <td style="white-space:nowrap">${next3FixByTeam[r.teamId] || ''}</td>
              <td style="white-space:nowrap">
                <button class="btn small ${inComp ? 'primary' : ''}" style="padding:3px 8px;min-height:26px" onclick="toggleComparePlayer(${r.fplId})">${inComp ? '✓ Compared' : '+ Compare'}</button>
                ${!r.inMySquad ? `<button class="btn small" style="padding:3px 8px;min-height:26px" onclick="planTransferInFromDb(${r.fplId})" title="Open in Season Planner">Plan In</button>` : ''}
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

function planTransferInFromDb(inFplId) {
  if (!state?.bootstrap || !state.players.length) return toast('Sync your squad first', true);
  const inEl = state.bootstrap.elements.find(e => e.id === inFplId);
  if (!inEl) return;
  const targetPos = POS_MAP[inEl.element_type];
  const startGW = PlannerEngine.getPlannerStartGW();
  selectedPlannerGW = startGW;
  switchView('planner');
  setPlannerSubTab('workspace');

  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[startGW];
  const candidateOut = snap?.squad?.filter(p => p.pos === targetPos).sort((a, b) => a.form - b.form)[0];

  openTransferBuilderModal(startGW, candidateOut?.fplId || null);
  tbState.inFplId = inFplId;
  renderTransferBuilderBody();
}

/* ==========================================================================
   5.B 2–4 PLAYER VISUAL COMPARISON
   ========================================================================== */
function toggleComparePlayer(fplId) {
  if (comparePlayerIds.includes(fplId)) {
    comparePlayerIds = comparePlayerIds.filter(id => id !== fplId);
  } else {
    if (comparePlayerIds.length >= 4) {
      toast('Compare up to 4 players at once — remove one first', true);
      return;
    }
    comparePlayerIds.push(fplId);
  }
  renderCompareTray();
  if (playerSubTab === 'search') renderPlayers();
  if (playerSubTab === 'compare') renderPlayerComparison();
}

function clearComparePlayers() {
  comparePlayerIds = [];
  renderCompareTray();
  if (playerSubTab === 'search') renderPlayers();
  if (playerSubTab === 'compare') renderPlayerComparison();
}

function loadSampleComparison() {
  if (!state?.bootstrap) return;
  const top3 = [...state.bootstrap.elements]
    .sort((a, b) => b.total_points - a.total_points)
    .slice(0, 3)
    .map(e => e.id);
  comparePlayerIds = top3;
  renderCompareTray();
  renderPlayerComparison();
}

function renderCompareTray() {
  const badge = document.getElementById('compare-count-badge');
  if (badge) badge.textContent = String(comparePlayerIds.length);
  const tray = document.getElementById('player-compare-tray');
  if (!tray || !state?.bootstrap) return;

  if (comparePlayerIds.length === 0) {
    tray.style.display = 'none';
    return;
  }
  const elMap = FplData.getElementMap(state.bootstrap);
  tray.style.display = 'flex';
  tray.innerHTML = `
    <div class="compare-chips">
      <span style="font-size:0.78rem;font-weight:700;color:var(--cyan)">Compare Tray (${comparePlayerIds.length}/4):</span>
      ${comparePlayerIds.map(id => {
        const el = elMap[id];
        return `<span class="badge cyan" style="padding:4px 10px;font-size:0.76rem">
          ${escapeHtml(el?.web_name || id)}
          <button onclick="toggleComparePlayer(${id})" style="background:none;border:none;color:inherit;cursor:pointer;margin-left:6px;font-weight:900">✕</button>
        </span>`;
      }).join('')}
    </div>
    <div style="display:flex;gap:8px">
      ${playerSubTab !== 'compare' ? `<button class="btn small primary" onclick="setPlayerSubTab('compare')">Compare Now →</button>` : ''}
      <button class="btn small" onclick="clearComparePlayers()">Clear</button>
    </div>
  `;
}

function renderPlayerComparison() {
  const container = document.getElementById('player-comparison-content');
  if (!container) return;
  if (!state?.bootstrap) {
    container.innerHTML = '<div class="empty">Sync FPL data first to compare players.</div>';
    return;
  }
  if (comparePlayerIds.length < 2) {
    container.innerHTML = `
      <div class="empty">
        <span class="emoji">⚖️</span>
        <div>Select <strong>2 to 4 players</strong> from the Database Explorer using <strong>+ Compare</strong>.</div>
        <button class="btn small primary" style="margin-top:8px" onclick="loadSampleComparison()">Load Top 3 Scorers Example</button>
      </div>
    `;
    return;
  }

  const teamMap = FplData.getTeamMap(state.bootstrap);
  const elMap = FplData.getElementMap(state.bootstrap);
  const startGW = PlannerEngine.getPlannerStartGW();
  const palette = ['#22d3ee', '#34d399', '#fbbf24', '#fb7185'];

  const players = comparePlayerIds.map((id, idx) => {
    const e = elMap[id];
    if (!e) return null;
    const price = Number((e.now_cost / 10).toFixed(1));
    const mins = e.minutes || 0;
    const xGI = parseFloat(e.expected_goal_involvements) || 0;
    return {
      fplId: e.id,
      color: palette[idx % palette.length],
      name: e.web_name,
      fullName: `${e.first_name} ${e.second_name}`,
      pos: POS_MAP[e.element_type],
      teamId: e.team,
      teamShort: teamMap[e.team]?.short || '?',
      badge: teamMap[e.team]?.badge || '',
      photo: FplData.playerImgUrl(e),
      price,
      points: e.total_points || 0,
      ppg: parseFloat(e.points_per_game) || 0,
      form: parseFloat(e.form) || 0,
      own: parseFloat(e.selected_by_percent) || 0,
      minutes: mins,
      goals: e.goals_scored || 0,
      assists: e.assists || 0,
      cleanSheets: e.clean_sheets || 0,
      bonus: e.bonus || 0,
      xG: parseFloat(e.expected_goals) || 0,
      xA: parseFloat(e.expected_assists) || 0,
      xGI,
      xGI90: mins >= 90 ? Number((xGI / (mins / 90)).toFixed(2)) : 0,
      ict: parseFloat(e.ict_index) || 0,
      value: price > 0 ? Number(((e.total_points || 0) / price).toFixed(2)) : 0,
    };
  }).filter(Boolean);

  // Normalized Visual Bar Comparison Chart across key dimensions
  const chartMetrics = [
    { key: 'points', label: 'Total Points' },
    { key: 'form', label: 'Recent Form' },
    { key: 'ppg', label: 'Points / Game' },
    { key: 'xGI', label: 'Expected GI (xGI)' },
    { key: 'ict', label: 'ICT Index' },
    { key: 'value', label: 'Value (Pts / £m)' },
  ];

  const visualBarsHtml = chartMetrics.map(cm => {
    const maxVal = Math.max(...players.map(p => Number(p[cm.key]) || 0), 0.01);
    return `
      <div style="margin-bottom:14px">
        <div style="font-size:0.75rem;font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase">${cm.label}</div>
        <div style="display:flex;flex-direction:column;gap:5px">
          ${players.map(p => {
            const val = Number(p[cm.key]) || 0;
            const pct = Math.min(100, Math.round((val / maxVal) * 100));
            return `
              <div style="display:grid;grid-template-columns:110px 1fr 56px;gap:10px;align-items:center;font-size:0.8rem">
                <span style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</span>
                <div style="height:10px;background:var(--bg-card);border-radius:999px;overflow:hidden">
                  <div style="height:100%;width:${pct}%;background:${p.color};border-radius:999px"></div>
                </div>
                <strong style="text-align:right;font-variant-numeric:tabular-nums">${val}</strong>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');

  const tableRows = [
    { label: 'Current Price', fn: p => fmt(p.price), best: 'min', raw: p => p.price },
    { label: 'Ownership %', fn: p => p.own.toFixed(1) + '%', best: null, raw: p => p.own },
    { label: 'Total Points', fn: p => p.points, best: 'max', raw: p => p.points },
    { label: 'Recent Form', fn: p => p.form.toFixed(1), best: 'max', raw: p => p.form },
    { label: 'Points Per Game (PPG)', fn: p => p.ppg.toFixed(2), best: 'max', raw: p => p.ppg },
    { label: 'Minutes Played', fn: p => p.minutes, best: 'max', raw: p => p.minutes },
    { label: 'Goals Scored', fn: p => p.goals, best: 'max', raw: p => p.goals },
    { label: 'Assists', fn: p => p.assists, best: 'max', raw: p => p.assists },
    { label: 'Expected Goals (xG)', fn: p => p.xG.toFixed(2), best: 'max', raw: p => p.xG },
    { label: 'Expected Assists (xA)', fn: p => p.xA.toFixed(2), best: 'max', raw: p => p.xA },
    { label: 'Expected GI (xGI)', fn: p => p.xGI.toFixed(2), best: 'max', raw: p => p.xGI },
    { label: 'xGI per 90 mins', fn: p => p.xGI90.toFixed(2), best: 'max', raw: p => p.xGI90 },
    { label: 'Clean Sheets', fn: p => p.cleanSheets, best: 'max', raw: p => p.cleanSheets },
    { label: 'Bonus Points', fn: p => p.bonus, best: 'max', raw: p => p.bonus },
    { label: 'ICT Index', fn: p => p.ict.toFixed(1), best: 'max', raw: p => p.ict },
    { label: 'Season Value (Pts/£m)', fn: p => p.value.toFixed(2), best: 'max', raw: p => p.value },
  ];

  container.innerHTML = `
    <div class="grid-2" style="margin-bottom:18px">
      <div class="tb-player-box">
        <div style="font-size:0.84rem;font-weight:800;margin-bottom:12px">Relative Performance Profile</div>
        ${visualBarsHtml}
      </div>
      <div class="tb-player-box">
        <div style="font-size:0.84rem;font-weight:800;margin-bottom:12px">Upcoming 5-GW Fixture Comparison</div>
        <div style="display:flex;flex-direction:column;gap:14px">
          ${players.map(p => {
            const toGW = Math.min(38, startGW + 4);
            const byGW = FplData.getTeamFixturesInRange(state.allFixtures, state.bootstrap, p.teamId, startGW, toGW);
            const strip = [];
            for (let g = startGW; g <= toGW; g++) {
              const list = byGW[g] || [];
              if (!list.length) strip.push(`<span class="fdr-cell blank">GW${g}<br>BLANK</span>`);
              else {
                const d = Math.round(list.reduce((s, x) => s + x.difficulty, 0) / list.length);
                const t = list.map(x => (x.isHome ? 'v' : '@') + x.oppShort).join('+');
                strip.push(`<span class="fdr-cell" data-diff="${d}">GW${g}<br>${escapeHtml(t)}</span>`);
              }
            }
            return `
              <div style="padding:10px;background:var(--bg-card);border-radius:8px;border-left:3px solid ${p.color}">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <strong>${escapeHtml(p.fullName)} (${escapeHtml(p.teamShort)})</strong>
                  <span class="pos-badge" data-pos="${p.pos}">${p.pos} · ${fmt(p.price)}</span>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap">${strip.join('')}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Official Statistic</th>
            ${players.map(p => `<th class="num" style="color:${p.color}">${escapeHtml(p.name)} (${escapeHtml(p.teamShort)})</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${tableRows.map(tr => {
            const vals = players.map(tr.raw);
            const bestVal = tr.best === 'max' ? Math.max(...vals) : tr.best === 'min' ? Math.min(...vals) : null;
            return `
              <tr>
                <td style="color:var(--muted);font-weight:600">${tr.label}</td>
                ${players.map(p => {
                  const v = tr.raw(p);
                  const isBest = bestVal !== null && v === bestVal;
                  return `<td class="num" style="${isBest ? 'color:var(--mint);font-weight:800' : ''}">${tr.fn(p)}</td>`;
                }).join('')}
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* ==========================================================================
   5.C DEEP PLAYER PROFILE MODAL (LIVE /element-summary/{id}/)
   ========================================================================== */
async function openPlayerProfileByFplId(fplId) {
  if (!state?.bootstrap) return;
  const el = state.bootstrap.elements.find(e => e.id === Number(fplId));
  if (!el) return;

  const teamMap = FplData.getTeamMap(state.bootstrap);
  const tInfo = teamMap[el.team] || { name: '?', short: '?', badge: '' };
  const modal = document.getElementById('perf-modal');
  const title = document.getElementById('perf-modal-title');
  const content = document.getElementById('perf-modal-content');
  if (!modal || !content) return;

  title.textContent = `${el.first_name} ${el.second_name} · ${tInfo.name}`;
  content.innerHTML = `<div class="skeleton skeleton-card" style="margin-bottom:12px"></div><div class="skeleton skeleton-card"></div>`;
  modal.classList.add('active');

  let summary = null;
  try {
    summary = await FplApi.fetchElementSummary(el.id);
  } catch (e) {
    console.warn('Element summary error:', e);
  }

  const price = (el.now_cost / 10).toFixed(1);
  const startPrice = ((el.now_cost - (el.cost_change_start || 0)) / 10).toFixed(1);
  const pos = POS_MAP[el.element_type];
  const hist = summary?.history || [];
  const upcoming = (summary?.fixtures || []).slice(0, 6);

  // Build SVG Points + Price Sparkline from official match history
  let historyChartHtml = '<div style="color:var(--muted);font-size:0.82rem">No matchweek history recorded yet.</div>';
  if (hist.length > 0) {
    const maxPts = Math.max(...hist.map(h => h.total_points), 10);
    const barW = Math.max(26, Math.min(42, Math.floor(580 / hist.length)));
    historyChartHtml = `
      <div style="display:flex;align-items:flex-end;gap:6px;height:168px;padding:24px 6px 10px;overflow-x:auto">
        ${hist.map(h => {
          const barH = Math.max(4, Math.round((Math.max(0, h.total_points) / maxPts) * 82));
          const col = h.total_points >= 10 ? 'var(--mint)' : h.total_points >= 5 ? 'var(--cyan)' : 'var(--muted-dim)';
          return `
            <div style="flex:0 0 auto;width:${barW}px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%"
                 title="GW${h.round}: ${h.total_points} pts · £${(h.value / 10).toFixed(1)}m · ${h.minutes} mins">
              <span style="font-size:0.68rem;font-weight:700;margin-bottom:4px;line-height:1">${h.total_points}</span>
              <div style="width:100%;height:${barH}px;background:${col};border-radius:4px 4px 0 0;flex-shrink:0"></div>
              <span style="font-size:0.63rem;color:var(--muted);margin-top:4px;line-height:1.1">GW${h.round}</span>
              <span style="font-size:0.58rem;color:var(--muted-dim);line-height:1.1">£${(h.value / 10).toFixed(1)}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  content.innerHTML = `
    <div style="display:flex;align-items:center;gap:16px;padding:14px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:12px;margin-bottom:16px;flex-wrap:wrap">
      <img src="${FplData.playerImgUrl(el) || FALLBACK_AVATAR_SVG}" style="width:68px;height:74px;object-fit:cover;object-position:top;border-radius:10px;background:var(--bg-card)" alt="" onerror="this.onerror=null;this.src=FALLBACK_AVATAR_SVG;">
      <div style="flex:1;min-width:200px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span style="font-size:1.2rem;font-weight:800">${escapeHtml(el.web_name)}</span>
          <span class="pos-badge" data-pos="${pos}">${pos}</span>
          <span class="badge cyan">£${price}m (GW1: £${startPrice}m)</span>
          <span class="badge">${el.selected_by_percent}% Owned</span>
        </div>
        <div style="font-size:0.82rem;color:var(--muted);margin-top:4px">
          ${escapeHtml(tInfo.name)} · ${el.minutes || 0} mins · Form ${el.form} · PPG ${el.points_per_game}
        </div>
        ${el.news ? `<div style="margin-top:6px;font-size:0.78rem;color:var(--red);font-weight:600">⚠️ ${escapeHtml(el.news)}</div>` : ''}
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn small" onclick="toggleComparePlayer(${el.id});closeModal('perf-modal');switchView('players');setPlayerSubTab('compare')">⚖️ Compare</button>
        <button class="btn small primary" onclick="closeModal('perf-modal');planTransferInFromDb(${el.id})">🗓️ Plan Transfer In</button>
      </div>
    </div>

    <div class="stats-grid" style="margin-bottom:16px">
      <div class="stat-card cyan"><div class="label">Total Points</div><div class="value">${el.total_points}</div><div class="sub">Bonus: ${el.bonus}</div></div>
      <div class="stat-card mint"><div class="label">Goals / Assists</div><div class="value">${el.goals_scored} / ${el.assists}</div><div class="sub">CS: ${el.clean_sheets}</div></div>
      <div class="stat-card"><div class="label">xG / xA / xGI</div><div class="value" style="font-size:1.15rem">${el.expected_goals || 'N/A'} / ${el.expected_assists || 'N/A'} / ${el.expected_goal_involvements || 'N/A'}</div><div class="sub">Official Opta xStats</div></div>
      <div class="stat-card"><div class="label">ICT Index</div><div class="value">${el.ict_index || 'N/A'}</div><div class="sub">I:${el.influence} C:${el.creativity} T:${el.threat}</div></div>
    </div>

    <div class="tb-player-box" style="margin-bottom:14px">
      <div style="font-size:0.78rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:6px">Gameweek Points & Price Evolution</div>
      ${historyChartHtml}
    </div>

    ${upcoming.length ? `
      <div class="tb-player-box" style="margin-bottom:14px">
        <div style="font-size:0.78rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:8px">Upcoming Fixtures</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${upcoming.map(f => {
            const isH = f.is_home;
            const opp = isH ? f.team_a : f.team_h;
            return `<span class="fdr-cell" data-diff="${f.difficulty}">GW${f.event || '?'}<br>${isH ? 'vs' : '@'} ${escapeHtml(teamMap[opp]?.short || '?')}</span>`;
          }).join('')}
        </div>
      </div>
    ` : ''}

    ${hist.length ? `
      <div class="table-wrap" style="max-height:220px;overflow-y:auto">
        <table class="data-table">
          <thead>
            <tr><th>GW</th><th>Opp</th><th class="num">Pts</th><th class="num">Mins</th><th class="num">G</th><th class="num">A</th><th class="num">xGI</th><th class="num">Bonus</th><th class="num">Price</th></tr>
          </thead>
          <tbody>
            ${[...hist].reverse().map(h => `
              <tr>
                <td>GW${h.round}</td>
                <td>${h.was_home ? 'vs' : '@'} ${escapeHtml(teamMap[h.opponent_team]?.short || '?')}</td>
                <td class="num"><strong>${h.total_points}</strong></td>
                <td class="num">${h.minutes}</td>
                <td class="num">${h.goals_scored}</td>
                <td class="num">${h.assists}</td>
                <td class="num">${h.expected_goal_involvements ?? '—'}</td>
                <td class="num">${h.bonus}</td>
                <td class="num">£${(h.value / 10).toFixed(1)}m</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    ` : ''}
  `;
}

/* ==========================================================================
   6. TRANSPARENT PLAYER RECOMMENDATION ENGINE (9 CATEGORIES + SQUAD WATCH)
   ========================================================================== */
const REC_CATEGORIES = [
  { id: 'overall',       label: '1. Best Overall',       formula: '35% Form + 25% PPG + 20% xGI/90 + 20% Next-5 Fixture Ease (min 360 mins)' },
  { id: 'budget',        label: '2. Best Budget Value',  formula: 'Value (Pts/£m & Form/£m) + Fixture Ease for GK≤£4.8m, DEF≤£4.8m, MID≤£6.2m, FWD≤£6.5m' },
  { id: 'differentials', label: '3. Best Differentials', formula: 'Ownership < 10.0% · Weighted by Form, xGI/90, Minutes Reliability & Next-4 FDR' },
  { id: 'defenders',     label: '4. Best Defenders',     formula: 'DEF only · Clean Sheets, Bonus, Attacking xGI & Defensive Fixture Run' },
  { id: 'midfielders',   label: '5. Best Midfielders',   formula: 'MID only · Form, xGI/90, ICT Creativity/Threat & Upcoming Fixtures' },
  { id: 'forwards',      label: '6. Best Forwards',      formula: 'FWD only · Form, xG/90, Penalty/Goal Share & Upcoming Fixtures' },
  { id: 'captains',      label: '7. Best Captains',      formula: 'Next GW Ceiling: Form × Next-GW FDR Multiplier × Home Advantage + xGI/90' },
  { id: 'short_term',    label: '8. Short-Term (3 GWs)', formula: 'Immediate 3-GW Fixture Swing (50% Next-3 FDR + 50% Current Form)' },
  { id: 'long_term',     label: '9. Long-Term (8 GWs)',  formula: 'Sustained 8-GW Horizon (40% PPG + 30% xGI/90 + 30% Next-8 Fixture Ease)' },
  { id: 'transfer_out',  label: '⚠️ My Squad Sell Watch', formula: 'Flags your current squad players with injury doubts, low minutes, poor form, or tough 4-GW FDR' },
];

function setRecCategory(catId) {
  activeRecCategory = catId;
  renderRecommendationEngine();
}

function renderRecommendationEngine() {
  const container = document.getElementById('recommendation-engine-content');
  if (!container) return;
  if (!state?.bootstrap) {
    container.innerHTML = '<div class="empty">Sync FPL data to run the Recommendation Engine.</div>';
    return;
  }

  const bp = state.bootstrap;
  const teamMap = FplData.getTeamMap(bp);
  const startGW = PlannerEngine.getPlannerStartGW();
  const mySquadIds = new Set((state.players || []).map(p => p.fplId));

  // Precompute avg FDR per team for 1 GW, 3 GWs, 5 GWs, 8 GWs
  const teamFdrStats = {};
  bp.teams.forEach(t => {
    const calcWindow = (len) => {
      const toG = Math.min(38, startGW + len - 1);
      const map = FplData.getTeamFixturesInRange(state.allFixtures, bp, t.id, startGW, toG);
      let diffSum = 0;
      let matchCount = 0;
      const pills = [];
      for (let g = startGW; g <= toG; g++) {
        const fl = map[g] || [];
        if (!fl.length) {
          diffSum += 5.2; // Penalize blank GWs
          matchCount++;
          if (pills.length < 5) pills.push(`<span class="fdr-cell blank" style="min-width:40px;font-size:0.64rem">GW${g}: —</span>`);
        } else {
          fl.forEach(fx => {
            diffSum += fx.difficulty - (fx.isHome ? 0.15 : 0);
            matchCount++;
          });
          // Slight bonus for DGW
          if (fl.length > 1) diffSum -= 0.8;
          if (pills.length < 5) {
            const d = Math.round(fl.reduce((s, x) => s + x.difficulty, 0) / fl.length);
            pills.push(`<span class="fdr-cell" data-diff="${d}" style="min-width:42px;font-size:0.64rem">${escapeHtml(fl.map(x => (x.isHome ? 'v' : '@') + x.oppShort).join('+'))}</span>`);
          }
        }
      }
      return { avgFdr: matchCount ? (diffSum / len) : 3.5, pillsHtml: pills.join(' ') };
    };
    teamFdrStats[t.id] = {
      gw1: calcWindow(1),
      gw3: calcWindow(3),
      gw5: calcWindow(5),
      gw8: calcWindow(8),
    };
  });

  const catMeta = REC_CATEGORIES.find(c => c.id === activeRecCategory) || REC_CATEGORIES[0];

  const catButtonsHtml = `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
      ${REC_CATEGORIES.map(c => `
        <button class="btn small ${c.id === activeRecCategory ? 'primary' : ''}" onclick="setRecCategory('${c.id}')">${escapeHtml(c.label)}</button>
      `).join('')}
    </div>
    <div class="validation-box valid" style="color:var(--text-secondary);border-color:var(--border-accent);background:var(--cyan-soft)">
      <strong style="color:var(--cyan)">Transparent Scoring Criteria:</strong> ${escapeHtml(catMeta.formula)}.
      <span style="color:var(--muted)">(Composite Suitability Score is derived strictly from official FPL statistics & FDR; not a guaranteed prediction.)</span>
    </div>
  `;

  if (activeRecCategory === 'transfer_out') {
    if (!state.players.length) {
      container.innerHTML = catButtonsHtml + '<div class="empty">Sync your team to analyze transfer-out candidates.</div>';
      return;
    }
    const watchRows = state.players.map(p => {
      const fdr3 = teamFdrStats[p.teamId]?.gw3?.avgFdr || 3.0;
      const reasons = [];
      let urgency = 0;
      if (p.status !== 'a') { urgency += 45; reasons.push(`Availability flag: ${p.news || 'Doubtful/Injured'}`); }
      if (p.minutes < 360) { urgency += 22; reasons.push(`Low season minutes (${p.minutes} mins — rotation risk)`); }
      if (p.form < 2.5) { urgency += 20; reasons.push(`Cold recent form (${p.form.toFixed(1)})`); }
      if (fdr3 >= 3.6) { urgency += 18; reasons.push(`Tough 3-GW fixture run (Avg FDR ${fdr3.toFixed(2)})`); }
      return { p, urgency, reasons, fdr3, pills: teamFdrStats[p.teamId]?.gw5?.pillsHtml || '' };
    }).sort((a, b) => b.urgency - a.urgency);

    container.innerHTML = catButtonsHtml + `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>My Player</th><th>Pos</th><th class="num">Sell £</th><th class="num">Form</th><th class="num">Mins</th><th>Diagnostic Flags</th><th>Next 5 Fixtures</th><th>Action</th></tr>
          </thead>
          <tbody>
            ${watchRows.map(w => `
              <tr>
                <td><strong>${escapeHtml(w.p.name)}</strong> <span style="color:var(--muted);font-size:0.74rem">${escapeHtml(w.p.team)}</span></td>
                <td><span class="pos-badge" data-pos="${w.p.pos}">${w.p.pos}</span></td>
                <td class="num">${fmt(w.p.sellingPrice ?? w.p.price)}</td>
                <td class="num">${w.p.form.toFixed(1)}</td>
                <td class="num">${w.p.minutes}</td>
                <td>${w.reasons.length ? w.reasons.map(r => `<span class="badge ${w.urgency >= 40 ? 'red' : 'gold'}" style="margin:2px">${escapeHtml(r)}</span>`).join('') : '<span class="badge mint">Healthy Hold</span>'}</td>
                <td style="white-space:nowrap">${w.pills}</td>
                <td><button class="btn small primary" onclick="selectedPlannerGW=${startGW};switchView('planner');openTransferBuilderModal(${startGW}, ${w.p.fplId})">Find Replacement →</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    return;
  }

  // Score Premier League pool for selected category
  const budgetCaps = { 1: 4.8, 2: 4.8, 3: 6.2, 4: 6.5 };
  let pool = bp.elements.filter(e => e.status === 'a' && (e.minutes || 0) >= 220);

  if (activeRecCategory === 'budget') pool = pool.filter(e => (e.now_cost / 10) <= (budgetCaps[e.element_type] || 6.0));
  if (activeRecCategory === 'differentials') pool = pool.filter(e => (parseFloat(e.selected_by_percent) || 0) < 10.0);
  if (activeRecCategory === 'defenders') pool = pool.filter(e => e.element_type === 2);
  if (activeRecCategory === 'midfielders') pool = pool.filter(e => e.element_type === 3);
  if (activeRecCategory === 'forwards') pool = pool.filter(e => e.element_type === 4);

  const scored = pool.map(e => {
    const price = e.now_cost / 10;
    const form = parseFloat(e.form) || 0;
    const ppg = parseFloat(e.points_per_game) || 0;
    const mins = e.minutes || 1;
    const xGI = parseFloat(e.expected_goal_involvements) || 0;
    const xGI90 = xGI / Math.max(1, mins / 90);
    const ict = parseFloat(e.ict_index) || 0;
    const own = parseFloat(e.selected_by_percent) || 0;
    const tf = teamFdrStats[e.team];

    const ease1 = Math.max(0, 5.5 - (tf?.gw1?.avgFdr || 3.2));
    const ease3 = Math.max(0, 5.5 - (tf?.gw3?.avgFdr || 3.2));
    const ease5 = Math.max(0, 5.5 - (tf?.gw5?.avgFdr || 3.2));
    const ease8 = Math.max(0, 5.5 - (tf?.gw8?.avgFdr || 3.2));

    let score = 0;
    if (activeRecCategory === 'budget') {
      score = ((e.total_points / price) * 1.4) + ((form / price) * 8) + (ease5 * 2.2);
    } else if (activeRecCategory === 'differentials') {
      score = (form * 2.4) + (xGI90 * 9) + (ppg * 1.3) + (ease5 * 2.6);
    } else if (activeRecCategory === 'defenders') {
      score = (form * 2.0) + (e.clean_sheets * 0.9) + (xGI90 * 10) + (e.bonus * 0.35) + (ease5 * 3.0);
    } else if (activeRecCategory === 'captains') {
      score = (form * 2.6) + (ppg * 1.5) + (xGI90 * 11) + (ease1 * 4.5);
    } else if (activeRecCategory === 'short_term') {
      score = (form * 2.8) + (ease3 * 4.8) + (xGI90 * 7);
    } else if (activeRecCategory === 'long_term') {
      score = (ppg * 2.8) + (xGI90 * 10) + (ease8 * 3.8) + (mins >= 900 ? 3 : 0);
    } else {
      score = (form * 2.3) + (ppg * 1.8) + (xGI90 * 9) + (ict * 0.03) + (ease5 * 2.5);
    }

    return {
      el: e,
      fplId: e.id,
      name: e.web_name,
      pos: POS_MAP[e.element_type],
      teamShort: teamMap[e.team]?.short || '?',
      badge: teamMap[e.team]?.badge || '',
      price,
      own,
      points: e.total_points,
      form,
      ppg,
      xGI,
      xGI90,
      minutes: e.minutes,
      score: Number(score.toFixed(1)),
      pills: tf?.gw5?.pillsHtml || '',
      inMySquad: mySquadIds.has(e.id),
    };
  }).sort((a, b) => b.score - a.score).slice(0, 20);

  container.innerHTML = catButtonsHtml + `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Player</th>
            <th>Pos</th>
            <th class="num">Price</th>
            <th class="num">Own%</th>
            <th class="num">Pts</th>
            <th class="num">Form</th>
            <th class="num">PPG</th>
            <th class="num">xGI/90</th>
            <th class="num">Suitability Score</th>
            <th>Next 5 Fixtures</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${scored.map((r, i) => `
            <tr>
              <td><strong>#${i + 1}</strong></td>
              <td onclick="openPlayerProfileByFplId(${r.fplId})" style="cursor:pointer">
                <div style="display:flex;align-items:center;gap:8px">
                  <img src="${r.badge}" style="width:18px;height:18px" alt="" onerror="this.style.display='none'">
                  <strong>${escapeHtml(r.name)}</strong>
                  <span style="color:var(--muted);font-size:0.74rem">${escapeHtml(r.teamShort)}</span>
                  ${r.inMySquad ? '<span class="badge mint" style="font-size:0.6rem">IN SQUAD</span>' : ''}
                </div>
              </td>
              <td><span class="pos-badge" data-pos="${r.pos}">${r.pos}</span></td>
              <td class="num">${fmt(r.price)}</td>
              <td class="num">${r.own.toFixed(1)}%</td>
              <td class="num">${r.points}</td>
              <td class="num"><strong>${r.form.toFixed(1)}</strong></td>
              <td class="num">${r.ppg.toFixed(1)}</td>
              <td class="num">${r.xGI90.toFixed(2)}</td>
              <td class="num"><span class="badge cyan">${r.score}</span></td>
              <td style="white-space:nowrap">${r.pills}</td>
              <td>
                ${!r.inMySquad
                  ? `<button class="btn small primary" style="padding:3px 9px;min-height:26px" onclick="planTransferInFromDb(${r.fplId})">Plan In</button>`
                  : `<span style="font-size:0.75rem;color:var(--mint);font-weight:700">Owned</span>`}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* ==========================================================================
   4.F & SECTION 5: PREMIER LEAGUE FIXTURE EXPLORER (+ POISSON CS% & GOALS)
   ========================================================================== */
function csTierClass(csPct) {
  if (csPct >= 42) return 'proj-tier-elite';
  if (csPct >= 32) return 'proj-tier-good';
  if (csPct >= 22) return 'proj-tier-mid';
  if (csPct >= 14) return 'proj-tier-low';
  return 'proj-tier-vlow';
}

function goalsTierClass(goals) {
  if (goals >= 2.05) return 'proj-tier-elite';
  if (goals >= 1.60) return 'proj-tier-good';
  if (goals >= 1.15) return 'proj-tier-mid';
  if (goals >= 0.85) return 'proj-tier-low';
  return 'proj-tier-vlow';
}

function setFixtureSubTab(tab) {
  fixtureSubTab = tab;
  document.querySelectorAll('[data-fix-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-fix-tab') === tab);
  });
  renderFixtureExplorer();
}

function renderFixtureExplorer() {
  const area = document.getElementById('fixtures-content-area');
  if (!area) return;
  document.querySelectorAll('[data-fix-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-fix-tab') === fixtureSubTab);
  });

  if (!state?.bootstrap || !state.allFixtures?.length) {
    area.innerHTML = '<section><div class="empty"><span class="emoji">📅</span>Click <strong>Sync FPL Data</strong> to load all 380 Premier League fixtures &amp; Poisson projections.</div></section>';
    return;
  }

  if (fixtureSubTab === 'ticker') renderClubFixtureTicker(area);
  else if (fixtureSubTab === 'projections') renderGwProjectionsLeaderboard(area);
  else if (fixtureSubTab === 'mysquad') renderMySquadFixtureTicker(area);
  else if (fixtureSubTab === 'clubcomp') renderTwoClubComparator(area);
  else if (fixtureSubTab === 'matchweek') renderMatchweekSchedule(area);
}

function renderClubFixtureTicker(area) {
  const bp = state.bootstrap;
  const poisson = FplData.buildPoissonTeamModel(bp, state.allFixtures);
  const startGW = PlannerEngine.getPlannerStartGW();
  const toGW = Math.min(38, startGW + fixtureHorizon - 1);
  const gws = [];
  for (let g = startGW; g <= toGW; g++) gws.push(g);

  const clubRows = bp.teams.map(t => {
    const byGW = FplData.getTeamFixturesInRange(state.allFixtures, bp, t.id, startGW, toGW);
    let diffSum = 0;
    let totalProjGoals = 0;
    let totalExpCS = 0;
    let dgwCount = 0;
    let bgwCount = 0;

    // Detect <72h kickoff congestion across window
    const flatMatches = Object.values(byGW).flat().filter(m => m.kickoff).sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
    const congestedGWs = new Set();
    for (let i = 1; i < flatMatches.length; i++) {
      const gapHours = (new Date(flatMatches[i].kickoff) - new Date(flatMatches[i - 1].kickoff)) / 3600000;
      if (gapHours > 0 && gapHours < 72) {
        congestedGWs.add(flatMatches[i].gw);
      }
    }

    const predByGW = {};
    gws.forEach(g => {
      const fl = byGW[g] || [];
      const gwPred = FplData.predictTeamGWList(poisson, t.id, fl);
      predByGW[g] = gwPred;
      totalProjGoals += gwPred.projGoals;
      totalExpCS += gwPred.xCS;

      if (fl.length === 0) {
        bgwCount++;
        diffSum += 4.8;
      } else {
        if (fl.length > 1) dgwCount++;
        fl.forEach(fx => { diffSum += fx.difficulty; });
      }
    });

    const avgFdr = Number((diffSum / Math.max(1, gws.length)).toFixed(2));
    return {
      team: t,
      byGW,
      predByGW,
      avgFdr,
      totalProjGoals: Number(totalProjGoals.toFixed(2)),
      totalExpCS: Number(totalExpCS.toFixed(2)),
      dgwCount,
      bgwCount,
      congestedGWs,
    };
  });

  if (fixtureSortMode === 'most_goals') clubRows.sort((a, b) => b.totalProjGoals - a.totalProjGoals);
  else if (fixtureSortMode === 'most_cs') clubRows.sort((a, b) => b.totalExpCS - a.totalExpCS);
  else if (fixtureSortMode === 'hardest') clubRows.sort((a, b) => b.avgFdr - a.avgFdr);
  else if (fixtureSortMode === 'alpha') clubRows.sort((a, b) => a.team.name.localeCompare(b.team.name));
  else clubRows.sort((a, b) => a.avgFdr - b.avgFdr || b.totalProjGoals - a.totalProjGoals);

  area.innerHTML = `
    <section>
      <div class="section-title">
        All 20 Clubs Ticker + CS% &amp; Goals Projections (GW${startGW}–GW${toGW})
        <span class="hint-inline">
          <select onchange="fixtureTickerMetric=this.value;renderFixtureExplorer()" style="padding:4px 8px;font-size:0.78rem;border-color:var(--border-accent)">
            <option value="combined" ${fixtureTickerMetric === 'combined' ? 'selected' : ''}>Display: Combined (FDR + CS% + Goals)</option>
            <option value="cs" ${fixtureTickerMetric === 'cs' ? 'selected' : ''}>Display: 🛡️ Clean Sheet Odds (CS%)</option>
            <option value="goals" ${fixtureTickerMetric === 'goals' ? 'selected' : ''}>Display: ⚽ Goals Scored (Proj. G)</option>
            <option value="fdr" ${fixtureTickerMetric === 'fdr' ? 'selected' : ''}>Display: 🎯 Classic FDR Only</option>
          </select>
          <select onchange="fixtureHorizon=Number(this.value);renderFixtureExplorer()" style="padding:4px 8px;font-size:0.78rem">
            <option value="5" ${fixtureHorizon === 5 ? 'selected' : ''}>Next 5 GWs</option>
            <option value="6" ${fixtureHorizon === 6 ? 'selected' : ''}>Next 6 GWs</option>
            <option value="8" ${fixtureHorizon === 8 ? 'selected' : ''}>Next 8 GWs</option>
            <option value="10" ${fixtureHorizon === 10 ? 'selected' : ''}>Next 10 GWs</option>
            <option value="38" ${fixtureHorizon === 38 ? 'selected' : ''}>Full Remainder</option>
          </select>
          <select onchange="fixtureSortMode=this.value;renderFixtureExplorer()" style="padding:4px 8px;font-size:0.78rem">
            <option value="easiest" ${fixtureSortMode === 'easiest' ? 'selected' : ''}>Sort: Easiest FDR Run</option>
            <option value="most_goals" ${fixtureSortMode === 'most_goals' ? 'selected' : ''}>Sort: ⚽ Most Projected Goals</option>
            <option value="most_cs" ${fixtureSortMode === 'most_cs' ? 'selected' : ''}>Sort: 🛡️ Highest Expected CS</option>
            <option value="hardest" ${fixtureSortMode === 'hardest' ? 'selected' : ''}>Sort: Hardest FDR Run</option>
            <option value="alpha" ${fixtureSortMode === 'alpha' ? 'selected' : ''}>Sort: A–Z</option>
          </select>
        </span>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:0.74rem;color:var(--muted);margin-bottom:12px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <span>Color Scale:</span>
          <span class="fdr-cell proj-tier-elite" style="min-width:auto;padding:2px 8px">Elite (≥42% CS / ≥2.05G)</span>
          <span class="fdr-cell proj-tier-good" style="min-width:auto;padding:2px 8px">Strong (32%+ CS / 1.6G+)</span>
          <span class="fdr-cell proj-tier-mid" style="min-width:auto;padding:2px 8px">Neutral</span>
          <span class="fdr-cell proj-tier-low" style="min-width:auto;padding:2px 8px">Tough</span>
          <span class="badge gold">Gold Outline = DGW</span>
          <span class="badge red">⚡ = &lt;72h Turnaround</span>
        </div>
        <span>*Poisson model calibrated on ${poisson.totalFinishedMatches} completed PL matches + official Opta xG</span>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Rank &amp; Club</th>
              <th class="num" title="Average Official FPL Fixture Difficulty">FDR</th>
              <th class="num" title="Total Projected Goals Scored across window" style="cursor:pointer" onclick="fixtureSortMode='most_goals';renderFixtureExplorer()">⚽ Proj. G</th>
              <th class="num" title="Total Expected Clean Sheets across window" style="cursor:pointer" onclick="fixtureSortMode='most_cs';renderFixtureExplorer()">🛡️ Exp. CS</th>
              ${gws.map(g => `<th style="text-align:center">GW${g}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${clubRows.map((row, idx) => `
              <tr>
                <td style="white-space:nowrap">
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="color:var(--muted);font-size:0.74rem;width:20px">${idx + 1}.</span>
                    <img src="${BADGE_BASE}/t${row.team.code}.svg" style="width:20px;height:20px" alt="" onerror="this.style.display='none'">
                    <strong>${escapeHtml(row.team.name)}</strong>
                    ${row.dgwCount ? `<span class="badge gold" style="font-size:0.6rem">DGW×${row.dgwCount}</span>` : ''}
                    ${row.bgwCount ? `<span class="badge red" style="font-size:0.6rem">BGW×${row.bgwCount}</span>` : ''}
                  </div>
                </td>
                <td class="num">
                  <span class="badge ${row.avgFdr <= 2.75 ? 'mint' : row.avgFdr >= 3.4 ? 'red' : ''}">${row.avgFdr.toFixed(2)}</span>
                </td>
                <td class="num"><strong style="color:var(--cyan)">${row.totalProjGoals.toFixed(2)}</strong></td>
                <td class="num"><strong style="color:var(--mint)">${row.totalExpCS.toFixed(2)}</strong></td>
                ${gws.map(g => {
                  const fl = row.byGW[g] || [];
                  const pred = row.predByGW[g];
                  const cong = row.congestedGWs.has(g) ? ' ⚡' : '';
                  if (!fl.length) return `<td style="text-align:center"><span class="fdr-cell blank">BLANK</span></td>`;

                  const isDgw = fl.length > 1;
                  const diff = Math.round(fl.reduce((s, x) => s + x.difficulty, 0) / fl.length);
                  const oppTxt = fl.map(x => `${x.isHome ? '' : '@'}${x.oppShort}${x.isHome ? ' (H)' : ''}`).join(' + ') + cong;
                  const titleTip = `GW${g} ${oppTxt}: Proj. Goals ${pred.projGoals.toFixed(2)} (2+G: ${pred.twoPlusPct}%) · Clean Sheet ${pred.csPct}% (Proj. Conceded ${pred.projConceded.toFixed(2)})`;

                  if (fixtureTickerMetric === 'fdr') {
                    return `<td style="text-align:center"><span class="fdr-cell ${isDgw ? 'dgw' : ''}" data-diff="${diff}" title="${escapeHtml(titleTip)}">${escapeHtml(oppTxt)}</span></td>`;
                  }
                  if (fixtureTickerMetric === 'cs') {
                    return `<td style="text-align:center">
                      <span class="fdr-combo-cell ${csTierClass(pred.csPct)} ${isDgw ? 'fdr-cell dgw' : ''}" title="${escapeHtml(titleTip)}">
                        <span>${escapeHtml(oppTxt)}</span>
                        <span class="fdr-combo-sub">🛡️ ${pred.csPct}% CS</span>
                      </span>
                    </td>`;
                  }
                  if (fixtureTickerMetric === 'goals') {
                    return `<td style="text-align:center">
                      <span class="fdr-combo-cell ${goalsTierClass(pred.projGoals)} ${isDgw ? 'fdr-cell dgw' : ''}" title="${escapeHtml(titleTip)}">
                        <span>${escapeHtml(oppTxt)}</span>
                        <span class="fdr-combo-sub">⚽ ${pred.projGoals.toFixed(2)} G</span>
                      </span>
                    </td>`;
                  }
                  // Combined mode
                  return `<td style="text-align:center">
                    <span class="fdr-combo-cell fdr-cell ${isDgw ? 'dgw' : ''}" data-diff="${diff}" title="${escapeHtml(titleTip)}">
                      <span>${escapeHtml(oppTxt)}</span>
                      <span class="fdr-combo-sub">⚽${pred.projGoals.toFixed(1)} · 🛡️${pred.csPct}%</span>
                    </span>
                  </td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

/* ---------- Dedicated GW Clean Sheet % & Goals Scored Projections Hub ---------- */
function renderGwProjectionsLeaderboard(area) {
  const bp = state.bootstrap;
  const poisson = FplData.buildPoissonTeamModel(bp, state.allFixtures);
  const startGW = PlannerEngine.getPlannerStartGW();
  if (!selectedProjectionGW || selectedProjectionGW < 1 || selectedProjectionGW > 38) {
    selectedProjectionGW = startGW;
  }
  const gw = selectedProjectionGW;

  const gwOpts = [];
  for (let g = 1; g <= 38; g++) {
    gwOpts.push(`<option value="${g}" ${g === gw ? 'selected' : ''}>Gameweek ${g}${g === state.currentGW ? ' (Current)' : g === startGW ? ' (Next)' : ''}</option>`);
  }

  // Find top fit DEF/GK and top fit MID/FWD per club for instant actionable FPL context
  const topDefByClub = {};
  const topAttByClub = {};
  bp.elements.filter(e => e.status === 'a').forEach(e => {
    const score = (parseFloat(e.form) || 0) * 2 + (e.total_points || 0) * 0.1;
    if (e.element_type === 1 || e.element_type === 2) {
      if (!topDefByClub[e.team] || score > topDefByClub[e.team].score) topDefByClub[e.team] = { el: e, score };
    } else {
      if (!topAttByClub[e.team] || score > topAttByClub[e.team].score) topAttByClub[e.team] = { el: e, score };
    }
  });

  const clubProjections = bp.teams.map(t => {
    const fl = FplData.getTeamFixturesInRange(state.allFixtures, bp, t.id, gw, gw)[gw] || [];
    const pred = FplData.predictTeamGWList(poisson, t.id, fl);
    const oppLabel = fl.length
      ? fl.map(x => `${x.isHome ? 'vs' : '@'} ${x.oppShort}`).join(' + ')
      : 'BLANK GW';
    return {
      team: t,
      oppLabel,
      pred,
      topDef: topDefByClub[t.id]?.el || null,
      topAtt: topAttByClub[t.id]?.el || null,
    };
  });

  const byCS = [...clubProjections].sort((a, b) => b.pred.csPct - a.pred.csPct || a.pred.projConceded - b.pred.projConceded);
  const byGoals = [...clubProjections].sort((a, b) => b.pred.projGoals - a.pred.projGoals || b.pred.twoPlusPct - a.pred.twoPlusPct);
  const maxGoals = Math.max(...byGoals.map(c => c.pred.projGoals), 2.5);

  area.innerHTML = `
    <section>
      <div class="section-title">
        GW${gw} Clean Sheet Odds (CS%) &amp; Team Goals Scored Projections
        <span class="hint-inline">
          <button class="btn small" onclick="selectedProjectionGW=Math.max(1,${gw}-1);renderFixtureExplorer()">← Prev GW</button>
          <select onchange="selectedProjectionGW=Number(this.value);renderFixtureExplorer()" style="padding:4px 8px;font-size:0.8rem">${gwOpts.join('')}</select>
          <button class="btn small" onclick="selectedProjectionGW=Math.min(38,${gw}+1);renderFixtureExplorer()">Next GW →</button>
        </span>
      </div>

      <div class="validation-box valid" style="color:var(--text-secondary);border-color:var(--border-accent);background:var(--cyan-soft);margin-bottom:18px">
        <strong style="color:var(--cyan)">Poisson Match Model (Statistical Estimate):</strong> Calibrated on <strong>${poisson.totalFinishedMatches}</strong> completed Premier League matches (Home avg <strong>${poisson.muHome.toFixed(2)}G</strong>, Away avg <strong>${poisson.muAway.toFixed(2)}G</strong>, recent 5-GW form &amp; venue splits) blended with official FPL Opta team <code>xG</code>. Clean Sheet % = <code>P(Opp Goals = 0) = e<sup>−λ</sup></code>.
      </div>

      <div class="grid-2">
        <!-- LEFT: CLEAN SHEET PROBABILITY LEADERBOARD -->
        <div class="tb-player-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <span style="font-weight:800;font-size:0.95rem;color:var(--mint)">🛡️ GW${gw} Clean Sheet Probability (CS%)</span>
            <span class="badge mint">Defensive Ranking</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Club &amp; Match</th>
                  <th style="min-width:110px">CS Odds</th>
                  <th class="num">xGA</th>
                  <th>Top GK/DEF</th>
                </tr>
              </thead>
              <tbody>
                ${byCS.map((c, idx) => `
                  <tr>
                    <td style="color:var(--muted);font-weight:700">${idx + 1}</td>
                    <td>
                      <div style="display:flex;align-items:center;gap:7px">
                        <img src="${BADGE_BASE}/t${c.team.code}.svg" style="width:18px;height:18px" alt="" onerror="this.style.display='none'">
                        <div>
                          <div style="font-weight:700">${escapeHtml(c.team.short_name)} <span style="color:var(--muted);font-weight:500;font-size:0.75rem">${escapeHtml(c.oppLabel)}</span></div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style="display:flex;align-items:center;gap:8px">
                        <strong style="min-width:36px;color:${c.pred.csPct >= 38 ? 'var(--mint)' : c.pred.csPct <= 18 ? 'var(--red)' : 'var(--text)'}">${c.pred.csPct}%</strong>
                        <div class="prob-bar-track">
                          <div class="prob-bar-fill" style="width:${Math.min(100, c.pred.csPct * 1.45)}%;background:${c.pred.csPct >= 35 ? 'var(--mint)' : c.pred.csPct >= 22 ? 'var(--cyan)' : 'var(--red)'}"></div>
                        </div>
                      </div>
                    </td>
                    <td class="num" style="color:var(--muted)">${c.pred.isBlank ? '—' : c.pred.projConceded.toFixed(2)}</td>
                    <td>
                      ${c.topDef
                        ? `<a href="#" onclick="openPlayerProfileByFplId(${c.topDef.id});return false;" style="color:var(--cyan);text-decoration:none;font-weight:600;font-size:0.78rem">${escapeHtml(c.topDef.web_name)} (£${(c.topDef.now_cost / 10).toFixed(1)}m)</a>`
                        : '—'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- RIGHT: GOALS SCORED PROJECTION LEADERBOARD -->
        <div class="tb-player-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <span style="font-weight:800;font-size:0.95rem;color:var(--cyan)">⚽ GW${gw} Projected Goals Scored</span>
            <span class="badge cyan">Attacking Ranking</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Club &amp; Match</th>
                  <th style="min-width:110px">Proj. Goals</th>
                  <th class="num" title="Probability of scoring 2 or more goals">2+G %</th>
                  <th>Top MID/FWD</th>
                </tr>
              </thead>
              <tbody>
                ${byGoals.map((c, idx) => `
                  <tr>
                    <td style="color:var(--muted);font-weight:700">${idx + 1}</td>
                    <td>
                      <div style="display:flex;align-items:center;gap:7px">
                        <img src="${BADGE_BASE}/t${c.team.code}.svg" style="width:18px;height:18px" alt="" onerror="this.style.display='none'">
                        <div>
                          <div style="font-weight:700">${escapeHtml(c.team.short_name)} <span style="color:var(--muted);font-weight:500;font-size:0.75rem">${escapeHtml(c.oppLabel)}</span></div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style="display:flex;align-items:center;gap:8px">
                        <strong style="min-width:36px;color:${c.pred.projGoals >= 1.85 ? 'var(--cyan)' : c.pred.projGoals < 1.0 ? 'var(--red)' : 'var(--text)'}">${c.pred.projGoals.toFixed(2)}</strong>
                        <div class="prob-bar-track">
                          <div class="prob-bar-fill" style="width:${Math.min(100, (c.pred.projGoals / maxGoals) * 100)}%;background:${c.pred.projGoals >= 1.8 ? 'var(--cyan)' : c.pred.projGoals >= 1.2 ? '#38bdf8' : 'var(--red)'}"></div>
                        </div>
                      </div>
                    </td>
                    <td class="num"><span class="badge ${c.pred.twoPlusPct >= 55 ? 'cyan' : ''}">${c.pred.twoPlusPct}%</span></td>
                    <td>
                      ${c.topAtt
                        ? `<a href="#" onclick="openPlayerProfileByFplId(${c.topAtt.id});return false;" style="color:var(--mint);text-decoration:none;font-weight:600;font-size:0.78rem">${escapeHtml(c.topAtt.web_name)} (£${(c.topAtt.now_cost / 10).toFixed(1)}m)</a>`
                        : '—'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderMySquadFixtureTicker(area) {
  if (!state.players.length) {
    area.innerHTML = '<section><div class="empty">Sync your squad first to view your 15-player fixture ticker.</div></section>';
    return;
  }
  const poisson = FplData.buildPoissonTeamModel(state.bootstrap, state.allFixtures);
  const startGW = PlannerEngine.getPlannerStartGW();
  const toGW = Math.min(38, startGW + 5);
  const gws = [];
  for (let g = startGW; g <= toGW; g++) gws.push(g);

  area.innerHTML = `
    <section>
      <div class="section-title">
        My Permanent 15-Player Squad Schedule + CS% &amp; Goals (GW${startGW}–GW${toGW})
        <span class="hint-inline"><span class="badge cyan">GK/DEF show CS% · MID/FWD show Club Proj. Goals</span></span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Role</th>
              <th class="num">6-GW Club Proj.</th>
              ${gws.map(g => `<th style="text-align:center">GW${g}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${[...state.players].sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos]).map(p => {
              const byGW = FplData.getTeamFixturesInRange(state.allFixtures, state.bootstrap, p.teamId, startGW, toGW);
              const isDefUnit = p.pos === 'GK' || p.pos === 'DEF';
              let sumCS = 0;
              let sumGoals = 0;
              const gwCells = gws.map(g => {
                const fl = byGW[g] || [];
                const pred = FplData.predictTeamGWList(poisson, p.teamId, fl);
                sumCS += pred.xCS;
                sumGoals += pred.projGoals;
                if (!fl.length) return `<td style="text-align:center"><span class="fdr-cell blank">BLANK</span></td>`;
                const diff = Math.round(fl.reduce((s, x) => s + x.difficulty, 0) / fl.length);
                const lbl = fl.map(x => `${x.isHome ? 'vs ' : '@ '}${x.oppShort}`).join(' + ');
                const subMetric = isDefUnit ? `🛡️ ${pred.csPct}% CS` : `⚽ ${pred.projGoals.toFixed(2)}G`;
                return `<td style="text-align:center">
                  <span class="fdr-combo-cell fdr-cell ${fl.length > 1 ? 'dgw' : ''}" data-diff="${diff}"
                        title="Club Proj. Goals: ${pred.projGoals.toFixed(2)} · Clean Sheet: ${pred.csPct}%">
                    <span>${escapeHtml(lbl)}</span>
                    <span class="fdr-combo-sub">${subMetric}</span>
                  </span>
                </td>`;
              }).join('');

              return `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:8px;cursor:pointer" onclick="openPlayerProfileByFplId(${p.fplId})">
                      <img src="${p.badge}" style="width:18px;height:18px" alt="" onerror="this.style.display='none'">
                      <strong>${escapeHtml(p.name)}</strong>
                      <span class="pos-badge" data-pos="${p.pos}">${p.pos}</span>
                    </div>
                  </td>
                  <td>${p.bench ? '<span class="badge">Bench</span>' : '<span class="badge cyan">Starter</span>'}</td>
                  <td class="num">
                    ${isDefUnit
                      ? `<span class="badge mint">🛡️ ${sumCS.toFixed(2)} xCS</span>`
                      : `<span class="badge cyan">⚽ ${sumGoals.toFixed(2)} G</span>`}
                  </td>
                  ${gwCells}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderTwoClubComparator(area) {
  const bp = state.bootstrap;
  const poisson = FplData.buildPoissonTeamModel(bp, state.allFixtures);
  const teams = [...bp.teams].sort((a, b) => a.name.localeCompare(b.name));
  if (!teams.some(t => t.id === clubCompA)) clubCompA = teams[0]?.id || 1;
  if (!teams.some(t => t.id === clubCompB)) clubCompB = teams[1]?.id || 2;

  const startGW = PlannerEngine.getPlannerStartGW();
  const toGW = Math.min(38, startGW + clubCompSpan - 1);
  const mapA = FplData.getTeamFixturesInRange(state.allFixtures, bp, clubCompA, startGW, toGW);
  const mapB = FplData.getTeamFixturesInRange(state.allFixtures, bp, clubCompB, startGW, toGW);
  const tA = bp.teams.find(t => t.id === clubCompA);
  const tB = bp.teams.find(t => t.id === clubCompB);

  let sumA = 0, sumB = 0, rotationEasyGWs = 0;
  let goalsA = 0, goalsB = 0, csA = 0, csB = 0, rotatedBestCsSum = 0;
  const rows = [];
  for (let g = startGW; g <= toGW; g++) {
    const fA = mapA[g] || [];
    const fB = mapB[g] || [];
    const pA = FplData.predictTeamGWList(poisson, clubCompA, fA);
    const pB = FplData.predictTeamGWList(poisson, clubCompB, fB);
    const dA = fA.length ? Math.round(fA.reduce((s, x) => s + x.difficulty, 0) / fA.length) : 5;
    const dB = fB.length ? Math.round(fB.reduce((s, x) => s + x.difficulty, 0) / fB.length) : 5;
    sumA += dA;
    sumB += dB;
    goalsA += pA.projGoals;
    goalsB += pB.projGoals;
    csA += pA.xCS;
    csB += pB.xCS;
    rotatedBestCsSum += Math.max(pA.xCS, pB.xCS);
    if (Math.min(dA, dB) <= 2 || Math.max(pA.csPct, pB.csPct) >= 35) rotationEasyGWs++;
    rows.push({ gw: g, fA, fB, dA, dB, pA, pB });
  }
  const avgA = (sumA / rows.length).toFixed(2);
  const avgB = (sumB / rows.length).toFixed(2);

  area.innerHTML = `
    <section>
      <div class="section-title">
        Two-Club Fixture, CS% &amp; Goals Comparator (GW${startGW}–GW${toGW})
        <span class="hint-inline">
          <select onchange="clubCompSpan=Number(this.value);renderFixtureExplorer()" style="padding:4px 8px;font-size:0.78rem">
            <option value="3" ${clubCompSpan === 3 ? 'selected' : ''}>Next 3 GWs</option>
            <option value="5" ${clubCompSpan === 5 ? 'selected' : ''}>Next 5 GWs</option>
            <option value="8" ${clubCompSpan === 8 ? 'selected' : ''}>Next 8 GWs</option>
          </select>
        </span>
      </div>

      <div class="field-row" style="max-width:620px;margin-bottom:16px">
        <div>
          <label style="font-size:0.72rem;color:var(--muted);font-weight:700">Club A</label>
          <select onchange="clubCompA=Number(this.value);renderFixtureExplorer()">
            ${teams.map(t => `<option value="${t.id}" ${t.id === clubCompA ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label style="font-size:0.72rem;color:var(--muted);font-weight:700">Club B</label>
          <select onchange="clubCompB=Number(this.value);renderFixtureExplorer()">
            ${teams.map(t => `<option value="${t.id}" ${t.id === clubCompB ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="stats-grid" style="margin-bottom:16px">
        <div class="stat-card cyan">
          <div class="label">${escapeHtml(tA?.name)} Projections</div>
          <div class="value">${goalsA.toFixed(2)} G</div>
          <div class="sub">🛡️ ${csA.toFixed(2)} xCS · Avg FDR ${avgA}</div>
        </div>
        <div class="stat-card mint">
          <div class="label">${escapeHtml(tB?.name)} Projections</div>
          <div class="value">${goalsB.toFixed(2)} G</div>
          <div class="sub">🛡️ ${csB.toFixed(2)} xCS · Avg FDR ${avgB}</div>
        </div>
        <div class="stat-card gold">
          <div class="label">Rotating GK/DEF Pair xCS</div>
          <div class="value">${rotatedBestCsSum.toFixed(2)} xCS</div>
          <div class="sub">Starting higher CS% club each GW (${rotationEasyGWs}/${rows.length} strong GWs)</div>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>GW</th>
              <th>${escapeHtml(tA?.name)} (Goals &amp; CS%)</th>
              <th>${escapeHtml(tB?.name)} (Goals &amp; CS%)</th>
              <th>Best Defensive Start</th>
              <th>Best Attacking Start</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td><strong>GW${r.gw}</strong></td>
                <td>
                  ${r.fA.length
                    ? `<span class="fdr-combo-cell fdr-cell" data-diff="${r.dA}">
                         <span>${escapeHtml(r.fA.map(x => (x.isHome ? 'vs ' : '@ ') + x.oppShort).join(' + '))}</span>
                         <span class="fdr-combo-sub">⚽ ${r.pA.projGoals.toFixed(2)}G · 🛡️ ${r.pA.csPct}%</span>
                       </span>`
                    : '<span class="fdr-cell blank">BLANK</span>'}
                </td>
                <td>
                  ${r.fB.length
                    ? `<span class="fdr-combo-cell fdr-cell" data-diff="${r.dB}">
                         <span>${escapeHtml(r.fB.map(x => (x.isHome ? 'vs ' : '@ ') + x.oppShort).join(' + '))}</span>
                         <span class="fdr-combo-sub">⚽ ${r.pB.projGoals.toFixed(2)}G · 🛡️ ${r.pB.csPct}%</span>
                       </span>`
                    : '<span class="fdr-cell blank">BLANK</span>'}
                </td>
                <td>
                  ${r.pA.csPct >= r.pB.csPct
                    ? `<span class="badge mint">🛡️ ${escapeHtml(tA?.short_name)} (${r.pA.csPct}% CS)</span>`
                    : `<span class="badge mint">🛡️ ${escapeHtml(tB?.short_name)} (${r.pB.csPct}% CS)</span>`}
                </td>
                <td>
                  ${r.pA.projGoals >= r.pB.projGoals
                    ? `<span class="badge cyan">⚽ ${escapeHtml(tA?.short_name)} (${r.pA.projGoals.toFixed(2)}G)</span>`
                    : `<span class="badge cyan">⚽ ${escapeHtml(tB?.short_name)} (${r.pB.projGoals.toFixed(2)}G)</span>`}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderMatchweekSchedule(area) {
  const gw = selectedMatchweekGW || state.nextGW || state.currentGW || 1;
  selectedMatchweekGW = gw;
  const poisson = FplData.buildPoissonTeamModel(state.bootstrap, state.allFixtures);
  const teamMap = FplData.getTeamMap(state.bootstrap);
  const myTeamIds = new Set((state.players || []).map(p => p.teamId));
  const matches = (state.allFixtures || [])
    .filter(f => f.event === gw)
    .sort((a, b) => new Date(a.kickoff_time || 0) - new Date(b.kickoff_time || 0));

  const gwOpts = [];
  for (let g = 1; g <= 38; g++) {
    gwOpts.push(`<option value="${g}" ${g === gw ? 'selected' : ''}>Gameweek ${g}${g === state.currentGW ? ' (Current)' : g === state.nextGW ? ' (Next)' : ''}</option>`);
  }

  area.innerHTML = `
    <section>
      <div class="section-title">
        Matchweek Schedule &amp; Match Predictions — GW${gw}
        <span class="hint-inline">
          <button class="btn small" onclick="selectedMatchweekGW=Math.max(1,${gw}-1);renderFixtureExplorer()">← Prev</button>
          <select onchange="selectedMatchweekGW=Number(this.value);renderFixtureExplorer()" style="padding:4px 8px;font-size:0.8rem">${gwOpts.join('')}</select>
          <button class="btn small" onclick="selectedMatchweekGW=Math.min(38,${gw}+1);renderFixtureExplorer()">Next →</button>
        </span>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${matches.map(f => {
          const h = teamMap[f.team_h] || { name: '?', short: '?', badge: '' };
          const a = teamMap[f.team_a] || { name: '?', short: '?', badge: '' };
          const pred = FplData.predictMatchOutcome(poisson, f.team_h, f.team_a);
          const hasMine = myTeamIds.has(f.team_h) || myTeamIds.has(f.team_a);
          const ko = f.kickoff_time ? new Date(f.kickoff_time).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'TBC';
          const isDone = (f.started || f.finished) && f.team_h_score !== null;
          const centerScore = isDone
            ? `<div style="font-size:1rem;font-weight:900">${f.team_h_score} – ${f.team_a_score}</div><div style="font-size:0.65rem;color:var(--muted)">Proj: ${pred.lambdaH.toFixed(1)}–${pred.lambdaA.toFixed(1)}</div>`
            : `<div style="font-size:0.86rem;font-weight:800;color:var(--cyan)">${pred.lambdaH.toFixed(2)} – ${pred.lambdaA.toFixed(2)}</div><div style="font-size:0.64rem;color:var(--muted)">Proj. Goals</div>`;
          return `
            <div style="display:grid;grid-template-columns:130px 1fr auto 1fr 86px;gap:12px;align-items:center;padding:11px 14px;background:${hasMine ? 'var(--cyan-soft)' : 'var(--bg-subtle)'};border:1px solid ${hasMine ? 'var(--border-accent)' : 'var(--border)'};border-radius:9px;font-size:0.85rem">
              <span style="font-size:0.74rem;color:var(--muted)">${escapeHtml(ko)}</span>
              <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px">
                <div style="text-align:right">
                  <div style="font-weight:700">${escapeHtml(h.name)}</div>
                  <div style="font-size:0.7rem;color:var(--mint)">🛡️ ${pred.csPctH}% CS · 2+G: ${pred.twoPlusPctH}%</div>
                </div>
                <img src="${h.badge}" style="width:24px;height:24px" alt="" onerror="this.style.display='none'">
              </div>
              <div style="padding:5px 12px;background:var(--bg-card);border:1px solid var(--border);border-radius:7px;min-width:94px;text-align:center">${centerScore}</div>
              <div style="display:flex;align-items:center;gap:8px">
                <img src="${a.badge}" style="width:24px;height:24px" alt="" onerror="this.style.display='none'">
                <div>
                  <div style="font-weight:700">${escapeHtml(a.name)}</div>
                  <div style="font-size:0.7rem;color:var(--mint)">🛡️ ${pred.csPctA}% CS · 2+G: ${pred.twoPlusPctA}%</div>
                </div>
              </div>
              <div style="display:flex;gap:4px;justify-content:flex-end">
                <span class="fdr-cell" data-diff="${f.team_h_difficulty}" style="min-width:26px;padding:3px 6px">${f.team_h_difficulty}</span>
                <span class="fdr-cell" data-diff="${f.team_a_difficulty}" style="min-width:26px;padding:3px 6px">${f.team_a_difficulty}</span>
              </div>
            </div>
          `;
        }).join('') || '<div class="empty">No matches scheduled for this gameweek.</div>'}
      </div>
    </section>
  `;
}
