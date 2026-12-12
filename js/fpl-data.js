/* ==========================================================================
   FPL COMMAND CENTER 2.0 — js/fpl-data.js
   Official FPL Rules Processor: Dynamic Season Chip Windows, Exact Selling
   Price (50% Sell-On Fee), Free Hit Squad Reversion, Rolling Free Transfers
   & Strict Squad/Formation Validation
   ========================================================================== */

const FplData = (() => {

  function playerImgUrl(el) {
    return (el && el.code) ? `${IMG_BASE}/p${el.code}.png` : '';
  }

  function getTeamMap(bootstrap) {
    const map = {};
    (bootstrap?.teams || []).forEach(t => {
      map[t.id] = {
        id: t.id,
        code: t.code,
        name: t.name,
        short: t.short_name,
        badge: t.code ? `${BADGE_BASE}/t${t.code}.svg` : '',
        strength: t.strength || 3,
        strengthAttackHome: t.strength_attack_home || 1100,
        strengthAttackAway: t.strength_attack_away || 1100,
        strengthDefenceHome: t.strength_defence_home || 1100,
        strengthDefenceAway: t.strength_defence_away || 1100,
      };
    });
    return map;
  }

  function getGlobalAverageForGW(bootstrap, gw) {
    const ev = (bootstrap?.events || []).find(e => e.id === Number(gw));
    return ev?.average_entry_score || 0;
  }

  function getElementMap(bootstrap) {
    const map = {};
    (bootstrap?.elements || []).forEach(e => { map[e.id] = e; });
    return map;
  }

  /* ---------- Exact Purchase & Selling Price Calculation ---------- */
  function computePlayerPrices(el, transfersList = [], usedChipsHistory = []) {
    if (!el) return { currentPrice: 0, purchasePrice: 0, sellingPrice: 0, priceSource: 'unknown' };
    const nowTenths = el.now_cost || 0;

    // Exclude Free Hit GWs since Free Hit transfers revert after that GW
    const fhEvents = new Set(
      (usedChipsHistory || []).filter(c => c.name === 'freehit').map(c => Number(c.event))
    );

    const validTransfersIn = (transfersList || [])
      .filter(t => t.element_in === el.id && !fhEvents.has(Number(t.event)))
      .sort((a, b) => (b.event - a.event) || (new Date(b.time || 0) - new Date(a.time || 0)));

    let purchaseTenths;
    let priceSource;
    if (validTransfersIn.length > 0 && validTransfersIn[0].element_in_cost) {
      purchaseTenths = validTransfersIn[0].element_in_cost;
      priceSource = `GW${validTransfersIn[0].event} transfer`;
    } else {
      // Player owned since GW1 (or prior to transfer log): GW1 price = now_cost - cost_change_start
      purchaseTenths = nowTenths - (el.cost_change_start || 0);
      priceSource = 'GW1 start price';
    }

    let sellingTenths;
    if (nowTenths <= purchaseTenths) {
      sellingTenths = nowTenths;
    } else {
      sellingTenths = purchaseTenths + Math.floor((nowTenths - purchaseTenths) / 2);
    }

    return {
      currentPrice: Number((nowTenths / 10).toFixed(1)),
      purchasePrice: Number((purchaseTenths / 10).toFixed(1)),
      sellingPrice: Number((sellingTenths / 10).toFixed(1)),
      priceSource,
    };
  }

  /* ---------- Hydrate 15-Player Squad from FPL Picks ---------- */
  function hydrateSquadFromPicks(picksData, bootstrap, transfersList = [], usedChipsHistory = []) {
    if (!picksData?.picks || !bootstrap) return [];
    const teamMap = getTeamMap(bootstrap);
    const elMap = getElementMap(bootstrap);

    return picksData.picks.map(p => {
      const el = elMap[p.element];
      if (!el) return null;
      const pricing = computePlayerPrices(el, transfersList, usedChipsHistory);
      const tInfo = teamMap[el.team] || { name: '?', short: '?', badge: '' };
      return {
        id: `p_${el.id}`,
        fplId: el.id,
        code: el.code,
        name: el.web_name,
        fullName: `${el.first_name} ${el.second_name}`,
        pos: POS_MAP[el.element_type],
        price: pricing.currentPrice,
        currentPrice: pricing.currentPrice,
        purchasePrice: pricing.purchasePrice,
        sellingPrice: pricing.sellingPrice,
        priceSource: pricing.priceSource,
        team: tInfo.short,
        teamName: tInfo.name,
        teamId: el.team,
        badge: tInfo.badge,
        captain: Boolean(p.is_captain),
        vice: Boolean(p.is_vice_captain),
        multiplier: p.multiplier ?? (p.is_captain ? 2 : 1),
        bench: p.position > 11,
        order: p.position,
        gwPoints: p.points || 0,
        photo: playerImgUrl(el),
        status: el.status,
        chanceNextRound: el.chance_of_playing_next_round,
        news: el.news || '',
        form: parseFloat(el.form) || 0,
        ppg: parseFloat(el.points_per_game) || 0,
        totalPoints: el.total_points || 0,
        minutes: el.minutes || 0,
        ownership: parseFloat(el.selected_by_percent) || 0,
        xG: parseFloat(el.expected_goals) || 0,
        xA: parseFloat(el.expected_assists) || 0,
        xGI: parseFloat(el.expected_goal_involvements) || 0,
        ict: parseFloat(el.ict_index) || 0,
        bonus: el.bonus || 0,
        cleanSheets: el.clean_sheets || 0,
      };
    }).filter(Boolean).sort((a, b) => a.order - b.order);
  }

  /* ---------- Exact Banked Free Transfers Roll-Forward Engine ---------- */
  function calculateEnteringFreeTransfers(historyCurrent = [], usedChipsHistory = [], gameSettings = {}) {
    const maxExtra = typeof gameSettings?.max_extra_free_transfers === 'number'
      ? gameSettings.max_extra_free_transfers
      : 4; // Active FPL rule: 1 base + 4 extra = 5 max banked FTs
    const maxFT = 1 + maxExtra;

    if (!Array.isArray(historyCurrent) || historyCurrent.length === 0) {
      return 1;
    }

    const chipByGW = {};
    (usedChipsHistory || []).forEach(c => {
      if (c && c.event) chipByGW[c.event] = c.name;
    });

    const sorted = [...historyCurrent].sort((a, b) => a.event - b.event);
    // Every manager enters their 2nd played GW (typically GW2) with 1 FT
    let ftAvailable = 1;

    for (let i = 0; i < sorted.length; i++) {
      const gwRow = sorted[i];
      const gw = gwRow.event;
      const chip = chipByGW[gw] || null;

      if (i === 0) {
        // Initial registration GW (e.g. GW1): unlimited pre-deadline squad build; enters next GW with 1 FT
        ftAvailable = 1;
        continue;
      }

      if (chip === 'wildcard' || chip === 'freehit') {
        // Modern FPL rule (2024/25+): WC & FH preserve banked FTs (no reset to 1, and no +1 accrued that week)
        ftAvailable = Math.max(1, Math.min(maxFT, ftAvailable));
      } else {
        const used = gwRow.event_transfers || 0;
        const remaining = Math.max(0, ftAvailable - used);
        ftAvailable = Math.min(maxFT, remaining + 1);
      }
    }

    return Math.max(1, Math.min(maxFT, ftAvailable));
  }

  /* ---------- Active Season Dynamic Chip Rules Engine ---------- */
  function getSeasonChipWindows(bootstrap, usedChipsHistory = [], currentGW = 1) {
    const rawChips = Array.isArray(bootstrap?.chips) && bootstrap.chips.length
      ? bootstrap.chips
      : [
          { id: 1, name: 'wildcard', start_event: 2, stop_event: 19 },
          { id: 2, name: 'wildcard', start_event: 20, stop_event: 38 },
          { id: 3, name: 'freehit', start_event: 2, stop_event: 38 },
          { id: 4, name: 'bboost', start_event: 1, stop_event: 38 },
          { id: 5, name: '3xc', start_event: 1, stop_event: 38 },
        ];

    // Count occurrences per chip type to label 1st Half / 2nd Half dynamically
    const countsByType = {};
    rawChips.forEach(c => { countsByType[c.name] = (countsByType[c.name] || 0) + 1; });
    const seenByType = {};

    const usedRemaining = [...(usedChipsHistory || [])].sort((a, b) => a.event - b.event);

    return rawChips
      .filter(c => CHIP_NAME[c.name])
      .sort((a, b) => (a.start_event - b.start_event) || (a.id - b.id))
      .map(c => {
        seenByType[c.name] = (seenByType[c.name] || 0) + 1;
        const idx = seenByType[c.name];
        const totalOfType = countsByType[c.name];
        const shortCode = CHIP_API_TO_SHORT[c.name];
        const baseName = CHIP_NAME[c.name];
        const windowLabel = totalOfType > 1
          ? `${baseName} #${idx} (GW${c.start_event}–${c.stop_event})`
          : `${baseName} (GW${c.start_event}–${c.stop_event})`;

        // Match against official usedChipsHistory inside [start_event, stop_event]
        const usedIdx = usedRemaining.findIndex(
          u => u.name === c.name && u.event >= c.start_event && u.event <= c.stop_event
        );
        let usedInGW = null;
        if (usedIdx !== -1) {
          usedInGW = usedRemaining[usedIdx].event;
          usedRemaining.splice(usedIdx, 1);
        }

        const isExpired = !usedInGW && currentGW > c.stop_event;
        const isFutureWindow = !usedInGW && currentGW < c.start_event;

        return {
          slotId: `${c.name}_${c.start_event}_${c.stop_event}`,
          apiName: c.name,
          shortCode,
          emoji: CHIP_EMOJI[c.name] || '🃏',
          name: baseName,
          label: windowLabel,
          startGW: c.start_event,
          stopGW: c.stop_event,
          usedInGW,
          status: usedInGW ? 'used' : isExpired ? 'expired' : 'available',
          isFutureWindow,
        };
      });
  }

  /* ---------- Fixture Helpers (Indexed from allFixtures) ---------- */
  function getTeamFixturesInRange(allFixtures, bootstrap, teamId, fromGW, toGW) {
    const teamMap = getTeamMap(bootstrap);
    const list = (allFixtures || []).filter(
      f => f.event >= fromGW && f.event <= toGW && (f.team_h === teamId || f.team_a === teamId)
    );
    const byGW = {};
    for (let gw = fromGW; gw <= toGW; gw++) byGW[gw] = [];
    list.forEach(f => {
      const isHome = f.team_h === teamId;
      const oppId = isHome ? f.team_a : f.team_h;
      const diff = isHome ? (f.team_h_difficulty || 3) : (f.team_a_difficulty || 3);
      byGW[f.event].push({
        id: f.id,
        gw: f.event,
        isHome,
        oppId,
        oppShort: teamMap[oppId]?.short || '?',
        oppName: teamMap[oppId]?.name || '?',
        oppBadge: teamMap[oppId]?.badge || '',
        difficulty: diff,
        kickoff: f.kickoff_time,
        finished: f.finished,
        scoreH: f.team_h_score,
        scoreA: f.team_a_score,
      });
    });
    return byGW;
  }

  /* ---------- Squad & Lineup Validation Engine ---------- */
  function validateSquadComposition(players, bootstrap, maxPerClub = 3) {
    const errors = [];
    const warnings = [];
    if (!Array.isArray(players)) return { valid: false, errors: ['No squad loaded'], warnings };

    if (players.length !== 15) {
      errors.push(`Squad has ${players.length}/15 players (must be 15).`);
    }

    const posCounts = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    const clubCounts = {};
    const seenIds = new Set();
    const teamMap = getTeamMap(bootstrap);

    players.forEach(p => {
      posCounts[p.pos] = (posCounts[p.pos] || 0) + 1;
      if (p.teamId) {
        clubCounts[p.teamId] = (clubCounts[p.teamId] || 0) + 1;
      }
      if (p.fplId) {
        if (seenIds.has(p.fplId)) errors.push(`Duplicate player in squad: ${p.name}.`);
        seenIds.add(p.fplId);
      }
      if (p.status && p.status !== 'a') {
        warnings.push(`${p.name} has an availability flag (${p.news || 'check fitness'}).`);
      }
    });

    if (players.length === 15) {
      if (posCounts.GK !== 2) errors.push(`Goalkeepers: ${posCounts.GK}/2 required.`);
      if (posCounts.DEF !== 5) errors.push(`Defenders: ${posCounts.DEF}/5 required.`);
      if (posCounts.MID !== 5) errors.push(`Midfielders: ${posCounts.MID}/5 required.`);
      if (posCounts.FWD !== 3) errors.push(`Forwards: ${posCounts.FWD}/3 required.`);
    }

    Object.entries(clubCounts).forEach(([tId, cnt]) => {
      if (cnt > maxPerClub) {
        const clubName = teamMap[tId]?.name || `Club #${tId}`;
        errors.push(`Club limit exceeded: ${cnt} players from ${clubName} (max ${maxPerClub}).`);
      }
    });

    return { valid: errors.length === 0, errors, warnings, posCounts, clubCounts };
  }

  function validateLineup(starters, bench, captainFplId, viceFplId) {
    const errors = [];
    if (starters.length !== 11) errors.push(`Starting XI has ${starters.length} players (must be 11).`);
    if (bench.length !== 4) errors.push(`Bench has ${bench.length} players (must be 4).`);

    const gk = starters.filter(p => p.pos === 'GK').length;
    const def = starters.filter(p => p.pos === 'DEF').length;
    const mid = starters.filter(p => p.pos === 'MID').length;
    const fwd = starters.filter(p => p.pos === 'FWD').length;

    if (gk !== 1) errors.push(`Starting XI must have exactly 1 GK (currently ${gk}).`);
    if (def < 3 || def > 5) errors.push(`Starting XI requires 3–5 Defenders (currently ${def}).`);
    if (mid < 2 || mid > 5) errors.push(`Starting XI requires 2–5 Midfielders (currently ${mid}).`);
    if (fwd < 1 || fwd > 3) errors.push(`Starting XI requires 1–3 Forwards (currently ${fwd}).`);

    if (bench.length > 0 && bench[0].pos !== 'GK') {
      errors.push('Bench slot #1 must be your substitute Goalkeeper.');
    }

    const starterIds = new Set(starters.map(p => p.fplId));
    if (!captainFplId || !starterIds.has(captainFplId)) {
      errors.push('Captain must be assigned to a player in the Starting XI.');
    }
    if (!viceFplId || !starterIds.has(viceFplId)) {
      errors.push('Vice-Captain must be assigned to a player in the Starting XI.');
    }
    if (captainFplId && viceFplId && captainFplId === viceFplId) {
      errors.push('Captain and Vice-Captain cannot be the same player.');
    }

    return {
      valid: errors.length === 0,
      errors,
      formation: `${def}-${mid}-${fwd}`,
    };
  }

  function canSwapLineupPlayers(squad15, starterIds, benchIds, fplIdA, fplIdB) {
    const pA = squad15.find(p => p.fplId === fplIdA);
    const pB = squad15.find(p => p.fplId === fplIdB);
    if (!pA || !pB || fplIdA === fplIdB) return { valid: false, reason: 'Select two distinct players.' };

    const aInStart = starterIds.includes(fplIdA);
    const bInStart = starterIds.includes(fplIdB);

    // Both on bench: allow reordering outfield bench slots 1..3 (keep GK in slot 0)
    if (!aInStart && !bInStart) {
      if (pA.pos === 'GK' || pB.pos === 'GK') {
        return { valid: false, reason: 'Substitute Goalkeeper stays in the GK bench slot.' };
      }
      const nextBench = [...benchIds];
      const iA = nextBench.indexOf(fplIdA);
      const iB = nextBench.indexOf(fplIdB);
      nextBench[iA] = fplIdB;
      nextBench[iB] = fplIdA;
      return { valid: true, starters: [...starterIds], bench: nextBench };
    }

    // Both in starters: no formation impact, swap order
    if (aInStart && bInStart) {
      const nextStart = [...starterIds];
      const iA = nextStart.indexOf(fplIdA);
      const iB = nextStart.indexOf(fplIdB);
      nextStart[iA] = fplIdB;
      nextStart[iB] = fplIdA;
      return { valid: true, starters: nextStart, bench: [...benchIds] };
    }

    // One starter, one bench
    const nextStart = [...starterIds];
    const nextBench = [...benchIds];
    const sId = aInStart ? fplIdA : fplIdB;
    const bId = aInStart ? fplIdB : fplIdA;
    const sIdx = nextStart.indexOf(sId);
    const bIdx = nextBench.indexOf(bId);
    nextStart[sIdx] = bId;
    nextBench[bIdx] = sId;

    // Ensure GK bench stays at index 0
    const benchObjs = nextBench.map(id => squad15.find(x => x.fplId === id)).filter(Boolean);
    const gkIdx = benchObjs.findIndex(p => p.pos === 'GK');
    if (gkIdx > 0) {
      const [gkObj] = benchObjs.splice(gkIdx, 1);
      benchObjs.unshift(gkObj);
    }
    const normalizedBenchIds = benchObjs.map(p => p.fplId);
    const starterObjs = nextStart.map(id => squad15.find(x => x.fplId === id)).filter(Boolean);

    const gk = starterObjs.filter(p => p.pos === 'GK').length;
    const def = starterObjs.filter(p => p.pos === 'DEF').length;
    const mid = starterObjs.filter(p => p.pos === 'MID').length;
    const fwd = starterObjs.filter(p => p.pos === 'FWD').length;

    if (gk !== 1) return { valid: false, reason: 'Goalkeeper can only swap with the substitute Goalkeeper.' };
    if (def < 3 || def > 5) return { valid: false, reason: `Invalid formation: requires 3–5 Defenders (would leave ${def}).` };
    if (mid < 2 || mid > 5) return { valid: false, reason: `Invalid formation: requires 2–5 Midfielders (would leave ${mid}).` };
    if (fwd < 1 || fwd > 3) return { valid: false, reason: `Invalid formation: requires 1–3 Forwards (would leave ${fwd}).` };

    return { valid: true, starters: nextStart, bench: normalizedBenchIds, formation: `${def}-${mid}-${fwd}` };
  }

  /* ---------- Transparent Modelled GW Points Estimator (Clearly Labeled) ---------- */
  function estimatePlayerGWPoints(elOrPlayer, gwFixturesForTeam = []) {
    if (!elOrPlayer) return 0;
    if (!gwFixturesForTeam || gwFixturesForTeam.length === 0) return 0; // Blank GW = 0 estimated pts

    const form = Number(elOrPlayer.form) || 0;
    const ppg = Number(elOrPlayer.ppg ?? elOrPlayer.points_per_game) || 0;
    const mins = Number(elOrPlayer.minutes) || 0;
    const xGI = Number(elOrPlayer.xGI ?? elOrPlayer.expected_goal_involvements) || 0;
    const status = elOrPlayer.status || 'a';
    const chance = elOrPlayer.chanceNextRound ?? elOrPlayer.chance_of_playing_next_round;

    if (status === 'u' || status === 's' || status === 'i' || chance === 0) return 0;
    const availFactor = (chance === 25) ? 0.25 : (chance === 50) ? 0.5 : (chance === 75) ? 0.78 : 1.0;
    const minsFactor = mins >= 720 ? 1.0 : mins >= 360 ? 0.88 : mins >= 90 ? 0.68 : 0.35;

    const xgiPer90 = mins >= 180 ? (xGI / (mins / 90)) : 0;
    const basePerMatch = (form * 0.48) + (ppg * 0.37) + (xgiPer90 * 2.1 * 0.15);

    // Sum over fixtures in this GW (handles Double Gameweeks naturally!)
    let total = 0;
    gwFixturesForTeam.forEach(fix => {
      const fdrMultiplier = { 1: 1.24, 2: 1.13, 3: 1.0, 4: 0.86, 5: 0.74 }[fix.difficulty] || 1.0;
      const homeBoost = fix.isHome ? 1.05 : 0.97;
      total += Math.max(1.2, basePerMatch) * fdrMultiplier * homeBoost;
    });

    return Number((total * minsFactor * availFactor).toFixed(1));
  }

  function hydrateElementAsSquadPlayer(el, bootstrap, purchasePrice = null) {
    const teamMap = getTeamMap(bootstrap);
    const tInfo = teamMap[el.team] || { name: '?', short: '?', badge: '' };
    const nowP = Number((el.now_cost / 10).toFixed(1));
    const buyP = purchasePrice !== null ? Number(purchasePrice.toFixed(1)) : nowP;
    return {
      id: `p_${el.id}`,
      fplId: el.id,
      code: el.code,
      name: el.web_name,
      fullName: `${el.first_name} ${el.second_name}`,
      pos: POS_MAP[el.element_type],
      price: nowP,
      currentPrice: nowP,
      purchasePrice: buyP,
      sellingPrice: nowP <= buyP ? nowP : Number((buyP + Math.floor(((nowP - buyP) * 10) / 2) / 10).toFixed(1)),
      priceSource: 'Planned buy',
      team: tInfo.short,
      teamName: tInfo.name,
      teamId: el.team,
      badge: tInfo.badge,
      captain: false,
      vice: false,
      multiplier: 1,
      bench: false,
      order: 1,
      gwPoints: 0,
      photo: playerImgUrl(el),
      status: el.status,
      chanceNextRound: el.chance_of_playing_next_round,
      news: el.news || '',
      form: parseFloat(el.form) || 0,
      ppg: parseFloat(el.points_per_game) || 0,
      totalPoints: el.total_points || 0,
      minutes: el.minutes || 0,
      ownership: parseFloat(el.selected_by_percent) || 0,
      xG: parseFloat(el.expected_goals) || 0,
      xA: parseFloat(el.expected_assists) || 0,
      xGI: parseFloat(el.expected_goal_involvements) || 0,
      ict: parseFloat(el.ict_index) || 0,
      bonus: el.bonus || 0,
      cleanSheets: el.clean_sheets || 0,
    };
  }

  return {
    playerImgUrl,
    getTeamMap,
    getGlobalAverageForGW,
    getElementMap,
    computePlayerPrices,
    hydrateSquadFromPicks,
    hydrateElementAsSquadPlayer,
    calculateEnteringFreeTransfers,
    getSeasonChipWindows,
    getTeamFixturesInRange,
    validateSquadComposition,
    validateLineup,
    canSwapLineupPlayers,
    estimatePlayerGWPoints,
  };
})();
