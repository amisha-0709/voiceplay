// Chess: you (white) vs computer (black), played entirely by voice.
import { Chess } from '../vendor/chess.js';
import { has, squares, pieces, ordinal, PIECE_NAME_HI } from './nlu.js';
import { pieceSVG } from './pieces.js';

const PIECE_NAME = (p) => PIECE_NAME_HI[p];
const PROMO_ORDER = ['q', 'n', 'r', 'b']; // order read out: rani, ghoda, haathi, oont
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// The legal move matching an engine answer { from, to, promotion }.
const findMove = (legal, b) => legal.find((x) => x.from === b.from && x.to === b.to && (!b.promotion || x.promotion === b.promotion));

// Medium computer: looks one reply ahead. Grabs material, avoids leaving pieces hanging, takes mate in one.
export function chooseMedium(chess, rng = Math.random) {
  let best = null;
  let bestScore = -Infinity;
  for (const m of chess.moves({ verbose: true })) {
    chess.move(m);
    let s = (m.captured ? VALUE[m.captured] * 10 : 0) + (m.promotion ? VALUE[m.promotion] * 10 : 0);
    if (chess.isCheckmate()) s += 1000;
    else {
      if (chess.inCheck()) s += 2;
      if (chess.isDraw()) s -= 5;
      let threat = 0;
      for (const r of chess.moves({ verbose: true })) if (r.captured) threat = Math.max(threat, VALUE[r.captured] * 10);
      s -= threat;
    }
    chess.undo();
    s += rng() * 3;
    if (s > bestScore) { bestScore = s; best = m; }
  }
  return best;
}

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

  // Pawn promotion: "e8 rani", "pyada e8 ghoda banao", or ask which piece if none was named.
  const target = sq[sq.length - 1];
  if (target) {
    const promos = legal.filter((m) => m.promotion && m.to === target && (sq.length < 2 || m.from === sq[0]));
    const want = pc.find((p) => PROMO_ORDER.includes(p));
    const ordinaryMoveFits = pc.length === 1 && want && legal.some((m) => !m.promotion && m.piece === want && m.to === target);
    if (promos.length && !ordinaryMoveFits) {
      if (want) return { moves: promos.filter((m) => m.promotion === want) };
      const froms = new Set(promos.map((m) => m.from));
      if (froms.size === 1) return { moves: promos.filter((m) => m.promotion === 'q'), ask: 'promo', promos };
    }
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
  const promo = m.promotion ? ` Pyada ${PIECE_NAME(m.promotion)} ban gaya.` : '';
  if (m.captured) return `${who} ne ${name} se ${m.to} par ${PIECE_NAME(m.captured)} maara.${promo}`;
  return `${who} ne ${name} ${m.to} par chala.${promo}`;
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
  help() { return 'Boliye: ghoda f3, e2 se e4, acchi chaal batao, wapas lo, e4 par kya hai, khatre mein kya hai.'; }

  serialize() { return { kind: 'chess', pgn: this.chess.pgn() }; }
  static restore(app, data) {
    const s = new ChessScreen(app);
    s.chess.loadPgn(data.pgn || '');
    return s;
  }
  resumeText() { return this.chess.turn() === 'w' ? 'Pichla game jaari hai. Aapki chaal.' : 'Pichla game jaari hai.'; }
  async afterResume() { if (this.chess.turn() === 'b' && !this.chess.isGameOver()) await this.computerMove(); }

  // For the interim fast path: true only for an unambiguous legal move with a square.
  quickMatch(n) {
    if (this.pending || this.chess.isGameOver() || this.chess.turn() !== 'w' || n.fuzzy) return false;
    if (!squares(n).length || has(n, 'which', 'moves', 'undo', 'last', 'what', 'where', 'howmany', 'danger', 'hint', 'good')) return false;
    const r = resolveMove(this.chess, n);
    return !!(r.moves && r.moves.length === 1 && !r.ask);
  }
  prompt() {
    if (this.chess.isGameOver()) return 'Game khatam. Ek aur game? Haan boliye.';
    return this.pending ? this.pendingQuestion() : 'Aapki chaal?';
  }

  pendingQuestion() {
    const p = this.pending;
    if (p.kind === 'castle') return 'Chhota castle ya lamba?';
    if (p.kind === 'promo') return 'Pyada kya banega? Rani, ghoda, haathi ya oont?';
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
    // "acchi chaal batao" / "salah do" / "hint": checked before "batao" (board description).
    if (has(n, 'hint') || (has(n, 'good') && !squares(n).length)) return this.hint();
    if (has(n, 'board') || (has(n, 'tell') && !has(n, 'which'))) { await this.app.say(this.describeBoard()); return true; }
    if (has(n, 'which') || has(n, 'moves')) return this.listMoves(n);
    if (has(n, 'undo')) return this.undo();
    if (has(n, 'last')) return this.lastMoves();
    // Board questions come before moves: "e4 par kya hai" must never move a piece to e4.
    const answer = this.answerQuestion(n);
    if (answer) { await this.app.say(answer); return true; }

    if (this.pending) {
      const p = this.pending;
      const ord = ordinal(n);
      const sq = squares(n);
      let choice = null;
      if (p.kind === 'promo') {
        const want = ord !== null ? PROMO_ORDER[ord] : pieces(n).find((x) => PROMO_ORDER.includes(x));
        if (want) choice = p.promos.find((m) => m.promotion === want);
      } else if (ord !== null) choice = p.moves[ord];
      else if (sq.length) choice = p.moves.find((m) => m.from === sq[0] || m.to === sq[0]);
      else if (p.kind === 'castle' && has(n, 'short')) choice = p.moves.find((m) => m.flags.includes('k'));
      else if (p.kind === 'castle' && has(n, 'long')) choice = p.moves.find((m) => m.flags.includes('q'));
      if (choice) { this.pending = null; await this.play(choice); return true; }
    }

    const r = resolveMove(c, n);
    if (r.unknown) return false;
    if (r.error) { await this.app.say(r.error); return 'error'; }
    // Promotion first: it arrives as one (queen) move plus "ask", and must not be played before asking.
    if (r.ask === 'promo') {
      this.pending = { moves: r.moves, promos: r.promos, kind: 'promo' };
      this.render();
      await this.app.say(this.pendingQuestion());
      return true;
    }
    if (r.moves.length === 1) { this.pending = null; this.simple = false; await this.play(r.moves[0]); return true; }
    this.pending = { moves: r.moves, kind: r.ask === 'castle' ? 'castle' : 'which' };
    this.render();
    await this.app.say(this.pendingQuestion());
    return true;
  }

  // ---------- board questions, for players who cannot see the board well ----------
  answerQuestion(n) {
    const sq = squares(n);
    const pc = pieces(n);
    if (has(n, 'what') && sq.length === 1 && !pc.length) return this.whatOn(sq[0]);
    if (has(n, 'where') && pc.length) return this.whereIs(pc[0]);
    if (has(n, 'danger')) return this.inDanger();
    if (has(n, 'howmany')) return this.countPieces();
    return null;
  }

  whatOn(square) {
    const p = this.chess.get(square);
    if (!p) return `${square} khaali hai.`;
    const of = p.type === 'q' ? (p.color === 'w' ? 'aapki' : 'computer ki') : (p.color === 'w' ? 'aapka' : 'computer ka');
    return `${square} par ${of} ${PIECE_NAME(p.type)} hai.`;
  }

  myPieces(type = null) {
    return this.chess.board().flat().filter((p) => p && p.color === 'w' && (!type || p.type === type));
  }

  whereIs(type) {
    const list = this.myPieces(type).map((p) => p.square);
    const name = PIECE_NAME(type);
    const fem = type === 'q'; // rani is feminine in Hindi
    if (!list.length) return fem ? 'Aapki rani nahi bachi.' : `Aapka koi ${name} nahi bacha.`;
    if (list.length === 1) return `${fem ? 'Aapki' : 'Aapka'} ${name} ${list[0]} par hai.`;
    const plural = { n: 'ghode', p: 'pyade', q: 'raniyan' }[type] || name;
    return `Aapke ${list.length} ${plural}: ${list.join(', ')}.`;
  }

  // Your pieces the computer can capture: unprotected ones first, they are the urgent ones.
  inDanger() {
    const c = this.chess;
    const attacked = this.myPieces().filter((p) => p.type !== 'k' && c.isAttacked(p.square, 'b'));
    const open = attacked.filter((p) => !c.isAttacked(p.square, 'w')).sort((x, y) => VALUE[y.type] - VALUE[x.type]);
    const guarded = attacked.filter((p) => c.isAttacked(p.square, 'w'));
    const say = (ps) => ps.slice(0, 4).map((p) => `${PIECE_NAME(p.type)} ${p.square}`).join(', ');
    const parts = [];
    if (c.inCheck()) parts.push('Aapko check hai!');
    if (open.length) parts.push(`Khatre mein, bina bachaav: ${say(open)}.`);
    if (guarded.length) parts.push(`Hamle mein, par bachaav hai: ${say(guarded)}.`);
    return parts.length ? parts.join(' ') : 'Koi mohra khatre mein nahi hai.';
  }

  countPieces() {
    const all = this.chess.board().flat().filter(Boolean);
    const mine = all.filter((p) => p.color === 'w').length;
    const theirs = all.length - mine;
    const lead = mine > theirs ? 'Aap aage hain.' : mine < theirs ? 'Computer aage hai.' : 'Barabar hai.';
    return `Aapke ${mine} mohre bache hain, computer ke ${theirs}. ${lead}`;
  }

  async undo() {
    const hist = this.chess.history();
    if (!hist.length) { await this.app.say('Abhi koi chaal nahi hui.'); return true; }
    this.chess.undo();
    if (this.chess.turn() === 'b') this.chess.undo(); // take back the computer's reply and your move
    this.pending = null;
    this.render();
    this.app.persist();
    await this.app.say('Theek hai, aapki pichli chaal wapas li. Aapki chaal.');
    return true;
  }

  async lastMoves() {
    const hist = this.chess.history({ verbose: true });
    if (!hist.length) { await this.app.say('Abhi koi chaal nahi hui.'); return true; }
    const text = hist.slice(-2).map((m) => describeMove(m, m.color === 'w' ? 'Aap' : 'Computer').replace('Aap ne', 'Aapne')).join(' ');
    await this.app.say(text);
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
    this.chess.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
    this.app.persist();
    this.lastPiece = move.piece;
    this.render(move);
    const parts = [describeMove(move, 'Aap').replace('Aap ne', 'Aapne')];
    if (this.chess.isGameOver()) { parts.push(this.overText()); return this.app.say(parts.join(' ')); }
    if (this.chess.inCheck()) parts.push('Check!');
    // The computer thinks while your move is being spoken; its reply's audio is fetched as soon as it has chosen.
    const fen = this.chess.fen();
    const replyReady = this.pickComputerMove(fen).then((reply) => {
      const board = new Chess(fen);
      board.move({ from: reply.from, to: reply.to, promotion: reply.promotion });
      const text = this.replyText(reply, board);
      this.app.voice?.prefetch?.(text);
      return { reply, text };
    });
    await this.app.say(parts.join(' '));
    const { reply, text } = await replyReady;
    if (this.chess.fen() !== fen) return null; // the position changed while the computer was thinking
    await new Promise((r) => setTimeout(r, 200));
    return this.computerMove(reply, text);
  }

  // Computer's move at the spoken level: Stockfish when it is available (aasaan / madhyam / mushkil),
  // otherwise the built-in players (aasaan: random, preferring captures; madhyam / mushkil: one-move lookahead).
  async pickComputerMove(fen = this.chess.fen()) {
    const level = this.app.settings?.level || 'easy';
    const board = new Chess(fen);
    const legal = board.moves({ verbose: true });
    if (this.app.engine) {
      const best = await this.app.engine.forLevel(fen, level);
      const m = best && findMove(legal, best);
      if (m) return m;
    }
    if (level !== 'easy') return chooseMedium(board);
    const caps = legal.filter((x) => x.captured);
    const pool = caps.length && Math.random() < 0.8 ? caps : legal;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // "Koi acchi chaal batao": Stockfish at full strength suggests a move; "haan" plays it.
  async hint() {
    const fen = this.chess.fen();
    const legal = this.chess.moves({ verbose: true });
    const best = this.app.engine ? await this.app.engine.hint(fen) : null;
    const m = (best && findMove(legal, best)) || chooseMedium(new Chess(fen));
    const capture = m.captured ? `, ${PIECE_NAME(m.captured)} maarkar` : '';
    return this.app.ask(`Salah: ${PIECE_NAME(m.piece)} ${m.from} se ${m.to}${capture}. Yahi chaal chalein? Haan ya nahi.`,
      () => this.play(m));
  }

  // What to say after the computer's move m (board = the position after m).
  replyText(m, board = this.chess) {
    const parts = [describeMove(m, 'Computer')];
    if (board.isGameOver()) parts.push(this.overText(board));
    else if (board.inCheck()) parts.push('Aapko check hai!');
    else parts.push('Aapki chaal.');
    return parts.join(' ');
  }

  async computerMove(m = null, text = null) {
    if (!m) m = await this.pickComputerMove();
    this.chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    this.app.persist();
    this.render(m);
    return this.app.say(text || this.replyText(m));
  }

  overText(c = this.chess) {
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
    if (typeof document === 'undefined') return; // tests run without a page
    const el = document.getElementById('chess-board');
    if (!el) return;
    const c = this.chess;
    const board = c.board();
    const hist = c.history({ verbose: true });
    const lm = last || hist[hist.length - 1];
    const p = this.pending;
    const glow = new Set(p && p.kind !== 'list' ? p.moves.map((m) => m.from) : []);
    const tgt = new Set(p ? p.moves.map((m) => m.to) : []);
    const kingInCheck = c.inCheck() ? board.flat().find((x) => x && x.type === 'k' && x.color === c.turn())?.square : null;
    let grid = '';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = 'abcdefgh'[f] + (8 - r);
        const pc = board[r][f];
        const cls = ['cq', (r + f) % 2 === 1 ? 'd' : 'l'];
        if (lm && (lm.from === sq || lm.to === sq)) cls.push('last');
        if (glow.has(sq)) cls.push('glow');
        else if (tgt.has(sq) && !pc) cls.push('tgt');
        if (sq === kingInCheck) cls.push('check');
        const svg = pc ? pieceSVG(pc.type, pc.color) : '';
        grid += `<div class="${cls.join(' ')}" data-sq="${sq}">${lm && lm.to === sq && svg ? svg.replace('class="p3"', 'class="p3 moved"') : svg}</div>`;
      }
    }
    el.innerHTML = `<div class="cb-rk">${[8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<span>${n}</span>`).join('')}</div>`
      + `<div class="cb-grid">${grid}</div>`
      + `<div class="cb-fl">${'abcdefgh'.split('').map((x) => `<span>${x}</span>`).join('')}</div>`;
    const t = document.getElementById('chess-turn');
    if (t) t.textContent = c.isGameOver() ? 'Game khatam' : c.turn() === 'w' ? (c.inCheck() ? 'Check! Aapki chaal' : 'Aapki chaal') : 'Computer soch raha hai…';
    const num = document.getElementById('chess-movenum');
    if (num) num.textContent = `Chaal ${Math.floor(hist.length / 2) + 1}`;
    const lvl = document.getElementById('chess-level');
    if (lvl) lvl.textContent = `Kaala · ${{ easy: 'Aasaan', medium: 'Madhyam', hard: 'Mushkil' }[this.app.settings?.level] || 'Aasaan'}`;
    const mv = document.getElementById('chess-moves');
    if (mv) {
      const name = (m) => `${PIECE_NAME(m.piece).replace(/^./, (x) => x.toUpperCase())} ${m.to}`;
      const rows = [];
      for (let i = 0; i < hist.length; i += 2) rows.push([i / 2 + 1, hist[i], hist[i + 1]]);
      const lastMv = hist[hist.length - 1];
      mv.innerHTML = rows.slice(-7).map(([n, w, b]) => `<span class="n">${n}.</span><span class="${w === lastMv ? 'lastmv' : ''}">${name(w)}</span><span class="${b && b === lastMv ? 'lastmv' : ''}">${b ? name(b) : ''}</span>`).join('')
        || '<span class="n"></span><span class="small muted" style="grid-column: span 2">Abhi koi chaal nahi</span>';
    }
    this.app.ui?.boardRendered(c.isGameOver());
  }
}
