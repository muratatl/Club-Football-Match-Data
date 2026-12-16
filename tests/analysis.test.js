// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../docs/backtest.js');
const A = require('../docs/analysis.js');

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const HEAD = 'Div,Date,Home,Away,FTH,FTA,HElo,AElo,F3H,F5H,F3A,F5A,B365H,B365D,B365A,MaxH,MaxD,MaxA,B365O,B365U,MaxO,MaxU,HC,AC,AHh';
// Synthetic T1 history. Elo diff +100 in all rows (bucket +100…+150).
const ROWS = [
  'T1,2025-08-10,Galatasaray,Rizespor,2,0,1700,1600,0,0,0,0,1.5,4.0,6.0,1.55,4.2,6.5,1.8,2.0,1.85,2.05,8,3,-1',
  'T1,2025-08-17,Alanyaspor,Galatasaray,1,1,1600,1500,0,0,0,0,1.5,4.0,6.0,1.55,4.2,6.5,1.8,2.0,1.85,2.05,5,6,-1',
  'T1,2025-09-01,Galatasaray,Alanyaspor,0,1,1700,1600,0,0,0,0,1.55,4.0,5.8,1.6,4.2,6.0,1.8,2.0,1.85,2.05,7,2,-1',
  'E0,2025-09-02,Arsenal,Wolves,3,1,1900,1800,0,0,0,0,1.45,4.5,7.0,1.5,4.6,7.5,1.7,2.1,1.75,2.15,12,1,-1.25',
  'T1,2025-10-01,Galatasaray,Rizespor,4,0,1700,1600,0,0,0,0,1.5,4.0,6.0,1.55,4.2,6.5,1.8,2.0,1.85,2.05,,,-1',
  // same date as the fixture below: must NOT be used (only matches strictly before the fixture date)
  'T1,2025-11-01,Galatasaray,Kasimpasa,9,0,1700,1600,0,0,0,0,1.5,4.0,6.0,1.55,4.2,6.5,1.8,2.0,1.85,2.05,20,20,-1',
];
const ix = A.createIndex(B.parseCSV([HEAD, ...ROWS].join('\n')));
const FX = { div: 'T1', date: '2025-11-01', time: '17:00', home: 'Galatasaray', away: 'Alanyaspor',
  odds: { b365: { H: 1.5, D: 4.0, A: 6.0, O: 1.8, U: 2.0 }, max: { H: 1.55, D: 4.2, A: 6.5, O: 1.85, U: 2.05 } },
  ah: { line: -1, b365: { H: 1.9, A: 1.9 }, max: { H: 1.95, A: 1.95 } }, elo: { home: 1720, away: 1610, date: '2025-11-01' } };
const card = A.card(ix, FX, { corner: { line: 9.5, over: 1.85, under: 1.95 }, goalLines: [{ line: 1.5, over: 1.25 }] });

test('normalize removes the margin proportionally', () => {
  const n = A.normalize({ H: 2, D: 4, A: 4 }, ['H', 'D', 'A']);
  close(n.margin, 0); close(n.p.H, 0.5);
  const m = A.normalize({ H: 1.5, D: 4, A: 6 }, ['H', 'D', 'A']);
  close(m.margin, 1 / 1.5 + 1 / 4 + 1 / 6 - 1);
  close(m.p.H + m.p.D + m.p.A, 1);
  assert.equal(A.normalize({ H: 1.5, D: null, A: 6 }, ['H', 'D', 'A']), null);
});

test('only matches strictly before the fixture date are used', () => {
  assert.equal(card.historyN, 5);
  assert.equal(card.historyUntil, '2025-10-01');
  // the 9-0 on the fixture date must not appear anywhere
  assert.equal(card.home.last10.some((m) => m.score === '9-0'), false);
});

test('Elo bucket distribution is a count from history', () => {
  assert.equal(card.elo.bucket, 2);            // diff 110 -> +100…+150
  assert.equal(card.elo.bucketLabel, '+100 … +150');
  // 5 past matches, all diff +100: results H, D, A, H, H
  assert.equal(card.elo.all.n, 5); close(card.elo.all.H, 3 / 5); close(card.elo.all.D, 1 / 5);
  assert.equal(card.elo.league.n, 4); close(card.elo.league.H, 2 / 4);
  assert.equal(card.gap.available, false);    // n=5 < 30 -> insufficient data
  assert.match(card.gap.reason, /yetersiz veri/);
});

