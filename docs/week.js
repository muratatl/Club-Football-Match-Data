/* "Bu hafta" tab: upcoming fixtures + manual entry -> analysis cards. Informational only. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const A = window.Analysis, B = window.Backtest;
  const LEAGUES = window.LEAGUES || {};
  const NOTE = 'Geçmiş veriler geleceği garanti etmez. Bahisçi marjı uzun vadede kaybettirir. Bu araç bilgi amaçlıdır.';
  let IX = null, UP = null, started = false, manualSeq = 0;

  // ---------- formatting ----------
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const P = (p) => (isNum(p) ? '%' + (p * 100).toFixed(1).replace('.', ',') : '—');
  const PP = (d) => (isNum(d) ? (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d * 100).toFixed(1).replace('.', ',') + ' puan' : '—');
  const O = (x) => (isNum(x) ? x.toFixed(2) : '—');
  const R = (x) => (isNum(x) ? `<span class="${x > 0 ? 'pos' : x < 0 ? 'neg' : ''}">${x < 0 ? '−' : x > 0 ? '+' : ''}${Math.abs(x * 100).toFixed(1).replace('.', ',')}%</span>` : '—');
  const N = (n) => (n || 0).toLocaleString('tr-TR');
  const ins = (n, min) => (n < (min || A.MIN_N) ? ` <span class="ins">yetersiz veri (n=${N(n)})</span>` : ` <span class="n">n=${N(n)}</span>`);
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
  function initManual() {
    const sel = $('mDiv');
    const divs = Object.keys(LEAGUES);
    sel.innerHTML = divs.map((d) => `<option value="${d}">${lg(d)}</option>`).join('');
    sel.value = 'T1';
    $('mDate').value = (UP && UP.today) || new Date().toISOString().slice(0, 10);
    const fillTeams = () => {
      const d = sel.value, last = IX.ms.length ? IX.ms[IX.ms.length - 1].season : 0, set = new Set();
      for (let i = IX.ms.length - 1; i >= 0; i--) { const m = IX.ms[i]; if (m.season < last - 1) break; if (m.div === d) { set.add(m.home); set.add(m.away); } }
      $('mTeams').innerHTML = [...set].sort((a, b) => a.localeCompare(b, 'tr')).map((t) => `<option value="${esc(t)}">`).join('');
    };
    sel.onchange = fillTeams; fillTeams();
    $('mGo').onclick = () => {
      const home = $('mHome').value.trim(), away = $('mAway').value.trim(), msg = $('mMsg');
      if (!home || !away) { msg.textContent = 'Ev sahibi ve deplasman takımını girin.'; return; }
      if (home === away) { msg.textContent = 'İki takım aynı olamaz.'; return; }
      const known = (t) => IX.byTeam.has(t);
      const warn = [home, away].filter((t) => !known(t));
      const eloOf = (t) => (UP && UP.elo && UP.elo[t]) || null;
      const eh = eloOf(home), ea = eloOf(away);
      const g = (id) => num($(id).value);
      const fx = {
        div: sel.value, date: $('mDate').value, time: $('mTime').value || '', home, away, manual: true,
        odds: { b365: { H: g('mH'), D: g('mD'), A: g('mA'), O: g('mO'), U: g('mU') }, max: { H: g('mxH'), D: g('mxD'), A: g('mxA'), O: null, U: null } },
        ah: g('mAh') !== null ? { line: g('mAh'), b365: { H: g('mAhH'), A: g('mAhA') }, max: { H: null, A: null } } : null,
        elo: { home: eh ? eh[0] : null, away: ea ? ea[0] : null, date: [eh, ea].filter(Boolean).map((x) => x[1]).sort().pop() || null },
      };
      msg.textContent = warn.length ? `Uyarı: ${warn.join(', ')} veri setinde bulunamadı; o takımın geçmişi boş kalacak.` : '';
      const slot = document.createElement('div');
      slot.className = 'fx manual';
      slot.innerHTML = `<div class="dayhead">Elle girilen maç #${++manualSeq}</div><div class="cardslot"></div>`;
      $('manualCards').prepend(slot);
      mountCard(slot.querySelector('.cardslot'), fx);
      slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  }

  // ---------- card ----------
  function mountCard(slot, fx) {
    const st = { corner: { line: null, over: null, under: null }, goalLines: [{ line: 1.5, over: null, under: null }, { line: 3.5, over: null, under: null }] };
    const draw = () => {
      slot.innerHTML = '<div class="muted pad">Hesaplanıyor…</div>';
      setTimeout(() => {
        let c;
        try { c = A.card(IX, fx, { corner: st.corner, goalLines: st.goalLines, eloComputedAfter: UP && UP.elo_computed_after }); }
        catch (e) { slot.innerHTML = `<div class="mcard"><span class="neg">Kart hesaplanamadı: ${esc(e.message)}</span><div class="cardnote">${NOTE}</div></div>`; return; }
        if (c.error) { slot.innerHTML = `<div class="mcard"><span class="neg">${esc(c.error)}</span><div class="cardnote">${NOTE}</div></div>`; return; }
        slot.innerHTML = renderCard(c, st);
        bindInputs(slot, st, draw);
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

  const sec = (title, body, open) => `<details class="sec"${open ? ' open' : ''}><summary>${title}</summary><div class="secb">${body}</div></details>`;
  const reason = (r) => `<div class="muted">${esc(r)}</div>`;

  function renderCard(c, st) {
    const fx = c.fixture;
    const head = `
      <div class="mhead">
        <div class="mleague">${lg(fx.div)} · ${esc(fx.date)} ${esc(fx.time || '')}${fx.manual ? ' · <span class="tag">elle girildi</span>' : ''}</div>
        <div class="mteams">${esc(fx.home)} <span>–</span> ${esc(fx.away)}</div>
        <div class="mmeta">Elo: ${isNum(fx.elo && fx.elo.home) ? fx.elo.home.toFixed(0) : '—'} – ${isNum(fx.elo && fx.elo.away) ? fx.elo.away.toFixed(0) : '—'}
          ${c.elo.available ? `(fark ${c.elo.diff >= 0 ? '+' : '−'}${Math.abs(c.elo.diff).toFixed(0)})` : ''}
          · Form (son 5): ${c.home.available ? c.home.form5 : '—'} – ${c.away.available ? c.away.form5 : '—'}</div>
        ${c.eloComputed ? `<div class="tiny">Elo, ${esc(fx.elo.date)} snapshot'ından alındı. 2026-09-01 sonrası Elo değerleri maç sonuçlarından hesaplanmıştır, ClubElo'dan alınmamıştır.</div>` : ''}
        <div class="tiny">Geçmiş veriler ${esc(c.historyUntil || '—')} tarihine kadar (${N(c.historyN)} maç), bu maçtan önceki maçlarla sınırlı.</div>
      </div>`;
    return `<div class="mcard">${head}
      ${sec('1X2 · oranlar ve marjsız olasılık', s1x2(c), true)}
      ${sec('Elo farkına göre geçmiş sonuç dağılımı', sElo(c))}
      ${sec('Piyasa olasılığı ile Elo sıklığı arasındaki fark', sGap(c))}
      ${sec('Benzer maçlar', sSim(c))}
      ${sec('Alt/Üst 2.5', sOU(c))}
      ${sec('Diğer gol çizgileri (oran elle)', sGoalLines(c, st))}
      ${sec('Çifte şans · yaklaşık', sDC(c))}
      ${sec('Asya handikapı', sAH(c))}
      ${sec('Korner', sCorners(c, st))}
      ${sec('Takım geçmişi', sTeams(c))}
      ${sec('Hazır stratejiler bu maçta ne yapardı?', sStrat(c))}
      <div class="cardnote">${NOTE}</div>
    </div>`;
  }

  function s1x2(c) {
    const row = (name, m) => (m ? `<tr><td>${name}</td><td>${O(m.odds.H)} / ${O(m.odds.D)} / ${O(m.odds.A)}</td><td>${P(m.margin)}</td><td>${P(m.p.H)} / ${P(m.p.D)} / ${P(m.p.A)}</td></tr>`
      : `<tr><td>${name}</td><td colspan="3" class="muted">oran yok</td></tr>`);
    return `<table class="t"><thead><tr><th></th><th>1 / X / 2</th><th>Marj</th><th>Marjsız olasılık 1 / X / 2</th></tr></thead>
      <tbody>${row('Bet365', c.m1x2.b365)}${row('Maksimum', c.m1x2.max)}</tbody></table>
      <div class="tiny">Marjsız olasılık: her oranın tersi, toplamları 1 olacak şekilde ölçeklendi (oransal yöntem).</div>`;
  }

  function sElo(c) {
    const e = c.elo; if (!e.available) return reason(e.reason);
    const row = (name, d) => `<tr><td>${name}</td><td>${P(d.H)}</td><td>${P(d.D)}</td><td>${P(d.A)}</td><td>${ins(d.n)}</td></tr>`;
    return `<div>Elo farkı (ev − deplasman): <b>${e.diff >= 0 ? '+' : '−'}${Math.abs(e.diff).toFixed(0)}</b> → aralık <b>${esc(e.bucketLabel)}</b></div>
      <table class="t"><thead><tr><th></th><th>1</th><th>X</th><th>2</th><th></th></tr></thead>
      <tbody>${row('Aynı lig', e.league)}${row('Tüm ligler', e.all)}</tbody></table>
      <div class="tiny">Bu maçtan önceki tüm maçlarda, maç öncesi Elo farkı aynı ${A.BUCKET || 50} puanlık aralıkta olanların gerçek sonuç sıklığı. Formül değil, sayım.</div>`;
  }

  function sGap(c) {
    const g = c.gap; if (!g.available) return reason(g.reason);
    const nm = { H: '1', D: 'X', A: '2' };
    const rows = ['H', 'D', 'A'].map((o) => {
      const x = g.outcomes[o];
      const hist = x.enough
        ? `Geçmişte benzer fark (±${(g.band * 100).toFixed(1).replace('.', ',')} puan) olan ${N(x.n)} maçta piyasa ortalama ${P(x.impliedAvg)} verdi, sonuç ${P(x.actual)} oranında gerçekleşti (${PP(x.diffVsImplied)}); Bet365 oranıyla sabit tutar ROI ${R(x.roi)}.`
        : `<span class="ins">yetersiz veri (n=${N(x.n)})</span>`;
      return `<tr><td>${nm[o]}</td><td>${P(c.m1x2.b365.p[o])}</td><td>${P(c.elo.all[o])}</td><td>${PP(x.gap)}</td></tr><tr class="sub"><td></td><td colspan="3">${hist}</td></tr>`;
    }).join('');
    return `<table class="t"><thead><tr><th></th><th>Piyasa (Bet365, marjsız)</th><th>Elo sıklığı (tüm ligler)</th><th>Fark</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="tiny">Fark = Elo aralığı sıklığı − piyasa olasılığı. Geçmiş karşılaştırmada Elo aralığı sıklıkları o tarihe kadarki tüm veriden hesaplandığı için bu tablo betimleyicidir; bir öngörü değildir.</div>`;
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
  function sOU(c) {
    const m = c.ou.market, h = c.ou.history, s = c.ou.similar;
    const row = (name, x) => (x ? `<tr><td>${name}</td><td>${O(x.odds.O)} / ${O(x.odds.U)}</td><td>${P(x.margin)}</td><td>${P(x.p.O)} / ${P(x.p.U)}</td></tr>` : `<tr><td>${name}</td><td colspan="3" class="muted">oran yok</td></tr>`);
    const sim = s.available
      ? `<table class="t"><thead><tr><th>Benzer Üst oranı (±%${s.band * 100})</th><th>Üst sıklığı</th><th>ROI Üst / Alt</th></tr></thead><tbody>
        <tr><td>Aynı lig${ins(s.league.n)}</td><td>${P(s.league.over)}</td><td>${R(s.league.roiOver)} / ${R(s.league.roiUnder)}</td></tr>
        <tr><td>Tüm ligler${ins(s.all.n)}</td><td>${P(s.all.over)}</td><td>${R(s.all.roiOver)} / ${R(s.all.roiUnder)}</td></tr></tbody></table>` : reason(s.reason);
    return `<table class="t"><thead><tr><th></th><th>Üst / Alt</th><th>Marj</th><th>Marjsız Üst / Alt</th></tr></thead><tbody>${row('Bet365', m.b365)}${row('Maksimum', m.max)}</tbody></table>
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
    if (m.normalized) return `marjsız olasılık Üst ${P(m.pOver)} / Alt ${P(m.pUnder)} (marj ${P(m.margin)})`;
    return `${m.pOver != null ? 'Üst ' + P(m.pOver) : 'Alt ' + P(m.pUnder)} <span class="muted">(${esc(m.note)})</span>`;
  }

  function sDC(c) {
    const d = c.doubleChance; if (!d.available) return reason(d.reason);
    return `<div class="tag2">${esc(d.note)}</div><table class="t"><thead><tr><th></th><th>Yaklaşık oran</th><th>Marjsız olasılık</th><th>Benzer maçlarda sıklık (lig / tüm)</th></tr></thead><tbody>
      ${d.rows.map((r) => `<tr><td>${r.key}</td><td>${O(r.approxOdd)}</td><td>${P(r.p)}</td><td>${r.similarLeague ? `${P(r.similarLeague.p)}${ins(r.similarLeague.n)} / ${P(r.similarAll.p)}${ins(r.similarAll.n)}` : '—'}</td></tr>`).join('')}</tbody></table>
      <div class="tiny">Yaklaşık oran = 1 / (1/oran₁ + 1/oran₂), Bet365 1X2 oranlarından türetildi; bahisçinin sunduğu gerçek çifte şans oranı farklı olabilir.</div>`;
  }

  function sAH(c) {
    const a = c.ah; if (!a.available) return reason(a.reason);
    const mrow = (name, m) => (m ? `<tr><td>${name}</td><td>${O(m.odds.H)} / ${O(m.odds.A)}</td><td>${P(m.margin)}</td><td>${P(m.p.H)} / ${P(m.p.A)}</td></tr>` : `<tr><td>${name}</td><td colspan="3" class="muted">oran yok</td></tr>`);
    const hrow = (name, s) => `<tr><td>${name}${ins(s.n)}</td><td>${P(s.pWin)}</td><td>${P(s.pHalfWin)}</td><td>${P(s.pPush)}</td><td>${P(s.pHalfLoss)}</td><td>${P(s.pLoss)}</td></tr>`;
    return `<div>Çizgi (ev sahibi): <b>${a.line > 0 ? '+' : ''}${a.line}</b></div>
      <table class="t"><thead><tr><th></th><th>Ev / Dep.</th><th>Marj</th><th>Marjsız Ev / Dep.</th></tr></thead><tbody>${mrow('Bet365', a.market.b365)}${mrow('Maksimum', a.market.max)}</tbody></table>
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
      <div class="tiny">Marjı çıkarmak için iki tarafın oranı gerekir; yalnız Üst oranı girilirse ham olasılık gösterilir.</div>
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
    return `<ul class="strat">${c.strategies.map((s) => `<li><b>${esc(s.label)}</b>: ${s.bet ? `bahis yapardı → ${esc(window.Strategies.PICK[s.pick])}` : 'bahis yapmazdı'}<div class="tiny">${esc(s.reason)}</div></li>`).join('')}</ul>
      <div class="tiny">Varsayılan parametreler ve Bet365 oranlarıyla. Bu yalnızca kuralın mekanik çıktısıdır; kuralların geçmiş sonuçları Backtest sekmesinde görülebilir.</div>`;
  }

  window.Week = { start };
})();
