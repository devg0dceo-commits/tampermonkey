// ==UserScript==
// @name         DEV/g0d Twitter/X
// @namespace    FREELOADING
// @version      2.0
// @description  DEV/g0d - Twitter/X tools : video downloader (2026 player) + content warning
// @author       DEV/g0d
// @license      MIT
// @match        *://twitter.com/*
// @match        *://x.com/*
// @icon         https://x.com/favicon.ico
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      api.fxtwitter.com
// @connect      video.twimg.com
// @downloadURL  https://raw.githubusercontent.com/devg0dceo-commits/tampermonkey/main/x-twitter.user.js
// @updateURL    https://raw.githubusercontent.com/devg0dceo-commits/tampermonkey/main/x-twitter.user.js
// @connect      *
// @run-at       document-body
// ==/UserScript==

(function () {
  'use strict';
  if (window.self !== window.top) return;

  const TAG = '[DEV/g0d Twitter]';

  const SEL = {
    video:    'video',
    player:   '[role="group"][aria-label="Video"]',
    settings: 'button[aria-label="Settings"]',
    menu:     '[role="menu"]',
    menuitem: '[role="menuitem"]',
  };

  // ── helpers ────────────────────────────────────────────────────────────────
  function playerOf(videoEl) {
    return videoEl.closest(SEL.player)
        || videoEl.closest('[role="group"]:has(video)')
        || videoEl.parentElement?.parentElement
        || null;
  }

  function getTweetId(videoEl) {
    const art = videoEl.closest('article');
    if (art) {
      for (const a of art.querySelectorAll('a[href*="/status/"]')) {
        const href = a.getAttribute('href') || '';
        if (/\/(analytics|quotes|retweets|likes)$/.test(href)) continue;
        const m = href.match(/\/status\/(\d+)/);
        if (m) return m[1];
      }
    }
    const m = location.pathname.match(/\/status\/(\d+)/);
    return m ? m[1] : null;
  }

  function getVideoIndex(videoEl) {
    const art = videoEl.closest('article') || document;
    const all = [...art.querySelectorAll(SEL.video)];
    const i = all.indexOf(videoEl);
    return i < 0 ? 0 : i;
  }

  function getHandle(videoEl) {
    const art = videoEl.closest('article');
    const a = art?.querySelector('a[href^="/"][role="link"]:not([href*="/status/"])');
    const h = a?.getAttribute('href')?.split('/')[1];
    return h || 'x';
  }

  // ดึง mp4 จริงผ่าน fxtwitter — คืน variants ครบ รวมโพสต์ member-only
  function fetchVideoUrl(tweetId, index) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `https://api.fxtwitter.com/i/status/${tweetId}`,
        headers: { 'User-Agent': 'Mozilla/5.0' },
        timeout: 15000,
        onload(res) {
          try {
            if (res.status !== 200) return reject(new Error('fx http ' + res.status));
            const data = JSON.parse(res.responseText);
            if (data.code !== 200) return reject(new Error('fx code ' + data.code));
            const media = data?.tweet?.media?.videos ?? data?.tweet?.media?.all ?? [];
            const vids = media.filter(m => m.type === 'video' || m.type === 'gif');
            if (!vids.length) return reject(new Error('no video in tweet'));
            const item = vids[index] ?? vids[0];
            const mp4 = (item.variants || [])
              .filter(v => v.content_type === 'video/mp4' || /\.mp4(\?|$)/.test(v.url))
              .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
            if (!mp4.length) return reject(new Error('no mp4 variant'));
            resolve({ url: mp4[0].url, all: mp4 });
          } catch (e) { reject(e); }
        },
        onerror(e) { reject(new Error('net ' + (e?.error || e))); },
        ontimeout() { reject(new Error('timeout')); },
      });
    });
  }

  function dl(url, name) {
    GM_download({ url, name, saveAs: false, onerror() { window.open(url, '_blank'); } });
  }

  // ── SVG ────────────────────────────────────────────────────────────────────
  const SVG_DL   = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7,10 12,15 17,10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  const SVG_SPIN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation:dg-tw-spin 1s linear infinite"><circle cx="12" cy="12" r="10"/></svg>';
  const SVG_OK   = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
  const SVG_ERR  = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';

  // ─── 1) VideoDownloader ────────────────────────────────────────────────────
  function initVideoDownloader() {
    GM_addStyle(`
      @keyframes dg-tw-spin { from{transform:rotate(0)} to{transform:rotate(360deg)} }
      .dg-tw-btn{position:fixed;width:30px;height:30px;display:flex;align-items:center;
        justify-content:center;background:rgba(0,0,0,.65);color:#fff;border-radius:50%;
        cursor:pointer;z-index:9999999;backdrop-filter:blur(4px);opacity:.75;
        pointer-events:auto;border:none;outline:none;
        transition:opacity .2s,background .2s,transform .2s;
        box-shadow:0 1px 6px rgba(0,0,0,.5)}
      .dg-tw-btn:hover{opacity:1!important;background:rgba(29,155,240,.92)!important;transform:scale(1.12)}
      .dg-tw-item-icon{display:inline-flex;margin-inline-end:8px;vertical-align:middle;opacity:.85}
      .dg-tw-item.dg-tw-busy{opacity:.6;pointer-events:none}
    `);

    async function runDownload(videoEl) {
      const tweetId = getTweetId(videoEl);
      if (!tweetId) throw new Error('no tweet id');
      const idx = getVideoIndex(videoEl);
      const { url } = await fetchVideoUrl(tweetId, idx);
      dl(url, `${getHandle(videoEl)}_${tweetId}${idx ? '_' + idx : ''}.mp4`);
    }

    // ── A. แทนที่แถว "Download video" ในเมนูเฟือง ────────────────────────────
    function decorateMenu(menu) {
      if (menu.dataset.dgTwDone) return;
      const items = [...menu.querySelectorAll(SEL.menuitem)];
      const native = items.find(it => /^\s*download video\s*$/i.test(it.innerText || ''));

      const row = document.createElement('div');
      row.className = 'dg-tw-item ' + (native?.className ||
        'relative flex cursor-pointer items-center font-medium');
      row.setAttribute('role', 'menuitem');
      row.setAttribute('tabindex', '-1');
      row.innerHTML = `<span class="dg-tw-item-icon">${SVG_DL}</span>` +
                      `<div class="relative min-w-0 flex-1">Download video</div>`;

      row.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const videoEl = document.querySelector('video');
        if (!videoEl || row.classList.contains('dg-tw-busy')) return;
        const label = row.querySelector('div');
        const prev = label.textContent;
        row.classList.add('dg-tw-busy');
        label.textContent = 'Fetching…';
        try {
          await runDownload(videoEl);
          label.textContent = 'Saved';
        } catch (err) {
          console.error(TAG, err);
          label.textContent = 'Failed';
        }
        setTimeout(() => { label.textContent = prev; row.classList.remove('dg-tw-busy'); }, 1600);
      }, true);

      if (native) native.replaceWith(row);
      else menu.appendChild(row);
      menu.dataset.dgTwDone = '1';
    }

    // ── B. ปุ่มลอยมุมซ้ายบนของ player ────────────────────────────────────────
    function createButton(videoEl) {
      const player = playerOf(videoEl);
      if (!player) return;

      const btn = document.createElement('button');
      btn.className = 'dg-tw-btn';
      btn.title = 'Download video (DEV/g0d)';
      btn.innerHTML = SVG_DL;

      const setState = (s) => {
        const m = {
          idle: [SVG_DL,   'rgba(0,0,0,.65)',      '.75'],
          busy: [SVG_SPIN, 'rgba(29,155,240,.92)', '1'],
          ok:   [SVG_OK,   'rgba(76,175,80,.92)',  '1'],
          err:  [SVG_ERR,  'rgba(244,67,54,.92)',  '1'],
        }[s];
        btn.innerHTML = m[0];
        btn.style.background = m[1];
        btn.style.opacity = m[2];
      };

      const place = () => {
        if (!document.body.contains(videoEl)) {
          btn.remove();
          clearInterval(timer);
          window.removeEventListener('scroll', place, true);
          window.removeEventListener('resize', place);
          return;
        }
        const r = player.getBoundingClientRect();
        if (r.width > 40 && r.height > 40) {
          btn.style.display = 'flex';
          btn.style.top  = (r.top + 8) + 'px';
          btn.style.left = (r.left + 8) + 'px';
        } else btn.style.display = 'none';
      };

      document.body.appendChild(btn);
      place();
      const timer = setInterval(place, 200);
      window.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);

      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.dataset.busy) return;
        btn.dataset.busy = '1';
        setState('busy');
        try {
          await runDownload(videoEl);
          setState('ok');
        } catch (err) {
          console.error(TAG, err);
          setState('err');
        }
        setTimeout(() => { delete btn.dataset.busy; setState('idle'); }, 1800);
      });
    }

    const seen = new WeakSet();
    function attach() {
      document.querySelectorAll(SEL.video).forEach(v => {
        if (seen.has(v)) return;
        seen.add(v);
        createButton(v);
      });
      document.querySelectorAll(SEL.menu).forEach(decorateMenu);
    }

    attach();
    setTimeout(attach, 700);
    setTimeout(attach, 2000);

    new MutationObserver((muts) => {
      let hit = false;
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches?.('video, [role="menu"]') || n.querySelector?.('video, [role="menu"]')) {
            hit = true; break;
          }
        }
        if (hit) break;
      }
      if (hit) setTimeout(attach, 60);
    }).observe(document.body, { childList: true, subtree: true });

    // เมนูถูกสร้างใหม่ทุกครั้งที่เปิด -> ล้าง flag กันค้าง
    document.addEventListener('click', (e) => {
      if (e.target.closest?.(SEL.settings)) {
        document.querySelectorAll(SEL.menu).forEach(m => delete m.dataset.dgTwDone);
      }
    }, true);
  }

  // ─── 2) ContentWarning remover ─────────────────────────────────────────────
  function initContentWarningRemover() {
    function sweep() {
      let n = 0;
      document.querySelectorAll('[class*="blur"], [style*="blur"]').forEach(el => {
        if (el.dataset.dgCw) return;
        const cs = getComputedStyle(el);
        if (!/blur\((?:1[5-9]|[2-9]\d|\d{3})px\)/.test(cs.filter)) return;
        el.dataset.dgCw = '1';
        el.style.setProperty('filter', 'none', 'important');
        const sib = el.nextElementSibling;
        if (sib && /show|view|reveal/i.test(sib.textContent || '')) {
          sib.style.setProperty('display', 'none', 'important');
        }
        n++;
      });
      return n;
    }
    sweep();
    setTimeout(sweep, 800);
    new MutationObserver(() => { if (sweep()) console.log(TAG, 'cw swept'); })
      .observe(document.body, { childList: true, subtree: true });
  }

  // ─── UI: แท็บข้าง + popup toggle ───────────────────────────────────────────
  const plugins = [
    { label: 'VideoDownloader', type: 'toggle', key: 'devg0d-tw-video', init: initVideoDownloader,
      name: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b949e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:6px"><path d="M15 10l4.553-2.069A1 1 0 0 1 21 8.82v6.36a1 1 0 0 1-1.447.89L15 14M3 8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>VideoDownloader' },
    { label: 'ContentWarning', type: 'toggle', key: 'devg0d-tw-cw', init: initContentWarningRemover,
      name: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b949e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:6px"><rect x="3" y="3" width="18" height="18" rx="2"/><text x="12" y="15.5" text-anchor="middle" font-size="8" font-weight="bold" fill="#8b949e" stroke="none" font-family="Arial,sans-serif">18+</text></svg>DisableWarning' },
  ];

  const getKey = (k) => localStorage.getItem(k) !== 'false';
  const setKey = (k, v) => localStorage.setItem(k, v ? 'true' : 'false');
  const L = (localStorage.getItem('devg0d-menu-pos') || 'right') === 'left';

  GM_addStyle(`
    #dg-tab {
      position:fixed; top:50%; transform:translateY(-50%);
      ${L ? 'left:0' : 'right:0'}; width:18px; height:48px;
      background:rgba(22,27,34,0.7); border:1px solid rgba(48,54,61,0.5);
      ${L ? 'border-left:none;border-radius:0 6px 6px 0' : 'border-right:none;border-radius:6px 0 0 6px'};
      cursor:pointer; z-index:999999999;
      display:flex; align-items:center; justify-content:center;
      color:rgba(88,166,255,0.7); font-size:13px; user-select:none;
      backdrop-filter:blur(8px); transition:all .15s;
    }
    #dg-tab:hover { background:rgba(28,33,40,0.85); color:#79c0ff; }
    #dg-popup {
      position:fixed; top:50%; transform:translateY(-50%);
      ${L ? 'left:24px' : 'right:24px'};
      background:rgba(13,17,23,0.75); border:1px solid rgba(48,54,61,0.4);
      border-radius:10px; padding:5px; min-width:200px;
      box-shadow:0 8px 32px rgba(0,0,0,.4);
      backdrop-filter:blur(20px); -webkit-backdrop-filter:blur(20px);
      z-index:999999998; display:none; flex-direction:column;
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
    }
    #dg-popup.show { display:flex; }
    .dg-row{display:flex;align-items:center;gap:8px;padding:8px 10px;
      border-radius:6px;cursor:default;transition:background .15s}
    .dg-row:hover{background:rgba(255,255,255,0.05)}
    .dg-row.click{cursor:pointer}
    .dg-row-name{flex:1;font-size:12px;color:rgba(201,209,217,0.9)}
    .dg-sw{position:relative;width:36px;height:20px;flex-shrink:0}
    .dg-sw input{opacity:0;width:0;height:0}
    .dg-sw span{position:absolute;inset:0;background:rgba(33,38,45,0.8);
      border:1px solid rgba(48,54,61,0.6);border-radius:20px;cursor:pointer;transition:.25s}
    .dg-sw span:before{content:'';position:absolute;width:12px;height:12px;left:3px;top:3px;
      background:#6e7681;border-radius:50%;transition:.25s}
    .dg-sw input:checked+span{background:#238636;border-color:#2ea043}
    .dg-sw input:checked+span:before{transform:translateX(16px);background:#fff}
  `);

  function bootUI() {
    if (!document.body) return setTimeout(bootUI, 100);
    if (document.getElementById('dg-tab')) return;

    const tab = document.createElement('div');
    tab.id = 'dg-tab';
    tab.textContent = L ? '›' : '‹';

    const popup = document.createElement('div');
    popup.id = 'dg-popup';
    popup.innerHTML = plugins.map((p, i) =>
      `<div class="dg-row${p.type === 'click' ? ' click' : ''}" data-i="${i}">
         <span class="dg-row-name">${p.name}</span>
         <label class="dg-sw" onclick="event.stopPropagation()">
           <input type="checkbox" data-i="${i}" ${getKey(p.key) ? 'checked' : ''}><span></span>
         </label>
       </div>`
    ).join('');

    document.body.append(tab, popup);

    tab.onclick = (e) => { e.stopPropagation(); popup.classList.toggle('show'); };
    document.addEventListener('click', (e) => {
      if (!popup.contains(e.target) && e.target !== tab) popup.classList.remove('show');
    });

    popup.querySelectorAll('.dg-sw input').forEach(input => {
      const p = plugins[+input.dataset.i];
      if (!p) return;
      input.onchange = (e) => {
        e.stopPropagation();
        setKey(p.key, input.checked);
        alert(`"${p.label}" ${input.checked ? 'enabled' : 'disabled'} — reload to apply.`);
      };
    });

    plugins.forEach(p => {
      if (p.type === 'toggle' && p.init && getKey(p.key)) {
        try { p.init(); } catch (e) { console.error(TAG, e); }
      }
    });
  }

  bootUI();
})();
