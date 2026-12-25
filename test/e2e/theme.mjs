// Browser check for seasonal themes: New Year's turns on and off by date, the
// player's switch works and sticks, the News headline reaches the News section,
// and two players share a race with the theme on for one and off for the other.
// Needs `npm run dev` and Playwright, like join-name.mjs; runs headless:
//
//   node test/e2e/theme.mjs [http://localhost:8787/math-finder] [folder for screenshots]
import { generatePuzzle } from '../../public/math-finder/js/game/puzzle.js';

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const { createRequire } = await import('node:module');
  const { execSync } = await import('node:child_process');
  ({ chromium } = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'));
}

const BASE = process.argv[2] || 'http://localhost:8787/math-finder';
const SHOTS = process.argv[3];
const ID = 'new-year-2027';
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const browser = await chromium.launch({ headless: true });
const errors = [];
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const open = async (opts = phone, at) => {
  const page = await (await browser.newContext(opts)).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  if (at) await page.clock.install({ time: new Date(at) });
  return page;
};
const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme || null);
const shot = async (page, name, opts) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, ...opts }); };

try {
  // ---- by date, in the player's own time zone ----
  for (const [at, want] of [['2026-12-25T23:58:00', null], ['2026-12-26T00:01:00', ID], ['2027-01-03T23:50:00', ID], ['2027-01-04T00:01:00', null]]) {
    const p = await open(phone, at);
    await p.goto(`${BASE}/`);
    await p.locator('#news').waitFor();
    assert(await theme(p) === want, `${at}: theme is ${await theme(p)}, not ${want}`);
    assert(await p.locator('.news-item button').count() === (want ? 1 : 0), `${at}: on/off button`);
    if (at.startsWith('2027-01-04')) await shot(p, 'phone-after-season');
    await p.context().close();
  }

  // ---- the switch, and the way to it ----
  for (const [name, opts] of [['phone', phone], ['desktop', { viewport: { width: 1280, height: 860 } }]]) {
    const p = await open(opts, '2026-12-31T20:00:00');
    await p.goto(`${BASE}/`);
    await p.waitForTimeout(600);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: page scrolls sideways`);
    await shot(p, `${name}-home`);
    await shot(p, `${name}-home-full`, { fullPage: true });
    await p.locator('.news-strip').click();
    await p.waitForTimeout(900);
    assert(await p.locator('#news').evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight; }), `${name}: headline didn't reach the news`);
    await shot(p, `${name}-news`);
    await p.locator('.news-item button').click();
    assert(await theme(p) === null, `${name}: switch didn't turn it off`);
    await p.reload();
    await p.locator('#news').waitFor();
    assert(await theme(p) === null, `${name}: off didn't stick`);
    await shot(p, `${name}-off`);
    await p.locator('.news-item button').click();
    assert(await theme(p) === ID, `${name}: switch didn't turn it back on`);
    await p.context().close();
  }

  // ---- one race, theme on for the host and off for the guest ----
  const host = await open(), guest = await open();
  await host.goto(`${BASE}/?theme=${ID}`);
  await host.locator('input[aria-label="Your name"]').fill('Host');
  await host.getByRole('button', { name: 'Start a room' }).click();
  await host.waitForURL(/\/r\//);
  const code = host.url().split('/r/')[1];
  await guest.goto(`${BASE}/r/${code}?theme=${ID}`);
  await guest.locator('.modal input').fill('Guest');
  await guest.getByRole('button', { name: 'Let’s play!' }).click();
  await guest.getByRole('button', { name: /theme: on/ }).click();
  assert(await theme(host) === ID && await theme(guest) === null, 'one on, one off');
  await host.locator('.chip', { hasText: '6×6' }).click();
  await host.locator('input[aria-label="Puzzle seed"]').fill('NEWYEAR');
  await guest.locator('input[aria-label="Puzzle seed"][value="NEWYEAR"]').waitFor();
  await shot(host, 'phone-lobby', { fullPage: true });
  await host.getByRole('button', { name: /^Start!/ }).click();
  await host.waitForFunction(() => document.querySelector('.board') && !document.querySelector('.board.masked, .board.locked'), null, { timeout: 15000 });

  const cells = (p) => p.locator('.board .cell').allTextContents();
  const nums = await cells(host);
  assert(JSON.stringify(nums) === JSON.stringify(await cells(guest)), 'boards differ');
  const level = 1;
  const puzzle = generatePuzzle({ seed: 'NEWYEAR', size: 6, ops: ['+'], level });
  assert(JSON.stringify(puzzle.grid.flat().map(String)) === JSON.stringify(nums), 'not the board this check expected');
  const circle = async (p, bond) => {
    for (const [r, c] of [bond.cells[0], bond.cells.at(-1)]) await p.locator('.board .cell').nth(r * 6 + c).click();
  };
  const [one, two] = [puzzle.bonds[0], puzzle.bonds.at(-1)];
  await circle(host, one);
  await circle(guest, two);
  const rings = (p) => p.locator('.ring:not(.pending):not(.live):not(.peerline)').evaluateAll(els => els.map(e => e.getAttribute('stroke')).sort());
  for (const p of [host, guest]) await p.waitForFunction(() => document.querySelectorAll('.slot.got').length === 2, null, { timeout: 5000 });
  assert(JSON.stringify(await rings(host)) === JSON.stringify(await rings(guest)), 'players see different circles');
  await host.waitForTimeout(700);
  await shot(host, 'phone-race-theme-on');
  await shot(guest, 'phone-race-theme-off');

  // tiles look the same either way
  const tile = (p) => p.locator('.board .cell > i').first().evaluate(e => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.borderColor, s.fontSize].join(); });
  assert(await tile(host) === await tile(guest), 'tiles differ between themes');

  assert(!errors.length, errors.join('; '));
  console.log(`ok: dates, switch, and room ${code} with the theme on and off`);
} catch (e) {
  console.error('FAIL', e.message, errors.join('; '));
  process.exitCode = 1;
} finally {
  await browser.close();
}
