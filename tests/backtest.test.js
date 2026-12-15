// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../docs/strategies.js');
const B = require('../docs/backtest.js');

const HEAD = 'Div,Date,Home,Away,FTH,FTA,HElo,AElo,F3H,F5H,F3A,F5A,B365H,B365D,B365A,MaxH,MaxD,MaxA,B365O,B365U,MaxO,MaxU';
const SAMPLE = [
  HEAD,
  // 1: home fav wins 2-0 (Elo diff +200, form diff +9)
  'E0,2024-08-17,Arsenal,Wolves,2,0,1950,1750,9,13,0,4,1.4,4.5,8,1.45,4.8,8.5,1.8,2.0,1.85,2.1',
  // 2: away fav wins 0-1 (Elo diff -150)
  'E0,2024-08-24,Wolves,Chelsea,0,1,1740,1890,1,2,6,10,4.0,3.6,1.9,4.2,3.75,1.95,1.9,1.9,2.0,1.95',
  // 3: draw 1-1, no Elo, B365 odds present, no Max odds
  'T1,2024-09-01,Galatasaray,Fenerbahce,1,1,,,7,11,7,11,2.2,3.4,3.1,,,,2.0,1.8,,',
  // 4: unplayed fixture – must never be backtested or crash
  'E0,2026-12-20,Chelsea,Arsenal,,,1890,1950,6,10,9,13,2.9,3.4,2.4,3.0,3.5,2.5,1.8,2.0,1.85,2.05',
  // 5: different season (2023/24), home win 3-2, no OU odds
  'E0,2024-05-19,Arsenal,Everton,3,2,1940,1700,9,15,3,6,1.2,7,13,1.25,7.5,15,,,,',
].join('\n');

