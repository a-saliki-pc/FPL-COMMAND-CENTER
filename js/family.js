/* ==========================================================================
   FPL COMMAND CENTER 2.0 — js/family.js
   Saliki Family League Standings, Podium, Weekly Challenges, Friendly Rivalry
   Roast Generator, Multi-Manager Analytics Charts & Head-to-Head (H2H) Arena
   ========================================================================== */

let historySubTab = 'personal';
let h2hIdA = '1115676'; // Adyb
let h2hIdB = '3719511'; // Yassine
let captainHistoryCache = null;

const SHAME_NICKNAMES = [
  'The Wooden Spoon 🥄', 'Benchwarmer-in-Chief 🪑', 'The Waterboy 💧', 'Backpack 🎒',
  'The Mascot 🐔', 'Sticky Gloves 🧤', 'Traffic Cone 🚧', 'Discount Pep 🥴',
  'Concrete Boots 🥾', 'The Turnstile 🚪', 'Ball Boy ⚽', 'The Understudy 🎭',
  'Tactical Tourist 🗺️', 'xG Philosopher 📚',
];

const FRIENDLY_ROAST = {
  elite: [
    'Masterclass week! Everything touched turned to gold.',
    'Prime Pep Guardiola tactics on full display.',
    'Putting the entire Saliki group chat on alert with that haul.',
    'Clinical captaincy and zero fear. Take a bow.',
  ],
  good: [
    'Clean, professional green arrow energy.',
    'Solid points on the board — quietly reeling in the leaders.',
    'The process is actually working this week.',
    'Respectable score. Keeping the pressure right on.',
  ],
  mid: [
    'Right down the middle — survived the chaos without a scratch.',
    'Steady cruise control. Saving the fireworks for next deadline.',
    'Honest mid-table shift. Neither bragging nor hiding.',
    'Kept pace with the pack. Everything still to play for.',
  ],
  low: [
    'Tough bounce of the ball this weekend — redemption arc starts next GW.',
    'FPL variance struck hard. Time to brew tea and open the Season Planner.',
    'Even the best tacticians hit turbulence. Bounce-back incoming.',
    'The bench looked very comfortable while the starters took a rest day.',
  ],
  leader: [
    'Holding the family crown at the summit — target firmly on the back!',
    'View from 1st place is sweet, though the chasing pack is hungry.',
    'Top of the Saliki table. Heavy is the head that wears the crown.',
  ],
  spoon: [
    'Guarding the Wooden Spoon for safekeeping — plot twist loading!',
    'Lulling the family into a false sense of security before the comeback.',
    'Saving all the luck for the second half of the season!',
  ],
  closer: [
    'Drop your screenshots in the Saliki family chat — deadline countdown is already ticking!',
    'Another classic week in the Saliki Family League. Good luck for next GW!',
    'Check your free transfers and fixture swings — rivalries resume this weekend!',
  ]
};

function pickQuote(arr, seed = 0) {
  if (!arr || !arr.length) return '';
  const idx = Math.abs(seed) % arr.length;
  return arr[idx];
}

function nicknameForManager(id, isLast) {
  if (isLast) {
    const gw = state?.currentGW || 1;
    const num = parseInt(String(id).slice(-2), 10) || 1;
    return SHAME_NICKNAMES[(gw + num) % SHAME_NICKNAMES.length];
  }
  return NICKNAMES[id] || FAMILY.find(f => f.id === id)?.name || id;
}

/* ---------- Compute Enriched Metrics for All Family Managers ---------- */
function computeFamilyAnalytics() {
  if (!state?.familyData || !state.familyData.length) return [];

  const rows = state.familyData.map((m, idx) => {
    const hist = m.history?.current || [];
    const chips = m.history?.chips || [];
    const latest = hist[hist.length - 1] || null;
    const prev = hist.length > 1 ? hist[hist.length - 2] : null;

    const ptsArr = hist.map(g => g.points || 0);
    const totalPts = latest?.total_points || 0;
    const gwPts = latest?.points || 0;
    const prevGwPts = prev?.points || 0;
    const avgPts = ptsArr.length ? Number((ptsArr.reduce((a, b) => a + b, 0) / ptsArr.length).toFixed(1)) : 0;

    // Standard deviation for consistency (lower = more consistent)
    let stdDev = 0;
    if (ptsArr.length > 1) {
      const variance = ptsArr.reduce((acc, v) => acc + Math.pow(v - avgPts, 2), 0) / ptsArr.length;
      stdDev = Number(Math.sqrt(variance).toFixed(1));
    }

    const bestGW = hist.length ? hist.reduce((mx, g) => g.points > mx.points ? g : mx, hist[0]) : null;
    const worstGW = hist.length ? hist.reduce((mn, g) => g.points < mn.points ? g : mn, hist[0]) : null;

    // Biggest single-GW overall rank improvement
    let biggestRankClimb = 0;
    let biggestClimbGW = null;
    for (let i = 1; i < hist.length; i++) {
      const prevR = hist[i - 1].overall_rank || 0;
      const curR = hist[i].overall_rank || 0;
      if (prevR > 0 && curR > 0 && (prevR - curR) > biggestRankClimb) {
        biggestRankClimb = prevR - curR;
        biggestClimbGW = hist[i].event;
      }
    }

    const totalHitsCost = hist.reduce((s, g) => s + (g.event_transfers_cost || 0), 0);
    const totalTransfers = hist.reduce((s, g) => s + (g.event_transfers || 0), 0);
    const totalBenchPts = hist.reduce((s, g) => s + (g.points_on_bench || 0), 0);
    const currentRank = latest?.overall_rank || 0;
    const prevRank = prev?.overall_rank || 0;
    const rankDelta = (prevRank > 0 && currentRank > 0) ? (prevRank - currentRank) : 0;

    return {
      ...m,
      color: m.color || FAMILY.find(f => f.id === m.id)?.color || '#22d3ee',
      teamName: m.entry?.name || 'FPL Squad',
      hist,
      chips,
      latest,
      totalPts,
      gwPts,
      prevGwPts,
      gwGainVsPrev: gwPts - prevGwPts,
      avgPts,
      stdDev,
      bestGW,
      worstGW,
      biggestRankClimb,
      biggestClimbGW,
      totalHitsCost,
      totalTransfers,
      totalBenchPts,
      currentRank,
      rankDelta,
      bank: (latest?.bank || 0) / 10,
      squadValue: (latest?.value || 0) / 10,
      weeklyWins: 0,
    };
  }).sort((a, b) => b.totalPts - a.totalPts || b.gwPts - a.gwPts);

  // Compute weekly wins tally across all played GWs
  const maxEvent = Math.max(0, ...rows.flatMap(r => r.hist.map(g => g.event)));
  for (let ev = 1; ev <= maxEvent; ev++) {
    let topScore = -Infinity;
    rows.forEach(r => {
      const g = r.hist.find(x => x.event === ev);
      if (g && g.points > topScore) topScore = g.points;
    });
    if (topScore > -Infinity) {
      rows.forEach(r => {
        const g = r.hist.find(x => x.event === ev);
        if (g && g.points === topScore) r.weeklyWins++;
      });
    }
  }

  const leaderPts = rows[0]?.totalPts || 0;
  rows.forEach((r, i) => {
    r.position = i + 1;
    r.gapToLeader = leaderPts - r.totalPts;
    r.gapToAbove = i === 0 ? 0 : (rows[i - 1].totalPts - r.totalPts);
  });

  return rows;
}

