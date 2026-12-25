// Puts the season's theme on the page. It's only this device's paint: nothing
// about it goes to the server, so players in one room can each have it on or off.
//
// Turning a theme off is remembered per theme, so the next season's still shows.
// ?theme=<id> tries a theme outside its dates, for this tab only; ?theme=none
// goes back to the calendar.

import { h } from './dom.js';
import { todayStr } from './base.js';
import { get, set } from './store.js';
import { themeById, themeOn } from './game/themes.js';

const TRY = 'math-finder-try-theme';
const plainBar = document.querySelector('meta[name="theme-color"]')?.content;

function tryId() {
  try {
    const asked = new URLSearchParams(location.search).get('theme');
    if (asked) sessionStorage.setItem(TRY, asked);
    return sessionStorage.getItem(TRY);
  } catch { return null; }
}

// The theme in season now, whether or not the player has it on.
export const seasonTheme = () => themeById(tryId()) || themeOn(todayStr());

// The theme the player is looking at, or null.
export function currentTheme() {
  const t = seasonTheme();
  return t && !get(`theme-off-${t.id}`) ? t : null;
}

export function applyTheme() {
  const t = currentTheme();
  if (t) document.documentElement.dataset.theme = t.id;
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t ? t.barColor : plainBar);
}

// On/off button, or null when nothing is in season.
export function themeButton() {
  const t = seasonTheme();
  if (!t) return null;
  const b = h('button', { class: 'btn sm', type: 'button', title: 'Only changes how it looks on this device' });
  const sync = () => {
    const on = currentTheme()?.id === t.id;
    b.textContent = `🎆 ${t.name} theme: ${on ? 'on' : 'off'}`;
    b.setAttribute('aria-pressed', String(on));
  };
  b.addEventListener('click', () => { set(`theme-off-${t.id}`, !get(`theme-off-${t.id}`)); applyTheme(); sync(); });
  sync();
  return b;
}
