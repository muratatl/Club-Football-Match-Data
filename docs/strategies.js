/*
 * Betting strategies – pure functions, no UI, no DOM.
 *
 * Each strategy's decide(match, params, odds) returns one of:
 *   { bet: true,  pick: 'H'|'D'|'A'|'O'|'U' }   -> place a bet on that outcome
 *   { bet: false }                               -> no bet on this match
 *   { bet: false, skip: 'odds'|'elo'|'form' }    -> no bet because the input is missing
 *
 * Decisions may only use PRE-MATCH information: odds, Elo and Form, which
 * describe the teams before kick-off. They must never read the score
 * (FTH/FTA). A strategy is given a copy of the match without the score
 * fields (see preMatchView).
 *
 * `odds` is the price set chosen by the user, already resolved:
 *   { H, D, A, O, U }  (numbers or null)
 *
 * Works in the browser (window.Strategies) and in Node (require).
 */
(function (root) {
  'use strict';

  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const validOdd = (x) => isNum(x) && x > 1;

  // Strip everything that is only known after the match.
  function preMatchView(m) {
    return {
      div: m.div, date: m.date, home: m.home, away: m.away,
      hElo: m.hElo, aElo: m.aElo,
      f3h: m.f3h, f5h: m.f5h, f3a: m.f3a, f5a: m.f5a,
    };
  }

  const STRATEGIES = {
    home: {
      market: '1X2', label: 'Hep ev sahibi', params: [], hidden: true,   // not offered in the UI; kept for tests
      decide(m, p, o) { return validOdd(o.H) ? { bet: true, pick: 'H' } : { bet: false, skip: 'odds' }; },
    },
    favorite: {
      market: '1X2', label: 'Hep favori (en düşük oran)', params: [], hidden: true,   // not offered in the UI; kept for tests
      decide(m, p, o) {
        if (!validOdd(o.H) || !validOdd(o.D) || !validOdd(o.A)) return { bet: false, skip: 'odds' };
        let pick = 'H';
        if (o.D < o[pick]) pick = 'D';
        if (o.A < o[pick]) pick = 'A';
        return { bet: true, pick };
      },
    },
    draw: {
      market: '1X2', label: 'Hep beraberlik', params: [], hidden: true,   // not offered in the UI; kept for tests
      decide(m, p, o) { return validOdd(o.D) ? { bet: true, pick: 'D' } : { bet: false, skip: 'odds' }; },
    },
    elo: {
      market: '1X2', label: 'Elo farkı eşiği',
      params: [
        { key: 'threshold', label: 'Eşik (Elo puanı)', def: 100, min: 0, max: 600, step: 10 },
        { key: 'homeAdv', label: 'Ev avantajı eklentisi (Elo)', def: 0, min: 0, max: 150, step: 5 },
      ],
      // diff = (HomeElo + homeAdv) - AwayElo. diff >= T -> home, diff <= -T -> away.
      decide(m, p, o) {
        if (!isNum(m.hElo) || !isNum(m.aElo)) return { bet: false, skip: 'elo' };
        const diff = m.hElo + (p.homeAdv || 0) - m.aElo;
        const t = p.threshold;
        let pick = null;
        if (diff >= t && diff > 0) pick = 'H';
        else if (diff <= -t && diff < 0) pick = 'A';
        if (!pick) return { bet: false };
        return validOdd(o[pick]) ? { bet: true, pick } : { bet: false, skip: 'odds' };
      },
    },
    form: {
      market: '1X2', label: 'Form farkı eşiği',
      params: [
        { key: 'window', label: 'Form penceresi (maç)', def: 5, options: [3, 5] },
        { key: 'threshold', label: 'Eşik (puan farkı)', def: 6, min: 1, max: 15, step: 1 },
      ],
      decide(m, p, o) {
        const w = p.window === 3 ? 3 : 5;
        const fh = w === 3 ? m.f3h : m.f5h, fa = w === 3 ? m.f3a : m.f5a;
        if (!isNum(fh) || !isNum(fa)) return { bet: false, skip: 'form' };
        const diff = fh - fa;
        let pick = null;
        if (diff >= p.threshold) pick = 'H';
        else if (diff <= -p.threshold) pick = 'A';
        if (!pick) return { bet: false };
        return validOdd(o[pick]) ? { bet: true, pick } : { bet: false, skip: 'odds' };
      },
    },
    over25: {
      market: 'OU', label: 'Hep Üst 2.5', params: [], hidden: true,   // not offered in the UI; kept for tests
      decide(m, p, o) { return validOdd(o.O) ? { bet: true, pick: 'O' } : { bet: false, skip: 'odds' }; },
    },
    under25: {
      market: 'OU', label: 'Hep Alt 2.5', params: [], hidden: true,   // not offered in the UI; kept for tests
      decide(m, p, o) { return validOdd(o.U) ? { bet: true, pick: 'U' } : { bet: false, skip: 'odds' }; },
    },
    ouFavorite: {
      market: 'OU', label: 'Alt/Üst favorisi (düşük oran)', params: [],
      decide(m, p, o) {
        if (!validOdd(o.O) || !validOdd(o.U)) return { bet: false, skip: 'odds' };
        return { bet: true, pick: o.O <= o.U ? 'O' : 'U' };
      },
    },
  };

  function defaultParams(key) {
    const out = {};
    for (const p of STRATEGIES[key].params) out[p.key] = p.def;
    return out;
  }

  // Apply a strategy to one (possibly upcoming) match. Safe for unplayed games.
  function decide(key, match, params, odds) {
    const s = STRATEGIES[key];
    if (!s) throw new Error('Unknown strategy: ' + key);
    return s.decide(preMatchView(match), Object.assign(defaultParams(key), params || {}), odds);
  }

  const PICK = { H: 'ev sahibi (1)', D: 'beraberlik (X)', A: 'deplasman (2)', O: 'Üst 2.5', U: 'Alt 2.5' };
  const fmt = (x) => (isNum(x) ? x.toFixed(2) : '—');

  // Same decision as decide(), plus a short, neutral explanation of why.
  function explain(key, match, params, odds) {
    const p = Object.assign(defaultParams(key), params || {});
    const d = decide(key, match, p, odds);
    const m = preMatchView(match);
    let why;
    if (d.skip === 'odds') why = 'Gerekli oran yok; kural uygulanamıyor.';
    else if (d.skip === 'elo') why = 'Takımlardan birinin Elo değeri yok; kural uygulanamıyor.';
    else if (d.skip === 'form') why = 'Form verisi yok; kural uygulanamıyor.';
    else if (key === 'home') why = `Kural her maçta ev sahibini seçer (oran ${fmt(odds.H)}).`;
    else if (key === 'draw') why = `Kural her maçta beraberliği seçer (oran ${fmt(odds.D)}).`;
    else if (key === 'favorite') why = `En düşük 1X2 oranı ${PICK[d.pick]}: ${fmt(odds[d.pick])}.`;
    else if (key === 'over25') why = `Kural her maçta Üst 2.5'i seçer (oran ${fmt(odds.O)}).`;
    else if (key === 'under25') why = `Kural her maçta Alt 2.5'i seçer (oran ${fmt(odds.U)}).`;
    else if (key === 'ouFavorite') why = `Alt/Üst'te düşük oranlı taraf ${PICK[d.pick]} (${fmt(odds[d.pick])}).`;
    else if (key === 'elo') {
      const diff = m.hElo + (p.homeAdv || 0) - m.aElo;
      why = `Elo farkı ${diff >= 0 ? '+' : ''}${diff.toFixed(0)} (ev avantajı eklentisi ${p.homeAdv}), eşik ±${p.threshold}: ` +
        (d.bet ? `koşul sağlanıyor → ${PICK[d.pick]}.` : 'eşiğe ulaşmıyor.');
    } else if (key === 'form') {
      const w = p.window === 3 ? 3 : 5, fh = w === 3 ? m.f3h : m.f5h, fa = w === 3 ? m.f3a : m.f5a;
      why = `Son ${w} maç puanı ${fh}–${fa} (fark ${fh - fa >= 0 ? '+' : ''}${fh - fa}), eşik ±${p.threshold}: ` +
        (d.bet ? `koşul sağlanıyor → ${PICK[d.pick]}.` : 'eşiğe ulaşmıyor.');
    }
    return Object.assign({ reason: why, label: STRATEGIES[key].label, market: STRATEGIES[key].market, params: p }, d);
  }

  const api = { STRATEGIES, decide, explain, defaultParams, preMatchView, PICK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Strategies = api;
})(typeof self !== 'undefined' ? self : this);
