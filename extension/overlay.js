import { createCounter, RED_AT } from './counter.js';
import { computeOrder, positionPnl, slGap, fastSlHit } from './sizing.js';
import { createLighter } from './lighter.js';
import { cmpVersion, notesBetween } from './version.js';
import { onPositions, settle, addTrades, formatDuration } from './trades.js';
import { boardApi } from './board-api.js';
import { flowAmount, addFlow, sessionSummary, IDLE_MS, lastEventAt, trimIdle } from './journal-core.js';

const MAX_PRICE_AGE_MS = 1000; // refuse an order if the last price is older than this
const $ = (id) => document.getElementById(id);
const CAPS = ['long', 'short', 'close', 'reverse'];
const DEFAULTS = { network: 'testnet', accountIndex: '', apiKeyIndex: 4, privateKey: '', leverage: 50, sizePct: 100, slMode: 'capitalPct', slValue: 1, histToggle: true, fastSl: true, keys: { long: 'l', short: 's', close: 'c', reverse: 'r', history: 'tab' },
  rev: { leverage: 50, sizePct: 100, slMode: 'capitalPct', slValue: 1 } }; // rev: settings of the reverse trade

let cfg = { ...DEFAULTS };
let lighter = null, market = null, symbol = '';
let tick = null, available = 0, collateral = NaN, positions = {};
let busy = false;
let clockOffset = 0; // ms between Lighter server clock and this PC
const myTab = await chrome.tabs?.getCurrent?.().catch(() => null);

// ---------- counter (shared by all Lighter tabs through storage) ----------
const counter = createCounter();
counter.set((await chrome.storage.local.get('stamps')).stamps || []);
chrome.storage.onChanged.addListener((c) => { if (c.stamps) counter.set(c.stamps.newValue || []); });
function countAction(n = 1) {
  counter.add(n);
  chrome.storage.local.set({ stamps: counter.list() });
  render();
}

// ---------- UI ----------
function say(text, kind = '') { $('msg').textContent = text; $('msg').className = 'small ' + kind; }

function render() {
  const n = counter.count();
  const red = n >= RED_AT;
  $('count').textContent = n;
  $('fill').style.width = Math.min(100, (n / 60) * 100) + '%';
  $('counter').className = red ? 'red' : 'ok';
  document.body.classList.toggle('red', red);

  const d = new Date(Date.now() + clockOffset);
  const p2 = (x) => String(x).padStart(2, '0');
  $('clock').innerHTML = `${p2(d.getHours())}:${p2(d.getMinutes())}:<span class="s">${p2(d.getSeconds())}</span>`;

  $('market').textContent = symbol || '—';
  const age = tick ? Date.now() - tick.at : Infinity;
  $('price').textContent = tick ? `${tick.bid} / ${tick.ask}` : 'prix —';
  $('price').classList.toggle('stale', age > MAX_PRICE_AGE_MS);
  // where the SL would land right now, in $ from the entry price
  const mid = tick ? (tick.bid + tick.ask) / 2 : 0;
  const gap = slGap({ ref: mid, leverage: cfg.leverage, slMode: cfg.slMode, slValue: cfg.slValue, sizePct: cfg.sizePct });
  const stake = lighter ? available * cfg.sizePct / 100 : 0;
  $('sizeInfo').textContent = stake > 0 ? `${stake.toFixed(2)} $ → ${(stake * cfg.leverage).toFixed(0)} $ de position` : '';
  const rStake = lighter && Number.isFinite(capital()) ? capital() * cfg.rev.sizePct / 100 : 0;
  $('rSizeInfo').textContent = rStake > 0 ? `${rStake.toFixed(2)} $ → ${(rStake * cfg.rev.leverage).toFixed(0)} $` : '';
  $('trade').textContent = mid && gap > 0 ? `SL à ±${gap.toFixed(2)} $ du prix` : 'SL —';
  for (const a of CAPS) $('cap-' + a).firstElementChild.textContent = keyName(cfg.keys[a]);

  const cap = capital(); // total capital, not counting the open trade's gain
  $('avail').textContent = Number.isFinite(cap) ? cap.toFixed(2) + ' $' : '—';
  const pos = market && positions[market.marketId];
  const pnl = pos && tick && positionPnl({ sign: pos.sign, size: Math.abs(+pos.position), entry: +pos.avg_entry_price, bid: tick.bid, ask: tick.ask, leverage: posLev(pos) });
  const sg = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2);
  $('pnl').textContent = pnl ? `${pos.sign > 0 ? 'L' : 'S'} ${sg(pnl.usd)} $ (${sg(pnl.pct)} %)` : 'pas de position';
  $('pnl').className = 'small' + (pnl ? (pnl.usd >= 0 ? ' up' : ' down') : '');
  // capital if the trade were closed right now = capital + live gain
  $('final').hidden = !(pnl && Number.isFinite(cap));
  if (!$('final').hidden) { $('final').textContent = `Si clôture : ${(cap + pnl.usd).toFixed(2)} $`; $('final').className = 'small ' + (pnl.usd >= 0 ? 'up' : 'down'); }
  // background image: winning / losing trade, plain dark without a position
  document.body.classList.toggle('win', !!pnl && pnl.usd > 0);
  document.body.classList.toggle('lose', !!pnl && pnl.usd < 0);
}
setInterval(render, 100); // 100 ms so the seconds flip on time

