// Player profile, points, streaks, badges and the leaderboard. Stored on this device (localStorage).
// Points: win +50, finished game +20 (win, loss or draw), daily visit +5, streak +10 for the first finished game of a new day in a row.
// The leaderboard's other players are demo players (seeded); there is no online play yet.

const KEY = 'vp-profile';

export const DEMO_PLAYERS = [
  { name: 'Rohan', city: 'Pune', points: 2340, streak: 9 },
  { name: 'Priya', city: 'Jaipur', points: 2110, streak: 6 },
  { name: 'Imran', city: 'Lucknow', points: 1980, streak: 4 },
  { name: 'Kavya', city: 'Indore', points: 1420, streak: 6 },
  { name: 'Arjun', city: 'Bhopal', points: 1150, streak: 5 },
  { name: 'Sneha', city: 'Kochi', points: 960, streak: 2 },
  { name: 'Dev', city: 'Patna', points: 410, streak: 1 },
  { name: 'Meera', city: 'Surat', points: 260, streak: 1 },
];

export const POINTS = { win: 50, finish: 20, daily: 5, streak: 10 };

const day = (d = new Date()) => d.toISOString().slice(0, 10);
const yesterday = () => day(new Date(Date.now() - 864e5));

export function loadProfile() {
  try { const v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch { return null; }
}
export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

export function newProfile(name) {
  return { name, demo: false, points: 0, wins: 0, games: 0, streak: 0, lastPlayDay: null, lastSeenDay: null, badges: [], created: day() };
}

// "Demo" account for judges and first looks: some history so the dashboard and leaderboard have something to show.
export function demoProfile() {
  return { name: 'Guest', demo: true, points: 480, wins: 2, games: 5, streak: 3, lastPlayDay: yesterday(), lastSeenDay: null, badges: ['Pehli jeet'], created: day() };
}

// Once a day on opening the app: +5.
export function dailyCheckIn(p) {
  if (!p || p.lastSeenDay === day()) return 0;
  p.lastSeenDay = day();
  p.points += POINTS.daily;
  saveProfile(p);
  return POINTS.daily;
}

// outcome: 'win' | 'loss' | 'draw' | 'family'
export function awardGame(p, outcome) {
  const lines = [];
  if (outcome === 'win') lines.push({ label: 'Jeet', pts: POINTS.win });
  lines.push({ label: 'Game poora kiya', pts: POINTS.finish });
  const today = day();
  if (p.lastPlayDay !== today) {
    p.streak = p.lastPlayDay === yesterday() ? p.streak + 1 : 1;
    if (p.streak >= 2) lines.push({ label: `Streak bonus · ${p.streak} din`, pts: POINTS.streak });
    p.lastPlayDay = today;
  }
  const total = lines.reduce((s, l) => s + l.pts, 0);
  const rankBefore = rankOf(p);
  p.points += total;
  p.games += 1;
  const badges = [];
  if (outcome === 'win') {
    p.wins += 1;
    if (p.wins === 1) badges.push('Pehli jeet');
    if (p.wins === 5) badges.push('5 jeet');
    if (p.wins === 10) badges.push('10 jeet');
  }
  if (p.streak === 7) badges.push('7 din streak');
  badges.forEach((b) => { if (!p.badges.includes(b)) p.badges.push(b); });
  saveProfile(p);
  return { lines, total, badges, rankBefore, rankAfter: rankOf(p) };
}

export function leaderboard(p) {
  const me = p ? [{ name: p.name, city: 'Aap', points: p.points, streak: p.streak, me: true }] : [];
  return [...DEMO_PLAYERS, ...me].sort((a, b) => b.points - a.points).map((x, i) => ({ ...x, rank: i + 1 }));
}

export function rankOf(p) {
  return leaderboard(p).find((x) => x.me)?.rank || null;
}

// Spoken summary: "Aap 7 number par hain, 480 points. Sneha aapse 480 point aage hain."
export function rankLine(p) {
  const list = leaderboard(p);
  const me = list.find((x) => x.me);
  if (!me) return '';
  const parts = [`Aap ${me.rank} number par hain, ${me.points} points ke saath.`];
  if (me.rank === 1) parts.push('Aap sabse aage hain!');
  else {
    const ahead = list[me.rank - 2];
    parts.push(`${ahead.name} aapse ${ahead.points - me.points} point aage hain.`);
  }
  return parts.join(' ');
}

export function initials(name) {
  return (name || '?').slice(0, 2).toUpperCase();
}
