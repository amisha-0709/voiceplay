// Chess: you (white) vs computer (black), played entirely by voice.
import { Chess } from '../vendor/chess.js';
import { has, squares, pieces, ordinal, PIECE_NAME_HI } from './nlu.js';

const GLYPH = { wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙', bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟' };
const PIECE_NAME = (p) => PIECE_NAME_HI[p];

// Resolve spoken words into legal moves. Returns { moves: [...] } (one = clear, many = ask) or { error }.
export function resolveMove(chess, n) {
  const legal = chess.moves({ verbose: true });
  const sq = squares(n);
  const pc = pieces(n);

  if (has(n, 'castle')) {
    let c = legal.filter((m) => m.flags.includes('k') || m.flags.includes('q'));
    if (has(n, 'short')) c = c.filter((m) => m.flags.includes('k'));
    if (has(n, 'long')) c = c.filter((m) => m.flags.includes('q'));
    return c.length ? { moves: c, ask: 'castle' } : { error: 'Abhi castling nahi ho sakti.' };
  }

  let cand = legal;
  if (sq.length >= 2) {
    cand = legal.filter((m) => m.from === sq[0] && m.to === sq[1]);
  } else if (sq.length === 1) {
    cand = legal.filter((m) => m.to === sq[0]);
    if (pc.length) cand = cand.filter((m) => m.piece === pc[0]);
  } else if (has(n, 'capture') && pc.length) {
    // "ghoda se bishop maaro" / "knight takes bishop"
    cand = legal.filter((m) => m.captured && m.piece === pc[0] && (!pc[1] || m.captured === pc[1]));
  } else {
    return { unknown: true };
  }

  if (!cand.length) {
    const what = sq.length ? sq[sq.length - 1] : '';
    const p = pc[0] ? PIECE_NAME(pc[0]) : 'koi mohra';
    return { error: `${p} ${what} nahi ja sakta. Doosri chaal boliye.` };
  }
  // Same piece moving to the same square with different promotions: always promote to queen.
  const uniq = cand.filter((m) => !m.promotion || m.promotion === 'q');
  return { moves: uniq };
}

export function describeMove(m, who) {
  const name = PIECE_NAME(m.piece);
  if (m.flags.includes('k')) return `${who} ne chhota castle kiya.`;
  if (m.flags.includes('q')) return `${who} ne lamba castle kiya.`;
  if (m.captured) return `${who} ne ${name} se ${m.to} par ${PIECE_NAME(m.captured)} maara.`;
  return `${who} ne ${name} ${m.to} par chala.`;
}

export class ChessScreen {
  constructor(app) {
    this.app = app;
    this.chess = new Chess();
    this.pending = null; // ambiguous candidates waiting for a choice
    this.simple = false;
    this.lastPiece = null;
  }

  intro() { return "Aap white hain. Apni chaal boliye, jaise 'knight f3'."; }
  help() { return 'Boliye: ghoda f3, e2 se e4, castle, board batao, ghoda ki kaunsi chaalein hain.'; }
  prompt() { return this.pending ? this.pendingQuestion() : 'Aapki chaal?'; }

  pendingQuestion() {
    const p = this.pending;
    if (p.kind === 'castle') return 'Chhota castle ya lamba?';
    const name = PIECE_NAME(p.moves[0].piece);
    const froms = p.moves.map((m) => m.from);
    return `Kaunsa ${name}, ${froms.slice(0, -1).join(', ')} wala ya ${froms[froms.length - 1]} wala?`;
  }

  async handle(n) {
    const c = this.chess;
    if (c.isGameOver()) {
      if (has(n, 'yes', 'start')) { this.chess = new Chess(); this.render(); await this.app.say(this.intro()); return true; }
      return false;
    }
    if (has(n, 'board') || (has(n, 'tell') && !has(n, 'which'))) { await this.app.say(this.describeBoard()); return true; }
    if (has(n, 'which') || has(n, 'moves')) return this.listMoves(n);

    if (this.pending) {
      const p = this.pending;
      const ord = ordinal(n);
      const sq = squares(n);
      let choice = null;
      if (ord !== null) choice = p.moves[ord];
      else if (sq.length) choice = p.moves.find((m) => m.from === sq[0] || m.to === sq[0]);
      else if (p.kind === 'castle' && has(n, 'short')) choice = p.moves.find((m) => m.flags.includes('k'));
      else if (p.kind === 'castle' && has(n, 'long')) choice = p.moves.find((m) => m.flags.includes('q'));
      if (choice) { this.pending = null; await this.play(choice); return true; }
    }

    const r = resolveMove(c, n);
    if (r.unknown) return false;
    if (r.error) { await this.app.say(r.error); return 'error'; }
    if (r.moves.length === 1) { this.pending = null; this.simple = false; await this.play(r.moves[0]); return true; }
    this.pending = { moves: r.moves, kind: r.ask === 'castle' ? 'castle' : 'which' };
    this.render();
    await this.app.say(this.pendingQuestion());
    return true;
  }

