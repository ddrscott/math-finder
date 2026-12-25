Live at https://askscottpierce.com/math-finder

# Math Finder

A word search made of numbers. Circle every straight line that makes a true
equation (`4 3 7` → `4 + 3 = 7`) before the clock, or your friends, beat you to it.
Built for all ages: big tiles, drag *or* tap-tap *or* keyboard, no reading required
to play.

## What's in it

| Route | What it is |
|---|---|
| `/math-finder/` | Home: start or join a room, today's daily, solo presets |
| `/math-finder/r/CODE` | A multiplayer room (up to 8 players) |
| `/math-finder/play?seed=…&size=…&ops=…&level=…` | Solo speed run on a seeded board |
| `/math-finder/daily` | Today's puzzle, same for everyone, with a leaderboard |
| `/math-finder/classic` | The original printable worksheet, with an answer key page |
| `/math-finder/rush?op=…&level=…&mode=zen` | Rush (or Zen): an endless board, for a high score |
| `/math-finder/album` | Your lifetime collection: a sticker for every math fact found |

**Math:** plus, minus, times, or divide, one per board, or the one mix: **+×**
(`ops=am`), with both sums and times facts on the board. Other mixes were tried
and dropped: with 5 1 5 and 5 1 4 side by side you can't tell which sign a line
is supposed to use. + and × don't clash that way, and a line like 2 2 4 that
reads both ways is one equation either way. Sums line up by accident, so the mix
plants × twice as often. Old links with other op sets (`ops=as`) keep the first. Easy (sums to 10), Medium (sums
to 20, 9× tables), Hard (big numbers, 12× tables). A sum can be as long as the
line: 1 1 1 1 4 counts as 1 + 1 + 1 + 1 = 4 at every level. Times chains the same
way (2 2 2 8 is 2 × 2 × 2 = 8, 2 3 4 24 is 2 × 3 × 4 = 24), and 1 is a real
factor: 1 7 7 is 1 × 7 = 7. Minus and divide stay two numbers and an answer. Boards that come out
crowded with accidental sums get replanted with fewer, so a board tops out at
about a third of its cells.

**Rooms:** the host picks a mode, the clock, board size, math, difficulty, and an
optional seed.
- *Race* (the default): one shared board. The first player to circle a bond owns
  it, everyone sees it go with the finder's name on it, and nobody else can take
  it. Scarcity is the fun. The round ends when the board is cleared.
- *Side by side*: everyone collects their own copy of every bond. Rivals' circles
  stay hidden until the results. Clearing the board earns 50 + 1 per second left.
- *Speed run* clock: no timer. Side by side, the first to clear the board wins.
- Mode ids on the wire are `race` and `side`. Before 2026-12-11 they were `claim`
  (shared) and `race` (side by side); `claim` is still read as `race`.
- In a Race you see everyone's pointer and drag live, with their name on it.
  Pointers are relayed and never stored, and only in a shared race: side by
  side, they would give away where a rival is circling.
- When a round ends, the board holds for 2.5 s ("Time's up!", "Board cleared!")
  so everyone sees the last circle land, then the missed bonds are revealed and
  the results card opens.
- Results declare a winner, rank everyone, and hand out awards (Quick Draw, On
  Fire, Sharpshooter, …). Wins count up per player across rounds. The host can
  run it back (a fixed seed replays the exact board) or change settings.
- Phones can drop and come back: the room recognizes your tab by a token and
  gives you your seat, score, and (if you were host) the crown back.
- First time in a room (say, from an invite link), you're asked "What's your
  name?" with a dice button for a random one, before you take a seat.
  `math-finder-named` in localStorage remembers that you've chosen.

**Help:** the `?` button in every top bar opens a four-step walkthrough on a 3×3
board (`js/ui/help.js`): a ghost pointer shows the drag on 3 2 5, you do it, then
you find the other three. It's loaded on demand.

**Seasonal themes:** New Year's 2027 (`new-year-2027`) is the first. It's on December
26, 2026 through January 3, 2027, by the player's own local date, then the everyday
look comes back by itself. A "New Year's theme: on/off" button sits in the News
section and the room lobby while it's in season, and the choice is kept per device
and per theme.
- A theme repaints the page around the game (background, text on it, shadows,
  confetti). Tiles, rings, and player colors never change. It's all in the browser
  and nothing goes over the wire, so players in one room can each have it on or off.
- To add one: dates and confetti in `js/game/themes.js`, its look in `app.css` under
  `[data-theme="<id>"]`, and a news item. Dates can't overlap another theme's.
