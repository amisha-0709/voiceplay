// Ludo: you (green) vs computer (red), played entirely by voice.
import { has, firstNumber, ordinal } from './nlu.js';

// 52-cell outer track on a 15x15 grid, starting at green's start square.
export const TRACK = (() => {
  const p = [];
  for (let c = 1; c <= 5; c++) p.push([6, c]);
  for (let r = 5; r >= 0; r--) p.push([r, 6]);
  p.push([0, 7]);
  for (let r = 0; r <= 5; r++) p.push([r, 8]);
  for (let c = 9; c <= 14; c++) p.push([6, c]);
  p.push([7, 14]);
  for (let c = 14; c >= 9; c--) p.push([8, c]);
  for (let r = 9; r <= 14; r++) p.push([r, 8]);
  p.push([14, 7]);
  for (let r = 14; r >= 9; r--) p.push([r, 6]);
  for (let c = 5; c >= 0; c--) p.push([8, c]);
  p.push([7, 0]);
  p.push([6, 0]);
  return p;
})();

export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const FINISH = 56; // relative steps: 0-50 track, 51-55 home column, 56 home
export const PLAYERS = {
  green: { start: 0, homeCol: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]], yard: [[2, 2], [2, 3], [3, 2], [3, 3]], name: 'Aap' },
  red: { start: 26, homeCol: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]], yard: [[11, 11], [11, 12], [12, 11], [12, 12]], name: 'Computer' },
};

export class Ludo {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.tokens = { green: [-1, -1, -1, -1], red: [-1, -1, -1, -1] };
    this.turn = 'green';
    this.dice = null;
    this.phase = 'roll'; // roll | choose | over
    this.options = [];
    this.winner = null;
  }

  abs(color, rel) { return rel < 0 || rel > 50 ? null : (PLAYERS[color].start + rel) % 52; }

  legalMoves(color, roll) {
    const res = [];
    this.tokens[color].forEach((rel, i) => {
      if (rel === FINISH) return;
      if (rel === -1) { if (roll === 6) res.push({ token: i, to: 0 }); return; }
      if (rel + roll <= FINISH) res.push({ token: i, to: rel + roll });
    });
    return res.map((m) => ({ ...m, captures: this.captureAt(color, m.to) }));
  }

  captureAt(color, rel) {
    const a = this.abs(color, rel);
    if (a === null || SAFE.has(a)) return [];
    const opp = color === 'green' ? 'red' : 'green';
    return this.tokens[opp].map((r, i) => (this.abs(opp, r) === a ? i : -1)).filter((i) => i >= 0);
  }

  inDanger(color, i) {
    const a = this.abs(color, this.tokens[color][i]);
    if (a === null || SAFE.has(a)) return false;
    const opp = color === 'green' ? 'red' : 'green';
    return this.tokens[opp].some((r) => {
      const oa = this.abs(opp, r);
      if (oa === null) return false;
      const dist = (a - oa + 52) % 52;
      return dist >= 1 && dist <= 6;
    });
  }

  roll(forced) {
    this.dice = forced || 1 + Math.floor(this.rng() * 6);
    this.options = this.legalMoves(this.turn, this.dice);
    this.phase = 'choose';
    return { dice: this.dice, options: this.options };
  }

  apply(move) {
    const color = this.turn;
    const opp = color === 'green' ? 'red' : 'green';
    this.tokens[color][move.token] = move.to;
    move.captures.forEach((i) => { this.tokens[opp][i] = -1; });
    const events = [];
    if (move.captures.length) events.push('capture');
    if (move.to === FINISH) events.push('home');
    else if (move.to <= 50 && SAFE.has(this.abs(color, move.to))) events.push('safe');
    if (this.tokens[color].every((r) => r === FINISH)) { this.winner = color; this.phase = 'over'; return events; }
    this.endTurn(this.dice === 6 || move.captures.length > 0);
    return events;
  }

  endTurn(extra) {
    if (!extra) this.turn = this.turn === 'green' ? 'red' : 'green';
    this.phase = 'roll';
    this.options = [];
  }

  toJSON() { return { tokens: this.tokens, turn: this.turn, dice: this.dice, phase: this.phase, winner: this.winner }; }
  static fromJSON(d) {
    const g = new Ludo();
    Object.assign(g, { tokens: d.tokens, turn: d.turn, dice: d.dice, phase: d.phase, winner: d.winner });
    if (g.phase === 'choose') g.options = g.legalMoves(g.turn, g.dice);
    return g;
  }

  // Simple computer: capture > leave yard > reach home > safe square > furthest token.
  // level "easy" plays a random legal move instead.
  chooseAI(level = 'hard') {
    if (level === 'easy') return this.options[Math.floor(this.rng() * this.options.length)];
    const score = (m) => (m.captures.length ? 100 : 0) + (m.to === 0 ? 50 : 0) + (m.to === FINISH ? 40 : 0)
      + (m.to <= 50 && SAFE.has(this.abs(this.turn, m.to)) ? 20 : 0) + m.to / 10;
    return [...this.options].sort((a, b) => score(b) - score(a))[0];
  }

  // Resolve what the player said into one of the current options.
  pick(n) {
    const opts = this.options;
    if (!opts.length) return { none: true };
    if (has(n, 'capture')) {
      const c = opts.filter((m) => m.captures.length);
      return c.length ? { move: c[0] } : { error: 'Koi token kaatne wali chaal nahi hai.' };
    }
    const ord = ordinal(n);
    if (ord !== null) return opts[ord] ? { move: opts[ord] } : { error: `Sirf ${opts.length} options hain.` };
    if (has(n, 'ahead')) return { move: [...opts].sort((a, b) => b.to - a.to)[0] };
    if (has(n, 'danger')) {
      const d = opts.filter((m) => this.tokens.green[m.token] >= 0 && this.inDanger('green', m.token));
      return d.length ? { move: d[0] } : { error: 'Koi token khatre mein nahi hai.' };
    }
    const num = firstNumber(n);
    if (num !== null && num >= 1 && num <= 4) {
      const m = opts.find((o) => o.token === num - 1);
      if (m) return { move: m };
      const rel = this.tokens.green[num - 1];
      const why = rel === -1 ? `Token ${num} ghar mein hai, use 6 chahiye.`
        : rel === FINISH ? `Token ${num} pehle hi ghar pahunch gaya.` : `Token ${num} itna nahi chal sakta.`;
      return { error: `${why} ${this.optionText()}` };
    }
    return { unknown: true };
  }

  optionText(simple = false) {
    const t = this.options.map((m) => m.token + 1);
    if (simple) return this.options.map((m, i) => `${['Pehla', 'Doosra', 'Teesra', 'Chautha'][i]}: token ${m.token + 1}.`).join(' ');
    if (t.length === 1) return `Token ${t[0]} chal sakta hai.`;
    return `Token ${t.slice(0, -1).join(', ')} ya ${t[t.length - 1]}?`;
  }

  describe() {
    return this.tokens.green.map((rel, i) => {
      if (rel === -1) return `Token ${i + 1} ghar mein.`;
      if (rel === FINISH) return `Token ${i + 1} pahunch gaya.`;
      return `Token ${i + 1}, ${FINISH - rel} kadam baaki.`;
    }).join(' ');
  }

  cellOf(color, i) {
    const rel = this.tokens[color][i];
    if (rel === -1) return PLAYERS[color].yard[i];
    if (rel <= 50) return TRACK[this.abs(color, rel)];
    return PLAYERS[color].homeCol[rel - 51];
  }
}

