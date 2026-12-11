/*
 * Player Winning Factor: splits each team's Winning Factor among its players.
 *
 * 1. Turn each player's box score into rates per 100 possessions, against an average player.
 * 2. Learn what each stat is worth by asking how well last season's player rates predict how
 *    many games this season's teams win. Stats that travel with players get the credit.
 * 3. Give every player the value of their minutes and their stats, then share whatever the box
 *    score misses by minutes, so a roster always adds up to its team's Winning Factor.
 * 4. Grade any other set of weights on the same test, for "Beat the model".
 */
(function (root) {
  'use strict';
  const WF = root.WF, { GAMES, mean, ols, expectedPct } = WF;

  // sc is points beyond what average shooting would score on the same shots.
  const STATS = ['sc', 'tov', 'reb', 'ast', 'stl', 'blk', 'pf'];
  const DIALS = [...STATS, 'pts']; // plain points can be weighed too, though the model leaves them out
  const GROUPS = { scoring: ['sc', 'pts'], passing: ['ast', 'tov'], rebounding: ['reb'], defense: ['stl', 'blk', 'pf'] };
  const STEADY = 500; // minutes of average play blended into last season's rates
  const key = (season, id) => season + '-' + id;
  const shots = (t) => t.fga + 0.44 * t.fta;
  const plays = (t) => shots(t) + t.tov - t.orb;
  const groupBy = (rows, f) => { const m = new Map(); for (const r of rows) { const k = f(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

  // League totals per 100 possessions, by season.
  function leagues(teams) {
    const out = new Map();
    for (const [season, rows] of groupBy(teams, (t) => t.season)) {
      const sum = (f) => rows.reduce((s, t) => s + f(t), 0), per = 100 / sum(plays);
      out.set(season, { pts: per * sum((t) => t.pts), pointsPerShot: sum((t) => t.pts) / sum(shots), pace: sum(plays) / sum((t) => t.gp), tov: per * sum((t) => t.tov), reb: per * sum((t) => t.orb + t.drb), ast: per * sum((t) => t.ast), stl: per * sum((t) => t.stl), blk: per * sum((t) => t.blk), pf: per * sum((t) => t.pf) });
    }
    return out;
  }

  // A player's rates per 100 possessions on the floor, minus an average player's.
  function rates(p, team, league) {
    const floor = (p.min * plays(team)) / (team.gp * 48) / 100;
    const r = { sc: (p.pts - league.pointsPerShot * shots(p)) / floor };
    for (const k of DIALS.slice(1)) r[k] = p[k] / floor - league[k] / 5;
    return r;
  }

  // Attaches each player's team, rates and share of one lineup spot (1 = on the floor all season).
  function prepare(players, teams) {
    const by = new Map(teams.map((t) => [key(t.season, t.id), t])), lg = leagues(teams), out = [];
    for (const [k, roster] of groupBy(players, (p) => key(p.season, p.team))) {
      const t = by.get(k); if (!t) continue;
      const minutes = roster.reduce((s, p) => s + p.min, 0);
      for (const p of roster) out.push({ ...p, rates: rates(p, t, lg.get(t.season)), share: (5 * p.min) / minutes });
    }
    return out;
  }

  // Learns the weights, and tests them on seasons the fit never saw.
  function learn(prepared, teams, coef) {
    const before = new Map(prepared.map((p) => [key(p.season, p.id), p])), rosters = groupBy(prepared, (p) => key(p.season, p.team));
    const team = new Map(teams.map((t) => [key(t.season, t.id), t])), rows = [];
    for (const t of teams) {
      const last = team.get(key(t.season - 1, t.id)), sum = DIALS.map(() => 0);
      let unknown = 0;
      if (!teams.some((x) => x.season === t.season - 1)) continue;
      for (const p of rosters.get(key(t.season, t.id))) {
        const q = before.get(key(t.season - 1, p.id));
        if (!q) { unknown += p.share; continue; }
        DIALS.forEach((k, i) => { sum[i] += (p.share * q.rates[k] * q.min) / (q.min + STEADY); });
      }
      rows.push({ season: t.season, y: GAMES * (t.winPct - 0.5), x: [1, ...sum.slice(0, STATS.length), unknown], sum, unknown, record: last ? [1, GAMES * (last.winPct - 0.5)] : [1, 0] });
    }
    const miss = (x) => {
      const errors = [];
      for (const s of new Set(rows.map((r) => r.season))) {
        const train = rows.filter((r) => r.season !== s), b = ols(train.map((r) => r[x]), train.map((r) => r.y));
        for (const r of rows) if (r.season === s) errors.push(Math.abs(r.y - r[x].reduce((a, v, i) => a + v * b[i], 0)));
      }
      return mean(errors);
    };
    const b = ols(rows.map((r) => r.x), rows.map((r) => r.y)), beta = Object.fromEntries(STATS.map((k, i) => [k, b[i + 1]]));
    // Scale the weights so rosters match their own season's Winning Factor as closely as possible.
    const own = teams.map((t) => ({ net: GAMES * (expectedPct(coef, t) - 0.5), sum: DIALS.map((k) => rosters.get(key(t.season, t.id)).reduce((s, p) => s + p.share * p.rates[k], 0)) }));
    const model = { beta: toWins(own, beta), rows, own, n: rows.length, miss: miss('x'), recordMiss: miss('record') };
    model.zero = trial(model, {}); model.best = trial(model, model.beta);
    return model;
  }

  const weigh = (weights, sum) => DIALS.reduce((s, k, i) => s + (weights[k] || 0) * sum[i], 0);

  // Puts a set of weights on the scale of wins.
  function toWins(own, weights) {
    let top = 0, bottom = 0;
    for (const t of own) { const raw = weigh(weights, t.sum); top += raw * t.net; bottom += raw * raw; }
    const scale = bottom ? Math.max(0, top / bottom) : 0;
    return Object.fromEntries(DIALS.map((k) => [k, (weights[k] || 0) * scale]));
  }

  // Average miss, in wins, when a set of weights predicts each season from the one before.
  // Only the weights' relative sizes matter. A formula that points the wrong way counts as no formula.
  function trial(model, weights) {
    const { rows } = model, c = rows.map((r) => weigh(weights, r.sum)), used = c.some((v) => Math.abs(v) > 1e-9);
    let total = 0;
    for (const s of new Set(rows.map((r) => r.season))) {
      const train = rows.map((_, i) => i).filter((i) => rows[i].season !== s), y = train.map((i) => rows[i].y);
      let b = used ? ols(train.map((i) => [1, rows[i].unknown, c[i]]), y) : null;
      if (!b || b[2] < 0) b = [...ols(train.map((i) => [1, rows[i].unknown]), y), 0];
      rows.forEach((r, i) => { if (r.season === s) total += Math.abs(r.y - b[0] - b[1] * r.unknown - b[2] * c[i]); });
    }
    return total / rows.length;
  }

  // 0 is as good as using no stats at all, and 100 ties the model.
  function grade(model, weights) {
    const miss = trial(model, weights);
    return { miss, score: Math.round((100 * (model.zero - miss)) / (model.zero - model.best)), beta: toWins(model.own, weights) };
  }

  // Everything is in wins per 82 games. An average player on the floor all season is worth 8.2.
  function rate(model, prepared, teams, coef) {
    const rosters = groupBy(prepared, (p) => key(p.season, p.team)), out = [];
    for (const t of teams) {
      const roster = rosters.get(key(t.season, t.id)) || [];
      const rows = roster.map((p) => {
        const r = { ...p, minutes: (GAMES / 10) * p.share };
        for (const [g, stats] of Object.entries(GROUPS)) r[g] = p.share * stats.reduce((s, k) => s + (model.beta[k] || 0) * p.rates[k], 0);
        return r;
      });
      const seen = rows.reduce((s, r) => s + r.scoring + r.passing + r.rebounding + r.defense, 0);
      const rest = GAMES * (expectedPct(coef, t) - 0.5) - seen;
      for (const r of rows) { r.other = (rest * r.share) / 5; r.wf = r.minutes + r.scoring + r.passing + r.rebounding + r.defense + r.other; out.push(r); }
    }
    return out;
  }

  // A team's Winning Factor when some players sit and the rest of the roster covers their minutes.
  function without(wf, roster, out) {
    const left = roster.filter((p) => !out.has(p.id)), share = left.reduce((s, p) => s + p.share, 0) / 5;
    if (left.length === roster.length || !share) return wf;
    return GAMES / 2 + left.reduce((s, p) => s + p.wf - p.minutes, 0) / share;
  }

  // Wins over a season from one more of a stat every game.
  const onePerGame = (model, pace) => Object.fromEntries(STATS.map((k) => [k, (model.beta[k] * 100) / pace]));

  root.WF_PLAYER = { STATS, DIALS, GROUPS, grade, leagues, rates, prepare, learn, rate, without, onePerGame };
})(typeof window === 'undefined' ? globalThis : window);
