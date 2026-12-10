// "0.10.1" > "0.9.3": compare numerically, part by part.
export function cmpVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

// Changelog entries newer than `since` and up to `current`, newest first.
export const notesBetween = (changelog, since, current) =>
  changelog.filter((e) => cmpVersion(e.version, since) > 0 && cmpVersion(e.version, current) <= 0);
