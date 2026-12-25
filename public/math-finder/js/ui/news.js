// The home page's news: a one-line headline under the top bar, and the News
// section it jumps to. The items are in js/news.js.

import { h } from '../dom.js';
import { todayStr } from '../base.js';
import { NEWS } from '../news.js';
import { themeById } from '../game/themes.js';
import { seasonTheme, themeButton } from '../theme.js';

const day = (date, opts = { month: 'long', day: 'numeric' }) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', opts);

export function newsStrip() {
  if (!NEWS.length) return null;
  return h('a', {
    class: 'news-strip', href: '#news', onclick: (e) => {
      e.preventDefault();
      const el = document.getElementById('news');
      el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    },
  }, h('span', { class: 'tag orange' }, 'News'), h('b', null, NEWS[0].title), h('span', { class: 'go', 'aria-hidden': 'true' }, '↓'));
}

function themeLine(t) {
  if (seasonTheme()?.id === t.id) return `It’s here through ${day(t.to)}. Not your thing? Switch it off below.`;
  if (todayStr() > t.to) return `It ran ${day(t.from)} to ${day(t.to)}.`;
  return `It turns on by itself ${day(t.from)} and goes away after ${day(t.to)}.`;
}

export function newsSection() {
  if (!NEWS.length) return null;
  return h('section', { 'aria-labelledby': 'news' },
    h('h2', { class: 'section-title', id: 'news', tabindex: -1 }, 'News'),
    h('div', { class: 'news-list' }, NEWS.map((n) => {
      const t = themeById(n.theme);
      return h('article', { class: 'card news-item' },
        h('time', { class: 'muted small', datetime: n.date }, day(n.date, { month: 'long', day: 'numeric', year: 'numeric' })),
        h('h3', null, n.title),
        h('p', null, n.body, t ? ` ${themeLine(t)}` : ''),
        t && seasonTheme()?.id === t.id ? themeButton() : null);
    })));
}
