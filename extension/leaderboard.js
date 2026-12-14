import { boardApi } from './board-api.js';
import { formatDuration } from './trades.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const usd = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : (x > 0 ? '+' : x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const big = (x) => (!Number.isFinite(x) ? '—' : x >= 1e6 ? '$' + (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? '$' + (x / 1e3).toFixed(1) + 'K' : '$' + x.toFixed(0));
const pct = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '');
const dur = (ms) => (ms ? formatDuration(ms) : '—');
const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

// PnL: the value read from Lighter when there is one (can't be faked), else what the extension sent
function pnlOf(p, per) {
  const declared = p.stats?.[per]?.pnl ?? 0, v = p.verified?.[per];
  if (!Number.isFinite(v)) return { value: declared, ok: null };
  return { value: v, ok: Math.abs(v - declared) <= Math.max(2, Math.abs(v) * 0.1) };
}

// every column can sort the board
const COLS = [
  { key: 'pnl', label: 'PnL $', get: (p, per) => pnlOf(p, per).value, cell: (p, per) => { const r = pnlOf(p, per); return el('span', { className: cls(r.value), textContent: usd(r.value) }, r.ok === null ? '' : el('em', { className: r.ok ? 'ok' : 'warn', textContent: r.ok ? ' ✓' : ' ⚠', title: r.ok ? 'Confirmé par Lighter' : `Trades envoyés : ${usd(p.stats?.[per]?.pnl)} · Lighter : ${usd(r.value)}` })); } },
  { key: 'pct', label: 'PnL %', get: (p, per) => p.stats?.[per]?.pct, fmt: pct, color: true },
  { key: 'winrate', label: 'Winrate', get: (p, per) => p.stats?.[per]?.winrate, cell: (p, per) => { const s = p.stats?.[per] || {}; return el('span', {}, s.winrate === null || s.winrate === undefined ? '—' : s.winrate.toFixed(1) + '%', el('small', {}, el('span', { className: 'up', textContent: (s.wins || 0) + 'W' }), ' / ', el('span', { className: 'down', textContent: (s.losses || 0) + 'L' }))); } },
  { key: 'trades', label: 'Trades', get: (p, per) => p.stats?.[per]?.trades ?? 0, fmt: (x) => String(x) },
  { key: 'volume', label: 'Volume', get: (p, per) => p.stats?.[per]?.volume ?? 0, fmt: big },
  { key: 'profitFactor', label: 'Profit factor', title: 'Total des gains ÷ total des pertes', get: (p, per) => { const s = p.stats?.[per]; return !s?.trades ? null : s.profitFactor === null ? Infinity : s.profitFactor; }, fmt: (x) => (x === null ? '—' : x === Infinity ? '∞' : x.toFixed(2)) },
  { key: 'best', label: 'Meilleur trade', get: (p, per) => p.stats?.[per]?.best, fmt: usd, color: true },
  { key: 'worst', label: 'Pire trade', get: (p, per) => p.stats?.[per]?.worst, fmt: usd, color: true },
  { key: 'avgPnl', label: 'Gain moyen', get: (p, per) => p.stats?.[per]?.avgPnl, fmt: usd, color: true },
  { key: 'winStreak', label: 'Série gagnante', get: (p, per) => p.stats?.[per]?.winStreak ?? 0, fmt: (x) => String(x) },
  { key: 'greenDays', label: 'Jours verts', get: (p, per) => p.stats?.[per]?.greenDays, fmt: (x) => (x === null || x === undefined ? '—' : x.toFixed(0) + '%') },
  { key: 'inTrade', label: 'Temps en trade', get: (p, per) => p.stats?.[per]?.inTrade ?? 0, fmt: dur },
  { key: 'avgHold', label: 'Durée moy.', get: (p, per) => p.stats?.[per]?.avgHold, fmt: dur },
  { key: 'playTime', label: 'Temps de jeu', title: 'Toutes les sessions additionnées (total)', get: (p) => p.stats?.playTime ?? 0, fmt: dur },
];

let players = [], per = 'm', sortKey = 'pnl', desc = true, me = null;

async function load() {
  $('rows').replaceChildren(); $('empty').hidden = false; $('empty').textContent = 'Chargement…';
  try {
    me = (await chrome.storage.local.get('board')).board?.account ?? null;
    players = (await boardApi({ action: 'board' })).players || [];
    render();
  } catch (e) { $('empty').textContent = 'Serveur injoignable : ' + e.message; }
}