  async listMoves(n) {
    const pc = pieces(n)[0] || this.lastPiece;
    const legal = this.chess.moves({ verbose: true }).filter((m) => !pc || m.piece === pc);
    if (!legal.length) { await this.app.say('Is mohre ki koi chaal nahi hai.'); return 'error'; }
    const pick = legal.slice(0, this.simple ? 3 : 5);
    this.pending = { moves: pick, kind: 'list' };
    const text = pick.map((m, i) => `${['Pehla', 'Doosra', 'Teesra', 'Chautha', 'Paanchva'][i]}: ${PIECE_NAME(m.piece)} ${m.from} se ${m.to}.`).join(' ');
    await this.app.say(text);
    return true;
  }

  async play(move) {
    this.chess.move({ from: move.from, to: move.to, promotion: 'q' });
    this.lastPiece = move.piece;
    this.render(move);
    const parts = [describeMove(move, 'Aap').replace('Aap ne', 'Aapne')];
    if (this.chess.isGameOver()) { parts.push(this.overText()); return this.app.say(parts.join(' ')); }
    if (this.chess.inCheck()) parts.push('Check!');
    await this.app.say(parts.join(' '));
    await new Promise((r) => setTimeout(r, 500));
    return this.computerMove();
  }

  // Computer: random legal move, preferring captures (beginner-friendly).
  async computerMove() {
    const legal = this.chess.moves({ verbose: true });
    const caps = legal.filter((m) => m.captured);
    const pool = caps.length && Math.random() < 0.8 ? caps : legal;
    const m = pool[Math.floor(Math.random() * pool.length)];
    this.chess.move(m);
    this.render(m);
    const parts = [describeMove(m, 'Computer')];
    if (this.chess.isGameOver()) parts.push(this.overText());
    else if (this.chess.inCheck()) parts.push('Aapko check hai!');
    else parts.push('Aapki chaal.');
    return this.app.say(parts.join(' '));
  }

  overText() {
    const c = this.chess;
    if (c.isCheckmate()) return c.turn() === 'b' ? 'Checkmate! Aap jeet gaye! Ek aur game?' : 'Checkmate. Computer jeeta. Ek aur game?';
    return 'Game draw hua. Ek aur game?';
  }

  describeBoard() {
    const mine = [];
    this.chess.board().flat().filter(Boolean).filter((p) => p.color === 'w')
      .forEach((p) => mine.push(`${PIECE_NAME(p.type)} ${p.square}`));
    return `Aapke mohre: ${mine.join(', ')}.`;
  }

  enterSimpleMode() {
    this.simple = true;
    const legal = this.chess.moves({ verbose: true });
    const pick = legal.filter((m) => !this.lastPiece || m.piece === this.lastPiece).slice(0, 3);
    const use = pick.length ? pick : legal.slice(0, 3);
    this.pending = { moves: use, kind: 'list' };
    return `Aasaan tarika: ${use.map((m, i) => `${['Pehla', 'Doosra', 'Teesra'][i]}: ${PIECE_NAME(m.piece)} ${m.to}.`).join(' ')} Pehla, doosra ya teesra boliye.`;
  }

  render(last) {
    const el = document.getElementById('chess-board');
    if (!el) return;
    const board = this.chess.board();
    const hi = new Set(this.pending ? this.pending.moves.map((m) => m.from) : []);
    let html = '';
    for (let r = 0; r < 8; r++) {
      html += `<div class="rank-label">${8 - r}</div>`;
      for (let f = 0; f < 8; f++) {
        const sq = 'abcdefgh'[f] + (8 - r);
        const p = board[r][f];
        const dark = (r + f) % 2 === 1;
        const cls = ['sq', dark ? 'dark' : 'light'];
        if (last && (last.from === sq || last.to === sq)) cls.push('last');
        if (hi.has(sq)) cls.push('ask');
        html += `<div class="${cls.join(' ')}">${p ? GLYPH[p.color + p.type] : ''}</div>`;
      }
    }
    html += '<div></div>' + 'abcdefgh'.split('').map((f) => `<div class="file-label">${f}</div>`).join('');
    el.innerHTML = html;
    const t = document.getElementById('chess-turn');
    if (t) t.textContent = this.chess.isGameOver() ? 'Game khatam' : this.chess.turn() === 'w' ? 'Aapki chaal (white)' : 'Computer soch raha hai…';
  }
}
