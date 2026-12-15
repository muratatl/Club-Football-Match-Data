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
