// Ludo, played entirely by voice.
// Single player: you (green) vs the computer (red). Family: 2-4 people on one phone, each speaking on their turn.
import { has, firstNumber, ordinal, cleanText } from './nlu.js';
import { diceHTML } from './pieces.js';

// 52-cell outer track on a 15x15 grid, starting at green's start square and going clockwise.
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
const col7 = (rows) => rows.map((r) => [r, 7]);
// In turn order (clockwise from green).
export const PLAYERS = {
  green: { start: 0, homeCol: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]], yard: [[2, 2], [2, 3], [3, 2], [3, 3]], hi: 'hara' },
  blue: { start: 13, homeCol: col7([1, 2, 3, 4, 5, 6]), yard: [[2, 11], [2, 12], [3, 11], [3, 12]], hi: 'neela' },
  red: { start: 26, homeCol: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]], yard: [[11, 11], [11, 12], [12, 11], [12, 12]], hi: 'laal' },
  yellow: { start: 39, homeCol: col7([13, 12, 11, 10, 9, 8]), yard: [[11, 2], [11, 3], [12, 2], [12, 3]], hi: 'peela' },
};
const ORDER = ['green', 'blue', 'red', 'yellow'];
// Colours for N players, spread around the board.
export const COLORS_FOR = { 2: ['green', 'red'], 3: ['green', 'blue', 'red'], 4: ['green', 'blue', 'red', 'yellow'] };

export class Ludo {
  constructor(rng = Math.random, players = ['green', 'red']) {
    this.rng = rng;
    this.players = ORDER.filter((c) => players.includes(c));
    this.tokens = Object.fromEntries(this.players.map((c) => [c, [-1, -1, -1, -1]]));
    this.turn = this.players[0];
    this.dice = null;
    this.phase = 'roll'; // roll | choose | over
    this.options = [];
    this.winner = null;
  }

  opponents(color) { return this.players.filter((c) => c !== color); }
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

  // Opponent tokens that would be sent home: [{ color, token }].
  captureAt(color, rel) {
    const a = this.abs(color, rel);
    if (a === null || SAFE.has(a)) return [];
    const out = [];
    this.opponents(color).forEach((opp) => this.tokens[opp].forEach((r, i) => { if (this.abs(opp, r) === a) out.push({ color: opp, token: i }); }));
    return out;
  }

  // Can any opponent reach this token with one roll?
  inDanger(color, i) {
    const a = this.abs(color, this.tokens[color][i]);
    if (a === null || SAFE.has(a)) return false;
    return this.opponents(color).some((opp) => this.tokens[opp].some((r) => {
      const oa = this.abs(opp, r);
      if (oa === null) return false;
      const dist = (a - oa + 52) % 52;
      return dist >= 1 && dist <= 6;
    }));
  }

  dangerIndex(color) { return this.tokens[color].findIndex((r, i) => r >= 0 && this.inDanger(color, i)); }

  roll(forced) {
    this.dice = forced || 1 + Math.floor(this.rng() * 6);
    this.options = this.legalMoves(this.turn, this.dice);
    this.phase = 'choose';
    return { dice: this.dice, options: this.options };
  }

  apply(move) {
    const color = this.turn;
    this.tokens[color][move.token] = move.to;
    move.captures.forEach((c) => { this.tokens[c.color][c.token] = -1; });
    const events = [];
    if (move.captures.length) events.push('capture');
    if (move.to === FINISH) events.push('home');
    else if (move.to <= 50 && SAFE.has(this.abs(color, move.to))) events.push('safe');
    if (this.tokens[color].every((r) => r === FINISH)) { this.winner = color; this.phase = 'over'; return events; }
    this.endTurn(this.dice === 6 || move.captures.length > 0);
    return events;
  }

  endTurn(extra) {
    if (!extra) this.turn = this.players[(this.players.indexOf(this.turn) + 1) % this.players.length];
    this.phase = 'roll';
    this.options = [];
  }