function fillForm() {
  for (const k of ['network', 'accountIndex', 'apiKeyIndex', 'privateKey']) $(k).value = cfg[k];
  for (const [a, id] of KEY_FIELDS) { $(id).dataset.key = cfg.keys[a]; $(id).value = keyName(cfg.keys[a]); }
  $('histToggle').checked = cfg.histToggle;
  if ($('fastSl')) fillFastSl();
  fillQuick();
}

// ---------- quick trade settings: main row (cfg) and reverse row (cfg.rev, ids prefixed "r") ----------
const ROWS = [['', () => cfg], ['r', () => cfg.rev]];
const qid = (pre, id) => (pre ? pre + id[0].toUpperCase() + id.slice(1) : id);
function fillQuick() {
  for (const [pre, get] of ROWS) {
    const o = get(), q = (id) => $(qid(pre, id));
    q('leverage').value = o.leverage;
    q('slValue').value = o.slValue;
    q('sizePct').value = o.sizePct;
    q('sizePctLabel').textContent = o.sizePct + ' %';
    q('sizePct').style.setProperty('--p', o.sizePct + '%');
    q('slMode').textContent = o.slMode === 'usd' ? '$' : '% cap';
    q('slMode').title = o.slMode === 'usd' ? 'Écart en $ du prix (clic : % du capital)' : '% du capital perdu si touché (clic : écart en $)';
  }
}
const saveCfg = () => chrome.storage.local.set({ cfg });

// Leverage is a per-market setting on Lighter. levSent remembers what was sent, so an order only
// re-sends it (1 action) when the reverse row used another one.
const levSent = {};
async function ensureLev(v) {
  const id = market.marketId;
  if ((levSent[id] ?? cfg.leverage) === v) return;
  await lighter.updateLeverage(v);
  levSent[id] = v;
}
// Main leverage goes to Lighter (1 action) only 1.5 s after the last change, so clicking +/− several times costs 1 action.
// The reverse leverage is only stored: it is sent at reverse time.
let levTimer = null;
function setLeverage(pre, v) {
  v = Math.max(1, Math.min(100, Math.round(v) || 1));
  ROWS.find((r) => r[0] === pre)[1]().leverage = v; fillQuick(); saveCfg();
  if (pre) return;
  clearTimeout(levTimer);
  levTimer = setTimeout(async () => {
    if (!lighter || !market) return;
    try { await lighter.updateLeverage(v); levSent[market.marketId] = v; say(`Levier ${v} envoyé à Lighter (1 action).`, 'okmsg'); }
    catch (e) { say('Levier refusé : ' + e.message, 'err'); }
  }, 1500);
}
const e_blur = () => document.activeElement?.blur(); // give the focus back so hotkeys keep working
for (const [pre, get] of ROWS) {
  const q = (id) => $(qid(pre, id));
  q('levDown').addEventListener('click', () => setLeverage(pre, get().leverage - 1));
  q('levUp').addEventListener('click', () => setLeverage(pre, get().leverage + 1));
  q('leverage').addEventListener('change', (e) => setLeverage(pre, Number(e.target.value)));
  q('slValue').addEventListener('change', (e) => { const v = Number(e.target.value); if (v > 0) { get().slValue = v; saveCfg(); } fillQuick(); });
  q('sizePct').addEventListener('input', (e) => { get().sizePct = Math.max(1, Math.min(100, Number(e.target.value) || 100)); fillQuick(); });
  q('sizePct').addEventListener('change', () => { saveCfg(); e_blur(); });
  q('slMode').addEventListener('click', () => { const o = get(); o.slMode = o.slMode === 'usd' ? 'capitalPct' : 'usd'; saveCfg(); fillQuick(); });
  // Enter in a quick field validates and gives the focus back so hotkeys work again
  for (const id of ['leverage', 'slValue']) q(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
}

// ---------- fast SL: close at market as soon as the book reaches the SL ----------
// Lighter triggers its SL on the mark price, which lags the book (8 min smoothing, other exchanges' prices).
// For trades opened here (L / S / R) we know the SL level: we watch every price update and close ourselves.
// Lighter's SL stays in place as a safety net (PC off, tab closed); whichever fires first wins, the other is cancelled.
let slWatch = (await chrome.storage.local.get('slWatch')).slWatch || {}; // { marketId: { side, trigger, at } }
let fastFiredAt = 0;
function setWatch(side, trigger) {
  slWatch = { ...slWatch, [market.marketId]: { side, trigger, at: Date.now() } };
  chrome.storage.local.set({ slWatch });
}
function dropWatch(id) { const { [id]: _, ...rest } = slWatch; slWatch = rest; chrome.storage.local.set({ slWatch }); }
function checkFastSl() {
  if (!market || !tick) return;
  const id = market.marketId, w = slWatch[id];
  if (!w) return;
  const pos = positions[id], size = pos ? Number(pos.position) : 0;
  if (!size) { if (Date.now() - w.at > 15000) dropWatch(id); return; } // closed (the position shows up a moment after the order)
  if (!cfg.fastSl || !fastSlHit(w, pos.sign, tick)) return;
  if (busy || Date.now() - fastFiredAt < 3000) return; // one close at a time; retry after 3 s if still open
  fastFiredAt = Date.now();
  act('close').then(() => say(`⚡ SL rapide : fermé (prix ${w.side === 'long' ? tick.bid : tick.ask}, SL ${w.trigger}).`, $('msg').classList.contains('err') ? 'err' : 'okmsg'));
}
function fillFastSl() {
  $('fastSl').classList.toggle('on', cfg.fastSl);
  $('fastSl').setAttribute('aria-pressed', String(cfg.fastSl));
  $('fastSl').title = cfg.fastSl
    ? 'SL rapide activé : l\'extension ferme au marché dès que le carnet touche ton SL (trades L / S / R). Le SL Lighter reste en secours. Clic : désactiver.'
    : 'SL rapide désactivé : seul le SL Lighter agit (il attend le prix mark, plus lent). Clic : activer.';
}
$('fastSl').addEventListener('click', () => { cfg.fastSl = !cfg.fastSl; saveCfg(); fillFastSl(); e_blur(); });
fillFastSl();

// ---------- last trades (recorded here, from positions + collateral: no extra request) ----------
let journal = (await chrome.storage.local.get('trades')).trades || [];
const openTrades = (await chrome.storage.local.get('openTrades')).openTrades || {};
chrome.storage.onChanged.addListener((c) => { if (c.trades) { journal = c.trades.newValue || []; renderHistory(); } });

// Market orders sent in the last seconds, per market id (hotkeys here, or the Lighter UI via page-hook.js).
// A position that opens right after one is a market trade; any other (a limit or stop order filling later) is
// kept in the history but does not start, extend or count in a session.
const marketIntent = {};
const MARKET_FILL_MS = 20000;
function journalPositions(p) {
  const now = Date.now();
  const closed = onPositions(openTrades, p, { now, collateral: Number.isFinite(collateral) ? collateral : available });
  for (const [id, t] of Object.entries(openTrades)) if (t.market === undefined && t.openedAt === now) t.market = now - (marketIntent[id] || 0) < MARKET_FILL_MS;
  chrome.storage.local.set({ openTrades });
  autoStart();
  if (!closed.length) return;
  lastCloseAt = Date.now();
  // collateral is updated by Lighter right after the close: read it a moment later
  setTimeout(async () => {
    for (const t of closed) settle(t, Number.isFinite(collateral) ? collateral : available);
    const { trades = [] } = await chrome.storage.local.get('trades');
    journal = addTrades(trades, closed);
    await chrome.storage.local.set({ trades: journal });
    renderHistory();
  }, 2500);
}

function renderHistory() {
  const last = journal.slice(0, 10);
  const money = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2) + ' $';
  const rows = last.map((t) => {
    const row = document.createElement('div');
    row.className = 'histRow' + (t.market === false ? ' lim' : '');
    const cell = (text, cls = '') => { const c = document.createElement('span'); c.textContent = text; if (cls) c.className = cls; row.append(c); };
    row.title = `${t.symbol} ${t.side} ${t.size} @ ${t.entry} · fermé le ${new Date(t.closedAt).toLocaleString('fr-FR')}${t.market === false ? ' · ordre limite / stop : hors session' : ''}`;
    cell(t.side === 'long' ? 'L' : 'S', t.side);
    cell(t.margin !== null ? t.margin.toFixed(2) + ' $' : '—');
    cell(t.leverage ? t.leverage + 'x' : '—');
    cell(formatDuration(t.closedAt - t.openedAt));
    const perf = t.pnl !== null && t.margin ? (t.pnl / t.margin) * 100 : null;
    cell(perf === null ? '—' : (perf >= 0 ? '+' : '−') + Math.abs(perf).toFixed(Math.abs(perf) >= 100 ? 0 : 1) + '%', perf > 0 ? 'up' : perf < 0 ? 'down' : '');
    cell(t.pnl !== null ? money(t.pnl) : '—', t.pnl > 0 ? 'up' : t.pnl < 0 ? 'down' : '');
    return row;
  });
  if (!rows.length) { const e = document.createElement('div'); e.className = 'histEmpty'; e.textContent = 'Aucun trade pour l\'instant. Ils s\'ajoutent ici à chaque clôture.'; rows.push(e); }
  $('histRows').replaceChildren(...rows);
  const total = last.reduce((a, t) => a + (t.pnl || 0), 0);
  $('histTotal').textContent = last.length ? 'Total ' + money(total) : '';
  $('histTotal').className = total > 0 ? 'up' : total < 0 ? 'down' : '';
}
renderHistory();

