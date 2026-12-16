/* "Bu hafta" tab: upcoming fixtures + manual entry -> analysis cards. Informational only. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const A = window.Analysis, B = window.Backtest;
  const LEAGUES = window.LEAGUES || {};
  const NOTE = 'Geçmiş veriler geleceği garanti etmez. Bahisçi marjı uzun vadede kaybettirir. Bu araç bilgi amaçlıdır.';
  let IX = null, UP = null, started = false;

  // ---------- formatting ----------
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const P = (p) => (isNum(p) ? '%' + (p * 100).toFixed(1).replace('.', ',') : '—');
  const PP = (d) => (isNum(d) ? `%${Math.abs(d * 100).toFixed(1).replace('.', ',')} ${d >= 0 ? 'daha yüksek' : 'daha düşük'}` : '—');
  const O = (x) => (isNum(x) ? x.toFixed(2) : '—');
  const R = (x) => (isNum(x) ? `<span class="${x > 0 ? 'pos' : x < 0 ? 'neg' : ''}">${x < 0 ? '−' : x > 0 ? '+' : ''}${Math.abs(x * 100).toFixed(1).replace('.', ',')}%</span>` : '—');
  const N = (n) => (n || 0).toLocaleString('tr-TR');
  const ins = (n, min) => (n < (min || A.MIN_N) ? ` <span class="ins">yetersiz veri (n=${N(n)})</span>` : ` <span class="n">n=${N(n)}</span>`);
  // ---- Turkish suffixes (apostrophe + vowel harmony) ----
  const UNITS = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
  const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  function spoken(n) {           // the last spoken word of an integer decides the suffix
    n = Math.abs(Math.round(n));
    if (n === 0) return 'sıfır';
    if (n % 10) return UNITS[n % 10];
    if (n % 100) return TENS[(n % 100) / 10];
    if (n % 1000) return 'yüz';
    if (n % 1e6) return 'bin';
    return 'milyon';
  }
  const HIGH = { a: 'ı', ı: 'ı', o: 'u', u: 'u', e: 'i', i: 'i', ö: 'ü', ü: 'ü' };
  const LOW = { a: 'a', ı: 'a', o: 'a', u: 'a', e: 'e', i: 'e', ö: 'e', ü: 'e' };
  function harmony(word) {
    const w = word.toLocaleLowerCase('tr').replace(/[^a-zçğıöşüâîû0-9]/g, '');
    const last = w.slice(-1);
    if (/[0-9]/.test(last)) return harmony(spoken(+last));
    const vs = w.match(/[aeıioöuü]/g) || ['e'];
    return { v: vs[vs.length - 1], vowelEnd: /[aeıioöuü]/.test(last), hard: /[fstkçşhp]/.test(last) };
  }
  const poss = (n) => { const h = harmony(spoken(n)), x = HIGH[h.v]; return `${N(n)}'${h.vowelEnd ? 's' : ''}${x}`; };          // 12'si, 1'i
  const possAcc = (n) => { const h = harmony(spoken(n)), x = HIGH[h.v]; return `${N(n)}'${h.vowelEnd ? 's' : ''}${x}n${x}`; }; // 12'sini, 1'ini
  const possLoc = (n) => { const h = harmony(spoken(n)), x = HIGH[h.v]; return `${N(n)}'${h.vowelEnd ? 's' : ''}${x}nd${LOW[h.v]}`; }; // 82'sinde
  const gen = (name) => { const h = harmony(name), x = HIGH[h.v]; return `${name}'${h.vowelEnd ? 'n' : ''}${x}n`; };       // Galatasaray'ın
  const loc = (name) => { const h = harmony(name); return `${name}'${h.hard ? 't' : 'd'}${LOW[h.v]}`; };                    // Süper Lig'de
  const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const trDate = (d) => (d ? `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : '—');
  const pct = (p) => `%${Math.round(p * 100)}`;
  const lg = (d) => `${esc(d)}${LEAGUES[d] ? ' · ' + esc(LEAGUES[d]) : ''}`;
  const num = (v) => { if (v === '' || v == null) return null; const x = +String(v).replace(',', '.'); return isFinite(x) ? x : null; };

  // ---------- loading ----------
  async function start() {
    if (started) return; started = true;
    const box = $('weekInfo');
    box.innerHTML = 'Veriler hazırlanıyor…';
    try {
      const [matches, up] = await Promise.all([
        window.APP.ready,
        fetch('data/upcoming.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('upcoming.json HTTP ' + r.status)))).catch((e) => ({ error: e.message })),
      ]);
      if (!matches || !matches.length) throw new Error('Maç verisi yüklenemedi.');
      await new Promise((r) => setTimeout(r, 0));
      IX = A.createIndex(matches);
      UP = up;
      renderInfo(); renderList(); initManual();
    } catch (e) {
      box.innerHTML = `<span class="neg">Veriler yüklenemedi: ${esc(e.message)}</span>`;
    }
  }

  function renderInfo() {
    const box = $('weekInfo');
    if (!UP || UP.error) { box.innerHTML = `Yaklaşan maç dosyası okunamadı (${esc(UP && UP.error)}). Aşağıdan elle maç girebilirsiniz.`; return; }
    const f = UP.fixtures_file || {}, divs = Object.keys(f.divisions || {});
    const um = UP.name_mapping && UP.name_mapping.unmatched ? Object.entries(UP.name_mapping.unmatched) : [];
    box.innerHTML = `
      <div><b>${N(UP.matches.length)}</b> yaklaşan maç · güncelleme ${esc((UP.generated_at || '').replace('T', ' ').replace('Z', ' UTC'))}</div>
      <div class="muted">Kaynak dosya (fixtures.csv): ${N(f.rows)} satır, ${esc(f.date_min || '—')} → ${esc(f.date_max || '—')}, ligler: ${esc(divs.join(', ') || '—')}.
      ${f.in_past ? `${N(f.in_past)} maç geçmiş tarihli olduğu için alınmadı.` : ''} ${f.already_played ? `${N(f.already_played)} maç zaten sonuçlanmış.` : ''}</div>
      ${UP.matches.length ? '' : '<div class="warnline">Kaynak dosya şu an bu haftanın maçlarını içermiyor. football-data.co.uk yeni haftayı yayımladığında günlük güncelleme listeyi dolduracaktır. Bu arada aşağıdan elle maç girebilirsiniz.</div>'}
      ${um.length ? `<div class="muted">Veri setiyle eşleşmeyen takım adları (olduğu gibi bırakıldı): ${esc(um.map(([d, t]) => d + ': ' + t.join(', ')).join(' · '))}</div>` : ''}`;
  }

  // ---------- fixture list ----------
  function renderList() {
    const list = $('weekList'), sel = $('weekLeague');
    const ms = (UP && UP.matches) || [];
    const divs = [...new Set(ms.map((m) => m.div))];
    sel.innerHTML = `<option value="">Tüm ligler (${ms.length})</option>` + divs.map((d) => `<option value="${esc(d)}">${lg(d)} (${ms.filter((m) => m.div === d).length})</option>`).join('');
    if (divs.includes('T1')) sel.value = 'T1';
    const draw = () => {
      const v = sel.value, shown = ms.filter((m) => !v || m.div === v);
      let last = '';
      list.innerHTML = shown.length ? shown.map((m, i) => {
        const head = m.date !== last ? `<div class="dayhead">${esc(m.date)}</div>` : ''; last = m.date;
        const o = m.odds.b365;
        return head + `<div class="fx" data-i="${ms.indexOf(m)}">
          <button class="fxbtn"><span class="fxt">${esc(m.time)} · ${esc(m.div)}</span><span class="fxn">${esc(m.home)} – ${esc(m.away)}</span>
          <span class="fxo">1 ${O(o.H)} · X ${O(o.D)} · 2 ${O(o.A)}</span></button><div class="cardslot"></div></div>`;
      }).join('') : '<div class="muted pad">Bu filtrede yaklaşan maç yok.</div>';
    };
    sel.onchange = draw; draw();
    list.onclick = (e) => {
      const b = e.target.closest('.fxbtn'); if (!b) return;
      const wrap = b.parentElement, slot = wrap.querySelector('.cardslot');
      if (slot.innerHTML) { slot.innerHTML = ''; return; }
      mountCard(slot, ms[+wrap.dataset.i]);
    };
  }

  // ---------- manual entry ----------
  const E = window.Entry;
  let STORE = null;
  const DIGER = 'Diğer (yaz)';
  function initManual() {
    STORE = E.store();
    const sel = $('mDiv');
    sel.innerHTML = Object.keys(LEAGUES).map((d) => `<option value="${d}">${lg(d)}</option>`).join('');
    sel.value = LEAGUES.T1 ? 'T1' : sel.options[0].value;
    $('mDate').value = (UP && UP.today) || new Date().toISOString().slice(0, 10);
    const season = E.latestSeason(IX.ms);
    const hs = $('mHome'), as = $('mAway'), ht = $('mHomeTxt'), at = $('mAwayTxt');

    // teams: that league's current-season clubs, alphabetical, + "Diğer (yaz)"
    const fillTeams = () => {
      const teams = E.teamsForLeague(IX.ms, sel.value, season);
      const opts = `<option value="">Seçin…</option>` + teams.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('') + `<option value="${E.OTHER}">${DIGER}</option>`;
      hs.innerHTML = opts; as.innerHTML = opts;
      syncTeams();
    };
    const syncTeams = () => {   // a club picked on one side is disabled on the other
      for (const [me, other] of [[hs, as], [as, hs]]) {
        for (const o of me.options) o.disabled = !!o.value && o.value !== E.OTHER && o.value === other.value;
      }
      ht.classList.toggle('hide', hs.value !== E.OTHER);
      at.classList.toggle('hide', as.value !== E.OTHER);
    };
    fillTeams();

    // threshold chips
    let thr = 5;
    const thrBox = $('mThr');
    const drawThr = () => { thrBox.innerHTML = E.THRESHOLDS.map((t) => `<button type="button" class="chip${t === thr ? ' on' : ''}" data-t="${t}" aria-pressed="${t === thr}">%${t}</button>`).join(''); };
    thrBox.onclick = (e) => { const b = e.target.closest('.chip'); if (b) { thr = +b.dataset.t; drawThr(); } };
    drawThr();

    // goal lines: one button per line, each line keeps its own Üst/Alt values
    let gSel = 2.5;
    $('mGoalRows').innerHTML = E.GOAL_LINES.map((l) => `<div class="glin${l === gSel ? '' : ' hide'}" data-l="${l}">
        <div class="lbls grid2"><span>Üst ${E.lineLabel(l)}</span><span>Alt ${E.lineLabel(l)}</span></div>
        <div class="grid2"><input class="odd gO" inputmode="decimal" placeholder="Üst"><input class="odd gU" inputmode="decimal" placeholder="Alt"></div></div>`).join('');
    const rowOf = (l) => $('mGoalRows').querySelector(`.glin[data-l="${l}"]`);
    const drawGoalBtns = () => {
      $('mGoalBtns').innerHTML = E.GOAL_LINES.map((l) => {
        const r = rowOf(l), has = r.querySelector('.gO').value || r.querySelector('.gU').value;
        return `<button type="button" class="chip${l === gSel ? ' on' : ''}${has ? ' has' : ''}" data-l="${l}" aria-pressed="${l === gSel}">${E.lineLabel(l)}</button>`;
      }).join('');
      $('mGoalRows').querySelectorAll('.glin').forEach((r) => r.classList.toggle('hide', +r.dataset.l !== gSel));
    };
    $('mGoalBtns').onclick = (e) => { const b = e.target.closest('.chip'); if (b) { gSel = +b.dataset.l; drawGoalBtns(); } };
    drawGoalBtns();

    // AH and corner lines come from fixed lists
    $('mAh').innerHTML = `<option value="">Yok</option>` + E.AH_LINES.map((l) => `<option value="${l}">${E.ahLabel(l)}</option>`).join('');
    $('mCl').innerHTML = `<option value="">Yok</option>` + E.CORNER_LINES.map((l) => `<option value="${l}">${E.lineLabel(l)}</option>`).join('');

    // odds fields: mark what cannot be read as an odd
    $('manual').addEventListener('input', (e) => {
      if (!e.target.classList.contains('odd')) return;
      const v = e.target.value.trim();
      e.target.classList.toggle('bad', !!v && E.parseOdd(v) === null);
    });

    // a new team (or league) means a new match: clear every odds field and line below the teams
    const clearOdds = () => {
      $('manual').querySelectorAll('input.odd').forEach((i) => { i.value = ''; i.classList.remove('bad'); });
      $('mAh').value = ''; $('mCl').value = '';
      $('mMsg').textContent = '';
      gSel = 2.5; drawGoalBtns();
    };
    sel.onchange = () => { fillTeams(); clearOdds(); };
    hs.onchange = () => { syncTeams(); clearOdds(); };
    as.onchange = () => { syncTeams(); clearOdds(); };
    ht.onchange = clearOdds; at.onchange = clearOdds;

    if (!STORE.available()) $('mStoreNote').textContent = 'Tarayıcı kayıt izni vermiyor; girilen maçlar sayfa yenilenince kaybolur.';

    $('mGo').onclick = () => {
      const val = (id) => $(id).value.trim();
      const team = (s, t) => (s.value === E.OTHER ? t.value.trim() : s.value);
      const goals = {};
      for (const l of E.GOAL_LINES) { const r = rowOf(l); goals[String(l)] = { O: r.querySelector('.gO').value.trim(), U: r.querySelector('.gU').value.trim() }; }
      const entry = {
        id: E.newId(), div: sel.value, date: $('mDate').value, home: team(hs, ht), away: team(as, at), threshold: thr,
        open: { H: val('mOH'), D: val('mOD'), A: val('mOA') }, cur: { H: val('mH'), D: val('mD'), A: val('mA') },
        goals,
        ah: { line: $('mAh').value === '' ? null : +$('mAh').value, H: val('mAhH'), A: val('mAhA') },
        corner: { line: $('mCl').value === '' ? null : +$('mCl').value, O: val('mCO'), U: val('mCU') },
      };
      const msg = $('mMsg'), errs = E.validate(entry);
      if (errs.length) { msg.innerHTML = `<span class="neg">${errs.map(esc).join('<br>')}</span>`; return; }
      const warn = [entry.home, entry.away].filter((t) => !IX.byTeam.has(t));
      const saved = STORE.add(entry);
      msg.textContent = (warn.length ? `Uyarı: ${warn.join(', ')} veri setinde bulunamadı; o takımın geçmişi boş kalacak. ` : '') + (saved ? 'Kaydedildi.' : 'Kart oluşturuldu (tarayıcıya kaydedilemedi).');
      const el = addSaved(entry, true);
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      drawGoalBtns();
    };

    $('manualCards').innerHTML = '';
    STORE.list().slice().reverse().forEach((e) => addSaved(e, false));
  }

  // one saved manual match: header (tap to open/close) + "Sil"; the card is computed only when opened
  function addSaved(entry, open) {
    const wrap = document.createElement('div');
    wrap.className = 'fx manual';
    const c = entry.cur || {};
    wrap.innerHTML = `<div class="delrow"><div class="dayhead">Elle girildi · ${esc(trDate(entry.date))}</div><button type="button" class="del">Sil</button></div>
      <button class="fxbtn"><span class="fxt">${lg(entry.div)}</span><span class="fxn">${esc(entry.home)} – ${esc(entry.away)}</span>
      <span class="fxo">1 ${esc(c.H || '—')} · X ${esc(c.D || '—')} · 2 ${esc(c.A || '—')}</span></button><div class="cardslot"></div>`;
    const slot = wrap.querySelector('.cardslot');
    const mount = () => {
      const o = E.cardOptions(entry);
      mountCard(slot, E.toFixture(entry, UP && UP.elo), { corner: o.corner, goalLines: o.goalLines });
    };
    wrap.querySelector('.fxbtn').onclick = () => { if (slot.innerHTML) slot.innerHTML = ''; else mount(); };
    wrap.querySelector('.del').onclick = () => { if (STORE) STORE.remove(entry.id); wrap.remove(); };
    $('manualCards').prepend(wrap);
    if (open) mount();
    return wrap;
  }

  // opening -> current odds lines (form input only; no historical calculation exists for it)
  function renderMovement(fx) {
    if (!fx.open) return '';
    const rows = E.movement(fx.open, fx.odds.b365, fx.threshold);
    const chips = E.THRESHOLDS.map((t) => `<button type="button" class="chip mvT${t === fx.threshold ? ' on' : ''}" data-t="${t}" aria-pressed="${t === fx.threshold}">%${t}</button>`).join('');
    return `<div class="mvbox"><div class="fhead">Açılıştan bu yana oran değişimi</div>
      ${rows.length ? `<ul class="mv">${rows.map((r) => `<li${r.over ? ' class="over"' : ''}>${esc(E.movementText(r))}${r.over ? ` · %${fx.threshold} eşiğini geçti` : ''}</li>`).join('')}</ul>` : '<div class="muted">Açılış ve güncel oranın ikisi de girilen sonuç yok.</div>'}
      <div class="chips">${chips}</div>
      <div class="muted tiny">Geçmiş oran hareketi verisi yok: veri setinde maç başına tek oran var, kaynakta da açılış oranı tutulmuyor. Bu yüzden "oranı düşen maçlarda ne oldu" hesabı yapılmadı.</div></div>`;
  }

  // ---------- card ----------
  function mountCard(slot, fx, init) {
    const st = init || { corner: { line: null, over: null, under: null }, goalLines: [{ line: 1.5, over: null, under: null }, { line: 3.5, over: null, under: null }] };
    const draw = () => {
      slot.innerHTML = '<div class="muted pad">Hesaplanıyor…</div>';
      setTimeout(() => {
        let c;
        try { c = A.card(IX, fx, { corner: st.corner, goalLines: st.goalLines, eloComputedAfter: UP && UP.elo_computed_after, simMethod: simMethod() }); }
        catch (e) { slot.innerHTML = `<div class="mcard"><span class="neg">Kart hesaplanamadı: ${esc(e.message)}</span><div class="cardnote">${NOTE}</div></div>`; return; }
        if (c.error) { slot.innerHTML = `<div class="mcard"><span class="neg">${esc(c.error)}</span><div class="cardnote">${NOTE}</div></div>`; return; }
        slot.innerHTML = renderCard(c, st);
        bindInputs(slot, st, draw);
        bindSimilar(slot, c);
        bindMovement(slot, fx);
      }, 10);
    };
    draw();
  }

  function bindInputs(slot, st, redraw) {
    const v = (sel) => num(slot.querySelector(sel).value);
    const update = () => {
      st.corner = { line: v('.cLine'), over: v('.cOver'), under: v('.cUnder') };
      st.goalLines = [...slot.querySelectorAll('.glrow')].map((r) => ({ line: num(r.querySelector('.gL').value), over: num(r.querySelector('.gO').value), under: num(r.querySelector('.gU').value) }))
        .filter((g) => g.line !== null);
      redraw();
    };
    slot.querySelectorAll('.cUpd').forEach((b) => { b.onclick = update; });
    slot.querySelector('.gAdd').onclick = () => {
      st.goalLines = [...slot.querySelectorAll('.glrow')].map((r) => ({ line: num(r.querySelector('.gL').value), over: num(r.querySelector('.gO').value), under: num(r.querySelector('.gU').value) }));
      st.goalLines.push({ line: 0.5, over: null, under: null }); redraw();
    };
  }

  // chosen "Benzer oran" method: kept while the page is open; every page load starts with nearest 100
  let SIM = null;
  const simMethod = () => SIM || A.DEFAULT_SIM;
  function bindSimilar(slot, c) {
    const box = slot.querySelector('.sumslot'); if (!box) return;
    box.onchange = (e) => {
      if (!e.target.classList.contains('simSel')) return;
      SIM = e.target.value;
      box.style.opacity = '.5';
      setTimeout(() => {
        c.summary = A.summary(IX, c.fixture, c.historyN, SIM);   // same cut-off: only matches before the fixture date
        box.innerHTML = renderSummary(c); box.style.opacity = '';
      }, 10);
    };
  }

  function bindMovement(slot, fx) {
    const box = slot.querySelector('.mvslot'); if (!box) return;
    box.onclick = (e) => {
      const b = e.target.closest('.mvT'); if (!b) return;
      fx.threshold = +b.dataset.t;
      if (STORE && fx.entryId) STORE.update(fx.entryId, { threshold: fx.threshold });
      box.innerHTML = renderMovement(fx);
    };
  }

  const sec = (title, body, open) => `<details class="sec"${open ? ' open' : ''}><summary>${title}</summary><div class="secb">${body}</div></details>`;
  const reason = (r) => `<div class="muted">${esc(r)}</div>`;

  function renderCard(c, st) {
    const fx = c.fixture;
    const head = `<div class="mhead">
        <div class="mleague">${lg(fx.div)} · ${esc(trDate(fx.date))} ${esc(fx.time || '')}${fx.manual ? ' · <span class="tag">elle girildi</span>' : ''}</div>
      </div>`;
    const has1x2 = !!(c.m1x2.b365 || c.m1x2.max);
    const hasOU = !!(c.ou.market.b365 || c.ou.market.max);
    return `<div class="mcard">${head}
      <div class="sumslot">${renderSummary(c)}</div>
      ${fx.open ? `<div class="mvslot">${renderMovement(fx)}</div>` : ''}
      <div class="dethead">Ayrıntılar (dokunarak açın)</div>
      ${has1x2 ? sec('1X2 oranları ve oranlara göre şans', s1x2(c)) : ''}
      ${sec('Güç puanı (Elo) farkına göre geçmiş sonuçlar', sElo(c))}
      ${has1x2 ? sec('Bahisçi ile güç puanı geçmişinin karşılaştırması', sGap(c)) : ''}
      ${has1x2 ? sec('Benzer maçlar (ev ve deplasman oranı)', sSim(c)) : ''}
      ${sec('Alt/Üst 2.5', sOU(c, hasOU))}
      ${sec('Diğer gol çizgileri (oranı siz girin)', sGoalLines(c, st))}
      ${c.doubleChance.available ? sec('Çifte şans · yaklaşık', sDC(c)) : ''}
      ${c.ah.available ? sec('Asya handikapı', sAH(c)) : ''}
      ${sec('Korner', sCorners(c, st))}
      ${sec('Takım geçmişi', sTeams(c))}
      ${sec('Hazır stratejiler bu maçta ne yapardı?', sStrat(c))}
      <div class="tiny">Ayrıntılı veriler ${esc(trDate(c.historyUntil))} tarihine kadar oynanmış ${N(c.historyN)} maçtan, yalnızca bu maçtan önceki maçlarla hesaplandı.</div>
      <div class="cardnote">${NOTE}</div>
    </div>`;
  }

  // ---------- plain-language summary ----------
  function outcomeSentence(x) {
    if (!x.n) return null;
    const parts = [
      x.H ? `${possAcc(x.H)} ev sahibi kazandı` : 'ev sahibi hiç kazanmadı',
      x.D ? `${poss(x.D)} berabere bitti` : 'hiç beraberlik olmadı',
      x.A ? `${possAcc(x.A)} deplasman takımı kazandı` : 'deplasman takımı hiç kazanmadı',
    ];
    return `${N(x.n)} maçın ${parts[0]}, ${parts[1]}, ${parts[2]}.`;
  }
  const weak = (x) => (x.n < A.MIN_N ? ' <span class="ins">(az maç var, güvenilir sayılmaz)</span>' : '');
  const teamOf = (s, o) => (o === 'H' ? s.home : s.away);

  // ---- "similar home odd" block + half-time/full-time distribution ----
  const simSelect = (cur) => `<label class="simlab">Benzer oran: <select class="simSel">${Object.entries(A.SIM_METHODS)
    .map(([k, m]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>`;
  const rng = (r) => (Math.abs(r[0] - r[1]) < 1e-9 ? O(r[0]) : `${O(r[0])}–${O(r[1])}`);
  const ranges = (g) => `1: ${rng(g.H)}, X: ${rng(g.D)}, 2: ${rng(g.A)}`;
  const triple = (x) => `${O(x.H)} - ${O(x.D)} - ${O(x.A)}`;
  function simRows(sim, L) {
    return [
      [`Bu sezon ${esc(loc(L))}`, sim.season],
      [`Son 3 sezon (${sim.last3.from} – ${sim.last3.to}) ${esc(loc(L))}`, sim.last3],
      [`Tüm liglerde (${esc(L)} dahil, 2000'den bu yana)`, sim.all],
    ];
  }
  // heading for the chosen method; all three odds (1, X, 2) are compared
  function simHead(sim, end) {
    if (sim.target) return `Üç oranı da (1, X, 2) bu maçtakilere (${triple(sim.x)}) en yakın ${N(sim.target)} geçmiş maçta ne oldu?`;
    if (sim.method === 'exact') return `Oranları bu maçla birebir aynı (${triple(sim.x)}) olan geçmiş ${end}`;
    return `Üç oranı da bu maçtakine yakın olan (${ranges(sim.band)}) geçmiş ${end}`;
  }
  // per-row note for "nearest N": the odds ranges actually covered and the count
  function nearNote(sim, x) {
    if (!sim.target || !x.n) return '';
    const r = `oranlar ${ranges(x.range)}`;
    return x.n < sim.target ? ` <span class="tiny">(${r}; ${N(sim.target)} maç istendi, bu grupta yalnızca ${N(x.n)} maç var)</span>`
      : ` <span class="tiny">(${r}; ${N(x.n)} maç)</span>`;
  }
  function renderExact(sim, L) {
    const e = sim.exact, x = triple(sim.x);
    if (!e.all.n) return `<p class="exact">Birebir aynı oranlarla (${x}) oynanmış geçmiş maç yok.</p>`;
    return `<p class="exact">Birebir aynı oranlarla (${x}) oynanmış geçmiş maç: tüm liglerde <b>${N(e.all.n)}</b>, ${esc(loc(L))} <b>${N(e.league.n)}</b>.
      Tüm liglerde: ${outcomeSentence(e.all)}${weak(e.all)}</p>`;
  }
  function renderSimilar(sim, L) {
    const line = ([label, x]) => { const sb = nearNote(sim, x); return `<li><b>${label}${sb ? '' : ':'}</b>${sb}${sb ? ':' : ''} ${x.n ? outcomeSentence(x) : 'Bu oran aralığında maç yok.'}${x.n ? weak(x) : ''}</li>`; };
    return `${simSelect(sim.method)}
      ${sim.method === 'exact' ? '' : renderExact(sim, L)}
      <p>${simHead(sim, 'maçlarda ne oldu?')}</p>
      <ul class="sum">${simRows(sim, L).map(line).join('')}</ul>
      ${renderHtft(sim, L)}`;
  }
  // odds and Elo together, one result
  function renderCombined(s) {
    const c = s.combined;
    if (!c) return '';
    if (c.reason) return `<p class="muted">${esc(c.reason)}</p>`;
    const lo = Math.round(c.eloLo), hi = Math.round(c.eloHi);
    const elo = lo >= 0 ? `ev sahibi lehine ${N(lo)} ile ${N(hi)} puan arasında`
      : hi <= 0 ? `deplasman takımı lehine ${N(-hi)} ile ${N(-lo)} puan arasında`
        : `ev sahibi lehine en fazla ${N(hi)}, deplasman takımı lehine en fazla ${N(-lo)} puan`;
    const head = c.target ? `Güç farkı ${elo} olan maçlar içinde üç oranı bu maçtakilere en yakın ${N(c.target)} maç (tüm ligler${c.n ? `; oranlar ${ranges(c.range)}` : ''})`
      : c.method === 'exact' ? `Güç farkı ${elo} olan ve oranları birebir aynı (${triple(s.odds)}) olan maçlar (tüm ligler)`
        : `Güç farkı ${elo} olan ve üç oranı da yakın olan maçlar (tüm ligler; ${ranges(c.band)})`;
    const res = c.n ? `${outcomeSentence(c)} Yani ev sahibi bu maçların yaklaşık %${possAcc(Math.round(c.H / c.n * 100))} kazandı.${c.target && c.n < c.target ? ` <span class="tiny">(${N(c.target)} maç istendi, yalnızca ${N(c.n)} maç var.)</span>` : ''}${weak(c)}`
      : 'Bu koşullara uyan geçmiş maç yok.';
    return `<div class="combo"><div class="fhead">Oranlar ve güç puanı birlikte</div>
      <p>${head}: ${res}</p></div>`;
  }
  function htftSentence(n, r) {
    const what = `İY ${r.ht} / MS ${r.ft}`;
    return r.k ? `${N(n)} maçtan ${poss(r.k)} ${what} bitti.` : `${N(n)} maçın hiçbiri ${what} bitmedi.`;
  }
  function renderHtft(sim, L) {
    const block = ([label, x]) => {
      const h = x.htft;
      const meta = `İY/MS bilinen ${N(h.n)} maç${h.skipped ? `; ilk yarı sonucu olmayan ${N(h.skipped)} maç hesaba katılmadı` : ''}`;
      if (!h.n) return `<div class="htft"><div><b>${label}</b> <span class="tiny">(${meta})</span></div><div class="muted">İlk yarı sonucu bilinen maç yok.</div></div>`;
      const top = h.top.map((k) => h.rows.find((r) => r.key === k));
      const rest = h.rows.filter((r) => !h.top.includes(r.key)).sort((a, b) => b.k - a.k || a.order - b.order);
      return `<div class="htft"><div><b>${label}</b> <span class="tiny">(${meta})</span>${h.n < A.MIN_N ? ' <span class="ins">(az maç var, güvenilir sayılmaz)</span>' : ''}</div>
        <ol class="htop">${top.map((r) => `<li><b>${esc(htftSentence(h.n, r))}</b></li>`).join('')}</ol>
        <div class="hrest">${rest.map((r) => esc(htftSentence(h.n, r))).join(' ')}</div></div>`;
    };
    return `<p>Aynı maçlarda ilk yarı / maç sonu (İY/MS) dağılımı <span class="tiny">(1 ev sahibi, 0 beraberlik, 2 deplasman)</span>:</p>
      ${simRows(sim, L).map(block).join('')}
      <div class="tiny">İY/MS oranı verisi yok; bu bölümde kâr/zarar hesaplanmadı, yalnızca geçmişte ne sıklıkla olduğu sayıldı.</div>`;
  }

  function renderSummary(c) {
    const s = c.summary, fx = c.fixture, L = LEAGUES[s.div] || s.div;
    const lines = [];
    const oddsTxt = s.odds ? ` <span class="sep">|</span> Oranlar: ${O(s.odds.H)} - ${O(s.odds.D)} - ${O(s.odds.A)}${s.odds.source !== 'Bet365' ? ` <span class="tiny">(${esc(s.odds.source)})</span>` : ''}` : '';
    lines.push(`<div class="s1">${esc(fx.home)} - ${esc(fx.away)}${oddsTxt}</div>`);
    if (!s.odds) lines.push(`<p class="muted">${esc(s.reason)}</p>`);
    else {
      const f = s.fav, p = pct(s.chance[f]);
      lines.push(`<p>${f === 'D' ? `Bahisçilerin oranlarına göre maçın berabere bitme şansı yaklaşık <b>${p}</b>, en olası sonuç bu.`
        : `Bahisçilerin oranlarına göre ${esc(gen(teamOf(s, f)))} kazanma şansı yaklaşık <b>${p}</b>.`}</p>`);
      const sim = s.similar;
      lines.push(renderSimilar(sim, L));
      lines.push(`        <div class="tiny">${esc(L)} ${s.seasonInfo.label} sezonunda bu maça kadar toplam ${N(s.seasonInfo.n)} maç oynandı${s.seasonInfo.lastDate ? ` (son maç: ${esc(trDate(s.seasonInfo.lastDate))})` : ''}.</div>`);
    }
    if (s.elo && !s.elo.reason) {
      const e = s.elo, lo = Math.round(e.lo), hi = Math.round(e.hi);
      const range = lo >= 0 ? `ev sahibi lehine ${N(lo)} ile ${N(hi)} puan arasında`
        : hi <= 0 ? `deplasman takımı lehine ${N(-hi)} ile ${N(-lo)} puan arasında`
          : `ev sahibi lehine en fazla ${N(hi)}, deplasman takımı lehine en fazla ${N(-lo)} puan olacak kadar yakın`;
      lines.push(`<p>${esc(gen(s.home))} güç puanı ${Math.round(e.home)}, ${esc(gen(s.away))}ki ${Math.round(e.away)}.
        Geçmişte güç farkı ${range} olan maçlarda (tüm ligler): ${e.n ? outcomeSentence(e) + ` Yani ev sahibi bu maçların yaklaşık %${possAcc(Math.round(e.H / e.n * 100))} kazandı.` : 'bu aralıkta maç yok.'}${e.n ? weak(e) : ''}</p>
        ${c.eloComputed ? `<div class="tiny">Güç puanı (Elo) ${esc(trDate(e.snapshot))} tarihli değerdir. 1 Eylül 2026 sonrası güç puanları maç sonuçlarından bu projede hesaplanmıştır, ClubElo'dan alınmamıştır.</div>` : ''}`);
    } else if (s.elo) lines.push(`<p class="muted">${esc(s.elo.reason)}</p>`);
    if (s.odds) lines.push(renderCombined(s));
    if (s.profit) {
      const pr = s.profit, who = pr.outcome === 'H' ? 'ev sahibi' : pr.outcome === 'A' ? 'deplasman takımı' : 'beraberlik';
      const amt = Math.round(Math.abs(pr.per100));
      const res = !isNum(pr.per100) ? 'hesaplanamadı (bu oran aralığında geçmiş maç yok)'
        : amt === 0 ? 'yaklaşık başa baş kalınırdı (1 liradan az fark)'
          : `toplam yaklaşık <b>${N(amt)} lira ${pr.per100 < 0 ? 'kaybedilirdi' : 'kazanılırdı'}</b>`;
      const whoOdd = pr.outcome === 'H' ? 'ev sahibi oranı' : pr.outcome === 'A' ? 'deplasman oranı' : 'beraberlik oranı';
      lines.push(`<p>Bu orandaki 100 maça (${whoOdd} ${O(pr.lo)} ile ${O(pr.hi)} arası, tüm ligler) ${who} için birer lira bahis yapılsaydı ${res}.
        ${isNum(pr.per100) ? `Hesap geçmişteki ${N(pr.n)} maçın sonucuna dayanıyor.` : ''}${pr.n ? weak(pr) : ''} <i>Geçmiş, gelecek için garanti değildir.</i></p>`);
    }
    if (s.ou) {
      const o = s.ou;
      lines.push(`<p>Alt/Üst 2,5 (oranlar Üst ${O(o.O)}, Alt ${O(o.U)}): bahisçilerin oranlarına göre maçta 3 veya daha fazla gol olma şansı yaklaşık <b>${pct(o.pOver)}</b>.
        ${o.season.n ? `Bu sezon ${esc(loc(L))} ${N(o.season.n)} maçın ${possLoc(o.season.over)} 3 veya daha fazla gol oldu.${weak(o.season)}` : ''}</p>`);
    }
    return `<div class="summary">${lines.join('')}</div>`;
  }

  function s1x2(c) {
    const row = (name, m) => (m ? `<tr><td>${name}</td><td>${O(m.odds.H)} / ${O(m.odds.D)} / ${O(m.odds.A)}</td><td>${P(m.margin)}</td><td>${P(m.p.H)} / ${P(m.p.D)} / ${P(m.p.A)}</td></tr>` : '');
    return `<table class="t"><thead><tr><th></th><th>1 / X / 2</th><th>Bahisçi payı</th><th>Oranlara göre şans 1 / X / 2</th></tr></thead>
      <tbody>${row('Bet365', c.m1x2.b365)}${row('En yüksek', c.m1x2.max)}</tbody></table>
      <div class="tiny">Oranlara göre şans: bahisçinin oranlara eklediği pay ayıklanarak hesaplandı; üç sonucun toplamı %100 eder.</div>`;
  }

  function sElo(c) {
    const e = c.elo; if (!e.available) return reason(e.reason);
    const row = (name, d) => `<tr><td>${name}</td><td>${P(d.H)}</td><td>${P(d.D)}</td><td>${P(d.A)}</td><td>${ins(d.n)}</td></tr>`;
    return `<div>Güç puanı (Elo) farkı, ev sahibi eksi deplasman: <b>${e.diff >= 0 ? '+' : '−'}${Math.abs(e.diff).toFixed(0)}</b> → aralık <b>${esc(e.bucketLabel)}</b></div>
      <table class="t"><thead><tr><th></th><th>1</th><th>X</th><th>2</th><th></th></tr></thead>
      <tbody>${row('Aynı lig', e.league)}${row('Tüm ligler', e.all)}</tbody></table>
      <div class="tiny">Bu maçtan önceki maçlardan, maç öncesi güç puanı farkı aynı 50'lik aralıkta olanların gerçek sonuçları sayıldı.</div>`;
  }

  function sGap(c) {
    const g = c.gap; if (!g.available) return reason(g.reason);
    const nm = { H: '1', D: 'X', A: '2' };
    const rows = ['H', 'D', 'A'].map((o) => {
      const x = g.outcomes[o];
      const hist = x.enough
        ? `Geçmişte benzer bir ayrışma (±%${(g.band * 100).toFixed(1).replace('.', ',')}) görülen ${N(x.n)} maçta bahisçi ortalama ${P(x.impliedAvg)} şans verdi, bu sonuç ${P(x.actual)} oranında gerçekleşti; Bet365 oranıyla her maça aynı tutar yatırılsaydı getiri ${R(x.roi)} olurdu.`
        : `<span class="ins">yetersiz veri (n=${N(x.n)})</span>`;
      return `<tr><td>${nm[o]}</td><td>${P(c.m1x2.b365.p[o])}</td><td>${P(c.elo.all[o])}</td><td>${PP(x.gap)}</td></tr><tr class="sub"><td></td><td colspan="3">${hist}</td></tr>`;
    }).join('');
    return `<table class="t"><thead><tr><th></th><th>Bahisçiye göre şans (Bet365)</th><th>Güç puanına göre geçmiş sıklık (tüm ligler)</th><th>Güç puanı geçmişi bahisçiye göre</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="tiny">Güç puanı aralıklarının geçmiş sıklıkları o tarihe kadarki tüm veriden hesaplandığı için bu tablo geçmişi anlatır; bir öngörü değildir.</div>`;
  }

  function sSim(c) {
    const s = c.similar; if (!s.available) return reason(s.reason);
    const row = (name, x) => `<tr><td>${name}${ins(x.n)}</td><td>${P(x.pH)} / ${P(x.pD)} / ${P(x.pA)}</td><td>${R(x.roi.H)} / ${R(x.roi.D)} / ${R(x.roi.A)}</td></tr>`;
    const recent = s.all.recent.length ? `<div class="tiny" style="margin-top:6px">Son benzer maçlar: ${s.all.recent.map((m) => `${esc(m.date)} ${esc(m.div)} ${esc(m.home)}–${esc(m.away)} ${esc(m.score)} (${O(m.odds.H)}/${O(m.odds.D)}/${O(m.odds.A)})`).join(' · ')}</div>` : '';
    return `<table class="t"><thead><tr><th></th><th>Sonuç 1 / X / 2</th><th>Körü körüne oynansaydı ROI 1 / X / 2</th></tr></thead>
      <tbody>${row('Aynı lig', s.league)}${row('Tüm ligler', s.all)}</tbody></table>
      <div class="tiny">Benzer: Bet365 ev ve deplasman oranları ±%${s.oddsBand * 100} içinde${s.eloBand ? `, Elo farkı ±${s.eloBand} içinde` : ''}. ROI: Bet365 oranıyla her maça sabit tutar.${s.note ? ' ' + esc(s.note) : ''}</div>${recent}`;
  }

  function freqRow(name, f, key) { return `<tr><td>${name}${ins(f.n)}</td><td>${P(f[key || 'over'])}</td><td>${P(f.under)}</td></tr>`; }
  function sOU(c, hasOdds) {
    const m = c.ou.market, h = c.ou.history, s = c.ou.similar;
    const row = (name, x) => (x ? `<tr><td>${name}</td><td>${O(x.odds.O)} / ${O(x.odds.U)}</td><td>${P(x.margin)}</td><td>${P(x.p.O)} / ${P(x.p.U)}</td></tr>` : '');
    const sim = s.available && hasOdds
      ? `<table class="t"><thead><tr><th>Benzer Üst oranı (±%${s.band * 100})</th><th>Üst sıklığı</th><th>ROI Üst / Alt</th></tr></thead><tbody>
        <tr><td>Aynı lig${ins(s.league.n)}</td><td>${P(s.league.over)}</td><td>${R(s.league.roiOver)} / ${R(s.league.roiUnder)}</td></tr>
        <tr><td>Tüm ligler${ins(s.all.n)}</td><td>${P(s.all.over)}</td><td>${R(s.all.roiOver)} / ${R(s.all.roiUnder)}</td></tr></tbody></table>` : '';
    return `${hasOdds ? `<table class="t"><thead><tr><th></th><th>Üst / Alt</th><th>Bahisçi payı</th><th>Oranlara göre şans Üst / Alt</th></tr></thead><tbody>${row('Bet365', m.b365)}${row('En yüksek', m.max)}</tbody></table>` : '<div class="muted">Alt/Üst oranı girilmedi; yalnızca geçmiş sıklık gösteriliyor.</div>'}
      <table class="t"><thead><tr><th>Geçmiş sıklık (2,5 gol)</th><th>Üst</th><th>Alt</th></tr></thead><tbody>
      ${freqRow('Lig, bu sezon', h.leagueSeason)}${freqRow('Lig, tüm sezonlar', h.leagueAll)}${freqRow('İki takımın son 10 maçı', h.teamsLast10)}</tbody></table>${sim}`;
  }

  function sGoalLines(c, st) {
    const rows = st.goalLines.map((g) => `<div class="glrow grid3"><input class="gL" inputmode="decimal" value="${g.line ?? ''}" placeholder="çizgi"><input class="gO" inputmode="decimal" value="${g.over ?? ''}" placeholder="Üst oranı"><input class="gU" inputmode="decimal" value="${g.under ?? ''}" placeholder="Alt oranı"></div>`).join('');
    const res = c.goalLines.map((g) => `<div class="gl"><b>${String(g.line).replace('.', ',')} gol</b>: ${mkText(g.market)}
      <table class="t"><thead><tr><th></th><th>Üst</th><th>Alt</th></tr></thead><tbody>${freqRow('Lig, bu sezon', g.leagueSeason)}${freqRow('Lig, tüm sezonlar', g.leagueAll)}${freqRow('İki takımın son 10 maçı', g.teamsLast10)}</tbody></table></div>`).join('');
    return `<div class="tiny">Veri setinde 2,5 dışındaki çizgiler için oran yok; oranı bahisçiden görüp elle girin. Geçmiş sıklık sonuçlardan hesaplanır.</div>
      <div class="grid3 lbls"><span>Çizgi</span><span>Üst oranı</span><span>Alt oranı</span></div>${rows}
      <button class="mini gAdd">+ çizgi ekle</button> <button class="mini cUpd">Güncelle</button>${res}`;
  }
  function mkText(m) {
    if (!m) return '<span class="muted">oran girilmedi</span>';
    if (m.normalized) return `oranlara göre şans Üst ${P(m.pOver)} / Alt ${P(m.pUnder)} (bahisçi payı ${P(m.margin)})`;
    return `${m.pOver != null ? 'Üst ' + P(m.pOver) : 'Alt ' + P(m.pUnder)} <span class="muted">(${esc(m.note)})</span>`;
  }

  function sDC(c) {
    const d = c.doubleChance; if (!d.available) return reason(d.reason);
    return `<div class="tag2">${esc(d.note)}</div><table class="t"><thead><tr><th></th><th>Yaklaşık oran</th><th>Oranlara göre şans</th><th>Benzer maçlarda sıklık (lig / tüm)</th></tr></thead><tbody>
      ${d.rows.map((r) => `<tr><td>${r.key}</td><td>${O(r.approxOdd)}</td><td>${P(r.p)}</td><td>${r.similarLeague ? `${P(r.similarLeague.p)}${ins(r.similarLeague.n)} / ${P(r.similarAll.p)}${ins(r.similarAll.n)}` : '—'}</td></tr>`).join('')}</tbody></table>
      <div class="tiny">Yaklaşık oran = 1 / (1/oran₁ + 1/oran₂), Bet365 1X2 oranlarından türetildi; bahisçinin sunduğu gerçek çifte şans oranı farklı olabilir.</div>`;
  }

  function sAH(c) {
    const a = c.ah; if (!a.available) return reason(a.reason);
    const mrow = (name, m) => (m ? `<tr><td>${name}</td><td>${O(m.odds.H)} / ${O(m.odds.A)}</td><td>${P(m.margin)}</td><td>${P(m.p.H)} / ${P(m.p.A)}</td></tr>` : '');
    const hrow = (name, s) => `<tr><td>${name}${ins(s.n)}</td><td>${P(s.pWin)}</td><td>${P(s.pHalfWin)}</td><td>${P(s.pPush)}</td><td>${P(s.pHalfLoss)}</td><td>${P(s.pLoss)}</td></tr>`;
    return `<div>Çizgi (ev sahibi): <b>${a.line > 0 ? '+' : ''}${a.line}</b></div>
      <table class="t"><thead><tr><th></th><th>Ev / Dep.</th><th>Bahisçi payı</th><th>Oranlara göre şans Ev / Dep.</th></tr></thead><tbody>${mrow('Bet365', a.market.b365)}${mrow('En yüksek', a.market.max)}</tbody></table>
      <table class="t"><thead><tr><th>Aynı çizgide ev sahibi</th><th>Kazanç</th><th>Yarım kaz.</th><th>İade</th><th>Yarım kayıp</th><th>Kayıp</th></tr></thead><tbody>${hrow('Aynı lig', a.league)}${hrow('Tüm ligler', a.all)}</tbody></table>`;
  }

  function sCorners(c, st) {
    const k = c.corners;
    const srow = (name, s) => `<tr><td>${name}${ins(s.n)}</td><td>${isNum(s.avg) ? s.avg.toFixed(2).replace('.', ',') : '—'}</td><td>${s.n ? `${s.min}–${s.max}` : '—'}</td></tr>`;
    const hist = k.combined.n ? (() => {
      const keys = Object.keys(k.combined.hist).map(Number).sort((a, b) => a - b), mx = Math.max(...Object.values(k.combined.hist));
      return `<div class="hist">${keys.map((x) => `<div title="${x} korner: ${k.combined.hist[x]} maç"><i style="height:${Math.round(k.combined.hist[x] / mx * 100)}%"></i><span>${x}</span></div>`).join('')}</div>
        <div class="tiny">İki takımın son maçlarında maç başı toplam korner dağılımı (${N(k.combined.n)} maç${k.combined.oldest ? ', en eskisi ' + esc(k.combined.oldest) : ''}).</div>`;
    })() : '';
    const line = k.line ? `<div class="gl"><b>${String(k.line.line).replace('.', ',')} korner</b>: ${mkText(k.line.market)}
      <table class="t"><thead><tr><th>Geçmiş sıklık</th><th>Üst</th><th>Alt</th></tr></thead><tbody>
      ${freqRow('İki takımın son 10 maçı', k.line.teamsLast10)}${freqRow('Lig, bu sezon', k.line.leagueSeason)}${freqRow('Lig, tüm sezonlar', k.line.leagueAll)}</tbody></table></div>` : '';
    return `${k.available ? '' : reason(k.reason)}
      <table class="t"><thead><tr><th>Maç başı toplam korner</th><th>Ortalama</th><th>Aralık</th></tr></thead><tbody>
      ${srow(esc(c.fixture.home) + ' son 10', k.home)}${srow(esc(c.fixture.away) + ' son 10', k.away)}${srow('İkisi birlikte', k.combined)}${srow('Lig, bu sezon', k.leagueSeason)}${srow('Lig, tüm sezonlar', k.leagueAll)}</tbody></table>
      ${hist}
      <div class="grid3 lbls"><span>Korner çizgisi</span><span>Üst oranı</span><span>Alt oranı</span></div>
      <div class="grid3"><input class="cLine" inputmode="decimal" placeholder="örn. 9.5" value="${st.corner.line ?? ''}"><input class="cOver" inputmode="decimal" placeholder="örn. 1.85" value="${st.corner.over ?? ''}"><input class="cUnder" inputmode="decimal" placeholder="isteğe bağlı" value="${st.corner.under ?? ''}"></div>
      <div class="tiny">Bahisçi payını ayıklamak için iki tarafın oranı gerekir; yalnız Üst oranı girilirse şans doğrudan o orandan hesaplanır.</div>
      <button class="mini cUpd">Güncelle</button>
      ${line}
      <div class="warnline">${esc(k.noRoi)}</div>`;
  }

  function sTeams(c) {
    const one = (t, side) => {
      if (!t.available) return `<div class="tm"><b>${esc(t.team)}</b>: ${esc(t.reason)}</div>`;
      const diff = isNum(t.oddDiffPct) ? `bu maçın oranı ${O(t.currentOdd)}, sezon ortalamasından ${t.oddDiffPct < 0 ? '%' + Math.abs(t.oddDiffPct * 100).toFixed(0) + ' düşük' : '%' + (t.oddDiffPct * 100).toFixed(0) + ' yüksek'}` : (t.currentOdd ? '' : 'bu maç için oran yok');
      return `<div class="tm"><b>${esc(t.team)}</b> · ${t.venue} olarak son ${t.last10.length} maç
        <table class="t small"><thead><tr><th>Tarih</th><th>Rakip</th><th>Skor</th><th></th><th>Oran</th></tr></thead><tbody>
        ${t.last10.map((m) => `<tr><td>${esc(m.date)}</td><td>${esc(m.opp)}</td><td>${esc(m.score)}</td><td class="r${m.res}">${m.res}</td><td>${O(m.odd)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">maç yok</td></tr>'}
        </tbody></table>
        <div class="tiny">Bu sezon ${t.venue} olarak Bet365 ${side === 'H' ? '1' : '2'} oranı ortalaması: ${isNum(t.seasonAvgOdd) ? O(t.seasonAvgOdd) + ` (${t.seasonOddN} maç)` : 'veri yok'}${diff ? ' · ' + diff : ''}. Form: son 3 maç ${t.form3} puan, son 5 maç ${t.form5} puan.</div></div>`;
    };
    return one(c.home, 'H') + one(c.away, 'A') + '<div class="tiny">G = galibiyet, B = beraberlik, M = mağlubiyet (takımın açısından).</div>';
  }

  function sStrat(c) {
    return `<ul class="strat">${c.strategies.filter((s) => !(window.Strategies.STRATEGIES[s.key] || {}).hidden).map((s) => `<li><b>${esc(s.label)}</b>: ${s.bet ? `bahis yapardı → ${esc(window.Strategies.PICK[s.pick])}` : 'bahis yapmazdı'}<div class="tiny">${esc(s.reason)}</div></li>`).join('')}</ul>
      <div class="tiny">Varsayılan parametreler ve Bet365 oranlarıyla. Bu yalnızca kuralın mekanik çıktısıdır; kuralların geçmiş sonuçları Backtest sekmesinde görülebilir.</div>`;
  }

  window.Week = { start, _text: { renderSimilar, renderCombined, renderExact, renderHtft, htftSentence, poss, possAcc, possLoc, gen, loc, trDate, outcomeSentence, renderSummary } };
})();
