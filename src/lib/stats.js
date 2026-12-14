// Small statistics toolkit for the pilot study page. Pure functions, no dependencies.

// mulberry32: seeded random numbers, so sample data and bootstrap intervals are reproducible
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const normal = (rand, mu = 0, sd = 1) => {
  const u = Math.max(1e-12, rand()), v = rand();
  return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(xs, q) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

export function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// Cohen's weighted kappa for k ordered categories (0..k-1). Quadratic weights by default.
export function weightedKappa(a, b, k = 3, weights = "quadratic") {
  const n = a.length;
  if (!n) return { kappa: null, matrix: [] };
  const O = Array.from({ length: k }, () => Array(k).fill(0));
  a.forEach((x, i) => O[x][b[i]]++);
  const ra = O.map((r) => r.reduce((s, v) => s + v, 0));
  const cb = O[0].map((_, j) => O.reduce((s, r) => s + r[j], 0));
  const w = (i, j) => (weights === "linear" ? Math.abs(i - j) / (k - 1) : ((i - j) / (k - 1)) ** 2);
  let num = 0, den = 0;
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { num += w(i, j) * O[i][j]; den += w(i, j) * (ra[i] * cb[j]) / n; }
  return { kappa: den ? 1 - num / den : 1, matrix: O, agree: O.reduce((s, r, i) => s + r[i], 0) / n };
}

// Percentile bootstrap: resample rows with replacement, recompute stat, take the 2.5% and 97.5% points.
export function bootstrap(rows, stat, reps = 1000, seed = 7) {
  const rand = rng(seed), out = [];
  for (let r = 0; r < reps; r++) {
    const sample = rows.map(() => rows[Math.floor(rand() * rows.length)]);
    const v = stat(sample);
    if (v != null && isFinite(v)) out.push(v);
  }
  return out.length ? [quantile(out, 0.025), quantile(out, 0.975)] : null;
}