// ---------- trading sessions, deposits / withdrawals ----------
let lastCloseAt = 0;
let { session = null, sessions = [], flows = [] } = await chrome.storage.local.get(['session', 'sessions', 'flows']);
chrome.storage.onChanged.addListener((c) => {
  if (c.session) session = c.session.newValue || null;
  if (c.sessions) sessions = c.sessions.newValue || [];
  if (c.flows) flows = c.flows.newValue || [];
});
// function declarations: render() (on a timer) may call them before this line runs
function posLev(pos) { return +pos.initial_margin_fraction > 0 ? Math.round(100 / +pos.initial_margin_fraction) : cfg.leverage; }
function capital() { return Number.isFinite(collateral) ? collateral : lighter ? available : NaN; }

// Collateral moved with no position open: money came in or went out. Recorded, never counted as a gain or a loss.
function checkFlow(prev, next) {
  const flat = !Object.keys(openTrades).length && !Object.values(positions).some((p) => Number(p.position));
  const amount = flowAmount({ prev, next, flat, lastCloseAt, now: Date.now() });
  if (!amount) return;
  flows = addFlow(flows, { at: Date.now(), amount });
  chrome.storage.local.set({ flows });
  say(`${amount > 0 ? 'Dépôt' : 'Retrait'} détecté : ${amount > 0 ? '+' : '−'}${Math.abs(amount).toFixed(2)} $ (ni gain ni perte).`, 'okmsg');
}