test('similar matches: odds band ±10 %, Elo band, flat-stake ROI', () => {
  const s = card.similar;
  assert.equal(s.all.n, 4);                    // Arsenal: home 1.45 is within 10 %, but away 7.0 vs 6.0 is not
  assert.equal(s.league.n, 4); assert.equal(s.league.enough, false);
  // league: H at 1.5 (+0.5), D (−1), A (−1), H at 1.5 (+0.5) -> home ROI = 0/4 = 0
  close(s.league.roi.H, (0.5 - 1 - 1 + 0.5) / 4);
  close(s.league.roi.A, (-1 - 1 + 4.8 - 1) / 4);  // away won once at 5.8
  close(s.league.p1X, 3 / 4);
});

test('double chance is derived and labelled approximate', () => {
  const d = card.doubleChance;
  assert.match(d.note, /yaklaşık/);
  const r = d.rows.find((x) => x.key === '1X');
  close(r.approxOdd, 1 / (1 / 1.5 + 1 / 4));
  close(r.p, card.m1x2.b365.p.H + card.m1x2.b365.p.D);
});

test('Asian handicap settlement (home side)', () => {
  assert.equal(A.ahResult(2, -1), 'win'); assert.equal(A.ahResult(1, -1), 'push'); assert.equal(A.ahResult(0, -1), 'loss');
  assert.equal(A.ahResult(1, -0.75), 'halfWin'); assert.equal(A.ahResult(0, -0.25), 'halfLoss');
  assert.equal(A.ahResult(0, 0.25), 'halfWin'); assert.equal(A.ahResult(-1, 0.75), 'halfLoss');
  // league history with line -1: margins 2 (win), 0 (loss), -1 (loss), 4 (win)
  const L = card.ah.league; assert.equal(L.n, 4); assert.equal(L.win, 2); assert.equal(L.loss, 2);
  assert.equal(A.card(ix, { ...FX, ah: null }, {}).ah.available, false);
});

test('corners: team averages, line frequency, no ROI', () => {
  const k = card.corners;
  // Galatasaray last matches with corner data: 11, 11, 9 (the 2025-10-01 game has none)
  assert.equal(k.home.n, 3); close(k.home.avg, 31 / 3);
  // Alanyaspor's two games are head-to-heads already in Galatasaray's list -> counted once
  assert.equal(k.line.teamsLast10.n, 3);
  close(k.line.teamsLast10.over, 2 / 3);            // totals 11, 11, 9 -> two over 9.5
  assert.equal(k.combined.n, 3);
  assert.equal(k.line.market.normalized, true);
  close(k.line.market.pOver, (1 / 1.85) / (1 / 1.85 + 1 / 1.95));
  assert.match(k.noRoi, /ROI hesaplanmaz/);
  assert.equal('roi' in k.line, false);
});

test('goal lines and one-sided odds', () => {
  const g = card.goalLines[0];
  assert.equal(g.market.normalized, false); close(g.market.pOver, 1 / 1.25);
  // league T1, totals 2, 2, 1, 4 -> over 1.5: 3/4
  assert.equal(g.leagueAll.n, 4); close(g.leagueAll.over, 3 / 4);
});

test('team history and season odds', () => {
  assert.equal(card.home.last10.length, 3);
  close(card.home.seasonAvgOdd, (1.5 + 1.55 + 1.5) / 3);
  close(card.home.oddDiffPct, 1.5 / ((1.5 + 1.55 + 1.5) / 3) - 1);
  assert.equal(card.home.form3, 1 + 0 + 3);   // W 08-10, D 08-17, L 09-01, W 10-01 -> last 3: D, L, W
  assert.equal(card.home.form5, 3 + 1 + 0 + 3);
});

test('strategies explain their decision', () => {
  const elo = card.strategies.find((s) => s.key === 'elo');
  assert.equal(elo.bet, true); assert.equal(elo.pick, 'H'); assert.match(elo.reason, /eşik/);
  const fav = card.strategies.find((s) => s.key === 'favorite');
  assert.equal(fav.pick, 'H');
});

test('missing data never crashes and states the reason', () => {
  const bare = A.card(ix, { div: 'T1', date: '2025-11-01', home: 'Nobody FC', away: 'Ghost United', odds: {}, elo: {} }, {});
  assert.equal(bare.m1x2.b365, null);
  assert.equal(bare.elo.available, false);
  assert.equal(bare.similar.available, false);
  assert.equal(bare.home.available, false); assert.match(bare.home.reason, /geçmiş maçı yok/);
  assert.equal(bare.corners.available, false);
  assert.ok(bare.strategies.every((s) => s.bet === false));
  assert.ok(A.card(ix, { div: 'T1', home: 'A' }, {}).error);
  // empty history
  const empty = A.card(A.createIndex([]), FX, {});
  assert.equal(empty.historyN, 0); assert.equal(empty.elo.all.n, 0);
});

test('no advice wording in the engine output', () => {
  const txt = JSON.stringify(card);
  assert.doesNotMatch(txt, /değerli bahis|şunu oyna|kesin kazanç|tavsiye/i);
});

