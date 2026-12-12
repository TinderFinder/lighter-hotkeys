// Isolated world on the Lighter page: injects the overlay iframe, relays hotkeys,
// UI transaction counts and the current market to it through chrome.runtime
// (the page itself cannot send runtime messages, so it cannot fake a hotkey).
(() => {
  if (window.top !== window || document.getElementById('lh-root')) return;

  // One shape: height follows width. The overlay content is sized in rem = 4.65 % of the width,
  // so making the window bigger or smaller zooms everything without moving anything around.
  const BAR = 26, MIN_W = 170, DEF_W = 280;
  let RATIO = 2.3; // updated by the overlay to its real content height (see overlay.js)
  const heightFor = (w) => Math.round(BAR + w * RATIO);
  const root = document.createElement('div');
  root.id = 'lh-root';
  root.style.cssText = 'position:fixed;left:calc(100vw - 296px);top:70px;width:280px;height:687px;z-index:2147483647;display:flex;flex-direction:column;box-shadow:0 6px 24px rgba(0,0,0,.5);border-radius:10px;overflow:hidden;border:1px solid #2b3038;';
  const bar = document.createElement('div');
  bar.style.cssText = 'flex:none;height:26px;cursor:move;background:#111318;color:#8a8f98;font:11px system-ui;padding:0 4px 0 8px;user-select:none;touch-action:none;display:flex;align-items:center;';
  bar.append('⠿ Lighter Hotkeys');
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '✕';
  closeBtn.title = 'Fermer (les touches et le compteur restent actifs, rouvrir avec « LH » à droite)';
  closeBtn.setAttribute('aria-label', 'Fermer l\'overlay');
  closeBtn.style.cssText = 'margin-left:auto;width:22px;height:22px;display:grid;place-items:center;background:none;border:0;border-radius:5px;color:#c9ccd1;font:15px/1 system-ui;cursor:pointer;';
  closeBtn.onmouseenter = () => { closeBtn.style.background = '#ff4d4f'; closeBtn.style.color = '#fff'; };
  closeBtn.onmouseleave = () => { closeBtn.style.background = 'none'; closeBtn.style.color = '#c9ccd1'; };
  bar.append(closeBtn);

  // resize grip, bottom-right corner, above the iframe
  const grip = document.createElement('div');
  grip.title = 'Agrandir / réduire';
  grip.style.cssText = 'position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;touch-action:none;z-index:1;background:linear-gradient(135deg,transparent 50%,#4d8dff 50%,#4d8dff 60%,transparent 60%,transparent 70%,#4d8dff 70%,#4d8dff 80%,transparent 80%);';

  // small pill shown while the overlay is hidden, to reopen it
  const pill = document.createElement('button');
  pill.textContent = 'LH';
  pill.title = 'Rouvrir Lighter Hotkeys';
  pill.setAttribute('aria-label', 'Rouvrir l\'overlay Lighter Hotkeys');
  pill.style.cssText = 'position:fixed;top:70px;right:0;z-index:2147483647;display:none;background:#2b6cff;color:#fff;border:0;border-radius:6px 0 0 6px;padding:6px 7px;font:700 11px system-ui;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4);';
  document.documentElement.append(pill);

  const setHidden = (hidden) => {
    root.style.display = hidden ? 'none' : 'flex';
    pill.style.display = hidden ? 'block' : 'none';
    chrome.storage.local.set({ overlayHidden: hidden });
  };
  closeBtn.addEventListener('pointerdown', (e) => e.stopPropagation()); // not a drag
  closeBtn.addEventListener('click', () => setHidden(true));
  pill.addEventListener('click', () => setHidden(false));
  chrome.storage.local.get('overlayHidden').then((v) => { if (v.overlayHidden) setHidden(true); });
  const frame = document.createElement('iframe');
  frame.src = chrome.runtime.getURL('overlay.html');
  frame.style.cssText = 'display:block;flex:1;width:100%;min-height:0;border:0;background:#16181d;';
  frame.allow = '';
  root.append(bar, frame, grip);
  document.documentElement.append(root);

  // keep the box on screen, remember it
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function place({ left, top, width }) {
    const maxW = Math.max(MIN_W, Math.min(innerWidth, (innerHeight - BAR) / RATIO));
    width = Math.round(clamp(width || DEF_W, MIN_W, maxW));
    const height = heightFor(width);
    root.style.width = width + 'px'; root.style.height = height + 'px';
    root.style.left = clamp(left, 0, innerWidth - width) + 'px';
    root.style.top = clamp(top, 0, innerHeight - 26) + 'px';
  }
  const box = () => { const r = root.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  chrome.storage.local.get('overlayBox').then((v) => place(v.overlayBox || box()));
  addEventListener('resize', () => place(box()));
  addEventListener('message', (e) => {
    const r = e.source === frame.contentWindow && e.data?.lhRatio;
    if (typeof r === 'number' && r > 0.5 && r < 6) { RATIO = r; place(box()); }
  });

  // Drag / resize with pointer capture: the element keeps every move event even when the
  // mouse goes fast over the chart iframe, so the window never "lets go".
  function track(handle, onMove) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target === closeBtn) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const start = { x: e.clientX, y: e.clientY, ...box() };
      frame.style.pointerEvents = 'none';
      const move = (m) => onMove(start, m.clientX - start.x, m.clientY - start.y);
      const end = () => {
        frame.style.pointerEvents = '';
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        chrome.storage.local.set({ overlayBox: box() });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }
  track(bar, (s, dx, dy) => place({ ...s, left: s.left + dx, top: s.top + dy }));
  // follow whichever way the mouse moved most (right or down), keeping the shape
  track(grip, (s, dx, dy) => place({ ...s, width: s.width + (Math.abs(dx) >= Math.abs(dy / RATIO) ? dx : dy / RATIO) }));

  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});

  // hotkeys
  const DEF_KEYS = { long: 'l', short: 's', close: 'c', history: 'tab' };
  let keys = DEF_KEYS;
  chrome.storage.local.get('keys').then((v) => { if (v.keys) keys = { ...DEF_KEYS, ...v.keys }; });
  chrome.storage.onChanged.addListener((c) => { if (c.keys) keys = { ...DEF_KEYS, ...c.keys.newValue }; });

  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const onKey = (e) => {
    const doc = e.target?.ownerDocument || document;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(doc.activeElement)) return;
    const k = e.key.toLowerCase();
    const action = Object.keys(keys).find((a) => keys[a] === k);
    if (!action) return;
    e.preventDefault(); e.stopPropagation();
    send({ to: 'lh-overlay', type: 'key', action });
  };
  // releasing the history key (hold mode)
  const onKeyUp = (e) => { if (e.key.toLowerCase() === keys.history) send({ to: 'lh-overlay', type: 'key', action: 'history', up: true }); };
  // The Lighter chart (TradingView) lives in a same-origin iframe: once you click it, keys go there,
  // not to this page. Listen inside every same-origin frame too; re-checked because the chart is rebuilt
  // when you change market.
  // someone is here: remembered so a forgotten session can be ended after 30 min idle (see overlay.js)
  let lastPing = 0;
  const onActivity = () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastPing < 20000) return;
    lastPing = Date.now();
    try { chrome.storage.local.set({ lastActive: lastPing }); } catch { /* extension reloaded */ }
  };
  const hooked = new WeakSet();
  const hook = (doc) => {
    if (!doc || hooked.has(doc)) return;
    hooked.add(doc);
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('keyup', onKeyUp, true);
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) doc.addEventListener(ev, onActivity, { capture: true, passive: true });
  };
  const hookFrames = (doc) => {
    hook(doc);
    for (const f of doc.querySelectorAll('iframe')) {
      if (f === frame) continue; // our overlay handles its own keys
      try { if (f.contentDocument) hookFrames(f.contentDocument); } catch { /* cross-origin frame: not ours to read */ }
    }
  };
  hookFrames(document);
  setInterval(() => hookFrames(document), 1000);

  // transactions sent by the Lighter UI (from page-hook.js)
  addEventListener('message', (e) => {
    if (e.source === window && e.data?.src === 'lh-hook') send({ to: 'lh-overlay', type: 'uiTx', n: e.data.n });
  });

  // market from the URL (/trade/ETH); SPA navigation, checked locally, no network
  let market = '';
  const checkMarket = () => {
    const m = location.pathname.match(/\/trade\/([^/?#]+)/i);
    const sym = m ? decodeURIComponent(m[1]).toUpperCase() : '';
    if (sym !== market) { market = sym; send({ to: 'lh-overlay', type: 'market', symbol: sym }); }
  };
  setInterval(checkMarket, 500);
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'hello') { market = ''; checkMarket(); }
    // after an update the extension reloads itself; this script survives a moment, long enough to refresh the page
    if (msg?.type === 'reloadPage') setTimeout(() => location.reload(), 1200);
  });
})();