$('sessBtn').addEventListener('click', async () => {
  if (!session) {
    if (!Number.isFinite(capital())) return say('Connecte-toi d\'abord (⚙) pour lire ton capital.', 'err');
    session = { start: Date.now(), startCap: capital() };
    await chrome.storage.local.set({ session });
    say(`Session démarrée avec ${session.startCap.toFixed(2)} $.`, 'okmsg');
  } else {
    if (Object.values(openTrades).some((t) => t.market !== false)) return say('Ferme ta position avant de terminer la session.', 'err');
    await endSession({ end: Date.now() });
  }
  renderSession();
});

async function endSession({ end, endCap = capital(), idleCut = false }) {
  const done = { ...session, end, endCap, ...(idleCut && { idleCut }) };
  const sum = sessionSummary(done, flows, journal);
  session = null;
  if (!sum.trades && idleCut) { // nothing traded: nothing worth keeping
    await chrome.storage.local.set({ session: null });
    say('Session sans trade fermée (30 min sans activité).', '');
    return renderSession();
  }
  sessions = [...sessions, done];
  await chrome.storage.local.set({ sessions, session: null });
  const res = `${sum.result === null ? '—' : (sum.result >= 0 ? '+' : '−') + Math.abs(sum.result).toFixed(2) + ' $'} · ${sum.trades} trade${sum.trades > 1 ? 's' : ''}`;
  say(idleCut
    ? `Session terminée (30 min sans trade), arrêtée au dernier trade de ${new Date(end).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} : ${res}.`
    : `Session rangée : ${res}. Voir 📒 Journal.`, 'okmsg');
  renderSession();
}

// ---------- automatic sessions ----------
// Start: the first trade opened with no session running (start = its opening, capital = just before it).
async function autoStart() {
  if (session) return;
  const first = Object.values(openTrades).filter((t) => t.market !== false && Number.isFinite(t.before)).sort((a, b) => a.openedAt - b.openedAt)[0];
  if (!first) return;
  const { session: other } = await chrome.storage.local.get('session'); // another Lighter tab may have just started it
  if (other) { session = other; return renderSession(); }
  session = { start: first.openedAt, startCap: first.before, auto: true };
  await chrome.storage.local.set({ session });
  say(`Session démarrée automatiquement au premier trade (${first.before.toFixed(2)} $).`, 'okmsg');
  renderSession();
}
// End: no position open and no trade for 30 min (also after the PC was off or asleep). It is cut at the last trade,
// with the capital right after that trade, so time spent away is not counted and a later deposit cannot skew it.
// A long trade (1 h or more) never ends the session: the 30 min only start once it is closed.
const bootAt = Date.now();
async function autoEnd() {
  if (!session) return;
  if (Object.values(openTrades).some((t) => t.market !== false)) return; // in a market trade: keep going, however long
  if (Date.now() - bootAt < 15000) return; // let the connection report open positions first
  const end = lastEventAt(session, [], journal); // last trade: a deposit afterwards is not trading
  if (Date.now() - end <= IDLE_MS) return;
  const lastTrade = journal.find((t) => t.closedAt === end && t.market !== false && t.pnl !== null && Number.isFinite(t.before));
  const endCap = lastTrade ? lastTrade.before + lastTrade.pnl : capital();
  if (!Number.isFinite(endCap)) return; // not connected yet
  await endSession({ end, endCap, idleCut: true });
}
setInterval(autoEnd, 30000);
setTimeout(autoEnd, 16000);

// sessions already ended long after their last trade (e.g. left running all night): cut at the last trade
{
  const fixed = sessions.map((s) => trimIdle(s, flows, journal));
  if (fixed.some((s, i) => s !== sessions[i])) { sessions = fixed; await chrome.storage.local.set({ sessions }); }
}
$('journalBtn').addEventListener('click', () => window.open(chrome.runtime.getURL('journal.html'), '_blank'));
$('profileBtn').addEventListener('click', () => window.open(chrome.runtime.getURL('profile.html'), '_blank'));

// Live snapshot for the profile page (capital, unrealized PnL per market), written only when it changes.
let liveJson = '';
setInterval(() => {
  if (!lighter) return;
  const upnl = {};
  for (const [id, p] of Object.entries(positions)) {
    if (!Number(p.position)) continue;
    let u = Number(p.unrealized_pnl);
    if (market && Number(id) === market.marketId && tick) { const l = positionPnl({ sign: p.sign, size: Math.abs(+p.position), entry: +p.avg_entry_price, bid: tick.bid, ask: tick.ask, leverage: posLev(p) }); if (l) u = l.usd; }
    if (Number.isFinite(u)) upnl[p.symbol || id] = Math.round(u * 100) / 100;
  }
  const cap = capital();
  const live = { capital: Number.isFinite(cap) ? Math.round(cap * 100) / 100 : null, upnl };
  const j = JSON.stringify(live);
  if (j !== liveJson) { liveJson = j; chrome.storage.local.set({ live }); }
}, 5000);

function renderSession() {
  $('sessBtn').textContent = session ? '■ Terminer la session' : '▶ Démarrer une session';
  $('sessBtn').classList.toggle('stop', !!session);
  $('sessInfo').hidden = false;
  if (!session) { $('sessInfo').textContent = 'La session démarre toute seule au premier trade.'; $('sessInfo').className = 'small'; return; }
  const s = sessionSummary(session, flows, journal, { capNow: capital() });
  const money = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2) + ' $';
  const moves = s.deposits || s.withdrawals ? ` · dépôts ${money(s.deposits - s.withdrawals)}` : '';
  $('sessInfo').textContent = `En cours ${formatDuration(Date.now() - s.start)} · ${s.result === null ? '—' : money(s.result)}${s.pct === null ? '' : ` (${s.pct >= 0 ? '+' : '−'}${Math.abs(s.pct).toFixed(1)} %)`} · ${s.trades} trade${s.trades > 1 ? 's' : ''}${moves}`;
  $('sessInfo').className = 'small ' + (s.result > 0 ? 'up' : s.result < 0 ? 'down' : '');
}
renderSession();
setInterval(renderSession, 1000);