  toJSON() { return { players: this.players, tokens: this.tokens, turn: this.turn, dice: this.dice, phase: this.phase, winner: this.winner }; }
  static fromJSON(d) {
    const g = new Ludo(Math.random, d.players || ['green', 'red']);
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

  // Resolve what the current player said into one of the current options.
  pick(n) {
    const opts = this.options;
    const mine = this.tokens[this.turn];
    if (!opts.length) return { none: true };
    if (has(n, 'capture')) {
      const c = opts.filter((m) => m.captures.length);
      return c.length ? { move: c[0] } : { error: 'Koi token kaatne wali chaal nahi hai.' };
    }
    const ord = ordinal(n);
    if (ord !== null) return opts[ord] ? { move: opts[ord] } : { error: `Sirf ${opts.length} options hain.` };
    if (has(n, 'ahead')) return { move: [...opts].sort((a, b) => b.to - a.to)[0] };
    if (has(n, 'danger')) {
      const d = opts.filter((m) => mine[m.token] >= 0 && this.inDanger(this.turn, m.token));
      return d.length ? { move: d[0] } : { error: 'Koi token khatre mein nahi hai.' };
    }
    const num = firstNumber(n);
    if (num !== null && num >= 1 && num <= 4) {
      const m = opts.find((o) => o.token === num - 1);
      if (m) return { move: m };
      const rel = mine[num - 1];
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

  describe(color = this.turn) {
    return this.tokens[color].map((rel, i) => {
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
const SEAT_ORDINAL = ['Pehle', 'Doosre', 'Teesre', 'Chauthe'];
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// A spoken name: the first word of what was heard ("mera naam Rahul hai" -> "Rahul"), never a command word.
const FILLER = new Set(['mera', 'meri', 'naam', 'name', 'hai', 'hoon', 'hun', 'main', 'is', 'my', 'i', 'am', 'ji', 'मेरा', 'नाम', 'है', 'हूँ', 'मैं']);
export function nameFrom(raw) {
  const words = cleanText(raw).split(' ').filter((w) => w && !FILLER.has(w) && !/^\d+$/.test(w));
  return words.length ? capital(words[0]).slice(0, 16) : null;
}

// Controller: connects the Ludo rules to voice and the screen.
export class LudoScreen {
  // opts.family: set up 2-4 people on one phone; opts.count: number of players if already said.
  constructor(app, opts = {}) {
    this.app = app;
    this.simple = false;
    this.family = !!opts.family;
    if (this.family) {
      const count = opts.count >= 2 && opts.count <= 4 ? opts.count : null;
      this.setup = { count, names: [] };
      this.game = new Ludo(Math.random, COLORS_FOR[count || 4]);
      this.seats = {};
    } else {
      this.setup = null;
      this.game = new Ludo();
      this.seats = { green: { name: 'Aap', human: true }, red: { name: 'Computer', human: false } };
    }
  }

  isHuman(color) { return !!this.seats[color]?.human; }
  nameOf(color) { return this.seats[color]?.name || capital(PLAYERS[color].hi); }
  turnLine(color) { return this.family ? `${this.nameOf(color)} ki baari. Dice phenko.` : 'Aapki baari. Dice phenko.'; }

  // ---------- family setup by voice ----------
  setupQuestion() {
    const s = this.setup;
    if (!s.count) return 'Kitne log khelenge? Do, teen ya chaar?';
    return `${SEAT_ORDINAL[s.names.length]} khiladi, apna naam boliye. Ya "chhodo" boliye.`;
  }

  async handleSetup(n) {
    const s = this.setup;
    if (!s.count) {
      const k = firstNumber(n);
      if (k >= 2 && k <= 4) { s.count = k; this.game = new Ludo(Math.random, COLORS_FOR[k]); await this.app.say(`Theek hai, ${k} log. ${this.setupQuestion()}`); return true; }
      await this.app.say('Do, teen ya chaar boliye.');
      return 'error';
    }
    const colors = COLORS_FOR[s.count];
    const color = colors[s.names.length];
    const name = has(n, 'skip') ? capital(PLAYERS[color].hi) : nameFrom(n.raw);
    if (!name) { await this.app.say('Naam samajh nahi aaya. Dobara boliye, ya "chhodo" boliye.'); return 'error'; }
    s.names.push(name);
    this.seats[color] = { name, human: true };
    if (s.names.length < s.count) { await this.app.say(`${name}, aap ${PLAYERS[color].hi} hain. ${this.setupQuestion()}`); return true; }
    this.setup = null;
    this.render();
    this.app.persist();
    await this.app.say(`${name}, aap ${PLAYERS[color].hi} hain. ${this.intro()}`);
    return true;
  }

  intro() {
    if (this.setup) return this.setupQuestion();
    if (!this.family) return 'Aap green hain. Dice phenko boliye.';
    const first = this.game.players[0];
    return `Game shuru! ${this.nameOf(first)} ki baari. Dice phenko.`;
  }
  help() {
    if (this.setup) return this.setupQuestion();
    return 'Boliye: dice phenko, token number, doosra wala, kaat do, board batao, aasaan ya mushkil.';
  }

  serialize() {
    if (this.setup) return null; // nothing to resume until everyone has a seat
    return { kind: 'ludo', state: this.game.toJSON(), family: this.family, seats: this.seats };
  }
  static restore(app, data) {
    const s = new LudoScreen(app, { family: data.family, count: data.state.players?.length });
    s.game = Ludo.fromJSON(data.state);
    if (data.seats) s.seats = data.seats;
    s.setup = null;
    return s;
  }
  resumeText() {
    const g = this.game;
    if (!this.isHuman(g.turn)) return 'Pichla game jaari hai.';
    const who = this.family ? `${this.nameOf(g.turn)} ki baari. ` : '';
    return g.phase === 'choose' ? `Pichla game jaari hai. ${who}${NUM_HI[g.dice]} aaya tha. ${g.optionText(this.simple)}` : `Pichla game jaari hai. ${who || ''}Dice phenko.`;
  }
  async afterResume() { if (!this.isHuman(this.game.turn) && this.game.phase !== 'over') await this.next(); }

  // Is the app waiting for a person to speak? (silence reminders)
  waitingForPerson() { return !!this.setup || this.game.phase === 'over' || this.isHuman(this.game.turn); }

  // For the interim fast path: "dice phenko" on a person's roll, or a clear token choice.
  quickMatch(n) {
    const g = this.game;
    if (this.setup || !this.isHuman(g.turn) || g.phase === 'over' || n.fuzzy) return false;
    if (g.phase === 'roll') return has(n, 'roll', 'dice');
    if (has(n, 'board', 'tell')) return false;
    return !!g.pick(n).move;
  }
  prompt() {
    const g = this.game;
    if (this.setup) return this.setupQuestion();
    if (g.phase === 'over') return 'Game khatam. Ek aur game? Haan boliye.';
    if (g.phase === 'roll') return this.family ? this.turnLine(g.turn) : 'Dice phenko boliye.';
    return g.optionText(this.simple);
  }

  async handle(n) {
    if (this.setup) return this.handleSetup(n);
    const g = this.game;
    if (g.phase === 'over') {
      if (has(n, 'yes', 'start')) {
        this.game = new Ludo(Math.random, g.players); // same people, same colours
        this.render();
        await this.app.say(this.intro());
        return true;
      }
      return false;
    }
    if (has(n, 'board') || (has(n, 'tell') && !has(n, 'which'))) {
      const color = this.isHuman(g.turn) ? g.turn : g.players.find((c) => this.isHuman(c));
      await this.app.say(g.describe(color));
      return true;
    }
    if (!this.isHuman(g.turn)) return false;
    if (g.phase === 'roll') {
      if (has(n, 'roll', 'dice')) { await this.rollFor(g.turn); return true; }
      return false;
    }
    const r = g.pick(n);
    if (r.move) { this.simple = false; await this.move(r.move); return true; }
    if (r.error) { await this.app.say(r.error); return 'error'; }
    return false;
  }

  // What to say when the turn moves on (or stays, after a six or a capture).
  handover(prevColor) {
    const g = this.game;
    if (!this.isHuman(g.turn)) return '';
    const parts = [];
    const d = g.dangerIndex(g.turn);
    if (d >= 0 && (this.family ? g.turn !== prevColor : !this.isHuman(prevColor))) {
      parts.push(this.family ? `${this.nameOf(g.turn)}, dhyaan dein, token ${d + 1} khatre mein hai.` : `Dhyaan dein, token ${d + 1} khatre mein hai.`);
    }
    if (g.turn === prevColor) parts.push(g.dice === 6 ? 'Chhakka! Phir se dice phenko.' : 'Ek aur baari! Dice phenko.');
    else parts.push(this.turnLine(g.turn));
    return parts.join(' ');
  }

  async rollFor(color) {
    const g = this.game;
    const { dice, options } = g.roll();
    this.render(true);
    this.app.persist();
    const who = this.isHuman(color) ? (this.family ? `${this.nameOf(color)}: ` : '') : 'Computer: ';
    if (!options.length) {
      g.endTurn(false);
      this.render();
      this.app.persist();
      await this.app.say(`${who}${NUM_HI[dice]} aaya. Koi chaal nahi. ${this.handover(color)}`.trim());
      return this.next();
    }
    if (this.isHuman(color) && options.length > 1) {
      await this.app.say(`${NUM_HI[dice]} aaya. ${g.optionText(this.simple)}`);
      return null;
    }
    const move = this.isHuman(color) ? options[0] : g.chooseAI(this.app.settings?.level);
    // One reply per turn (one voice request): "Chaar aaya. Token 2 chal raha hai. ..."
    // In family games say whose token moves: "Neha: Ek aaya. Token 1 chal raha hai."
    return this.move(move, this.isHuman(color) ? `${who}${NUM_HI[dice]} aaya.` : '');
  }

  async move(m, prefix = '') {
    const g = this.game;
    const color = g.turn;
    const events = g.apply(m);
    this.render();
    this.app.persist();
    const parts = prefix ? [prefix] : [];
    if (this.isHuman(color)) parts.push(`Token ${m.token + 1} chal raha hai.`);
    else parts.push(`Computer ne token ${m.token + 1} chalaya.`);
    if (events.includes('capture')) {
      if (!this.family) parts.push(this.isHuman(color) ? 'Aapne red ka token kaat diya!' : 'Computer ne aapka token kaat diya.');
      else {
        const victims = [...new Set(m.captures.map((c) => this.nameOf(c.color)))].join(' aur ');
        parts.push(`${this.nameOf(color)} ne ${victims} ka token kaat diya!`);
      }
    }
    if (events.includes('home')) parts.push('Token ghar pahunch gaya!');
    else if (events.includes('safe')) parts.push('Safe ghar par hai.');
    if (g.winner) {
      if (!this.family) parts.push(this.isHuman(g.winner) ? 'Badhai ho, aap jeet gaye! Ek aur game?' : 'Computer jeet gaya. Ek aur game?');
      else parts.push(`Badhai ho ${this.nameOf(g.winner)}, aap jeet gaye! Ek aur game?`);
      return this.app.say(parts.join(' '));
    }
    const line = this.handover(color);
    if (line) parts.push(line);
    await this.app.say(parts.join(' '));
    return this.next();
  }

  async next() {
    if (!this.isHuman(this.game.turn) && this.game.phase === 'roll') {
      await new Promise((r) => setTimeout(r, 700));
      return this.rollFor(this.game.turn);
    }
    return null;
  }

  enterSimpleMode() {
    this.simple = true;
    if (this.setup) return this.setupQuestion();
    return this.game.phase === 'choose' ? `Aasaan tarika: ${this.game.optionText(true)} Bas pehla ya doosra boliye.` : 'Bas "dice phenko" boliye.';
  }

  render(rolling = false) {
    if (typeof document === 'undefined') return; // tests run without a page
    const el = document.getElementById('ludo-board');
    if (!el) return;
    const g = this.game;
    const cells = ['<div class="ludo-centre"></div>'];
    const trackIndex = new Map(TRACK.map(([r, c], i) => [`${r},${c}`, i]));
    const starts = new Map(Object.entries(PLAYERS).map(([color, p]) => [p.start, color]));
    const spots = new Set(Object.values(PLAYERS).flatMap((p) => p.yard.map(([r, c]) => `${r},${c}`)));
    const inner = (r, c) => [1, 2, 3, 4, 10, 11, 12, 13].includes(r) && [1, 2, 3, 4, 10, 11, 12, 13].includes(c);
    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) {
        let cls = 'cell';
        const ti = trackIndex.get(`${r},${c}`);
        if (ti !== undefined) {
          cls += SAFE.has(ti) ? ' track safe' : ' track';
          if (starts.has(ti)) cls += ` start-${starts.get(ti)}`;
        } else if (r < 6 && c < 6) cls += inner(r, c) ? ' yard-in' : ' yard-green';
        else if (r > 8 && c > 8) cls += inner(r, c) ? ' yard-in' : ' yard-red';
        else if (r < 6 && c > 8) cls += inner(r, c) ? ' yard-in' : ' yard-blue';
        else if (r > 8 && c < 6) cls += inner(r, c) ? ' yard-in' : ' yard-yellow';
        else if (r === 7 && c >= 1 && c <= 6) cls += ' lane-green';
        else if (r === 7 && c >= 8 && c <= 13) cls += ' lane-red';
        else if (c === 7 && r >= 1 && r <= 6) cls += ' lane-blue';
        else if (c === 7 && r >= 8 && r <= 13) cls += ' lane-yellow';
        else if (r >= 6 && r <= 8 && c >= 6 && c <= 8) cls += ' centre';
        if (spots.has(`${r},${c}`)) cls += ' spot';
        cells.push(`<div class="${cls}" data-rc="${r},${c}"></div>`);
      }
    }
    el.innerHTML = cells.join('');
    // Unused colours fade out so a 1 vs 1 board reads at a glance.
    el.querySelectorAll('.yard-green,.yard-blue,.yard-red,.yard-yellow').forEach((cell) => {
      const color = cell.className.match(/yard-(\w+)/)[1];
      if (!g.players.includes(color)) cell.style.opacity = '.35';
    });
    if (!this.setup) {
      g.players.forEach((color) => {
        g.tokens[color].forEach((rel, i) => {
          const [r, c] = g.cellOf(color, i);
          const cell = el.querySelector(`[data-rc="${r},${c}"]`);
          const choosable = color === g.turn && this.isHuman(color) && g.phase === 'choose' && g.options.some((m) => m.token === i);
          if (cell) cell.insertAdjacentHTML('beforeend', `<span class="tok ${color}${choosable ? ' pick' : ''}">${i + 1}</span>`);
        });
      });
    }
    const players = document.getElementById('ludo-players');
    if (players) {
      players.innerHTML = g.players.map((color) => {
        const home = g.tokens[color].filter((x) => x === FINISH).length;
        const name = this.setup && !this.seats[color] ? capital(PLAYERS[color].hi) : this.nameOf(color);
        return `<div class="player${color === g.turn && !g.winner ? ' turn' : ''}"><span class="tok ${color}" style="width:34px;height:34px;font-size:14px">${name[0]}</span>`
          + `<div><b>${name} · ${capital(PLAYERS[color].hi)}</b><span class="small">Ghar: ${home} / 4</span></div></div>`;
      }).join('');
    }
    const d = document.getElementById('ludo-dice');
    if (d) {
      d.innerHTML = diceHTML(g.dice || 5);
      d.classList.remove('roll');
      if (rolling) { void d.offsetWidth; d.classList.add('roll'); }
    }
    const dt = document.getElementById('ludo-dice-text');
    if (dt) dt.textContent = g.dice ? `${NUM_HI[g.dice]} aaya` : 'Dice phenko';
    const t = document.getElementById('ludo-turn');
    if (t) {
      if (this.setup) t.textContent = 'Khiladi taiyaar ho rahe hain…';
      else if (!this.family) t.textContent = g.winner ? (g.winner === 'green' ? 'Aap jeete!' : 'Computer jeeta') : g.turn === 'green' ? 'Aapki baari (hara)' : 'Computer ki baari (laal)';
      else t.textContent = g.winner ? `${this.nameOf(g.winner)} jeete!` : `${this.nameOf(g.turn)} ki baari (${PLAYERS[g.turn].hi})`;
    }
    this.app.ui?.boardRendered(g.phase === 'over');
  }
}
