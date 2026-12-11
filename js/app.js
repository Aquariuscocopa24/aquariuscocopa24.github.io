/* Page code: fits the model from the shipped dataset, then draws every section. */
{
  'use strict';
  const { FACTORS } = WF;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const signed = (x, d = 1) => { const t = Math.abs(x).toFixed(d); return Number(t) === 0 ? t : (x > 0 ? '+' : '−') + t; };
  const wins = (x) => (x < -0.05 ? '−' : '') + Math.abs(x).toFixed(1);
  const pct = (x, d = 1) => (100 * x).toFixed(d) + '%';
  const seasonName = (y) => `${y - 1}-${String(y).slice(2)}`;
  const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  const INFO = {
    efg: { name: 'Shooting', off: 'Own shooting', def: 'Opponent shooting', say: ['shooting', 'shot defense'], stat: (x) => pct(x) + ' made' },
    tov: { name: 'Turnovers', off: 'Own turnovers', def: 'Forced turnovers', say: ['taking care of the ball', 'forcing turnovers'], stat: (x) => (100 * x).toFixed(1) + ' per 100 plays' },
    orb: { name: 'Rebounding', off: 'Offensive boards', def: 'Defensive boards', say: ['offensive rebounding', 'defensive rebounding'], stat: (x) => pct(x) + ' of chances' },
    ftr: { name: 'Free throws', off: 'Own free throws', def: 'Opponent free throws', say: ['getting free throws', 'keeping opponents off the line'], stat: (x) => (100 * x).toFixed(1) + ' made per 100 shots' },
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
  const pastPlayers = WF_PLAYER.prepare(WF.toObjects(WF_PLAYERS), history);
  const playerModel = WF_PLAYER.learn(pastPlayers, history, coef);
  const careers = new Map();
  for (const p of WF_PLAYER.rate(playerModel, pastPlayers, history, coef)) { if (!careers.has(p.id)) careers.set(p.id, []); careers.get(p.id).push(p); }

  const avg = (p, k) => (p[k] / p.gp).toFixed(1);
  const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const SKILLS = ['scoring', 'passing', 'rebounding', 'defense'];
  const PARTS = [
    ['minutes', 'Playing time', (p) => `${avg(p, 'min')} minutes a game, ${p.gp} game${p.gp === 1 ? '' : 's'}`],
    ['scoring', 'Scoring', (p) => `${avg(p, 'pts')} points a game`],
    ['passing', 'Passing', (p) => `${avg(p, 'ast')} assists, ${avg(p, 'tov')} turnovers`],
    ['rebounding', 'Rebounding', (p) => `${avg(p, 'reb')} rebounds a game`],
    ['defense', 'Defense', (p) => `${avg(p, 'stl')} steals, ${avg(p, 'blk')} blocks, ${avg(p, 'pf')} fouls`],
    ['other', 'Team play', () => 'what the box score misses'],
  ];

  const S = { data: null, teams: [], sel: null, conf: 'All', side: 'net', sort: 'wf', dir: -1, home: null, away: null, adj: {}, slate: null,
    players: [], injuries: null, pl: null, pos: 'All', find: '', pTeam: 0, pSort: 'wf', pDir: -1, show: 20 };
  const nameOf = (id) => S.data.teams[id] || { name: 'Team ' + id, short: 'Team ' + id, abbr: '?' };
  const teamBy = (id) => S.teams.find((t) => t.id === id);
  const playerBy = (id) => S.players.find((p) => p.id === id);
  const rosterOf = (id) => S.players.filter((p) => p.team === id);
  const injury = (p) => (S.injuries && S.injuries[p.id]) || null;
  const isOut = (p) => { const i = injury(p); return Boolean(i) && i.status !== 'Day-To-Day'; };
  // Bars grow from zero, which sits wherever the smallest and largest values put it.
  const scaleBars = (values) => {
    const lo = Math.min(0, ...values), hi = Math.max(0.1, ...values), span = (hi - lo) * 1.04;
    return (v) => `<span class="bar ${v >= 0 ? 'up' : 'down'}" style="--z:${((-lo / span) * 100).toFixed(1)}%"><i style="--w:${((100 * Math.abs(v)) / span).toFixed(1)}%"></i></span>`;
  };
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
    const o = best('offenseTotal'), d = best('defenseTotal'), p = S.players[0];
    const done = S.teams.every((t) => t.gp >= 72);
    $('headline').textContent = `The ${nameOf(top.id).short} ${done ? 'played' : 'are playing'} like a ${Math.round(top.wf)}-win team`;
    const facts = [
      ...(p ? [['Top player', p.name, `Worth ${wins(p.wf)} wins to the ${nameOf(p.team).short} in a full season`]] : []),
      ['Best offense', nameOf(o.id).name, `${o.offenseTotal.toFixed(1)} more wins than with an average offense`],
      ['Best defense', nameOf(d.id).name, `${d.defenseTotal.toFixed(1)} more wins than with an average defense`],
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
    const gapTo = (q, b) => Math.hypot(Math.max(b[0] - q.x, 0, q.x - b[2]), Math.max(b[1] - q.y, 0, q.y - b[3]));
    for (const p of [...pts].sort((a, b) => (b.t.id === S.sel) - (a.t.id === S.sel))) {
      const w = p.t.abbr.length * 7.6 + 2, h = 13, g = R + 4;
      const near = [[g, -h / 2], [-g - w, -h / 2], [-w / 2, -g - h + 1], [-w / 2, g - 1], [g - 3, -g - h + 5], [g - 3, g - 5], [-g - w + 3, -g - h + 5], [-g - w + 3, g - 5]];
      const far = [24, 32, 42, 54].flatMap((d) => Array.from({ length: 12 }, (_, i) => [d * Math.cos((i * Math.PI) / 6) - w / 2, d * Math.sin((i * Math.PI) / 6) - h / 2, true]));
      for (const [dx, dy, line] of [...near, ...far]) {
        const b = [p.x + dx, p.y + dy, p.x + dx + w, p.y + dy + h];
        // A label has to sit clearly closest to its own dot, or be joined to it by a line.
        if (hit(b) || (!line && pts.some((q) => q !== p && gapTo(q, b) < gapTo(p, b) + 5))) continue;
        boxes.push(b); p.label = [b[0] + w / 2, b[3] - 1.5]; p.line = line; break;
      }
    }
    for (const p of pts) if (p.line) s += `<path class="lead" d="M${p.x} ${p.y}L${p.label[0]} ${p.label[1] - 5}"/>`;
    for (const p of pts) {
      const n = nameOf(p.t.id).name;
      s += `<g class="dot${p.t.id === S.sel ? ' on' : ''}" data-id="${p.t.id}" tabindex="0" role="button" aria-label="${esc(n)}: offense ${signed(p.t.offenseTotal)} wins, defense ${signed(p.t.defenseTotal)} wins"><circle cx="${p.x}" cy="${p.y}" r="14" fill="transparent"/><circle class="m" cx="${p.x}" cy="${p.y}" r="${R}"/></g>`;
      if (p.label) s += `<text class="name${p.line ? ' far' : ''}" x="${p.label[0]}" y="${p.label[1]}" text-anchor="middle">${esc(p.t.abbr)}</text>`;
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
  function segmented(id, options, key, draw) {
    $(id).innerHTML = options.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${S[key] === v}">${t}</button>`).join('');
    $(id).onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      S[key] = b.dataset.v;
      for (const x of $(id).children) x.setAttribute('aria-pressed', x === b);
      draw();
    };
  }
  const total = (t) => FACTORS.reduce((s, f) => s + t[S.side][f], 0);
  const COLS = [
    ['name', 'Team', (t) => nameOf(t.id).name, 1],
    ['record', 'Record', (t) => t.winPct, -1],
    ['wf', 'Winning Factor', (t) => t.wf, -1],
    ...FACTORS.map((f) => [f, INFO[f].name, (t) => t[S.side][f], -1]),
    ['total', 'Total', total, -1],
    ['luck', 'Luck', (t) => t.luck, -1],
  ];
  const header = (cols, sort, dir) => '<tr>' + cols.map(([k, label]) => `<th scope="col"${k === 'name' ? ' class="t"' : ''}${k === sort ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${k}">${label}</button></th>`).join('') + '</tr>';
  const sorter = (get, dir) => (a, b) => { const x = get(a), y = get(b); return dir * (typeof x === 'string' ? x.localeCompare(y) : x - y); };
  const heat = (v, cap) => `<td class="h ${v >= 0 ? 'up' : 'down'}"><span style="--p:${(68 * Math.min(1, Math.abs(v) / cap)).toFixed(0)}%">${signed(v)}</span></td>`;
  const sortFocus = (table) => (table.contains(document.activeElement) ? document.activeElement.dataset.sort : null);
  function drawTable() {
    const col = COLS.find((c) => c[0] === S.sort);
    const rank = new Map(S.teams.map((t, i) => [t.id, i + 1]));
    const rows = S.teams.filter((t) => S.conf === 'All' || t.conf === S.conf).sort(sorter(col[2], S.dir));
    const focused = sortFocus($('table'));
    $('table').tHead.innerHTML = header(COLS, S.sort, S.dir);
    const cap = Math.max(...S.teams.flatMap((t) => FACTORS.map((f) => Math.abs(t[S.side][f]))));
    $('table').tBodies[0].innerHTML = rows.map((t) => `<tr${t.id === S.sel ? ' class="on"' : ''}><td class="t"><div><span class="rank">${rank.get(t.id)}</span><button type="button" data-id="${t.id}" aria-label="Open ${esc(nameOf(t.id).name)}"><span class="full">${esc(nameOf(t.id).name)}</span><span class="short">${esc(nameOf(t.id).short)}</span></button></div></td><td>${t.w}-${t.l}</td><td class="wf">${t.wf.toFixed(1)}</td>${FACTORS.map((f) => heat(t[S.side][f], cap)).join('')}<td>${signed(total(t))}</td><td>${signed(t.luck)}</td></tr>`).join('');
    if (focused) $('table').querySelector(`[data-sort=${focused}]`).focus();
  }
  $('table').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sort) {
      const c = COLS.find((x) => x[0] === b.dataset.sort);
      S.dir = S.sort === c[0] ? -S.dir : c[3]; S.sort = c[0]; drawTable();
    } else { select(Number(b.dataset.id)); $('team').scrollIntoView(); }
  });

  // ---- Beat the model -------------------------------------------------------
  // [stat, name, direction, explanation]. Turnovers and fouls count against a player.
  const DIALS = [
    ['pts', 'Points', 1, 'any points, however many shots they took'],
    ['sc', 'Efficient scoring', 1, 'points beyond average on the same shots'],
    ['reb', 'Rebounds', 1],
    ['ast', 'Assists', 1],
    ['stl', 'Steals', 1],
    ['blk', 'Blocks', 1],
    ['tov', 'Turnovers', -1, 'count against a player'],
    ['pf', 'Fouls', -1, 'count against a player'],
  ];
  const onDials = (f) => Object.fromEntries(DIALS.map(([k]) => [k, f(k)]));
  const strongest = Math.max(...DIALS.map(([k]) => Math.abs(playerModel.beta[k])));
  const PRESETS = [
    ['Everything equal', onDials(() => 5)],
    ['Points only', onDials((k) => (k === 'pts' ? 10 : 0))],
    ['Points, rebounds, assists', onDials((k) => (['pts', 'reb', 'ast'].includes(k) ? 5 : 0))],
    ['Show the model\'s answer', onDials((k) => Math.round((20 * Math.abs(playerModel.beta[k])) / strongest) / 2)],
  ];
  const gradeMix = (mix) => WF_PLAYER.grade(playerModel, onDials((k) => DIALS.find((d) => d[0] === k)[2] * mix[k]));
  // A shared link carries the eight settings, in order, as ?f=5,0,2.5,...
  const shared = (() => {
    const v = (new URLSearchParams(location.search).get('f') || '').split(',').map(Number);
    return v.length === DIALS.length && v.every((x) => x >= 0 && x <= 10) && v.some((x) => x > 0) ? Object.fromEntries(DIALS.map(([k], i) => [k, Math.round(v[i] * 2) / 2])) : null;
  })();
  let mix = shared || { ...PRESETS[0][1] }, best = 0, rival = shared ? gradeMix(shared).score : null;
  try { best = Number(localStorage.getItem('wf-best')) || 0; } catch { /* private windows may block storage */ }

  $('beatIntro').textContent = `What really wins games? Set how much each stat should count, from 0 to 10. Your formula is then tested on ${playerModel.n} real NBA team seasons and scored against the model.`;
  $('presets').innerHTML = PRESETS.map(([n], i) => `<button type="button" data-i="${i}">${n}</button>`).join('');
  $('dials').innerHTML = DIALS.map(([k, n, , more]) => `<div class="slide"><label for="d-${k}"><span>${n}<em id="dv-${k}"></em></span>${more ? `<small>${more}</small>` : ''}</label><input type="range" id="d-${k}" min="0" max="10" step="0.5"></div>`).join('');
  function drawBeat(moved) {
    for (const [k] of DIALS) { $('d-' + k).value = mix[k]; $('dv-' + k).textContent = mix[k]; }
    const { miss, score, beta } = gradeMix(mix), shown = Math.max(0, score);
    if (moved && shown > best) { best = shown; try { localStorage.setItem('wf-best', best); } catch { /* keep it for this visit only */ } }
    const empty = DIALS.every(([k]) => !mix[k]), sent = shared && DIALS.every(([k]) => mix[k] === shared[k]);
    $('beatScore').textContent = $('miniScore').textContent = shown;
    $('beatWord').textContent = empty ? 'Move a slider to start.' : sent ? 'This is the formula you were sent. Can you beat it?' : score > 100 ? 'You beat the model!' : score === 100 ? 'You tied the model.' : score >= 90 ? 'So close to the model.' : score >= 70 ? 'A strong formula.' : score >= 40 ? 'Getting there.' : 'That misses most of what wins games.';
    $('beatBar').style.width = `${Math.min(shown, 110) / 1.1}%`;
    $('beatMiss').textContent = `Your formula misses a team's win total by ${miss.toFixed(2)} on average. The model misses by ${playerModel.best.toFixed(2)}.` +
      (shared && !sent ? ` The formula you were sent scores ${Math.max(0, rival)}.` : '') + (best ? ` Your best so far is ${best}.` : '');
    for (const b of $('presets').children) b.setAttribute('aria-pressed', DIALS.every(([k]) => PRESETS[b.dataset.i][1][k] === mix[k]));
    const mine = S.prepared && !empty ? WF_PLAYER.rate({ beta }, S.prepared, S.teams, coef).sort((a, b) => b.wf - a.wf).slice(0, 10) : [];
    $('beatTop').tBodies[0].innerHTML = mine.map((p, i) => { const full = playerBy(p.id); return `<tr><td><button type="button" data-id="${p.id}">${esc(full.name)}</button></td><td>${i + 1}</td><td>${full.rank}</td></tr>`; }).join('') || `<tr><td colspan="3">${empty ? 'Give at least one stat some weight to rank the players.' : 'Player stats aren\'t available right now.'}</td></tr>`;
  }
  $('dials').addEventListener('input', (e) => { mix = { ...mix, [e.target.id.slice(2)]: Number(e.target.value) }; $('beatShared').textContent = ''; drawBeat(true); });
  $('presets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; mix = { ...PRESETS[b.dataset.i][1] }; $('beatShared').textContent = ''; drawBeat(false); });
  $('beatTop').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) openPlayer(Number(b.dataset.id)); });
  $('beatShare').addEventListener('click', async () => {
    const url = new URL(location.href); url.search = '?f=' + DIALS.map(([k]) => mix[k]).join(','); url.hash = 'beat';
    try { await navigator.clipboard.writeText(url.href); $('beatShared').textContent = 'Link copied. Whoever opens it sees your formula and can try to beat it.'; } catch { $('beatShared').textContent = `Copy this link: ${url.href}`; }
  });

  // ---- Players --------------------------------------------------------------
  const PCOLS = [
    ['name', 'Player', (p) => p.name, 1],
    ['wf', 'Winning Factor', (p) => p.wf, -1],
    ...SKILLS.map((k) => [k, k[0].toUpperCase() + k.slice(1), (p) => p[k], -1]),
    ['gp', 'Games', (p) => p.gp, -1],
    ['min', 'Minutes', (p) => p.min / p.gp, -1],
    ['pts', 'Points', (p) => p.pts / p.gp, -1],
    ['reb', 'Rebounds', (p) => p.reb / p.gp, -1],
    ['ast', 'Assists', (p) => p.ast / p.gp, -1],
  ];
  const ROLE = { G: 'guard', PG: 'point guard', SG: 'shooting guard', F: 'forward', SF: 'small forward', PF: 'power forward', C: 'center' };
  const outTag = (p) => (injury(p) ? `<span class="out">${isOut(p) ? esc(injury(p).status) : 'Day to day'}</span>` : '');
  function drawPlayers() {
    const col = PCOLS.find((c) => c[0] === S.pSort), words = plain(S.find).split(/\s+/).filter(Boolean), table = $('pTable'), focused = sortFocus(table);
    const rows = S.players.filter((p) => (S.pos === 'All' || p.pos.includes(S.pos)) && (!S.pTeam || p.team === S.pTeam) && words.every((w) => plain(p.name).includes(w))).sort(sorter(col[2], S.pDir));
    const cap = 0.8 * Math.max(1, ...S.players.flatMap((p) => SKILLS.map((k) => Math.abs(p[k]))));
    table.tHead.innerHTML = header(PCOLS, S.pSort, S.pDir);
    table.tBodies[0].innerHTML = rows.slice(0, S.show).map((p) => `<tr${p.id === S.pl ? ' class="on"' : ''}><td class="t"><div><span class="rank">${p.rank}</span><button type="button" data-id="${p.id}"><span class="who">${esc(p.name)}</span><span class="sub">${esc(nameOf(p.team).short)} ${outTag(p)}</span></button></div></td><td class="wf">${wins(p.wf)}</td>${SKILLS.map((k) => heat(p[k], cap)).join('')}<td>${p.gp}</td>${['min', 'pts', 'reb', 'ast'].map((k) => `<td>${avg(p, k)}</td>`).join('')}</tr>`).join('');
    $('pNote').textContent = !S.players.length ? 'Player stats aren\'t available right now. The team numbers below still work.'
      : (rows.length ? `Showing ${Math.min(S.show, rows.length)} of ${rows.length} players.` : 'No player matches. Check the spelling or clear the filters.') + (S.oldPlayers ? ` Player stats were saved on ${S.oldPlayers}.` : '');
    $('pMore').hidden = rows.length <= S.show;
    if (focused) table.querySelector(`[data-sort=${focused}]`).focus();
  }
  $('pTable').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sort) {
      const c = PCOLS.find((x) => x[0] === b.dataset.sort);
      S.pDir = S.pSort === c[0] ? -S.pDir : c[3]; S.pSort = c[0]; drawPlayers();
    } else openPlayer(Number(b.dataset.id));
  });
  $('pSearch').addEventListener('input', (e) => { S.find = e.target.value; S.show = 20; drawPlayers(); });
  $('pTeam').addEventListener('change', (e) => { S.pTeam = Number(e.target.value); S.show = 20; drawPlayers(); });
  $('pMore').addEventListener('click', () => { S.show += 30; drawPlayers(); });
  $('playerPick').addEventListener('focus', (e) => e.target.select());
  $('playerPick').addEventListener('change', (e) => {
    const want = plain(e.target.value.trim()), p = want && (S.players.find((x) => plain(x.name) === want) || S.players.find((x) => plain(x.name).includes(want)));
    if (p) selectPlayer(p.id); else e.target.value = playerBy(S.pl).name;
  });
  function selectPlayer(id) { S.pl = id; S.pickedPlayer = true; drawPlayers(); drawPlayer(); }
  function openPlayer(id) { selectPlayer(id); $('player').scrollIntoView(); }

  function drawPlayer() {
    const p = playerBy(S.pl);
    $('player').hidden = !p; if (!p) return;
    const best = SKILLS.reduce((a, k) => (p[k] > p[a] ? k : a)), worst = SKILLS.reduce((a, k) => (p[k] < p[a] ? k : a)), i = injury(p);
    const back = i && i.back ? new Date(i.back + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : '';
    const played = teamBy(p.team).gp, few = p.gp <= 0.7 * played;
    $('playerPick').value = p.name;
    $('playerTitle').textContent = `${p.name}: ${wins(p.wf)}`;
    $('playerIntro').textContent = `${nameOf(p.team).name} ${ROLE[p.pos] || 'player'}, ranked ${ordinal(p.rank)} of ${S.players.length} players. ` +
      (few ? `Has played ${p.gp} of the team's ${played} games. Winning Factor counts wins over the whole season, so missed games bring it down. ` : '') +
      (p[best] >= 0.5 ? `Biggest strength: ${best} (${signed(p[best])} wins). ` : '') + (p[worst] <= -0.5 ? `Biggest weakness: ${worst} (${signed(p[worst])}). ` : '') +
      (i ? (isOut(p) ? `ESPN lists ${p.name} as ${i.status === 'Out' ? 'out' : `out (${i.status.toLowerCase()})`}${back ? `, with a return estimated for ${back}` : ''}.` : `ESPN lists ${p.name} as day to day.`) : '');
    const bar = scaleBars(PARTS.map(([k]) => p[k]));
    $('pParts').innerHTML = PARTS.map(([k, name, stat]) => `<div class="line"><div class="row"><span>${name}<small>${stat(p)}</small></span>${bar(p[k])}<b>${signed(p[k])}</b></div></div>`).join('') + `<p class="line sum"><span>Winning Factor</span><span>${wins(p.wf)}</span></p>
      <p class="note">Playing time is what an average player would add in the same minutes. Every other line is wins above or below that. Scoring counts points beyond what average shooting would get from the same shots.</p>`;
    $('pTiles').innerHTML = [['Points', 'pts'], ['Rebounds', 'reb'], ['Assists', 'ast'], ['Steals', 'stl'], ['Blocks', 'blk']].map(([n, k]) => `<div><dt>${n}</dt><dd>${avg(p, k)}</dd></div>`).join('');
    drawCareer();
  }
  function drawCareer() {
    const p = playerBy(S.pl); if (!p) return;
    const rows = [...(careers.get(p.id) || []).filter((r) => r.season !== p.season), p].sort((a, b) => a.season - b.season), one = rows.length < 2;
    $('career').style.display = one ? 'none' : '';
    $('careerNote').textContent = one ? 'No earlier season with at least 250 minutes to compare with.' : 'Every season with at least 250 minutes. The last point is this season at its current pace.';
    if (one) return;
    const hi = Math.max(12, ...rows.map((r) => r.wf)), lo = Math.min(0, ...rows.map((r) => r.wf));
    lines($('career'), rows, { lo, hi, height: 220, ticks: [-5, 0, 5, 10, 15, 20, 25, 30].filter((v) => v >= lo && v <= hi), base: 0, series: [{ color: 's1', get: (r) => r.wf, end: wins(p.wf) }],
      label: `${p.name}, Winning Factor by season`, tip: (r) => [['Winning Factor', wins(r.wf)], ['Points', avg(r, 'pts')], ['Rebounds', avg(r, 'reb')], ['Assists', avg(r, 'ast')], ['Games', String(r.gp)]] });
  }

  // Line chart by season, with a tooltip for the nearest season.
  function lines(svg, rows, o) {
    const W = svg.clientWidth, H = o.height, L = 30, B = 26, T = 8, Rt = 44;
    if (!W) return;
    const x0 = rows[0].season, last = rows[rows.length - 1], x1 = last.season, flip = [...o.series].reverse();
    const X = (s) => L + ((s - x0) / (x1 - x0)) * (W - L - Rt), Y = (v) => T + ((o.hi - v) / (o.hi - o.lo)) * (H - T - B);
    const joins = (i) => i > 0 && i < rows.length && rows[i - 1].season === rows[i].season - 1;
    const path = (f) => rows.map((r, i) => `${joins(i) ? 'L' : 'M'}${X(r.season).toFixed(1)} ${Y(f(r)).toFixed(1)}`).join('');
    const full = W > 620 || x1 - x0 < 5, step = Math.max(1, Math.ceil(((x1 - x0) * (full ? 76 : 44)) / (W - L - Rt)));
    const close = flip.length > 1 && Math.abs(Y(o.series[0].get(last)) - Y(o.series[1].get(last))) < 16;
    svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('aria-label', `${o.label}, ${seasonName(x0)} to ${seasonName(x1)}`);
    svg.innerHTML = o.ticks.map((v) => `<line class="${v === o.base || v === o.lo ? 'zero' : 'grid'}" x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${v < 0 ? signed(v, 0) : v}</text>`).join('') +
      Array.from({ length: Math.floor((x1 - x0) / step) + 1 }, (_, i) => x0 + i * step).map((s) => `<text x="${X(s)}" y="${H - 4}" text-anchor="${s === x0 ? 'start' : 'middle'}">${full ? seasonName(s) : "'" + String(s).slice(2)}</text>`).join('') +
      `<line class="zero cross" y1="${T}" y2="${H - B}" visibility="hidden"/>` +
      flip.map((s) => `<path d="${path(s.get)}" fill="none" stroke="var(--${s.color})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` + rows.filter((_, i) => !joins(i) && !joins(i + 1)).map((r) => `<circle cx="${X(r.season)}" cy="${Y(s.get(r))}" r="4" fill="var(--${s.color})"/>`).join('')).join('') +
      flip.map((s) => `<circle cx="${X(x1)}" cy="${Y(s.get(last))}" r="5" fill="var(--${s.color})" stroke="var(--tint)" stroke-width="2"/>`).join('') +
      o.series.filter((_, i) => !(close && i)).map((s) => `<text x="${X(x1) + 11}" y="${Y(s.get(last)) + 5}" style="fill:var(--ink);font-weight:600">${s.end}</text>`).join('') +
      `<rect x="${L}" y="0" width="${W - L}" height="${H}" fill="transparent"/>`;
    const cross = svg.querySelector('.cross');
    svg.onpointermove = (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left, r = rows.reduce((a, b) => (Math.abs(X(b.season) - px) < Math.abs(X(a.season) - px) ? b : a));
      cross.setAttribute('x1', X(r.season)); cross.setAttribute('x2', X(r.season)); cross.setAttribute('visibility', 'visible');
      showTip(e.clientX, e.clientY, seasonName(r.season), o.tip(r));
    };
    svg.onpointerleave = () => { hideTip(); cross.setAttribute('visibility', 'hidden'); };
  }

  // ---- Team -----------------------------------------------------------------
  // Value shown for a part, with its rank. Defensive boards read better as the share a team wins.
  function partStat(t, f, side) {
    const val = (x) => (side === 'off' ? x.own[f] : f === 'orb' ? 1 - x.opp.orb : x.opp[f]);
    const high = side === 'off' ? f !== 'tov' : f === 'tov' || f === 'orb';
    const mine = val(t), rank = 1 + S.teams.filter((x) => (high ? val(x) > mine : val(x) < mine)).length;
    return { text: INFO[f].stat(mine), rank };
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
      return `<div class="row"><span>${INFO[f][side]}<small>${st.text}, ${ordinal(st.rank)}</small></span><span class="bar ${v >= 0 ? 'up' : 'down'}"><i style="--w:${(48 * Math.abs(v) / cap).toFixed(1)}%"></i></span><b>${signed(v)}</b></div>`;
    }).join('')}</div>`).join('');
    $('comps').innerHTML = WF.comparables(t, past.filter((p) => p.season !== t.season), 4).map(({ row }) =>
      `<li><strong>${seasonName(row.season)} ${esc(oldName(row))}</strong><strong>${row.w}-${row.l}</strong><span>Offense ${signed(row.offenseTotal)}, defense ${signed(row.defenseTotal)}</span><span>Factor ${row.wf.toFixed(1)}</span></li>`).join('');
    const roster = rosterOf(t.id).sort((a, b) => b.wf - a.wf), shown = roster.slice(0, 10), rest = roster.slice(10), others = rest.reduce((s, p) => s + p.wf, 0);
    const bar = scaleBars([...shown.map((p) => p.wf), others]);
    $('roster').innerHTML = !roster.length ? '<p class="note">Player stats aren\'t available right now.</p>'
      : shown.map((p) => `<button type="button" class="person" data-id="${p.id}"><span class="row"><span>${esc(p.name)} ${outTag(p)}<small>${p.gp} game${p.gp === 1 ? '' : 's'}</small></span>${bar(p.wf)}<b>${wins(p.wf)}</b></span></button>`).join('') +
        (rest.length ? `<div class="line"><div class="row"><span>${rest.length} others</span>${bar(others)}<b>${wins(others)}</b></div></div>` : '') + `<p class="line sum"><span>Team total</span><span>${t.wf.toFixed(1)}</span></p>`;
    $('trendTitle').textContent = `${n.short} season by season`;
    drawTrend(); drawWhatIf();
  }

  const MOVES = {
    efg: ['Shoot better', 3, 0.1, (o, d) => pct(o + d) + ' made'],
    tov: ['Commit fewer turnovers', 3, 0.1, (o, d) => (100 * (o - d)).toFixed(1) + ' per 100 plays'],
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
    if (!S.teams.length) return;
    const now = teamBy(S.sel), rows = [...past.filter((r) => r.id === S.sel && r.season !== now.season), now].sort((a, b) => a.season - b.season), act = (r) => r.winPct * 82;
    lines($('trend'), rows, { lo: 0, hi: 82, height: 260, ticks: [0, 20, 41, 60, 82], base: 41, label: `${nameOf(S.sel).name} Winning Factor and actual wins by season`,
      series: [{ color: 's1', get: (r) => clamp(r.wf, 0, 82), end: now.wf.toFixed(0) }, { color: 's2', get: act, end: act(now).toFixed(0) }],
      tip: (r) => [['Winning Factor', wins(r.wf)], ['Wins per 82', act(r).toFixed(1)], ['Record', `${r.w}-${r.l}`]] });
  }
  $('roster').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) openPlayer(Number(b.dataset.id)); });

  function select(id) {
    S.sel = id; S.adj = {}; S.picked = true;
    drawCourt(); drawTable(); drawTeam();
  }
  $('teamPick').addEventListener('change', (e) => select(Number(e.target.value)));

  // ---- Matchups -------------------------------------------------------------
  // Winning Factor for the next game: the rest of the roster covers for anyone listed as out.
  const strength = (t) => { const roster = rosterOf(t.id); return $('useOut').checked ? WF_PLAYER.without(t.wf, roster, new Set(roster.filter(isOut).map((p) => p.id))) : t.wf; };
  const chance = (h, a, neutral) => WF.winProb(odds, WF.steady(strength(h), h.gp, blend) - WF.steady(strength(a), a.gp, blend), neutral ? 0 : 1);
  function outList(t) {
    const list = rosterOf(t.id).filter(isOut).sort((a, b) => b.wf - a.wf), name = esc(nameOf(t.id).short), from = t.wf.toFixed(1), to = strength(t).toFixed(1);
    if (!list.length) return `<p><strong>${name}:</strong> nobody is listed as out.</p>`;
    return `<p><strong>${name}:</strong> ${list.map((p) => `${esc(p.name)} (${wins(p.wf)})`).join(', ')}. ${from === to ? `Their Winning Factor stays at ${from}.` : `Their Winning Factor goes from ${from} to ${to}${Number(to) > Number(from) ? ', because the rest of the roster has rated better per minute' : ''}.`}</p>`;
  }
  function drawVersus() {
    const h = teamBy(S.home), a = teamBy(S.away);
    $('home').value = S.home; $('away').value = S.away;
    if (h === a) { $('versus').innerHTML = '<p class="note">Pick two different teams to compare them.</p>'; return; }
    const p = Math.round(100 * chance(h, a, $('neutral').checked)), gaps = FACTORS.map((f) => [f, h.net[f] - a.net[f]]);
    const cap = Math.max(...gaps.map((g) => Math.abs(g[1])), 5), hn = nameOf(h.id).short, an = nameOf(a.id).short;
    $('versus').innerHTML = `<div class="sides"><div><strong>${100 - p}%</strong>${esc(nameOf(a.id).name)}</div><div><strong>${p}%</strong>${esc(nameOf(h.id).name)}</div></div>
      <div class="split" style="--a:${100 - p};--b:${p}"><i></i><i></i></div>
      <div class="gap"><h3>Which team is better at what, in wins at full strength</h3>${gaps.map(([f, v]) => `<div class="row"><span>${INFO[f].name}</span><span class="bar ${v >= 0 ? 'up' : 'down'}"><i style="--w:${(48 * Math.abs(v) / cap).toFixed(1)}%"></i></span><b>${Math.abs(v) < 0.05 ? 'Even' : `${esc(v > 0 ? hn : an)} +${Math.abs(v).toFixed(1)}`}</b></div>`).join('')}</div>
      <div class="outs"><h3>Who is missing</h3>${!S.injuries ? '<p>The injury list isn\'t available right now, so the odds assume everyone plays.</p>' : $('useOut').checked ? outList(a) + outList(h) : '<p>Not counted. The odds assume everyone plays.</p>'}</div>`;
  }
  for (const k of ['home', 'away']) $(k).addEventListener('change', (e) => { S[k] = Number(e.target.value); S.paired = true; drawVersus(); });
  $('neutral').addEventListener('change', drawVersus);
  $('useOut').addEventListener('change', () => { drawVersus(); drawSlate(); });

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
    const num = (n) => n.toLocaleString('en-US');
    $('steps').innerHTML = [
      `<strong>Collect the stats.</strong> ESPN's numbers for ${num(history.length)} team seasons and ${num(pastPlayers.length)} player seasons since ${seasonName(Math.min(...history.map((r) => r.season)))}, plus every game this season.`,
      '<strong>Learn what wins.</strong> The model measures how much shooting, turnovers, rebounding and free throws have moved teams\' win totals.',
      '<strong>Learn which players bring wins.</strong> It finds the player stats that best predict how many games a team wins the next season.',
      '<strong>Split the wins.</strong> Each player gets credit for minutes and stats, so a roster always adds up to its team\'s Winning Factor.',
    ].map((x) => `<li>${x}</li>`).join('');
    $('stats').innerHTML = [
      [check.mae.toFixed(1) + ' wins', 'average miss when turning a team\'s stats into wins, for seasons the model had never seen'],
      [playerModel.miss.toFixed(1) + ' wins', `average miss when predicting a team's next season from its players' stats. Using the team's record instead misses by ${playerModel.recordMiss.toFixed(1)}.`],
      [pct(test.accuracy, 0), `of ${seasonName(lastSeason)} games picked correctly`],
    ].map(([v, k]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const w = FACTORS.map((f) => ({ f, sd: WF.GAMES * coef[f] * WF.sd(history.map((r) => r.edge[f])), point: (WF.GAMES * coef[f]) / 100 }));
    const top = Math.max(...w.map((x) => x.sd));
    const unit = { efg: 'One more point of shooting percentage', tov: 'One fewer turnover per 100 plays', orb: 'One more rebound per 100 misses', ftr: 'One more free throw per 100 shots' };
    $('weights').innerHTML = w.map((x) => `<div class="weight"><p><span>${INFO[x.f].name}</span><b>${x.sd.toFixed(1)} wins</b></p><i style="--w:${(100 * x.sd) / top}%"></i><small>${unit[x.f]} is worth ${x.point.toFixed(1)} wins</small></div>`).join('');
    const one = WF_PLAYER.onePerGame(playerModel, WF_PLAYER.leagues(S.teams).get(S.teams[0].season).pace), bar = scaleBars(Object.values(one));
    $('pWeights').innerHTML = [['stl', 'Steal'], ['blk', 'Block'], ['sc', 'Point', 'on the same shots'], ['ast', 'Assist'], ['reb', 'Rebound'], ['tov', 'Turnover'], ['pf', 'Foul']].map(([k, n, more]) => `<div class="line"><div class="row"><span>${n}${more ? `<small>${more}</small>` : ''}</span>${bar(one[k])}<b>${signed(one[k])}</b></div></div>`).join('');
    $('calib').tBodies[0].innerHTML = test.bins.filter((b) => b.n).map((b) => `<tr><td>${b.lo ? `${100 * b.lo}${b.hi > 1 ? '% or more' : ' to ' + Math.round(100 * b.hi) + '%'}` : `Under ${100 * b.hi}%`}</td><td>${b.n}</td><td>${pct(b.said, 0)}</td><td>${pct(b.won, 0)}</td></tr>`).join('');
    $('calibNote').textContent = `Fitted on the two seasons before, then tested on all ${test.n.toLocaleString('en-US')} games of ${seasonName(lastSeason)}. It picked ${pct(test.accuracy, 0)} of winners.`;
    const gap = ahead.factor - ahead.record;
    $('limits').innerHTML = [
      'Some of basketball never reaches the box score, such as guarding the ball or setting screens. The model can\'t tell who did that, so it shares that credit across the team by minutes.',
      'ESPN gives one season total per player. Someone who was traded is listed with their latest team for the whole season.',
      `Early in a season, a few hot or cold games move the numbers a lot. Matchup odds allow for this by adding ${Math.round(blend)} games of average play to every team.`,
      `The ${pct(test.accuracy, 0)} uses each team's full-season stats, so it knows more than you would before a game. Picking the team with the better record gets ${pct(recordPicks, 0)} of the same games.`,
      `The ${playerModel.miss.toFixed(1)}-win test was told how many minutes each player would go on to play, which nobody knows before a season.`,
      `A team's Winning Factor describes this season. It is ${Math.abs(gap) < 0.02 ? 'no better' : gap > 0 ? 'a little better' : 'a little worse'} than the team's record at telling you how next season will go.`,
      'Matchup odds count players listed as out. They don\'t count day-to-day players, rest or travel.',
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
  if (window.top !== window) $('csv').hidden = true; // embedded frames block downloads
  $('csv').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const people = b.dataset.set === 'players', set = people ? WF_PLAYERS : WF_HISTORY;
    const rows = people ? [['name', ...set.fields], ...set.rows.map((r) => [`"${set.names[r[1]][0]}"`, ...r])] : [set.fields, ...set.rows];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })); a.download = `nba-${people ? 'player' : 'team'}-seasons.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---- Load -----------------------------------------------------------------
  function use(data) {
    S.data = data;
    S.teams = WF.prepare(WF.toObjects(data)).map((t) => WF.rate(coef, t)).sort((a, b) => b.wf - a.wf);
    const season = S.teams[0].season, saved = WF_SNAPSHOT.players, table = data.players || (saved.rows[0][0] === season ? saved : null);
    S.oldPlayers = data.live && table === saved ? new Date(WF_SNAPSHOT.taken).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : '';
    S.prepared = table ? WF_PLAYER.prepare(WF.toObjects(table), S.teams) : null;
    S.players = !table ? [] : WF_PLAYER.rate(playerModel, S.prepared, S.teams, coef)
      .map((p) => ({ ...p, name: table.names[p.id][0], pos: table.names[p.id][1] })).sort((a, b) => b.wf - a.wf);
    S.players.forEach((p, i) => { p.rank = i + 1; });
    if (!S.pickedPlayer || !playerBy(S.pl)) S.pl = S.players.length ? S.players[0].id : null;
    if (!S.picked) S.sel = S.teams[0].id;
    if (!S.paired) { S.home = S.teams[0].id; S.away = S.teams[1].id; }
    const options = [...S.teams].sort((a, b) => nameOf(a.id).name.localeCompare(nameOf(b.id).name)).map((t) => `<option value="${t.id}">${esc(nameOf(t.id).name)}</option>`).join('');
    for (const id of ['teamPick', 'home', 'away']) $(id).innerHTML = options;
    $('pTeam').innerHTML = '<option value="0">All teams</option>' + options; $('pTeam').value = S.pTeam;
    $('playerList').innerHTML = S.players.map((p) => `<option value="${esc(p.name)}">`).join('');
    showStatus();
    drawHero(); drawBeat(false); drawPlayers(); drawPlayer(); drawTable(); drawTeam(); drawVersus(); drawSlate();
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
    const [stats, slate, hurt] = await Promise.allSettled([WF_LIVE.current(), WF_LIVE.games(), WF_LIVE.injuries()]);
    checking = false;
    if (slate.status === 'fulfilled' && JSON.stringify(slate.value) !== JSON.stringify(S.slate)) { S.slate = slate.value; drawSlate(); }
    const news = hurt.status === 'fulfilled' && JSON.stringify(hurt.value) !== JSON.stringify(S.injuries);
    if (news) S.injuries = hurt.value;
    let drawn = false;
    if (stats.status === 'fulfilled') {
      const next = stats.value, box = (d) => JSON.stringify([d.rows, d.players && d.players.rows]);
      if (!next.players && S.data.live && next.rows[0][0] === S.data.rows[0][0]) next.players = S.data.players;
      if (S.data.live && box(next) === box(S.data)) { S.data.taken = next.taken; showStatus(); } else { use(next); drawn = true; }
    } else console.info('Keeping the stats already shown:', stats.reason.message);
    if (news && !drawn) { drawPlayers(); drawPlayer(); drawTeam(); drawVersus(); drawSlate(); }
  }

  const me = window.WF_CONFIG || {}, web = (u) => /^https?:\/\//.test(u || '');
  if (me.name || web(me.linkedin) || web(me.github)) {
    $('author').innerHTML = [me.name && `Built by ${esc(me.name)} using ESPN analytics`, web(me.linkedin) && `<a href="${esc(me.linkedin)}">LinkedIn</a>`, web(me.github) && `<a href="${esc(me.github)}">Code on GitHub</a>`].filter(Boolean).join(' &middot; ');
    $('author').hidden = false;
  }

  segmented('pPos', [['All', 'All'], ['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers']], 'pos', drawPlayers);
  segmented('conf', [['All', 'All'], ['East', 'East'], ['West', 'West']], 'conf', drawTable);
  segmented('side', [['net', 'Both'], ['offense', 'Offense'], ['defense', 'Defense']], 'side', drawTable);
  use({ ...WF_SNAPSHOT, live: false });
  drawModel();
  if (shared) window.addEventListener('load', () => $('beat').scrollIntoView({ behavior: 'instant' }));
  refresh();
  setInterval(refresh, EVERY);
  document.addEventListener('visibilitychange', refresh);

  let width = innerWidth;
  const onSize = new ResizeObserver(() => { if (innerWidth !== width) { width = innerWidth; drawCourt(); drawCareer(); drawTrend(); drawFit(); } });
  onSize.observe(document.documentElement);
  document.fonts?.ready.then(drawCourt);
}
