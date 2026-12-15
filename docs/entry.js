/*
 * Manual match entry – pure logic, no DOM (browser: window.Entry, Node: require).
 * Teams come from the data, lines from fixed lists; the user only types odds.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const B = isNode ? require('./backtest.js') : root.Backtest;

  const STORAGE_KEY = 'bt.manualMatches.v1';
  const GOAL_LINES = [1.5, 2.5, 3.5];
  const CORNER_LINES = [7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5];
  const AH_LINES = Array.from({ length: 21 }, (_, i) => -2.5 + i * 0.25);
  const THRESHOLDS = [3, 5, 10];
  const OTHER = '__other__';

  // ---------- teams ----------
  // Teams of a league in one season (start year), alphabetical (Turkish collation).
  function teamsForLeague(matches, div, season) {
    const set = new Set();
    for (const m of matches) if (m.div === div && m.season === season) { set.add(m.home); set.add(m.away); }
    return [...set].sort((a, b) => a.localeCompare(b, 'tr'));
  }
  const latestSeason = (matches) => matches.reduce((s, m) => Math.max(s, m.season), -Infinity);

  // ---------- numbers & labels ----------
  // "1,85" / "1.85" / " 1.85 " -> 1.85 ; anything that is not a valid decimal odd (> 1) -> null
  function parseOdd(v) {
    if (v == null) return null;
    const s = String(v).trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const x = parseFloat(s);
    return x > 1 && x < 1000 ? x : null;
  }
  const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + String(Math.abs(x));
  const lineLabel = (x) => String(x).replace('.', ',');
  const ahLabel = (x) => (x === 0 ? '0' : signed(x).replace('.', ','));

  // ---------- Turkish suffixes for decimal odds ("1.22'den 1.17'ye") ----------
  const UNITS = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
  const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  function spokenInt(n) {
    if (n === 0) return 'sıfır';
    if (n % 10) return UNITS[n % 10];
    if (n % 100) return TENS[(n % 100) / 10];
    if (n % 1000) return 'yüz';
    return 'bin';
  }
  // last spoken word of an odd written with 2 decimals: 1.22 -> "yirmi iki" -> "iki", 1.50 -> "elli", 2.00 -> "iki"
  function spokenOdd(x) {
    const [i, d] = x.toFixed(2).split('.');
    return d === '00' ? spokenInt(+i) : spokenInt(+d);
  }
  function harm(word) {
    const vs = word.match(/[aeıioöuü]/g); const v = vs[vs.length - 1];
    return { low: 'aıou'.includes(v) ? 'a' : 'e', vowelEnd: /[aeıioöuü]$/.test(word), hard: /[fstkçşhp]$/.test(word) };
  }
  const ablative = (x) => { const h = harm(spokenOdd(x)); return `${x.toFixed(2)}'${h.hard ? 't' : 'd'}${h.low}n`; };   // 1.22'den
  const dative = (x) => { const h = harm(spokenOdd(x)); return `${x.toFixed(2)}'${h.vowelEnd ? 'y' : ''}${h.low}`; };     // 1.17'ye

  // ---------- odds movement (opening -> current) ----------
  const NAMES = { H: 'ev sahibi', D: 'beraberlik', A: 'deplasman' };
  function movement(open, cur, threshold) {
    const rows = [];
    for (const k of ['H', 'D', 'A']) {
      const a = open && open[k], b = cur && cur[k];
      if (!(a > 1) || !(b > 1)) continue;
      const pct = (b / a - 1) * 100;
      const dir = Math.abs(b - a) < 1e-9 ? 'same' : b < a ? 'down' : 'up';
      rows.push({ key: k, from: a, to: b, pct, dir, over: Math.abs(pct) >= threshold });
    }
    return rows;
  }
  function movementText(r) {
    const who = `${NAMES[r.key]} oranı`;
    if (r.dir === 'same') return `${who} ${r.to.toFixed(2)} ile değişmedi`;
    const p = Math.abs(r.pct).toFixed(1).replace('.', ',');
    return `${who} ${ablative(r.from)} ${dative(r.to)} ${r.dir === 'down' ? 'düştü' : 'yükseldi'} (%${p})`;
  }

  // ---------- form state -> fixture + card options ----------
  /* entry: { id, div, date, home, away, threshold,
       open: {H,D,A}, cur: {H,D,A},             (strings as typed)
       goals: { '1.5': {O,U}, '2.5': {O,U}, '3.5': {O,U} },
       ah: { line, H, A }, corner: { line, O, U } } */
  function validate(e) {
    const errs = [];
    if (!e.div) errs.push('Lig seçin.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) errs.push('Tarih seçin.');
    if (!e.home || !e.away) errs.push('Ev sahibi ve deplasman takımını seçin.');
    else if (e.home.trim().toLocaleLowerCase('tr') === e.away.trim().toLocaleLowerCase('tr')) errs.push('Ev sahibi ve deplasman aynı takım olamaz.');
    const cur = ['H', 'D', 'A'].map((k) => parseOdd(e.cur && e.cur[k]));
    if (cur.some((x) => x === null)) errs.push('Güncel oranın üçünü de (1, X, 2) girin; ondalık için nokta ya da virgül kullanabilirsiniz.');
    const open = ['H', 'D', 'A'].map((k) => (e.open && e.open[k] ? parseOdd(e.open[k]) : undefined));
    if (open.some((x) => x === null)) errs.push('Açılış oranlarından biri geçerli bir sayı değil.');
    return errs;
  }
  function toFixture(e, eloMap) {
    const odd = (o, k) => parseOdd(o && o[k]);
    const g25 = (e.goals && e.goals['2.5']) || {};
    const elo = (t) => (eloMap && eloMap[t]) || null;
    const eh = elo(e.home), ea = elo(e.away);
    const ahH = odd(e.ah, 'H'), ahA = odd(e.ah, 'A');
    const openOdds = { H: odd(e.open, 'H'), D: odd(e.open, 'D'), A: odd(e.open, 'A') };
    return {
      div: e.div, date: e.date, time: '', home: e.home.trim(), away: e.away.trim(), manual: true, entryId: e.id,
      odds: { b365: { H: odd(e.cur, 'H'), D: odd(e.cur, 'D'), A: odd(e.cur, 'A'), O: odd(g25, 'O'), U: odd(g25, 'U') },
        max: { H: null, D: null, A: null, O: null, U: null } },
      open: openOdds.H || openOdds.D || openOdds.A ? openOdds : null,
      threshold: THRESHOLDS.includes(+e.threshold) ? +e.threshold : 5,
      ah: e.ah && typeof e.ah.line === 'number' && (ahH || ahA) ? { line: e.ah.line, b365: { H: ahH, A: ahA }, max: { H: null, A: null } } : null,
      elo: { home: eh ? eh[0] : null, away: ea ? ea[0] : null, date: [eh, ea].filter(Boolean).map((x) => x[1]).sort().pop() || null },
    };
  }
  function cardOptions(e) {
    const goalLines = GOAL_LINES.filter((l) => l !== 2.5).map((l) => {
      const g = (e.goals && e.goals[String(l)]) || {};
      return { line: l, over: parseOdd(g.O), under: parseOdd(g.U) };
    }).filter((g) => g.over || g.under);
    const c = e.corner || {};
    return {
      goalLines: goalLines.length ? goalLines : [{ line: 1.5, over: null, under: null }, { line: 3.5, over: null, under: null }],
      corner: { line: typeof c.line === 'number' ? c.line : null, over: parseOdd(c.O), under: parseOdd(c.U) },
    };
  }

  // ---------- storage (every access guarded) ----------
  function store(ls) {
    const s = ls !== undefined ? ls : (() => { try { return root.localStorage; } catch (e) { return null; } })();
    const read = () => { try { const v = s && s.getItem(STORAGE_KEY); const a = v ? JSON.parse(v) : []; return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    const write = (a) => { try { if (!s) return false; s.setItem(STORAGE_KEY, JSON.stringify(a)); return true; } catch (e) { return false; } };
    return {
      list: read,
      add(entry) { const a = read(); a.unshift(entry); return write(a.slice(0, 50)); },
      remove(id) { return write(read().filter((x) => x.id !== id)); },
      update(id, patch) { return write(read().map((x) => (x.id === id ? Object.assign({}, x, patch) : x))); },
      available: () => { try { const k = STORAGE_KEY + '.test'; s.setItem(k, '1'); s.removeItem(k); return true; } catch (e) { return false; } },
    };
  }
  const newId = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const api = { STORAGE_KEY, GOAL_LINES, CORNER_LINES, AH_LINES, THRESHOLDS, OTHER, teamsForLeague, latestSeason, parseOdd,
    lineLabel, ahLabel, ablative, dative, movement, movementText, validate, toFixture, cardOptions, store, newId };
  if (isNode) module.exports = api;
  else root.Entry = api;
})(typeof self !== 'undefined' ? self : this);
