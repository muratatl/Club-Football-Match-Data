// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../docs/backtest.js');
const A = require('../docs/analysis.js');
const E = require('../docs/entry.js');

const DATA = path.join(__dirname, '../docs/data/matches.csv');

test('parseOdd accepts dot and comma, rejects non-odds', () => {
  assert.equal(E.parseOdd('1,85'), 1.85);
  assert.equal(E.parseOdd(' 1.85 '), 1.85);
  assert.equal(E.parseOdd('12'), 12);
  for (const bad of ['', '1', '0.9', 'abc', '1..2', '1,2,3', '-1.5', null, undefined, '1e3']) assert.equal(E.parseOdd(bad), null, String(bad));
});

test('line lists: goals, AH (signed, 0.25 steps), corners (0.5 steps)', () => {
  assert.deepEqual(E.GOAL_LINES, [1.5, 2.5, 3.5]);
  assert.equal(E.AH_LINES.length, 21);
  assert.equal(E.AH_LINES[0], -2.5); assert.equal(E.AH_LINES[20], 2.5); assert.ok(E.AH_LINES.includes(0)); assert.ok(E.AH_LINES.includes(-0.75));
  assert.deepEqual(E.AH_LINES.map(E.ahLabel).slice(8, 13), ['−0,5', '−0,25', '0', '+0,25', '+0,5']);
  assert.deepEqual(E.CORNER_LINES, [7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5]);
  assert.equal(E.lineLabel(2.5), '2,5');
});

test('teamsForLeague: one league, one season, alphabetical (Turkish order)', () => {
  const ms = [
    { div: 'T1', season: 2026, home: 'Üsküdar', away: 'Alanyaspor' },
    { div: 'T1', season: 2026, home: 'Çorum', away: 'Galatasaray' },
    { div: 'T1', season: 2025, home: 'Eski', away: 'Galatasaray' },
    { div: 'E0', season: 2026, home: 'Arsenal', away: 'Wolves' },
  ];
  assert.deepEqual(E.teamsForLeague(ms, 'T1', 2026), ['Alanyaspor', 'Çorum', 'Galatasaray', 'Üsküdar']);
  assert.equal(E.latestSeason(ms), 2026);
});

test('real data: T1 2026/27 has 18 clubs incl. Galatasaray and Alanyaspor', { skip: !fs.existsSync(DATA) }, () => {
  const ix = A.createIndex(B.parseCSV(fs.readFileSync(DATA, 'utf8')));
  const season = E.latestSeason(ix.ms);
  assert.equal(season, 2026);
  const t = E.teamsForLeague(ix.ms, 'T1', season);
  assert.equal(t.length, 18);
  assert.ok(t.includes('Galatasaray') && t.includes('Alanyaspor'));
  assert.deepEqual(t, t.slice().sort((a, b) => a.localeCompare(b, 'tr')));
});

test('Turkish suffixes on odds', () => {
  assert.equal(E.ablative(1.22), "1.22'den");
  assert.equal(E.dative(1.17), "1.17'ye");
  assert.equal(E.ablative(1.30), "1.30'dan");
  assert.equal(E.dative(1.40), "1.40'a");
  assert.equal(E.ablative(3.40), "3.40'tan");
  assert.equal(E.ablative(10.00), "10.00'dan");
  assert.equal(E.dative(4.50), "4.50'ye");
  assert.equal(E.ablative(1.05), "1.05'ten");
  assert.equal(E.dative(1.08), "1.08'e");
  assert.equal(E.dative(2.00), "2.00'ye");
});

test('movement: direction, percent, threshold, text', () => {
  const rows = E.movement({ H: 1.22, D: 6, A: 10 }, { H: 1.17, D: 6, A: 11 }, 5);
  assert.equal(rows.length, 3);
  const [h, d, a] = rows;
  assert.equal(h.dir, 'down'); assert.ok(Math.abs(h.pct - (-4.098)) < 0.01); assert.equal(h.over, false);
  assert.equal(d.dir, 'same'); assert.equal(d.over, false);
  assert.equal(a.dir, 'up'); assert.equal(a.over, true);
  assert.equal(E.movementText(h), "ev sahibi oranı 1.22'den 1.17'ye düştü (%4,1)");
  assert.equal(E.movementText(d), 'beraberlik oranı 6.00 ile değişmedi');
  assert.equal(E.movementText(a), "deplasman oranı 10.00'dan 11.00'e yükseldi (%10,0)");
  assert.equal(E.movement({ H: 1.22, D: 6, A: 10 }, { H: 1.17, D: 6, A: 11 }, 3)[0].over, true);
  // outcomes without an opening odd are left out
  assert.deepEqual(E.movement({ H: 2 }, { H: 2.1, D: 3, A: 4 }, 3).map((r) => r.key), ['H']);
  assert.deepEqual(E.movement(null, { H: 2 }, 3), []);
});

const ENTRY = {
  id: 'x1', div: 'T1', date: '2026-12-20', home: 'Galatasaray', away: 'Alanyaspor', threshold: 3,
  open: { H: '1,22', D: '6.0', A: '11' }, cur: { H: '1.17', D: '6,5', A: '13' },
  goals: { '1.5': { O: '1,10', U: '' }, '2.5': { O: '1.50', U: '2.50' }, '3.5': { O: '', U: '' } },
  ah: { line: -1.75, H: '1.90', A: '1,95' }, corner: { line: 9.5, O: '1.85', U: '' },
};

