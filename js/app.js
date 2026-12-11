/* Page code: fits the model from the shipped dataset, then draws every section. */
{
  'use strict';
  const { FACTORS } = WF;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const signed = (x, d = 1) => { const t = Math.abs(x).toFixed(d); return Number(t) === 0 ? t : (x > 0 ? '+' : '−') + t; };
  const pct = (x, d = 1) => (100 * x).toFixed(d) + '%';
  const seasonName = (y) => `${y - 1}-${String(y).slice(2)}`;
  const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  const INFO = {
    efg: { name: 'Shooting', off: 'Own shooting', def: 'Opponent shooting', say: ['shooting', 'shot defense'], unit: 'eFG%', what: 'Effective field goal %, which counts a three as 1.5 makes' },
    tov: { name: 'Turnovers', off: 'Own turnovers', def: 'Forced turnovers', say: ['taking care of the ball', 'forcing turnovers'], unit: 'TOV%', what: 'Turnovers per 100 plays' },
    orb: { name: 'Rebounding', off: 'Offensive boards', def: 'Defensive boards', say: ['offensive rebounding', 'defensive rebounding'], unit: 'of misses', what: 'Share of available rebounds won' },
    ftr: { name: 'Free throws', off: 'Own free throws', def: 'Opponent free throws', say: ['getting free throws', 'keeping opponents off the line'], unit: 'per FGA', what: 'Free throws made per field goal attempt' },
  };

  // ---- Fit everything from the shipped data ---------------------------------
  const history = WF.prepare(WF.toObjects(WF_HISTORY));
  const coef = WF.fit(history);
  const past = history.map((r) => WF.rate(coef, r));
  const check = WF.leaveOneSeasonOut(history);
  const ahead = WF.nextSeason(history, coef);
  const games = WF.toObjects(WF_GAMES);
  const lastSeason = Math.max(...games.map((g) => g.season));
  const blend = WF.shrinkage(games.filter((g) => g.season < lastSeason), 20);
  const gameData = WF.gameRows(games, past, blend);
  const odds = WF.fitLogit(gameData.filter((_, i) => games[i].season < lastSeason));
  const testRows = gameData.filter((_, i) => games[i].season === lastSeason);
  const test = WF.scoreLogit(odds, testRows);
  const recordPicks = WF.mean(testRows.map((r) => ((r.recordGap === 0 ? r.home === 1 : r.recordGap > 0) === (r.y === 1) ? 1 : 0)));
  const seasons = new Set(history.map((r) => r.season)).size;

  const S = { data: null, teams: [], sel: null, conf: 'All', side: 'net', sort: 'wf', dir: -1, home: null, away: null, adj: {}, slate: null };
  const nameOf = (id) => S.data.teams[id] || { name: 'Team ' + id, short: 'Team ' + id, abbr: '?' };
  const teamBy = (id) => S.teams.find((t) => t.id === id);
  // Franchises that changed names: [team id, last season under the old name, old name].
  const RENAMED = [[25, 2008, 'SuperSonics'], [3, 2013, 'New Orleans Hornets'], [30, 2014, 'Bobcats']];
  const oldName = (r) => (RENAMED.find(([id, last]) => id === r.id && r.season <= last) || [0, 0, nameOf(r.id).short])[2];

  // ---- Tooltip --------------------------------------------------------------
  const tip = $('tip');
  function showTip(x, y, title, lines) {
    const head = document.createElement('b'); head.textContent = title;
    tip.replaceChildren(head, ...lines.map(([k, v]) => {
      const d = document.createElement('div');
      for (const s of [k, v]) { const e = document.createElement('span'); e.textContent = s; d.append(e); }
      return d;
    }));
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = clamp(x + 16, 8, innerWidth - r.width - 8) + 'px';
    tip.style.top = (y + 18 + r.height > innerHeight ? Math.max(8, y - r.height - 14) : y + 18) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  // Shows the same tooltip for pointer and keyboard. lines() is read when needed.
  function tipOn(el, title, lines) {
    el.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, title, lines()));
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focus', () => { if (!el.matches(':focus-visible')) return; const r = el.getBoundingClientRect(); showTip(r.right, r.top, title, lines()); });
    el.addEventListener('blur', hideTip);
  }
  addEventListener('scroll', hideTip, { passive: true });

  // ---- Hero -----------------------------------------------------------------
  function drawHero() {
    const top = S.teams[0], best = (k) => S.teams.reduce((a, b) => (b[k] > a[k] ? b : a));
    const o = best('offenseTotal'), d = best('defenseTotal'), l = best('luck');
    const done = S.teams.every((t) => t.gp >= 72);
    $('headline').textContent = `The ${nameOf(top.id).short} ${done ? 'played' : 'are playing'} like a ${Math.round(top.wf)}-win team`;
    const facts = [
      ['Best offense', nameOf(o.id).name, `Worth ${signed(o.offenseTotal)} wins over a full season`],
      ['Best defense', nameOf(d.id).name, `Worth ${signed(d.defenseTotal)} wins over a full season`],
      ['Record most ahead of the stats', nameOf(l.id).name, `${l.w}-${l.l}, with the stats of a team that has won ${(l.w - l.luck).toFixed(1)}`],
    ];
    $('facts').innerHTML = facts.map(([k, n, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(n)}<span>${esc(v)}</span></dd></div>`).join('');
    drawCourt();
  }

  // Court markings in feet, 94 x 50, centred on (47, 25).
  const markings = (() => {
    const half = `<rect x="0" y="17" width="19" height="16" class="paint"/><path d="M0 17H19V33H0M19 19A6 6 0 0 1 19 31M19 19A6 6 0 0 0 19 31M0 3H14A23.750 23.750 0 0 1 14 47H0M4 22V28M4 21H5.250A4 4 0 0 1 5.250 29H4"/><circle cx="5.250" cy="25" r=".75"/>`;
    return `<g>${half}</g><g transform="translate(94 0) scale(-1 1)">${half}</g><path d="M47 0V50"/><circle cx="47" cy="25" r="6"/><circle cx="47" cy="25" r="2"/>`;
  })();
  const planks = Array.from({ length: 10 }, (_, i) => {
    const tone = ['#e2b47a', '#dcab6e', '#e6ba82', '#d8a668', '#e0b076'];
    const cut = (i * 7) % 24;
    return `<rect x="0" y="${i}" width="24" height="1" fill="${tone[i % 5]}"/><rect x="${cut}" y="${i}" width="11" height="1" fill="${tone[(i * 3 + 2) % 5]}"/><path d="M0 ${i}H24M${cut} ${i}v1M${(cut + 11) % 24} ${i}v1" stroke="#a8743a" stroke-width=".04"/>`;
  }).join('');

  function drawCourt() {
    const svg = $('court'), full = svg.clientWidth;
    if (!full || !S.teams.length) return;
    const tall = full < 560, left = tall ? 34 : 46, W = full - left, H = tall ? W * 1.72 : W * 50 / 94, foot = 28;
    const k = tall ? W / 50 : W / 94, ky = tall ? H / 94 : k;
    const span = Math.ceil((Math.max(...S.teams.flatMap((t) => [Math.abs(t.offenseTotal), Math.abs(t.defenseTotal)])) * 1.1) / 5) * 5;
    const xKey = tall ? 'defenseTotal' : 'offenseTotal', yKey = tall ? 'offenseTotal' : 'defenseTotal';
    const X = (v) => left + W / 2 + (v / span) * (W / 2), Y = (v) => H / 2 - (v / span) * (H / 2);
    svg.setAttribute('height', H + foot + 22);
    svg.setAttribute('viewBox', `0 0 ${full} ${H + foot + 22}`);

    const at = tall ? `matrix(0 ${ky} ${k} 0 ${left} 0)` : `translate(${left} 0) scale(${k})`;
    const ticks = [-20, -10, 0, 10, 20].filter((v) => Math.abs(v) < span);
    const word = { offenseTotal: 'offense', defenseTotal: 'defense' };
    const zones = tall
      ? [['Offense carries', 0, 0], ['Good at both', 1, 0], ['Weak at both', 0, 1], ['Defense carries', 1, 1]]
      : [['Defense carries them', 0, 0], ['Good at both ends', 1, 0], ['Weak at both ends', 0, 1], ['Offense carries them', 1, 1]];
    let s = `<defs><pattern id="wood" width="24" height="10" patternUnits="userSpaceOnUse">${planks}</pattern>
      <radialGradient id="shine" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".24"/><stop offset="1" stop-color="#7a4713" stop-opacity=".16"/></radialGradient></defs>
      <g transform="${at}"><rect width="94" height="50" fill="url(#wood)"/><rect width="94" height="50" fill="url(#shine)"/>
      <g fill="none" stroke="#fff" stroke-width=".32" stroke-opacity=".85">${markings.replaceAll('class="paint"', 'fill="#b9793a" fill-opacity=".42"')}<rect width="94" height="50" stroke-width=".5" stroke-opacity="1"/></g></g>
      <path d="${tall ? `M${X(0)} 0V${H}` : `M${left} ${Y(0)}H${left + W}`}" stroke="#fff" stroke-opacity=".5"/>`;
    for (const v of ticks) {
      const t = v ? signed(v, 0) : 'Avg';
      s += `<text class="tick" x="${X(v)}" y="${H + 20}" text-anchor="middle">${t}</text><text class="tick" x="${left - 8}" y="${Y(v) + 5}" text-anchor="end">${t}</text>`;
    }
    s += `<text class="tick" x="${left + W}" y="${H + 42}" text-anchor="end">Wins added by ${word[xKey]} →</text><text class="tick" x="0" y="${H + 42}">↑ Wins added by ${word[yKey]}</text>`;
    const boxes = [];
    for (const [t, r, b] of zones) {
      const x = r ? left + W - 10 : left + 10, y = b ? H - 11 : 21, w = t.length * 7.2;
      boxes.push([r ? x - w : x, y - 13, r ? x : x + w, y + 4]);
      s += `<text class="zone" x="${x}" y="${y}" text-anchor="${r ? 'end' : 'start'}">${t}</text>`;
    }

    // Labels go in the first free spot around each dot; the selected team is placed first.
    const R = tall ? 6 : 7, pts = S.teams.map((t) => ({ t, x: X(t[xKey]), y: Y(t[yKey]) }));
    for (const p of pts) boxes.push([p.x - R - 1, p.y - R - 1, p.x + R + 1, p.y + R + 1]);
    const hit = (a) => a[0] < left + 2 || a[2] > left + W - 2 || a[1] < 2 || a[3] > H - 2 || boxes.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
    for (const p of [...pts].sort((a, b) => (b.t.id === S.sel) - (a.t.id === S.sel))) {
      const w = p.t.abbr.length * 7.6 + 2, h = 13, g = R + 4;
      const spots = [[g, -h / 2], [-g - w, -h / 2], [-w / 2, -g - h + 1], [-w / 2, g - 1], [g - 3, -g - h + 5], [g - 3, g - 5], [-g - w + 3, -g - h + 5], [-g - w + 3, g - 5]];
      for (const [dx, dy] of spots) {
        const b = [p.x + dx, p.y + dy, p.x + dx + w, p.y + dy + h];
        if (hit(b)) continue;
        boxes.push(b); p.label = [b[0] + w / 2, b[3] - 1.5]; break;
      }
    }
    for (const p of pts) {
      const n = nameOf(p.t.id).name;
      s += `<g class="dot${p.t.id === S.sel ? ' on' : ''}" data-id="${p.t.id}" tabindex="0" role="button" aria-label="${esc(n)}: offense ${signed(p.t.offenseTotal)} wins, defense ${signed(p.t.defenseTotal)} wins"><circle cx="${p.x}" cy="${p.y}" r="14" fill="transparent"/><circle class="m" cx="${p.x}" cy="${p.y}" r="${R}"/></g>`;
      if (p.label) s += `<text class="name" x="${p.label[0]}" y="${p.label[1]}" text-anchor="middle">${esc(p.t.abbr)}</text>`;
    }
    svg.innerHTML = s;
    for (const g of svg.querySelectorAll('.dot')) {
      const t = teamBy(Number(g.dataset.id));
      tipOn(g, nameOf(t.id).name, () => [['Winning Factor', t.wf.toFixed(1)], ['Offense', signed(t.offenseTotal)], ['Defense', signed(t.defenseTotal)], ['Record', `${t.w}-${t.l}`]]);
      const open = () => { hideTip(); select(t.id); $('team').scrollIntoView(); };
      g.addEventListener('click', open);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    }
  }

  // ---- Rankings -------------------------------------------------------------
  function segmented(id, options, key) {
    $(id).innerHTML = options.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${S[key] === v}">${t}</button>`).join('');
    $(id).onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      S[key] = b.dataset.v;
      for (const x of $(id).children) x.setAttribute('aria-pressed', x === b);
      drawTable();
    };
  }
  const total = (t) => FACTORS.reduce((s, f) => s + t[S.side][f], 0);
  const COLS = [
    ['name', 'Team', (t) => nameOf(t.id).name, 1],
    ['record', 'Record', (t) => t.winPct, -1],
    ['wf', 'Winning Factor', (t) => t.wf, -1],
    ...FACTORS.map((f) => [f, INFO[f].name, (t) => t[S.side][f], -1]),
    ['total', 'All four', total, -1],
    ['luck', 'Vs. record', (t) => t.luck, -1],
  ];
  function drawTable() {
    const col = COLS.find((c) => c[0] === S.sort);
    const rank = new Map(S.teams.map((t, i) => [t.id, i + 1]));
    const rows = S.teams.filter((t) => S.conf === 'All' || t.conf === S.conf).sort((a, b) => { const x = col[2](a), y = col[2](b); return S.dir * (typeof x === 'string' ? x.localeCompare(y) : x - y); });
    const focused = document.activeElement && document.activeElement.dataset.sort;
    $('table').tHead.innerHTML = '<tr>' + COLS.map(([k, label]) => `<th scope="col"${k === 'name' ? ' class="t"' : ''}${k === S.sort ? ` aria-sort="${S.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${k}">${label}</button></th>`).join('') + '</tr>';
    const cap = Math.max(...S.teams.flatMap((t) => FACTORS.map((f) => Math.abs(t[S.side][f]))));
    const heat = (v) => `<td class="h ${v >= 0 ? 'up' : 'down'}"><span style="--p:${(68 * Math.min(1, Math.abs(v) / cap)).toFixed(0)}%">${signed(v)}</span></td>`;
    $('table').tBodies[0].innerHTML = rows.map((t) => `<tr${t.id === S.sel ? ' class="on"' : ''}><td class="t"><div><span class="rank">${rank.get(t.id)}</span><button type="button" data-id="${t.id}" aria-label="Open ${esc(nameOf(t.id).name)}"><span class="full">${esc(nameOf(t.id).name)}</span><span class="short">${esc(nameOf(t.id).short)}</span></button></div></td><td>${t.w}-${t.l}</td><td class="wf">${t.wf.toFixed(1)}</td>${FACTORS.map((f) => heat(t[S.side][f])).join('')}<td>${signed(total(t))}</td><td>${signed(t.luck)}</td></tr>`).join('');
    if (focused) $('table').querySelector(`[data-sort=${focused}]`).focus();
  }
  $('table').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sort) {
      const c = COLS.find((x) => x[0] === b.dataset.sort);
      S.dir = S.sort === c[0] ? -S.dir : c[3]; S.sort = c[0]; drawTable();
    } else { select(Number(b.dataset.id)); $('team').scrollIntoView(); }
  });

  // ---- Team -----------------------------------------------------------------
  // Value shown for a part, with its rank. Defensive boards read better as the share a team wins.
  function partStat(t, f, side) {
    const val = (x) => (side === 'off' ? x.own[f] : f === 'orb' ? 1 - x.opp.orb : x.opp[f]);
    const high = side === 'off' ? f !== 'tov' : f === 'tov' || f === 'orb';
    const mine = val(t), rank = 1 + S.teams.filter((x) => (high ? val(x) > mine : val(x) < mine)).length;
    return { text: f === 'ftr' ? mine.toFixed(3).replace(/^0/, '') : pct(mine), rank };
  }
  function drawTeam() {
    const t = teamBy(S.sel), n = nameOf(t.id);
    const parts = FACTORS.flatMap((f) => [{ f, side: 'off', v: t.offense[f] }, { f, side: 'def', v: t.defense[f] }]);
    const hi = parts.reduce((a, b) => (b.v > a.v ? b : a)), lo = parts.reduce((a, b) => (b.v < a.v ? b : a));
    const word = (p) => INFO[p.f].say[p.side === 'off' ? 0 : 1];
    $('teamPick').value = t.id;
    $('teamTitle').textContent = `${n.name}: ${t.wf.toFixed(1)}`;
    $('teamIntro').textContent = `${t.w}-${t.l}, ${ordinal(S.teams.indexOf(t) + 1)} in Winning Factor. ` +
      (hi.v > 0 ? `Their biggest strength is ${word(hi)} (${signed(hi.v)} wins)` : `No part of their game is above average`) +
      (lo.v < 0 ? ` and their biggest weakness is ${word(lo)} (${signed(lo.v)}).` : '.');
    const cap = Math.max(...S.teams.flatMap((x) => FACTORS.flatMap((f) => [Math.abs(x.offense[f]), Math.abs(x.defense[f])])));
    $('parts').innerHTML = FACTORS.map((f) => `<div class="factor"><h4>${INFO[f].name}</h4>${['off', 'def'].map((side) => {
      const v = side === 'off' ? t.offense[f] : t.defense[f], st = partStat(t, f, side);
      return `<div class="row" title="${esc(INFO[f].what)}"><span>${INFO[f][side]}<small>${st.text} ${INFO[f].unit === 'per FGA' ? 'per shot' : INFO[f].unit}, ${ordinal(st.rank)}</small></span><span class="bar ${v >= 0 ? 'up' : 'down'}"><i style="--w:${(48 * Math.abs(v) / cap).toFixed(1)}%"></i></span><b>${signed(v)}</b></div>`;
    }).join('')}</div>`).join('');
    $('comps').innerHTML = WF.comparables(t, past.filter((p) => p.season !== t.season), 4).map(({ row }) =>
      `<li><strong>${seasonName(row.season)} ${esc(oldName(row))}</strong><strong>${row.w}-${row.l}</strong><span>Offense ${signed(row.offenseTotal)}, defense ${signed(row.defenseTotal)}</span><span>Factor ${row.wf.toFixed(1)}</span></li>`).join('');
    $('trendTitle').textContent = `${n.short} season by season`;
    drawTrend(); drawWhatIf();
  }

  const MOVES = {
    efg: ['Shoot better', 3, 0.1, (o, d) => pct(o + d) + ' eFG%'],
    tov: ['Commit fewer turnovers', 3, 0.1, (o, d) => pct(o - d) + ' TOV%'],
    orb: ['Win more offensive boards', 6, 0.2, (o, d) => pct(o + d) + ' of misses'],
    ftr: ['Make more free throws', 6, 0.2, (o, d) => (100 * (o + d)).toFixed(1) + ' per 100 shots'],
  };
  $('sliders').innerHTML = FACTORS.map((f) => `<div class="slide"><label for="wi-${f}"><span>${MOVES[f][0]}<em id="wv-${f}"></em></span></label><input type="range" id="wi-${f}" min="${-MOVES[f][1]}" max="${MOVES[f][1]}" step="${MOVES[f][2]}" value="0"></div>`).join('');
  function drawWhatIf() {
    const t = teamBy(S.sel);
    let gain = 0;
    for (const f of FACTORS) {
      const d = (S.adj[f] || 0) / 100;
      gain += WF.GAMES * coef[f] * d;
      $('wi-' + f).value = S.adj[f] || 0;
      $('wv-' + f).textContent = MOVES[f][3](t.own[f], d);
      $('wi-' + f).setAttribute('aria-valuetext', $('wv-' + f).textContent);
    }
    const wf = t.wf + gain, rank = 1 + S.teams.filter((x) => x.id !== t.id && x.wf > wf).length;
    $('wiOut').textContent = wf.toFixed(1);
    $('wiNote').textContent = Math.abs(gain) < 0.05 ? `expected wins, ${ordinal(rank)} in the league. Move a slider.` : `expected wins, ${signed(gain)} and ${ordinal(rank)} in the league`;
  }
  $('sliders').addEventListener('input', (e) => { S.adj[e.target.id.slice(3)] = Number(e.target.value); drawWhatIf(); });
  $('wiReset').addEventListener('click', () => { S.adj = {}; drawWhatIf(); });

  function drawTrend() {
    const svg = $('trend'), W = svg.clientWidth, H = 260, L = 30, B = 26, T = 8, Rt = 44;
    if (!W || !S.teams.length) return;
    const now = teamBy(S.sel), rows = [...past.filter((r) => r.id === S.sel && r.season !== now.season), now].sort((a, b) => a.season - b.season);
    const x0 = rows[0].season, x1 = rows[rows.length - 1].season;
    const X = (s) => L + ((s - x0) / (x1 - x0)) * (W - L - Rt), Y = (v) => T + (1 - v / 82) * (H - T - B);
    const line = (f) => rows.map((r, i) => `${i && rows[i - 1].season === r.season - 1 ? 'L' : 'M'}${X(r.season).toFixed(1)} ${Y(f(r)).toFixed(1)}`).join('');
    const act = (r) => r.winPct * 82, fac = (r) => clamp(r.wf, 0, 82), step = W < 480 ? 8 : 4;
    const ends = [[fac(now), 's1', now.wf.toFixed(0)], [act(now), 's2', act(now).toFixed(0)]], close = Math.abs(Y(ends[0][0]) - Y(ends[1][0])) < 16;
    svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('aria-label', `${nameOf(S.sel).name} expected and actual wins by season, ${seasonName(x0)} to ${seasonName(x1)}`);
    svg.innerHTML = [0, 20, 41, 60, 82].map((v) => `<line class="${v === 41 || !v ? 'zero' : 'grid'}" x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${v}</text>`).join('') +
      rows.filter((r) => (r.season - x0) % step === 0).map((r) => `<text x="${X(r.season)}" y="${H - 4}" text-anchor="${r.season === x0 ? 'start' : 'middle'}">${r.season === x0 || W > 620 ? seasonName(r.season) : "'" + String(r.season).slice(2)}</text>`).join('') +
      `<line id="cross" class="zero" y1="${T}" y2="${H - B}" visibility="hidden"/>` +
      [[act, 's2'], [fac, 's1']].map(([f, c]) => `<path d="${line(f)}" fill="none" stroke="var(--${c})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('') +
      ends.map(([v, c]) => `<circle cx="${X(now.season)}" cy="${Y(v)}" r="5" fill="var(--${c})" stroke="var(--tint)" stroke-width="2"/>`).reverse().join('') +
      ends.filter((_, i) => !(close && i)).map(([v, , t]) => `<text x="${X(now.season) + 11}" y="${Y(v) + 5}" style="fill:var(--ink);font-weight:600">${t}</text>`).join('') +
      `<rect x="${L}" y="0" width="${W - L}" height="${H}" fill="transparent"/>`;
    svg.onpointermove = (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      const r = rows.reduce((a, b) => (Math.abs(X(b.season) - px) < Math.abs(X(a.season) - px) ? b : a));
      const c = $('cross'); c.setAttribute('x1', X(r.season)); c.setAttribute('x2', X(r.season)); c.setAttribute('visibility', 'visible');
      showTip(e.clientX, e.clientY, seasonName(r.season), [['Winning Factor', r.wf.toFixed(1)], ['Wins per 82', act(r).toFixed(1)], ['Record', `${r.w}-${r.l}`]]);
    };
    svg.onpointerleave = () => { hideTip(); $('cross').setAttribute('visibility', 'hidden'); };
  }

  function select(id) {
    S.sel = id; S.adj = {}; S.picked = true;
    drawCourt(); drawTable(); drawTeam();
  }
  $('teamPick').addEventListener('change', (e) => select(Number(e.target.value)));

  // ---- Matchups -------------------------------------------------------------
  const chance = (h, a, neutral) => WF.winProb(odds, WF.steady(h.wf, h.gp, blend) - WF.steady(a.wf, a.gp, blend), neutral ? 0 : 1);
  function drawVersus() {
    const h = teamBy(S.home), a = teamBy(S.away);
    $('home').value = S.home; $('away').value = S.away;
    if (h === a) { $('versus').innerHTML = '<p class="note">Pick two different teams to compare them.</p>'; return; }
    const p = Math.round(100 * chance(h, a, $('neutral').checked)), gaps = FACTORS.map((f) => [f, h.net[f] - a.net[f]]);
    const cap = Math.max(...gaps.map((g) => Math.abs(g[1])), 5), hn = nameOf(h.id).short, an = nameOf(a.id).short;
    $('versus').innerHTML = `<div class="sides"><div><strong>${100 - p}%</strong>${esc(nameOf(a.id).name)}</div><div><strong>${p}%</strong>${esc(nameOf(h.id).name)}</div></div>
      <div class="split" style="--a:${100 - p};--b:${p}"><i></i><i></i></div>
      <div class="gap"><h3>Where the gap comes from, in wins per 82</h3>${gaps.map(([f, v]) => `<div class="row"><span>${INFO[f].name}</span><span class="bar ${v >= 0 ? 'up' : 'down'}"><i style="--w:${(48 * Math.abs(v) / cap).toFixed(1)}%"></i></span><b>${Math.abs(v) < 0.05 ? 'Even' : `${esc(v > 0 ? hn : an)} +${Math.abs(v).toFixed(1)}`}</b></div>`).join('')}</div>`;
  }
  for (const k of ['home', 'away']) $(k).addEventListener('change', (e) => { S[k] = Number(e.target.value); S.paired = true; drawVersus(); });
  $('neutral').addEventListener('change', drawVersus);

  function drawSlate() {
    const box = $('slate'), list = (S.slate || []).filter((g) => teamBy(g.home) && teamBy(g.away));
    if (!list.length) { box.innerHTML = `<p class="note">${S.slate ? 'No games on the schedule right now.' : 'The schedule loads from the live feed, which isn\'t reachable here. You can still compare any two teams.'}</p>`; return; }
    const day = new Date(list[0].date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    $('slateTitle').textContent = `Games on ${day}`;
    box.innerHTML = list.map((g, i) => {
      const h = teamBy(g.home), a = teamBy(g.away), p = Math.round(100 * chance(h, a, g.neutral)), fav = p >= 50 ? h : a;
      const when = g.state === 'pre' ? new Date(g.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : `${g.detail}, ${g.awayPts}-${g.homePts}`;
      return `<button type="button" class="game" data-i="${i}"><strong>${esc(nameOf(a.id).short)} ${g.neutral ? 'vs.' : 'at'} ${esc(nameOf(h.id).short)}</strong><span>${esc(nameOf(fav.id).short)} ${Math.max(p, 100 - p)}% to win. ${esc(when)}${g.neutral ? ', neutral floor' : ''}</span></button>`;
    }).join('');
    box.onclick = (e) => {
      const b = e.target.closest('.game'); if (!b) return;
      const g = list[b.dataset.i]; S.home = g.home; S.away = g.away; S.paired = true; $('neutral').checked = g.neutral; drawVersus();
    };
  }

  // ---- Model ----------------------------------------------------------------
  function drawModel() {
    $('modelIntro').textContent = `Dean Oliver's Four Factors cover almost everything that decides a game. A linear regression over ${history.length} team-seasons measures how much an edge in each one moves win percentage. Those weights turn this season's box scores into expected wins.`;
    $('stats').innerHTML = [
      [pct(check.r2, 0), 'of the variation in wins explained, on seasons the model never saw'],
      [check.mae.toFixed(1) + ' wins', 'average miss over an 82-game season'],
      [seasons + ' seasons', `of data, ${seasonName(Math.min(...history.map((r) => r.season)))} to ${seasonName(Math.max(...history.map((r) => r.season)))}`],
    ].map(([v, k]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const w = FACTORS.map((f) => ({ f, sd: WF.GAMES * coef[f] * WF.sd(history.map((r) => r.edge[f])), point: (WF.GAMES * coef[f]) / 100 }));
    const top = Math.max(...w.map((x) => x.sd));
    const unit = { efg: 'One extra point of eFG%', tov: 'One fewer turnover per 100 plays', orb: 'One more rebound per 100 misses', ftr: 'One more free throw per 100 shots' };
    $('weights').innerHTML = w.map((x) => `<div class="weight"><p><span>${INFO[x.f].name}</span><b>${x.sd.toFixed(1)} wins</b></p><i style="--w:${(100 * x.sd) / top}%"></i><small>${unit[x.f]} is worth ${x.point.toFixed(1)} wins</small></div>`).join('');
    $('calib').tBodies[0].innerHTML = test.bins.filter((b) => b.n).map((b) => `<tr><td>${b.lo ? `${100 * b.lo}${b.hi > 1 ? '% or more' : ' to ' + Math.round(100 * b.hi) + '%'}` : `Under ${100 * b.hi}%`}</td><td>${b.n}</td><td>${pct(b.said, 0)}</td><td>${pct(b.won, 0)}</td></tr>`).join('');
    $('calibNote').textContent = `Fitted on the two seasons before, then tested on all ${test.n.toLocaleString('en-US')} games of ${seasonName(lastSeason)}. It picked ${pct(test.accuracy, 0)} of winners.`;
    const gap = ahead.factor - ahead.record;
    $('limits').innerHTML = [
      `That ${pct(test.accuracy, 0)} uses full-season ratings, so it knows more than you would before tip-off. Simply picking the team with the better record scores ${pct(recordPicks, 0)} on the same games.`,
      Math.abs(gap) < 0.02
        ? `It explains the season in front of it. It's no better than a team's record at predicting the next one: both correlate at about ${ahead.factor.toFixed(2)} with next year's win percentage.`
        : `Its correlation with next season's win percentage is ${ahead.factor.toFixed(2)}, against ${ahead.record.toFixed(2)} for a team's record.`,
      `It rates teams, not players, so an injury or a trade shows up only once the box scores change.`,
      `Early in a season a few hot shooting nights move the numbers a lot. Matchup odds allow for this by blending in ${Math.round(blend)} games of league-average play.`,
    ].map((t) => `<li>${t}</li>`).join('');
    drawFit();
  }
  function drawFit() {
    const svg = $('fit'), W = svg.clientWidth, H = clamp(W * 0.72, 260, 400), L = 34, B = 44, T = 22;
    if (!W) return;
    const X = (v) => L + (v / 82) * (W - L - 10), Y = (v) => T + (1 - v / 82) * (H - T - B);
    const pts = check.pred.map((p) => ({ r: p.row, e: p.pred * 82, a: p.row.winPct * 82 })).map((p) => ({ ...p, x: X(p.e), y: Y(p.a) }));
    svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = [0, 20, 40, 60, 80].map((v) => `<line class="grid" x1="${L}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${v}</text><text x="${X(v)}" y="${H - 24}" text-anchor="middle">${v}</text>`).join('') +
      `<text x="0" y="12">Actual wins per 82</text><text x="${W - 10}" y="${H - 3}" text-anchor="end">Predicted wins per 82</text>` +
      `<line class="zero" x1="${X(0)}" y1="${Y(0)}" x2="${X(82)}" y2="${Y(82)}"/>` + pts.map((p) => `<circle class="p" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4"/>`).join('') +
      `<circle id="near" r="6" fill="var(--s1)" stroke="var(--tint)" stroke-width="2" visibility="hidden"/><rect width="${W}" height="${H}" fill="transparent"/>`;
    const ring = svg.querySelector('#near');
    svg.onpointermove = (e) => {
      const b = svg.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top, d = (p) => (p.x - mx) ** 2 + (p.y - my) ** 2;
      const p = pts.reduce((m, q) => (d(q) < d(m) ? q : m));
      if (d(p) > 900) { hideTip(); ring.setAttribute('visibility', 'hidden'); return; }
      ring.setAttribute('cx', p.x); ring.setAttribute('cy', p.y); ring.setAttribute('visibility', 'visible');
      showTip(e.clientX, e.clientY, `${seasonName(p.r.season)} ${oldName(p.r)}`, [['Predicted', p.e.toFixed(1)], ['Actual', p.a.toFixed(1)], ['Record', `${p.r.w}-${p.r.l}`]]);
    };
    svg.onpointerleave = () => { hideTip(); ring.setAttribute('visibility', 'hidden'); };
  }
  if (window.top !== window) $('csv').parentElement.hidden = true; // embedded frames block downloads
  $('csv').addEventListener('click', () => {
    const text = [WF_HISTORY.fields, ...WF_HISTORY.rows].map((r) => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = 'nba-team-seasons.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---- Load -----------------------------------------------------------------
  function use(data) {
    S.data = data;
    S.teams = WF.prepare(WF.toObjects(data)).map((t) => WF.rate(coef, t)).sort((a, b) => b.wf - a.wf);
    if (!S.picked) S.sel = S.teams[0].id;
    if (!S.paired) { S.home = S.teams[0].id; S.away = S.teams[1].id; }
    const options = [...S.teams].sort((a, b) => nameOf(a.id).name.localeCompare(nameOf(b.id).name)).map((t) => `<option value="${t.id}">${esc(nameOf(t.id).name)}</option>`).join('');
    for (const id of ['teamPick', 'home', 'away']) $(id).innerHTML = options;
    showStatus();
    drawHero(); drawTable(); drawTeam(); drawVersus(); drawSlate();
  }
  function showStatus() {
    const when = new Date(S.data.taken), count = S.teams.reduce((s, t) => s + t.gp, 0) / 2;
    const stamp = S.data.live ? `live at ${when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : `saved ${when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    $('status').textContent = `${seasonName(S.teams[0].season)}, ${Math.round(count).toLocaleString('en-US')} games, ${stamp}`;
  }

  // Keep up with games: check again every five minutes while the page is on screen, and when
  // someone comes back to it. A failed check leaves the last good numbers in place.
  const EVERY = 5 * 60 * 1000;
  let checked = 0, checking = false;
  async function refresh() {
    if (checking || document.hidden || Date.now() - checked < EVERY - 1000) return;
    checking = true; checked = Date.now();
    const [stats, slate] = await Promise.allSettled([WF_LIVE.current(), WF_LIVE.games()]);
    checking = false;
    if (slate.status === 'fulfilled' && JSON.stringify(slate.value) !== JSON.stringify(S.slate)) { S.slate = slate.value; drawSlate(); }
    if (stats.status === 'fulfilled') {
      const same = S.data.live && JSON.stringify(stats.value.rows) === JSON.stringify(S.data.rows);
      if (same) { S.data.taken = stats.value.taken; showStatus(); } else use(stats.value);
    } else console.info('Keeping the stats already shown:', stats.reason.message);
  }

  const me = window.WF_CONFIG || {}, web = (u) => /^https?:\/\//.test(u || '');
  if (me.name || web(me.linkedin) || web(me.github)) {
    $('author').innerHTML = [me.name && `Built by ${esc(me.name)}`, web(me.linkedin) && `<a href="${esc(me.linkedin)}">LinkedIn</a>`, web(me.github) && `<a href="${esc(me.github)}">Code on GitHub</a>`].filter(Boolean).join(' &middot; ');
    $('author').hidden = false;
  }

  segmented('conf', [['All', 'All'], ['East', 'East'], ['West', 'West']], 'conf');
  segmented('side', [['net', 'Both'], ['offense', 'Offense'], ['defense', 'Defense']], 'side');
  use({ ...WF_SNAPSHOT, live: false });
  drawModel();
  refresh();
  setInterval(refresh, EVERY);
  document.addEventListener('visibilitychange', refresh);

  let width = innerWidth;
  const onSize = new ResizeObserver(() => { if (innerWidth !== width) { width = innerWidth; drawCourt(); drawTrend(); drawFit(); } });
  onSize.observe(document.documentElement);
  document.fonts?.ready.then(drawCourt);
}
