// The app lives under askscottpierce.com/math-finder. Every URL goes through here.
export const BASE = '/math-finder';
export const url = (path = '/') => `${BASE}${path}`;
export const api = (path) => `${BASE}${path}`;

// The player's own local date, 'YYYY-MM-DD'.
export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
