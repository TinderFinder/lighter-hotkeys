// Lighter Hotkeys leaderboard server (Supabase Edge Function "lh").
// No accounts: a player IS a Lighter account. Joining proves ownership with a short Lighter auth token
// (signed by the player's API key inside the extension; the key never leaves the PC). The server checks it
// against Lighter, then hands back a random secret the extension keeps to send its trades afterwards.
// Actions (POST JSON): join, push, board, player, leave.
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false });
const LIGHTER = 'https://mainnet.zklighter.elliot.ai';
const DAY = 86400000;
const PERIODS: Record<string, number> = { d: 1, w: 7, m: 30, all: 0 };
const MAX_TRADES = 5000;

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (message: string, status = 400) => json({ error: message }, status);

async function sha256(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const newKey = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---------- input cleaning: only the fields the stats need, numbers checked ----------
type Trade = { symbol: string; side: string; size: number; entry: number; leverage: number | null; margin: number | null; openedAt: number; closedAt: number; before: number | null; pnl: number; market?: boolean };
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
function cleanTrades(list: unknown, from: number): Trade[] {
  if (!Array.isArray(list)) return [];
  const out: Trade[] = [];
  for (const t of list.slice(0, MAX_TRADES * 2)) {
    const o = t as Record<string, unknown>;
    const openedAt = num(o.openedAt), closedAt = num(o.closedAt), pnl = num(o.pnl);
    if (openedAt === null || closedAt === null || pnl === null || closedAt < openedAt || closedAt < from) continue;
    out.push({
      symbol: String(o.symbol ?? '?').slice(0, 16), side: o.side === 'short' ? 'short' : 'long',
      size: num(o.size) ?? 0, entry: num(o.entry) ?? 0, leverage: num(o.leverage), margin: num(o.margin),
      openedAt, closedAt, before: num(o.before), pnl, ...(typeof o.market === 'boolean' && { market: o.market }),
    });
  }
  return out.sort((a, b) => b.closedAt - a.closedAt).slice(0, MAX_TRADES);
}
function cleanSessions(list: unknown, from: number) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 5000).map((s) => s as Record<string, unknown>)
    .filter((s) => num(s.start) !== null && (s.end === undefined || num(s.end) !== null) && (num(s.start) as number) >= from)
    .map((s) => ({ start: s.start as number, ...(s.end !== undefined && { end: s.end as number }) }));
}
const cleanPseudo = (p: unknown) => String(p ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);

// ---------- stats per period ----------
function union(ts: Trade[]) {
  const iv = ts.map((t) => [t.openedAt, t.closedAt]).sort((a, b) => a[0] - b[0]);
  let total = 0, end = -Infinity;
  for (const [a, b] of iv) { if (b <= end) continue; total += b - Math.max(a, end); end = b; }
  return total;
}
function stats(all: Trade[], from: number) {
  const ts = all.filter((t) => t.closedAt >= from).sort((a, b) => a.closedAt - b.closedAt);
  const wins = ts.filter((t) => t.pnl > 0), losses = ts.filter((t) => t.pnl < 0);
  const pnl = ts.reduce((a, t) => a + t.pnl, 0);
  const first = [...ts].sort((a, b) => a.openedAt - b.openedAt)[0];
  const gain = wins.reduce((a, t) => a + t.pnl, 0), loss = -losses.reduce((a, t) => a + t.pnl, 0);
  let ws = 0, ls = 0, cw = 0, cl = 0;
  for (const t of ts) { cw = t.pnl > 0 ? cw + 1 : 0; cl = t.pnl < 0 ? cl + 1 : 0; ws = Math.max(ws, cw); ls = Math.max(ls, cl); }
  const days: Record<string, number> = {};
  for (const t of ts) { const k = new Date(t.closedAt).toISOString().slice(0, 10); days[k] = (days[k] || 0) + t.pnl; }
  const dv = Object.values(days);
  return {
    pnl, pct: first?.before && first.before > 0 ? (pnl / first.before) * 100 : null,
    trades: ts.length, wins: wins.length, losses: losses.length, winrate: ts.length ? (wins.length / ts.length) * 100 : null,
    volume: ts.reduce((a, t) => a + t.size * t.entry, 0), inTrade: union(ts),
    avgHold: ts.length ? ts.reduce((a, t) => a + (t.closedAt - t.openedAt), 0) / ts.length : null,
    best: ts.length ? Math.max(...ts.map((t) => t.pnl)) : null, worst: ts.length ? Math.min(...ts.map((t) => t.pnl)) : null,
    profitFactor: loss > 0 ? gain / loss : gain > 0 ? null : 0, winStreak: ws, lossStreak: ls,
    greenDays: dv.length ? (dv.filter((x) => x > 0).length / dv.length) * 100 : null, avgPnl: ts.length ? pnl / ts.length : null,
  };
}