test('real data: a fixture from fixtures.csv', { skip: !fs.existsSync(path.join(__dirname, '../docs/data/matches.csv')) }, () => {
  const rix = A.createIndex(B.parseCSV(fs.readFileSync(path.join(__dirname, '../docs/data/matches.csv'), 'utf8')));
  const fx = { div: 'T1', date: '2026-12-12', home: 'Eyupspor', away: 'Galatasaray',
    odds: { b365: { H: 17, D: 8, A: 1.1, O: 1.33, U: 3.4 }, max: { H: 17, D: 8.5, A: 1.12, O: 1.36, U: 3.5 } },
    ah: { line: 2.25, b365: { H: 1.9, A: 1.95 }, max: { H: 1.95, A: 2 } }, elo: { home: 1480, away: 1692, date: '2026-12-01' } };
  const c = A.card(rix, fx, {});
  assert.ok(c.historyUntil < '2026-12-12');
  assert.ok(c.elo.all.n > 1000);
  assert.ok(c.home.available && c.away.available);
  assert.ok(c.eloComputed);
  console.log(`  Eyupspor–Galatasaray: Elo bucket ${c.elo.bucketLabel} n=${c.elo.all.n}, similar all n=${c.similar.all.n}, ` +
    `AH ${c.ah.line} same-line n=${c.ah.all.n}, corners league season n=${c.corners.leagueSeason.n}`);
});

// ---------- similar-odds methods & HT/FT ----------
const HEAD2 = HEAD + ',HTR';
const r = (date, div, h, a, fth, fta, oddH, htr) => `${div},${date},${h},${a},${fth},${fta},,,,,,,${oddH},4,6,,,,,,,,,,,${htr}`;
const SIM_ROWS = [
  r('2024-08-10', 'T1', 'A', 'B', 2, 0, 1.50, 'H'),   // 1/1
  r('2024-09-10', 'T1', 'C', 'D', 1, 1, 1.52, 'H'),   // 1/0
  r('2025-08-10', 'T1', 'A', 'C', 2, 1, 1.50, 'D'),   // 0/1
  r('2025-09-10', 'T1', 'B', 'D', 0, 1, 1.55, ''),    // no HT result -> skipped in HT/FT
  r('2025-10-10', 'E0', 'X', 'Y', 3, 0, 1.48, 'H'),   // other league, distance 0.02
  r('2025-10-11', 'E0', 'Y', 'Z', 0, 0, 1.52, 'D'),   // other league, distance 0.02, newer than the 1.48
  r('2025-10-12', 'E0', 'Z', 'X', 1, 2, 1.70, 'A'),   // 2/2, far away
  r('2025-11-01', 'T1', 'A', 'D', 5, 0, 1.50, 'H'),   // fixture day: must never be used
];
const six = A.createIndex(B.parseCSV([HEAD2, ...SIM_ROWS].join('\n')));
const SFX = { div: 'T1', date: '2025-11-01', home: 'A', away: 'D', odds: { b365: { H: 1.5, D: 4, A: 6 } }, elo: {} };
const simOf = (method) => A.summary(six, SFX, 7, method).similar;

test('HT/FT: nine combinations in the fixed order, skipped matches counted, top 3', () => {
  const h = A.htft(six.ms.slice(0, 7));
  assert.deepEqual(h.rows.map((x) => x.label), ['1/1', '0/1', '2/1', '1/0', '0/0', '2/0', '1/2', '0/2', '2/2']);
  assert.equal(h.n, 6); assert.equal(h.skipped, 1);
  const k = Object.fromEntries(h.rows.map((x) => [x.label, x.k]));
  assert.deepEqual(k, { '1/1': 2, '0/1': 1, '2/1': 0, '1/0': 1, '0/0': 1, '2/0': 0, '1/2': 0, '0/2': 0, '2/2': 1 });
  assert.deepEqual(h.top, ['HH', 'DH', 'HD']);   // 2, then ties broken by the fixed order
});

test('similar odds: fixed bands and exact', () => {
  const ex = simOf('exact');
  assert.equal(ex.all.n, 2); assert.equal(ex.season.n, 1); assert.equal(ex.last3.n, 2);   // 1.50 twice, fixture day excluded
  assert.deepEqual(ex.band.H, [1.5, 1.5]); assert.deepEqual(ex.band.D, [4, 4]);
  const a2 = simOf('abs02');
  assert.equal(a2.all.n, 5);                       // 1.48..1.52 (float-safe)
  close(a2.band.H[0], 1.48); close(a2.band.H[1], 1.52); close(a2.band.A[1], 6.02);
  assert.equal(simOf('abs05').all.n, 6);           // + 1.55
  const p = simOf('pct10');
  assert.equal(p.all.n, 6); close(p.band.H[0], 1.35); close(p.band.H[1], 1.65); close(p.band.D[1], 4.4);
  assert.equal(simOf('pct10').season.htft.skipped, 1);
});