// ---------- connection ----------
async function connect() {
  lighter?.stop();
  tick = null; positions = {}; available = 0;
  if (cfg.accountIndex === '' || !cfg.privateKey) { say('Renseigne compte, index et clé dans ⚙.'); return; }
  $('net').textContent = cfg.network;
  lighter = createLighter({
    network: cfg.network,
    privateKey: cfg.privateKey,
    apiKeyIndex: Number(cfg.apiKeyIndex),
    accountIndex: Number(cfg.accountIndex),
    onRequest: countAction,
    onTick: (t) => {
      if (t?.serverAt) clockOffset = t.serverAt - t.at; // server clock, free: comes with each price update
      if (!t || t.marketId === market?.marketId) { tick = t; checkFastSl(); }
    },
    onStats: (s) => { available = s.available; if (Number.isFinite(s.collateral)) { checkFlow(collateral, s.collateral); collateral = s.collateral; } },
    onAccount: (p) => { positions = { ...positions, ...p }; journalPositions(p); },
    onStatus: (s) => { $('net').textContent = `${cfg.network} · ${s}`; },
  });
  try {
    say('Connexion…');
    await lighter.init();
    market = symbol ? lighter.setMarket(symbol) : null;
    say('Prêt.', 'okmsg');
  } catch (e) { say('Erreur : ' + e.message, 'err'); }
}

$('save').addEventListener('click', async () => {
  cfg = {
    ...cfg, // leverage / SL come from the quick controls
    network: $('network').value,
    accountIndex: $('accountIndex').value.trim(),
    apiKeyIndex: Number($('apiKeyIndex').value),
    privateKey: $('privateKey').value.trim(),
    keys: Object.fromEntries(KEY_FIELDS.map(([a, id]) => [a, $(id).dataset.key])),
    histToggle: $('histToggle').checked,
  };
  if (!(cfg.apiKeyIndex >= 4 && cfg.apiKeyIndex <= 254)) return say('Index clé API : 4 à 254.', 'err');
  if (new Set(Object.values(cfg.keys)).size !== KEY_FIELDS.length || Object.values(cfg.keys).some((k) => !k)) return say('Les touches doivent être toutes différentes.', 'err');
  await chrome.storage.local.set({ cfg, keys: cfg.keys });
  $('settings').open = false;
  await connect();
});

// ---------- actions ----------
function light(action, state) {
  const cap = $('cap-' + action);
  cap.classList.remove('press', 'pending', 'done', 'fail');
  void cap.offsetWidth; // restart the animation on repeated presses
  if (state) cap.classList.add(state);
}

async function act(action) {
  if (busy) { light(action, 'fail'); return; }
  light(action, 'pending');
  await run(action);
  light(action, $('msg').classList.contains('err') ? 'fail' : 'done');
}

async function run(action) {
  if (!lighter || !market) return say(symbol ? 'Pas connecté.' : 'Ouvre une page /trade/…', 'err');
  if (!tick || Date.now() - tick.at > MAX_PRICE_AGE_MS) return say('Prix pas à jour : ordre non envoyé.', 'err');
  const pos = positions[market.marketId];
  const size = pos ? Number(pos.position) : 0;
  busy = true;
  try {
    const closeNow = () => {
      const isAsk = pos.sign > 0 ? 1 : 0;
      const scale = 10 ** market.priceDecimals;
      const worstPrice = isAsk ? Math.floor(tick.bid * 0.99 * scale) : Math.ceil(tick.ask * 1.01 * scale);
      return lighter.closePosition({ isAsk, baseAmount: Math.round(Math.abs(size) * 10 ** market.sizeDecimals), worstPrice });
    };
    if (action === 'close') {
      if (!size) return say('Aucune position à fermer.', 'err');
      await closeNow();
      say('Close envoyé.', 'okmsg');
    } else if (action === 'reverse') {
      // close, then open the other side with the reverse row's settings (stake, leverage, SL)
      if (!size) return say('Aucune position à retourner.', 'err');
      const side = pos.sign > 0 ? 'short' : 'long';
      const r = cfg.rev;
      const pnl = positionPnl({ sign: pos.sign, size: Math.abs(size), entry: +pos.avg_entry_price, bid: tick.bid, ask: tick.ask, leverage: posLev(pos) });
      const after = capital() + (pnl ? pnl.usd : 0); // capital once this trade is closed
      const o = computeOrder({ side, bid: tick.bid, ask: tick.ask, balance: after, leverage: r.leverage, sizePct: r.sizePct, slMode: r.slMode, slValue: r.slValue, sizeDecimals: market.sizeDecimals, priceDecimals: market.priceDecimals, minBase: market.minBase });
      if (!o.ok) return say('Reverse refusé (position gardée) : ' + o.reason, 'err');
      await closeNow();
      try {
        await ensureLev(r.leverage);
        marketIntent[market.marketId] = Date.now();
        await lighter.openWithSl({ isAsk: side === 'short' ? 1 : 0, ...o });
      } catch (e) { return say('Position fermée, mais nouvelle position refusée : ' + e.message, 'err'); }
      const p = 10 ** market.priceDecimals;
      setWatch(side, o.slTrigger / p);
      say(`REVERSE → ${side.toUpperCase()} ${o.baseAmount / 10 ** market.sizeDecimals} @~${o.price / p} · lev ${r.leverage} · SL ${o.slTrigger / p}`, 'okmsg');
    } else {
      if (size) return say('Position déjà ouverte : ferme-la d\'abord.', 'err');
      const o = computeOrder({ side: action, bid: tick.bid, ask: tick.ask, balance: available, leverage: cfg.leverage, sizePct: cfg.sizePct, slMode: cfg.slMode, slValue: cfg.slValue, sizeDecimals: market.sizeDecimals, priceDecimals: market.priceDecimals, minBase: market.minBase });
      if (!o.ok) return say('Refusé : ' + o.reason, 'err');
      await ensureLev(cfg.leverage); // back to the main leverage after a reverse
      marketIntent[market.marketId] = Date.now();
      await lighter.openWithSl({ isAsk: action === 'short' ? 1 : 0, ...o });
      const p = 10 ** market.priceDecimals;
      setWatch(action, o.slTrigger / p);
      say(`${action.toUpperCase()} ${o.baseAmount / 10 ** market.sizeDecimals} @~${o.price / p} · SL ${o.slTrigger / p}`, 'okmsg');
    }
  } catch (e) {
    say('Erreur : ' + e.message, 'err');
  } finally { busy = false; }
}