const M = B.parseCSV(SAMPLE);
const SORTED = [...M].sort((a, b) => a.date.localeCompare(b.date)); // the app sorts by date
const base = { source: 'b365', divisions: null, seasonFrom: 2000, seasonTo: 2030, bankroll: 100, stakeMode: 'fixed', stakeValue: 10 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('parse + season', () => {
  assert.equal(M.length, 5);
  assert.equal(M[0].season, 2024);
  assert.equal(M[4].season, 2023);       // May 2024 belongs to 2023/24
  assert.equal(B.seasonLabel(2024), '2024/25');
  assert.equal(M[2].hElo, null);
  assert.equal(M[2].max.H, null);
  assert.equal(B.isPlayed(M[3]), false);
});

test('strategies never see the score', () => {
  const v = S.preMatchView(M[0]);
  assert.equal('fth' in v || 'fta' in v, false);
  // a strategy that tries to read the score gets undefined
  S.STRATEGIES.__peek = { market: '1X2', label: 'peek', params: [], decide: (m) => ({ bet: m.fth !== undefined, pick: 'H' }) };
  assert.equal(S.decide('__peek', M[0], {}, M[0].b365).bet, false);
  delete S.STRATEGIES.__peek;
});

test('decisions on sample matches', () => {
  const o = (m) => m.b365;
  assert.deepEqual(S.decide('home', M[0], {}, o(M[0])), { bet: true, pick: 'H' });
  assert.deepEqual(S.decide('favorite', M[1], {}, o(M[1])), { bet: true, pick: 'A' });
  assert.deepEqual(S.decide('draw', M[2], {}, o(M[2])), { bet: true, pick: 'D' });
  assert.deepEqual(S.decide('elo', M[0], { threshold: 100 }, o(M[0])), { bet: true, pick: 'H' });
  assert.deepEqual(S.decide('elo', M[1], { threshold: 100 }, o(M[1])), { bet: true, pick: 'A' });
  assert.deepEqual(S.decide('elo', M[1], { threshold: 200 }, o(M[1])), { bet: false });
  assert.deepEqual(S.decide('elo', M[2], { threshold: 100 }, o(M[2])), { bet: false, skip: 'elo' });
  assert.deepEqual(S.decide('form', M[0], { window: 5, threshold: 6 }, o(M[0])), { bet: true, pick: 'H' });
  assert.deepEqual(S.decide('form', M[2], { window: 5, threshold: 6 }, o(M[2])), { bet: false });
  assert.deepEqual(S.decide('over25', M[4], {}, o(M[4])), { bet: false, skip: 'odds' });
  assert.deepEqual(S.decide('home', M[2], {}, M[2].max), { bet: false, skip: 'odds' });
  assert.deepEqual(S.decide('ouFavorite', M[2], {}, o(M[2])), { bet: true, pick: 'U' });
  // usable on an upcoming match (no score)
  assert.deepEqual(S.decide('favorite', M[3], {}, o(M[3])), { bet: true, pick: 'A' });
});

test('settle', () => {
  assert.equal(B.settle('H', M[0]), true);
  assert.equal(B.settle('O', M[0]), false);   // 2 goals
  assert.equal(B.settle('U', M[0]), true);
  assert.equal(B.settle('O', M[4]), true);    // 5 goals
  assert.equal(B.settle('D', M[2]), true);
});

test('backtest: always home, fixed stake', () => {
  const r = B.run(SORTED, { ...base, strategy: 'home' });
  // bets in date order: 2024-05 Arsenal 1.2 W (+2 ->102), 08-17 Arsenal 1.4 W (+4 ->106), 08-24 Wolves 4.0 L (->96), 09-01 Gala 2.2 L (->86)
  assert.equal(r.bets, 4); assert.equal(r.wins, 2); assert.equal(r.unplayed, 1);
  close(r.profit, 2 + 4 - 10 - 10); close(r.bank, 86); close(r.staked, 40);
  close(r.roi, -14 / 40); close(r.hitRate, 0.5);
  close(r.maxDD, 20); close(r.maxDDPct, 20 / 106);
});

test('backtest: Elo threshold skips missing Elo and counts it', () => {
  const r = B.run(SORTED, { ...base, strategy: 'elo', params: { threshold: 100 } });
  assert.equal(r.bets, 3); assert.equal(r.skipped.elo, 1);
  close(r.profit, 2 + 4 + 9);  // 1.2, 1.4 home wins; away Chelsea 1.9 win
});

test('backtest: max odds source skips matches without max odds', () => {
  const r = B.run(SORTED, { ...base, strategy: 'draw', source: 'max' });
  assert.equal(r.skipped.odds, 1); assert.equal(r.bets, 3); assert.equal(r.wins, 0);
});

test('backtest: percent stake, filters', () => {
  const r = B.run(SORTED, { ...base, strategy: 'home', stakeMode: 'percent', stakeValue: 10, divisions: ['E0'], seasonFrom: 2024, seasonTo: 2024 });
  // 2 bets: 100 -> +10*0.4=104 -> -10.4 = 93.6
  assert.equal(r.bets, 2); close(r.bank, 93.6);
});

test('backtest: bankroll cannot go negative', () => {
  const r = B.run(SORTED, { ...base, strategy: 'draw', stakeValue: 60 });
  assert.ok(r.bank >= 0); assert.ok(r.busted);
});

test('full dataset smoke test', { skip: !fs.existsSync(path.join(__dirname, '../docs/data/matches.csv')) }, () => {
  const all = B.parseCSV(fs.readFileSync(path.join(__dirname, '../docs/data/matches.csv'), 'utf8'));
  assert.ok(all.length > 180000);
  assert.ok(all.every((m) => !/^[A-Z]{3}$/.test(m.div)));
  for (const k of Object.keys(S.STRATEGIES)) {
    const r = B.run(all, { ...base, bankroll: 1000, stakeMode: 'percent', stakeValue: 1, strategy: k, seasonFrom: 2015, seasonTo: 2026 });
    assert.ok(r.bets > 0, k);
    assert.ok(isFinite(r.roi) && r.bank >= 0, k);
    console.log(`  ${k.padEnd(11)} bets=${r.bets} ROI=${(r.roi * 100).toFixed(2)}% hit=${(r.hitRate * 100).toFixed(1)}% skipped=${JSON.stringify(r.skipped)}`);
  }
});
