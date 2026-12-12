/* ==========================================================================
   FPL COMMAND CENTER 2.0 — js/planner.js
   Multi-Gameweek Season Simulator, Advanced Transfer Builder, Strategy
   Scenario Comparison, Interactive Drag-and-Drop Pitch & Chip Calendar
   ========================================================================== */

let plannerSubTab = 'workspace';
let selectedPlannerGW = null;
let plannerSwapSourceFplId = null;
let dragSourceFplId = null;
let expandedTimelineGWs = {};

/* Transfer Builder Modal State */
let tbState = {
  gw: null,
  editTransferId: null,
  outFplId: null,
  inFplId: null,
  search: '',
  club: '',
  maxPrice: 99,
  affordableOnly: false,
  diffOnly: false,
  sortBy: 'form',
};

const PlannerEngine = (() => {

  function getActiveScenario() {
    if (!state) return null;
    if (!Array.isArray(state.scenarios) || !state.scenarios.length) {
      const def = createDefaultScenario('Main Season Plan', 'blank');
      state.scenarios = [def];
      state.activeScenarioId = def.id;
    }
    return state.scenarios.find(s => s.id === state.activeScenarioId) || state.scenarios[0];
  }

  function ensureGWPlanSlot(scenario, gw) {
    if (!scenario.gwPlans) scenario.gwPlans = {};
    if (!scenario.gwPlans[gw]) {
      scenario.gwPlans[gw] = {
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
    if (!Array.isArray(scenario.gwPlans[gw].transfers)) {
      scenario.gwPlans[gw].transfers = [];
    }
    return scenario.gwPlans[gw];
  }

  function getPlannerStartGW() {
    if (!state) return 1;
    if (state.nextGW && state.nextGW <= 38) return state.nextGW;
    if (state.currentGW) return Math.min(38, state.currentGW + 1);
    return 1;
  }

  /* Core Consecutive Multi-GW State Machine */
  function simulateScenario(scenario) {
    if (!state || !state.bootstrap || !Array.isArray(state.players) || !state.players.length) {
      return { startGW: 1, snapshots: {}, chipConflicts: [] };
    }

    const bp = state.bootstrap;
    const elMap = FplData.getElementMap(bp);
    const startGW = getPlannerStartGW();
    const maxExtra = typeof bp.game_settings?.max_extra_free_transfers === 'number'
      ? bp.game_settings.max_extra_free_transfers
      : 4;
    const maxFT = 1 + maxExtra;

    // Start from Permanent Squad (handles Free Hit reversion automatically)
    let rollingSquad = state.players.map(p => ({ ...p }));
    let rollingBank = typeof state.bankManualOverride === 'number' && !isNaN(state.bankManualOverride)
      ? Number(state.bankManualOverride)
      : Number(state.bank || 0);
    let rollingFT = typeof state.ftManualOverride === 'number' && !isNaN(state.ftManualOverride)
      ? Math.max(1, Math.min(maxFT, Math.round(state.ftManualOverride)))
      : Math.max(1, Math.min(maxFT, Number(state.freeTransfers || 1)));

    // Initial Starting XI & Bench from permanent squad
    let rollingStarters = rollingSquad.filter(p => !p.bench).map(p => p.fplId);
    let rollingBench = rollingSquad.filter(p => p.bench).map(p => p.fplId);
    if (rollingStarters.length !== 11 || rollingBench.length !== 4) {
      const auto = buildValidDefaultLineup(rollingSquad);
      rollingStarters = auto.starters;
      rollingBench = auto.bench;
    }
    let rollingCap = rollingSquad.find(p => p.captain && rollingStarters.includes(p.fplId))?.fplId || rollingStarters[0];
    let rollingVice = rollingSquad.find(p => p.vice && rollingStarters.includes(p.fplId) && p.fplId !== rollingCap)?.fplId || rollingStarters[1];

    // Check season chip windows & conflicts
    const chipWindows = FplData.getSeasonChipWindows(bp, state.usedChipsHistory, startGW);
    const chipConflicts = [];
    const consumedWindowSlots = new Set();

    const snapshots = {};

    for (let gw = startGW; gw <= 38; gw++) {
      const gwp = scenario?.gwPlans?.[gw] || null;
      const chipCode = gwp?.chip || ''; // '', 'WC', 'FH', 'BB', 'TC'
      const chipApiName = CHIP_SHORT_TO_API[chipCode] || null;

      // Validate chip availability against active season windows
      let chipError = null;
      if (chipApiName) {
        const matchingSlot = chipWindows.find(
          w => w.apiName === chipApiName &&
               w.status === 'available' &&
               gw >= w.startGW && gw <= w.stopGW &&
               !consumedWindowSlots.has(w.slotId)
        );
        if (!matchingSlot) {
          const alreadyUsedOfficial = chipWindows.find(
            w => w.apiName === chipApiName && gw >= w.startGW && gw <= w.stopGW && w.status === 'used'
          );
          if (alreadyUsedOfficial) {
            chipError = `${CHIP_NAME_SHORT[chipCode]} for this half-season window was already used in GW${alreadyUsedOfficial.usedInGW}.`;
          } else {
            chipError = `${CHIP_NAME_SHORT[chipCode]} is either already planned in this window or unavailable in GW${gw}.`;
          }
          chipConflicts.push({ gw, chip: chipCode, message: chipError });
        } else {
          consumedWindowSlots.add(matchingSlot.slotId);
        }
      }

      // Save pre-GW state for Free Hit reversion next GW
      const preFhSquad = rollingSquad.map(p => ({ ...p }));
      const preFhBank = rollingBank;
      const preFhStarters = [...rollingStarters];
      const preFhBench = [...rollingBench];
      const preFhCap = rollingCap;
      const preFhVice = rollingVice;

      const bankEntering = rollingBank;
      const ftEntering = rollingFT;
      const appliedTransfers = [];
      const transferErrors = [];

      // Apply planned transfers for this GW
      const rawTransfers = Array.isArray(gwp?.transfers) ? gwp.transfers : [];
      rawTransfers.forEach(tr => {
        let outPlayer = tr.outFplId
          ? rollingSquad.find(p => p.fplId === tr.outFplId)
          : rollingSquad.find(p => p.name.toLowerCase() === String(tr.outName || '').toLowerCase());

        let inEl = tr.inFplId
          ? elMap[tr.inFplId]
          : bp.elements.find(e => e.web_name.toLowerCase() === String(tr.inName || '').toLowerCase());

        if (!outPlayer || !inEl) {
          if (tr.outName || tr.inName) {
            transferErrors.push(`Unresolved transfer "${tr.outName || '?'} → ${tr.inName || '?'}" (player not in squad or database).`);
          }
          return;
        }

        // Hydrate back IDs if migrated from legacy name-only plan
        tr.outFplId = outPlayer.fplId;
        tr.outName = outPlayer.name;
        tr.inFplId = inEl.id;
        tr.inName = inEl.web_name;

        const outSellPrice = Number((outPlayer.sellingPrice ?? outPlayer.price ?? 0).toFixed(1));
        const inBuyPrice = Number((inEl.now_cost / 10).toFixed(1));
        tr.outPrice = outSellPrice;
        tr.inPrice = inBuyPrice;

        if (rollingSquad.some(p => p.fplId === inEl.id)) {
          transferErrors.push(`Cannot bring in ${inEl.web_name} — already in your squad.`);
          return;
        }

        const inPos = POS_MAP[inEl.element_type];
        if (inPos !== outPlayer.pos) {
          transferErrors.push(`Position mismatch: ${outPlayer.name} (${outPlayer.pos}) cannot be replaced by ${inEl.web_name} (${inPos}).`);
          return;
        }

        const hydratedIn = FplData.hydrateElementAsSquadPlayer(inEl, bp, inBuyPrice);
        hydratedIn.bench = outPlayer.bench;
        hydratedIn.order = outPlayer.order;

        // Replace in squad & inherit lineup slot
        const sqIdx = rollingSquad.findIndex(p => p.fplId === outPlayer.fplId);
        rollingSquad[sqIdx] = hydratedIn;

        const stIdx = rollingStarters.indexOf(outPlayer.fplId);
        if (stIdx !== -1) rollingStarters[stIdx] = hydratedIn.fplId;
        const bnIdx = rollingBench.indexOf(outPlayer.fplId);
        if (bnIdx !== -1) rollingBench[bnIdx] = hydratedIn.fplId;

        if (rollingCap === outPlayer.fplId) rollingCap = hydratedIn.fplId;
        if (rollingVice === outPlayer.fplId) rollingVice = hydratedIn.fplId;

        rollingBank = Number((rollingBank + outSellPrice - inBuyPrice).toFixed(1));
        appliedTransfers.push({
          id: tr.id,
          outPlayer,
          inPlayer: hydratedIn,
          outSellPrice,
          inBuyPrice,
          netCost: Number((inBuyPrice - outSellPrice).toFixed(1)),
        });
      });

      // Apply custom GW lineup overrides if saved and matching current 15 players
      const squadIdSet = new Set(rollingSquad.map(p => p.fplId));
      if (Array.isArray(gwp?.startersFplIds) && gwp.startersFplIds.length === 11 &&
          gwp.startersFplIds.every(id => squadIdSet.has(id))) {
        rollingStarters = [...gwp.startersFplIds];
        if (Array.isArray(gwp.benchFplIds) && gwp.benchFplIds.length === 4 &&
            gwp.benchFplIds.every(id => squadIdSet.has(id) && !rollingStarters.includes(id))) {
          rollingBench = [...gwp.benchFplIds];
        } else {
          rollingBench = rollingSquad.filter(p => !rollingStarters.includes(p.fplId)).map(p => p.fplId);
        }
      }

      // Normalize bench GK to index 0
      const benchObjsRaw = rollingBench.map(id => rollingSquad.find(p => p.fplId === id)).filter(Boolean);
      const bGkIdx = benchObjsRaw.findIndex(p => p.pos === 'GK');
      if (bGkIdx > 0) {
        const [gkP] = benchObjsRaw.splice(bGkIdx, 1);
        benchObjsRaw.unshift(gkP);
        rollingBench = benchObjsRaw.map(p => p.fplId);
      }

      // Captain & Vice-Captain resolution (prefer outfield starter on fallback)
      const pickBestOutfieldStarter = (excludeId = null) => {
        const candidates = rollingStarters
          .filter(id => id !== excludeId)
          .map(id => rollingSquad.find(p => p.fplId === id))
          .filter(Boolean)
          .sort((a, b) => ((a.pos === 'GK' ? 0 : 100) + a.form * 3 + a.totalPoints * 0.1) < ((b.pos === 'GK' ? 0 : 100) + b.form * 3 + b.totalPoints * 0.1) ? 1 : -1);
        return candidates[0]?.fplId || rollingStarters[0];
      };

      if (gwp?.captainFplId && rollingStarters.includes(gwp.captainFplId)) {
        rollingCap = gwp.captainFplId;
      } else if (gwp?.captainName) {
        const byName = rollingSquad.find(p => p.name.toLowerCase() === gwp.captainName.toLowerCase() && rollingStarters.includes(p.fplId));
        if (byName) rollingCap = byName.fplId;
      }
      if (!rollingStarters.includes(rollingCap)) rollingCap = pickBestOutfieldStarter(null);

      if (gwp?.viceFplId && rollingStarters.includes(gwp.viceFplId) && gwp.viceFplId !== rollingCap) {
        rollingVice = gwp.viceFplId;
      } else if (gwp?.viceName) {
        const byName = rollingSquad.find(p => p.name.toLowerCase() === gwp.viceName.toLowerCase() && rollingStarters.includes(p.fplId));
        if (byName && byName.fplId !== rollingCap) rollingVice = byName.fplId;
      }
      if (!rollingStarters.includes(rollingVice) || rollingVice === rollingCap) {
        rollingVice = pickBestOutfieldStarter(rollingCap);
      }

      // Free Transfers & Hit Math
      const transfersCount = appliedTransfers.length;
      let ftUsed = 0;
      let hitsCount = 0;
      let hitPoints = 0;
      let ftNextGW = 1;

      if (chipCode === 'WC' || chipCode === 'FH') {
        ftUsed = 0;
        hitsCount = 0;
        hitPoints = 0;
        ftNextGW = Math.max(1, Math.min(maxFT, ftEntering));
      } else {
        ftUsed = Math.min(ftEntering, transfersCount);
        hitsCount = Math.max(0, transfersCount - ftEntering);
        hitPoints = hitsCount * 4;
        const remainingFT = Math.max(0, ftEntering - transfersCount);
        ftNextGW = Math.min(maxFT, remainingFT + 1);
      }

      // Fixtures & Modelled Points for this GW
      const gwFixtures = (state.allFixtures || []).filter(f => f.event === gw);
      const teamMap = FplData.getTeamMap(bp);
      const teamFixturesMap = {};
      gwFixtures.forEach(f => {
        if (!teamFixturesMap[f.team_h]) teamFixturesMap[f.team_h] = [];
        if (!teamFixturesMap[f.team_a]) teamFixturesMap[f.team_a] = [];
        teamFixturesMap[f.team_h].push({
          gw, isHome: true, oppId: f.team_a, oppShort: teamMap[f.team_a]?.short || '?',
          difficulty: f.team_h_difficulty || 3,
        });
        teamFixturesMap[f.team_a].push({
          gw, isHome: false, oppId: f.team_h, oppShort: teamMap[f.team_h]?.short || '?',
          difficulty: f.team_a_difficulty || 3,
        });
      });

      const startersObjs = rollingStarters.map(id => rollingSquad.find(p => p.fplId === id)).filter(Boolean);
      const benchObjs = rollingBench.map(id => rollingSquad.find(p => p.fplId === id)).filter(Boolean);

      let startersEstPts = 0;
      let benchEstPts = 0;
      let fdrSum = 0;
      let fdrCount = 0;

      const playerProjections = {};
      rollingSquad.forEach(p => {
        const tFix = teamFixturesMap[p.teamId] || [];
        const est = FplData.estimatePlayerGWPoints(p, tFix);
        playerProjections[p.fplId] = { est, fixtures: tFix };
      });

      startersObjs.forEach(p => {
        const proj = playerProjections[p.fplId];
        startersEstPts += proj.est;
        if (proj.fixtures.length) {
          proj.fixtures.forEach(fx => { fdrSum += fx.difficulty; fdrCount++; });
        } else {
          fdrSum += 5; // Blank GW penalty in difficulty average
          fdrCount++;
        }
      });
      benchObjs.forEach(p => {
        benchEstPts += playerProjections[p.fplId]?.est || 0;
      });

      const capEst = playerProjections[rollingCap]?.est || 0;
      const capBonus = chipCode === 'TC' ? (capEst * 2) : capEst;
      const bbBonus = chipCode === 'BB' ? benchEstPts : 0;
      const netEstimatedPoints = Number((startersEstPts + capBonus + bbBonus - hitPoints).toFixed(1));
      const avgStarterFdr = fdrCount > 0 ? Number((fdrSum / fdrCount).toFixed(2)) : 3.0;

      // Validation
      const squadValCheck = FplData.validateSquadComposition(rollingSquad, bp, bp.game_settings?.squad_team_limit || 3);
      const lineupValCheck = FplData.validateLineup(startersObjs, benchObjs, rollingCap, rollingVice);
      const allErrors = [
        ...transferErrors,
        ...squadValCheck.errors,
        ...lineupValCheck.errors,
      ];
      if (rollingBank < -0.001) {
        allErrors.push(`Over budget by ${fmt(Math.abs(rollingBank))} (Bank: ${fmtSigned(rollingBank)}).`);
      }
      if (chipError) allErrors.push(chipError);

      const squadCurrentValue = Number(rollingSquad.reduce((s, p) => s + (p.currentPrice || p.price || 0), 0).toFixed(1));

      snapshots[gw] = {
        gw,
        squad: rollingSquad.map(p => ({ ...p })),
        starters: startersObjs,
        bench: benchObjs,
        starterIds: [...rollingStarters],
        benchIds: [...rollingBench],
        captainFplId: rollingCap,
        viceFplId: rollingVice,
        captainObj: rollingSquad.find(p => p.fplId === rollingCap) || null,
        viceObj: rollingSquad.find(p => p.fplId === rollingVice) || null,
        formation: lineupValCheck.formation,
        bankEntering,
        bankAfter: rollingBank,
        squadValue: squadCurrentValue,
        totalValue: Number((squadCurrentValue + Math.max(0, rollingBank)).toFixed(1)),
        ftEntering,
        ftUsed,
        ftNextGW,
        transfersCount,
        hitsCount,
        hitPoints,
        appliedTransfers,
        chip: chipCode,
        note: gwp?.note || '',
        playerProjections,
        avgStarterFdr,
        netEstimatedPoints,
        valid: allErrors.length === 0,
        errors: allErrors,
        warnings: squadValCheck.warnings,
      };

      // Advance to next GW (Revert squad if Free Hit was played in this GW!)
      if (chipCode === 'FH') {
        rollingSquad = preFhSquad;
        rollingBank = preFhBank;
        rollingStarters = preFhStarters;
        rollingBench = preFhBench;
        rollingCap = preFhCap;
        rollingVice = preFhVice;
      }
      rollingFT = ftNextGW;
    }

    return { startGW, snapshots, chipConflicts, chipWindows };
  }

  function buildValidDefaultLineup(squad15) {
    const byPos = { GK: [], DEF: [], MID: [], FWD: [] };
    squad15.forEach(p => { if (byPos[p.pos]) byPos[p.pos].push(p); });
    const starters = [
      ...byPos.GK.slice(0, 1),
      ...byPos.DEF.slice(0, 4),
      ...byPos.MID.slice(0, 4),
      ...byPos.FWD.slice(0, 2),
    ].map(p => p.fplId);
    const sSet = new Set(starters);
    const benchGK = byPos.GK.filter(p => !sSet.has(p.fplId)).map(p => p.fplId);
    const benchOut = squad15.filter(p => p.pos !== 'GK' && !sSet.has(p.fplId)).map(p => p.fplId);
    return { starters, bench: [...benchGK, ...benchOut] };
  }

  return {
    getActiveScenario,
    ensureGWPlanSlot,
    getPlannerStartGW,
    simulateScenario,
    buildValidDefaultLineup,
  };
})();

/* ==========================================================================
   PLANNER UI RENDERING & INTERACTIONS
   ========================================================================== */

function setPlannerSubTab(tab) {
  plannerSubTab = tab;
  document.querySelectorAll('[data-pl-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-pl-tab') === tab);
  });
  ['workspace', 'timeline', 'compare', 'chips'].forEach(k => {
    const el = document.getElementById('planner-sub-' + k);
    if (el) el.style.display = (k === tab) ? 'block' : 'none';
  });
  renderSeasonPlanner();
}

