// Lighter network + signing. Every REST call and WS open goes through onRequest()
// so the action counter sees it. No polling: data arrives over the WebSocket.
export const NETWORKS = {
  mainnet: { rest: 'https://mainnet.zklighter.elliot.ai', ws: 'wss://mainnet.zklighter.elliot.ai/stream', chainId: 304 },
  testnet: { rest: 'https://api.testnet.lighter.xyz', ws: 'wss://api.testnet.lighter.xyz/stream', chainId: 300 },
};

const ORDER = { LIMIT: 0, MARKET: 1, STOP_LOSS: 2 };
const TIF_IOC = 0;
const OTO = 1;

let signerReady;
export function loadSigner() {
  signerReady ??= (async () => {
    const go = new Go(); // from signer/wasm_exec.js
    const { instance } = await WebAssembly.instantiateStreaming(fetch('signer/lighter-signer.wasm'), go.importObject);
    go.run(instance);
  })();
  return signerReady;
}

const check = (r) => { if (r?.error) throw new Error(r.error); return r; };

export function createLighter({ network, privateKey, apiKeyIndex, accountIndex, onRequest, onTick, onStats, onAccount, onStatus }) {
  const net = NETWORKS[network];
  let nonce = null, ws = null, closed = false, retry = 0, pingTimer = null;
  let marketId = null;
  const markets = new Map();

  const rest = async (path, init) => {
    onRequest(1);
    const r = await fetch(net.rest + path, init);
    if (r.status === 429 || r.status === 405) throw new Error('limite Lighter atteinte (HTTP ' + r.status + '), attendre');
    const j = await r.json();
    if (j.code && j.code !== 200) throw new Error(`code ${j.code} ${j.message || ''}`.trim());
    return j;
  };

  async function init() {
    await loadSigner();
    check(globalThis.CreateClient('', privateKey, net.chainId, apiKeyIndex, accountIndex));
    const [details, n, keys] = await Promise.all([
      rest('/api/v1/orderBookDetails?filter=perp'),
      rest(`/api/v1/nextNonce?account_index=${accountIndex}&api_key_index=${apiKeyIndex}`),
      rest(`/api/v1/apikeys?account_index=${accountIndex}&api_key_index=${apiKeyIndex}`),
    ]);
    // Check the pasted private key is the one Lighter has for this index (else every tx fails with 21120)
    const mine = check(globalThis.GetApiKeyPublic(apiKeyIndex, accountIndex)).publicKey.toLowerCase();
    const reg = (keys.api_keys || []).find((k) => k.api_key_index === apiKeyIndex);
    const short = (s) => '0x' + s.replace(/^0x/i, '').slice(0, 4) + '…' + s.slice(-4);
    if (!reg) throw new Error(`aucune clé API à l'index ${apiKeyIndex} sur le compte ${accountIndex}`);
    if (reg.public_key.replace(/^0x/i, '').toLowerCase() !== mine) {
      throw new Error(`la clé privée ne correspond pas à la clé n°${apiKeyIndex} (Lighter : ${short(reg.public_key)}, ta clé : ${short(mine)})`);
    }
    for (const m of details.order_book_details || []) markets.set(m.symbol.toUpperCase(), m);
    nonce = n.nonce;
    connect();
  }

  function authToken() { return check(globalThis.CreateAuthToken(0, apiKeyIndex, accountIndex)).authToken; }

  function subscribe(channel, auth) { ws?.readyState === 1 && ws.send(JSON.stringify(auth ? { type: 'subscribe', channel, auth } : { type: 'subscribe', channel })); }

  function connect() {
    if (closed) return;
    onRequest(1); // opening /stream counts as a request
    ws = new WebSocket(net.ws);
    ws.onopen = () => {
      retry = 0; onStatus('connecté');
      const auth = authToken();
      subscribe(`user_stats/${accountIndex}`, auth);
      subscribe(`account_all/${accountIndex}`, auth);
      if (marketId !== null) subscribe(`ticker/${marketId}`);
      pingTimer = setInterval(() => ws.readyState === 1 && ws.send('{"type":"ping"}'), 60000);
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const t = m.type || '';
      if (t.endsWith('/ticker') && m.ticker) {
        onTick({ marketId: Number(m.channel?.split(':')[1]), bid: +m.ticker.b?.price, ask: +m.ticker.a?.price, at: Date.now(), serverAt: m.timestamp });
      } else if (t.endsWith('/user_stats') && m.stats) {
        onStats({ available: +(m.stats.cross_stats?.available_balance ?? m.stats.available_balance), collateral: +(m.stats.cross_stats?.collateral ?? m.stats.collateral) });
      } else if (t.endsWith('/account_all') && m.positions) {
        onAccount(m.positions);
      } else if (m.error || t === 'error') {
        onStatus('erreur WS : ' + (m.error?.message || m.message || ''));
      }
    };
    ws.onclose = () => {
      clearInterval(pingTimer); onTick(null);
      if (closed) return;
      onStatus('déconnecté, reconnexion…');
      setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
    };
  }

  function setMarket(symbol) {
    const m = markets.get(symbol);
    if (!m) { onStatus(`marché ${symbol || '?'} inconnu`); return null; }
    if (marketId !== null && marketId !== m.market_id) ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'unsubscribe', channel: `ticker/${marketId}` }));
    marketId = m.market_id;
    subscribe(`ticker/${marketId}`);
    onTick(null);
    return { marketId, sizeDecimals: m.size_decimals, priceDecimals: m.price_decimals, minBase: +m.min_base_amount };
  }

  async function sendTx(signed) {
    check(signed);
    const body = new URLSearchParams({ tx_type: String(signed.txType), tx_info: signed.txInfo });
    nonce++;
    try {
      return await rest('/api/v1/sendTx', { method: 'POST', body });
    } catch (err) {
      if (/21104|nonce/i.test(err.message)) {
        const n = await rest(`/api/v1/nextNonce?account_index=${accountIndex}&api_key_index=${apiKeyIndex}`);
        nonce = n.nonce;
        throw new Error('nonce resynchronisé, réessaie la touche');
      }
      throw err;
    }
  }

  const coi = () => Date.now() % 2 ** 47;

  // Market entry + reduce-only stop loss in ONE grouped tx (OTO). Child size must be 0: it follows the entry.
  function openWithSl({ isAsk, baseAmount, entryLimit, slTrigger, slPrice }) {
    const orders = [
      { MarketIndex: marketId, ClientOrderIndex: coi(), BaseAmount: baseAmount, Price: entryLimit, IsAsk: isAsk, Type: ORDER.MARKET, TimeInForce: TIF_IOC, ReduceOnly: 0, TriggerPrice: 0, OrderExpiry: 0 },
      { MarketIndex: marketId, ClientOrderIndex: coi() + 1, BaseAmount: 0, Price: slPrice, IsAsk: isAsk ? 0 : 1, Type: ORDER.STOP_LOSS, TimeInForce: TIF_IOC, ReduceOnly: 1, TriggerPrice: slTrigger, OrderExpiry: -1 },
    ];
    return sendTx(globalThis.SignCreateGroupedOrders(OTO, orders, 0, 0, 0, 0, 0, 0, nonce, apiKeyIndex, accountIndex));
  }

  function closePosition({ isAsk, baseAmount, worstPrice }) {
    return sendTx(globalThis.SignCreateOrder(marketId, coi(), baseAmount, worstPrice, isAsk, ORDER.MARKET, TIF_IOC, 1, 0, 0, 0, 0, 0, 0, 0, 0, nonce, apiKeyIndex, accountIndex));
  }

  function updateLeverage(leverage) {
    const fraction = Math.round(10000 / leverage);
    return sendTx(globalThis.SignUpdateLeverage(marketId, fraction, 0, 0, nonce, apiKeyIndex, accountIndex));
  }

  function stop() { closed = true; clearInterval(pingTimer); ws?.close(); }

  return { init, setMarket, openWithSl, closePosition, updateLeverage, stop, authToken, get marketId() { return marketId; } };
}