// ---------- messages from content.js (only from this tab) ----------
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.to !== 'lh-overlay' || (myTab && sender.tab?.id !== myTab.id)) return;
  if (msg.type === 'key') msg.action === 'history' ? histKey(msg.up) : act(msg.action);
  else if (msg.type === 'uiTx') { countAction(msg.n); for (const id of msg.market || []) marketIntent[id] = Date.now(); }
  else if (msg.type === 'market') { symbol = msg.symbol; if (lighter) { tick = null; market = symbol ? lighter.setMarket(symbol) : null; } }
});

// hotkeys also work when focus is inside the overlay (but not while typing in a field)
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  const a = Object.keys(cfg.keys).find((k) => cfg.keys[k] === e.key.toLowerCase());
  if (a) { e.preventDefault(); a === 'history' ? histKey(false) : act(a); }
});
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === cfg.keys.history) histKey(true); });

// ---------- last trades: hidden until the history key (Tab by default) ----------
// toggle mode: each press shows / hides; hold mode: shown while the key is held
function histKey(up) {
  const h = $('history');
  if (cfg.histToggle) { if (!up) h.hidden = !h.hidden; }
  else h.hidden = up;
  sendRatio(); // resize the window right away
}
const ARROWS = { arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓' };
function keyName(k) { return k === ' ' ? 'Espace' : ARROWS[k] || (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)); }

// ---------- key fields: click, then press any key (Tab, Espace, F1, flèches…); Échap cancels ----------
const KEY_FIELDS = [['long', 'keyLong'], ['short', 'keyShort'], ['close', 'keyClose'], ['reverse', 'keyRev'], ['history', 'keyHist']];
for (const [action, id] of KEY_FIELDS) {
  const el = $(id);
  el.addEventListener('focus', () => { el.classList.add('listening'); el.value = 'Appuie…'; });
  el.addEventListener('blur', () => { el.classList.remove('listening'); el.value = keyName(el.dataset.key); });
  el.addEventListener('keydown', async (e) => {
    e.preventDefault(); e.stopPropagation(); // Tab must not move the focus, nor trigger a hotkey
    const k = e.key.toLowerCase();
    if (['shift', 'control', 'alt', 'meta', 'altgraph', 'capslock'].includes(k)) return; // wait for the real key
    if (k !== 'escape') {
      const taken = KEY_FIELDS.find(([a]) => a !== action && cfg.keys[a] === k);
      if (taken) { say(`« ${keyName(k)} » est déjà la touche ${$(taken[1]).parentElement.firstChild.textContent.trim().replace('Touche ', '')}.`, 'err'); return; }
      el.dataset.key = k;
      cfg = { ...cfg, keys: { ...cfg.keys, [action]: k } };
      await chrome.storage.local.set({ cfg, keys: cfg.keys }); // saved right away, no reconnect needed
      for (const a of CAPS) $('cap-' + a).firstElementChild.textContent = keyName(cfg.keys[a]);
      say(`Touche ${keyName(k)} enregistrée.`, 'okmsg');
    }
    el.blur();
  });
}

