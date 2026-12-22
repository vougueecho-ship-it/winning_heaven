/** Small PNG flag for admin UI (reliable vs emoji fonts). */
export function flagCdnUrl(code, size = 20) {
  const c = String(code || '')
    .trim()
    .toLowerCase();
  if (!/^[a-z]{2}$/.test(c)) return '';
  const w = Math.max(16, Number(size) || 20);
  const h = Math.round(w * 0.75);
  return `https://flagcdn.com/${w}x${h}/${c}.png`;
}

/** ISO 3166-1 alpha-2 → flag emoji (works in browser + Node). */
export function countryCodeToFlag(code) {
  const c = String(code || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(c) || c === 'XX' || c === 'T1') return '🌐';
  const points = [...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65);
  return String.fromCodePoint(...points);
}

export function countryDisplayName(code, locale = 'en') {
  const c = String(code || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return '';
  try {
    if (typeof Intl !== 'undefined' && Intl.DisplayNames) {
      return new Intl.DisplayNames(locale, { type: 'region' }).of(c) || c;
    }
  } catch {
    // ignore
  }
  return c;
}