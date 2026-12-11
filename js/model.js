/*
 * Winning Factor: the maths. No page code in here, so every function can be tested alone.
 *
 * 1. Turn box-score totals into Dean Oliver's Four Factors for a team and its opponents.
 * 2. Regress win percentage on the four differentials over every season since 2002-03.
 * 3. Express the fit as expected wins per 82 games, split by factor and by side of the ball.
 * 4. Convert the gap between two teams into a win probability with a logistic model.
 */
(function (root) {
  'use strict';

  const FACTORS = ['efg', 'tov', 'orb', 'ftr'];
  const SIGN = { efg: 1, tov: -1, orb: 1, ftr: 1 }; // a higher turnover rate is bad
  const GAMES = 82;

  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

  // ---- Box score to factors -------------------------------------------------

  function toObjects(table) {
    return table.rows.map((r) => Object.fromEntries(table.fields.map((f, i) => [f, r[i]])));
  }

  function fourFactors(t) {
    const side = (fgm, fga, tpm, ftm, fta, orb, tov, otherDrb) => ({
      efg: (fgm + 0.5 * tpm) / fga,
      tov: tov / (fga + 0.44 * fta + tov),
      orb: orb / (orb + otherDrb),
      ftr: ftm / fga,
    });
    return {
      own: side(t.fgm, t.fga, t.tpm, t.ftm, t.fta, t.orb, t.tov, t.oDrb),
      opp: side(t.oFgm, t.oFga, t.oTpm, t.oFtm, t.oFta, t.oOrb, t.oTov, t.drb),
    };
  }

  // Adds factors, signed edges (positive always helps) and league averages to each team-season.
  function prepare(teams) {
    const bySeason = {};
    const out = teams.map((t) => {
      const { own, opp } = fourFactors(t);
      const edge = {};
      for (const f of FACTORS) edge[f] = SIGN[f] * (own[f] - opp[f]);
      const row = { ...t, own, opp, edge, winPct: t.w / (t.w + t.l) };
      (bySeason[t.season] = bySeason[t.season] || []).push(row);
      return row;
    });
    for (const rows of Object.values(bySeason)) {
      const league = {};
      for (const f of FACTORS) league[f] = mean(rows.flatMap((r) => [r.own[f], r.opp[f]]));
      for (const r of rows) r.league = league;
    }
    return out;
  }

  // ---- Regression -----------------------------------------------------------

  function solve(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) throw new Error('Singular system');
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const k = M[r][c] / M[c][c];
        for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }

  // Least squares through the origin: X is an array of rows.
  function ols(X, y) {
    const p = X[0].length;
    const XtX = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)));
    const Xty = Array.from({ length: p }, (_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0));
    return solve(XtX, Xty);
  }

  // Win% minus .500 on the four edges. No intercept, so a team with no edge is exactly average.
  function fit(rows) {
    const b = ols(rows.map((r) => FACTORS.map((f) => r.edge[f])), rows.map((r) => r.winPct - 0.5));
    return Object.fromEntries(FACTORS.map((f, i) => [f, b[i]]));
  }

  const expectedPct = (coef, row) => 0.5 + FACTORS.reduce((s, f) => s + coef[f] * row.edge[f], 0);

  function scorePredictions(pred, actual) {
    const m = mean(actual);
    const sse = actual.reduce((s, y, i) => s + (y - pred[i]) ** 2, 0);
    const sst = actual.reduce((s, y) => s + (y - m) ** 2, 0);
    return { r2: 1 - sse / sst, mae: mean(actual.map((y, i) => Math.abs(y - pred[i]))) };
  }

  // Predict each season with a model that never saw that season.
  function leaveOneSeasonOut(rows) {
    const pred = [];
    for (const s of new Set(rows.map((r) => r.season))) {
      const coef = fit(rows.filter((r) => r.season !== s));
      for (const r of rows) if (r.season === s) pred.push({ row: r, pred: expectedPct(coef, r) });
    }
    return { pred, ...scorePredictions(pred.map((p) => p.pred * GAMES), pred.map((p) => p.row.winPct * GAMES)) };
  }

  // Does this season's Winning Factor say more about next season than this season's record does?
  function nextSeason(rows, coef) {
    const next = new Map(rows.map((r) => [r.season + '-' + r.id, r]));
    const pairs = rows.map((r) => [r, next.get(r.season + 1 + '-' + r.id)]).filter((p) => p[1]);
    const corr = (a, b) => { const ma = mean(a), mb = mean(b); return mean(a.map((x, i) => (x - ma) * (b[i] - mb))) / (sd(a) * sd(b)); };
    const y = pairs.map((p) => p[1].winPct);
    return { n: pairs.length, factor: corr(pairs.map((p) => expectedPct(coef, p[0])), y), record: corr(pairs.map((p) => p[0].winPct), y) };
  }

  // ---- Team ratings ---------------------------------------------------------

  // Every part is in wins per 82 games. offense + defense over all factors = wf - 41.
  function rate(coef, row) {
    const offense = {}, defense = {}, net = {};
    for (const f of FACTORS) {
      const k = GAMES * coef[f] * SIGN[f];
      offense[f] = k * (row.own[f] - row.league[f]);
      defense[f] = k * (row.league[f] - row.opp[f]);
      net[f] = offense[f] + defense[f];
    }
    const sum = (o) => FACTORS.reduce((s, f) => s + o[f], 0);
    const wf = GAMES * expectedPct(coef, row);
    return { ...row, offense, defense, net, offenseTotal: sum(offense), defenseTotal: sum(defense), wf, luck: row.w - (wf / GAMES) * (row.w + row.l) };
  }

  // Past team-seasons with the most similar profile, measured in wins from each of the eight parts.
  function comparables(team, past, n) {
    const d = (a, b) => Math.sqrt(FACTORS.reduce((s, f) => s + (a.offense[f] - b.offense[f]) ** 2 + (a.defense[f] - b.defense[f]) ** 2, 0));
    return past.map((p) => ({ row: p, distance: d(team, p) })).sort((a, b) => a.distance - b.distance).slice(0, n);
  }

  // ---- Matchups -------------------------------------------------------------

  // How many average games to blend into a rating, from how well margin after n games
  // predicts margin over the rest of the season. Games must be in date order.
  function shrinkage(games, n) {
    const log = {};
    for (const g of games) {
      const m = g.homePts - g.awayPts;
      (log[g.season + '-' + g.home] = log[g.season + '-' + g.home] || []).push(m);
      (log[g.season + '-' + g.away] = log[g.season + '-' + g.away] || []).push(-m);
    }
    const pts = Object.values(log).filter((l) => l.length > n + 20).map((l) => [mean(l.slice(0, n)), mean(l.slice(n))]);
    const slope = pts.reduce((s, p) => s + p[0] * p[1], 0) / pts.reduce((s, p) => s + p[0] ** 2, 0);
    return (n * (1 - slope)) / slope;
  }

  const steady = (wf, gp, k) => (gp * wf + k * GAMES / 2) / (gp + k);
  const logistic = (z) => 1 / (1 + Math.exp(-z));

  // P(home wins) = logistic(home edge + slope * rating gap), fitted by Newton's method.
  function fitLogit(rows) {
    let b = [0, 0];
    for (let it = 0; it < 25; it++) {
      const g = [0, 0], H = [[0, 0], [0, 0]];
      for (const r of rows) {
        const x = [r.home, r.gap], p = logistic(b[0] * x[0] + b[1] * x[1]);
        for (let i = 0; i < 2; i++) { g[i] += (r.y - p) * x[i]; for (let j = 0; j < 2; j++) H[i][j] += p * (1 - p) * x[i] * x[j]; }
      }
      const step = solve(H, g);
      b = [b[0] + step[0], b[1] + step[1]];
      if (Math.abs(step[0]) + Math.abs(step[1]) < 1e-10) break;
    }
    return { homeEdge: b[0], slope: b[1] };
  }

  function gameRows(games, ratings, k) {
    const by = new Map(ratings.map((r) => [r.season + '-' + r.id, r]));
    return games.map((g) => {
      const h = by.get(g.season + '-' + g.home), a = by.get(g.season + '-' + g.away);
      return { home: g.neutral ? 0 : 1, gap: steady(h.wf, h.gp, k) - steady(a.wf, a.gp, k), recordGap: h.winPct - a.winPct, y: g.homePts > g.awayPts ? 1 : 0 };
    });
  }

  const winProb = (m, gap, home) => logistic(m.homeEdge * home + m.slope * gap);

  function scoreLogit(m, rows) {
    const p = rows.map((r) => winProb(m, r.gap, r.home));
    return {
      n: rows.length,
      accuracy: mean(rows.map((r, i) => ((p[i] >= 0.5) === (r.y === 1) ? 1 : 0))),
      homeRate: mean(rows.map((r) => r.y)),
      logLoss: -mean(rows.map((r, i) => Math.log(r.y ? p[i] : 1 - p[i]))),
      bins: [0, 0.2, 0.35, 0.5, 0.65, 0.8].map((lo, i, all) => {
        const hi = all[i + 1] || 1.01;
        const idx = p.map((_, j) => j).filter((j) => p[j] >= lo && p[j] < hi);
        return { lo, hi, n: idx.length, said: idx.length ? mean(idx.map((j) => p[j])) : null, won: idx.length ? mean(idx.map((j) => rows[j].y)) : null };
      }),
    };
  }

  root.WF = { FACTORS, SIGN, GAMES, mean, sd, toObjects, fourFactors, prepare, solve, ols, fit, expectedPct, leaveOneSeasonOut, nextSeason, rate, comparables, shrinkage, steady, fitLogit, gameRows, winProb, scoreLogit };
})(typeof window === 'undefined' ? globalThis : window);
