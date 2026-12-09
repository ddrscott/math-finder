// The app lives under askscottpierce.com/math-finder. Every URL goes through here.
export const BASE = '/math-finder';
export const url = (path = '/') => `${BASE}${path}`;
export const api = (path) => `${BASE}${path}`;
