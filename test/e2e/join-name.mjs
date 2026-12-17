// Browser check: a second player joins someone else's room, names themself in
// the "What's your name?" prompt, then renames from the lobby. The host must
// see every name. Needs `npm run dev` and Playwright (`npx playwright install
// chromium` once); runs headless:
//
//   node test/e2e/join-name.mjs [http://localhost:8787/math-finder]
//
// Not a vitest file: vitest has no browser here, and the bug it guards (the
// lobby rename read `.value` off a <span>) only shows up in a real DOM.
let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const { createRequire } = await import('node:module');
  const { execSync } = await import('node:child_process');
  ({ chromium } = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'));
}

const BASE = process.argv[2] || 'http://localhost:8787/math-finder';
const browser = await chromium.launch({ headless: true });
const phone = { viewport: { width: 420, height: 860 }, isMobile: true, hasTouch: true };
const host = await (await browser.newContext(phone)).newPage();
const guest = await (await browser.newContext(phone)).newPage();
const errors = [];
guest.on('pageerror', (e) => errors.push(e.message));

const hostSees = () => host.locator('.players .pchip').evaluateAll(els => els.map(e => e.textContent));
const expectHostSees = async (name) => {
  for (let i = 0; i < 20; i++) { if ((await hostSees()).some(t => t.includes(name))) return; await host.waitForTimeout(100); }
  throw new Error(`host never saw "${name}": ${JSON.stringify(await hostSees())} ${errors.join('; ')}`);
};

try {
  await host.goto(`${BASE}/`);
  await host.locator('input[aria-label="Your name"]').fill('Host');
  await host.getByRole('button', { name: 'Start a room' }).click();
  await host.waitForURL(/\/r\//);
  const code = host.url().split('/r/')[1];

  // fresh browser, invite link: the name prompt comes first
  await guest.goto(`${BASE}/r/${code}`);
  await guest.locator('.modal input').fill('Friendo');
  await guest.getByRole('button', { name: 'Let’s play!' }).click();
  await expectHostSees('Friendo');

  // rename in the lobby, saved with Enter
  await guest.locator('.players input').fill('Buddy');
  await guest.locator('.players input').press('Enter');
  await expectHostSees('Buddy');

  // and saved by tapping away
  await guest.locator('.players input').fill('Pal');
  await guest.locator('h2').first().click();
  await expectHostSees('Pal');

  // it sticks for next time
  const saved = await guest.evaluate(() => JSON.parse(localStorage.getItem('math-finder-name')));
  if (saved !== 'Pal') throw new Error(`saved name is ${saved}`);
  if (errors.length) throw new Error(errors.join('; '));
  console.log(`ok: room ${code}, host sees ${JSON.stringify(await hostSees())}`);
} catch (e) {
  console.error('FAIL', e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