/* ---------- Dashboard Mini Standings ---------- */
function renderMiniLeaderboard() {
  const wrap = document.getElementById('mini-leaderboard');
  if (!wrap) return;
  const rows = computeFamilyAnalytics();
  if (!rows.length) {
    wrap.innerHTML = '<div class="empty">Sync to load Saliki Family standings</div>';
    return;
  }
  const medals = ['🏆', '🥈', '🥉', '4th', '5th'];
  wrap.innerHTML = rows.map((r, i) => `
    <div class="lb-row mini ${r.id === teamId ? 'me' : ''}" onclick="switchView('leaderboard')">
      <div class="lb-rank">${medals[i] || (i + 1)}</div>
      <div>
        <div class="lb-name">
          <span>${r.emoji || ''} ${escapeHtml(r.name)}</span>
          ${r.id === teamId ? '<span class="badge cyan" style="font-size:0.58rem">YOU</span>' : ''}
        </div>
        <div class="lb-teamname">${escapeHtml(r.teamName)} · ${r.gapToLeader === 0 ? 'Season Leader' : `-${r.gapToLeader} pts`}</div>
      </div>
      <div class="lb-stat" style="color:var(--cyan)">${r.totalPts}<small>Total</small></div>
      <div class="lb-stat">${r.gwPts}<small>GW${state.currentGW || ''}</small></div>
    </div>
  `).join('');
}

/* ==========================================================================
   7. SALIKI FAMILY LEAGUE FULL VIEW
   ========================================================================== */
function renderLeaderboard() {
  const rows = computeFamilyAnalytics();
  const gwLbl = document.getElementById('family-gw-label');
  if (gwLbl && state?.currentGW) {
    gwLbl.innerHTML = `<span class="badge cyan">After GW${state.currentGW}</span>`;
  }

  renderFamilyPodium(rows);
  renderMainFamilyTable(rows);
  renderFamilyChallenges(rows);
  renderWeeklyRoast(rows);
  renderBestAndWorstGW(rows);
  renderTrophyCabinet(rows);
  renderCaptainPicks().catch(e => console.warn('Captain scan skipped:', e));
}