function sorted() {
  const col = COLS.find((c) => c.key === sortKey);
  const min = $('minTrades').checked;
  const val = (p) => { const v = col.get(p, per); return v === null || v === undefined || Number.isNaN(v) ? -Infinity : v; };
  return players
    .filter((p) => !min || (p.stats?.[per]?.trades ?? 0) >= 5)
    .sort((a, b) => { const x = val(a), y = val(b); const c = x === y ? 0 : x > y ? 1 : -1; return desc ? -c : c; });
}

function avatar(p, size) {
  const h = hue(p.pseudo);
  return el('i', { className: 'av', textContent: p.pseudo[0].toUpperCase(), style: `width:${size}px;height:${size}px;font-size:${size * 0.42}px;background:linear-gradient(135deg,hsl(${h} 80% 72%),hsl(${(h + 60) % 360} 75% 60%))` });
}
const open = (p) => window.open(chrome.runtime.getURL('profile.html?a=' + p.account), '_blank');

function render() {
  const list = sorted();
  const col = COLS.find((c) => c.key === sortKey);
  $('head').replaceChildren(el('th', { textContent: '#' }), el('th', { textContent: 'Joueur' }), ...COLS.map((c) => {
    const th = el('th', { className: 'sort' + (c.key === sortKey ? ' on' : ''), textContent: c.label + (c.key === sortKey ? (desc ? ' ↓' : ' ↑') : ''), title: c.title || 'Trier' });
    th.addEventListener('click', () => { if (sortKey === c.key) desc = !desc; else { sortKey = c.key; desc = true; } render(); });
    return th;
  }));
  $('rows').replaceChildren(...list.map((p, i) => {
    const tr = el('tr', { className: 'click' + (p.account === me ? ' me' : '') },
      el('td', { className: 'rank', textContent: i < 3 ? ['🥇', '🥈', '🥉'][i] : String(i + 1) }),
      el('td', {}, el('div', { className: 'pl' }, avatar(p, 32), el('div', {}, el('b', { textContent: p.pseudo }), el('small', { textContent: `Niv. ${p.stats?.level ?? 1}` })))),
      ...COLS.map((c) => { const v = c.get(p, per); return el('td', { className: c.color ? cls(v) : '' }, c.cell ? c.cell(p, per) : c.fmt(v)); }));
    tr.addEventListener('click', () => open(p));
    return tr;
  }));
  $('empty').hidden = list.length > 0;
  $('empty').textContent = players.length ? 'Personne avec au moins 5 trades sur cette période.' : 'Aucun joueur inscrit pour l\'instant. Overlay → ⚙ → 🏆 Classement : rejoindre.';

  // game-card podium: top 3 of the current sort
  $('podium').replaceChildren(...list.slice(0, 3).map((p, i) => {
    const s = p.stats?.[per] || {}, v = col.get(p, per);
    const card = el('div', { className: 'card r' + (i + 1) + (p.account === me ? ' me' : '') },
      el('div', { className: 'medal', textContent: ['🥇', '🥈', '🥉'][i] }),
      avatar(p, 56),
      el('b', { className: 'pn', textContent: p.pseudo }),
      el('span', { className: 'lv', textContent: `Niveau ${p.stats?.level ?? 1}` }),
      el('div', { className: 'main ' + (col.color || col.key === 'pnl' ? cls(v) : '') }, col.key === 'pnl' ? usd(v) : col.cell ? col.cell(p, per) : col.fmt(v)),
      el('span', { className: 'what', textContent: col.label }),
      el('div', { className: 'mini' },
        el('span', {}, 'Winrate ', el('b', { textContent: s.winrate === null || s.winrate === undefined ? '—' : s.winrate.toFixed(0) + '%' })),
        el('span', {}, 'Trades ', el('b', { textContent: String(s.trades ?? 0) })),
        el('span', {}, 'PnL ', el('b', { className: cls(pnlOf(p, per).value), textContent: usd(pnlOf(p, per).value) }))));
    card.addEventListener('click', () => open(p));
    return card;
  }));
}

for (const b of document.querySelectorAll('.periods button')) b.addEventListener('click', () => {
  per = b.dataset.p;
  for (const x of document.querySelectorAll('.periods button')) x.classList.toggle('on', x === b);
  render();
});
$('minTrades').addEventListener('change', render);
$('refresh').addEventListener('click', load);
$('me').addEventListener('click', () => window.open(chrome.runtime.getURL('profile.html'), '_blank'));
setInterval(() => { if (!document.hidden) load(); }, 120000);
load();
