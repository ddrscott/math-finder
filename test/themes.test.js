import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { THEMES, themeOn, themeById } from '../public/math-finder/js/game/themes.js';
import { NEWS } from '../public/math-finder/js/news.js';

describe('seasonal themes', () => {
  it('New Year’s is on December 26 through January 3, and off either side', () => {
    expect(themeOn('2026-12-25')).toBe(null);
    for (const d of ['2026-12-26', '2026-12-31', '2027-01-01', '2027-01-03']) expect(themeOn(d)?.id).toBe('new-year-2027');
    expect(themeOn('2027-01-04')).toBe(null);
    expect(themeOn('2027-12-31')).toBe(null);
  });

  it('every theme has a look in app.css and dates that don’t overlap another', () => {
    const css = readFileSync(new URL('../public/math-finder/app.css', import.meta.url), 'utf8');
    for (const t of THEMES) {
      expect(css).toContain(`[data-theme="${t.id}"]`);
      expect(t.from <= t.to).toBe(true);
      expect(THEMES.filter(o => o.from <= t.to && t.from <= o.to)).toEqual([t]);
    }
  });

  it('news is newest first and only points at themes that exist', () => {
    const dates = NEWS.map(n => n.date);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const n of NEWS) if (n.theme) expect(themeById(n.theme)).not.toBe(null);
  });
});