const NUM_HI = ['', 'Ek', 'Do', 'Teen', 'Chaar', 'Paanch', 'Chhakka'];

// Controller: connects the Ludo rules to voice and the screen.
export class LudoScreen {
  constructor(app) {
    this.app = app;
    this.game = new Ludo();
    this.simple = false;
  }

  intro() { return 'Aap green hain. Dice phenko boliye.'; }
  help() { return 'Boliye: dice phenko, token number, doosra wala, kaat do, board batao, aasaan ya mushkil.'; }

  serialize() { return { kind: 'ludo', state: this.game.toJSON() }; }
  static restore(app, data) {
    const s = new LudoScreen(app);
    s.game = Ludo.fromJSON(data.state);
    return s;
  }
  resumeText() {
    const g = this.game;
    if (g.turn !== 'green') return 'Pichla game jaari hai.';
    return g.phase === 'choose' ? `Pichla game jaari hai. ${NUM_HI[g.dice]} aaya tha. ${g.optionText(this.simple)}` : 'Pichla game jaari hai. Dice phenko.';
  }
  async afterResume() { if (this.game.turn === 'red' && this.game.phase !== 'over') await this.next(); }

  // For the interim fast path: "dice phenko" on your roll, or a clear token choice.
  quickMatch(n) {
    const g = this.game;
    if (g.turn !== 'green' || g.phase === 'over' || n.fuzzy) return false;
    if (g.phase === 'roll') return has(n, 'roll', 'dice');
    if (has(n, 'board', 'tell')) return false;
    return !!g.pick(n).move;
  }
  prompt() {
    const g = this.game;
    if (g.phase === 'over') return 'Game khatam. Ek aur game? Haan boliye.';
    return g.phase === 'roll' ? 'Dice phenko boliye.' : this.game.optionText(this.simple);
  }

  async handle(n) {
    const g = this.game;
    if (g.phase === 'over') {
      if (has(n, 'yes', 'start')) { this.game = new Ludo(); this.render(); await this.app.say(this.intro()); return true; }
      return false;
    }
    if (has(n, 'board') || (has(n, 'tell') && !has(n, 'which'))) { await this.app.say(g.describe()); return true; }
    if (g.turn !== 'green') return false;
    if (g.phase === 'roll') {
      if (has(n, 'roll', 'dice')) { await this.rollFor('green'); return true; }
      return false;
    }
    const r = g.pick(n);
    if (r.move) { this.simple = false; await this.move(r.move); return true; }
    if (r.error) { await this.app.say(r.error); return 'error'; }
    return false;
  }