test('similar odds: nearest N, ties -> newer date, fewer than N', () => {
  const near = simOf('near100');
  assert.equal(near.method, 'near100'); assert.equal(near.target, 100);
  assert.equal(near.all.n, 7);                    // fewer than 100 available: all 7 earlier matches
  assert.deepEqual(near.all.range.H, [1.48, 1.7]); assert.deepEqual(near.all.range.D, [4, 4]);
  // shrink N to test the cut-off and tie rule without 100 rows
  const save = A.SIM_METHODS.near100.nearest;
  A.SIM_METHODS.near100.nearest = 3;
  try {
    const s3 = simOf('near100');
    // distance 0: the two 1.50; distance 0.02: 1.52 (T1 2024-09), 1.48 (E0 2025-10-10), 1.52 (E0 2025-10-11) -> newest wins
    assert.deepEqual(s3.all.n, 3);
    assert.equal(A.htft([]).n, 0);
    const picked = s3.all;
    assert.deepEqual(picked.range.H, [1.5, 1.52]);
    assert.equal(picked.H, 2); assert.equal(picked.D, 1);
    // the tie went to the 0-0 of 2025-10-11 (HT 0 / FT 0), not the older 1-1 of 2024-09-10 (HT 1 / FT 0)
    const k = Object.fromEntries(picked.htft.rows.map((x) => [x.label, x.k]));
    assert.equal(k['0/0'], 1); assert.equal(k['1/0'], 0);
  } finally { A.SIM_METHODS.near100.nearest = save; }
});

test('summary default method is nearest 100 and never reads the fixture-day match', () => {
  const s = A.summary(six, SFX, 7);
  assert.equal(s.similar.method, 'near100');
  const all = A.summary(six, SFX, six.ms.length, 'exact');   // even with a wider cut-off index the card uses cutoff()
  assert.equal(all.similar.all.n, 3);                          // sanity: k controls the history
  const c = A.card(six, SFX, { simMethod: 'exact' });
  assert.equal(c.historyN, 7);
  assert.equal(c.summary.similar.all.n, 2);
});

test('similar odds compare all three odds (1, X, 2), exact line always present, odds + Elo together', () => {
  // Div,Date,Home,Away,FTH,FTA,HElo,AElo,F3H,F5H,F3A,F5A,B365H,B365D,B365A, ... ,HTR
  const rows = [
    'T1,2025-08-01,A,B,1,0,1700,1600,,,,,1.5,4,6,,,,,,,,,,,H',      // same 1.50 - 4.00 - 6.00, Elo +100
    'T1,2025-08-02,C,D,0,0,1700,1650,,,,,1.5,3.6,7,,,,,,,,,,,D',    // same home odd, other X / 2, Elo +50
    'E0,2025-08-03,X,Y,0,2,1500,1600,,,,,1.52,4.05,5.9,,,,,,,,,,,A', // close, Elo −100
  ];
  const ix3 = A.createIndex(B.parseCSV([HEAD2, ...rows].join('\n')));
  assert.deepEqual(ix3.ms.map((m) => [m.b365.D, m.b365.A, m.hElo, m.aElo]), [[4, 6, 1700, 1600], [3.6, 7, 1700, 1650], [4.05, 5.9, 1500, 1600]]);
  const fx = { div: 'T1', date: '2025-09-01', home: 'A', away: 'D', odds: { b365: { H: 1.5, D: 4, A: 6 } }, elo: { home: 1800, away: 1700 } };
  const s = A.summary(ix3, fx, 3, 'exact');
  assert.equal(s.similar.all.n, 1);                // the 1.50 - 3.60 - 7.00 match is not "exact"
  assert.equal(A.summary(ix3, fx, 3, 'pct10').similar.all.n, 2);   // 1.52 - 4.05 - 5.90 is within ±10 %, 3.60 / 7.00 are not
  const near = A.summary(ix3, fx, 3, 'near100');
  assert.equal(near.similar.exact.all.n, 1); assert.equal(near.similar.exact.league.n, 1);
  // odds + Elo: Elo diff +100 ± 50 keeps the first two (100 and 50), drops the third (−100)
  assert.equal(near.combined.n, 2); assert.equal(near.combined.eloLo, 50); assert.equal(near.combined.eloHi, 150);
  assert.equal(A.summary(ix3, fx, 3, 'exact').combined.n, 1);
  const noElo = A.summary(ix3, Object.assign({}, fx, { elo: {} }), 3, 'near100');
  assert.match(noElo.combined.reason, /güç puanı/);
});