function renderFamilyPodium(rows) {
  const wrap = document.getElementById('family-podium-container');
  if (!wrap) return;
  if (rows.length < 3) { wrap.innerHTML = ''; return; }

  const weeklyWinner = [...rows].sort((a, b) => b.gwPts - a.gwPts)[0];
  const top3 = [rows[0], rows[1], rows[2]];
  const icons = ['🏆', '🥈', '🥉'];
  const labels = ['1st Place · Season Leader', '2nd Place · Challenger', '3rd Place · Podium'];

  wrap.innerHTML = `
    <div class="podium-grid">
      ${top3.map((r, idx) => `
        <div class="podium-card place-${idx + 1}">
          <div class="podium-medal">${icons[idx]}</div>
          <div style="font-size:0.68rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:4px">${labels[idx]}</div>
          <div class="podium-name">${r.emoji || ''} ${escapeHtml(r.name)}</div>
          <div class="podium-team">${escapeHtml(r.teamName)} · ${escapeHtml(NICKNAMES[r.id] || '')}</div>
          <div class="podium-pts">${r.totalPts} <span style="font-size:0.85rem;font-weight:600;color:var(--muted)">pts</span></div>
          <div style="font-size:0.78rem;color:var(--text-secondary);margin-top:6px">
            GW${state.currentGW || ''}: <strong>${r.gwPts} pts</strong> · ${idx === 0 ? `+${rows[1].gapToAbove} ahead` : `-${r.gapToLeader} behind`}
          </div>
          ${r.id === weeklyWinner?.id ? `<div style="margin-top:8px"><span class="badge mint">⚡ GW${state.currentGW} Weekly Winner</span></div>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

function renderMainFamilyTable(rows) {
  const card = document.getElementById('leaderboard-card');
  if (!card) return;
  if (!rows.length) {
    card.innerHTML = '<div class="empty">Sync to load standings</div>';
    return;
  }

  const medals = ['🏆', '🥈', '🥉', '4', '5'];
  card.innerHTML = rows.map((r, i) => {
    const rankArrow = r.rankDelta > 0
      ? `<span style="color:var(--mint)">▲ ${(r.rankDelta / 1000).toFixed(0)}k</span>`
      : r.rankDelta < 0
        ? `<span style="color:var(--red)">▼ ${(Math.abs(r.rankDelta) / 1000).toFixed(0)}k</span>`
        : '—';
    const gapText = i === 0 ? 'Leader' : `-${r.gapToLeader} (Δ${r.gapToAbove})`;
    return `
      <div class="lb-row ${r.id === teamId ? 'me' : ''}">
        <div class="lb-rank">${medals[i] || (i + 1)}</div>
        <div>
          <div class="lb-name">
            <span>${r.emoji || ''} ${escapeHtml(r.name)}</span>
            <span class="badge" style="font-size:0.65rem">${escapeHtml(nicknameForManager(r.id, i === rows.length - 1))}</span>
            ${r.id === teamId ? '<span class="badge cyan" style="font-size:0.62rem">YOU</span>' : ''}
          </div>
          <div class="lb-teamname">
            ${escapeHtml(r.teamName)} · Avg <strong>${r.avgPts}</strong>/GW · Best <strong>${r.bestGW?.points || 0}</strong> (GW${r.bestGW?.event || '?'}) · Low <strong>${r.worstGW?.points || 0}</strong>
          </div>
        </div>
        <div class="lb-stat" style="color:var(--cyan)">${r.totalPts}<small>${gapText}</small></div>
        <div class="lb-stat">${r.gwPts}<small>This GW</small></div>
        <div class="lb-stat hide-mobile">${r.prevGwPts}<small>Prev GW</small></div>
        <div class="lb-stat hide-mobile">${r.weeklyWins}×<small>GW Wins</small></div>
        <div class="lb-stat hide-mobile">${fmtRank(r.currentRank)}<small>${rankArrow}</small></div>
      </div>
    `;
  }).join('');
}

function renderFamilyChallenges(rows) {
  const grid = document.getElementById('family-challenges-grid');
  if (!grid) return;
  if (!rows.length) { grid.innerHTML = ''; return; }

  const gw = state.currentGW || 1;
  const liveMap = liveDataCache[gw] || {};
  const elMap = FplData.getElementMap(state.bootstrap);

  // 1. Weekly Winner
  const weeklyWin = [...rows].sort((a, b) => b.gwPts - a.gwPts)[0];

  // 2. Highest Season GW Score
  const highestSeason = [...rows].filter(r => r.bestGW).sort((a, b) => b.bestGW.points - a.bestGW.points)[0];

  // 3. Most Consistent Manager (lowest StdDev)
  const mostConsistent = [...rows].filter(r => r.hist.length >= 2).sort((a, b) => a.stdDev - b.stdDev)[0];

  // 4. Biggest Rank Improvement
  const biggestClimber = [...rows].sort((a, b) => b.biggestRankClimb - a.biggestRankClimb)[0];

  // 5 & 6 & 7: This GW Best Captain, Worst Captain & Best Differential from current GW picks!
  let bestCapThisGW = null;
  let worstCapThisGW = null;
  let bestDiffThisGW = null;

  rows.forEach(r => {
    const picks = r.picks?.picks || [];
    picks.forEach(pk => {
      const el = elMap[pk.element];
      if (!el) return;
      const rawPts = liveMap[pk.element]?.stats?.total_points ?? pk.points ?? 0;
      const own = parseFloat(el.selected_by_percent) || 0;

      if (pk.is_captain) {
        const capPts = rawPts * (pk.multiplier || 2);
        if (!bestCapThisGW || capPts > bestCapThisGW.pts) {
          bestCapThisGW = { manager: r, player: el.web_name, pts: capPts };
        }
        if (!worstCapThisGW || capPts < worstCapThisGW.pts) {
          worstCapThisGW = { manager: r, player: el.web_name, pts: capPts };
        }
      }

      if (pk.position <= 11 && own < 15.0) {
        if (!bestDiffThisGW || rawPts > bestDiffThisGW.pts || (rawPts === bestDiffThisGW.pts && own < bestDiffThisGW.own)) {
          bestDiffThisGW = { manager: r, player: el.web_name, pts: rawPts, own };
        }
      }
    });
  });

  // 8. Wooden Spoon holder
  const spoonHolder = rows[rows.length - 1];

  const awards = [
    {
      icon: '⚡', title: `GW${gw} Weekly Winner`,
      winner: `${weeklyWin.emoji} ${weeklyWin.name}`,
      metric: `${weeklyWin.gwPts} pts in GW${gw}`,
      desc: `Top scorer across the Saliki family this matchweek.`,
    },
    {
      icon: '👑', title: `GW${gw} Best Captain Choice`,
      winner: bestCapThisGW ? `${bestCapThisGW.manager.emoji} ${bestCapThisGW.manager.name}` : '—',
      metric: bestCapThisGW ? `${bestCapThisGW.player} (${bestCapThisGW.pts} pts)` : 'Awaiting picks',
      desc: 'Highest captaincy return in the current gameweek.',
    },
    {
      icon: '💎', title: `GW${gw} Best Differential`,
      winner: bestDiffThisGW ? `${bestDiffThisGW.manager.emoji} ${bestDiffThisGW.manager.name}` : '—',
      metric: bestDiffThisGW ? `${bestDiffThisGW.player} — ${bestDiffThisGW.pts} pts (${bestDiffThisGW.own.toFixed(1)}%)` : 'No <15% starter',
      desc: 'Best low-owned (<15%) starting XI masterstroke this GW.',
    },
    {
      icon: '🚀', title: 'Highest Single-GW Record',
      winner: highestSeason ? `${highestSeason.emoji} ${highestSeason.name}` : '—',
      metric: highestSeason ? `${highestSeason.bestGW.points} pts (GW${highestSeason.bestGW.event})` : '—',
      desc: 'All-time season high gameweek score in the family.',
    },
    {
      icon: '🎯', title: 'Most Consistent Manager',
      winner: mostConsistent ? `${mostConsistent.emoji} ${mostConsistent.name}` : '—',
      metric: mostConsistent ? `±${mostConsistent.stdDev} pts StdDev (Avg ${mostConsistent.avgPts})` : '—',
      desc: 'Lowest week-to-week volatility across the season.',
    },
    {
      icon: '📈', title: 'Biggest Single-GW Rank Climb',
      winner: biggestClimber?.biggestRankClimb ? `${biggestClimber.emoji} ${biggestClimber.name}` : '—',
      metric: biggestClimber?.biggestRankClimb ? `+${biggestClimber.biggestRankClimb.toLocaleString()} places (GW${biggestClimber.biggestClimbGW})` : '—',
      desc: 'Largest green-arrow leap in overall FPL rank.',
    },
    {
      icon: '💀', title: `GW${gw} Toughest Captain Call`,
      winner: worstCapThisGW ? `${worstCapThisGW.manager.emoji} ${worstCapThisGW.manager.name}` : '—',
      metric: worstCapThisGW ? `${worstCapThisGW.player} (${worstCapThisGW.pts} pts)` : '—',
      desc: 'Armband heartbreak of the week.',
    },
    {
      icon: '🥄', title: 'Current Wooden Spoon Watch',
      winner: `${spoonHolder.emoji} ${spoonHolder.name}`,
      metric: `${spoonHolder.totalPts} pts ("${nicknameForManager(spoonHolder.id, true)}")`,
      desc: `${spoonHolder.gapToAbove} pts behind 4th place — comeback loading!`,
    },
  ];

  grid.innerHTML = awards.map(a => `
    <div class="award-card">
      <div class="award-title">${a.icon} ${escapeHtml(a.title)}</div>
      <div class="award-winner">${escapeHtml(a.winner)}</div>
      <div class="award-metric">${escapeHtml(a.metric)}</div>
      <div class="award-desc">${escapeHtml(a.desc)}</div>
    </div>
  `).join('');
}

/* ---------- Upgraded Friendly Family Roast & WhatsApp Generator ---------- */
function renderWeeklyRoast(rowsInput = null) {
  const el = document.getElementById('weekly-roast');
  if (!el) return;
  const rows = rowsInput || computeFamilyAnalytics();
  if (!rows.length) {
    el.innerHTML = '<div class="empty">Sync to generate this week\'s Saliki Family report</div>';
    return;
  }

  const gw = state.currentGW || 1;
  const lines = [];
  const push = (html, plain) => lines.push({ html, plain });

  const leader = rows[0];
  const second = rows[1];
  const last = rows[rows.length - 1];
  const weeklyKing = [...rows].sort((a, b) => b.gwPts - a.gwPts)[0];

  push(
    `🏆 <strong>${escapeHtml(nicknameForManager(leader.id, false))}</strong> (${escapeHtml(leader.name)}) leads the Saliki Family League on <strong>${leader.totalPts} pts</strong> — ${second ? `<strong>${second.gapToAbove} pts</strong> clear of ${escapeHtml(second.name.split(' ')[0])}` : ''}!`,
    `🏆 *${nicknameForManager(leader.id, false)}* (${leader.name}) leads the Saliki Family League on *${leader.totalPts} pts*${second ? ` (${second.gapToAbove} pts clear of ${second.name.split(' ')[0]})` : ''}!`
  );

  push(
    `⚡ <strong>GW${gw} Manager of the Week:</strong> ${weeklyKing.emoji} <strong>${escapeHtml(weeklyKing.name)}</strong> dropped <strong>${weeklyKing.gwPts} pts</strong>!`,
    `⚡ *GW${gw} Manager of the Week:* ${weeklyKing.emoji} *${weeklyKing.name}* (${weeklyKing.gwPts} pts)!`
  );

  rows.forEach((r, i) => {
    const isLast = i === rows.length - 1;
    const nick = nicknameForManager(r.id, isLast);
    const avgFpl = FplData.getGlobalAverageForGW(state.bootstrap, gw);
    const diffAvg = r.gwPts - avgFpl;
    const diffStr = diffAvg >= 0 ? `+${diffAvg} vs FPL avg` : `${diffAvg} vs FPL avg`;
    const benchPts = r.latest?.points_on_bench || 0;
    const hitCost = r.latest?.event_transfers_cost || 0;
    const usedChipObj = r.chips.find(c => c.event === gw);
    const chipNote = usedChipObj ? ` · Played ${CHIP_EMOJI[usedChipObj.name] || ''} ${CHIP_NAME[usedChipObj.name]}` : '';

    let quip;
    const seed = gw * 7 + i * 13 + r.gwPts;
    if (i === 0) quip = pickQuote(FRIENDLY_ROAST.leader, seed);
    else if (isLast) quip = pickQuote(FRIENDLY_ROAST.spoon, seed);
    else if (r.gwPts >= 75) quip = pickQuote(FRIENDLY_ROAST.elite, seed);
    else if (r.gwPts >= 55) quip = pickQuote(FRIENDLY_ROAST.good, seed);
    else if (r.gwPts >= 42) quip = pickQuote(FRIENDLY_ROAST.mid, seed);
    else quip = pickQuote(FRIENDLY_ROAST.low, seed);

    let extraTwist = '';
    if (benchPts >= 18) extraTwist += ` Left ${benchPts} pts stranded on the bench!`;
    if (hitCost > 0) extraTwist += ` Bold -${hitCost} pt hit taken.`;

    const medals = ['👑', '🥈', '🥉', '4️⃣', '🥄'];
    push(
      `${medals[i] || '•'} <strong>${escapeHtml(nick)}</strong> ${isLast ? `<span style="color:var(--muted)">(${escapeHtml(r.name)})</span>` : ''} — <strong>${r.totalPts} pts</strong> total · <strong>${r.gwPts} pts</strong> in GW${gw} (${diffStr}${chipNote})<br><span style="color:var(--muted);font-style:italic">"${escapeHtml(quip + extraTwist)}"</span>`,
      `${medals[i] || '•'} *${nick}*${isLast ? ` (${r.name})` : ''} — *${r.totalPts} pts* · *${r.gwPts} pts* GW${gw} (${diffStr}${chipNote})\n_"${quip}${extraTwist}"_`
    );
  });

  push(
    `<em style="color:var(--cyan)">${escapeHtml(pickQuote(FRIENDLY_ROAST.closer, gw))}</em>`,
    `_${pickQuote(FRIENDLY_ROAST.closer, gw)}_`
  );

  const fullText = `🔥 *SALIKI FAMILY LEAGUE — GW${gw} REPORT* 🔥\n\n` + lines.map(l => l.plain).join('\n\n') + `\n\n⚡ _Generated by FPL Command Center 2.0_`;
  const shortText = `🔥 *Saliki Family GW${gw}* 🔥\n👑 1st: ${leader.name} (${leader.totalPts} pts)\n⚡ GW Winner: ${weeklyKing.name} (${weeklyKing.gwPts} pts)\n🥄 Spoon Watch: ${last.name} (${last.totalPts} pts)`;

  window.__latestRoastFull = fullText;
  window.__latestRoastShort = shortText;

  el.innerHTML = `
    <div class="roast-header-row">
      <div class="roast-title">🔥 SALIKI FAMILY WEEKLY BANTER — GW${gw}</div>
      <div class="roast-btn-row">
        <button class="btn small primary" onclick="copyRoastText(window.__latestRoastFull)">📋 Copy WhatsApp Full</button>
        <button class="btn small" onclick="copyRoastText(window.__latestRoastShort)">✂️ Copy Summary</button>
        <button class="btn small" onclick="shareRoast(window.__latestRoastFull)">📤 Share</button>
        <button class="btn small" onclick="openNicknamesModal()">✏️ Nicknames</button>
      </div>
    </div>
    ${lines.map(l => `<div class="roast-line">${l.html}</div>`).join('')}
  `;
}

function copyRoastText(text) {
  if (!text) return;
  navigator.clipboard.writeText(text).then(
    () => toast('✅ Copied — ready to paste in WhatsApp!'),
    () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('✅ Copied to clipboard!'); }
      catch (e) { toast('Copy blocked by browser', true); }
      document.body.removeChild(ta);
    }
  );
}

function shareRoast(text) {
  if (navigator.share) {
    navigator.share({ title: 'Saliki Family League Report', text }).catch(() => {});
  } else {
    copyRoastText(text);
  }
}

function renderBestAndWorstGW(rows) {
  const bestCard = document.getElementById('best-gw-card');
  const worstCard = document.getElementById('worst-gw-card');
  if (bestCard) {
    const sortedBest = [...rows].filter(r => r.bestGW).sort((a, b) => b.bestGW.points - a.bestGW.points);
    bestCard.innerHTML = `<div style="padding:10px 14px;font-size:0.74rem;font-weight:700;color:var(--mint);border-bottom:1px solid var(--border)">🔥 PERSONAL SEASON HIGHS</div>` +
      sortedBest.map((r, i) => `
        <div class="lb-row mini">
          <div class="lb-rank">#${i + 1}</div>
          <div><div class="lb-name">${r.emoji} ${escapeHtml(r.name)}</div><div class="lb-teamname">Achieved in GW${r.bestGW.event}</div></div>
          <div class="lb-stat" style="color:var(--mint)">${r.bestGW.points} pts</div>
          <div class="lb-stat">GW${r.bestGW.event}</div>
        </div>
      `).join('');
  }
  if (worstCard) {
    const sortedWorst = [...rows].filter(r => r.worstGW).sort((a, b) => a.worstGW.points - b.worstGW.points);
    worstCard.innerHTML = `<div style="padding:10px 14px;font-size:0.74rem;font-weight:700;color:var(--red);border-bottom:1px solid var(--border)">❄️ TOUGHEST WEEKS SURVIVED</div>` +
      sortedWorst.map((r, i) => `
        <div class="lb-row mini">
          <div class="lb-rank">#${i + 1}</div>
          <div><div class="lb-name">${r.emoji} ${escapeHtml(r.name)}</div><div class="lb-teamname">Recorded in GW${r.worstGW.event}</div></div>
          <div class="lb-stat" style="color:var(--red)">${r.worstGW.points} pts</div>
          <div class="lb-stat">GW${r.worstGW.event}</div>
        </div>
      `).join('');
  }
}

function renderTrophyCabinet(rows) {
  const el = document.getElementById('trophy-cabinet');
  if (!el || !rows.length) return;

  const gwWinners = {};
  rows.forEach(r => {
    const chipMap = {};
    (r.chips || []).forEach(c => { chipMap[c.event] = c.name; });
    r.hist.forEach(g => {
      if (!gwWinners[g.event] || g.points > gwWinners[g.event].points) {
        gwWinners[g.event] = {
          event: g.event,
          points: g.points,
          name: r.name,
          emoji: r.emoji,
          chip: chipMap[g.event] || null,
        };
      }
    });
  });

  const list = Object.values(gwWinners).sort((a, b) => b.event - a.event);
  if (!list.length) {
    el.innerHTML = '<div class="empty">No completed gameweeks yet</div>';
    return;
  }

  el.innerHTML = `
    <div style="padding:12px 16px;border-bottom:1px solid var(--border);display:flex;gap:12px;flex-wrap:wrap;font-size:0.8rem">
      <strong style="color:var(--muted)">Weekly Titles Tally:</strong>
      ${[...rows].sort((a, b) => b.weeklyWins - a.weeklyWins).map(r =>
        `<span class="badge ${r.weeklyWins > 0 ? 'gold' : ''}">${r.emoji} ${escapeHtml(r.name.split(' ')[0])}: ${r.weeklyWins} 🏆</span>`
      ).join('')}
    </div>
    <div class="trophy-grid">
      ${list.map(w => `
        <div class="trophy-item">
          <div class="trophy-gw">GW${w.event}</div>
          <div>
            <div class="trophy-name">🏆 ${w.emoji || ''} ${escapeHtml(w.name.split(' ')[0])}</div>
            <div class="trophy-detail">${w.points} pts${w.chip ? ` · ${CHIP_EMOJI[w.chip] || ''} ${CHIP_NAME[w.chip]}` : ''}</div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

async function fetchSeasonCaptainRecords() {
  if (captainHistoryCache) return captainHistoryCache;
  if (!state?.bootstrap || !state.currentGW) return [];
  const elMap = FplData.getElementMap(state.bootstrap);
  const gws = [];
  for (let g = 1; g <= state.currentGW; g++) gws.push(g);

  await FplApi.runChunked(gws, async g => {
    if (!liveDataCache[g]) liveDataCache[g] = await FplApi.fetchLiveGW(g).catch(() => ({}));
  }, 4);

  const out = [];
  for (const m of FAMILY) {
    const picksPerGW = await FplApi.runChunked(gws, g => FplApi.fetchPicks(m.id, g).catch(() => null), 4);
    const seasonPicks = [];
    gws.forEach((g, idx) => {
      const pd = picksPerGW[idx];
      const cap = pd?.picks?.find(p => p.is_captain);
      if (!cap) return;
      const el = elMap[cap.element];
      if (!el) return;
      const raw = liveDataCache[g]?.[cap.element]?.stats?.total_points ?? cap.points ?? 0;
      const mult = cap.multiplier || (pd.active_chip === '3xc' ? 3 : 2);
      seasonPicks.push({ gw: g, player: el.web_name, points: raw * mult });
    });
    if (seasonPicks.length) {
      const sorted = [...seasonPicks].sort((a, b) => b.points - a.points);
      out.push({ ...m, best: sorted[0], worst: sorted[sorted.length - 1], avgCap: Number((seasonPicks.reduce((s, x) => s + x.points, 0) / seasonPicks.length).toFixed(1)) });
    }
  }
  captainHistoryCache = out;
  return out;
}

async function renderCaptainPicks() {
  const bestEl = document.getElementById('best-captain-card');
  const worstEl = document.getElementById('worst-captain-card');
  if (!bestEl || !worstEl || !state?.bootstrap) return;

  const records = await fetchSeasonCaptainRecords();
  if (!records.length) return;

  bestEl.innerHTML = [...records].sort((a, b) => b.best.points - a.best.points).map(r => `
    <div class="lb-row mini" style="grid-template-columns:46px 1fr 70px">
      <div class="lb-rank" style="font-size:0.78rem;color:var(--gold)">GW${r.best.gw}</div>
      <div><div class="lb-name">${escapeHtml(r.best.player)}</div><div class="lb-teamname">${r.emoji} ${escapeHtml(r.name.split(' ')[0])} · Avg © ${r.avgCap}</div></div>
      <div class="lb-stat" style="color:var(--gold)">${r.best.points} pts</div>
    </div>
  `).join('');

  worstEl.innerHTML = [...records].sort((a, b) => a.worst.points - b.worst.points).map(r => `
    <div class="lb-row mini" style="grid-template-columns:46px 1fr 70px">
      <div class="lb-rank" style="font-size:0.78rem;color:var(--red)">GW${r.worst.gw}</div>
      <div><div class="lb-name">${escapeHtml(r.worst.player)}</div><div class="lb-teamname">${r.emoji} ${escapeHtml(r.name.split(' ')[0])}</div></div>
      <div class="lb-stat" style="color:var(--red)">${r.worst.points} pts</div>
    </div>
  `).join('');
}

/* ==========================================================================
   9. STATISTICS, SEASON HISTORY & HEAD-TO-HEAD (H2H) ARENA
   ========================================================================== */
function setHistorySubTab(tab) {
  historySubTab = tab;
  document.querySelectorAll('[data-hist-tab]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-hist-tab') === tab);
  });
  ['personal', 'familyrace', 'h2h'].forEach(k => {
    const el = document.getElementById('history-sub-' + k);
    if (el) el.style.display = (k === tab) ? 'block' : 'none';
  });
  renderHistory();
}

function renderHistory() {
  if (!state?.familyData) return;
  if (historySubTab === 'personal') renderPersonalHistoryAnalytics();
  else if (historySubTab === 'familyrace') renderFamilyMultiComparison();
  else if (historySubTab === 'h2h') renderH2HArenaSetup();
}

function renderPersonalHistoryAnalytics() {
  const mine = state.familyData?.find(f => f.id === teamId);
  const gws = mine?.history?.current || [];
  const usedChips = mine?.history?.chips || [];

  const kpiWrap = document.getElementById('history-efficiency-kpis');
  const chartPoints = document.getElementById('chart-points');
  const chartRank = document.getElementById('chart-rank');
  const chartBench = document.getElementById('chart-bench-hits');
  const chipTracker = document.getElementById('chip-tracker');
  const tbody = document.querySelector('#gw-table tbody');

  if (!gws.length) {
    if (chartPoints) chartPoints.innerHTML = '<div class="empty">Sync to load season history charts</div>';
    return;
  }

  const totalPts = gws[gws.length - 1]?.total_points || 0;
  const avgScore = (gws.reduce((s, g) => s + g.points, 0) / gws.length).toFixed(1);
  const fplAvgMean = (gws.reduce((s, g) => s + FplData.getGlobalAverageForGW(state.bootstrap, g.event), 0) / gws.length).toFixed(1);
  const totalBench = gws.reduce((s, g) => s + (g.points_on_bench || 0), 0);
  const totalHits = gws.reduce((s, g) => s + (g.event_transfers_cost || 0), 0);
  const totalTr = gws.reduce((s, g) => s + (g.event_transfers || 0), 0);
  const variance = gws.reduce((acc, g) => acc + Math.pow(g.points - Number(avgScore), 2), 0) / gws.length;
  const stdDev = Math.sqrt(variance).toFixed(1);

  if (kpiWrap) {
    kpiWrap.innerHTML = `
      <div class="stat-card cyan"><div class="label">Avg Points / GW</div><div class="value">${avgScore}</div><div class="sub">FPL Global Avg: ${fplAvgMean}</div></div>
      <div class="stat-card mint"><div class="label">Consistency (StdDev)</div><div class="value">±${stdDev}</div><div class="sub">GW-to-GW volatility</div></div>
      <div class="stat-card gold"><div class="label">Bench Points Left</div><div class="value">${totalBench}</div><div class="sub">${(totalBench / gws.length).toFixed(1)} pts/GW on bench</div></div>
      <div class="stat-card pink"><div class="label">Transfer Hits Cost</div><div class="value">-${totalHits}</div><div class="sub">${totalTr} total season transfers</div></div>
    `;
  }

  // 1. Points vs FPL Average SVG Bar Chart
  if (chartPoints) {
    const maxP = Math.max(...gws.map(g => Math.max(g.points, FplData.getGlobalAverageForGW(state.bootstrap, g.event))), 10);
    const w = Math.max(560, gws.length * 42);
    const h = 210;
    const padB = 28, padT = 22;
    const plotH = h - padB - padT;
    const groupW = (w - 30) / gws.length;

    chartPoints.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" class="svg-chart">
        ${gws.map((g, i) => {
          const fplAvg = FplData.getGlobalAverageForGW(state.bootstrap, g.event);
          const x0 = 20 + i * groupW;
          const myH = Math.max(3, (g.points / maxP) * plotH);
          const avH = Math.max(3, (fplAvg / maxP) * plotH);
          const beatAvg = g.points >= fplAvg;
          return `
            <g>
              <rect x="${x0}" y="${padT + plotH - myH}" width="13" height="${myH}" rx="3" fill="${beatAvg ? '#22d3ee' : '#fb7185'}">
                <title>GW${g.event}: You ${g.points} pts</title>
              </rect>
              <rect x="${x0 + 15}" y="${padT + plotH - avH}" width="10" height="${avH}" rx="2" fill="#64748b" opacity="0.65">
                <title>GW${g.event}: FPL Avg ${fplAvg} pts</title>
              </rect>
              <text x="${x0 + 6}" y="${padT + plotH - myH - 5}" text-anchor="middle" fill="#cbd5e1" font-size="10" font-weight="700">${g.points}</text>
              <text x="${x0 + 12}" y="${h - 8}" text-anchor="middle" fill="#8b9bb4" font-size="10">GW${g.event}</text>
            </g>
          `;
        }).join('')}
      </svg>
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:#22d3ee"></span>You (Beat Avg)</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#fb7185"></span>You (Below Avg)</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#64748b"></span>Official FPL Average</span>
      </div>
    `;
  }

  // 2. Overall Rank Progression SVG Line Chart (Top = Best Rank)
  if (chartRank) {
    const valid = gws.filter(g => g.overall_rank > 0);
    if (valid.length > 1) {
      const minR = Math.min(...valid.map(g => g.overall_rank));
      const maxR = Math.max(...valid.map(g => g.overall_rank));
      const w = 620, h = 210, padX = 36, padY = 26;
      const stepX = (w - padX * 2) / (valid.length - 1);
      const yFor = r => padY + ((r - minR) / Math.max(1, maxR - minR)) * (h - padY * 2);
      const poly = valid.map((g, i) => `${padX + i * stepX},${yFor(g.overall_rank)}`).join(' ');

      chartRank.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" class="svg-chart">
          <line x1="${padX}" y1="${padY}" x2="${w - padX}" y2="${padY}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="4 4"/>
          <line x1="${padX}" y1="${h - padY}" x2="${w - padX}" y2="${h - padY}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="4 4"/>
          <text x="${padX}" y="${padY - 7}" fill="#34d399" font-size="10" font-weight="700">Best: #${minR.toLocaleString()}</text>
          <text x="${padX}" y="${h - 6}" fill="#8b9bb4" font-size="10">Low: #${maxR.toLocaleString()}</text>
          <polyline fill="none" stroke="#34d399" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${poly}"/>
          ${valid.map((g, i) => {
            const cx = padX + i * stepX;
            const cy = yFor(g.overall_rank);
            return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="#22d3ee"><title>GW${g.event}: #${g.overall_rank.toLocaleString()}</title></circle>`;
          }).join('')}
        </svg>
      `;
    } else {
      chartRank.innerHTML = '<div class="empty">Need 2+ GWs for rank progression</div>';
    }
  }

  // 3. Bench Points & Hits Chart
  if (chartBench) {
    const maxB = Math.max(...gws.map(g => Math.max(g.points_on_bench || 0, g.event_transfers_cost || 0)), 12);
    const w = Math.max(540, gws.length * 38), h = 190, plotH = 130;
    const step = (w - 30) / gws.length;
    chartBench.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" class="svg-chart">
        ${gws.map((g, i) => {
          const x = 18 + i * step;
          const bh = ((g.points_on_bench || 0) / maxB) * plotH;
          const hh = ((g.event_transfers_cost || 0) / maxB) * plotH;
          return `
            <g>
              <rect x="${x}" y="${22 + plotH - bh}" width="12" height="${Math.max(2, bh)}" rx="2" fill="#fbbf24"><title>GW${g.event} Bench: ${g.points_on_bench || 0} pts</title></rect>
              ${hh > 0 ? `<rect x="${x + 14}" y="${22 + plotH - hh}" width="10" height="${hh}" rx="2" fill="#f43f5e"><title>GW${g.event} Hit: -${g.event_transfers_cost} pts</title></rect>` : ''}
              <text x="${x + 7}" y="${h - 8}" text-anchor="middle" fill="#8b9bb4" font-size="10">${g.event}</text>
            </g>
          `;
        }).join('')}
      </svg>
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:#fbbf24"></span>Bench Points</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#f43f5e"></span>Points Lost to Hits</span>
      </div>
    `;
  }

  // 4. Official Chip Performance & Active Season Windows (FIXED v13 bug!)
  if (chipTracker) {
    const windows = FplData.getSeasonChipWindows(state.bootstrap, usedChips, state.currentGW || 1);
    chipTracker.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">
        ${windows.map(w => {
          const gwRow = w.usedInGW ? gws.find(g => g.event === w.usedInGW) : null;
          const diffVsAvg = gwRow ? (gwRow.points - Number(avgScore)).toFixed(0) : null;
          return `
            <div class="tb-player-box" style="border-left:3px solid ${w.status === 'used' ? 'var(--gold)' : 'var(--mint)'}">
              <div style="font-weight:800;font-size:0.86rem">${w.emoji} ${escapeHtml(w.label)}</div>
              <div style="font-size:0.78rem;color:${w.status === 'used' ? 'var(--gold)' : 'var(--mint)'};margin-top:4px;font-weight:700">
                ${w.status === 'used'
                  ? `Used GW${w.usedInGW} · ${gwRow ? gwRow.points + ' pts' : ''} (${diffVsAvg >= 0 ? '+' : ''}${diffVsAvg} vs your avg)`
                  : w.status === 'expired' ? 'Expired' : 'Available'}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  // 5. Complete Ledger Table
  if (tbody) {
    const chipMap = {};
    usedChips.forEach(c => { chipMap[c.event] = `${CHIP_EMOJI[c.name] || ''} ${CHIP_NAME[c.name] || c.name}`; });
    tbody.innerHTML = [...gws].reverse().map(g => {
      const avg = FplData.getGlobalAverageForGW(state.bootstrap, g.event);
      const diff = g.points - avg;
      return `
        <tr>
          <td><strong>GW${g.event}</strong></td>
          <td class="num"><strong style="color:var(--cyan)">${g.points}</strong></td>
          <td class="num">${avg}</td>
          <td class="num" style="color:${diff >= 0 ? 'var(--mint)' : 'var(--red)'}">${diff >= 0 ? '+' + diff : diff}</td>
          <td class="num">${fmtRank(g.rank)}</td>
          <td class="num">${fmtRank(g.overall_rank)}</td>
          <td class="num">${g.points_on_bench || 0}</td>
          <td class="num">${g.event_transfers || 0}${g.event_transfers_cost ? ` <span style="color:var(--red)">(-${g.event_transfers_cost})</span>` : ''}</td>
          <td class="num">${fmt((g.bank || 0) / 10)}</td>
          <td class="num">${fmt((g.value || 0) / 10)}</td>
          <td>${chipMap[g.event] ? `<span class="badge gold">${escapeHtml(chipMap[g.event])}</span>` : '—'}</td>
        </tr>
      `;
    }).join('');
  }
}

/* ---------- 5-Manager Multi-Line Cumulative Points Race & Matrix ---------- */
function renderFamilyMultiComparison() {
  const rows = computeFamilyAnalytics();
  const raceWrap = document.getElementById('chart-family-race');
  const tableWrap = document.getElementById('family-efficiency-table');
  if (!rows.length || !raceWrap) return;

  const allEvents = [...new Set(rows.flatMap(r => r.hist.map(g => g.event)))].sort((a, b) => a - b);
  if (allEvents.length > 1) {
    const maxTotal = Math.max(...rows.map(r => r.totalPts), 50);
    const minTotal = Math.min(...rows.flatMap(r => r.hist.map(g => g.total_points || 0)), 0);
    const w = 780, h = 280, padX = 42, padY = 26;
    const stepX = (w - padX * 2) / (allEvents.length - 1);
    const yFor = val => (h - padY) - ((val - minTotal) / Math.max(1, maxTotal - minTotal)) * (h - padY * 2);

    const linesSvg = rows.map(r => {
      const pts = allEvents.map((ev, idx) => {
        const g = r.hist.find(x => x.event === ev);
        if (!g) return null;
        return `${padX + idx * stepX},${yFor(g.total_points)}`;
      }).filter(Boolean).join(' ');
      return `<polyline fill="none" stroke="${r.color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>`;
    }).join('');

    raceWrap.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" class="svg-chart">
        ${allEvents.map((ev, idx) => `<text x="${padX + idx * stepX}" y="${h - 6}" text-anchor="middle" fill="#8b9bb4" font-size="10">GW${ev}</text>`).join('')}
        ${linesSvg}
      </svg>
      <div class="chart-legend">
        ${rows.map(r => `<span class="legend-item"><span class="legend-swatch" style="background:${r.color}"></span>${escapeHtml(r.name)} (${r.totalPts} pts)</span>`).join('')}
      </div>
    `;
  }

  if (tableWrap) {
    tableWrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Manager</th>
            <th class="num">Total Pts</th>
            <th class="num">Avg / GW</th>
            <th class="num">Best GW</th>
            <th class="num">Worst GW</th>
            <th class="num">Consistency (±)</th>
            <th class="num">GW Wins</th>
            <th class="num">Transfers</th>
            <th class="num">Hit Cost</th>
            <th class="num">Bench Pts</th>
            <th class="num">Squad Value</th>
            <th>Chips Used</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td><strong style="color:${r.color}">${r.emoji} ${escapeHtml(r.name)}</strong></td>
              <td class="num"><strong>${r.totalPts}</strong></td>
              <td class="num">${r.avgPts}</td>
              <td class="num" style="color:var(--mint)">${r.bestGW?.points || 0} (GW${r.bestGW?.event || '?'})</td>
              <td class="num" style="color:var(--red)">${r.worstGW?.points || 0} (GW${r.worstGW?.event || '?'})</td>
              <td class="num">±${r.stdDev}</td>
              <td class="num">${r.weeklyWins}</td>
              <td class="num">${r.totalTransfers}</td>
              <td class="num" style="color:${r.totalHitsCost ? 'var(--red)' : 'var(--muted)'}">-${r.totalHitsCost}</td>
              <td class="num">${r.totalBenchPts}</td>
              <td class="num">${fmt(r.squadValue)}</td>
              <td>${r.chips.map(c => `<span class="badge gold" style="margin:1px">${CHIP_EMOJI[c.name] || ''}${CHIP_API_TO_SHORT[c.name] || c.name} (GW${c.event})</span>`).join(' ') || 'None'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }
}

/* ---------- Head-to-Head (H2H) Arena ---------- */
function renderH2HArenaSetup() {
  const presetsWrap = document.getElementById('h2h-preset-buttons');
  const selA = document.getElementById('h2h-select-a');
  const selB = document.getElementById('h2h-select-b');
  if (!selA || !selB) return;

  const presets = [
    { a: '1115676', b: '3719511', label: 'Adyb vs Yassine' },
    { a: '1115676', b: '3844150', label: 'Adyb vs Ismail' },
    { a: '1115676', b: '1115993', label: 'Adyb vs Youssef' },
    { a: '1115676', b: '6849321', label: 'Adyb vs Zakaria' },
  ];

  if (presetsWrap) {
    presetsWrap.innerHTML = presets.map(p => `
      <button class="btn small ${(h2hIdA === p.a && h2hIdB === p.b) ? 'primary' : ''}"
              onclick="selectH2HPair('${p.a}', '${p.b}')">⚔️ ${escapeHtml(p.label)}</button>
    `).join('');
  }

  const members = computeFamilyAnalytics();
  selA.innerHTML = members.map(m => `<option value="${m.id}" ${m.id === h2hIdA ? 'selected' : ''}>${m.emoji} ${escapeHtml(m.name)}</option>`).join('');
  selB.innerHTML = members.map(m => `<option value="${m.id}" ${m.id === h2hIdB ? 'selected' : ''}>${m.emoji} ${escapeHtml(m.name)}</option>`).join('');

  renderH2HArena();
}

function selectH2HPair(a, b) {
  h2hIdA = a;
  h2hIdB = b;
  renderH2HArenaSetup();
}

function renderH2HArena() {
  const selA = document.getElementById('h2h-select-a');
  const selB = document.getElementById('h2h-select-b');
  const out = document.getElementById('h2h-arena-output');
  if (!out) return;

  if (selA?.value) h2hIdA = selA.value;
  if (selB?.value) h2hIdB = selB.value;

  const rows = computeFamilyAnalytics();
  const mA = rows.find(r => r.id === h2hIdA);
  const mB = rows.find(r => r.id === h2hIdB);
  if (!mA || !mB) {
    out.innerHTML = '<div class="empty">Sync family data to compare managers.</div>';
    return;
  }

  let winsA = 0, winsB = 0, draws = 0;
  const allGws = [...new Set([...mA.hist.map(g => g.event), ...mB.hist.map(g => g.event)])].sort((a, b) => b - a);
  const battleRows = allGws.map(gw => {
    const pA = mA.hist.find(g => g.event === gw)?.points ?? 0;
    const pB = mB.hist.find(g => g.event === gw)?.points ?? 0;
    if (pA > pB) winsA++;
    else if (pB > pA) winsB++;
    else draws++;
    return { gw, pA, pB, diff: pA - pB };
  });

  const cmpMetrics = [
    { label: 'Total Season Points', a: mA.totalPts, b: mB.totalPts, higherBetter: true },
    { label: 'Weekly H2H Matchups Won', a: winsA, b: winsB, higherBetter: true },
    { label: 'Average GW Score', a: mA.avgPts, b: mB.avgPts, higherBetter: true },
    { label: 'Best Single GW', a: mA.bestGW?.points || 0, b: mB.bestGW?.points || 0, higherBetter: true },
    { label: 'Lowest Single GW', a: mA.worstGW?.points || 0, b: mB.worstGW?.points || 0, higherBetter: true },
    { label: 'Consistency (Lower StdDev = Better)', a: mA.stdDev, b: mB.stdDev, higherBetter: false },
    { label: 'Overall FPL Rank', a: mA.currentRank, b: mB.currentRank, higherBetter: false, fmtFn: fmtRank },
    { label: 'Points Lost to Hits', a: mA.totalHitsCost, b: mB.totalHitsCost, higherBetter: false, fmtFn: v => `-${v}` },
    { label: 'Bench Points Left', a: mA.totalBenchPts, b: mB.totalBenchPts, higherBetter: false },
    { label: 'Squad Value', a: mA.squadValue, b: mB.squadValue, higherBetter: true, fmtFn: fmt },
  ];

  out.innerHTML = `
    <div class="h2h-scoreboard">
      <div>
        <div style="font-size:1.25rem;font-weight:800;color:${mA.color}">${mA.emoji} ${escapeHtml(mA.name)}</div>
        <div style="font-size:0.8rem;color:var(--muted)">${escapeHtml(mA.teamName)}</div>
        <div style="font-size:2rem;font-weight:900;margin-top:8px">${winsA} <span style="font-size:0.8rem;color:var(--muted)">GW Wins</span></div>
      </div>
      <div>
        <div style="font-size:0.75rem;color:var(--muted);text-transform:uppercase;font-weight:700">Weekly H2H Record</div>
        <div style="font-size:1.5rem;font-weight:900;margin:6px 0">${winsA} – ${draws} – ${winsB}</div>
        <span class="badge cyan">${Math.abs(mA.totalPts - mB.totalPts)} pts overall gap</span>
      </div>
      <div>
        <div style="font-size:1.25rem;font-weight:800;color:${mB.color}">${mB.emoji} ${escapeHtml(mB.name)}</div>
        <div style="font-size:0.8rem;color:var(--muted)">${escapeHtml(mB.teamName)}</div>
        <div style="font-size:2rem;font-weight:900;margin-top:8px">${winsB} <span style="font-size:0.8rem;color:var(--muted)">GW Wins</span></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th class="num">${escapeHtml(mA.name.split(' ')[0])}</th><th style="text-align:center">Metric</th><th class="num">${escapeHtml(mB.name.split(' ')[0])}</th></tr>
          </thead>
          <tbody>
            ${cmpMetrics.map(m => {
              const aWins = m.higherBetter ? (m.a > m.b) : (m.a < m.b && m.a > 0);
              const bWins = m.higherBetter ? (m.b > m.a) : (m.b < m.a && m.b > 0);
              const f = m.fmtFn || (v => v);
              return `
                <tr>
                  <td class="num" style="${aWins ? 'color:var(--mint);font-weight:800' : ''}">${f(m.a)}</td>
                  <td style="text-align:center;color:var(--muted);font-weight:600">${m.label}</td>
                  <td class="num" style="${bWins ? 'color:var(--mint);font-weight:800' : ''}">${f(m.b)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="table-wrap" style="max-height:380px;overflow-y:auto">
        <table class="data-table">
          <thead>
            <tr><th>GW</th><th class="num">${escapeHtml(mA.name.split(' ')[0])}</th><th class="num">${escapeHtml(mB.name.split(' ')[0])}</th><th>Weekly Winner</th></tr>
          </thead>
          <tbody>
            ${battleRows.map(b => `
              <tr>
                <td><strong>GW${b.gw}</strong></td>
                <td class="num" style="${b.diff > 0 ? 'color:var(--mint);font-weight:800' : ''}">${b.pA}</td>
                <td class="num" style="${b.diff < 0 ? 'color:var(--mint);font-weight:800' : ''}">${b.pB}</td>
                <td>
                  ${b.diff > 0
                    ? `<span class="badge cyan">${escapeHtml(mA.name.split(' ')[0])} (+${b.diff})</span>`
                    : b.diff < 0
                      ? `<span class="badge mint">${escapeHtml(mB.name.split(' ')[0])} (+${Math.abs(b.diff)})</span>`
                      : '<span class="badge">Draw</span>'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