  async rollFor(color) {
    const g = this.game;
    const { dice, options } = g.roll();
    this.render(true);
    this.app.persist();
    const who = color === 'green' ? '' : 'Computer: ';
    if (!options.length) {
      await this.app.say(`${who}${NUM_HI[dice]} aaya. Koi chaal nahi.`);
      g.endTurn(false);
      this.render();
      this.app.persist();
      return this.next();
    }
    if (color === 'green' && options.length > 1) {
      await this.app.say(`${NUM_HI[dice]} aaya. ${g.optionText(this.simple)}`);
      return null;
    }
    const move = color === 'green' ? options[0] : g.chooseAI(this.app.settings.level);
    // One reply per turn (one voice request): "Chaar aaya. Token 2 chal raha hai. ..."
    return this.move(move, color === 'green' ? `${NUM_HI[dice]} aaya.` : '');
  }

  async move(m, prefix = '') {
    const g = this.game;
    const color = g.turn;
    const events = g.apply(m);
    this.render();
    this.app.persist();
    const parts = prefix ? [prefix] : [];
    if (color === 'green') parts.push(`Token ${m.token + 1} chal raha hai.`);
    else parts.push(`Computer ne token ${m.token + 1} chalaya.`);
    if (events.includes('capture')) parts.push(color === 'green' ? 'Aapne red ka token kaat diya!' : 'Computer ne aapka token kaat diya.');
    if (events.includes('home')) parts.push('Token ghar pahunch gaya!');
    else if (events.includes('safe')) parts.push('Safe ghar par hai.');
    if (g.winner) {
      parts.push(g.winner === 'green' ? 'Badhai ho, aap jeet gaye! Ek aur game?' : 'Computer jeet gaya. Ek aur game?');
      return this.app.say(parts.join(' '));
    }
    const danger = g.tokens.green.findIndex((_, i) => g.tokens.green[i] >= 0 && g.inDanger('green', i));
    if (danger >= 0 && color === 'red') parts.push(`Dhyaan dein, token ${danger + 1} khatre mein hai.`);
    if (g.turn === 'green') parts.push(g.dice === 6 && color === 'green' ? 'Chhakka! Phir se dice phenko.' : 'Aapki baari. Dice phenko.');
    await this.app.say(parts.join(' '));
    return this.next();
  }

  async next() {
    if (this.game.turn === 'red' && this.game.phase === 'roll') {
      await new Promise((r) => setTimeout(r, 700));
      return this.rollFor('red');
    }
    return null;
  }

  enterSimpleMode() {
    this.simple = true;
    return this.game.phase === 'choose' ? `Aasaan tarika: ${this.game.optionText(true)} Bas pehla ya doosra boliye.` : 'Bas "dice phenko" boliye.';
  }

  render(rolling = false) {
    const el = document.getElementById('ludo-board');
    if (!el) return;
    const g = this.game;
    const cells = [];
    const trackIndex = new Map(TRACK.map(([r, c], i) => [`${r},${c}`, i]));
    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) {
        let cls = 'cell';
        const ti = trackIndex.get(`${r},${c}`);
        if (ti !== undefined) cls += SAFE.has(ti) ? ' track safe' : ' track';
        else if (r < 6 && c < 6) cls += ' yard-green';
        else if (r > 8 && c > 8) cls += ' yard-red';
        else if (r < 6 && c > 8) cls += ' yard-blue';
        else if (r > 8 && c < 6) cls += ' yard-yellow';
        else if (r === 7 && c >= 1 && c <= 6) cls += ' lane-green';
        else if (r === 7 && c >= 8 && c <= 13) cls += ' lane-red';
        else if (r >= 6 && r <= 8 && c >= 6 && c <= 8) cls += ' centre';
        cells.push(`<div class="${cls}" data-rc="${r},${c}">${ti !== undefined && SAFE.has(ti) ? '★' : ''}</div>`);
      }
    }
    el.innerHTML = cells.join('');
    ['green', 'red'].forEach((color) => {
      g.tokens[color].forEach((rel, i) => {
        const [r, c] = g.cellOf(color, i);
        const cell = el.querySelector(`[data-rc="${r},${c}"]`);
        const choosable = color === 'green' && g.phase === 'choose' && g.options.some((m) => m.token === i);
        if (cell) cell.insertAdjacentHTML('beforeend', `<span class="tok ${color}${choosable ? ' pick' : ''}">${i + 1}</span>`);
      });
    });
    const d = document.getElementById('ludo-dice');
    if (d) { d.textContent = g.dice ? `🎲 ${g.dice}` : '🎲'; d.classList.toggle('roll', rolling); }
    const t = document.getElementById('ludo-turn');
    if (t) t.textContent = g.winner ? (g.winner === 'green' ? 'Aap jeete!' : 'Computer jeeta') : g.turn === 'green' ? 'Aapki baari (green)' : 'Computer ki baari (red)';
  }
}
