// Rolling-window action counter. Lighter Standard: 60 requests per rolling minute.
export const RED_AT = 50;

export function createCounter(windowMs = 60000) {
  const stamps = [];
  const prune = (now) => { while (stamps.length && now - stamps[0] >= windowMs) stamps.shift(); };
  return {
    add(n = 1, now = Date.now()) { for (let i = 0; i < n; i++) stamps.push(now); },
    count(now = Date.now()) { prune(now); return stamps.length; },
    level(now = Date.now()) { return this.count(now) >= RED_AT ? 'red' : 'ok'; },
    // persisted across reloads / shared between tabs
    list() { return stamps.slice(); },
    set(arr) { stamps.length = 0; stamps.push(...arr.filter(Number.isFinite).sort((a, b) => a - b)); },
  };
}