// ---------- leaderboard: join (full screen, keep or wipe the stats) and automatic sending ----------
// board = { account, key, pseudo }: the secret key proves to the server it is still us (no account, no password).
let board = (await chrome.storage.local.get('board')).board || null;
const showBoardState = () => { $('boardState').textContent = board ? `Inscrit au classement : ${board.pseudo} (compte #${board.account}).` : ''; $('joinBtn').textContent = board ? '🏆 Classement : changer de pseudo / réinscrire' : '🏆 Classement : rejoindre'; $('leaveBtn').hidden = !board; };
showBoardState();
const joinStep = (n) => { for (const i of [1, 2, 3]) $('joinStep' + i).hidden = i !== n; $('joinMsg').textContent = ''; };
$('joinBtn').addEventListener('click', async () => {
  if (cfg.network !== 'mainnet') return say('Classement : passe en mainnet dans ⚙ (le testnet ne compte pas).', 'err');
  if (!lighter) return say('Connecte-toi d\'abord (⚙).', 'err');
  const { profile = {} } = await chrome.storage.local.get('profile');
  $('joinPseudo').value = board?.pseudo || profile.pseudo || '';
  joinStep(1); $('join').hidden = false; $('joinPseudo').focus();
});
const closeJoin = () => { $('join').hidden = true; e_blur(); };
$('joinCancel').addEventListener('click', closeJoin);
$('join').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeJoin(); e.stopPropagation(); });
$('joinNext').addEventListener('click', () => {
  const p = $('joinPseudo').value.trim();
  if (p.length < 2) { $('joinMsg').textContent = 'Pseudo : 2 caractères minimum.'; return; }
  if (journal.length || sessions.length) joinStep(2); else doJoin(false);
});
$('joinPseudo').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinNext').click(); });
$('joinKeep').addEventListener('click', () => doJoin(false));
$('joinFresh').addEventListener('click', () => joinStep(3));
$('joinBack').addEventListener('click', () => joinStep(2));
$('joinWipe').addEventListener('click', () => doJoin(true));

async function doJoin(fresh) {
  $('joinMsg').textContent = 'Vérification chez Lighter…';
  try {
    const pseudo = $('joinPseudo').value.trim();
    const r = await boardApi({ action: 'join', account: Number(cfg.accountIndex), pseudo, authToken: lighter.authToken(), fresh,
      trades: fresh ? [] : journal, sessions: fresh ? [] : sessions });
    board = { account: Number(cfg.accountIndex), key: r.key, pseudo: r.pseudo };
    const { profile = {} } = await chrome.storage.local.get('profile');
    if (fresh) {
      journal = []; sessions = []; flows = []; session = null;
      await chrome.storage.local.set({ trades: [], sessions: [], flows: [], session: null });
    } else {
      // another PC may have sent trades before: bring them back here
      journal = addTrades(journal, r.trades || []);
      const starts = new Set(sessions.map((x) => x.start));
      sessions = [...sessions, ...(r.sessions || []).filter((x) => x.end && !starts.has(x.start))].sort((a, b) => a.start - b.start);
      await chrome.storage.local.set({ trades: journal, sessions });
    }
    await chrome.storage.local.set({ board, profile: { ...profile, pseudo: r.pseudo } });
    pushedSig = sig();
    renderHistory(); renderSession(); showBoardState();
    closeJoin();
    say(`Classement rejoint : ${r.pseudo}.`, 'okmsg');
  } catch (e) { $('joinMsg').textContent = 'Refusé : ' + e.message; }
}

// send the trades when they change (at most once a minute), and every 10 min anyway so the periods stay fresh
let pushedSig = '', pushedAt = 0;
const sig = () => `${journal.length}|${journal[0]?.closedAt}|${journal[0]?.pnl}|${sessions.length}|${board?.pseudo}`;
setInterval(async () => {
  if (!board || cfg.network !== 'mainnet' || Number(cfg.accountIndex) !== board.account) return;
  if (sig() === pushedSig && Date.now() - pushedAt < 600000) return;
  const { profile = {} } = await chrome.storage.local.get('profile');
  try {
    const r = await boardApi({ action: 'push', account: board.account, key: board.key, pseudo: profile.pseudo || board.pseudo, trades: journal, sessions });
    if (r.pseudo !== board.pseudo) { board = { ...board, pseudo: r.pseudo }; chrome.storage.local.set({ board }); showBoardState(); }
    pushedSig = sig(); pushedAt = Date.now();
  } catch (e) {
    pushedAt = Date.now(); // retry in 10 min, not every minute
    if (e.status === 401) { board = null; chrome.storage.local.remove('board'); showBoardState(); say('Classement : réinscris-toi (⚙ → 🏆).', 'err'); }
  }
}, 60000);
// leaving deletes this player from the server (trades stay on this PC)
$('leaveBtn').addEventListener('click', async () => {
  if (!board || !confirm('Quitter le classement ? Ton profil et tes trades seront supprimés du serveur (ils restent sur ce PC).')) return;
  try { await boardApi({ action: 'leave', account: board.account, key: board.key }); } catch (e) { if (e.status !== 401) return say('Classement : ' + e.message, 'err'); }
  board = null; await chrome.storage.local.remove('board'); showBoardState(); say('Tu as quitté le classement.', 'okmsg');
});
$('boardBtn').addEventListener('click', () => window.open(chrome.runtime.getURL('leaderboard.html'), '_blank'));

// ---------- versions: patch notes and update check ----------
const REPO_RAW = 'https://raw.githubusercontent.com/TinderFinder/lighter-hotkeys/main/extension/';
const ZIP_URL = 'https://github.com/TinderFinder/lighter-hotkeys/archive/refs/heads/main.zip';
const VERSION = chrome.runtime.getManifest().version;
const localLog = await fetch('changelog.json').then((r) => r.json()).catch(() => []);
$('ver').textContent = 'v' + VERSION;

