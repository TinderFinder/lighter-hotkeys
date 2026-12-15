// Pure order math. Returns integers scaled to the market decimals, as the signer expects.
const EPS = 1e-9;
const scale = (x, d) => x * 10 ** d;
const down = (x, d) => Math.floor(scale(x, d) + EPS);
const up = (x, d) => Math.ceil(scale(x, d) - EPS);
const near = (x, d) => Math.round(scale(x, d));

export const SIZE_BUFFER = 0.98; // 2 % kept free for fees and spread

// Live PnL at the price you could close at now (bid for a long, ask for a short).
// % is on the margin (size × entry / leverage), like a ROE.
export function positionPnl({ sign, size, entry, bid, ask, leverage }) {
  if (!(size > 0) || !(entry > 0)) return null;
  const exit = sign > 0 ? bid : ask;
  if (!(exit > 0)) return null;
  const usd = sign * size * (exit - entry);
  const margin = (size * entry) / (leverage > 0 ? leverage : 1);
  return { usd, pct: (usd / margin) * 100 };
}

// sizePct: share of the available capital put in each trade (1-100).
// SL in capitalPct mode = % of the whole capital lost if hit, whatever the share put in.
export const slGap = ({ ref, leverage, slMode, slValue, sizePct = 100 }) =>
  slMode === 'capitalPct' ? (ref * slValue) / 100 / leverage / (sizePct / 100) : slValue;

export function computeOrder({ side, bid, ask, balance, leverage, slMode, slValue, sizeDecimals, priceDecimals, minBase, sizePct = 100 }) {
  const long = side === 'long';
  const ref = long ? ask : bid;
  if (!(ref > 0)) return { ok: false, reason: 'pas de prix' };
  if (!(leverage > 0)) return { ok: false, reason: 'levier invalide' };
  if (!(balance > 0)) return { ok: false, reason: 'capital disponible nul' };
  if (!(slValue > 0)) return { ok: false, reason: 'SL invalide' };
  if (!(sizePct > 0 && sizePct <= 100)) return { ok: false, reason: '% misé invalide' };

  const size = (balance * (sizePct / 100) * leverage * SIZE_BUFFER) / ref;
  const baseAmount = down(size, sizeDecimals);
  if (baseAmount <= 0 || size < minBase) return { ok: false, reason: 'taille sous le minimum du marché' };

  const gap = slGap({ ref, leverage, slMode, slValue, sizePct });
  const sl = long ? ref - gap : ref + gap;
  if (!(sl > 0)) return { ok: false, reason: 'SL au-delà de zéro' };

  return {
    ok: true,
    baseAmount,
    price: near(ref, priceDecimals),
    slTrigger: near(sl, priceDecimals),
    // worst acceptable prices: loose side of the book
    entryLimit: long ? up(ref * 1.01, priceDecimals) : down(ref * 0.99, priceDecimals),
    slPrice: long ? down(sl * 0.99, priceDecimals) : up(sl * 1.01, priceDecimals),
  };
}

// Fast SL (done by the extension, on top of Lighter's SL which waits for the mark price):
// the book has reached the SL level. Long: best bid at or under it. Short: best ask at or over it.
export function fastSlHit(watch, sign, tick) {
  if (!watch || !tick || !(watch.trigger > 0)) return false;
  if ((watch.side === 'long') !== (sign > 0)) return false; // not the position we set it for
  return watch.side === 'long' ? tick.bid > 0 && tick.bid <= watch.trigger : tick.ask > 0 && tick.ask >= watch.trigger;
}
