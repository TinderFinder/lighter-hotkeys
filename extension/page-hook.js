// Runs in the Lighter page (MAIN world). Counts transactions the Lighter UI sends,
// without reading or changing anything else. Reports counts to content.js.
(() => {
  const report = (n) => { if (n > 0) window.postMessage({ src: 'lh-hook', n }, location.origin); };

  const batchSize = (v) => {
    try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a.length : 1; }
    catch { return 1; }
  };

  const fromBody = (url, body) => {
    if (!/\/api\/v1\/sendTx/i.test(url)) return 0;
    if (!/sendTxBatch/i.test(url)) return 1;
    try {
      const get = (k) => (body instanceof FormData || body instanceof URLSearchParams) ? body.get(k)
        : typeof body === 'string' ? new URLSearchParams(body).get(k) ?? JSON.parse(body)[k] : null;
      return batchSize(get('tx_types'));
    } catch { return 1; }
  };

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    try { report(fromBody(typeof input === 'string' ? input : input?.url || '', init?.body)); } catch {}
    return origFetch.apply(this, arguments);
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) { this.__lhUrl = String(url); return origOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    try { report(fromBody(this.__lhUrl || '', body)); } catch {}
    return origXhrSend.apply(this, arguments);
  };

  const origWsSend = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    try {
      if (typeof data === 'string' && data.includes('jsonapi/sendtx')) {
        const m = JSON.parse(data);
        if (m.type === 'jsonapi/sendtx') report(1);
        else if (m.type === 'jsonapi/sendtxbatch') report(batchSize(m.data?.tx_types));
      }
    } catch {}
    return origWsSend.apply(this, arguments);
  };
})();
