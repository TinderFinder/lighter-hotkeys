// Runs in the Lighter page (MAIN world). Counts transactions the Lighter UI sends, and notes which markets got
// an order that fills right away (market or IOC, not reduce-only), so a position it opens counts as a market trade.
// Reads nothing else and changes nothing. Reports to content.js.
(() => {
  const report = (n, market = []) => { if (n > 0) window.postMessage({ src: 'lh-hook', n, market }, location.origin); };
  const parse = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
  // market ids of "fill now" opening orders in a list of tx_info (Type 1 = market, TimeInForce 0 = immediate-or-cancel)
  // (an order with attached SL / TP comes grouped: { GroupingType, Orders: [...] })
  const marketOpens = (infos) => (infos || []).map(parse).flatMap((o) => (Array.isArray(o?.Orders) ? o.Orders : [o]))
    .filter((o) => o && o.MarketIndex !== undefined && !o.ReduceOnly && (o.Type === 1 || o.TimeInForce === 0))
    .map((o) => o.MarketIndex);

  const batchSize = (v) => {
    try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a.length : 1; }
    catch { return 1; }
  };

  const fromBody = (url, body) => {
    if (!/\/api\/v1\/sendTx/i.test(url)) return;
    let get = () => null;
    try {
      get = (k) => (body instanceof FormData || body instanceof URLSearchParams) ? body.get(k)
        : typeof body === 'string' ? new URLSearchParams(body).get(k) ?? parse(body)?.[k] : null;
    } catch {}
    try {
      if (!/sendTxBatch/i.test(url)) return report(1, marketOpens([get('tx_info')]));
      report(batchSize(get('tx_types')), marketOpens(parse(get('tx_infos'))));
    } catch { report(1); }
  };

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    try { fromBody(typeof input === 'string' ? input : input?.url || '', init?.body); } catch {}
    return origFetch.apply(this, arguments);
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) { this.__lhUrl = String(url); return origOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    try { fromBody(this.__lhUrl || '', body); } catch {}
    return origXhrSend.apply(this, arguments);
  };

  const origWsSend = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    try {
      if (typeof data === 'string' && data.includes('jsonapi/sendtx')) {
        const m = JSON.parse(data);
        if (m.type === 'jsonapi/sendtx') report(1, marketOpens([m.data?.tx_info]));
        else if (m.type === 'jsonapi/sendtxbatch') report(batchSize(m.data?.tx_types), marketOpens(parse(m.data?.tx_infos)));
      }
    } catch {}
    return origWsSend.apply(this, arguments);
  };
})();
