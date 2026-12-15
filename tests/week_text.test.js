// Turkish wording of the card summary. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const B = require('../docs/backtest.js');
const A = require('../docs/analysis.js');
const S = require('../docs/strategies.js');

const ctx = { window: { Analysis: A, Backtest: B, Strategies: S, LEAGUES: { T1: 'Süper Lig', E0: 'İngiltere Premier', D1: 'Bundesliga' } }, document: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../docs/week.js'), 'utf8'), ctx);
const T = ctx.window.Week._text;

test('number suffixes follow vowel harmony', () => {
  const acc = { 1: "1'ini", 2: "2'sini", 3: "3'ünü", 4: "4'ünü", 5: "5'ini", 6: "6'sını", 7: "7'sini", 8: "8'ini", 9: "9'unu",
    10: "10'unu", 12: "12'sini", 20: "20'sini", 40: "40'ını", 60: "60'ını", 90: "90'ını", 100: "100'ünü", 1000: "1.000'ini", 1929: "1.929'unu", 6544: "6.544'ünü" };
  for (const [n, w] of Object.entries(acc)) assert.equal(T.possAcc(+n), w, n);
  assert.equal(T.poss(1), "1'i"); assert.equal(T.poss(12), "12'si"); assert.equal(T.poss(6), "6'sı"); assert.equal(T.poss(3), "3'ü");
  assert.equal(T.possLoc(82), "82'sinde"); assert.equal(T.possLoc(81), "81'inde"); assert.equal(T.possLoc(90), "90'ında");
});

test('team and league suffixes', () => {
  assert.equal(T.gen('Galatasaray'), "Galatasaray'ın");
  assert.equal(T.gen('Alanyaspor'), "Alanyaspor'un");
  assert.equal(T.gen('Besiktas'), "Besiktas'ın");
  assert.equal(T.gen('Goztep'), "Goztep'in");
  assert.equal(T.gen('Konyaspor') + 'ki', "Konyaspor'unki");
  assert.equal(T.loc('Süper Lig'), "Süper Lig'de");
  assert.equal(T.loc('Bundesliga'), "Bundesliga'da");
  assert.equal(T.loc('İngiltere Premier'), "İngiltere Premier'de");
});

test('outcome sentence uses whole numbers and handles zeros', () => {
  assert.equal(T.outcomeSentence({ n: 14, H: 12, D: 1, A: 1 }), "14 maçın 12'sini ev sahibi kazandı, 1'i berabere bitti, 1'ini deplasman takımı kazandı.");
  assert.equal(T.outcomeSentence({ n: 3, H: 3, D: 0, A: 0 }), "3 maçın 3'ünü ev sahibi kazandı, hiç beraberlik olmadı, deplasman takımı hiç kazanmadı.");
  assert.equal(T.trDate('2026-12-14'), '14 Aralık 2026');
});

test('summary: plain language, no jargon, warnings', { skip: !fs.existsSync(path.join(__dirname, '../docs/data/matches.csv')) }, () => {
  const ix = A.createIndex(B.parseCSV(fs.readFileSync(path.join(__dirname, '../docs/data/matches.csv'), 'utf8')));
  const fx = { div: 'T1', date: '2026-12-19', home: 'Galatasaray', away: 'Alanyaspor',
    odds: { b365: { H: 1.17, D: 6.5, A: 10, O: 1.55, U: 2.4 } }, elo: { home: 1699, away: 1346, date: '2026-12-15' } };
  const c = A.card(ix, fx, {});
  const html = T.renderSummary(c), txt = html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  assert.match(txt, /Galatasaray - Alanyaspor \| Oranlar: 1\.17 - 6\.50 - 10\.00/);
  assert.match(txt, /Galatasaray'ın kazanma şansı yaklaşık %77/);
  assert.match(txt, /Bu sezon Süper Lig'de: 14 maçın 12'sini ev sahibi kazandı/);
  assert.match(txt, /\(az maç var, güvenilir sayılmaz\)/);
  assert.match(txt, /2026\/27 sezonunda bu maça kadar toplam 135 maç oynandı \(son maç: 14 Aralık 2026\)/);
  assert.match(txt, /güç puanı 1699, Alanyaspor'unki 1346/);
  assert.match(txt, /303 ile 403 puan arasında/);
  assert.match(txt, /Bu orandaki 100 maça \(ev sahibi oranı 1\.05 ile 1\.29 arası, tüm ligler\) ev sahibi için birer lira bahis yapılsaydı toplam yaklaşık 1 lira kaybedilirdi/);
  assert.match(txt, /Geçmiş, gelecek için garanti değildir/);
  assert.match(txt, /3 veya daha fazla gol olma şansı yaklaşık %61/);
  assert.match(txt, /ClubElo'dan alınmamıştır/);
  assert.doesNotMatch(txt, /marj|marjsız|puan farkı|≥|oyna(?!n)/i);
  console.log('  ' + txt);
});