// PnL read from Lighter (public endpoint): trade_pnl is cumulative, so a period = last value - value at its start.
async function lighterPnl(account: number, startFrom: number, now: number) {
  const get = async (res: string, fromMs: number, countBack: number) => {
    const u = `${LIGHTER}/api/v1/pnl?by=index&value=${account}&resolution=${res}&start_timestamp=${Math.floor(fromMs / 1000)}&end_timestamp=${Math.floor(now / 1000)}&count_back=${countBack}`;
    const j = await fetch(u).then((r) => r.json()).catch(() => null);
    return (j?.pnl || []).map((p: { timestamp: number; trade_pnl: number }) => ({ at: p.timestamp * 1000, v: Number(p.trade_pnl) || 0 })).sort((a: { at: number }, b: { at: number }) => a.at - b.at);
  };
  const daily = await get('1d', Math.max(startFrom, Date.UTC(2025, 0, 1)) - DAY, 2000);
  const hourly = await get('1h', now - 2 * DAY, 48);
  if (!daily.length) return {};
  const last = (hourly.length ? hourly : daily).at(-1).v;
  const at = (series: { at: number; v: number }[], t: number) => { let v = series[0].v; for (const p of series) if (p.at <= t) v = p.v; return v; };
  const out: Record<string, number> = {};
  for (const [k, d] of Object.entries(PERIODS)) {
    const from = d ? Math.max(now - d * DAY, startFrom) : startFrom;
    out[k] = last - (d === 1 && hourly.length ? at(hourly, from) : at(daily, from));
  }
  return out;
}

function allStats(trades: Trade[], sessions: { start: number; end?: number }[], startFrom: number, now: number) {
  const s: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(PERIODS)) s[k] = stats(trades, d ? Math.max(now - d * DAY, startFrom) : startFrom);
  const playTime = sessions.reduce((a, x) => a + Math.max(0, (x.end ?? now) - x.start), 0);
  const inTradeH = union(trades) / 3600000;
  return { ...s, playTime, level: 1 + Math.floor(Math.sqrt(trades.length / 5 + inTradeH)), firstAt: trades.length ? Math.min(...trades.map((t) => t.openedAt)) : null };
}