function renderSeasonPlanner() {
  if (!state) return;
  const wrapCheck = document.getElementById('view-planner');
  if (!wrapCheck) return;

  document.querySelectorAll('[data-pl-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-pl-tab') === plannerSubTab);
  });
  ['workspace', 'timeline', 'compare', 'chips'].forEach(k => {
    const el = document.getElementById('planner-sub-' + k);
    if (el) el.style.display = (k === plannerSubTab) ? 'block' : 'none';
  });

  const activeScenario = PlannerEngine.getActiveScenario();
  renderScenarioToolbar(activeScenario);

  if (!state.bootstrap || !state.players.length) {
    const emptyMsg = '<div class="empty"><span class="emoji">🗓️</span>Click <strong>Sync FPL Data</strong> to load your squad and activate the multi-gameweek planner.</div>';
    ['planner-visual-pitch', 'planner-gw-detail-panel', 'planner-timeline-cards', 'scenario-compare-container', 'chip-calendar-container'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = emptyMsg;
    });
    return;
  }

  const sim = PlannerEngine.simulateScenario(activeScenario);
  const startGW = sim.startGW;
  if (!selectedPlannerGW || selectedPlannerGW < startGW || selectedPlannerGW > 38) {
    selectedPlannerGW = startGW;
  }

  if (plannerSubTab === 'workspace') {
    renderPlannerRibbon(sim);
    renderPlannerWorkspaceGW(activeScenario, sim, selectedPlannerGW);
  } else if (plannerSubTab === 'timeline') {
    renderPlannerTimelineCards(activeScenario, sim);
  } else if (plannerSubTab === 'compare') {
    renderScenarioComparison();
  } else if (plannerSubTab === 'chips') {
    renderChipCalendar(activeScenario, sim);
  }
}

function renderScenarioToolbar(activeScenario) {
  const sel = document.getElementById('planner-scenario-select');
  const prefBadge = document.getElementById('planner-preferred-badge');
  const sharedBadge = document.getElementById('planner-shared-badge');
  const delBtn = document.getElementById('btn-delete-scenario');
  if (!sel || !activeScenario) return;

  sel.innerHTML = (state.scenarios || []).map(sc => `
    <option value="${escapeHtml(sc.id)}" ${sc.id === activeScenario.id ? 'selected' : ''}>
      ${sc.isPreferred ? '⭐ ' : ''}${escapeHtml(sc.name)}
    </option>
  `).join('');

  if (prefBadge) {
    prefBadge.innerHTML = activeScenario.isPreferred ? '<span class="badge mint">Preferred Plan</span>' : '';
  }
  if (sharedBadge) {
    sharedBadge.innerHTML = activeScenario.isShared
      ? `<button class="badge cyan" style="cursor:pointer" onclick="toggleScenarioShare()" title="Click to make private">🌐 Shared with Family</button>`
      : `<button class="badge" style="cursor:pointer" onclick="toggleScenarioShare()" title="Click to allow family cloud sharing">🔒 Private</button>`;
  }
  if (delBtn) {
    delBtn.disabled = (state.scenarios || []).length <= 1;
  }
}

function renderPlannerRibbon(sim) {
  const ribbon = document.getElementById('planner-gw-ribbon');
  if (!ribbon) return;
  const horizon = Number(state.plannerHorizon) || 8;
  const maxGW = Math.min(38, sim.startGW + Math.max(horizon, 10) - 1);

  let html = '';
  for (let gw = sim.startGW; gw <= 38; gw++) {
    const snap = sim.snapshots[gw];
    if (!snap) continue;
    // Always show up to maxGW, plus any later GW that has a planned transfer or chip
    if (gw > maxGW && !snap.transfersCount && !snap.chip && !snap.note && gw !== selectedPlannerGW) continue;

    const isSelected = gw === selectedPlannerGW;
    const trLabel = snap.transfersCount > 0
      ? `${snap.transfersCount} Tr${snap.hitPoints ? ` (-${snap.hitPoints})` : ''}`
      : `${snap.ftEntering} FT`;
    const chipPill = snap.chip ? `<span class="badge gold" style="font-size:0.62rem;padding:1px 5px">${CHIP_EMOJI_SHORT[snap.chip]} ${snap.chip}</span>` : '';
    const errDot = !snap.valid ? '<span style="color:var(--red);font-weight:900" title="Validation issue">⚠</span>' : '';

    html += `
      <button class="gw-ribbon-card ${isSelected ? 'active' : ''} ${snap.hitPoints > 0 ? 'has-hit' : ''} ${snap.chip ? 'has-chip' : ''}"
              onclick="selectPlannerGW(${gw})">
        <div class="gw-ribbon-top">
          <span>GW${gw} ${errDot}</span>
          ${chipPill}
        </div>
        <div class="gw-ribbon-meta">
          <span>${trLabel} · ${fmt(snap.bankAfter)}</span>
          <span style="color:var(--cyan)">© ${escapeHtml(snap.captainObj?.name || '—')}</span>
        </div>
      </button>
    `;
  }
  if (maxGW < 38) {
    html += `
      <button class="gw-ribbon-card" onclick="expandPlannerHorizonTo38()" style="display:flex;align-items:center;justify-content:center;color:var(--cyan);font-weight:700;font-size:0.78rem">
        + Show All to GW38
      </button>
    `;
  }
  ribbon.innerHTML = html;
}

function expandPlannerHorizonTo38() {
  state.plannerHorizon = 38;
  saveState();
  renderSeasonPlanner();
}

function selectPlannerGW(gw) {
  selectedPlannerGW = gw;
  plannerSwapSourceFplId = null;
  renderSeasonPlanner();
}

function renderPlannerWorkspaceGW(scenario, sim, gw) {
  const snap = sim.snapshots[gw];
  if (!snap) return;

  // Validation banner
  const valBanner = document.getElementById('planner-validation-banner');
  if (valBanner) {
    if (!snap.valid) {
      valBanner.innerHTML = `
        <div class="validation-box invalid">
          <strong>⚠️ GW${gw} Plan Needs Attention:</strong>
          <ul style="margin:6px 0 0 18px">${snap.errors.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
        </div>
      `;
    } else if (state.currentGwActiveChip === 'freehit' && gw === sim.startGW) {
      valBanner.innerHTML = `
        <div class="validation-box valid">
          <strong>✅ Free Hit Reversion Active:</strong> You played Free Hit in GW${state.currentGW}. Your GW${gw} planner automatically starts from your permanent GW${state.currentGW - 1} squad (${fmt(snap.bankEntering)} bank, ${snap.ftEntering} FT).
        </div>
      `;
    } else {
      valBanner.innerHTML = '';
    }
  }

  const pitchTitle = document.getElementById('planner-pitch-title');
  if (pitchTitle) {
    pitchTitle.innerHTML = `GW${gw} Squad · <span style="color:var(--cyan)">${snap.formation}</span>`;
  }
  const formSel = document.getElementById('planner-formation-select');
  if (formSel) formSel.value = snap.formation;

  renderPlannerInteractivePitch(snap);
  renderPlannerGWDetailPanel(scenario, snap, sim);
}