- `?theme=new-year-2027` tries it outside its dates, for that tab; `?theme=none`
  goes back to the calendar.

**News:** the home page has a one-line headline under the top bar that jumps to the
News section below the game cards. To post something, add an item at the top of the
list in `js/news.js`. Only announce what's already built.

**Rush:** an endless 7×7 board, one kind of math (or the +× mix). Circle a line and its numbers
pop out, the numbers above fall, and new ones roll in from the top.
- Points: how many numbers × the biggest one (2 + 5 = 7 is 3 × 7 = 21; 9 − 5 = 4
  is 3 × 9 = 27), times the quick-find combo.
- Rush starts at 60 s. A find adds 2 s plus 1 s per number past three, capped at
  2 minutes on the clock; a hint costs 5 s. *Zen* has no clock and a
  Stop button.
- The board never runs dry: there are always at least 3 lines to find. A clear
  always leaves a straight run of empty cells at the top (a column's top, or one
  cell in each of the row's or diagonal's columns), so the refill plants a fresh
  line there. If that's not enough, each new number is picked to complete the
  most lines, and as a last resort the whole top row rolls in fresh with room
  for two more. Times and divide boards need that; plus rarely does.
- Seeded like everything else: the same seed and the same finds make the same
  boards. Engine in `js/game/rush.js` (`test/rush.test.js` clears 300 lines per
  op and level and checks the floor), page in `js/views/rush.js`.
- High scores are per math type and difficulty (`math-finder-hi-rush-<op>-L<n>`)
  and sync with an account, higher wins.

**Progress and accounts:** everything a player earns (album stickers, stats, solo
and daily best times, their name) is saved in localStorage first, and the app asks
the browser to keep that storage (`navigator.storage.persist()`). Signing in is
optional and copies it to the server, so it survives a cleared browser and follows
the player to other devices.
- Sign in with an emailed 6-digit code (the email also has a one-tap link to
  `/math-finder/?email=…&code=…`, which the page submits from JavaScript so mail
  scanners can't burn it) or with Google. No passwords, no allow list. Codes are
  limited per address and per IP so the form can't be used to spam people.
- The "Save your progress" card is on the home and album pages
  (`js/ui/signin.js`); `js/account.js` holds the session and syncs.
- Sync: each browser keeps its own counters, and the account keeps one slot per
  browser (`math-finder-uid`). Totals are the sum of the slots, so a phone and a
  tablet add up, and a repeat sync never double counts because a slot only grows.
  Best times keep the faster one. Rules and limits are in
  `public/math-finder/js/game/progress.js`, shared by browser and Worker and
  tested in `test/progress.test.js`. A change syncs 1.5 s after it happens.
- Signing out keeps what was played on this device and drops the rest from view.
- Server: `src/auth.js` (codes, sessions, Google), `src/progress.js`
  (`POST /api/progress`), D1 database `math-finder-auth` (schema in
  `migrations/`). Session cookie `mf_sid`, `Path=/math-finder`, 30 days. POSTs
  from another origin are refused.

**Scoring:** + 10, − 15, × 20, ÷ 25, plus 5 per extra number. Finding again within
7 seconds builds a combo up to ×2. A wrong circle costs nothing in any mode (no
time, no cool-down, no broken combo): it's usually a slip of the finger. Only a burst (3 wrong circles inside 3 s, which
looks like random dragging) dims the board for a 2 s cool-down. Hints add 10 s. With **✨ Auto-hints** turned on (a button under
every board, off by default, kept per device), 5 s with no find makes the start of an
equation glow for free (`idleHinter`), pointing at the same one until it's found. Rules live in
`public/math-finder/js/game/scoring.js`.

**Seeds:** a puzzle is a pure function of `seed + size + ops + level`. Same inputs,
same board, on every device and on the server. Share a link and your friend plays
your exact board. Solo runs remember your best time and splits per board, so a
retry shows live ahead/behind.

## How it's built

Cloudflare Worker + Durable Objects, plain ES modules, **no build step**.

- `public/math-finder/js/game/` is the shared engine (seeded RNG, puzzle generator,
  scoring). The browser imports it to draw boards and check circles instantly, and
  the Worker imports the very same files to referee. Never fork it.
  All puzzle randomness flows through `makeRng()`. `Math.random()` must never
  touch generation.
- `src/index.js`: Worker entry. Owns only `/math-finder/*`; static files are served
  by the assets binding before the Worker runs.
