// What the home page's News section says. To announce something, add an item at
// the top of the list: the newest one is also the headline under the top bar.
//
//   date   'YYYY-MM-DD', shown on the item
//   title  a few words; it has to stay true after the season ends
//   body   a sentence or two
//   theme  optional id from game/themes.js. Adds its dates and, while it's in
//          season, the on/off button.
//
// Only announce what's already built.

export const NEWS = [
  {
    date: '2026-12-25',
    title: 'New Year’s theme for 2027',
    body: 'A midnight sky, gold trim, and fireworks made of + − × ÷. The boards and numbers stay just the same.',
    theme: 'new-year-2027',
  },
];