function renderPlannerInteractivePitch(snap) {
  const container = document.getElementById('planner-visual-pitch');
  if (!container) return;

  const gk = snap.starters.filter(p => p.pos === 'GK');
  const def = snap.starters.filter(p => p.pos === 'DEF');
  const mid = snap.starters.filter(p => p.pos === 'MID');
  const fwd = snap.starters.filter(p => p.pos === 'FWD');

  const renderCard = (p, isBench, benchSlotIdx) => {
    const isCap = p.fplId === snap.captainFplId;
    const isVice = p.fplId === snap.viceFplId;
    const proj = snap.playerProjections[p.fplId] || { est: 0, fixtures: [] };
    const fixList = proj.fixtures;
    const injury = p.status && p.status !== 'a';

    let fixLabel = 'BLANK';
    let fdrClass = 'fdr-5';
    if (fixList.length === 1) {
      const fx = fixList[0];
      fixLabel = `${fx.isHome ? 'v' : '@'} ${fx.oppShort}`;
      fdrClass = `fdr-${fx.difficulty}`;
    } else if (fixList.length > 1) {
      fixLabel = fixList.map(fx => `${fx.isHome ? 'v' : '@'}${fx.oppShort}`).join('+');
      const avgD = Math.round(fixList.reduce((s, x) => s + x.difficulty, 0) / fixList.length);
      fdrClass = `fdr-${avgD}`;
    }

    const isSelectedSwap = plannerSwapSourceFplId === p.fplId;
    let isValidSwapTarget = false;
    if (plannerSwapSourceFplId && plannerSwapSourceFplId !== p.fplId) {
      const check = FplData.canSwapLineupPlayers(snap.squad, snap.starterIds, snap.benchIds, plannerSwapSourceFplId, p.fplId);
      isValidSwapTarget = check.valid;
    }

    return `
      <div class="pitch-card ${isCap ? 'captain' : ''} ${isVice ? 'vice' : ''} ${injury ? 'injured' : ''} ${isSelectedSwap ? 'selected-swap' : ''} ${isValidSwapTarget ? 'drop-valid' : ''}"
           draggable="true"
           data-fpl-id="${p.fplId}"
           ondragstart="onPlannerDragStart(event, ${p.fplId})"
           ondragover="onPlannerDragOver(event, ${p.fplId})"
           ondrop="onPlannerDrop(event, ${p.fplId})"
           onclick="onPlannerCardClick(${p.fplId})">
        ${isCap ? `<div class="pitch-badge-c">${snap.chip === 'TC' ? '3×' : 'C'}</div>` : ''}
        ${!isCap && isVice ? '<div class="pitch-badge-v">V</div>' : ''}
        ${injury ? `<div class="pitch-badge-inj" title="${escapeHtml(p.news || 'Fitness doubt')}">!</div>` : ''}
        <div class="pitch-card-body">
          <div class="pitch-card-img-wrap">
            <img class="player-photo" src="${p.photo || FALLBACK_AVATAR_SVG}" alt="" onerror="this.onerror=null;this.src=FALLBACK_AVATAR_SVG;">
            ${p.badge ? `<img class="pitch-club-badge" src="${p.badge}" alt="" onerror="this.style.display='none'">` : ''}
            <span class="pitch-price-tag">£${(p.sellingPrice ?? p.price).toFixed(1)}</span>
          </div>
          <div class="pitch-name" title="${escapeHtml(p.fullName)}">${escapeHtml(p.name)}</div>
          <div class="pitch-pts ${fdrClass}" title="Upcoming GW${snap.gw} fixture · Model est: ${proj.est} pts">${escapeHtml(fixLabel)}</div>
        </div>
      </div>
    `;
  };

  const benchLabels = ['GK Sub', '1st Sub', '2nd Sub', '3rd Sub'];
  const swapHint = plannerSwapSourceFplId
    ? `<div class="validation-box warn" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center">
         <span>🔄 Select a highlighted player in glowing green to complete swap.</span>
         <button class="btn small" onclick="cancelPlannerSwap()">Cancel</button>
       </div>`
    : '';

  container.innerHTML = `
    ${swapHint}
    <div class="pitch-stadium-wrap">
      <div class="pitch-header-bar">
        <div class="pitch-header-left">
          <span class="pitch-badge-formation">⚡ ${snap.formation}</span>
          <span style="font-size:0.76rem;color:var(--muted)">Avg XI FDR: <strong>${snap.avgStarterFdr}</strong></span>
        </div>
        <div class="pitch-header-right">
          <button class="btn small" onclick="togglePitch3D()">${pitch3D ? '🏟️ 3D Turf' : '📋 2D Board'}</button>
        </div>
      </div>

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
          <span>Substitutes Bench (Ordered Priority)</span>
          <span>${snap.chip === 'BB' ? '🎲 BENCH BOOST ACTIVE' : 'Drag subs to reorder'}</span>
        </div>
        <div class="pitch-bench-row">
          ${snap.bench.map((p, idx) => `
            <div class="pitch-bench-slot">
              <span class="pitch-bench-tag">${benchLabels[idx] || ('Sub ' + idx)}</span>
              ${renderCard(p, true, idx)}
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderPlannerGWDetailPanel(scenario, snap, sim) {
  const panel = document.getElementById('planner-gw-detail-panel');
  if (!panel) return;
  const gw = snap.gw;

  const transfersHtml = snap.appliedTransfers.length > 0
    ? `<div class="transfer-list-card">
        ${snap.appliedTransfers.map(tr => `
          <div class="planned-transfer-row">
            <div class="pt-player out">
              <div>
                <div class="pt-name">⬆ ${escapeHtml(tr.outPlayer.name)}</div>
                <div class="pt-sub">${escapeHtml(tr.outPlayer.team)} · Sell ${fmt(tr.outSellPrice)}</div>
              </div>
            </div>
            <div style="color:var(--muted);font-weight:700">→</div>
            <div class="pt-player in">
              <div>
                <div class="pt-name">⬇ ${escapeHtml(tr.inPlayer.name)}</div>
                <div class="pt-sub">${escapeHtml(tr.inPlayer.team)} · Buy ${fmt(tr.inBuyPrice)}</div>
              </div>
            </div>
            <div style="display:flex;gap:4px">
              <button class="btn small danger" onclick="removePlannedTransfer(${gw}, '${tr.id}')" title="Remove transfer">✕</button>
            </div>
          </div>
        `).join('')}
      </div>`
    : `<div style="padding:14px;background:var(--bg-subtle);border:1px dashed var(--border-strong);border-radius:9px;font-size:0.82rem;color:var(--muted);margin-bottom:14px;text-align:center">
         No transfers planned in GW${gw} — rolling <strong>${snap.ftEntering} FT → ${snap.ftNextGW} FT</strong> into GW${Math.min(38, gw + 1)}.
       </div>`;

  // Starter options for Captain & Vice dropdowns
  const capOptions = snap.starters.map(p =>
    `<option value="${p.fplId}" ${p.fplId === snap.captainFplId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.team)})</option>`
  ).join('');
  const viceOptions = snap.starters.map(p =>
    `<option value="${p.fplId}" ${p.fplId === snap.viceFplId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.team)})</option>`
  ).join('');

  panel.innerHTML = `
    <div class="section-title">
      GW${gw} Command Panel
      <span class="hint-inline">
        <button class="btn small primary" onclick="openTransferBuilderModal(${gw})">＋ Plan Transfer</button>
      </span>
    </div>

    <div class="planner-kpi-strip">
      <div class="planner-kpi">
        <div class="lbl">Bank After</div>
        <div class="val" style="color:${snap.bankAfter < 0 ? 'var(--red)' : 'var(--mint)'}">${fmt(snap.bankAfter)}</div>
      </div>
      <div class="planner-kpi">
        <div class="lbl">Free Transfers</div>
        <div class="val">${snap.ftEntering} <span style="font-size:0.75rem;color:var(--muted)">→ ${snap.ftNextGW}</span></div>
      </div>
      <div class="planner-kpi">
        <div class="lbl">Points Hit</div>
        <div class="val" style="color:${snap.hitPoints > 0 ? 'var(--red)' : 'var(--text)'}">${snap.hitPoints > 0 ? '-' + snap.hitPoints : '0'}</div>
      </div>
      <div class="planner-kpi">
        <div class="lbl">Squad Value</div>
        <div class="val">${fmt(snap.squadValue)}</div>
      </div>
      <div class="planner-kpi" title="Heuristic statistical projection based on official Form, PPG, xGI/90, minutes & FDR — not an official FPL stat">
        <div class="lbl">Model Est.*</div>
        <div class="val" style="color:var(--cyan)">${snap.netEstimatedPoints}</div>
      </div>
    </div>

    <div style="font-size:0.78rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
      <span>Planned Transfers (${snap.transfersCount})</span>
      ${snap.transfersCount > 0 ? `<button class="btn small ghost" style="padding:2px 8px;min-height:24px;color:var(--red)" onclick="clearGWTransfers(${gw})">Clear GW Transfers</button>` : ''}
    </div>
    ${transfersHtml}

    <div class="field-row">
      <div class="field">
        <label>👑 Captain (2×)</label>
        <select onchange="setPlannerCaptain(${gw}, Number(this.value))">${capOptions}</select>
      </div>
      <div class="field">
        <label>🎗️ Vice-Captain</label>
        <select onchange="setPlannerVice(${gw}, Number(this.value))">${viceOptions}</select>
      </div>
    </div>

    <div class="field">
      <label>🃏 Active Chip for GW${gw}</label>
      <select onchange="setPlannerChip(${gw}, this.value)">
        <option value="" ${!snap.chip ? 'selected' : ''}>No Chip</option>
        <option value="WC" ${snap.chip === 'WC' ? 'selected' : ''}>🃏 Wildcard (Unlimited free permanent transfers)</option>
        <option value="FH" ${snap.chip === 'FH' ? 'selected' : ''}>🏠 Free Hit (1-GW squad, reverts in GW${Math.min(38, gw + 1)})</option>
        <option value="BB" ${snap.chip === 'BB' ? 'selected' : ''}>🎲 Bench Boost (All 15 players score)</option>
        <option value="TC" ${snap.chip === 'TC' ? 'selected' : ''}>⚡ Triple Captain (Captain scores 3×)</option>
      </select>
    </div>

    <div class="field">
      <label>📝 Personal Tactical Notes for GW${gw}</label>
      <textarea rows="2" placeholder="Fixture swing reminders, injury watch, benching dilemmas..."
                onchange="setPlannerNote(${gw}, this.value)">${escapeHtml(snap.note || '')}</textarea>
    </div>

    <div style="border-top:1px solid var(--border);padding-top:12px;margin-top:8px">
      <div style="font-size:0.76rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:8px">
        Key GW${gw} Squad Fixture Highlights
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${snap.starters.map(p => {
          const fxList = snap.playerProjections[p.fplId]?.fixtures || [];
          if (!fxList.length) return `<span class="badge red">${escapeHtml(p.name)}: BLANK</span>`;
          const f = fxList[0];
          const cls = f.difficulty <= 2 ? 'mint' : f.difficulty >= 4 ? 'red' : '';
          return `<span class="badge ${cls}">${escapeHtml(p.name)} (${fxList.map(x => (x.isHome ? 'v' : '@') + x.oppShort).join(',')})</span>`;
        }).join('')}
      </div>
      <div style="font-size:0.7rem;color:var(--muted);margin-top:10px">
        *Model Est. is a statistical projection (Form + PPG + xGI/90 + FDR), separate from official FPL totals.
      </div>
    </div>
  `;
}

/* ---------- Drag & Drop + Click-to-Swap Handlers on Planner Pitch ---------- */
function onPlannerDragStart(ev, fplId) {
  dragSourceFplId = fplId;
  ev.dataTransfer.effectAllowed = 'move';
  ev.dataTransfer.setData('text/plain', String(fplId));
  ev.currentTarget.classList.add('dragging');
}
function onPlannerDragOver(ev, targetFplId) {
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'move';
}
function onPlannerDrop(ev, targetFplId) {
  ev.preventDefault();
  const srcId = dragSourceFplId || Number(ev.dataTransfer.getData('text/plain'));
  dragSourceFplId = null;
  if (!srcId || srcId === targetFplId) return;
  executePlannerSwap(selectedPlannerGW, srcId, targetFplId);
}

function onPlannerCardClick(fplId) {
  if (plannerSwapSourceFplId) {
    if (plannerSwapSourceFplId === fplId) {
      plannerSwapSourceFplId = null;
      renderSeasonPlanner();
      return;
    }
    executePlannerSwap(selectedPlannerGW, plannerSwapSourceFplId, fplId);
    plannerSwapSourceFplId = null;
    return;
  }
  openPlannerPlayerQuickModal(selectedPlannerGW, fplId);
}

function cancelPlannerSwap() {
  plannerSwapSourceFplId = null;
  renderSeasonPlanner();
}

function executePlannerSwap(gw, fplIdA, fplIdB) {
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[gw];
  if (!snap) return;

  const res = FplData.canSwapLineupPlayers(snap.squad, snap.starterIds, snap.benchIds, fplIdA, fplIdB);
  if (!res.valid) {
    toast(res.reason || 'Invalid lineup swap', true);
    return;
  }

  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.startersFplIds = res.starters;
  slot.benchFplIds = res.bench;
  // Reassign captain if moved to bench
  if (!res.starters.includes(snap.captainFplId)) {
    slot.captainFplId = res.starters[0];
  } else {
    slot.captainFplId = snap.captainFplId;
  }
  if (!res.starters.includes(snap.viceFplId) || slot.captainFplId === snap.viceFplId) {
    slot.viceFplId = res.starters.find(id => id !== slot.captainFplId) || res.starters[0];
  } else {
    slot.viceFplId = snap.viceFplId;
  }
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  toast(res.formation ? `Lineup updated (${res.formation})` : 'Bench order updated');
}

function openPlannerPlayerQuickModal(gw, fplId) {
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[gw];
  const p = snap?.squad?.find(x => x.fplId === fplId);
  if (!p) return;

  const inStart = snap.starterIds.includes(fplId);
  const isCap = snap.captainFplId === fplId;
  const isVice = snap.viceFplId === fplId;
  const proj = snap.playerProjections[fplId] || { est: 0, fixtures: [] };

  const title = document.getElementById('action-modal-title');
  const content = document.getElementById('action-modal-content');
  title.textContent = `${p.name} · GW${gw} Actions`;

  content.innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;padding:12px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:10px;margin-bottom:14px">
      ${p.photo ? `<img src="${p.photo}" style="width:52px;height:56px;object-fit:cover;object-position:top;border-radius:8px" onerror="this.style.display='none'">` : ''}
      <div>
        <div style="font-weight:800;font-size:1.05rem">${escapeHtml(p.fullName)} <span class="pos-badge" data-pos="${p.pos}">${p.pos}</span></div>
        <div style="font-size:0.8rem;color:var(--muted);margin-top:3px">
          ${escapeHtml(p.teamName)} · Now ${fmt(p.currentPrice)} · Sell <strong>${fmt(p.sellingPrice)}</strong> (Bought ${fmt(p.purchasePrice)})
        </div>
        <div style="font-size:0.76rem;color:var(--cyan);margin-top:3px">
          Form ${p.form.toFixed(1)} · ${p.totalPoints} pts · GW${gw} Model Est: ${proj.est} pts
        </div>
      </div>
    </div>
    <div class="action-list">
      ${inStart && !isCap ? `<button class="action-btn" onclick="setPlannerCaptain(${gw}, ${p.fplId});closeModal('action-modal')"><span>👑</span><div>Make GW${gw} Captain<span class="action-sub">2× points multiplier in GW${gw}</span></div></button>` : ''}
      ${inStart && !isVice && !isCap ? `<button class="action-btn" onclick="setPlannerVice(${gw}, ${p.fplId});closeModal('action-modal')"><span>🎗️</span><div>Make GW${gw} Vice-Captain<span class="action-sub">Backup captaincy for GW${gw}</span></div></button>` : ''}
      <button class="action-btn" onclick="startInteractiveSwapFromModal(${p.fplId})">
        <span>🔄</span>
        <div>Swap Position / Substitute<span class="action-sub">${inStart ? 'Swap with a substitute on the bench' : 'Swap into Starting XI or reorder bench'}</span></div>
      </button>
      <button class="action-btn" onclick="closeModal('action-modal');openTransferBuilderModal(${gw}, ${p.fplId})">
        <span>💸</span>
        <div>Transfer Out in GW${gw}<span class="action-sub">Sell for ${fmt(p.sellingPrice)} and pick a replacement</span></div>
      </button>
      <button class="action-btn" onclick="closeModal('action-modal');openPlayerProfileByFplId(${p.fplId})">
        <span>📊</span>
        <div>Full Player Intelligence Profile<span class="action-sub">GW history, xG/xA/xGI, price log & upcoming fixtures</span></div>
      </button>
    </div>
  `;
  document.getElementById('action-modal').classList.add('active');
}

function startInteractiveSwapFromModal(fplId) {
  closeModal('action-modal');
  plannerSwapSourceFplId = fplId;
  renderSeasonPlanner();
}

function applyPlannerFormation(formationStr) {
  if (!formationStr) return;
  const parts = formationStr.split('-').map(Number);
  if (parts.length !== 3) return;
  const [dCount, mCount, fCount] = parts;

  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[selectedPlannerGW];
  if (!snap) return;

  const currentStarterSet = new Set(snap.starterIds);
  const keepPriority = p => {
    const capBoost = p.fplId === snap.captainFplId ? 500 : p.fplId === snap.viceFplId ? 250 : 0;
    const starterBoost = currentStarterSet.has(p.fplId) ? 40 : 0;
    const est = snap.playerProjections[p.fplId]?.est || 0;
    return capBoost + starterBoost + est + (p.totalPoints || 0) * 0.05;
  };
  const rankFn = (a, b) => keepPriority(b) - keepPriority(a);

  const gks = snap.squad.filter(p => p.pos === 'GK').sort(rankFn);
  const defs = snap.squad.filter(p => p.pos === 'DEF').sort(rankFn);
  const mids = snap.squad.filter(p => p.pos === 'MID').sort(rankFn);
  const fwds = snap.squad.filter(p => p.pos === 'FWD').sort(rankFn);

  if (defs.length < dCount || mids.length < mCount || fwds.length < fCount || gks.length < 1) {
    toast('Squad lacks players for ' + formationStr, true);
    return;
  }

  const starters = [
    gks[0].fplId,
    ...defs.slice(0, dCount).map(p => p.fplId),
    ...mids.slice(0, mCount).map(p => p.fplId),
    ...fwds.slice(0, fCount).map(p => p.fplId),
  ];
  const sSet = new Set(starters);
  const benchOut = snap.squad
    .filter(p => p.pos !== 'GK' && !sSet.has(p.fplId))
    .sort((a, b) => (snap.playerProjections[b.fplId]?.est || 0) - (snap.playerProjections[a.fplId]?.est || 0))
    .map(p => p.fplId);
  const bench = [gks[1].fplId, ...benchOut];

  const bestOutfieldCap = (excludeId = null) => {
    const list = starters
      .filter(id => id !== excludeId)
      .map(id => snap.squad.find(p => p.fplId === id))
      .filter(Boolean)
      .sort((a, b) => ((b.pos === 'GK' ? 0 : 100) + (snap.playerProjections[b.fplId]?.est || 0) + b.totalPoints * 0.05) - ((a.pos === 'GK' ? 0 : 100) + (snap.playerProjections[a.fplId]?.est || 0) + a.totalPoints * 0.05));
    return list[0]?.fplId || starters[0];
  };

  const slot = PlannerEngine.ensureGWPlanSlot(sc, selectedPlannerGW);
  slot.startersFplIds = starters;
  slot.benchFplIds = bench;
  slot.captainFplId = starters.includes(snap.captainFplId) ? snap.captainFplId : bestOutfieldCap(null);
  slot.viceFplId = (starters.includes(snap.viceFplId) && snap.viceFplId !== slot.captainFplId)
    ? snap.viceFplId
    : bestOutfieldCap(slot.captainFplId);
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  toast(`Formation changed to ${formationStr}`);
}

function autoOptimizePlannerGW() {
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[selectedPlannerGW];
  if (!snap) return;

  const rankFn = (a, b) => (snap.playerProjections[b.fplId]?.est || 0) - (snap.playerProjections[a.fplId]?.est || 0);
  const byPos = {
    GK: snap.squad.filter(p => p.pos === 'GK').sort(rankFn),
    DEF: snap.squad.filter(p => p.pos === 'DEF').sort(rankFn),
    MID: snap.squad.filter(p => p.pos === 'MID').sort(rankFn),
    FWD: snap.squad.filter(p => p.pos === 'FWD').sort(rankFn),
  };

  let bestXI = null;
  let bestScore = -Infinity;
  let bestForm = '3-4-3';

  VALID_FORMATIONS.forEach(([d, m, f]) => {
    const xi = [byPos.GK[0], ...byPos.DEF.slice(0, d), ...byPos.MID.slice(0, m), ...byPos.FWD.slice(0, f)].filter(Boolean);
    if (xi.length !== 11) return;
    const score = xi.reduce((s, p) => s + (snap.playerProjections[p.fplId]?.est || 0), 0);
    if (score > bestScore) {
      bestScore = score;
      bestXI = xi;
      bestForm = `${d}-${m}-${f}`;
    }
  });

  if (!bestXI) return;
  const starterIds = bestXI.map(p => p.fplId);
  const sSet = new Set(starterIds);
  const benchOut = snap.squad.filter(p => p.pos !== 'GK' && !sSet.has(p.fplId)).sort(rankFn).map(p => p.fplId);
  const benchIds = [byPos.GK[1].fplId, ...benchOut];
  const sortedStarters = [...bestXI].sort(rankFn);

  const slot = PlannerEngine.ensureGWPlanSlot(sc, selectedPlannerGW);
  slot.startersFplIds = starterIds;
  slot.benchFplIds = benchIds;
  slot.captainFplId = sortedStarters[0].fplId;
  slot.captainName = sortedStarters[0].name;
  slot.viceFplId = sortedStarters[1].fplId;
  slot.viceName = sortedStarters[1].name;
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  toast(`⚡ Optimized GW${selectedPlannerGW}: ${bestForm} · © ${sortedStarters[0].name}`);
}

function setPlannerCaptain(gw, fplId) {
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[gw];
  if (!snap) return;
  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.captainFplId = fplId;
  const p = snap.squad.find(x => x.fplId === fplId);
  slot.captainName = p?.name || '';
  if (slot.viceFplId === fplId || snap.viceFplId === fplId) {
    const alt = snap.starterIds.find(id => id !== fplId);
    slot.viceFplId = alt;
  }
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
}

function setPlannerVice(gw, fplId) {
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[gw];
  if (!snap) return;
  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.viceFplId = fplId;
  const p = snap.squad.find(x => x.fplId === fplId);
  slot.viceName = p?.name || '';
  if (slot.captainFplId === fplId || snap.captainFplId === fplId) {
    const alt = snap.starterIds.find(id => id !== fplId);
    slot.captainFplId = alt;
  }
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
}

function setPlannerChip(gw, chipCode) {
  const sc = PlannerEngine.getActiveScenario();
  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.chip = chipCode || '';
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
  if (chipCode) toast(`${CHIP_EMOJI_SHORT[chipCode]} ${CHIP_NAME_SHORT[chipCode]} scheduled for GW${gw}`);
}

function setPlannerNote(gw, text) {
  const sc = PlannerEngine.getActiveScenario();
  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.note = String(text || '').trim();
  sc.updatedAt = Date.now();
  saveState();
}

function removePlannedTransfer(gw, transferId) {
  const sc = PlannerEngine.getActiveScenario();
  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.transfers = slot.transfers.filter(t => t.id !== transferId);
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
  toast('Planned transfer removed');
}

function clearGWTransfers(gw) {
  const sc = PlannerEngine.getActiveScenario();
  const slot = PlannerEngine.ensureGWPlanSlot(sc, gw);
  slot.transfers = [];
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
  toast(`Cleared GW${gw} transfers`);
}

/* ==========================================================================
   4.B ADVANCED TRANSFER BUILDER MODAL
   ========================================================================== */
function openTransferBuilderModal(gw, preselectedOutFplId = null) {
  if (!state?.bootstrap || !state.players.length) {
    toast('Sync FPL data first', true);
    return;
  }
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[gw];
  if (!snap) return;

  tbState = {
    gw,
    editTransferId: null,
    outFplId: preselectedOutFplId || snap.squad[0]?.fplId || null,
    inFplId: null,
    search: '',
    club: '',
    maxPrice: 99,
    affordableOnly: false,
    diffOnly: false,
    sortBy: 'form',
  };

  document.getElementById('transfer-modal-title').textContent = `GW${gw} Advanced Transfer Builder`;
  renderTransferBuilderBody();
  document.getElementById('transfer-modal').classList.add('active');
}

function renderTransferBuilderBody() {
  const body = document.getElementById('transfer-modal-body');
  if (!body || !state?.bootstrap) return;

  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[tbState.gw];
  if (!snap) return;

  const bp = state.bootstrap;
  const teamMap = FplData.getTeamMap(bp);
  const outPlayer = snap.squad.find(p => p.fplId === Number(tbState.outFplId)) || snap.squad[0];
  tbState.outFplId = outPlayer?.fplId || null;

  const outSellPrice = outPlayer ? (outPlayer.sellingPrice ?? outPlayer.price) : 0;
  const maxAffordable = Number((snap.bankAfter + outSellPrice).toFixed(1));

  // Upcoming 5 GWs fixtures helper
  const renderMiniFixtureStrip = (teamId) => {
    const toGW = Math.min(38, tbState.gw + 4);
    const byGW = FplData.getTeamFixturesInRange(state.allFixtures, bp, teamId, tbState.gw, toGW);
    const cells = [];
    for (let g = tbState.gw; g <= toGW; g++) {
      const list = byGW[g] || [];
      if (!list.length) {
        cells.push(`<span class="fdr-cell blank" style="min-width:44px;font-size:0.65rem">GW${g}<br>—</span>`);
      } else {
        const diff = Math.round(list.reduce((s, x) => s + x.difficulty, 0) / list.length);
        const lbl = list.map(x => (x.isHome ? 'v' : '@') + x.oppShort).join('+');
        cells.push(`<span class="fdr-cell" data-diff="${diff}" style="min-width:46px;font-size:0.65rem">GW${g}<br>${escapeHtml(lbl)}</span>`);
      }
    }
    return `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:8px">${cells.join('')}</div>`;
  };

  // Squad club counts excluding outgoing player
  const clubCountsAfterOut = {};
  snap.squad.forEach(p => {
    if (p.fplId !== outPlayer?.fplId) {
      clubCountsAfterOut[p.teamId] = (clubCountsAfterOut[p.teamId] || 0) + 1;
    }
  });
  const squadIdSet = new Set(snap.squad.map(p => p.fplId));
  const maxClubLimit = bp.game_settings?.squad_team_limit || 3;

  // Build candidate pool locked to outgoing player's position
  const targetPosType = outPlayer ? ({ GK: 1, DEF: 2, MID: 3, FWD: 4 }[outPlayer.pos]) : null;
  let candidates = bp.elements
    .filter(e => (!targetPosType || e.element_type === targetPosType) && !squadIdSet.has(e.id))
    .map(e => {
      const price = Number((e.now_cost / 10).toFixed(1));
      const clubCount = clubCountsAfterOut[e.team] || 0;
      const overClub = clubCount >= maxClubLimit;
      const overBudget = price > maxAffordable + 0.001;
      const reasons = [];
      if (overClub) reasons.push(`Max ${maxClubLimit} ${teamMap[e.team]?.short || ''} players reached`);
      if (overBudget) reasons.push(`Needs ${fmt(price - maxAffordable)} more bank`);
      return {
        el: e,
        fplId: e.id,
        name: e.web_name,
        fullName: `${e.first_name} ${e.second_name}`,
        teamId: e.team,
        teamShort: teamMap[e.team]?.short || '?',
        teamName: teamMap[e.team]?.name || '?',
        badge: teamMap[e.team]?.badge || '',
        pos: POS_MAP[e.element_type],
        price,
        form: parseFloat(e.form) || 0,
        ppg: parseFloat(e.points_per_game) || 0,
        points: e.total_points || 0,
        minutes: e.minutes || 0,
        ownership: parseFloat(e.selected_by_percent) || 0,
        xGI: parseFloat(e.expected_goal_involvements) || 0,
        status: e.status,
        news: e.news || '',
        overClub,
        overBudget,
        invalidReasons: reasons,
      };
    });

  if (tbState.search) {
    const q = tbState.search.toLowerCase();
    candidates = candidates.filter(c => c.fullName.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.teamShort.toLowerCase().includes(q));
  }
  if (tbState.club) {
    candidates = candidates.filter(c => String(c.teamId) === String(tbState.club));
  }
  if (tbState.affordableOnly) {
    candidates = candidates.filter(c => !c.overBudget && !c.overClub);
  }
  if (tbState.diffOnly) {
    candidates = candidates.filter(c => c.ownership <= 10.0);
  }
  candidates.sort((a, b) => {
    if (tbState.sortBy === 'points') return b.points - a.points;
    if (tbState.sortBy === 'xgi') return b.xGI - a.xGI;
    if (tbState.sortBy === 'ppg') return b.ppg - a.ppg;
    if (tbState.sortBy === 'price_asc') return a.price - b.price;
    if (tbState.sortBy === 'price_desc') return b.price - a.price;
    return b.form - a.form || b.points - a.points;
  });

  const selectedIn = tbState.inFplId ? candidates.find(c => c.fplId === tbState.inFplId) || (() => {
    const rawEl = bp.elements.find(x => x.id === tbState.inFplId);
    if (!rawEl) return null;
    const price = Number((rawEl.now_cost / 10).toFixed(1));
    const clubCount = clubCountsAfterOut[rawEl.team] || 0;
    const reasons = [];
    if (clubCount >= maxClubLimit) reasons.push(`Club limit exceeded: already own ${clubCount} ${teamMap[rawEl.team]?.name} players.`);
    if (price > maxAffordable + 0.001) reasons.push(`Insufficient budget: costs ${fmt(price)}, max available is ${fmt(maxAffordable)}.`);
    return {
      el: rawEl, fplId: rawEl.id, name: rawEl.web_name, fullName: `${rawEl.first_name} ${rawEl.second_name}`,
      teamId: rawEl.team, teamShort: teamMap[rawEl.team]?.short || '?', teamName: teamMap[rawEl.team]?.name || '?',
      badge: teamMap[rawEl.team]?.badge || '', pos: POS_MAP[rawEl.element_type], price,
      form: parseFloat(rawEl.form) || 0, ppg: parseFloat(rawEl.points_per_game) || 0, points: rawEl.total_points || 0,
      minutes: rawEl.minutes || 0, ownership: parseFloat(rawEl.selected_by_percent) || 0,
      xGI: parseFloat(rawEl.expected_goal_involvements) || 0, status: rawEl.status, news: rawEl.news || '',
      overClub: clubCount >= maxClubLimit, overBudget: price > maxAffordable + 0.001, invalidReasons: reasons,
    };
  })() : null;

  // Compute real-time impact preview if replacement selected
  const newTransfersCount = snap.transfersCount + 1;
  const isFreeChip = snap.chip === 'WC' || snap.chip === 'FH';
  const newHitsCount = isFreeChip ? 0 : Math.max(0, newTransfersCount - snap.ftEntering);
  const newHitPts = newHitsCount * 4;
  const maxFT = 1 + (bp.game_settings?.max_extra_free_transfers ?? 4);
  const nextFtAfter = isFreeChip
    ? Math.max(1, Math.min(maxFT, snap.ftEntering))
    : Math.min(maxFT, Math.max(0, snap.ftEntering - newTransfersCount) + 1);
  const newBank = selectedIn ? Number((snap.bankAfter + outSellPrice - selectedIn.price).toFixed(1)) : snap.bankAfter;
  const canConfirm = Boolean(outPlayer && selectedIn && selectedIn.invalidReasons.length === 0);

  const squadOptionsHtml = snap.squad
    .sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos])
    .map(p => `<option value="${p.fplId}" ${p.fplId === outPlayer?.fplId ? 'selected' : ''}>[${p.pos}] ${escapeHtml(p.name)} (${escapeHtml(p.team)}) — Sell ${fmt(p.sellingPrice ?? p.price)} / Now ${fmt(p.currentPrice ?? p.price)}</option>`)
    .join('');

  const clubFilterOpts = bp.teams.map(t => `<option value="${t.id}" ${String(t.id) === String(tbState.club) ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('');

  body.innerHTML = `
    <div class="transfer-builder-grid">
      <!-- LEFT: OUTGOING PLAYER & SELECTED INCOMING PREVIEW -->
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="tb-player-box">
          <div style="font-size:0.72rem;font-weight:700;color:var(--red);text-transform:uppercase;margin-bottom:8px">⬆ Transferring Out (GW${tbState.gw})</div>
          <select onchange="onTbOutChange(Number(this.value))" style="width:100%;margin-bottom:12px;font-weight:700">${squadOptionsHtml}</select>
          ${outPlayer ? `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
              <div>
                <div style="font-weight:800;font-size:1rem">${escapeHtml(outPlayer.fullName)} <span class="pos-badge" data-pos="${outPlayer.pos}">${outPlayer.pos}</span></div>
                <div style="font-size:0.78rem;color:var(--muted)">${escapeHtml(outPlayer.teamName)} · ${outPlayer.ownership.toFixed(1)}% owned · ${outPlayer.minutes} mins</div>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px;padding:10px;background:var(--bg-card);border-radius:8px;text-align:center">
              <div><div style="font-size:0.65rem;color:var(--muted)">CURRENT</div><div style="font-weight:700">${fmt(outPlayer.currentPrice)}</div></div>
              <div><div style="font-size:0.65rem;color:var(--muted)">PURCHASE</div><div style="font-weight:700">${fmt(outPlayer.purchasePrice)}</div></div>
              <div><div style="font-size:0.65rem;color:var(--mint)">SELLING</div><div style="font-weight:800;color:var(--mint)">${fmt(outSellPrice)}</div></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-top:8px;color:var(--text-secondary)">
              <span>Pts: <strong>${outPlayer.totalPoints}</strong></span>
              <span>Form: <strong>${outPlayer.form.toFixed(1)}</strong></span>
              <span>PPG: <strong>${outPlayer.ppg.toFixed(1)}</strong></span>
              <span>xGI: <strong>${outPlayer.xGI.toFixed(2)}</strong></span>
            </div>
            ${renderMiniFixtureStrip(outPlayer.teamId)}
          ` : ''}
        </div>

        <div class="tb-player-box" style="border-color:${selectedIn ? (selectedIn.invalidReasons.length ? 'var(--red)' : 'var(--mint)') : 'var(--border)'}">
          <div style="font-size:0.72rem;font-weight:700;color:var(--mint);text-transform:uppercase;margin-bottom:8px">⬇ Selected Replacement (${outPlayer?.pos || ''})</div>
          ${selectedIn ? `
            <div style="font-weight:800;font-size:1rem">${escapeHtml(selectedIn.fullName)} <span class="pos-badge" data-pos="${selectedIn.pos}">${selectedIn.pos}</span></div>
            <div style="font-size:0.78rem;color:var(--muted)">${escapeHtml(selectedIn.teamName)} · Buy Price <strong>${fmt(selectedIn.price)}</strong> · ${selectedIn.ownership.toFixed(1)}% owned · ${selectedIn.minutes} mins</div>
            <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-top:8px;color:var(--text-secondary)">
              <span>Pts: <strong>${selectedIn.points}</strong></span>
              <span>Form: <strong>${selectedIn.form.toFixed(1)}</strong></span>
              <span>PPG: <strong>${selectedIn.ppg.toFixed(1)}</strong></span>
              <span>xGI: <strong>${selectedIn.xGI.toFixed(2)}</strong></span>
            </div>
            ${renderMiniFixtureStrip(selectedIn.teamId)}
            ${selectedIn.invalidReasons.length ? `
              <div class="validation-box invalid" style="margin-top:10px;margin-bottom:0">
                <strong>Blocked:</strong> ${selectedIn.invalidReasons.map(escapeHtml).join(' · ')}
              </div>
            ` : ''}
          ` : `<div style="font-size:0.83rem;color:var(--muted);padding:16px 0;text-align:center">Select a ${outPlayer?.pos || ''} replacement from the right panel (Max budget: <strong>${fmt(maxAffordable)}</strong>)</div>`}
        </div>
      </div>

      <!-- RIGHT: REPLACEMENT BROWSER -->
      <div class="tb-player-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px">
          <span style="font-size:0.78rem;font-weight:700">Available ${outPlayer?.pos || ''} Replacements</span>
          <span class="badge mint">Max Affordable: ${fmt(maxAffordable)}</span>
        </div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px;margin-bottom:8px">
          <input type="text" placeholder="Search player..." value="${escapeHtml(tbState.search)}" oninput="updateTbFilter('search', this.value)">
          <select onchange="updateTbFilter('club', this.value)">
            <option value="">All Clubs</option>
            ${clubFilterOpts}
          </select>
          <select onchange="updateTbFilter('sortBy', this.value)">
            <option value="form" ${tbState.sortBy === 'form' ? 'selected' : ''}>Sort: Form</option>
            <option value="points" ${tbState.sortBy === 'points' ? 'selected' : ''}>Sort: Points</option>
            <option value="xgi" ${tbState.sortBy === 'xgi' ? 'selected' : ''}>Sort: xGI</option>
            <option value="ppg" ${tbState.sortBy === 'ppg' ? 'selected' : ''}>Sort: PPG</option>
            <option value="price_desc" ${tbState.sortBy === 'price_desc' ? 'selected' : ''}>Price: High→Low</option>
            <option value="price_asc" ${tbState.sortBy === 'price_asc' ? 'selected' : ''}>Price: Low→High</option>
          </select>
        </div>
        <div style="display:flex;gap:14px;font-size:0.78rem;color:var(--muted);margin-bottom:6px">
          <label style="cursor:pointer;display:flex;align-items:center;gap:5px">
            <input type="checkbox" ${tbState.affordableOnly ? 'checked' : ''} onchange="updateTbFilter('affordableOnly', this.checked)"> Valid & Affordable Only
          </label>
          <label style="cursor:pointer;display:flex;align-items:center;gap:5px">
            <input type="checkbox" ${tbState.diffOnly ? 'checked' : ''} onchange="updateTbFilter('diffOnly', this.checked)"> Differentials (≤10%)
          </label>
        </div>

        <div class="tb-replacement-list" id="tb-candidate-list">
          ${candidates.slice(0, 60).map(c => {
            const isSel = c.fplId === tbState.inFplId;
            const isInv = c.invalidReasons.length > 0;
            const warnFlag = c.status !== 'a' ? '⚠️ ' : '';
            return `
              <div class="tb-candidate-row ${isSel ? 'selected' : ''} ${isInv ? 'invalid' : ''}" onclick="selectTbReplacement(${c.fplId})">
                <div style="min-width:0">
                  <div style="font-weight:700;font-size:0.86rem">${warnFlag}${escapeHtml(c.name)} <span style="color:var(--muted);font-weight:500;font-size:0.75rem">${escapeHtml(c.teamShort)} · ${c.ownership.toFixed(1)}%</span></div>
                  <div style="font-size:0.72rem;color:var(--muted)">
                    Pts ${c.points} · Form ${c.form.toFixed(1)} · xGI ${c.xGI.toFixed(1)} · ${c.minutes}m
                    ${isInv ? `<span style="color:var(--red);margin-left:4px">(${escapeHtml(c.invalidReasons[0])})</span>` : ''}
                  </div>
                </div>
                <div style="text-align:right;flex-shrink:0">
                  <div style="font-weight:800;font-size:0.88rem;color:${c.overBudget ? 'var(--red)' : 'var(--mint)'}">${fmt(c.price)}</div>
                  <div style="font-size:0.68rem;color:var(--muted)">${fmtSigned(outSellPrice - c.price)}</div>
                </div>
              </div>
            `;
          }).join('') || '<div class="empty" style="padding:20px">No matching players</div>'}
        </div>
      </div>
    </div>

    <!-- REAL-TIME BUDGET & FT IMPACT FOOTER -->
    <div style="margin-top:16px;padding:12px 16px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
      <div style="display:flex;gap:18px;flex-wrap:wrap;font-size:0.82rem">
        <span>Remaining Bank: <strong style="color:${newBank < 0 ? 'var(--red)' : 'var(--mint)'}">${fmt(newBank)}</strong></span>
        <span>GW${tbState.gw} Transfers: <strong>${newTransfersCount}</strong> (FTs: ${snap.ftEntering})</span>
        <span>Expected Hit: <strong style="color:${newHitPts > 0 ? 'var(--red)' : 'var(--mint)'}">${newHitPts > 0 ? `-${newHitPts} pts` : '0 pts (Free)'}</strong></span>
        <span>GW${Math.min(38, tbState.gw + 1)} FTs: <strong>${nextFtAfter}</strong></span>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn" onclick="closeModal('transfer-modal')">Cancel</button>
        <button class="btn primary" ${canConfirm ? '' : 'disabled'} onclick="confirmAddPlannedTransfer()">
          Confirm GW${tbState.gw} Transfer
        </button>
      </div>
    </div>
  `;
}

function onTbOutChange(outFplId) {
  tbState.outFplId = outFplId;
  tbState.inFplId = null;
  renderTransferBuilderBody();
}
function updateTbFilter(key, val) {
  tbState[key] = val;
  // Preserve search input focus if typing
  const activeId = document.activeElement;
  const isSearch = key === 'search';
  const cursorPos = isSearch && activeId ? activeId.selectionStart : null;
  renderTransferBuilderBody();
  if (isSearch) {
    const inp = document.querySelector('#transfer-modal-body input[type="text"]');
    if (inp) {
      inp.focus();
      if (cursorPos !== null) inp.setSelectionRange(cursorPos, cursorPos);
    }
  }
}
function selectTbReplacement(inFplId) {
  tbState.inFplId = inFplId;
  renderTransferBuilderBody();
}
function confirmAddPlannedTransfer() {
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const snap = sim.snapshots[tbState.gw];
  if (!snap || !tbState.outFplId || !tbState.inFplId) return;

  const outP = snap.squad.find(p => p.fplId === tbState.outFplId);
  const inEl = state.bootstrap.elements.find(e => e.id === tbState.inFplId);
  if (!outP || !inEl) return;

  const slot = PlannerEngine.ensureGWPlanSlot(sc, tbState.gw);
  slot.transfers.push({
    id: uid(),
    outFplId: outP.fplId,
    outName: outP.name,
    outPrice: outP.sellingPrice ?? outP.price,
    inFplId: inEl.id,
    inName: inEl.web_name,
    inPrice: Number((inEl.now_cost / 10).toFixed(1)),
  });
  sc.updatedAt = Date.now();
  saveState();
  closeModal('transfer-modal');
  renderSeasonPlanner();
  renderMiniPlans();
  updateTabBadges();
  toast(`✅ Planned GW${tbState.gw}: ${outP.name} → ${inEl.web_name}`);
}

/* ==========================================================================
   4.A MULTI-GW EXPANDABLE TIMELINE CARDS
   ========================================================================== */
function expandAllPlannerCards(open) {
  const startGW = PlannerEngine.getPlannerStartGW();
  expandedTimelineGWs = {};
  if (open) {
    for (let g = startGW; g <= Math.min(38, startGW + 9); g++) expandedTimelineGWs[g] = true;
  }
  renderSeasonPlanner();
}

function toggleTimelineGWCard(gw) {
  expandedTimelineGWs[gw] = !expandedTimelineGWs[gw];
  renderSeasonPlanner();
}

function renderPlannerTimelineCards(scenario, sim) {
  const container = document.getElementById('planner-timeline-cards');
  if (!container) return;

  if (Object.keys(expandedTimelineGWs).length === 0) {
    expandedTimelineGWs[sim.startGW] = true;
    if (sim.startGW + 1 <= 38) expandedTimelineGWs[sim.startGW + 1] = true;
  }

  let html = '';
  for (let gw = sim.startGW; gw <= 38; gw++) {
    const snap = sim.snapshots[gw];
    if (!snap) continue;
    const isOpen = Boolean(expandedTimelineGWs[gw]);
    const trBadges = snap.appliedTransfers.map(t =>
      `<span class="badge cyan">${escapeHtml(t.outPlayer.name)} → ${escapeHtml(t.inPlayer.name)}</span>`
    ).join(' ');
    const chipBadge = snap.chip ? `<span class="badge gold">${CHIP_EMOJI_SHORT[snap.chip]} ${CHIP_NAME_SHORT[snap.chip]}</span>` : '';
    const hitBadge = snap.hitPoints > 0 ? `<span class="badge red">-${snap.hitPoints} pts hit</span>` : '';

    html += `
      <div style="background:var(--bg-subtle);border:1px solid ${gw === selectedPlannerGW ? 'var(--cyan)' : 'var(--border)'};border-radius:10px;margin-bottom:10px;overflow:hidden">
        <div onclick="toggleTimelineGWCard(${gw})" style="padding:13px 16px;display:flex;justify-content:space-between;align-items:center;gap:12px;cursor:pointer;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <strong style="font-size:0.96rem;min-width:52px">GW${gw}</strong>
            <span class="badge">FT: ${snap.ftEntering}→${snap.ftNextGW}</span>
            <span class="badge mint">Bank: ${fmt(snap.bankAfter)}</span>
            <span class="badge">© ${escapeHtml(snap.captainObj?.name || '—')}</span>
            ${chipBadge}
            ${hitBadge}
            ${trBadges || '<span style="font-size:0.78rem;color:var(--muted)">Roll transfer</span>'}
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <button class="btn small" onclick="event.stopPropagation();selectedPlannerGW=${gw};setPlannerSubTab('workspace')">Edit on Pitch →</button>
            <span style="color:var(--muted)">${isOpen ? '▲' : '▼'}</span>
          </div>
        </div>
        ${isOpen ? `
          <div style="padding:14px 16px;border-top:1px solid var(--border);display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;font-size:0.82rem">
            <div>
              <div style="font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase;font-size:0.7rem">Starting XI (${snap.formation})</div>
              <div style="line-height:1.6">${snap.starters.map(p => `${p.fplId === snap.captainFplId ? '👑 ' : p.fplId === snap.viceFplId ? '🎗️ ' : ''}<strong>${escapeHtml(p.name)}</strong> <span style="color:var(--muted)">(${p.pos})</span>`).join(' · ')}</div>
              <div style="margin-top:6px;color:var(--muted)"><strong>Bench:</strong> ${snap.bench.map(p => escapeHtml(p.name)).join(', ')}</div>
            </div>
            <div>
              <div style="font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase;font-size:0.7rem">Financials & Strategy</div>
              <div>Squad Value: <strong>${fmt(snap.squadValue)}</strong> · Bank: <strong>${fmt(snap.bankAfter)}</strong></div>
              <div>Avg XI Fixture Difficulty: <strong>${snap.avgStarterFdr}</strong> · Model Est: <strong style="color:var(--cyan)">${snap.netEstimatedPoints} pts</strong></div>
              ${snap.note ? `<div style="margin-top:6px;padding:8px;background:var(--gold-soft);border-radius:6px">📝 ${escapeHtml(snap.note)}</div>` : ''}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }
  container.innerHTML = html;
}

/* ==========================================================================
   4.C SCENARIO MANAGEMENT & SIDE-BY-SIDE STRATEGY COMPARISON
   ========================================================================== */
function selectPlannerScenario(scId) {
  if (!state.scenarios.some(s => s.id === scId)) return;
  state.activeScenarioId = scId;
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
}

function openScenarioModal() {
  document.getElementById('sc-name-input').value = '';
  document.getElementById('sc-template-select').value = 'blank';
  document.getElementById('sc-desc-input').value = '';
  document.getElementById('sc-share-check').checked = false;
  document.getElementById('scenario-modal').classList.add('active');
  setTimeout(() => document.getElementById('sc-name-input')?.focus(), 80);
}

function buildAutomatedTemplateScenario(name, type, description = '') {
  const sc = createDefaultScenario(name, type);
  sc.isPreferred = false;
  sc.description = description;
  if (!state?.bootstrap || !state.players.length || type === 'blank') return sc;

  const startGW = PlannerEngine.getPlannerStartGW();
  const bp = state.bootstrap;
  const maxClub = bp.game_settings?.squad_team_limit || 3;
  const squadIds = new Set(state.players.map(p => p.fplId));
  const clubCounts = {};
  state.players.forEach(p => { clubCounts[p.teamId] = (clubCounts[p.teamId] || 0) + 1; });

  // Score current outfield players by weakness (low form / injury / tough fixtures)
  const WeakCandidates = [...state.players]
    .filter(p => p.pos !== 'GK')
    .map(p => {
      const fx = FplData.getTeamFixturesInRange(state.allFixtures, bp, p.teamId, startGW, Math.min(38, startGW + 3));
      let fdrAvg = 3.2;
      const diffs = Object.values(fx).flat().map(x => x.difficulty);
      if (diffs.length) fdrAvg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const injPenalty = p.status !== 'a' ? -4 : 0;
      const keepScore = p.form * 1.4 + p.ppg - (fdrAvg * 0.7) + injPenalty;
      return { p, keepScore };
    })
    .sort((a, b) => a.keepScore - b.keepScore);

  const pickBestReplacement = (outP, maxBudget, requireDiff = false) => {
    const posNum = { GK: 1, DEF: 2, MID: 3, FWD: 4 }[outP.pos];
    return bp.elements
      .filter(e => {
        if (e.element_type !== posNum || squadIds.has(e.id) || e.status !== 'a') return false;
        const price = e.now_cost / 10;
        if (price > maxBudget + 0.001) return false;
        const cCount = (clubCounts[e.team] || 0) - (e.team === outP.teamId ? 1 : 0);
        if (cCount >= maxClub) return false;
        const own = parseFloat(e.selected_by_percent) || 0;
        if (requireDiff && own > 10.0) return false;
        return (e.minutes || 0) >= 270;
      })
      .map(e => {
        const fx = FplData.getTeamFixturesInRange(state.allFixtures, bp, e.team, startGW, Math.min(38, startGW + 4));
        const diffs = Object.values(fx).flat().map(x => x.difficulty);
        const fdrAvg = diffs.length ? (diffs.reduce((a, b) => a + b, 0) / diffs.length) : 3.5;
        const score = (parseFloat(e.form) || 0) * 1.6 + (parseFloat(e.points_per_game) || 0) + (parseFloat(e.expected_goal_involvements) || 0) * 0.4 - (fdrAvg * 0.8);
        return { e, score };
      })
      .sort((a, b) => b.score - a.score)[0]?.e || null;
  };

  let tempBank = state.bank || 0;

  if (type === 'conservative') {
    // Roll GW_start FT, make 1 high-certainty fixture transfer in GW_start + 1 (0 hits!)
    const targetGW = Math.min(38, startGW + 1);
    const outObj = WeakCandidates[0]?.p;
    if (outObj) {
      const sellP = outObj.sellingPrice ?? outObj.price;
      const rep = pickBestReplacement(outObj, tempBank + sellP, false);
      if (rep) {
        const slot = PlannerEngine.ensureGWPlanSlot(sc, targetGW);
        slot.transfers.push({
          id: uid(), outFplId: outObj.fplId, outName: outObj.name, outPrice: sellP,
          inFplId: rep.id, inName: rep.web_name, inPrice: rep.now_cost / 10,
        });
        slot.note = 'Banked FT in GW' + startGW + ', zero-hit long-term fixture upgrade.';
      }
    }
  } else if (type === 'aggressive') {
    // Immediate double transfer in GW_start targeting top form/xGI upside
    const slot = PlannerEngine.ensureGWPlanSlot(sc, startGW);
    for (let i = 0; i < Math.min(2, WeakCandidates.length); i++) {
      const outObj = WeakCandidates[i].p;
      const sellP = outObj.sellingPrice ?? outObj.price;
      const rep = pickBestReplacement(outObj, tempBank + sellP, false);
      if (rep) {
        squadIds.add(rep.id);
        clubCounts[outObj.teamId]--;
        clubCounts[rep.team] = (clubCounts[rep.team] || 0) + 1;
        tempBank = Number((tempBank + sellP - rep.now_cost / 10).toFixed(1));
        slot.transfers.push({
          id: uid(), outFplId: outObj.fplId, outName: outObj.name, outPrice: sellP,
          inFplId: rep.id, inName: rep.web_name, inPrice: rep.now_cost / 10,
        });
      }
    }
    slot.note = 'Proactive early transfers targeting explosive form & xGI ceiling.';
  } else if (type === 'differential') {
    // Low-owned (<10%) rank-climbing punts across GW_start and GW_start+1
    [startGW, Math.min(38, startGW + 1)].forEach((g, idx) => {
      const outObj = WeakCandidates[idx]?.p;
      if (!outObj) return;
      const sellP = outObj.sellingPrice ?? outObj.price;
      const rep = pickBestReplacement(outObj, tempBank + sellP, true);
      if (rep) {
        squadIds.add(rep.id);
        clubCounts[outObj.teamId]--;
        clubCounts[rep.team] = (clubCounts[rep.team] || 0) + 1;
        tempBank = Number((tempBank + sellP - rep.now_cost / 10).toFixed(1));
        const slot = PlannerEngine.ensureGWPlanSlot(sc, g);
        slot.transfers.push({
          id: uid(), outFplId: outObj.fplId, outName: outObj.name, outPrice: sellP,
          inFplId: rep.id, inName: rep.web_name, inPrice: rep.now_cost / 10,
        });
        slot.note = `Differential pick (<10% ownership): ${rep.web_name} (${rep.selected_by_percent}% owned).`;
      }
    });
  }

  return sc;
}

function confirmCreateScenario() {
  const nameRaw = document.getElementById('sc-name-input').value.trim();
  const tpl = document.getElementById('sc-template-select').value;
  const desc = document.getElementById('sc-desc-input').value.trim();
  const isShared = document.getElementById('sc-share-check').checked;

  const defaultLabels = {
    blank: 'Custom Strategy Plan',
    conservative: 'Scenario A — Conservative',
    aggressive: 'Scenario B — Aggressive',
    differential: 'Scenario C — Differential',
  };
  const finalName = nameRaw || defaultLabels[tpl] || 'New Scenario';
  const sc = buildAutomatedTemplateScenario(finalName, tpl, desc);
  sc.isShared = isShared;

  state.scenarios.push(sc);
  state.activeScenarioId = sc.id;
  saveState();
  closeModal('scenario-modal');
  renderSeasonPlanner();
  toast(`Created "${finalName}"`);
}

function generateExampleStrategyPresets() {
  if (!state?.bootstrap || !state.players.length) return toast('Sync FPL data first', true);
  const presets = [
    { name: 'Scenario A — Conservative', type: 'conservative', desc: 'Save free transfers, avoid hits, prioritize fixture stability.' },
    { name: 'Scenario B — Aggressive', type: 'aggressive', desc: 'Proactive transfers accepting calculated hits for high-upside picks.' },
    { name: 'Scenario C — Differential', type: 'differential', desc: 'Target ≤10% owned form differentials to gain mini-league rank.' },
  ];
  let added = 0;
  presets.forEach(pr => {
    if (!state.scenarios.some(s => s.name === pr.name)) {
      state.scenarios.push(buildAutomatedTemplateScenario(pr.name, pr.type, pr.desc));
      added++;
    }
  });
  saveState();
  renderSeasonPlanner();
  toast(added ? `✨ Generated ${added} comparison scenarios` : 'Preset scenarios already exist');
}

function duplicateActiveScenario() {
  const active = PlannerEngine.getActiveScenario();
  if (!active) return;
  const copy = JSON.parse(JSON.stringify(active));
  copy.id = uid();
  copy.name = `${active.name} (Copy)`;
  copy.isPreferred = false;
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  state.scenarios.push(copy);
  state.activeScenarioId = copy.id;
  saveState();
  renderSeasonPlanner();
  toast(`Duplicated as "${copy.name}"`);
}

function renameActiveScenario() {
  const active = PlannerEngine.getActiveScenario();
  if (!active) return;
  const next = window.prompt('Rename scenario:', active.name);
  if (next && next.trim()) {
    active.name = next.trim().slice(0, 50);
    active.updatedAt = Date.now();
    saveState();
    renderSeasonPlanner();
  }
}

function markPreferredScenario(scId = null) {
  const targetId = scId || state.activeScenarioId;
  state.scenarios.forEach(s => { s.isPreferred = (s.id === targetId); });
  state.activeScenarioId = targetId;
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
  toast('⭐ Set as preferred strategy');
}

function toggleScenarioShare() {
  const active = PlannerEngine.getActiveScenario();
  if (!active) return;
  active.isShared = !active.isShared;
  saveState();
  renderSeasonPlanner();
  toast(active.isShared ? '🌐 Marked shareable with family (via Cloud Sync)' : '🔒 Marked private');
}

async function confirmResetActiveScenario() {
  const active = PlannerEngine.getActiveScenario();
  if (!active) return;
  const ok = await askConfirm({
    title: 'Reset Scenario Plan',
    message: `Clear all planned transfers, chips, and lineup edits in "${active.name}"? Other scenarios will not be affected.`,
    confirmText: 'Reset Scenario',
    danger: true,
  });
  if (!ok) return;
  active.gwPlans = {};
  active.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
  toast('↺ Scenario reset to clean baseline');
}

async function confirmDeleteActiveScenario() {
  if ((state.scenarios || []).length <= 1) return toast('Keep at least one scenario', true);
  const active = PlannerEngine.getActiveScenario();
  const ok = await askConfirm({
    title: 'Delete Scenario',
    message: `Permanently delete "${active.name}"?`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  state.scenarios = state.scenarios.filter(s => s.id !== active.id);
  state.activeScenarioId = state.scenarios[0].id;
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
  toast('Scenario deleted');
}

function renderScenarioComparison() {
  const container = document.getElementById('scenario-compare-container');
  if (!container || !state?.bootstrap || !state.players.length) return;

  const horizon = Number(document.getElementById('compare-horizon-select')?.value) || 5;
  const startGW = PlannerEngine.getPlannerStartGW();
  const endGW = Math.min(38, startGW + horizon - 1);

  const cards = state.scenarios.map(sc => {
    const sim = PlannerEngine.simulateScenario(sc);
    let totalTransfers = 0;
    let totalHitPts = 0;
    let totalModelPts = 0;
    let fdrSum = 0;
    let gwCount = 0;
    const moves = [];
    const chipsUsed = [];
    let hasInvalid = false;

    for (let g = startGW; g <= endGW; g++) {
      const sn = sim.snapshots[g];
      if (!sn) continue;
      gwCount++;
      totalTransfers += sn.transfersCount;
      totalHitPts += sn.hitPoints;
      totalModelPts += sn.netEstimatedPoints;
      fdrSum += sn.avgStarterFdr;
      if (!sn.valid) hasInvalid = true;
      if (sn.chip) chipsUsed.push(`GW${g} ${CHIP_NAME_SHORT[sn.chip]}`);
      sn.appliedTransfers.forEach(t => {
        moves.push({ gw: g, out: t.outPlayer.name, in: t.inPlayer.name, inOwn: t.inPlayer.ownership });
      });
    }

    const endSnap = sim.snapshots[endGW] || sim.snapshots[startGW];
    const avgFdr = gwCount ? (fdrSum / gwCount) : 3.0;
    const lowOwnCount = moves.filter(m => m.inOwn <= 10).length;

    // Transparent Pros & Risks analysis
    const pros = [];
    const risks = [];
    if (totalHitPts === 0) pros.push('Zero points lost to transfer hits.');
    else risks.push(`Costs -${totalHitPts} pts in hits — incoming picks must outscore outgoing immediately.`);

    if ((endSnap?.ftNextGW || 1) >= 2) pros.push(`Maintains flexibility (${endSnap.ftNextGW} FTs banked after GW${endGW}).`);
    if (avgFdr <= 2.85) pros.push(`Favorable fixture run (Avg XI FDR ${avgFdr.toFixed(2)}).`);
    else if (avgFdr >= 3.25) risks.push(`Challenging fixture difficulty (Avg XI FDR ${avgFdr.toFixed(2)}).`);

    if (lowOwnCount > 0) {
      pros.push(`${lowOwnCount} differential transfer${lowOwnCount > 1 ? 's' : ''} (≤10% owned) for rank upside.`);
      risks.push('Higher variance vs template mini-league rivals.');
    }
    if ((endSnap?.bankAfter || 0) >= 1.0) pros.push(`Healthy ${fmt(endSnap.bankAfter)} cash reserve in bank.`);
    if (hasInvalid) risks.push('Contains budget, club-limit, or chip conflict warning.');
    if (!pros.length) pros.push('Balanced baseline squad continuity.');
    if (!risks.length) risks.push('Low structural risk; monitor midweek injury pressers.');

    return {
      sc,
      totalTransfers,
      totalHitPts,
      endBank: endSnap?.bankAfter ?? state.bank,
      endFT: endSnap?.ftNextGW ?? 1,
      avgFdr,
      totalModelPts: Number(totalModelPts.toFixed(1)),
      moves,
      chipsUsed,
      pros,
      risks,
      hasInvalid,
    };
  });

  container.innerHTML = `
    <div class="scenario-compare-grid">
      ${cards.map(c => `
        <div class="scenario-col ${c.sc.isPreferred ? 'preferred' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div>
              <div style="font-weight:800;font-size:1.02rem">${escapeHtml(c.sc.name)}</div>
              <div style="font-size:0.75rem;color:var(--muted);margin-top:2px">${escapeHtml(c.sc.description || `GW${startGW}–GW${endGW} strategy`)}</div>
            </div>
            ${c.sc.isPreferred ? '<span class="badge mint">⭐ Preferred</span>' : ''}
          </div>

          <div>
            <div class="scenario-metric-row"><span style="color:var(--muted)">Transfers (GW${startGW}–${endGW})</span><strong>${c.totalTransfers}</strong></div>
            <div class="scenario-metric-row"><span style="color:var(--muted)">Points Hits (Official Rule)</span><strong style="color:${c.totalHitPts > 0 ? 'var(--red)' : 'var(--mint)'}">${c.totalHitPts > 0 ? `-${c.totalHitPts} pts` : '0 pts'}</strong></div>
            <div class="scenario-metric-row"><span style="color:var(--muted)">Bank Remaining (GW${endGW})</span><strong style="color:${c.endBank < 0 ? 'var(--red)' : 'var(--text)'}">${fmt(c.endBank)}</strong></div>
            <div class="scenario-metric-row"><span style="color:var(--muted)">FTs Entering GW${Math.min(38, endGW + 1)}</span><strong>${c.endFT} FT</strong></div>
            <div class="scenario-metric-row"><span style="color:var(--muted)">Avg Starting XI FDR (Official)</span><strong>${c.avgFdr.toFixed(2)}</strong></div>
            <div class="scenario-metric-row"><span style="color:var(--muted)">Chips Planned</span><strong>${c.chipsUsed.length ? escapeHtml(c.chipsUsed.join(', ')) : 'None'}</strong></div>
            <div class="scenario-metric-row" style="background:var(--cyan-soft);padding:8px 10px;border-radius:6px;margin-top:6px">
              <span style="color:var(--cyan);font-weight:600">Modelled Points Est.*</span>
              <strong style="color:var(--cyan);font-size:1rem">${c.totalModelPts} pts</strong>
            </div>
          </div>

          <div>
            <div style="font-size:0.7rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:5px">Planned Squad Changes</div>
            ${c.moves.length
              ? c.moves.map(m => `<div style="font-size:0.78rem;margin-bottom:3px"><span class="badge">GW${m.gw}</span> <span style="color:var(--red)">${escapeHtml(m.out)}</span> → <span style="color:var(--mint);font-weight:700">${escapeHtml(m.in)}</span></div>`).join('')
              : '<div style="font-size:0.78rem;color:var(--muted);font-style:italic">No transfers (squad hold)</div>'}
          </div>

          <div style="font-size:0.77rem;line-height:1.45">
            <div style="color:var(--mint);font-weight:700;margin-bottom:3px">＋ Main Advantages</div>
            <ul style="margin-left:16px;color:var(--text-secondary)">${c.pros.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
            <div style="color:var(--gold);font-weight:700;margin:8px 0 3px">⚠ Main Risks</div>
            <ul style="margin-left:16px;color:var(--text-secondary)">${c.risks.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
          </div>

          <div style="margin-top:auto;padding-top:10px;display:flex;gap:8px">
            <button class="btn small primary" style="flex:1" onclick="selectPlannerScenario('${c.sc.id}');setPlannerSubTab('workspace')">Open in Builder</button>
            ${!c.sc.isPreferred ? `<button class="btn small" onclick="markPreferredScenario('${c.sc.id}')">⭐ Prefer</button>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

/* ==========================================================================
   4.E DEDICATED CHIP CALENDAR (DYNAMIC ACTIVE SEASON RULES)
   ========================================================================== */
function renderChipCalendar(scenario, sim) {
  const container = document.getElementById('chip-calendar-container');
  const ruleBadge = document.getElementById('chip-season-rule-badge');
  if (!container || !state?.bootstrap) return;

  const startGW = sim.startGW;
  const chipWindows = FplData.getSeasonChipWindows(state.bootstrap, state.usedChipsHistory, state.currentGW || 1);
  if (ruleBadge) {
    ruleBadge.innerHTML = `<span class="badge cyan">${chipWindows.length} Official Season Chip Windows Detected</span>`;
  }

  // Match planned chips in active scenario to available windows
  const plannedByGW = {};
  Object.entries(scenario.gwPlans || {}).forEach(([gwStr, gwp]) => {
    const g = Number(gwStr);
    if (g >= startGW && gwp?.chip) plannedByGW[g] = gwp.chip;
  });

  const assignedPlans = {};
  const conflicts = [...(sim.chipConflicts || [])];
  Object.entries(plannedByGW).forEach(([gwStr, shortCode]) => {
    const g = Number(gwStr);
    const apiName = CHIP_SHORT_TO_API[shortCode];
    const slot = chipWindows.find(
      w => w.apiName === apiName && w.status === 'available' && g >= w.startGW && g <= w.stopGW && !assignedPlans[w.slotId]
    );
    if (slot) assignedPlans[slot.slotId] = g;
  });

  const mineHist = state.familyData?.find(f => f.id === teamId)?.history?.current || [];

  const cardsHtml = chipWindows.map(w => {
    const plannedGW = assignedPlans[w.slotId] || null;
    const cls = w.status === 'used' ? 'used' : plannedGW ? 'planned' : 'available';
    const usedPts = w.usedInGW ? (mineHist.find(h => h.event === w.usedInGW)?.points ?? null) : null;

    let statusText = '';
    if (w.status === 'used') {
      statusText = `Used in GW${w.usedInGW}${usedPts !== null ? ` (${usedPts} pts)` : ''}`;
    } else if (w.status === 'expired') {
      statusText = `Window expired after GW${w.stopGW}`;
    } else if (plannedGW) {
      statusText = `Planned for GW${plannedGW}`;
    } else {
      const gwsLeft = w.stopGW - startGW + 1;
      statusText = w.startGW > startGW
        ? `Unlocks in GW${w.startGW} (valid GW${w.startGW}–${w.stopGW})`
        : `Available now · ${gwsLeft} GW${gwsLeft !== 1 ? 's' : ''} left before GW${w.stopGW} cutoff`;
    }

    // Quick GW scheduler dropdown for available windows
    let schedulerHtml = '';
    if (w.status === 'available') {
      const fromG = Math.max(startGW, w.startGW);
      const opts = [`<option value="">— Unscheduled —</option>`];
      for (let g = fromG; g <= w.stopGW; g++) {
        opts.push(`<option value="${g}" ${plannedGW === g ? 'selected' : ''}>Schedule in GW${g}</option>`);
      }
      schedulerHtml = `
        <select onchange="scheduleChipInWindow('${w.shortCode}', ${fromG}, ${w.stopGW}, this.value)" style="font-size:0.78rem;padding:6px 8px">
          ${opts.join('')}
        </select>
      `;
    }

    return `
      <div class="chip-slot-card ${cls}">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span style="font-weight:800;font-size:0.92rem">${w.emoji} ${escapeHtml(w.label)}</span>
          <span class="badge ${w.status === 'used' ? '' : plannedGW ? 'gold' : 'mint'}">
            ${w.status === 'used' ? 'USED' : w.status === 'expired' ? 'EXPIRED' : plannedGW ? `GW${plannedGW}` : 'AVAILABLE'}
          </span>
        </div>
        <div style="font-size:0.78rem;color:var(--muted)">${escapeHtml(statusText)}</div>
        ${schedulerHtml}
      </div>
    `;
  }).join('');

  // Full 38-GW visual season chip ribbon
  const usedByGW = {};
  (state.usedChipsHistory || []).forEach(c => { usedByGW[c.event] = CHIP_API_TO_SHORT[c.name] || c.name; });

  let timelineStrip = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:6px;margin-top:12px">';
  for (let g = 1; g <= 38; g++) {
    const isPast = g < startGW;
    const uChip = usedByGW[g];
    const pChip = !isPast ? plannedByGW[g] : null;
    const bg = uChip ? 'var(--bg-card-hover)' : pChip ? 'var(--gold-soft)' : 'var(--bg-subtle)';
    const border = pChip ? 'var(--gold)' : g === state.currentGW ? 'var(--cyan)' : 'var(--border)';
    timelineStrip += `
      <div style="padding:8px 6px;border-radius:7px;background:${bg};border:1px solid ${border};text-align:center;opacity:${isPast && !uChip ? '0.55' : '1'}">
        <div style="font-size:0.68rem;font-weight:700;color:var(--muted)">GW${g}</div>
        <div style="font-size:0.8rem;font-weight:800;margin-top:2px">
          ${uChip ? `${CHIP_EMOJI_SHORT[uChip]} ${uChip}` : pChip ? `${CHIP_EMOJI_SHORT[pChip]} ${pChip}` : '—'}
        </div>
      </div>
    `;
  }
  timelineStrip += '</div>';

  container.innerHTML = `
    ${conflicts.length ? `
      <div class="validation-box invalid">
        <strong>⚠️ Chip Plan Conflicts Detected:</strong>
        <ul style="margin:6px 0 0 18px">${conflicts.map(c => `<li>GW${c.gw}: ${escapeHtml(c.message)}</li>`).join('')}</ul>
      </div>
    ` : ''}
    <div class="chip-calendar-grid">${cardsHtml}</div>
    <div style="margin-top:18px">
      <div style="font-size:0.8rem;font-weight:700;color:var(--muted);text-transform:uppercase">38-Gameweek Season Chip Map (Official Used + Scenario Planned)</div>
      ${timelineStrip}
    </div>
  `;
}

function scheduleChipInWindow(shortCode, windowStart, windowStop, targetGwStr) {
  const sc = PlannerEngine.getActiveScenario();
  // Clear existing planned instance of this chip inside [windowStart, windowStop]
  for (let g = windowStart; g <= windowStop; g++) {
    if (sc.gwPlans?.[g]?.chip === shortCode) {
      sc.gwPlans[g].chip = '';
    }
  }
  const targetGW = parseInt(targetGwStr, 10);
  if (targetGW && targetGW >= windowStart && targetGW <= windowStop) {
    const slot = PlannerEngine.ensureGWPlanSlot(sc, targetGW);
    slot.chip = shortCode;
    toast(`${CHIP_EMOJI_SHORT[shortCode]} ${CHIP_NAME_SHORT[shortCode]} scheduled for GW${targetGW}`);
  }
  sc.updatedAt = Date.now();
  saveState();
  renderSeasonPlanner();
  renderMiniPlans();
}

/* Dashboard Mini 3-GW Plan Strip */
function renderMiniPlans() {
  const el = document.getElementById('mini-plans');
  if (!el) return;
  if (!state?.bootstrap || !state.players.length) {
    el.innerHTML = '<div class="empty">Sync to view upcoming scenario gameweeks</div>';
    return;
  }
  const sc = PlannerEngine.getActiveScenario();
  const sim = PlannerEngine.simulateScenario(sc);
  const gws = [sim.startGW, sim.startGW + 1, sim.startGW + 2].filter(g => g <= 38);

  el.innerHTML = `
    <div style="font-size:0.75rem;color:var(--muted);margin-bottom:10px;display:flex;justify-content:space-between">
      <span>Scenario: <strong style="color:var(--text)">${escapeHtml(sc.name)}</strong></span>
      <span>Entering Bank: <strong>${fmt(state.bank)}</strong></span>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px">
      ${gws.map(gw => {
        const sn = sim.snapshots[gw];
        if (!sn) return '';
        const trSummary = sn.appliedTransfers.length
          ? sn.appliedTransfers.map(t => `<span class="badge cyan">${escapeHtml(t.outPlayer.name)} → ${escapeHtml(t.inPlayer.name)}</span>`).join(' ')
          : '<span style="color:var(--muted);font-size:0.8rem">Roll FT (' + sn.ftEntering + '→' + sn.ftNextGW + ')</span>';
        return `
          <div onclick="selectedPlannerGW=${gw};switchView('planner')" style="padding:11px 14px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:9px;display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="color:var(--cyan);min-width:46px">GW${gw}</strong>
              ${trSummary}
              ${sn.chip ? `<span class="badge gold">${CHIP_EMOJI_SHORT[sn.chip]} ${sn.chip}</span>` : ''}
            </div>
            <div style="font-size:0.78rem;color:var(--muted)">
              © <strong style="color:var(--text)">${escapeHtml(sn.captainObj?.name || '—')}</strong> · ${fmt(sn.bankAfter)}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}
