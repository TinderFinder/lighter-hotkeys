// Leaderboard server (Supabase edge function). No account: the Lighter account is the identity.
export const BOARD_URL = 'https://apodhnwrhpvdvdvjwqdx.supabase.co/functions/v1/lh';
export async function boardApi(body) {
  const r = await fetch(BOARD_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new Error(j.error || 'serveur injoignable (HTTP ' + r.status + ')'); e.status = r.status; throw e; }
  return j;
}
