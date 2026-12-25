// Seasonal themes: what exists and when each one is on. Pure data and date math,
// so tests can import it; js/theme.js puts the theme on the page and app.css
// holds its look under :root[data-theme="<id>"].
//
// from and to are both included, and compared with the player's own local date.

export const THEMES = [
  {
    id: 'new-year-2027',
    name: 'New Year’s',
    from: '2026-12-26',
    to: '2027-01-03',
    greeting: 'Happy New Year 2027',
    barColor: '#171B45', // the phone's browser bar, same as the page background
    confetti: {
      colors: ['#FFC83D', '#FFE9A8', '#FF8A3D', '#FF6FAE', '#5FD3DC', '#FFFFFF'],
      syms: ['+', '−', '×', '÷', '=', '★', '2027'],
    },
  },
];

export const themeById = (id) => THEMES.find(t => t.id === id) || null;

// The theme whose dates cover `date` ('YYYY-MM-DD'), or null.
export const themeOn = (date) => THEMES.find(t => t.from <= date && date <= t.to) || null;
