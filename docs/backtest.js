/*
 * Backtest engine – no DOM. Works in the browser (window.Backtest) and Node.
 * Depends on strategies.js (window.Strategies or require('./strategies.js')).
 */
(function (root) {
  'use strict';
  const S = (typeof module !== 'undefined' && module.exports) ? require('./strategies.js') : root.Strategies;

  const num = (v) => { if (v === '' || v == null) return null; const x = +v; return isFinite(x) ? x : null; };

  // Minimal CSV parser (handles quoted fields). Returns array of match objects.
  function parseCSV(text) {
    const lines = text.replace(/\r/g, '').split('\n');
    const head = splitLine(lines[0]);
    const ix = Object.fromEntries(head.map((h, i) => [h, i]));
    const out = [];
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i]) continue;
      const c = splitLine(lines[i]);
      const g = (k) => (ix[k] === undefined ? '' : c[ix[k]]);
      const date = g('Date');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      out.push({
        div: g('Div'), date, season: seasonOf(date), home: g('Home'), away: g('Away'),
        fth: num(g('FTH')), fta: num(g('FTA')),
        hElo: num(g('HElo')), aElo: num(g('AElo')),
        f3h: num(g('F3H')), f5h: num(g('F5H')), f3a: num(g('F3A')), f5a: num(g('F5A')),
        b365: { H: num(g('B365H')), D: num(g('B365D')), A: num(g('B365A')), O: num(g('B365O')), U: num(g('B365U')) },
        max: { H: num(g('MaxH')), D: num(g('MaxD')), A: num(g('MaxA')), O: num(g('MaxO')), U: num(g('MaxU')) },
        hc: num(g('HC')), ac: num(g('AC')), ahh: num(g('AHh')),
        htr: /^[HDA]$/.test(g('HTR')) ? g('HTR') : null,   // half-time result (post-match: never used for decisions)
      });
    }
    return out;
  }
  function splitLine(line) {
    if (line.indexOf('"') < 0) return line.split(',');
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur); return out;
  }

  // Season = starting year; July onwards belongs to the new season (2025-08-10 -> 2025 = "2025/26").
  function seasonOf(date) {
    const y = +date.slice(0, 4), m = +date.slice(5, 7);
    return m >= 7 ? y : y - 1;
  }
  const seasonLabel = (y) => `${y}/${String((y + 1) % 100).padStart(2, '0')}`;

  const isPlayed = (m) => m.fth !== null && m.fta !== null;

  // Did the pick win? Only called for played matches.
  function settle(pick, m) {
    const h = m.fth, a = m.fta;
    switch (pick) {
      case 'H': return h > a;
      case 'D': return h === a;
      case 'A': return h < a;
      case 'O': return h + a > 2.5;
      case 'U': return h + a < 2.5;
    }
    throw new Error('bad pick ' + pick);
  }

  /*
   * opts: { strategy, params, source: 'b365'|'max', divisions: [..] | null (all),
   *         seasonFrom, seasonTo (start years, inclusive), bankroll,
   *         stakeMode: 'fixed'|'percent', stakeValue }
   * matches must be sorted by date.
   */
  function run(matches, opts) {
    const strat = S.STRATEGIES[opts.strategy];
    const params = Object.assign(S.defaultParams(opts.strategy), opts.params || {});
    const divs = opts.divisions && opts.divisions.length ? new Set(opts.divisions) : null;
    const r = {
      strategy: opts.strategy, label: strat.label, market: strat.market,
      considered: 0, unplayed: 0, bets: 0, wins: 0, staked: 0, profit: 0,
      skipped: { odds: 0, elo: 0, form: 0 }, noBet: 0,
      start: opts.bankroll, bank: opts.bankroll, peak: opts.bankroll,
      maxDD: 0, maxDDPct: 0, busted: null, sumOdds: 0, curve: [], picks: { H: 0, D: 0, A: 0, O: 0, U: 0 },
    };
    r.curve.push({ date: null, bank: r.bank });
    for (const m of matches) {
      if (divs && !divs.has(m.div)) continue;
      if (m.season < opts.seasonFrom || m.season > opts.seasonTo) continue;
      if (!isPlayed(m)) { r.unplayed++; continue; }   // never part of a backtest
      r.considered++;
      if (r.busted) continue;
      const odds = m[opts.source] || m.b365;
      const d = S.decide(opts.strategy, m, params, odds);
      if (!d.bet) { if (d.skip) r.skipped[d.skip]++; else r.noBet++; continue; }
      const price = odds[d.pick];
      let stake = opts.stakeMode === 'percent' ? r.bank * opts.stakeValue / 100 : opts.stakeValue;
      stake = Math.min(stake, r.bank);
      if (stake <= 0) continue;
      const won = settle(d.pick, m);
      const pnl = won ? stake * (price - 1) : -stake;
      r.bets++; r.wins += won ? 1 : 0; r.staked += stake; r.profit += pnl; r.sumOdds += price; r.picks[d.pick]++;
      r.bank += pnl;
      if (r.bank > r.peak) r.peak = r.bank;
      const dd = r.peak - r.bank;
      if (dd > r.maxDD) r.maxDD = dd;
      if (r.peak > 0 && dd / r.peak > r.maxDDPct) r.maxDDPct = dd / r.peak;
      r.curve.push({ date: m.date, bank: r.bank });
      if (r.bank < 0.01) { r.bank = 0; r.busted = m.date; }
    }
    r.roi = r.staked ? r.profit / r.staked : 0;
    r.hitRate = r.bets ? r.wins / r.bets : 0;
    r.avgOdds = r.bets ? r.sumOdds / r.bets : 0;
    r.skippedTotal = r.skipped.odds + r.skipped.elo + r.skipped.form;
    return r;
  }

  // Thin a curve to at most n points for charting (keeps first/last and extremes per bucket).
  function downsample(curve, n) {
    if (curve.length <= n) return curve;
    const out = [curve[0]], step = (curve.length - 1) / (n - 2);
    for (let i = 1; i < n - 1; i++) {
      const a = Math.floor(1 + (i - 1) * step), b = Math.floor(1 + i * step);
      let lo = a, hi = a;
      for (let j = a; j < b && j < curve.length; j++) { if (curve[j].bank < curve[lo].bank) lo = j; if (curve[j].bank > curve[hi].bank) hi = j; }
      if (lo === hi) out.push(curve[lo]); else if (lo < hi) out.push(curve[lo], curve[hi]); else out.push(curve[hi], curve[lo]);
    }
    out.push(curve[curve.length - 1]);
    return out;
  }

  const api = { parseCSV, seasonOf, seasonLabel, settle, isPlayed, run, downsample };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Backtest = api;
})(typeof self !== 'undefined' ? self : this);
