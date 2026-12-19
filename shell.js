/* 더그아웃 PWA 쉘: 페이지 코드보다 먼저 실행됨. 저장은 기기 안(localStorage). 계정 저장(window.claude db)은 없음 */
(function () {
  'use strict';
  const UPID = '1M7-XTaEwlrH6pz8TK_rbdeirGNZbaR8m';            // 구글 드라이브 업데이트 목록(manifest.json). app\dugout.py 의 UPID 와 같은 값
  const DL = 'https://drive.usercontent.google.com/download?export=download&confirm=t&id=';
  const ALLOW = /^(index\.html|cards\.json|skills\.json|ovr_w\.json|merged\.json|img\/s\d{1,4}\.jpg)$/;
  const KEYS = ['v26decks', 'v26grow', 'v26sx'];                // 내 정보가 들어 있는 저장 칸
  const SC = new URL('./', location.href).href;
  const MIME = { json: 'application/json', html: 'text/html', jpg: 'image/jpeg' };
  const $ = s => document.querySelector(s);
  const ls = {
    get: k => { try { return localStorage.getItem(k) } catch (e) { return null } },
    set: (k, v) => { try { localStorage.setItem(k, v); return true } catch (e) { return false } },
  };

  // 파일 저장 창구(내보내기 CSV·엑셀): 사이트의 downloads 권한과 같은 모양
  window.claude = {
    use: async n => n !== 'downloads' ? null : {
      save: async ({ filename, data }) => {
        const b = new Blob([/\.csv$/.test(filename) && typeof data === 'string' && data[0] !== '﻿' ? '﻿' + data : data]);
        saveBlob(b, filename);
      },
    },
  };
  function saveBlob(b, name) {
    const u = URL.createObjectURL(b), a = document.createElement('a');
    a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 20000);
  }

  // ---- 합쳐진 카드 번호(옛 번호 → 남은 번호)를 저장된 덱에 반영. 사이트는 계정 저장일 때만 하므로 여기서 대신함 ----
  function remap(R) {
    let s;
    try { s = JSON.parse(ls.get('v26decks') || 'null') } catch (e) { return false }
    if (!s || !Array.isArray(s.decks)) return false;
    let ch = false;
    const has = g => g && (g.trn || []).some(Boolean);
    for (const d of s.decks) {
      for (const a of Object.values(d.slots || {})) if (a && R[a.cid]) { a.cid = R[a.cid]; ch = true }
      const g = d.g; if (!g) continue;
      for (const [o, n] of Object.entries(R)) {
        if (g.cards && g.cards[o]) { if (!has(g.cards[n])) g.cards[n] = g.cards[o]; delete g.cards[o]; ch = true }
        if ((g.own || []).includes(o)) { g.own = [...new Set(g.own.map(x => x === o ? n : x))]; ch = true }
      }
    }
    if (ch) ls.set('v26decks', JSON.stringify(s));
    return ch;
  }
  try { const m = JSON.parse(ls.get('dugoutMerged') || 'null'); if (m) remap(m) } catch (e) { }

  // ---- 서비스 워커 ----
  const swOK = 'serviceWorker' in navigator;
  const meta = () => caches.open('dg-meta');
  async function curVer() { const r = await (await meta()).match(SC + '__cur'); return r ? r.text() : '' }
  async function curFiles() {
    const v = await curVer(); if (!v) return { v: '', files: {} };
    const r = await (await caches.open('data-' + v)).match(SC + 'version.json');
    return { v, files: r ? ((await r.json()).files || {}) : {} };
  }
  const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');

  async function fetchDrive(id, tries = 3, timeout = 60000, nocache = false) {
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(id || '')) throw new Error('업데이트 파일 번호가 올바르지 않습니다');
    let err;
    for (let i = 0; i < tries; i++) {
      try {
        const c = new AbortController(), t = setTimeout(() => c.abort(), timeout);
        try { const r = await fetch(DL + id + (nocache ? '&_=' + Date.now() : ''), { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.arrayBuffer() }
        finally { clearTimeout(t) }
      } catch (e) { err = e; await new Promise(r => setTimeout(r, 2000 * (i + 1))) }
    }
    throw new Error('인터넷에서 받지 못했습니다(' + err.message + '). 잠시 뒤 다시 해 주세요');
  }
  async function manifest() {
    const m = JSON.parse(new TextDecoder().decode(await fetchDrive(UPID, 2, 15000, true)));
    if (typeof m.version !== 'string' || !m.files || !Object.entries(m.files).every(([p, v]) => ALLOW.test(p) && /^[0-9a-f]{64}$/.test(v.sha))) throw new Error('업데이트 목록이 올바르지 않습니다');
    return m;
  }
  // 업데이트 위치 두 곳: ① 이 앱을 올려 둔 곳의 version.json(같은 곳이라 브라우저 제한 없음) ② 구글 드라이브 목록.
  // 시험 결과 크롬은 드라이브 다운로드 주소를 다른 사이트에서 부르면 403(CORS)으로 막혀 ②는 브라우저에서 못 씀(앱 안내 참고)
  async function check() {
    const c = await curFiles(); let best = null, dErr = '';
    try { const m = await (await fetch('version.json?_=' + Date.now(), { cache: 'no-store' })).json(); if (m.version > c.v) best = { m, src: 'host' } } catch (e) { }
    if (!best) { try { const m = await manifest(); if (m.version > c.v) best = { m, src: 'drive' } } catch (e) { dErr = e.message } }
    const m = best ? best.m : null;
    const need = m ? Object.entries(m.files).filter(([p, v]) => !(c.files[p] && c.files[p].sha === v.sha)) : [];
    return { m, src: best && best.src, cur: c.v, available: !!best, mb: Math.round(need.reduce((s, [, v]) => s + (v.size || 0), 0) / 1048576 * 10) / 10 };
  }  // 새 캐시에 다 모아 검사한 뒤에만 '지금 버전' 표시를 바꿈. 실패하면 지금 도감 그대로
  async function apply(m, say, src) {
    const c = await curFiles(), old = c.v ? await caches.open('data-' + c.v) : null, nk = 'data-' + m.version;
    await caches.delete(nk);
    const nc = await caches.open(nk);
    const ents = Object.entries(m.files); let i = 0;
    for (const [p, v] of ents) {
      say('받는 중 ' + (++i) + '/' + ents.length);
      let b = null;
      if (old && c.files[p] && c.files[p].sha === v.sha) { const r = await old.match(SC + p); if (r) b = await r.arrayBuffer() }
      if (!b && p.startsWith('img/')) { try { const r = await fetch(SC + p); if (r.ok) { const t = await r.arrayBuffer(); if (await hex(t) === v.sha) b = t } } catch (e) { } }   // 이 앱에 든 그림이 같으면 그대로
      if (!b && src === 'host') { const r = await fetch(SC + (p === 'index.html' ? 'index.raw.html' : p), { cache: 'no-store' }); if (r.ok) b = await r.arrayBuffer() }
      if (!b) b = await fetchDrive(v.id);
      if (await hex(b) !== v.sha) throw new Error(p + ' 파일이 손상됐거나 아직 덜 받아졌습니다. 잠시 뒤 다시 해 주세요');
      await nc.put(SC + p, new Response(b, { headers: { 'Content-Type': MIME[p.split('.').pop()] || 'application/octet-stream' } }));
    }
    const cj = await (await nc.match(SC + 'cards.json')).json();
    if (!Array.isArray(cj) || !cj.length) throw new Error('도감이 올바르지 않습니다');
    await nc.put(SC + 'version.json', new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/json' } }));
    await (await meta()).put(SC + '__cur', new Response(m.version));
    for (const k of await caches.keys()) if (k.startsWith('data-') && k !== nk) await caches.delete(k);
  }

  // ---- 백업 저장·불러오기 (내 정보 = 덱·성장치·시즌 5성 입력) ----
  function backup() {
    const data = {};
    for (const k of KEYS) { const v = ls.get(k); if (v != null) data[k] = v }
    const d = new Date(), z = n => String(n).padStart(2, '0');
    saveBlob(new Blob([JSON.stringify({ app: 'dugout-pwa', v: 1, t: d.toISOString(), data })], { type: 'application/json' }),
      '더그아웃_내정보_' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '.json');
  }
  function parseBackup(t) {
    let j; try { j = JSON.parse(t.replace(/^﻿/, '')) } catch (e) { throw new Error('백업 파일(json)이 아닙니다') }
    let data = j && j.app === 'dugout-pwa' && j.data && typeof j.data === 'object' ? j.data : null;
    if (!data && j && Array.isArray(j.decks)) data = { v26decks: JSON.stringify({ decks: j.decks, cur: j.cur }) };      // PC 프로그램의 my_deck_state.json
    if (!data) throw new Error('더그아웃 백업 파일이 아닙니다');
    const out = {};
    for (const k of KEYS) if (typeof data[k] === 'string') { try { JSON.parse(data[k]) } catch (e) { throw new Error(k + ' 내용이 올바르지 않습니다') } out[k] = data[k] }
    if (out.v26decks) {
      const s = JSON.parse(out.v26decks);
      if (!Array.isArray(s.decks) || !s.decks.length || !s.decks.every(x => x && typeof x.slots === 'object')) throw new Error('덱 내용이 올바르지 않습니다');
      if (!s.decks.find(x => x.id === s.cur)) { s.cur = s.decks[0].id; out.v26decks = JSON.stringify(s) }
    }
    if (!Object.keys(out).length) throw new Error('불러올 내용이 없습니다');
    return out;
  }
  function restore(out) {
    const prev = {}; for (const k of KEYS) { const v = ls.get(k); if (v != null) prev[k] = v }
    ls.set('dugoutPrev', JSON.stringify({ t: Date.now(), data: prev }));       // 지금 것을 한 번 남김
    for (const k of KEYS) { if (k in out) { if (!ls.set(k, out[k])) throw new Error('기기에 저장하지 못했습니다(저장 공간 부족?)') } else try { localStorage.removeItem(k) } catch (e) { } }
    try { const m = JSON.parse(ls.get('dugoutMerged') || 'null'); if (m) remap(m) } catch (e) { }
  }

  // ---- 앱으로 설치하기 안내 ----
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod|CriOS|EdgiOS|FxiOS|OPiOS/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));      // 아이패드는 UA 가 Mac 으로 보임
  let deferred = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; installUI() });
  window.addEventListener('appinstalled', () => { deferred = null; installUI() });
  const IOS_SVG = '<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true"><rect x="14" y="26" width="36" height="30" rx="5" fill="none" stroke="#c4122f" stroke-width="3"/><path d="M32 6v28M23 15l9-9 9 9" fill="none" stroke="#c4122f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ADD_SVG = '<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true"><rect x="10" y="10" width="44" height="44" rx="9" fill="none" stroke="#1d1b16" stroke-width="3"/><path d="M32 22v20M22 32h20" stroke="#1d1b16" stroke-width="3" stroke-linecap="round"/></svg>';
  function showGuide() {
    if (document.getElementById('dgGuide')) return;
    const p = document.createElement('div'); p.id = 'dgGuide'; p.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px';
    const c = document.createElement('div'); c.style.cssText = 'background:#fffaf0;color:#1d1b16;border-radius:16px;padding:18px;max-width:380px;width:100%;font:14px/1.6 "Gothic A1",sans-serif;display:grid;gap:12px';
    const row = (svg, t) => '<div style="display:flex;gap:12px;align-items:center">' + svg + '<div>' + t + '</div></div>';
    c.innerHTML = '<b style="font-size:16px">홈 화면에 추가하기 (아이폰·아이패드)</b>' +
      row(IOS_SVG, '<b>1.</b> <b>공유 버튼</b>(네모에 위쪽 화살표)을 누릅니다. 사파리·크롬 모두 아이패드는 주소창 오른쪽, 아이폰은 화면 아래나 주소창 옆에 있습니다.') +
      row(ADD_SVG, '<b>2.</b> 목록에서 <b>홈 화면에 추가</b>를 고르고 오른쪽 위 <b>추가</b>를 누릅니다.') +
      '<small style="color:#6b655a">공유 목록에 「홈 화면에 추가」가 안 보이면 사파리로 이 주소를 열어 주세요(앱 안의 브라우저·일부 브라우저는 안 보일 수 있음). 추가한 뒤에는 홈 화면의 아이콘으로 여세요.</small>';
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '닫기'; x.style.cssText = 'min-height:44px;border:1px solid #cfc6b0;border-radius:10px;background:#fff;font:700 14px "Gothic A1",sans-serif;cursor:pointer';
    x.onclick = () => p.remove(); c.append(x); p.append(c); p.onclick = e => { if (e.target === p) p.remove() }; document.body.append(p);
  }
  async function doInstall() {
    if (deferred) { deferred.prompt(); try { await deferred.userChoice } catch (e) { } deferred = null; installUI(); return }
    if (isIOS()) showGuide();
  }
  window.__dgInstall = doInstall;
  const canInstall = () => !standalone() && (!!deferred || isIOS());
  function installUI() {
    document.querySelectorAll('#dgInst,#dgInstFoot').forEach(x => x.remove());
    if (!canInstall() || ls.get('dugoutInstHide') === '1') return;
    const t = isIOS() ? '앱으로 설치하기' : '앱 설치';
    const foot = document.querySelector('.app>aside .foot');
    if (foot && foot.offsetParent) {                    // 왼쪽 메뉴 아래(PC 버튼 자리)
      const b = document.createElement('button'); b.id = 'dgInstFoot'; b.type = 'button'; b.textContent = t;
      b.style.cssText = 'display:block;width:100%;min-height:44px;margin:0 0 12px;border:1px solid #4a453c;border-radius:8px;background:none;color:#f4eee2;font:700 14px "Gothic A1",sans-serif;cursor:pointer';
      b.onclick = doInstall; foot.prepend(b);
    }
    const c = document.createElement('div'); c.id = 'dgInst';                      // 휴대폰·태블릿: 아래 메뉴 위에 뜨는 작은 카드
    c.style.cssText = 'position:fixed;left:8px;right:8px;bottom:calc(124px + env(safe-area-inset-bottom));z-index:58;max-width:360px;display:flex;gap:8px;align-items:center;background:#fffaf0;color:#1d1b16;border:1px solid #cfc6b0;border-radius:12px;padding:8px 10px;font:700 13px "Gothic A1",sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.2)';
    if (matchMedia('(min-width:761px)').matches && foot && foot.offsetParent) { return }
    const l = document.createElement('span'); l.textContent = '홈 화면에 앱으로 설치할 수 있습니다'; l.style.flex = '1';
    const b = document.createElement('button'), n = document.createElement('button');
    b.type = n.type = 'button'; b.textContent = t; n.textContent = '다시 안 보기';
    b.style.cssText = 'min-height:40px;border:0;border-radius:8px;background:#c4122f;color:#fff;font:700 13px "Gothic A1",sans-serif;padding:0 12px;cursor:pointer';
    n.style.cssText = 'min-height:40px;border:0;background:none;color:#6b655a;font:12px "Gothic A1",sans-serif;cursor:pointer';
    b.onclick = doInstall; n.onclick = () => { ls.set('dugoutInstHide', '1'); installUI() };
    c.append(l, b, n); document.body.append(c);
  }
  // ---- 화면 ----
  function ui() {
    const css = document.createElement('style');
    css.textContent = '#dgBtn{position:fixed;bottom:calc(72px + env(safe-area-inset-bottom));right:8px;z-index:60;min-width:44px;min-height:44px;border:1px solid #cfc6b0;border-radius:22px;background:#fffaf0;color:#1d1b16;font:700 13px "Gothic A1",sans-serif;padding:0 14px;box-shadow:0 2px 8px rgba(0,0,0,.18);cursor:pointer}' +
      '#dgPanel{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}' +
      '#dgPanel>div{background:#fffaf0;color:#1d1b16;width:min(440px,100%);border-radius:16px 16px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom));display:grid;gap:10px;font:14px/1.5 "Gothic A1",sans-serif}' +
      '#dgPanel button{min-height:46px;border:1px solid #cfc6b0;border-radius:10px;background:#fff;color:#1d1b16;font:700 14px "Gothic A1",sans-serif;cursor:pointer}' +
      '#dgPanel button.red{background:#c4122f;color:#fff;border-color:#c4122f}#dgPanel button:disabled{opacity:.5}#dgPanel small{color:#6b655a}' +
      '@media(min-width:761px){#dgBtn{bottom:16px}#dgPanel{align-items:center}#dgPanel>div{border-radius:16px}}';
    document.head.append(css);
    const b = document.createElement('button'); b.id = 'dgBtn'; b.type = 'button'; b.textContent = '내 정보'; b.setAttribute('aria-label', '내 정보 백업과 도감 업데이트');
    document.body.append(b);
    b.onclick = open;
    const file = document.createElement('input'); file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true; document.body.append(file);
    let box, st, up;
    const msg = (t, bad) => { st.textContent = t; st.style.color = bad ? '#c4122f' : '#1d1b16' };
    function open() {
      if (document.getElementById('dgPanel')) return;
      const p = document.createElement('div'); p.id = 'dgPanel'; box = document.createElement('div'); p.append(box);
      const h = document.createElement('b'); h.textContent = '내 정보 · 도감'; h.style.fontSize = '16px';
      st = document.createElement('div'); st.setAttribute('role', 'status');
      const B = (t, fn, cls) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = t; if (cls) x.className = cls; x.onclick = fn; return x };
      const n = document.createElement('small'); n.textContent = '덱과 성장치는 이 기기 안에만 저장됩니다. 기기를 바꾸거나 브라우저 데이터를 지우기 전에 백업을 저장해 두세요.';
      up = B('도감 업데이트 확인', doUpdate);
      const ib = canInstall() ? B('앱으로 설치하기', () => { p.remove(); doInstall() }) : null;
      box.append(h, B('내 정보 백업 저장', () => { try { backup(); msg('백업 파일을 저장했습니다. 내려받은 파일을 확인해 주세요') } catch (e) { msg('저장하지 못했습니다: ' + e.message, true) } }),
        B('내 정보 불러오기', () => file.click()), up, ...(ib ? [ib] : []), st, n, B('닫기', () => p.remove()));
      p.onclick = e => { if (e.target === p) p.remove() };
      document.body.append(p);
      showVer();
    }
    async function showVer() { try { const v = await curVer(); if (v) msg('지금 도감: ' + v + '') } catch (e) { } }
    file.onchange = async () => {
      const x = file.files[0]; file.value = ''; if (!x) return;
      try {
        const out = parseBackup(await x.text());
        if (!confirm(x.name + ' 파일로 지금 덱과 성장치를 바꿀까요? 지금 것은 이 기기에 한 번 남겨 둡니다.')) return;
        restore(out); location.reload();
      } catch (e) { alert('불러오지 못했습니다: ' + e.message) }
    };
    async function doUpdate() {
      if (!swOK) { msg('이 브라우저에서는 업데이트를 쓸 수 없습니다', true); return }
      up.disabled = true; msg('확인 중…');
      try {
        const r = await check();
        if (!r.available) { msg('이미 최신 도감입니다(' + r.cur + ')'); up.disabled = false; return }
        if (!confirm('도감 ' + r.m.version + ' (' + r.mb + 'MB)로 업데이트할까요?' + (r.m.note ? '\n' + r.m.note : ''))) { up.disabled = false; msg(''); return }
        await apply(r.m, t => msg(t), r.src); location.reload();
      } catch (e) { msg('업데이트하지 못했습니다: ' + e.message, true); up.disabled = false }
    }
    window.__dgOpen = open;
  }

  async function boot() {
    ui(); installUI();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist() } catch (e) { }       // 브라우저가 알아서 지우지 않게 요청
    // 합쳐진 번호 목록이 바뀌었으면 덱에 반영하고 한 번 새로 엶
    try {
      const t = await (await fetch('merged.json', { cache: 'no-store' })).text();
      if (t && t !== ls.get('dugoutMerged')) { ls.set('dugoutMerged', t); if (remap(JSON.parse(t))) { location.reload(); return } }
    } catch (e) { }
    if (!swOK) return;
    try {
      await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      warm();
    } catch (e) { }
  }
  // 그림을 미리 받아 둠(인터넷 없이도 보이게). 서비스 워커가 받는 대로 보관
  async function warm() {
    try {
      const v = await curVer(); if (!v || ls.get('dugoutWarm') === v) return;
      const r = await caches.open('data-' + v), vj = await (await r.match(SC + 'version.json')).json();
      const imgs = Object.keys(vj.files || {}).filter(p => p.startsWith('img/'));
      let done = 0, fail = 0;
      const tag = document.createElement('div'); tag.style.cssText = 'position:fixed;left:8px;bottom:calc(72px + env(safe-area-inset-bottom));z-index:55;background:#fffaf0;border:1px solid #cfc6b0;border-radius:8px;padding:4px 10px;font:12px "Gothic A1",sans-serif;color:#1d1b16'; document.body.append(tag);
      const q = imgs.slice();
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (q.length) {
          const p = q.shift();
          try { const x = await fetch(SC + p); if (!x.ok) fail++; else await x.arrayBuffer() } catch (e) { fail++ }
          tag.textContent = '그림 저장 중 ' + (++done) + '/' + imgs.length;
        }
      }));
      tag.remove();
      if (!fail) ls.set('dugoutWarm', v);
    } catch (e) { }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();