test('validate: league, date, two different teams, all three current odds, readable opening odds', () => {
  assert.deepEqual(E.validate(ENTRY), []);
  const v = (patch) => E.validate(Object.assign({}, ENTRY, patch));
  assert.equal(v({ div: '' }).length, 1);
  assert.equal(v({ date: '' }).length, 1);
  assert.equal(v({ away: '' }).length, 1);
  assert.match(v({ away: 'galatasaray ' })[0], /aynı takım/);
  assert.match(v({ cur: { H: '1.17', D: '', A: '13' } })[0], /Güncel oran/);
  assert.match(v({ cur: { H: '1.17', D: '1', A: '13' } })[0], /Güncel oran/);
  assert.deepEqual(v({ open: { H: '', D: '', A: '' } }), []);       // opening odds are optional
  assert.deepEqual(v({ open: { H: '1.3' } }), []);                  // partly filled is fine
  assert.match(v({ open: { H: 'x', D: '', A: '' } })[0], /Açılış/);
});

test('toFixture: current odds -> b365, 2.5 O/U, opening, AH, Elo map', () => {
  const fx = E.toFixture(ENTRY, { Galatasaray: [1850, '2026-12-15'], Alanyaspor: [1500, '2026-12-01'] });
  assert.deepEqual(fx.odds.b365, { H: 1.17, D: 6.5, A: 13, O: 1.5, U: 2.5 });
  assert.deepEqual(fx.open, { H: 1.22, D: 6, A: 11 });
  assert.equal(fx.threshold, 3);
  assert.deepEqual(fx.ah, { line: -1.75, b365: { H: 1.9, A: 1.95 }, max: { H: null, A: null } });
  assert.deepEqual(fx.elo, { home: 1850, away: 1500, date: '2026-12-15' });
  assert.equal(fx.manual, true); assert.equal(fx.entryId, 'x1');
  const bare = E.toFixture(Object.assign({}, ENTRY, { open: { H: '', D: '', A: '' }, ah: { line: null, H: '', A: '' }, threshold: 7 }), null);
  assert.equal(bare.open, null); assert.equal(bare.ah, null); assert.equal(bare.threshold, 5);
  assert.deepEqual(bare.elo, { home: null, away: null, date: null });
});

test('cardOptions: other goal lines only when odds given; corner line + odds', () => {
  const o = E.cardOptions(ENTRY);
  assert.deepEqual(o.goalLines, [{ line: 1.5, over: 1.1, under: null }]);
  assert.deepEqual(o.corner, { line: 9.5, over: 1.85, under: null });
  const none = E.cardOptions(Object.assign({}, ENTRY, { goals: {}, corner: {} }));
  assert.deepEqual(none.goalLines.map((g) => g.line), [1.5, 3.5]);
  assert.equal(none.corner.line, null);
});

test('the built fixture works with the unchanged analysis engine', { skip: !fs.existsSync(DATA) }, () => {
  const ix = A.createIndex(B.parseCSV(fs.readFileSync(DATA, 'utf8')));
  const o = E.cardOptions(ENTRY);
  const c = A.card(ix, E.toFixture(ENTRY, null), { corner: o.corner, goalLines: o.goalLines });
  assert.ok(!c.error);
  assert.equal(c.summary.fav, 'H');
  assert.equal(c.fixture.open.H, 1.22);
});

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

test('store: add / list / update / remove survive a "reload"', () => {
  const ls = memStorage();
  const s = E.store(ls);
  assert.equal(s.available(), true);
  assert.deepEqual(s.list(), []);
  assert.equal(s.add(ENTRY), true);
  assert.equal(s.add(Object.assign({}, ENTRY, { id: 'x2' })), true);
  const again = E.store(ls);                       // new page load, same storage
  assert.deepEqual(again.list().map((e) => e.id), ['x2', 'x1']);
  again.update('x1', { threshold: 10 });
  assert.equal(E.store(ls).list().find((e) => e.id === 'x1').threshold, 10);
  again.remove('x2');
  assert.deepEqual(E.store(ls).list().map((e) => e.id), ['x1']);
  for (let i = 0; i < 60; i++) s.add(Object.assign({}, ENTRY, { id: 'k' + i }));
  assert.equal(s.list().length, 50);
});

test('store: broken or blocked localStorage never throws', () => {
  const boom = () => { throw new Error('SecurityError'); };
  const s = E.store({ getItem: boom, setItem: boom, removeItem: boom });
  assert.equal(s.available(), false);
  assert.deepEqual(s.list(), []);
  assert.equal(s.add(ENTRY), false);
  assert.equal(s.remove('x1'), false);
  assert.equal(s.update('x1', {}), false);
  const n = E.store(null);
  assert.deepEqual(n.list(), []); assert.equal(n.add(ENTRY), false); assert.equal(n.available(), false);
  const ls = memStorage(); ls.setItem(E.STORAGE_KEY, '{not json'); assert.deepEqual(E.store(ls).list(), []);
  ls.setItem(E.STORAGE_KEY, '{"a":1}'); assert.deepEqual(E.store(ls).list(), []);
  assert.match(E.newId(), /^m[a-z0-9]+$/);
});
