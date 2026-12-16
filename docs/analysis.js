/*
 * Match analysis for upcoming fixtures – no DOM. Browser: window.Analysis, Node: require.
 *
 * Every number is computed only from matches dated strictly BEFORE the
 * fixture's date. The fixture's own score is never read (an upcoming match
 * has none, and a past match used in a test is treated the same way).
 * Language is descriptive: these are historical frequencies, not advice.
 *
 * Fixture shape:
 *   { div, date, time, home, away,
 *     odds: { b365: {H,D,A,O,U}, max: {H,D,A,O,U} },
 *     ah:   { line, b365: {H,A}, max: {H,A} } | null,
 *     elo:  { home, away, date } }
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const S = isNode ? require('./strategies.js') : root.Strategies;
  const B = isNode ? require('./backtest.js') : root.Backtest;

  const MIN_N = 30;               // below this a frequency is flagged "yetersiz veri"
  const ODDS_BAND = 0.10;         // ±10 % odds band for "similar matches"
  const ELO_BAND = 25;            // ±25 Elo-difference points for "similar matches"
  const GAP_BAND = 0.025;         // ±2.5 percentage points for "similar gap"
  const BUCKET = 50;              // Elo-difference bucket width
  const OUT = ['H', 'D', 'A'];

  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const ok = (x) => isNum(x) && x > 1;
  const enough = (n) => n >= MIN_N;
  const rate = (k, n) => (n ? k / n : null);
  const resultOf = (m) => (m.fth > m.fta ? 'H' : m.fth < m.fta ? 'A' : 'D');

  // ---------- index ----------
  function createIndex(matches) {
    const ms = matches.filter(B.isPlayed).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const byTeam = new Map();
    ms.forEach((m, i) => {
      for (const t of [m.home, m.away]) { if (!byTeam.has(t)) byTeam.set(t, []); byTeam.get(t).push(i); }
    });
    return { ms, byTeam, cache: new Map() };
  }
  // number of matches dated strictly before `date`
  function cutoff(ix, date) {
    let lo = 0, hi = ix.ms.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ix.ms[mid].date < date) lo = mid + 1; else hi = mid; }
    return lo;
  }
  function teamPast(ix, team, k) {
    const list = ix.byTeam.get(team) || [];
    const out = [];
    for (const i of list) { if (i >= k) break; out.push(ix.ms[i]); }
    return out;
  }

  // ---------- market ----------
  function normalize(odds, keys) {
    if (!keys.every((k) => ok(odds && odds[k]))) return null;
    const inv = keys.map((k) => 1 / odds[k]);
    const sum = inv.reduce((a, b) => a + b, 0);
    const p = {}; keys.forEach((k, i) => { p[k] = inv[i] / sum; });
    return { odds: Object.fromEntries(keys.map((k) => [k, odds[k]])), margin: sum - 1, p };
  }
  function market(fx, keys) {
    return { b365: normalize(fx.odds && fx.odds.b365, keys), max: normalize(fx.odds && fx.odds.max, keys) };
  }

  // ---------- Elo buckets ----------
  function bucketOf(diff) { return Math.floor(diff / BUCKET); }
  function bucketLabel(b) {
    const lo = b * BUCKET, hi = lo + BUCKET, s = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x);
    return `${s(lo)} … ${s(hi)}`;
  }
  const eloDiff = (m) => (isNum(m.hElo) && isNum(m.aElo) ? m.hElo - m.aElo : null);

  // outcome counts per Elo bucket, all leagues and per league, for matches before cutoff k (cached)
  function calibTable(ix, k) {
    const key = 'calib:' + k;
    if (ix.cache.has(key)) return ix.cache.get(key);
    const all = {}, byDiv = {};
    const add = (t, b, r) => { const c = t[b] || (t[b] = { n: 0, H: 0, D: 0, A: 0 }); c.n++; c[r]++; };
    for (let i = 0; i < k; i++) {
      const m = ix.ms[i], d = eloDiff(m); if (d === null) continue;
      const b = bucketOf(d), r = resultOf(m);
      add(all, b, r); add(byDiv[m.div] || (byDiv[m.div] = {}), b, r);
    }
    const t = { all, byDiv };
    ix.cache.set(key, t);
    return t;
  }
  const dist = (c) => (c && c.n ? { n: c.n, H: c.H / c.n, D: c.D / c.n, A: c.A / c.n } : { n: 0, H: null, D: null, A: null });

  function eloSection(ix, fx, k) {
    const h = fx.elo && fx.elo.home, a = fx.elo && fx.elo.away;
    if (!isNum(h) || !isNum(a)) return { available: false, reason: 'Takımlardan en az birinin Elo değeri yok.' };
    const diff = h - a, b = bucketOf(diff), t = calibTable(ix, k);
    return {
      available: true, home: h, away: a, diff, bucket: b, bucketLabel: bucketLabel(b), snapshot: fx.elo.date,
      league: dist((t.byDiv[fx.div] || {})[b]), all: dist(t.all[b]),
    };
  }

  // What a similar (Elo-frequency − market) gap looked like in the past (all leagues, B365 odds).
  function gapSection(ix, fx, k, elo, mkt) {
    if (!elo.available) return { available: false, reason: 'Elo değeri olmadığı için karşılaştırma yapılamıyor.' };
    if (!mkt.b365) return { available: false, reason: 'Bet365 1X2 oranı olmadığı için karşılaştırma yapılamıyor.' };
    if (!enough(elo.all.n)) return { available: false, reason: `Bu Elo aralığında yetersiz veri (n=${elo.all.n}).` };
    const t = calibTable(ix, k);
    const cur = {}; OUT.forEach((o) => { cur[o] = elo.all[o] - mkt.b365.p[o]; });
    const acc = Object.fromEntries(OUT.map((o) => [o, { n: 0, wins: 0, sumP: 0, profit: 0 }]));
    for (let i = 0; i < k; i++) {
      const m = ix.ms[i], d = eloDiff(m); if (d === null) continue;
      const nm = normalize(m.b365, OUT); if (!nm) continue;
      const c = t.all[bucketOf(d)]; if (!c || !enough(c.n)) continue;
      const r = resultOf(m);
      for (const o of OUT) {
        const g = c[o] / c.n - nm.p[o];
        if (Math.abs(g - cur[o]) > GAP_BAND) continue;
        const x = acc[o]; x.n++; x.sumP += nm.p[o];
        if (r === o) { x.wins++; x.profit += m.b365[o] - 1; } else x.profit -= 1;
      }
    }
    const out = {};
    for (const o of OUT) {
      const x = acc[o];
      out[o] = { gap: cur[o], n: x.n, enough: enough(x.n), impliedAvg: rate(x.sumP, x.n), actual: rate(x.wins, x.n),
        diffVsImplied: x.n ? x.wins / x.n - x.sumP / x.n : null, roi: x.n ? x.profit / x.n : null };
    }
    return { available: true, band: GAP_BAND, outcomes: out };
  }

  // ---------- similar matches ----------
  const within = (x, ref, band) => ok(x) && ok(ref) && Math.abs(x / ref - 1) <= band;
  function similarSection(ix, fx, k, elo) {
    const o = fx.odds && fx.odds.b365;
    if (!o || !ok(o.H) || !ok(o.A)) return { available: false, reason: 'Bet365 1X2 oranı olmadığı için benzer maç aranamıyor.' };
    const useElo = elo.available;
    const scopes = { league: [], all: [] };
    for (let i = 0; i < k; i++) {
      const m = ix.ms[i];
      if (!within(m.b365.H, o.H, ODDS_BAND) || !within(m.b365.A, o.A, ODDS_BAND)) continue;
      if (useElo) { const d = eloDiff(m); if (d === null || Math.abs(d - elo.diff) > ELO_BAND) continue; }
      scopes.all.push(m); if (m.div === fx.div) scopes.league.push(m);
    }
    const summarize = (list) => {
      const s = { n: list.length, H: 0, D: 0, A: 0, roi: {}, enough: enough(list.length) };
      const pr = { H: 0, D: 0, A: 0 }, cnt = { H: 0, D: 0, A: 0 };
      for (const m of list) {
        const r = resultOf(m); s[r]++;
        for (const x of OUT) { if (!ok(m.b365[x])) continue; cnt[x]++; pr[x] += r === x ? m.b365[x] - 1 : -1; }
      }
      for (const x of OUT) { s['p' + x] = rate(s[x], s.n); s.roi[x] = cnt[x] ? pr[x] / cnt[x] : null; }
      s.p1X = rate(s.H + s.D, s.n); s.pX2 = rate(s.D + s.A, s.n); s.p12 = rate(s.H + s.A, s.n);
      s.recent = list.slice(-5).reverse().map((m) => ({ date: m.date, div: m.div, home: m.home, away: m.away, score: `${m.fth}-${m.fta}`, odds: m.b365 }));
      return s;
    };
    return { available: true, oddsBand: ODDS_BAND, eloBand: useElo ? ELO_BAND : null,
      note: useElo ? null : 'Elo değeri olmadığı için yalnızca oran bandı kullanıldı.',
      league: summarize(scopes.league), all: summarize(scopes.all) };
  }

  // ---------- Over/Under ----------
  const totalGoals = (m) => m.fth + m.fta;
  function lineFreq(list, line, valueFn) {
    let n = 0, over = 0;
    for (const m of list) { const v = valueFn(m); if (!isNum(v)) continue; n++; if (v > line) over++; }
    return { n, over: rate(over, n), under: rate(n - over, n), enough: enough(n) };
  }
  const uniq = (list) => [...new Set(list)];   // a head-to-head match appears in both teams' lists once
  function lastN(list, n, pred) { const out = []; for (let i = list.length - 1; i >= 0 && out.length < n; i--) if (!pred || pred(list[i])) out.push(list[i]); return out; }

  function goalLine(ix, fx, k, line, overOdd, underOdd) {
    const season = B.seasonOf(fx.date);
    const lg = [], lgSeason = [];
    for (let i = 0; i < k; i++) { const m = ix.ms[i]; if (m.div !== fx.div) continue; lg.push(m); if (m.season === season) lgSeason.push(m); }
    const teams = uniq([...lastN(teamPast(ix, fx.home, k), 10), ...lastN(teamPast(ix, fx.away, k), 10)]);
    let mk = null;
    if (ok(overOdd) && ok(underOdd)) { const n = normalize({ O: overOdd, U: underOdd }, ['O', 'U']); mk = { normalized: true, pOver: n.p.O, pUnder: n.p.U, margin: n.margin }; }
    else if (ok(overOdd)) mk = { normalized: false, pOver: 1 / overOdd, note: 'Yalnız bir tarafın oranı girildiği için bahisçi payı ayıklanamadı; şans doğrudan bu orandan hesaplandı.' };
    else if (ok(underOdd)) mk = { normalized: false, pUnder: 1 / underOdd, note: 'Yalnız bir tarafın oranı girildiği için bahisçi payı ayıklanamadı; şans doğrudan bu orandan hesaplandı.' };
    return {
      line, market: mk,
      leagueSeason: lineFreq(lgSeason, line, totalGoals), leagueAll: lineFreq(lg, line, totalGoals),
      teamsLast10: lineFreq(teams, line, totalGoals),
    };
  }

  function ouSection(ix, fx, k) {
    const mk = market(fx, ['O', 'U']);
    const base = goalLine(ix, fx, k, 2.5, fx.odds && fx.odds.b365 && fx.odds.b365.O, fx.odds && fx.odds.b365 && fx.odds.b365.U);
    const o = fx.odds && fx.odds.b365;
    let similar = { available: false, reason: 'Bet365 Alt/Üst oranı olmadığı için benzer maç aranamıyor.' };
    if (o && ok(o.O)) {
      const sc = { league: { n: 0, over: 0, pO: 0, pU: 0, cO: 0, cU: 0 }, all: { n: 0, over: 0, pO: 0, pU: 0, cO: 0, cU: 0 } };
      for (let i = 0; i < k; i++) {
        const m = ix.ms[i]; if (!within(m.b365.O, o.O, ODDS_BAND)) continue;
        const isOver = totalGoals(m) > 2.5;
        for (const s of m.div === fx.div ? [sc.league, sc.all] : [sc.all]) {
          s.n++; if (isOver) s.over++;
          s.cO++; s.pO += isOver ? m.b365.O - 1 : -1;
          if (ok(m.b365.U)) { s.cU++; s.pU += isOver ? -1 : m.b365.U - 1; }
        }
      }
      const f = (s) => ({ n: s.n, over: rate(s.over, s.n), enough: enough(s.n), roiOver: s.cO ? s.pO / s.cO : null, roiUnder: s.cU ? s.pU / s.cU : null });
      similar = { available: true, band: ODDS_BAND, league: f(sc.league), all: f(sc.all) };
    }
    return { market: mk, history: base, similar };
  }

  // ---------- double chance (derived) ----------
  function doubleChance(mkt, sim) {
    const n = mkt.b365; if (!n) return { available: false, reason: 'Bet365 1X2 oranı yok.' };
    const o = n.odds, approx = (a, b) => 1 / (1 / a + 1 / b);
    const row = (key, a, b) => ({ key, approxOdd: approx(o[a], o[b]), p: n.p[a] + n.p[b], fairOdd: 1 / (n.p[a] + n.p[b]),
      similarLeague: sim.available ? { n: sim.league.n, p: sim.league['p' + key] } : null,
      similarAll: sim.available ? { n: sim.all.n, p: sim.all['p' + key] } : null });
    return { available: true, note: 'yaklaşık (bahisçinin gerçek oranı değil)', rows: [row('1X', 'H', 'D'), row('X2', 'D', 'A'), row('12', 'H', 'A')] };
  }

  // ---------- Asian handicap ----------
  // Home-side result for line L (home handicap). Quarter lines are split in two halves.
  function ahResult(margin, line) {
    const halves = Math.round(line * 4) % 2 !== 0 ? [line - 0.25, line + 0.25] : [line, line];
    const r = halves.map((l) => { const v = margin + l; return v > 0 ? 1 : v < 0 ? -1 : 0; });
    const s = r[0] + r[1];
    return s === 2 ? 'win' : s === 1 ? 'halfWin' : s === 0 ? 'push' : s === -1 ? 'halfLoss' : 'loss';
  }
  function ahSection(ix, fx, k) {
    if (!fx.ah || !isNum(fx.ah.line)) return { available: false, reason: 'Fikstür dosyasında bu maç için Asya handikapı yok.' };
    const L = fx.ah.line;
    const mk = { b365: normalize(fx.ah.b365, ['H', 'A']), max: normalize(fx.ah.max, ['H', 'A']) };
    const z = () => ({ n: 0, win: 0, halfWin: 0, push: 0, halfLoss: 0, loss: 0 });
    const lg = z(), all = z();
    for (let i = 0; i < k; i++) {
      const m = ix.ms[i]; if (!isNum(m.ahh) || Math.abs(m.ahh - L) > 1e-9) continue;
      const r = ahResult(m.fth - m.fta, L);
      all.n++; all[r]++; if (m.div === fx.div) { lg.n++; lg[r]++; }
    }
    const f = (s) => Object.assign({ enough: enough(s.n) }, s, s.n ? { pWin: s.win / s.n, pHalfWin: s.halfWin / s.n, pPush: s.push / s.n, pHalfLoss: s.halfLoss / s.n, pLoss: s.loss / s.n } : {});
    return { available: true, line: L, market: mk, league: f(lg), all: f(all) };
  }

  // ---------- teams ----------
  function teamSection(ix, fx, k, side) {
    const team = side === 'H' ? fx.home : fx.away;
    const past = teamPast(ix, team, k);
    if (!past.length) return { team, available: false, reason: 'Veri setinde bu takımın geçmiş maçı yok (ad eşleşmemiş olabilir).' };
    const season = B.seasonOf(fx.date);
    const venue = past.filter((m) => (side === 'H' ? m.home === team : m.away === team));
    const last10 = lastN(venue, 10).map((m) => {
      const gf = side === 'H' ? m.fth : m.fta, ga = side === 'H' ? m.fta : m.fth;
      return { date: m.date, div: m.div, opp: side === 'H' ? m.away : m.home, score: `${m.fth}-${m.fta}`,
        res: gf > ga ? 'G' : gf < ga ? 'M' : 'B', odd: m.b365[side] };
    });
    const seasonOdds = venue.filter((m) => m.season === season && ok(m.b365[side])).map((m) => m.b365[side]);
    const avg = seasonOdds.length ? seasonOdds.reduce((a, b) => a + b, 0) / seasonOdds.length : null;
    const cur = fx.odds && fx.odds.b365 && fx.odds.b365[side];
    const pts = (m) => { const gf = m.home === team ? m.fth : m.fta, ga = m.home === team ? m.fta : m.fth; return gf > ga ? 3 : gf === ga ? 1 : 0; };
    const lastAll = lastN(past, 5);
    return {
      team, available: true, venue: side === 'H' ? 'ev sahibi' : 'deplasman', last10,
      seasonAvgOdd: avg, seasonOddN: seasonOdds.length, currentOdd: ok(cur) ? cur : null,
      oddDiffPct: avg && ok(cur) ? cur / avg - 1 : null,
      form3: lastN(past, 3).reduce((s, m) => s + pts(m), 0), form5: lastAll.reduce((s, m) => s + pts(m), 0),
      formN: lastAll.length,
    };
  }

  // ---------- corners ----------
  const totalCorners = (m) => (isNum(m.hc) && isNum(m.ac) ? m.hc + m.ac : null);
  function cornerSection(ix, fx, k, line, overOdd, underOdd) {
    const has = (m) => totalCorners(m) !== null;
    const h = lastN(teamPast(ix, fx.home, k), 10, has), a = lastN(teamPast(ix, fx.away, k), 10, has);
    const season = B.seasonOf(fx.date);
    const lg = [], lgSeason = [];
    for (let i = 0; i < k; i++) { const m = ix.ms[i]; if (m.div !== fx.div || !has(m)) continue; lg.push(m); if (m.season === season) lgSeason.push(m); }
    const stats = (list) => {
      const v = list.map(totalCorners); const n = v.length;
      if (!n) return { n: 0, avg: null, hist: {}, enough: false };
      const hist = {}; v.forEach((x) => { hist[x] = (hist[x] || 0) + 1; });
      return { n, avg: v.reduce((s, x) => s + x, 0) / n, min: Math.min(...v), max: Math.max(...v), hist, enough: enough(n),
        oldest: list.length ? list.map((m) => m.date).sort()[0] : null };
    };
    const out = {
      home: stats(h), away: stats(a), combined: stats(uniq([...h, ...a])), leagueSeason: stats(lgSeason), leagueAll: stats(lg),
      noRoi: 'Veri setinde geçmiş korner oranı olmadığı için korner bahsinde ROI hesaplanmaz.',
      available: h.length + a.length > 0,
      reason: h.length + a.length > 0 ? null : 'Bu takımların geçmiş maçlarında korner verisi yok.',
    };
    if (isNum(line)) {
      let mk = null;
      if (ok(overOdd) && ok(underOdd)) { const n = normalize({ O: overOdd, U: underOdd }, ['O', 'U']); mk = { normalized: true, pOver: n.p.O, pUnder: n.p.U, margin: n.margin }; }
      else if (ok(overOdd)) mk = { normalized: false, pOver: 1 / overOdd, note: 'Yalnız bir tarafın oranı girildiği için bahisçi payı ayıklanamadı; şans doğrudan bu orandan hesaplandı.' };
      else if (ok(underOdd)) mk = { normalized: false, pUnder: 1 / underOdd, note: 'Yalnız bir tarafın oranı girildiği için bahisçi payı ayıklanamadı; şans doğrudan bu orandan hesaplandı.' };
      out.line = { line, market: mk, teamsLast10: lineFreq(uniq([...h, ...a]), line, totalCorners),
        leagueSeason: lineFreq(lgSeason, line, totalCorners), leagueAll: lineFreq(lg, line, totalCorners) };
    }
    return out;
  }

  // ---------- strategies ----------
  function strategySection(fx, home, away) {
    const view = { div: fx.div, date: fx.date, home: fx.home, away: fx.away,
      hElo: fx.elo && isNum(fx.elo.home) ? fx.elo.home : null, aElo: fx.elo && isNum(fx.elo.away) ? fx.elo.away : null,
      f3h: home.available ? home.form3 : null, f5h: home.available ? home.form5 : null,
      f3a: away.available ? away.form3 : null, f5a: away.available ? away.form5 : null };
    const odds = Object.assign({ H: null, D: null, A: null, O: null, U: null }, (fx.odds && fx.odds.b365) || {});
    return Object.keys(S.STRATEGIES).map((k) => Object.assign({ key: k }, S.explain(k, view, {}, odds)));
  }

  // ---------- plain-language summary (top of the card) ----------
  const SUMMARY_ELO_HALF = 50;   // Elo window: fixture difference ±50 (e.g. 303 … 403)
  function counts(list) {
    const c = { n: list.length, H: 0, D: 0, A: 0 };
    for (const m of list) c[resultOf(m)]++;
    c.enough = enough(c.n);
    return c;
  }
  /* How "similar odds" are matched (summary only). All three 1X2 odds (1, X, 2) must match:
     exact / abs02 / abs05: every odd within 0, 0.02, 0.05 of this match's odd;
     pct10: every odd within ±10 % of this match's odd;
     near100: the 100 matches whose largest relative odd difference max(|o−x|/x) is smallest,
     ties -> newer date first. */
  const SIM_METHODS = {
    exact: { label: 'Birebir (±0.00)', abs: 0 },
    abs02: { label: '±0.02', abs: 0.02 },
    abs05: { label: '±0.05', abs: 0.05 },
    pct10: { label: '±%10 (mevcut)', pct: ODDS_BAND },
    near100: { label: 'En yakın 100 maç', nearest: 100 },
  };
  const DEFAULT_SIM = 'near100';
  const oddDist = (a, b) => Math.round(Math.abs(a - b) * 1e6) / 1e6;   // odds have 2 decimals; avoid float noise

  // half-time / full-time distribution; matches without a half-time result are skipped and counted
  const HTFT_ORDER = ['HH', 'DH', 'AH', 'HD', 'DD', 'AD', 'HA', 'DA', 'AA'];   // 1/1, 0/1, 2/1, 1/0, 0/0, 2/0, 1/2, 0/2, 2/2
  const SIGN = { H: '1', D: '0', A: '2' };
  function htft(list) {
    const c = Object.fromEntries(HTFT_ORDER.map((x) => [x, 0]));
    let n = 0, skipped = 0;
    for (const m of list) { if (!m.htr) { skipped++; continue; } n++; c[m.htr + resultOf(m)]++; }
    const rows = HTFT_ORDER.map((key, i) => ({ key, ht: SIGN[key[0]], ft: SIGN[key[1]], label: SIGN[key[0]] + '/' + SIGN[key[1]], k: c[key], order: i }));
    const top = rows.filter((r) => r.k > 0).sort((a, b) => b.k - a.k || a.order - b.order).slice(0, 3).map((r) => r.key);
    return { n, skipped, rows, top, enough: enough(n) };
  }

  // counts + the odds range actually covered (per outcome) + HT/FT
  function group(list, src, extra) {
    const g = Object.assign(counts(list), extra || {});
    g.range = {};
    for (const o of OUT) {
      const xs = list.map((m) => m[src][o]);
      g.range[o] = xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
    }
    g.htft = htft(list);
    return g;
  }

  // picker for one method: (test) -> matches before index k with all three odds similar to x
  function simPicker(ix, k, src, x, key) {
    const M = SIM_METHODS[key];
    const has3 = (m) => OUT.every((o) => ok(m[src][o]));
    if (M.nearest) {
      const rel = (m) => Math.round(Math.max(...OUT.map((o) => Math.abs(m[src][o] - x[o]) / x[o])) * 1e6) / 1e6;
      return (test) => {
        const cand = [];
        for (let i = 0; i < k; i++) { const m = ix.ms[i]; if (has3(m) && test(m)) cand.push(i); }
        if (cand.length <= M.nearest) return cand.map((i) => ix.ms[i]);
        const ds = Float64Array.from(cand, (i) => rel(ix.ms[i])).sort();
        const cut = ds[M.nearest - 1];
        const below = [], tie = [];
        for (const i of cand) { const d = rel(ix.ms[i]); if (d < cut) below.push(i); else if (d === cut) tie.push(i); }
        tie.sort((a, b) => b - a);   // ix.ms is sorted by date: higher index = newer
        return below.concat(tie.slice(0, M.nearest - below.length)).map((i) => ix.ms[i]);
      };
    }
    const inBand = M.pct
      ? (m) => OUT.every((o) => m[src][o] >= x[o] * (1 - M.pct) - 1e-9 && m[src][o] <= x[o] * (1 + M.pct) + 1e-9)
      : (m) => OUT.every((o) => oddDist(m[src][o], x[o]) <= M.abs);
    return (test) => { const out = []; for (let i = 0; i < k; i++) { const m = ix.ms[i]; if (has3(m) && inBand(m) && test(m)) out.push(m); } return out; };
  }
  function bandOf(x, key) {
    const M = SIM_METHODS[key];
    if (M.nearest) return null;
    return Object.fromEntries(OUT.map((o) => [o, M.pct ? [x[o] * (1 - M.pct), x[o] * (1 + M.pct)] : [Math.max(1, x[o] - M.abs), x[o] + M.abs]]));
  }
  function similarSets(ix, k, div, season, src, x, method) {
    const key = SIM_METHODS[method] ? method : DEFAULT_SIM, M = SIM_METHODS[key];
    const pick = simPicker(ix, k, src, x, key);
    const inSeason = (m) => m.div === div && m.season === season;
    const inLast3 = (m) => m.div === div && m.season >= season - 2 && m.season <= season;
    const res = { method: key, label: M.label, x: { H: x.H, D: x.D, A: x.A }, band: bandOf(x, key), target: M.nearest || null };
    res.season = group(pick(inSeason), src);
    res.last3 = group(pick(inLast3), src, { from: B.seasonLabel(season - 2), to: B.seasonLabel(season) });
    res.all = group(pick(() => true), src);
    // always: are there past matches with exactly these three odds?
    const ex = key === 'exact' ? null : simPicker(ix, k, src, x, 'exact');
    res.exact = ex ? { all: counts(ex(() => true)), league: counts(ex((m) => m.div === div)) } : { all: res.all, league: counts(pick((m) => m.div === div)) };
    return res;
  }

  // odds AND Elo together: matches (all leagues) whose Elo difference is within ±SUMMARY_ELO_HALF of this one,
  // and whose three odds are similar by the chosen method
  function combinedSet(ix, k, src, x, method, eloD) {
    const key = SIM_METHODS[method] ? method : DEFAULT_SIM;
    const lo = eloD - SUMMARY_ELO_HALF, hi = eloD + SUMMARY_ELO_HALF;
    const list = simPicker(ix, k, src, x, key)((m) => { const d = eloDiff(m); return d !== null && d >= lo && d <= hi; });
    return Object.assign(group(list, src), { method: key, target: SIM_METHODS[key].nearest || null, band: bandOf(x, key), eloLo: lo, eloHi: hi, eloDiff: eloD });
  }

  function summary(ix, fx, k, method) {
    const src = fx.odds && fx.odds.b365 && OUT.every((o) => ok(fx.odds.b365[o])) ? 'b365'
      : fx.odds && fx.odds.max && OUT.every((o) => ok(fx.odds.max[o])) ? 'max' : null;
    const out = { home: fx.home, away: fx.away, div: fx.div, season: B.seasonOf(fx.date) };
    // season size of this league so far (matches before the fixture date)
    let sn = 0, sLast = null;
    for (let i = 0; i < k; i++) { const m = ix.ms[i]; if (m.div === fx.div && m.season === out.season) { sn++; sLast = m.date; } }
    out.seasonInfo = { season: out.season, label: B.seasonLabel(out.season), n: sn, lastDate: sLast };
    if (!src) { out.reason = '1X2 oranı girilmediği için oran özetleri gösterilemiyor.'; }
    else {
      const o = fx.odds[src], nm = normalize(o, OUT);
      out.odds = { H: o.H, D: o.D, A: o.A, source: src === 'b365' ? 'Bet365' : 'en yüksek oran' };
      out.chance = nm.p;
      out.fav = OUT.reduce((a, b) => (nm.p[b] > nm.p[a] ? b : a), 'H');
      // past matches whose three odds (1, X, 2) are similar, chosen by `method`, using the same odds source
      out.similar = similarSets(ix, k, fx.div, out.season, src, o, method);
      const eh = fx.elo && fx.elo.home, ea = fx.elo && fx.elo.away;
      out.combined = isNum(eh) && isNum(ea) ? combinedSet(ix, k, src, o, method, eh - ea)
        : { reason: 'Takımlardan en az birinin güç puanı (Elo) olmadığı için oran ve güç puanı birlikte değerlendirilemedi.' };
      // flat 1-unit stake on the bookmaker's most likely outcome, in past matches whose odd for that outcome was within ±10 %
      const f = out.fav, flo = o[f] * (1 - ODDS_BAND), fhi = o[f] * (1 + ODDS_BAND);
      let n = 0, profit = 0;
      for (let i = 0; i < k; i++) {
        const m = ix.ms[i], x = m[src][f];
        if (!ok(x) || x < flo || x > fhi) continue;
        n++; profit += resultOf(m) === f ? x - 1 : -1;
      }
      out.profit = { outcome: f, lo: flo, hi: fhi, n, per100: n ? profit / n * 100 : null, enough: enough(n) };
    }
    // Elo: past matches (all leagues) whose Elo difference is within ±50 of this one
    const h = fx.elo && fx.elo.home, a = fx.elo && fx.elo.away;
    if (isNum(h) && isNum(a)) {
      const d = h - a, lo = d - SUMMARY_ELO_HALF, hi = d + SUMMARY_ELO_HALF, list = [];
      for (let i = 0; i < k; i++) { const m = ix.ms[i], x = eloDiff(m); if (x !== null && x >= lo && x <= hi) list.push(m); }
      out.elo = Object.assign({ home: h, away: a, diff: d, lo, hi, snapshot: fx.elo.date }, counts(list));
    } else out.elo = { reason: 'Takımlardan en az birinin güç puanı (Elo) yok.' };
    // Over/Under 2.5 (only when odds were given)
    const ou = fx.odds && ((fx.odds.b365 && ok(fx.odds.b365.O) && ok(fx.odds.b365.U) && fx.odds.b365) || (fx.odds.max && ok(fx.odds.max.O) && ok(fx.odds.max.U) && fx.odds.max));
    if (ou) {
      const nm = normalize(ou, ['O', 'U']);
      let n = 0, over = 0;
      for (let i = 0; i < k; i++) { const m = ix.ms[i]; if (m.div === fx.div && m.season === out.season) { n++; if (totalGoals(m) > 2.5) over++; } }
      out.ou = { O: ou.O, U: ou.U, pOver: nm.p.O, season: { n, over, enough: enough(n) } };
    }
    return out;
  }

  // ---------- card ----------
  /* opts: { corner: {line, over, under}, goalLines: [{line, over, under}] } */
  function card(ix, fx, opts) {
    opts = opts || {};
    if (!fx || !fx.home || !fx.away || !/^\d{4}-\d{2}-\d{2}$/.test(fx.date || '')) return { error: 'Maç bilgisi eksik (lig, tarih, takımlar).' };
    const k = cutoff(ix, fx.date);
    const m1x2 = market(fx, OUT);
    const elo = eloSection(ix, fx, k);
    const similar = similarSection(ix, fx, k, elo);
    const home = teamSection(ix, fx, k, 'H'), away = teamSection(ix, fx, k, 'A');
    const c = opts.corner || {};
    return {
      fixture: fx, historyUntil: k ? ix.ms[k - 1].date : null, historyN: k, minN: MIN_N,
      eloComputed: !!(fx.elo && fx.elo.date && fx.elo.date > (opts.eloComputedAfter || '2026-09-01')),
      m1x2, elo, gap: gapSection(ix, fx, k, elo, m1x2), similar,
      doubleChance: doubleChance(m1x2, similar), ou: ouSection(ix, fx, k), ah: ahSection(ix, fx, k),
      home, away, strategies: strategySection(fx, home, away),
      corners: cornerSection(ix, fx, k, c.line, c.over, c.under),
      summary: summary(ix, fx, k, opts.simMethod),
      goalLines: (opts.goalLines || []).filter((g) => isNum(g.line)).map((g) => goalLine(ix, fx, k, g.line, g.over, g.under)),
    };
  }

  const api = { createIndex, card, summary, htft, SIM_METHODS, DEFAULT_SIM, HTFT_ORDER, normalize, bucketOf, bucketLabel, ahResult, MIN_N, ODDS_BAND, ELO_BAND, GAP_BAND };
  if (isNode) module.exports = api;
  else root.Analysis = api;
})(typeof self !== 'undefined' ? self : this);
