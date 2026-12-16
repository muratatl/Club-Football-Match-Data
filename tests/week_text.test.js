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
  const c = A.card(ix, fx, { simMethod: 'pct10' });
  const html = T.renderSummary(c), txt = html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  assert.match(txt, /Galatasaray - Alanyaspor \| Oranlar: 1\.17 - 6\.50 - 10\.00/);
  assert.match(txt, /Galatasaray'ın kazanma şansı yaklaşık %77/);
  assert.match(txt, /Üç oranı da bu maçtakine yakın olan \(1: 1\.05–1\.29, X: 5\.85–7\.15, 2: 9\.00–11\.00\)/);
  assert.match(txt, /Bu sezon Süper Lig'de: 2 maçın 2'sini ev sahibi kazandı/);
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

const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/ ([:.,])/g, '$1');

test('HT/FT sentences: whole numbers, zero case', () => {
  assert.equal(T.htftSentence(47, { ht: '1', ft: '1', k: 21 }), "47 maçtan 21'i İY 1 / MS 1 bitti.");
  assert.equal(T.htftSentence(47, { ht: '0', ft: '2', k: 6 }), "47 maçtan 6'sı İY 0 / MS 2 bitti.");
  assert.equal(T.htftSentence(47, { ht: '2', ft: '1', k: 0 }), '47 maçın hiçbiri İY 2 / MS 1 bitmedi.');
});

test('summary: similar-odds method in the heading, counts per row, HT/FT block', { skip: !fs.existsSync(path.join(__dirname, '../docs/data/matches.csv')) }, () => {
  const ix = A.createIndex(B.parseCSV(fs.readFileSync(path.join(__dirname, '../docs/data/matches.csv'), 'utf8')));
  const fx = { div: 'T1', date: '2026-12-19', home: 'Galatasaray', away: 'Alanyaspor',
    odds: { b365: { H: 1.17, D: 6.5, A: 10 } }, elo: { home: 1699, away: 1346, date: '2026-12-15' } };
  const c = A.card(ix, fx, {});                       // default: nearest 100
  assert.equal(c.summary.similar.method, 'near100');
  let txt = plain(T.renderSummary(c));
  assert.match(txt, /Üç oranı da \(1, X, 2\) bu maçtakilere \(1\.17 - 6\.50 - 10\.00\) en yakın 100 geçmiş maçta ne oldu\?/);
  assert.match(txt, /Bu sezon Süper Lig'de \(oranlar 1: 1\.12–2\.75, X: 3\.00–7\.50, 2: 2\.15–15\.00; 100 maç\): 100 maçın/);
  assert.match(txt, /Birebir aynı oranlarla \(1\.17 - 6\.50 - 10\.00\) oynanmış geçmiş maç: tüm liglerde 1, Süper Lig'de 0\./);
  assert.match(txt, /100 maçtan 41'i İY 1 \/ MS 1 bitti\./);
  assert.match(txt, /İY\/MS oranı verisi yok/);
  assert.match(txt, /Benzer oran:/);
  assert.equal((txt.match(/İY \d \/ MS \d (bitti|bitmedi)/g) || []).length, 27);   // 9 per group, 3 groups
  // odds and Elo together, one result
  assert.match(txt, /Oranlar ve güç puanı birlikte Güç farkı ev sahibi lehine 303 ile 403 puan arasında olan maçlar içinde üç oranı bu maçtakilere en yakın 100 maç \(tüm ligler; oranlar 1: 1\.15–1\.28, X: 5\.86–7\.03, 2: 9\.00–11\.00\): 100 maçın 79'unu ev sahibi kazandı/);
  assert.doesNotMatch(txt, /oyna(?!n)|değerli bahis/i);

  c.summary = A.summary(ix, fx, c.historyN, 'abs05');
  txt = plain(T.renderSummary(c));
  assert.match(txt, /Üç oranı da bu maçtakine yakın olan \(1: 1\.12–1\.22, X: 6\.45–6\.55, 2: 9\.95–10\.05\) geçmiş maçlarda ne oldu\?/);
  assert.match(txt, /Tüm liglerde \(Süper Lig dahil, 2000'den bu yana\): 9 maçın/);
  assert.match(txt, /\(az maç var, güvenilir sayılmaz\)/);

  c.summary = A.summary(ix, fx, c.historyN, 'exact');
  txt = plain(T.renderSummary(c));
  assert.match(txt, /Oranları bu maçla birebir aynı \(1\.17 - 6\.50 - 10\.00\) olan geçmiş maçlarda/);
  assert.match(txt, /Bu sezon Süper Lig'de: Bu oran aralığında maç yok/);
  assert.doesNotMatch(txt, /Birebir aynı oranlarla/);   // not repeated when the method itself is exact

  const noElo = A.card(ix, Object.assign({}, fx, { elo: {} }), {});
  assert.match(plain(T.renderSummary(noElo)), /oran ve güç puanı birlikte değerlendirilemedi/);
});