function showNotes(title, entries) {
  $('notesTitle').textContent = title;
  const body = $('notesBody');
  body.replaceChildren(...entries.flatMap((e) => {
    const h = document.createElement('h3');
    h.append('v' + e.version + ' ');
    const d = document.createElement('span'); d.textContent = '· ' + e.date; h.append(d);
    const ul = document.createElement('ul');
    for (const n of e.notes) { const li = document.createElement('li'); li.textContent = n; ul.append(li); }
    return [h, ul];
  }));
  body.scrollTop = 0;
  $('notes').hidden = false;
}
const closeNotes = () => { $('notes').hidden = true; };
$('notesClose').addEventListener('click', closeNotes);
$('notes').addEventListener('click', (e) => { if (e.target === $('notes')) closeNotes(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNotes(); });
$('notesBtn').addEventListener('click', () => showNotes('Toutes les notes de version', localLog));

// After an update: show what changed since the version this browser last ran.
const { seenVersion, cfg: savedCfg } = await chrome.storage.local.get(['seenVersion', 'cfg']);
const since = seenVersion || (savedCfg ? '0.1.0' : VERSION); // 0.1.0 had no seenVersion; fresh install: nothing to show
const fresh = notesBetween(localLog, since, VERSION);
if (fresh.length) showNotes('Nouveautés de la mise à jour', fresh);
chrome.storage.local.set({ seenVersion: VERSION });

// Newer version on GitHub? One small request per page load, to GitHub (not Lighter: not counted).
(async () => {
  try {
    const remote = await fetch(REPO_RAW + 'manifest.json', { cache: 'no-store' }).then((r) => r.json());
    if (cmpVersion(remote.version, VERSION) <= 0) return;
    // ✕ hides the banner for this version only; a newer one shows it again.
    if ((await chrome.storage.local.get('dismissedVersion')).dismissedVersion === remote.version) return;
    $('updClose').addEventListener('click', () => {
      $('update').hidden = true;
      $('notesBtn').classList.remove('new');
      chrome.storage.local.set({ dismissedVersion: remote.version });
    });
    const remoteLog = await fetch(REPO_RAW + 'changelog.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => []);
    const b = document.createElement('b'); b.textContent = 'v' + remote.version;
    $('updText').replaceChildren('Mise à jour ', b, ` disponible (tu as v${VERSION}).`);
    $('update').hidden = false;
    $('notesBtn').classList.add('new');
    // Download once: after the click the button goes away (also after a reload) and only the steps stay.
    const downloaded = () => { $('updGet').hidden = true; $('updSteps').hidden = false; watchFiles(); };
    if ((await chrome.storage.local.get('downloadedVersion')).downloadedVersion === remote.version) downloaded();
    $('updGet').addEventListener('click', async () => {
      downloadUpdater(await fetch('updater.ps1').then((r) => r.text()));
      chrome.storage.local.set({ downloadedVersion: remote.version });
      downloaded();
    });
    $('updNotes').addEventListener('click', () => showNotes(`Ce qui change en v${remote.version}`, notesBetween(remoteLog, VERSION, remote.version)));
  } catch { /* offline or GitHub down: no banner */ }
})();

// The updater is a .bat that runs updater.ps1 with this extension's id, so the script can read the
// browser profile and find the folder this extension is loaded from, whatever the PC.
function downloadUpdater(ps1) {
  const bat = [
    '@echo off',
    'title Mise a jour Lighter Hotkeys',
    `set "LH_ID=${chrome.runtime.id}"`,
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText('%~f0'); & ([scriptblock]::Create($s.Substring($s.IndexOf('#'+'PSSTART'))))"`,
    'echo.',
    'pause',
    'exit /b',
    '#PSSTART',
    ps1,
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bat], { type: 'application/octet-stream' }));
  a.download = 'Mettre-a-jour-Lighter-Hotkeys.bat';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// Unpacked extensions read their files from disk: once the script has copied the new version,
// manifest.json on disk is newer than the one Chrome is running.
let watching = null;
function watchFiles() {
  if (watching) return;
  watching = setInterval(async () => {
    const disk = await fetch('manifest.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (disk && cmpVersion(disk.version, VERSION) > 0) {
      clearInterval(watching);
      $('updState').textContent = `✔ Version ${disk.version} installée. Clique Appliquer.`;
      $('updState').classList.add('ready');
      $('updApply').classList.add('ready');
    }
  }, 2000);
}

// Apply: reload the extension, and the Lighter page so the new overlay shows up.
$('updApply').addEventListener('click', () => {
  if (myTab) chrome.tabs.sendMessage(myTab.id, { type: 'reloadPage' }).catch(() => {});
  setTimeout(() => chrome.runtime.reload(), 300);
});

// ---------- start ----------
cfg = { ...DEFAULTS, ...savedCfg };
cfg.keys = { ...DEFAULTS.keys, ...cfg.keys }; // configs saved before the history / reverse keys existed
cfg.rev = { ...DEFAULTS.rev, ...cfg.rev };
fillForm();
render();
if (myTab) chrome.tabs.sendMessage(myTab.id, { type: 'hello' }).catch(() => {});
connect();

// Window shape = content shape: tell the page script how tall the content is, as a multiple of the
// width (everything is in rem = % of width, so this ratio does not change when the window is zoomed).
// The open settings panel is left out: it scrolls instead of stretching the window.
let lastRatio = 0;
function sendRatio() {
  const settings = document.getElementById('settings');
  let bottom = 0;
  for (const el of document.body.children) {
    if (el.hidden || el.tagName === 'SCRIPT' || getComputedStyle(el).position === 'fixed' || !el.offsetHeight) continue;
    const r = (el === settings && settings.open ? settings.querySelector('summary') : el).getBoundingClientRect();
    bottom = Math.max(bottom, r.bottom + scrollY);
  }
  const ratio = (bottom + parseFloat(getComputedStyle(document.body).paddingBottom)) / innerWidth;
  if (innerWidth && Math.abs(ratio - lastRatio) > 0.004) { lastRatio = ratio; parent.postMessage({ lhRatio: ratio }, '*'); }
}
setInterval(sendRatio, 400);
