const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];

/** Compact number format: 1.2K, 3.4M, 5.6B. */
export function fmt(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  let a = Math.abs(n);
  if (a < 1000) {
    if (a === 0) return '0';
    if (a < 10) return sign + a.toFixed(a < 1 ? 2 : digits);
    return sign + a.toFixed(a < 100 ? digits : 0);
  }
  let i = 0;
  while (a >= 1000 && i < SUFFIXES.length - 1) {
    a /= 1000;
    i++;
  }
  return sign + a.toFixed(a < 10 ? digits : a < 100 ? digits : 0) + SUFFIXES[i];
}

export function fmtMoney(n: number): string {
  return (n < 0 ? '-$' : '$') + fmt(Math.abs(n));
}

export function fmtDuration(sec: number): string {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
