// DEV/g0d - Instagram Addon

(function () {
  'use strict';

  const LOG = '[DEV/g0d]';

  /* ══════════════════════════════════════════════════════════════════════
     SHARED HELPERS
     ══════════════════════════════════════════════════════════════════════ */

  // ── toast ────────────────────────────────────────────────────────────────
  // Instagram gives us no place to report a failure, so 2.3 failed silently.
  let _toastEl = null, _toastTimer = 0;
  function toast(msg, kind) {
    if (!document.body) return;
    if (!_toastEl) {
      _toastEl = document.createElement('div');
      _toastEl.id = 'dg-ig-toast';
      document.body.appendChild(_toastEl);
    }
    _toastEl.textContent = msg;
    _toastEl.dataset.kind = kind || 'ok';
    _toastEl.classList.add('show');
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => _toastEl.classList.remove('show'), 2400);
  }

  // ── download plumbing ────────────────────────────────────────────────────
  function saveBlob(blob, filename) {
    const a = document.createElement('a');
    const objUrl = URL.createObjectURL(blob);
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  }

  function gmBlob(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'blob',
        timeout: 45000,
        onload: r => (r.status >= 200 && r.status < 300 && r.response)
          ? resolve(r.response)
          : reject(new Error('HTTP ' + r.status)),
        onerror: () => reject(new Error('network error')),
        ontimeout: () => reject(new Error('timeout')),
      });
    });
  }

  async function pageBlob(url) {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.blob();
  }

  // fetch() first (CDN usually allows it), then GM_xmlhttpRequest (no CORS),
  // then let the browser deal with it. Never throws, so callers stay simple.
  async function downloadUrl(url, filename) {
    let blob = null;
    try { blob = await pageBlob(url); } catch (_) { /* try GM */ }
    if (!blob) { try { blob = await gmBlob(url); } catch (_) { /* try anchor */ } }
    if (blob && blob.size > 0) { saveBlob(blob, filename); return true; }

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return false;
  }

  function triggerDownload(url, ext) {
    return downloadUrl(url, `ig_${Date.now()}.${ext}`);
  }

  function getAppID() {
    for (const s of document.querySelectorAll('script[type="application/json"]')) {
      const m = s.textContent.match(/"APP_ID":"(\d+)"/i); if (m) return m[1];
    }
    for (const s of document.querySelectorAll('body > script')) {
      const m = s.textContent.match(/"X-IG-App-ID":"(\d+)"/i); if (m) return m[1];
    }
    return '936619743392459';
  }

  // React fiber walk — resolves the real (non-blob) video URL.
  function getVideoRealUrl(video) {
    const fiberKey = Object.keys(video).find(k => k.startsWith('__reactFiber'));
    if (!fiberKey) return null;
    try {
      let fiber = video[fiberKey];
      for (let i = 0; i < 30 && fiber; i++) {
        const props = fiber.memoizedProps || fiber.pendingProps;
        if (props) {
          const impl = props.implementations
            ?? props.children?.[0]?.props?.children?.props?.implementations
            ?? props.children?.props?.children?.props?.implementations;
          if (impl) {
            for (const idx of [1, 0, 2]) {
              const s = impl[idx]?.data;
              const u = s?.hdSrc || s?.sdSrc || s?.hd_src || s?.sd_src;
              if (u) return u;
            }
          }
          if (props.src && !props.src.startsWith('blob:')) return props.src;
          const vd = props.videoData;
          if (vd) { const u = vd.hd_src || vd.sd_src || vd.$1?.hd_src || vd.$1?.sd_src; if (u) return u; }
        }
        fiber = fiber.return;
      }
    } catch (e) { /* ignore */ }

    const propsKey = fiberKey.replace('__reactFiber', '__reactProps');
    let el = video;
    for (let i = 0; i < 8; i++) {
      el = el.parentElement; if (!el) break;
      const p = el[propsKey]; if (!p) continue;
      const impl = p.children?.[0]?.props?.children?.props?.implementations
        ?? p.children?.props?.children?.props?.implementations;
      if (impl) {
        for (const idx of [1, 0, 2]) {
          const s = impl[idx]?.data;
          const u = s?.hdSrc || s?.sdSrc || s?.hd_src || s?.sd_src;
          if (u) return u;
        }
      }
    }
    return null;
  }

  // ── ShieldBypass ─────────────────────────────────────────────────────────
  // Instagram drops a transparent overlay on top of post media, so a click can
  // be swallowed before it ever reaches our buttons. Hit-test by coordinates in
  // the capture phase and re-dispatch onto the control.
  // NOTE: the selector must match every control we render.
  const SHIELD_SELECTOR = [
    '.dg-btn-wrap button',   // feed / post buttons
    '.dg-reel-wrap button',  // reels buttons
    '.igStoryBtn',           // story buttons
    '.dg-profile-btn',       // profile picture button
  ].join(', ');

  ['mousedown', 'mouseup', 'click'].forEach(type => {
    window.addEventListener(type, (e) => {
      if (!e.isTrusted) return;
      const els = document.querySelectorAll(SHIELD_SELECTOR);
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          e.stopPropagation();
          e.preventDefault();
          el.dispatchEvent(new MouseEvent(e.type, {
            bubbles: false, cancelable: true, clientX: e.clientX, clientY: e.clientY,
          }));
          return;
        }
      }
    }, true);
  });

  /* ══════════════════════════════════════════════════════════════════════
     [ADDON-START]
     ══════════════════════════════════════════════════════════════════════ */

  // ─── 1. Story Downloader (เฉพาะ video) ────────────────────────────────────
  function initIgStorySaver() {

    function getStoryUsername() {
      return location.pathname.split('/').filter(s => s.length > 0).at(1);
    }

    // ── PATCH: หา video ของ story แบบแม่นยำ ───────────────────────────
    // กรอง: มองเห็น + แนวตั้ง (h > w) → กัน feed video
    function findStoryVideo() {
      const videos = Array.from(document.querySelectorAll('video'))
        .filter(v => v.offsetWidth > 0 && v.offsetHeight > 0)   // มองเห็น
        .filter(v => v.offsetHeight > v.offsetWidth);           // แนวตั้ง (story)
      if (!videos.length) return null;
      videos.sort((a, b) => (b.offsetWidth * b.offsetHeight) - (a.offsetWidth * a.offsetHeight));
      return videos[0];
    }

    function detectCurrentMedia() {
      const video = findStoryVideo();
      if (!video) return null;
      const url = getVideoRealUrl(video);
      if (url) return { url, ext: 'mp4' };
      return null;
    }

    async function downloadCurrent() {
      const media = await detectCurrentMedia();
      if (!media) { toast('ไม่พบวิดีโอในสตอรี่นี้', 'err'); return; }
      const username = getStoryUsername() || 'unknown';
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `${username}_${ts}.${media.ext}`;
      try {
        const res = await fetch(media.url);
        const blob = await res.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } catch(e) { window.open(media.url, '_blank'); }
    }

    const style = document.createElement('style');
    style.textContent = `
      #igStoryBtnWrap{display:flex;gap:0;align-items:center}
      .igStoryBtn{border:none;background:transparent;color:white;cursor:pointer;z-index:9999;
        width:36px;height:36px;padding:0;display:flex;align-items:center;justify-content:center;transition:opacity .2s}
      .igStoryBtn:hover{opacity:.7}
      .igStoryBtn svg{width:20px;height:20px}
    `;
    document.head.appendChild(style);

    function injectButton() {
      // ไม่มี video → เอาปุ่มออก (กรณีเลื่อนจาก video → รูป)
      if (!findStoryVideo()) {
        document.getElementById('igStoryBtnWrap')?.remove();
        return null;
      }

      const topBar = Array.from(document.querySelectorAll('div.x1xmf6yo'))
        .find(b => b instanceof HTMLElement && b.offsetHeight > 0);
      if (!topBar) return null;

      // ถ้ามีปุ่มอยู่แล้ว + เกาะ topBar ตัวปัจจุบัน → ไม่ทำอะไร
      const existing = document.getElementById('igStoryBtnWrap');
      if (existing && existing.parentElement === topBar) return null;
      // ถ้ามีปุ่มเก่าแต่เกาะ topBar อันเก่า → เอาออก
      if (existing) existing.remove();

      const wrap = document.createElement('div');
      wrap.id = 'igStoryBtnWrap';

      const dlBtn = document.createElement('button');
      dlBtn.className = 'igStoryBtn'; dlBtn.title = 'Download video';
      dlBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;
      dlBtn.addEventListener('click', (e) => { e.stopPropagation(); downloadCurrent(); });

      const openBtn = document.createElement('button');
      openBtn.className = 'igStoryBtn'; openBtn.title = 'Open video URL';
      openBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>`;
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const media = detectCurrentMedia();
        if (media?.url) window.open(media.url, '_blank', 'noopener');
        else toast('ไม่พบวิดีโอในสตอรี่นี้', 'err');
      });

      wrap.append(dlBtn, openBtn);
      topBar.appendChild(wrap);
      return wrap;
    }

    // poll ทุก 400ms — ใช้ได้ทั้ง story ปกติ + highlight
    setInterval(injectButton, 400);

    // MutationObserver เร่งความเร็ว
    let pending = false;
    new MutationObserver(() => {
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; injectButton(); }, 100);
    }).observe(document.body, { childList: true, subtree: true });

    injectButton();
  }

  // ─── 2. Content Downloader (feed posts) ──────────────────────────────────
  function initIgContentDownloader() {

    const DL_SVG   = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;
    const OPEN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>`;

    const style = document.createElement('style');
    style.textContent = `
      .dg-btn-wrap{
        position:absolute;top:12px;right:12px;display:flex;flex-flow:row-reverse;gap:4px;
        z-index:9999;line-height:0;pointer-events:auto;
      }
      .dg-btn-wrap button{
        position:relative;
        width:34px;height:34px;border-radius:50%;
        background:rgba(0,0,0,0.38);border:none;cursor:pointer;
        display:flex;align-items:center;justify-content:center;
        color:#fff;padding:0;pointer-events:auto;
        backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
        box-shadow:0 1px 6px rgba(0,0,0,0.35);
        transition:background .15s, transform .15s, opacity .15s;
      }
      .dg-btn-wrap button:hover{background:rgba(0,0,0,0.62);transform:scale(1.06)}
      .dg-btn-wrap button:active{transform:scale(0.94)}
      .dg-btn-wrap button svg{width:18px;height:18px;pointer-events:none}
    `;
    document.head.appendChild(style);

    // ── resolve the post's media from the live DOM ────────────────────────
    // The post is already on screen, so there is nothing to ask an API for.
    function bestSrcset(img) {
      const ss = img.getAttribute('srcset') || img.getAttribute('data-srcset');
      if (!ss) return null;
      let best = null, bestW = -1;
      ss.split(',').forEach(part => {
        const m = part.trim().match(/^(\S+)\s+(\d+)w$/);
        if (!m) return;
        const w = parseInt(m[2], 10);
        if (w > bestW) { bestW = w; best = m[1]; }
      });
      return best;
    }

    // Carousel slides are laid out side by side inside a clipped viewport, so
    // "inside the article" is not enough — the next slide is inside the article
    // too. Walk up to the outermost clipping ancestor and keep only the slide
    // whose centre really sits in it.
    function outermostClip(el, stopAt) {
      let node = el.parentElement, found = null;
      while (node && node !== stopAt && node !== document.body) {
        const cs = getComputedStyle(node);
        if ((cs.overflow === 'hidden' || cs.overflowX === 'hidden') && node.offsetWidth > 100) found = node;
        node = node.parentElement;
      }
      return found;
    }

    function isOnScreen(el, rect, article) {
      const clip = outermostClip(el, article);
      if (!clip) return true;
      const c = clip.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return cx >= c.left && cx <= c.right && cy >= c.top && cy <= c.bottom;
    }

    // Which slide is the user actually looking at? Ask the renderer instead of
    // guessing: hit-test the element's own centre. The painted slide answers
    // with itself, a hidden slide (translated aside, stacked under the active
    // one, opacity 0) answers with something else. Works for every carousel
    // layout Instagram has shipped, which the rect maths alone does not.
    // Returns true / false / null (could not tell).
    function paintedAt(el, tag) {
      const r = el.getBoundingClientRect();
      const pts = [[0.5, 0.5], [0.28, 0.28], [0.72, 0.72]];
      for (const [fx, fy] of pts) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
        const first = document.elementsFromPoint(x, y).find(e => e.tagName === tag);
        if (first) return first === el;
      }
      return null;
    }

    // Only disambiguate when there is more than one candidate — a single video
    // or a single image is never ambiguous, and skipping the test there keeps
    // the video path (which already worked) from regressing.
    function narrowToOnScreen(list, article, tag) {
      if (list.length < 2) return list;
      const painted = list.filter(el => paintedAt(el, tag) === true);
      if (painted.length) return painted;
      const onScreen = list.filter(el => isOnScreen(el, el.getBoundingClientRect(), article));
      return onScreen.length ? onScreen : list;
    }

    const areaOf = (el) => {
      const r = el.getBoundingClientRect();
      return r.width * r.height;
    };

    function resolvePostMedia(article) {
      if (!article) return null;
      const box = article.getBoundingClientRect();
      const laidOut = box.width > 60 && box.height > 60;

      // 1) video (reel or video post)
      const videos = narrowToOnScreen(
        Array.from(article.querySelectorAll('video')).filter(v => v.offsetWidth > 100 && v.offsetHeight > 100),
        article,
        'VIDEO'
      );
      for (const v of videos) {
        const url = getVideoRealUrl(v) || v.currentSrc || v.src;
        if (url && !url.startsWith('blob:')) return { url, kind: 'video' };
      }

      // 2) the image of the slide that is actually painted (skips avatars)
      const candidates = Array.from(article.querySelectorAll('img[src]'))
        .filter(img => !/^data:/.test(img.src))
        .filter(img => !/\/s150x150\/|profile_pic/.test(img.src))
        .filter(img => {
          const r = img.getBoundingClientRect();
          if (r.width < 140 || r.height < 140) return false;
          if (!laidOut) return true;
          return r.right > box.left + 4 && r.left < box.right - 4 &&
                 r.bottom > box.top + 4 && r.top < box.bottom - 4;
        });

      const imgs = narrowToOnScreen(candidates, article, 'IMG')
        .sort((a, b) => areaOf(b) - areaOf(a));

      if (imgs.length) {
        const img = imgs[0];
        const url = bestSrcset(img) || img.currentSrc || img.src;
        if (url && !url.startsWith('data:')) return { url, kind: 'image' };
      }

      // 3) video poster — better than nothing
      const v = videos[0];
      if (v && v.poster) return { url: v.poster, kind: 'image' };

      return null;
    }

    // The image is usually already painted, but a just-scrolled post can still
    // be decoding — give it a couple of short retries before giving up.
    async function resolvePostMediaAsync(article, tries = 3) {
      for (let i = 0; i < tries; i++) {
        const media = resolvePostMedia(article);
        if (media) return media;
        await new Promise(r => setTimeout(r, 250));
      }
      return null;
    }

    function postFilename(article, kind) {
      const href = article?.querySelector('a[href*="/p/"], a[href*="/reel/"]')?.getAttribute('href') || location.pathname;
      const m = href.match(/\/(?:p|reel)\/([A-Za-z0-9_-]+)/);
      const tag = m ? m[1] : 'post';
      return `ig_${tag}_${Date.now()}.${kind === 'video' ? 'mp4' : 'jpg'}`;
    }

    function injectFeedButtons(article) {
      if (article.getAttribute('data-dg-feed')) return;
      if (article.classList.contains('x1iyjqo2')) return;

      const childEls = Array.from(article.querySelectorAll(':scope > div > div'));
      if (!childEls.length) return;

      const targetIdx = (article.tagName === 'DIV') ? 0 : Math.max(0, childEls.length - 2);
      const insertEl = childEls[targetIdx];
      if (!insertEl) return;

      // only mark once the buttons really went in, otherwise the scan would
      // skip this article forever (2.3 set the flag before the checks)
      article.setAttribute('data-dg-feed', '1');
      insertEl.style.position = 'relative';

      const resourceLayout = childEls.find(el => el.offsetWidth > 100 && el.offsetHeight > 100);
      const isNewPostStyle = resourceLayout
        ? Array.from(resourceLayout.querySelectorAll('a[role="link"][tabindex="0"][href^="/"]'))
            .some(a => !a.getAttribute('href').startsWith('/p/') && !a.getAttribute('href').startsWith('/reels/'))
        : false;

      const wrap = document.createElement('div');
      wrap.className = 'dg-btn-wrap';
      wrap.style.top = isNewPostStyle ? '45px' : '15px';

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.title = 'Download';
      dlBtn.innerHTML = DL_SVG;
      dlBtn.onclick = async (e) => {
        e.preventDefault(); e.stopPropagation();
        if (dlBtn.classList.contains('dg-busy')) return;
        dlBtn.classList.add('dg-busy');
        try {
          const media = await resolvePostMediaAsync(article);
          if (!media) { toast('ไม่พบไฟล์ในโพสต์นี้', 'err'); return; }
          await downloadUrl(media.url, postFilename(article, media.kind));
          toast('ดาวน์โหลดแล้ว', 'ok');
        } catch (err) {
          console.error(LOG, 'feed download error:', err);
          toast('ดาวน์โหลดไม่สำเร็จ', 'err');
        } finally {
          dlBtn.classList.remove('dg-busy');
        }
      };

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.title = 'Open in new tab';
      openBtn.innerHTML = OPEN_SVG;
      // no await before window.open — an async gap makes Chrome block it
      openBtn.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        const media = resolvePostMedia(article);
        if (!media) { toast('ไม่พบไฟล์ในโพสต์นี้', 'err'); return; }
        window.open(media.url, '_blank', 'noopener');
      };

      wrap.append(dlBtn, openBtn);
      insertEl.appendChild(wrap);
    }

    function scanArticles() {
      document.querySelectorAll('article:not([data-dg-feed])').forEach(el => {
        if (el.offsetHeight > 0 && el.offsetWidth > 0) injectFeedButtons(el);
      });
    }

    setInterval(scanArticles, 1000);
    new MutationObserver(scanArticles).observe(document.body, { childList: true, subtree: true });
  }

  // ─── 3. Reels Downloader ──────────────────────────────────────────────────
  function initIgReelsDownloader() {

    const DL_SVG   = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;
    const OPEN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>`;

    // kept as a last resort only — these public endpoints are unreliable
    function fetchMediaByShortcode(shortcode) {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET',
          url: `https://www.instagram.com/graphql/query/?query_hash=2c4c2e343a8f64c625ba02b2aa12c7f8&variables=%7B%22shortcode%22:%22${shortcode}%22%7D`,
          headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 10; Pixel 7 XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.5938.60 Mobile Safari/537.36 Instagram 307.0.0.34.111' },
          onload: res => {
            try {
              const obj = JSON.parse(res.responseText);
              if (obj.status === 'fail') { reject('fail'); return; }
              resolve(obj.data?.shortcode_media ?? obj.data);
            } catch (e) { reject(e); }
          },
          onerror: reject,
        });
      });
    }

    const style = document.createElement('style');
    style.textContent = `
      .dg-reel-wrap{position:absolute;right:40px;top:15px;display:flex;flex-direction:column;gap:4px;z-index:9999;line-height:0}
      .dg-reel-wrap button{
        position:relative;
        width:36px;height:36px;border-radius:50%;
        background:rgba(0,0,0,0.35);border:none;cursor:pointer;
        display:flex;align-items:center;justify-content:center;
        color:white;padding:0;
        transition:background .15s, opacity .15s;
        backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
      }
      .dg-reel-wrap button:hover{background:rgba(0,0,0,0.6)}
      .dg-reel-wrap button svg{width:22px;height:22px;pointer-events:none}
    `;
    document.head.appendChild(style);

    // DOM first (instant, no network), API only if the DOM has nothing
    function resolveReelUrl(container) {
      const video = container.querySelector('video');
      if (!video) return null;
      const url = getVideoRealUrl(video) || video.currentSrc || video.src;
      return (url && !url.startsWith('blob:')) ? url : null;
    }

    function reelShortcode() {
      return location.href.split('?')[0].split('instagram.com/reels/').at(-1).replace(/\//g, '');
    }

    function injectReelButtons(container) {
      if (container.querySelector('.dg-reel-wrap')) return;

      const children = Array.from(container.children);
      children.forEach(child => {
        if (getComputedStyle(child).position === 'static') child.style.position = 'relative';
      });

      const wrap = document.createElement('div');
      wrap.className = 'dg-reel-wrap';

      const dlBtn = document.createElement('button');
      dlBtn.title = 'Download'; dlBtn.innerHTML = DL_SVG;
      dlBtn.onclick = async (e) => {
        e.preventDefault(); e.stopPropagation();
        const direct = resolveReelUrl(container);
        if (direct) {
          dlBtn.classList.add('dg-busy');
          await downloadUrl(direct, `ig_reel_${Date.now()}.mp4`);
          dlBtn.classList.remove('dg-busy');
          toast('ดาวน์โหลดแล้ว', 'ok');
          return;
        }
        const shortcode = reelShortcode();
        if (!shortcode) { toast('ไม่พบวิดีโอ', 'err'); return; }
        try {
          const media = await fetchMediaByShortcode(shortcode).catch(() => null);
          if (media?.video_url) { await downloadUrl(media.video_url, `ig_reel_${Date.now()}.mp4`); return; }
          toast('ไม่พบวิดีโอ', 'err');
        } catch (err) {
          console.error(LOG, 'reel download error:', err);
          toast('ดาวน์โหลดไม่สำเร็จ', 'err');
        }
      };

      const openBtn = document.createElement('button');
      openBtn.title = 'Open in new tab'; openBtn.innerHTML = OPEN_SVG;
      openBtn.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        const direct = resolveReelUrl(container);
        if (direct) window.open(direct, '_blank', 'noopener');
        else toast('ไม่พบวิดีโอ', 'err');
      };

      wrap.append(dlBtn, openBtn);
      if (children[0]) children[0].appendChild(wrap);
      else container.appendChild(wrap);
    }

    function scan() {
      if (!location.pathname.startsWith('/reels/')) return;
      document.querySelectorAll('div[aria-busy][tabindex] > div').forEach(el => {
        if (el.offsetWidth > window.innerWidth * 0.8 &&
            el.offsetHeight > window.innerHeight * 0.8 &&
            el.querySelector('video')) {
          injectReelButtons(el);
        }
      });
    }

    let lastPath = '';
    function checkReelPage() {
      if (location.pathname === lastPath) return;
      lastPath = location.pathname;
      if (location.pathname.startsWith('/reels/')) {
        document.querySelectorAll('.dg-reel-wrap').forEach(el => el.remove());
        let attempts = 0;
        const iv = setInterval(() => {
          scan();
          if (document.querySelector('.dg-reel-wrap') || ++attempts > 20) clearInterval(iv);
        }, 250);
      }
    }

    setInterval(checkReelPage, 500);
  }

  // ─── 4. Profile Downloader ────────────────────────────────────────────────
  function initIgProfileDownloader() {

    const style = document.createElement('style');
    style.textContent = `
      .dg-profile-btn {
        position: absolute; right: 0; top: 0;
        width: 32px; height: 32px;
        background: rgba(0,0,0,0.6); border-radius: 50%;
        cursor: pointer; border: 2px solid rgba(255,255,255,0.8);
        z-index: 9999; display: flex;
        align-items: center; justify-content: center;
        backdrop-filter: blur(4px);
        transition: transform .15s, background .15s;
      }
      .dg-profile-btn:hover { background: rgba(0,0,0,0.85); transform: scale(1.1); }
      .dg-profile-btn svg { width: 16px; height: 16px; color: white; fill: white; pointer-events: none; }
    `;
    document.head.appendChild(style);

    function getProfileUsername() {
      const seg = location.pathname.replace(/(reels|tagged|saved)\/?$/i, '').split('/').filter(Boolean);
      return seg.length ? seg[seg.length - 1] : '';
    }

    // Instagram's "this account has no picture" asset. The marker is in the
    // ig_cache_key, base64 for "anonymous_profile_pic". Saving this instead of
    // the real photo is exactly the bug that shipped in 2.4.
    const PLACEHOLDER_PIC = /anonymous_profile_pic|YW5vbnltb3VzX3Byb2ZpbGVfcGlj/;
    const isPlaceholder = (url) => !url || PLACEHOLDER_PIC.test(url);

    // The avatar lives in the header DOM. Instagram's public API answers a
    // logged-out session with a login HTML page — that is what produced
    // "Unexpected token '<', <!DOCTYPE" — so we never call it any more.
    function findProfilePicUrl(username) {
      // 1) header avatar — always the profile owner, and the only source that
      //    survives a logged-out session. Authoritative, so it goes first.
      const avatar = document.querySelector('header > *[class]:first-child > *[class]:first-child img[alt]')
                  || document.querySelector('header img[alt]');
      const domUrl = avatar ? (avatar.currentSrc || avatar.src) : null;

      // 2) inline JSON, only for a logged-in session that carries the HD url.
      //    The username has to sit right next to the url: a 125 KB script
      //    mentions plenty of usernames, and pairing one of those with some
      //    other object's picture is what returned the placeholder before.
      if (domUrl && !isPlaceholder(domUrl)) {
        for (const s of document.querySelectorAll('script[type="application/json"]')) {
          const t = s.textContent;
          if (!t || t.indexOf('profile_pic_url_hd') === -1) continue;
          const re = /"profile_pic_url_hd":"((?:\\.|[^"\\])*)"/g;
          let m;
          while ((m = re.exec(t))) {
            const near = t.slice(Math.max(0, m.index - 400), m.index + 400);
            if (username && near.indexOf(`"username":"${username}"`) === -1) continue;
            let url = null;
            try { url = JSON.parse('"' + m[1] + '"'); } catch (_) { continue; }
            if (!isPlaceholder(url)) return url;
          }
        }
      }

      return domUrl || null;
    }

    // The original-size picture lives on `user.hd_profile_pic_url_info.url`,
    // which only the profile GraphQL query returns. The REST routes that used
    // to do this are gone: /api/v1/users/web_profile_info/ is a 404 and
    // /api/v1/users/<pk>/info/ answers 403 even with the app's mobile UA.
    // The pk is read out of the page's own Polaris props instead.
    function findProfilePk() {
      const html = document.documentElement.innerHTML;
      let m = html.match(/"id":"(\d{6,})","show_suggested_profiles"/)
           || html.match(/PolarisProfilePostsTabRoot\.react"[\s\S]{0,160}?"props":\{"id":"(\d{6,})"/)
           || html.match(/"profile_id":"(\d{6,})"/);
      return m ? m[1] : null;
    }

    // Tokens Instagram's own GraphQL call carries. They sit in the page HTML.
    function pageTokens() {
      const html = document.documentElement.innerHTML;
      const grab = (re) => (html.match(re) || [])[1] || '';
      const dtsg = grab(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/);
      return {
        dtsg,
        lsd: grab(/"LSD",\[\],\{"token":"([^"]+)"/),
        haste: grab(/"haste_session":"([^"]*)"/),
        rev: grab(/"client_revision":(\d+)/),
        jazoest: dtsg ? '2' + dtsg.split('').reduce((a, c) => a + c.charCodeAt(0), 0) : '',
        csrf: (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || '',
        av: (document.cookie.match(/ds_user_id=([^;]+)/) || [])[1] || '0',
      };
    }

    // doc_id of PolarisProfilePageContentQuery — the query the profile page
    // itself runs. Verified to return the 1080×1080 original.
    const PROFILE_DOC_ID = '40158838120366999';

    async function graphqlProfile(pk) {
      const t = pageTokens();
      if (!t.dtsg || !t.lsd) throw new Error('no dtsg/lsd token');

      const variables = {
        enable_integrity_filters: true,
        id: String(pk),
        __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
        __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
        __relay_internal__pv__PolarisProfileInformTreatmentBannerEnabledrelayprovider: false,
        __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
        __relay_internal__pv__PolarisProfileRingsGradientEnabledrelayprovider: true,
        __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: true,
        __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: true,
      };

      const b = new URLSearchParams();
      b.append('av', t.av);
      b.append('__a', '1');
      b.append('__d', 'www');
      b.append('__user', '0');
      b.append('__req', '1');
      b.append('__s', Math.random().toString(36).slice(2, 10));
      b.append('__hs', t.haste);
      b.append('__rev', t.rev);
      b.append('__spin_r', t.rev);
      b.append('__spin_b', 'trunk');
      b.append('__spin_t', String(Math.floor(Date.now() / 1000)));
      b.append('__comet_req', '0');
      b.append('__ccg', 'EXCELLENT');
      b.append('dpr', '1');
      b.append('fb_api_caller_class', 'RelayModern');
      b.append('fb_api_req_friendly_name', 'PolarisProfilePageContentQuery');
      b.append('server_timestamps', 'true');
      b.append('doc_id', PROFILE_DOC_ID);
      b.append('lsd', t.lsd);
      b.append('fb_dtsg', t.dtsg);
      b.append('jazoest', t.jazoest);
      b.append('__crn', 'comet.igweb.PolarisExploreRoute');
      b.append('variables', JSON.stringify(variables));

      const res = await fetch('/graphql/query', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'X-IG-App-ID': getAppID(),
          'X-CSRFToken': t.csrf,
          'X-Fb-Friendly-Name': 'PolarisProfilePageContentQuery',
          'X-Fb-Lsd': t.lsd,
          'X-Asbd-ID': '359341',
        },
        body: b.toString(),
      });

      let text = await res.text();
      if (text.startsWith('for (;;);')) text = text.slice(9);   // IG's JSON-hijack guard
      if (!text || text[0] !== '{') throw new Error('not json (' + res.status + ')');
      const json = JSON.parse(text);
      if (json.error || json.errors) throw new Error('graphql ' + (json.error || 'errors'));
      return json?.data?.user || null;
    }

    const hdCache = new Map();
    async function fetchHdAvatar(username) {
      if (hdCache.has(username)) return hdCache.get(username);
      let found = null;
      const pk = findProfilePk();
      if (pk) {
        try {
          const user = await graphqlProfile(pk);
          const url = user?.hd_profile_pic_url_info?.url
                   || user?.profile_pic_url_hd
                   || user?.profile_pic_url;
          if (!isPlaceholder(url)) found = url;
        } catch (e) {
          console.info(LOG, 'profile HD graphql failed:', e.message);
        }
      }
      if (!found) console.info(LOG, 'profile HD unavailable, falling back to the 150px header avatar');
      hdCache.set(username, found);
      return found;
    }

    async function downloadProfilePic(username, btn) {
      btn?.classList.add('dg-busy');
      try {
        const hd = await fetchHdAvatar(username);        // original size, via GraphQL
        const url = hd || findProfilePicUrl(username);    // 150×150 fallback
        if (!url) { toast('ไม่พบรูปโปรไฟล์', 'err'); return; }
        await downloadUrl(url, `${username || 'profile'}_${Date.now()}.jpg`);
        toast(
          hd ? 'ดาวน์โหลดรูปโปรไฟล์ (ต้นฉบับ)' : 'ได้สูงสุด 150×150 — IG ไม่ให้รูปต้นฉบับกับเว็บแล้ว',
          hd ? 'ok' : 'warn'
        );
      } catch (err) {
        console.error(LOG, 'profile pic download error:', err);
        toast('ดาวน์โหลดไม่สำเร็จ', 'err');
      } finally {
        btn?.classList.remove('dg-busy');
      }
    }

    function injectProfileButton() {
      if (document.querySelector('.dg-profile-btn')) return;

      const selector = 'header > *[class]:first-child > *[class]:first-child img[alt]';
      const imgDraggable = document.querySelector(`${selector}[draggable]`);
      const imgNonDraggable = document.querySelector(`${selector}:not([draggable])`);

      let container = null;
      if (imgDraggable) {
        container = imgDraggable.parentElement?.parentElement;
      } else if (imgNonDraggable) {
        container = imgNonDraggable.parentElement?.parentElement?.parentElement;
      }

      if (!container) return;

      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';

      const btn = document.createElement('div');
      btn.className = 'dg-profile-btn';
      btn.title = 'Download profile picture';
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;
      btn.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (btn.classList.contains('dg-busy')) return;
        const username = getProfileUsername();
        if (username) downloadProfilePic(username, btn);
      };
      container.appendChild(btn);
    }

    function isProfilePage() {
      return document.querySelector('header > *[class]:first-child img[alt]') !== null &&
        /^(\/)([0-9A-Za-z.\-_]+)\/?(?:tagged|reels|saved)?\/?$/i.test(location.pathname) &&
        !/^(\/explore\/?$|\/stories(\/.*)?$|\/p\/)/.test(location.pathname);
    }

    let lastProfilePath = '';
    let profileObserver = null;

    function checkProfilePage() {
      const path = location.pathname;

      if (!isProfilePage()) {
        document.querySelector('.dg-profile-btn')?.remove();
        return;
      }

      if (!document.querySelector('.dg-profile-btn')) {
        injectProfileButton();
      }

      if (path !== lastProfilePath) {
        lastProfilePath = path;
        profileObserver?.disconnect();
        const header = document.querySelector('header');
        if (header) {
          profileObserver = new MutationObserver(() => {
            if (!document.querySelector('.dg-profile-btn')) {
              injectProfileButton();
            }
          });
          profileObserver.observe(header, { childList: true, subtree: true });
        }
      }
    }

    setInterval(checkProfilePage, 300);
  }

  // ─── 5. Video SeekBar ─────────────────────────────────────────────────────
  function initIgSeekbar() {

    const ShieldBypass = {
      init() {
        ['mousedown', 'mouseup', 'click'].forEach(eventType => {
          window.addEventListener(eventType, this.routeEvent.bind(this), true);
        });
      },
      routeEvent(e) {
        if (!e.isTrusted) return;
        const customControls = document.querySelectorAll('.dg-sb-timeline-container');
        for (const control of customControls) {
          const rect = control.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (e.clientX >= rect.left && e.clientX <= rect.right &&
              e.clientY >= rect.top && e.clientY <= rect.bottom) {
            e.stopPropagation();
            e.preventDefault();
            const clonedEvent = new MouseEvent(e.type, {
              bubbles: false, cancelable: true,
              clientX: e.clientX, clientY: e.clientY
            });
            control.dispatchEvent(clonedEvent);
            return;
          }
        }
      }
    };

    const style = document.createElement('style');
    style.textContent = `
      @keyframes dg-ig-grad {
        0%   { background-position: 0% 50%; }
        50%  { background-position: 100% 50%; }
        100% { background-position: 0% 50%; }
      }
      .dg-sb-controls-wrapper { opacity: 0.94; transition: opacity 0.18s ease; }
      .dg-sb-controls-wrapper:hover { opacity: 1; }
      .dg-sb-control {
        width: 100%;
        background: linear-gradient(180deg, rgba(8,8,10,0), rgba(8,8,10,0.5));
        display: flex; flex-direction: column;
        z-index: 9999999; position: relative;
        pointer-events: all; box-sizing: border-box; padding-top: 0;
      }
      .dg-sb-timeline-container {
        width: 100%; height: 20px; position: relative;
        cursor: pointer; padding: 8px 0 0;
        box-sizing: border-box; z-index: 9999999;
      }
      .dg-sb-timeline {
        width: 100%; height: 3px;
        background: rgba(255,255,255,0.2);
        position: relative; transition: height 0.1s;
      }
      .dg-sb-timeline-container:hover .dg-sb-timeline { height: 5px; }
      .dg-sb-progress {
        height: 100%; width: 0%;
        position: absolute; top: 0; left: 0;
        background: linear-gradient(90deg, #f09433, #e6683c, #dc2743, #cc2366, #bc1888, #9b59b6);
        background-size: 300% 100%;
        animation: dg-ig-grad 2s ease infinite;
      }
      .dg-sb-seek-handle {
        width: 12px; height: 12px; background: #fff;
        border-radius: 50%; position: absolute;
        right: -6px; top: 50%;
        transform: translateY(-50%) scale(0);
        transition: transform 0.1s;
        box-shadow: 0 0 4px rgba(0,0,0,.5);
      }
      .dg-sb-timeline-container:hover .dg-sb-seek-handle { transform: translateY(-50%) scale(1); }
    `;
    document.head.appendChild(style);

    class Seekbar {
      constructor(videoElement) {
        this.video = videoElement;
        this.isDragging = false;
        this.container = this.createContainer();
      }

      createContainer() {
        const control = document.createElement('div');
        control.className = 'dg-sb-control';
        control.appendChild(this.createTimeline());
        return control;
      }

      createTimeline() {
        const timeline = document.createElement('div');
        timeline.className = 'dg-sb-timeline';

        const progress = document.createElement('div');
        progress.className = 'dg-sb-progress';

        const seekHandle = document.createElement('div');
        seekHandle.className = 'dg-sb-seek-handle';

        const tooltip = document.createElement('div');
        tooltip.className = 'dg-sb-tooltip';
        Object.assign(tooltip.style, {
          position: 'absolute', bottom: 'calc(100% + 8px)',
          transform: 'translateX(-50%)', background: 'rgba(8,8,10,0.85)',
          color: '#fff', padding: '3px 7px', borderRadius: '4px',
          fontSize: '12px', fontFamily: 'Arial, sans-serif',
          display: 'none', zIndex: '10000000',
          pointerEvents: 'none', whiteSpace: 'nowrap',
        });

        progress.appendChild(seekHandle);
        timeline.appendChild(progress);

        const container = document.createElement('div');
        container.className = 'dg-sb-timeline-container';
        container.appendChild(timeline);
        container.appendChild(tooltip);

        this.setupTimelineEvents(container, timeline, progress, seekHandle, tooltip);
        return container;
      }

      setupTimelineEvents(container, timeline, progress, seekHandle, tooltip) {
        const fmt = s => `${Math.floor(s/60)}:${Math.floor(s%60).toString().padStart(2,'0')}`;
        const getPos = (e) => {
          const rect = timeline.getBoundingClientRect();
          return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        };
        const showTooltip = (pos) => {
          if (!this.video.duration) return;
          tooltip.style.display = 'block';
          tooltip.style.left = `${pos * 100}%`;
          tooltip.textContent = fmt(this.video.duration * pos);
        };
        const hideTooltip = () => { tooltip.style.display = 'none'; };

        container.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.isDragging = true;
          timeline.style.height = '5px';
          seekHandle.style.transform = 'translateY(-50%) scale(1)';
          const pos = getPos(e);
          progress.style.width = `${pos * 100}%`;
          if (this.video.duration) this.video.currentTime = this.video.duration * pos;
          showTooltip(pos);

          const onMove = (e) => {
            const pos = getPos(e);
            progress.style.width = `${pos * 100}%`;
            if (this.video.duration) this.video.currentTime = this.video.duration * pos;
            showTooltip(pos);
          };
          const onUp = () => {
            this.isDragging = false;
            timeline.style.height = '';
            seekHandle.style.transform = 'translateY(-50%) scale(0)';
            hideTooltip();
            document.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp, true);
          };
          document.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp, true);
        });

        container.addEventListener('mousemove', (e) => { if (!this.isDragging) showTooltip(getPos(e)); });
        container.addEventListener('mouseleave', () => { if (!this.isDragging) hideTooltip(); });

        this.video.addEventListener('timeupdate', () => {
          if (!this.isDragging && this.video.duration) {
            progress.style.width = `${(this.video.currentTime / this.video.duration) * 100}%`;
          }
        });
      }
    }

    const processedVideos = new WeakSet();

    const addSeekbarToVideo = (videoElement) => {
      if (processedVideos.has(videoElement)) return;
      const videoContainer = videoElement.closest('div[class*="x5yr21d"][class*="x1uhb9sk"]');
      if (!videoContainer) return;

      processedVideos.add(videoElement);

      const seekbar = new Seekbar(videoElement);
      const controlsWrapper = document.createElement('div');
      controlsWrapper.className = 'dg-sb-controls-wrapper';
      Object.assign(controlsWrapper.style, {
        width: '100%', position: 'absolute',
        left: '0', right: '0', bottom: '0',
        zIndex: '9999999', pointerEvents: 'none'
      });

      controlsWrapper.appendChild(seekbar.container);
      videoContainer.style.position = 'relative';
      videoContainer.appendChild(controlsWrapper);

      new MutationObserver(() => {
        if (!document.contains(videoElement)) controlsWrapper.remove();
      }).observe(document.body, { childList: true, subtree: true });
    };

    new MutationObserver((mutations) => {
      mutations.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          if (node.nodeName === 'VIDEO') addSeekbarToVideo(node);
          else if (node.querySelectorAll) node.querySelectorAll('video').forEach(addSeekbarToVideo);
        });
      });
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style', 'class'] });

    document.querySelectorAll('video').forEach(addSeekbarToVideo);
    ShieldBypass.init();
  }

  function initIgAllowSave() {
    (function() {
      function allowSave() {
        document.querySelectorAll('img').forEach(img => {
          img.removeAttribute('srcset'); img.removeAttribute('sizes');
          const parent = img.parentElement;
          if (!parent || parent.tagName !== 'DIV') return;
          const next = parent.nextElementSibling;
          if (!next || next.tagName !== 'DIV') return;
          if (next.nextElementSibling?.className) return;
          next.style.display = next.children.length === 0 ? 'none' : '';
        });
      }
      const obs = new MutationObserver(() => { obs.disconnect(); allowSave(); obs.observe(document, { attributes: true, childList: true, subtree: true }); });
      obs.observe(document, { attributes: true, childList: true, subtree: true });
      allowSave();
    })();
  }

  // ─── 6. Anonymous Stories ─────────────────────────────────────────────────
  function initIgAnonymousStories() {
    const win = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
    const originalSend = win.XMLHttpRequest.prototype.send;

    win.XMLHttpRequest.prototype.send = function () {
      const body = arguments[0];
      if (typeof body === 'string' && body.includes('viewSeenAt')) {
        return;
      }
      originalSend.apply(this, arguments);
    };
  }

  /* ══════════════════════════════════════════════════════════════════════
     [ADDON-END]
     ══════════════════════════════════════════════════════════════════════ */

  // ─── Register Plugins ─────────────────────────────────────────────────────
  const icon = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b949e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:6px">${d}</svg>`;

  window.DEVg0d_PLUGINS = [
    {
      name: icon('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>') + 'StorySaver',
      type: 'toggle',
      key: 'devg0d-ig-story',
      init: initIgStorySaver,
    },
    {
      name: icon('<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="#8b949e"/>') + 'ContentDownloader',
      type: 'toggle',
      key: 'devg0d-ig-content',
      init: initIgContentDownloader,
    },
    {
      name: icon('<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>') + 'ReelsDownloader',
      type: 'toggle',
      key: 'devg0d-ig-reels',
      init: initIgReelsDownloader,
    },
    {
      name: icon('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>') + 'ProfileDownloader',
      type: 'toggle',
      key: 'devg0d-ig-profile',
      init: initIgProfileDownloader,
    },
    {
      name: icon('<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>') + 'VideoSeekBar',
      type: 'toggle',
      key: 'devg0d-ig-seekbar',
      init: initIgSeekbar,
    },
    {
      name: icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>') + 'AllowSave',
      type: 'toggle',
      key: 'devg0d-ig-allsave',
      init: initIgAllowSave,
    },
    {
      name: icon('<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>') + 'AnonymousStories',
      type: 'toggle',
      key: 'devg0d-ig-anon-stories',
      init: initIgAnonymousStories,
    },
  ];

  // ─── Addon-owned styles (toast + busy spinner) ────────────────────────────
  (function injectAddonStyles() {
    const style = document.createElement('style');
    style.id = 'dg-ig-addon-style';
    style.textContent = `
/* busy spinner, shared by every control */
    .dg-busy { position:relative !important; }
    .dg-busy > svg { opacity:.15 !important; }
    .dg-busy::after {
      content:'' !important; position:absolute !important;
      width:15px !important; height:15px !important; border-radius:50% !important;
      border:2px solid rgba(255,255,255,.3) !important; border-top-color:#fff !important;
      animation:dg-spin .7s linear infinite !important;
    }
    @keyframes dg-spin { to { transform:rotate(360deg); } }

    /* toast */
    #dg-ig-toast {
      position:fixed !important; left:50% !important; bottom:28px !important;
      transform:translate(-50%,12px) !important;
      background:rgba(13,17,23,.94) !important; color:#e6edf3 !important;
      border:1px solid rgba(48,54,61,.9) !important; border-radius:8px !important;
      padding:8px 14px !important; max-width:70vw !important;
      font:500 12.5px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif !important;
      z-index:2147483647 !important; opacity:0 !important; pointer-events:none !important;
      box-shadow:0 8px 24px rgba(0,0,0,.45) !important;
      backdrop-filter:blur(10px) !important; -webkit-backdrop-filter:blur(10px) !important;
      transition:opacity .18s ease, transform .18s ease !important;
    }
    #dg-ig-toast.show { opacity:1 !important; transform:translate(-50%,0) !important; }
    #dg-ig-toast[data-kind="err"] { border-color:rgba(248,81,73,.65) !important; color:#ffb4ae !important; }
    #dg-ig-toast[data-kind="warn"] { border-color:rgba(210,153,34,.7) !important; color:#f0c674 !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  })();

})();