- `src/room.js`: `GameRoom` Durable Object, one per 4-letter room code. WebSocket
  Hibernation API, state in DO storage, round timer is a storage alarm, so a room
  can sleep mid-round. Clients run their own clocks from the server's
  `startAt`/`endAt`.
- `src/logic.js`: room rules as pure functions (`tryFind`, `endRound`, `viewFor`, …),
  unit tested without a DO.
- `src/auth.js`, `src/progress.js`: accounts and progress sync, on D1 (see above).
- `src/daily.js`: `DailyBoard` Durable Object, one per date. A submission lists every
  bond found; the server rebuilds the day's puzzle and only accepts a full clear.
  Times are client-reported, so it's a friendly board, not anti-cheat.
- `public/math-finder/js/views/`: one module per route; `js/app.js` is the router.

### Wire protocol (JSON over WebSocket)

- client → server: `name`, `settings` (host), `start` (host), `find {a,b}`,
  `end` (host), `lobby` (host), `emote`, `cur {p, a, b}` (pointer in board units
  and the drag in progress, or `p: null`; ~12 a second), `ping`
- server → client: `welcome {pid, token}`, `state` (per-player view; side-by-side finds of
  others are withheld), `found` (round time in `at`; side by side, rivals get no `key`), `nope {reason}`, `emote`, `cur {pid, p, a, b}` (shared race only), `pong`

## Develop

```sh
npm install
npm run dev      # wrangler dev → http://localhost:8787/math-finder/
npm test         # vitest: puzzle engine, scoring, room rules
npm run deploy   # wrangler deploy
```

`test/e2e/join-name.mjs` is a headless browser check (Playwright) that a second
player joining a room can name themself and rename in the lobby, with the host
seeing it: `node test/e2e/join-name.mjs http://localhost:8787/math-finder`
against `npm run dev`. Run it when the room page's name handling changes.

`test/e2e/theme.mjs` runs the same way: the theme's dates, its on/off button, and a
two-player race with it on for one and off for the other. Run it when themes, news,
or the page colors change.

Test at `/math-finder/`, not `/`. For accounts, `.dev.vars` needs
`DEV_LOGIN_CODES=1` (the code shows up in the sign-in box instead of being
emailed), and the local database needs its schema once:
`npx wrangler d1 migrations apply math-finder-auth --local`. Restart
`wrangler dev` after adding files, or new ones are served as the HTML shell.

Before a deploy that adds a migration, apply it to production:
`npx wrangler d1 migrations apply math-finder-auth --remote`.

### CI and dependency updates

CI (`.github/workflows/ci.yml`) runs the tests and a dry-run deploy on every PR and
push to `main`. Dependabot opens PRs for security fixes only, and patch and minor
ones merge themselves when CI passes. Majors wait for a person. Merging doesn't
deploy, so fixes go live with the next `npm run deploy`.

### Google sign-in

"Continue with Google" shows only when `GOOGLE_CLIENT_ID` (a var in
`wrangler.jsonc`) and the `GOOGLE_CLIENT_SECRET` secret are both set. In the Google
Cloud console, make an OAuth client (type Web application) with the redirect URI
`https://askscottpierce.com/math-finder/api/auth/google/callback` (add
`http://localhost:8790/math-finder/api/auth/google/callback` for dev), put its ID in
`wrangler.jsonc`, and run `npx wrangler secret put GOOGLE_CLIENT_SECRET`. The app
asks Google only for `openid email`. A Node 22 script can join a room as a second
player with the global `WebSocket` (see `test/logic.test.js` for the rules it
must follow).

## The askscottpierce.com subpath setup

The app is its own Worker attached by two zone routes, `askscottpierce.com/math-finder`
and `askscottpierce.com/math-finder/*`, with no workers.dev URL. Static files sit
at their URL path under `public/math-finder/`; `public/index.html` is the single-page
shell (served by SPA fallback for every route). `localStorage` keys are prefixed
`math-finder-` because the origin is shared with other apps.

The places that hard-code `/math-finder`:

1. `public/math-finder/js/base.js`: `BASE`
2. `src/index.js` and `src/auth.js`: `BASE` (auth also uses it for the cookie path and links)
3. `wrangler.jsonc`: `routes` and `run_worker_first`
4. `public/index.html`: asset and manifest links (plus `manifest.webmanifest`)

Analytics: the zone's Cloudflare Web Analytics (automatic); the app has no analytics code.

## History

Math Finder started as a printable number-bond word search for Scott's kids
(jQuery, then Parcel/React, on GitHub Pages and Vercel). Version 2 rebuilt it as
a multiplayer game; the original lives on at `/classic`.
