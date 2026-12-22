/**
 * Formatting that the web does with toLocale* in 'en-IN'. Written out so the result
 * does not depend on the phone's Intl data.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

/** 1234567.5 → "12,34,567.5" (Indian grouping, up to 3 decimals, like toLocaleString('en-IN')). */
export function inr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const negative = n < 0;
  const [whole, fraction] = Math.abs(Math.round(n * 1000) / 1000)
    .toFixed(3)
    .replace(/0+$/, '')
    .replace(/\.$/, '')
    .split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''}`;
}

export const rupees = (amount) => `₹${inr(amount)}`;

/** "2026-01-05" → "5 Jan"; empty → fallback (web: dayLabel). */
export function dayLabel(day, fallback = '–') {
  if (!day) return fallback;
  const [, m, d] = String(day).split('-').map(Number);
  if (!m || !d) return fallback;
  return `${d} ${MONTHS[m - 1]}`;
}

/** A date as "5 Jan" in the phone's time zone (toLocaleDateString('en-IN', { day, month: 'short' })). */
export function shortDate(iso) {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** A date as "5/1/2026" (toLocaleDateString('en-IN')). */
export function numericDate(iso) {
  const date = new Date(iso);
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
}

/** Today in India as YYYY-MM-DD (the web uses Intl with Asia/Kolkata). */
export function todayKey() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/** "Just now", "5m ago", "3h ago", or "5 Jan" (SellerNotifications timeAgo). */
export function timeAgo(iso) {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return shortDate(iso);
}

/** "09:00" → "09:00 AM", as Chrome shows an <input type="time">. */
export function clockLabel(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour).padStart(2, '0')}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}