// ---------- ownership: the auth token must be valid at Lighter for this very account ----------
async function ownsAccount(account: number, token: string) {
  if (typeof token !== 'string' || token.split(':')[1] !== String(account)) return false;
  const r = await fetch(`${LIGHTER}/api/v1/withdraw/history?account_index=${account}`, { headers: { Authorization: token } }).then((x) => x.json()).catch(() => null);
  return r?.code === 200;
}
async function checkKey(account: number, key: unknown) {
  if (typeof key !== 'string') return null;
  const [p] = await sql`select * from lighter.players where account_index = ${account}`;
  return p && p.key_hash === (await sha256(key)) ? p : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return fail('POST only', 405);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.action !== 'string') return fail('bad request');
  const now = Date.now();
  const account = Number(body.account);
  try {
    switch (body.action) {
      case 'board': {
        const rows = await sql`select account_index, pseudo, joined_at, stats, verified, updated_at from lighter.players order by updated_at desc limit 500`;
        return json({ players: rows.map((r) => ({ account: Number(r.account_index), pseudo: r.pseudo, joinedAt: r.joined_at, stats: r.stats, verified: r.verified, updatedAt: r.updated_at })) });
      }
      case 'player': {
        const [r] = await sql`select account_index, pseudo, joined_at, start_from, trades, sessions, stats, verified, updated_at from lighter.players where account_index = ${account}`;
        if (!r) return fail('joueur inconnu', 404);
        return json({ account: Number(r.account_index), pseudo: r.pseudo, joinedAt: r.joined_at, startFrom: r.start_from, trades: r.trades, sessions: r.sessions, stats: r.stats, verified: r.verified, updatedAt: r.updated_at });
      }
      case 'join': {
        if (!Number.isSafeInteger(account) || account < 0) return fail('index de compte invalide');
        const pseudo = cleanPseudo(body.pseudo);
        if (pseudo.length < 2) return fail('pseudo trop court (2 caractères minimum)');
        if (!(await ownsAccount(account, body.authToken))) return fail('Lighter ne confirme pas que ce compte est à toi (clé API ?)', 403);
        const [taken] = await sql`select account_index from lighter.players where lower(pseudo) = lower(${pseudo}) and account_index <> ${account}`;
        if (taken) return fail('ce pseudo est déjà pris');
        const key = newKey(), hash = await sha256(key);
        const [old] = await sql`select * from lighter.players where account_index = ${account}`;
        const startFrom = body.fresh ? now : old ? new Date(old.start_from).getTime() : 0;
        const trades = body.fresh ? [] : cleanTrades([...(old?.trades || []), ...(body.trades || [])], startFrom);
        const sessions = body.fresh ? [] : cleanSessions([...(old?.sessions || []), ...(body.sessions || [])], startFrom);
        const dedup = dedupTrades(trades);
        const verified = await lighterPnl(account, startFrom, now);
        const st = allStats(dedup, sessions, startFrom, now);
        await sql`insert into lighter.players (account_index, pseudo, key_hash, start_from, trades, sessions, stats, verified, updated_at)
          values (${account}, ${pseudo}, ${hash}, ${new Date(startFrom)}, ${sql.json(dedup)}, ${sql.json(sessions)}, ${sql.json(st)}, ${sql.json(verified)}, now())
          on conflict (account_index) do update set pseudo = excluded.pseudo, key_hash = excluded.key_hash, start_from = excluded.start_from,
            trades = excluded.trades, sessions = excluded.sessions, stats = excluded.stats, verified = excluded.verified, updated_at = now()`;
        return json({ key, pseudo, startFrom, trades: dedup, sessions });
      }
      case 'push': {
        const p = await checkKey(account, body.key);
        if (!p) return fail('clé de joueur invalide : rejoins à nouveau le classement', 401);
        const startFrom = new Date(p.start_from).getTime();
        const trades = dedupTrades(cleanTrades(body.trades, startFrom));
        const sessions = cleanSessions(body.sessions, startFrom);
        const pseudo = body.pseudo === undefined ? p.pseudo : cleanPseudo(body.pseudo);
        if (pseudo.length < 2) return fail('pseudo trop court');
        if (pseudo.toLowerCase() !== String(p.pseudo).toLowerCase()) {
          const [taken] = await sql`select 1 from lighter.players where lower(pseudo) = lower(${pseudo}) and account_index <> ${account}`;
          if (taken) return fail('ce pseudo est déjà pris');
        }
        const verified = await lighterPnl(account, startFrom, now);
        const st = allStats(trades, sessions, startFrom, now);
        await sql`update lighter.players set pseudo = ${pseudo}, trades = ${sql.json(trades)}, sessions = ${sql.json(sessions)},
          stats = ${sql.json(st)}, verified = ${sql.json(verified)}, updated_at = now() where account_index = ${account}`;
        return json({ ok: true, pseudo });
      }
      case 'leave': {
        const p = await checkKey(account, body.key);
        if (!p) return fail('clé de joueur invalide', 401);
        await sql`delete from lighter.players where account_index = ${account}`;
        return json({ ok: true });
      }
      default: return fail('action inconnue');
    }
  } catch (e) {
    console.error(e);
    return fail('erreur serveur', 500);
  }
});

// same trade sent twice (two PCs, two tabs): keep one
function dedupTrades(ts: Trade[]) {
  const seen = new Set<string>();
  return ts.filter((t) => { const k = `${t.symbol}|${t.side}|${t.size}|${Math.round(t.closedAt / 5000)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
