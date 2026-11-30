// Run: node tests/logic.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { normalise, squares, pieces, firstNumber, ordinal, yesNo, setUserLexicon, has } from '../public/js/nlu.js';
import { Ludo, TRACK, LudoScreen, PLAYERS, COLORS_FOR, nameFrom } from '../public/js/ludo.js';
import { Chess } from '../public/vendor/chess.js';
import { resolveMove, chooseMedium, ChessScreen } from '../public/js/chessgame.js';
import { voiceScore, isMaleVoice } from '../public/js/speech.js';
import { parseUci, LEVELS } from '../public/js/engine.js';

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('ok -', name); };

t('track has 52 unique cells', () => {
  assert.equal(TRACK.length, 52);
  assert.equal(new Set(TRACK.map(String)).size, 52);
});
t('hinglish numbers', () => {
  assert.equal(firstNumber(normalise('token chaar')), 4);
  assert.equal(firstNumber(normalise('टोकन ४')), 4);
  assert.equal(firstNumber(normalise('tokan char')), 4);
  assert.equal(firstNumber(normalise('token for')), 4);
});
t('ordinals and yes/no', () => {
  assert.equal(ordinal(normalise('doosra wala')), 1);
  assert.equal(ordinal(normalise('दूसरा वाला')), 1);
  assert.equal(yesNo(normalise('haan ji')), 'yes');
  assert.equal(yesNo(normalise('नहीं')), 'no');
});
t('chess squares and pieces', () => {
  assert.deepEqual(squares(normalise('knight f3')), ['f3']);
  assert.deepEqual(squares(normalise('e2 se e4')), ['e2', 'e4']);
  assert.deepEqual(squares(normalise('ee four')), ['e4']);
  assert.deepEqual(squares(normalise('ई 4')), ['e4']);
  assert.deepEqual(pieces(normalise('ghoda se bishop maaro')), ['n', 'b']);
  assert.deepEqual(pieces(normalise('night f3')), ['n']);
  assert.deepEqual(pieces(normalise('घोड़ा f3')), ['n']);
});
t('ludo: need 6 to leave yard', () => {
  const g = new Ludo();
  assert.equal(g.roll(5).options.length, 0);
  g.turn = 'green';
  assert.equal(g.roll(6).options.length, 4);
});
t('ludo: capture sends opponent home, safe squares protect', () => {
  const g = new Ludo();
  g.tokens.green[0] = 2; // abs 2
  g.tokens.red[0] = (5 - 26 + 52) % 52; // red token on abs 5
  g.roll(3);
  const m = g.options.find((o) => o.token === 0);
  assert.deepEqual(m.captures, [{ color: 'red', token: 0 }]);
  g.apply(m);
  assert.equal(g.tokens.red[0], -1);
  assert.equal(g.turn, 'green', 'capture gives extra turn');
  g.tokens.red[1] = (8 - 26 + 52) % 52; // red on safe star abs 8
  g.tokens.green[0] = 5;
  g.roll(3);
  assert.deepEqual(g.options.find((o) => o.token === 0).captures, []);
});
t('ludo: voice pick by number, ordinal, kaat do, illegal', () => {
  const g = new Ludo();
  g.tokens.green = [3, 10, -1, -1];
  g.tokens.red[0] = (13 - 26 + 52) % 52 + 1; // abs 14
  g.roll(4);
  assert.equal(g.pick(normalise('token 2')).move.token, 1);
  assert.equal(g.pick(normalise('doosra wala')).move.token, 1);
  assert.equal(g.pick(normalise('kaat do')).move.token, 1);
  assert.equal(g.pick(normalise('jo aage hai')).move.token, 1);
  assert.match(g.pick(normalise('token 3')).error, /6 chahiye/);
});
t('ludo: exact roll needed to finish, win detected', () => {
  const g = new Ludo();
  g.tokens.green = [56, 56, 56, 54];
  g.roll(3);
  assert.equal(g.options.length, 0);
  g.turn = 'green';
  g.roll(2);
  g.apply(g.options[0]);
  assert.equal(g.winner, 'green');
});
t('ludo: full computer-vs-computer game terminates', () => {
  const g = new Ludo();
  let steps = 0;
  while (!g.winner && steps < 5000) {
    g.roll();
    if (!g.options.length) g.endTurn(false); else g.apply(g.chooseAI());
    steps++;
  }
  assert.ok(g.winner, 'someone wins');
});
t('chess: resolve spoken moves', () => {
  const c = new Chess();
  assert.equal(resolveMove(c, normalise('knight f3')).moves[0].san, 'Nf3');
  assert.equal(resolveMove(c, normalise('ghoda f3')).moves[0].san, 'Nf3');
  assert.equal(resolveMove(c, normalise('e2 se e4')).moves[0].san, 'e4');
  assert.equal(resolveMove(c, normalise('pyada e chaar')).moves[0].san, 'e4');
  assert.match(resolveMove(c, normalise('ghoda e5')).error, /nahi ja sakta/);
  assert.ok(resolveMove(c, normalise('hello there')).unknown);
});
t('chess: ambiguity asks which piece', () => {
  const c = new Chess('4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1'); // knights b1 and f1
  const r = resolveMove(c, normalise('knight d2'));
  assert.equal(r.moves.length, 2);
});
t('chess: capture phrase and castling', () => {
  const c = new Chess('4k3/8/8/3b4/8/4N3/8/R3K2R w KQ - 0 1');
  assert.equal(resolveMove(c, normalise('ghoda se oont maaro')).moves[0].san, 'Nxd5');
  assert.equal(resolveMove(c, normalise('castle')).moves.length, 2);
  assert.equal(resolveMove(c, normalise('chhota castle')).moves[0].san, 'O-O');
});
t('phase A words: undo, last, settings, training', () => {
  assert.ok(has(normalise('wapas lo'), 'undo'));
  assert.ok(has(normalise('aakhri chaal batao'), 'last'));
  assert.ok(has(normalise('tez bolo'), 'fast'));
  assert.ok(has(normalise('मुश्किल'), 'hard'));
  assert.ok(has(normalise('beep band karo'), 'beep'));
  assert.ok(has(normalise('awaaz sikhao'), 'train'));
});
t('user lexicon from voice training wins over defaults', () => {
  assert.equal(firstNumber(normalise('token kyaar')), null);
  setUserLexicon({ kyaar: '4' });
  assert.equal(firstNumber(normalise('token kyaar')), 4);
  setUserLexicon({});
});
t('chess: promotion by voice', () => {
  const c = new Chess('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
  const ask = resolveMove(c, normalise('e8'));
  assert.equal(ask.ask, 'promo');
  assert.equal(ask.promos.length, 4);
  assert.equal(resolveMove(c, normalise('e8 ghoda')).moves[0].promotion, 'n');
  assert.equal(resolveMove(c, normalise('pyada e8 rani')).moves[0].promotion, 'q');
  assert.equal(resolveMove(c, normalise('e7 se e8 haathi')).moves[0].promotion, 'r');
});
t('chess: medium computer takes free material and mate in one', () => {
  const free = new Chess('4k3/8/8/3q4/8/8/8/3Q3K b - - 0 1');
  assert.equal(chooseMedium(free, () => 0).san, 'Qxd1+');
  const mateIn1 = new Chess('r6k/8/8/8/8/8/5PPP/6K1 b - - 0 1');
  assert.equal(chooseMedium(mateIn1, () => 0).san, 'Ra1#');
});
t('ludo: save and restore mid-turn', () => {
  const g = new Ludo();
  g.tokens.green = [5, -1, -1, -1];
  g.roll(6);
  const r = Ludo.fromJSON(JSON.parse(JSON.stringify(g.toJSON())));
  assert.equal(r.phase, 'choose');
  assert.equal(r.dice, 6);
  assert.equal(r.options.length, 4);
  assert.deepEqual(r.tokens.green, [5, -1, -1, -1]);
});
t('voice choice: natural Hindi > Google Hindi > Hindi > Indian English, never US English', () => {
  const v = (name, lang, localService = true) => ({ name, lang, localService });
  const ranked = [v('Microsoft David', 'en-US'), v('Microsoft Ravi', 'en-IN'), v('Microsoft Kalpana', 'hi-IN'),
    v('Google हिन्दी', 'hi-IN', false), v('Microsoft Swara Online (Natural)', 'hi-IN', false)]
    .filter((x) => voiceScore(x) >= 0).sort((a, b) => voiceScore(b) - voiceScore(a)).map((x) => x.name);
  assert.deepEqual(ranked, ['Microsoft Swara Online (Natural)', 'Google हिन्दी', 'Microsoft Kalpana', 'Microsoft Ravi']);
});
t('voice gender for Hindi verbs (bolunga / bolungi)', () => {
  assert.equal(isMaleVoice('shubh_enhi_companion'), true);
  assert.equal(isMaleVoice('rahul_hi_conversational'), true);
  assert.equal(isMaleVoice('simran_enhi_companion'), false);
  assert.equal(isMaleVoice(null, 'Microsoft Ravi - English (India)'), true);
  assert.equal(isMaleVoice(null, 'Microsoft Heera - English (India)'), false);
});
t('after a game ends, the reminder offers a new game (not "Aapki chaal?")', () => {
  const chess = new ChessScreen({});
  assert.equal(chess.prompt(), 'Aapki chaal?');
  chess.chess = new Chess('7k/8/8/8/8/8/5PPP/r5K1 w - - 0 1'); // white is checkmated
  assert.equal(chess.prompt(), 'Game khatam. Ek aur game? Haan boliye.');
  const ludo = new LudoScreen({});
  assert.equal(ludo.prompt(), 'Dice phenko boliye.');
  ludo.game.phase = 'over';
  ludo.game.options = [{ token: 1, to: 5, captures: [] }]; // leftover options must not be read out
  assert.equal(ludo.prompt(), 'Game khatam. Ek aur game? Haan boliye.');
});
// Board questions: answered, and never mistaken for a move.
{
  const said = [];
  const app = { say: async (t) => { said.push(t); }, settings: { level: 'easy' }, persist() {}, voice: { prefetch() {} } };
  const cs = new ChessScreen(app);
  await cs.handle(normalise('e4 par kya hai'));
  await cs.handle(normalise('ई4 पर क्या है'));
  t('board question "e4 par kya hai" answers and does not move', () => {
    assert.equal(cs.chess.history().length, 0);
    assert.deepEqual(said, ['e4 khaali hai.', 'e4 khaali hai.']);
  });
}
t('board questions: what is on a square, where is a piece, danger, count', () => {
  const cs = new ChessScreen({});
  assert.equal(cs.answerQuestion(normalise('e2 par kya hai')), 'e2 par aapka pyada hai.');
  assert.equal(cs.answerQuestion(normalise('d8 par kya hai')), 'd8 par computer ki rani hai.');
  assert.equal(cs.answerQuestion(normalise('mera ghoda kahan hai')), 'Aapke 2 ghode: b1, g1.');
  assert.equal(cs.answerQuestion(normalise('rani kahan hai')), 'Aapki rani d1 par hai.');
  assert.equal(cs.answerQuestion(normalise('kitne mohre bache hain')), 'Aapke 16 mohre bache hain, computer ke 16. Barabar hai.');
  assert.equal(cs.answerQuestion(normalise('koi mohra khatre mein hai')), 'Koi mohra khatre mein nahi hai.');
  // White knight on e5 attacked by a pawn on d6 and not defended; pawn on c4 attacked by b5 but defended by b3.
  cs.chess = new Chess('4k3/8/3p4/1p2N3/2P5/1P6/8/4K3 w - - 0 1');
  assert.equal(cs.answerQuestion(normalise('khatre mein kya hai')), 'Khatre mein, bina bachaav: ghoda e5. Hamle mein, par bachaav hai: pyada c4.');
  assert.equal(cs.quickMatch(normalise('e5 par kya hai')), false);
});
t('engine: UCI moves parsed, three levels defined', () => {
  assert.deepEqual(parseUci('e2e4'), { from: 'e2', to: 'e4', promotion: undefined });
  assert.deepEqual(parseUci('e7e8q'), { from: 'e7', to: 'e8', promotion: 'q' });
  assert.equal(parseUci('(none)'), null);
  assert.deepEqual(Object.keys(LEVELS), ['easy', 'medium', 'hard']);
  assert.ok(LEVELS.easy.skill < LEVELS.medium.skill && LEVELS.medium.skill < LEVELS.hard.skill);
  assert.equal(normalise('madhyam').words[0], 'medium');
});
// Engine answers are used when present; built-in players take over when it is missing.
{
  const asked = [];
  const app = { settings: { level: 'medium' }, persist() {}, voice: { prefetch() {} }, say: async () => {},
    ask: async (q, onYes) => { asked.push({ q, onYes }); return true; },
    engine: { forLevel: async () => ({ from: 'e7', to: 'e5' }), hint: async () => ({ from: 'g1', to: 'f3' }) } };
  const cs = new ChessScreen(app);
  cs.chess.move('e4');
  const viaEngine = await cs.pickComputerMove();
  cs.chess = new Chess();
  await cs.handle(normalise('koi acchi chaal batao'));
  const hintQ = asked[0]?.q;
  await asked[0].onYes();
  const afterYes = cs.chess.history()[0];
  const noEngine = new ChessScreen({ settings: { level: 'hard' } });
  noEngine.chess = new Chess('r6k/8/8/8/8/8/5PPP/6K1 b - - 0 1');
  const fallback = await noEngine.pickComputerMove();
  const askedNoEngine = [];
  const plain = new ChessScreen({ settings: { level: 'easy' }, ask: async (q) => { askedNoEngine.push(q); return true; } });
  await plain.hint();
  t('engine moves and hints, with built-in fallback', () => {
    assert.equal(viaEngine.san, 'e5');
    assert.equal(hintQ, 'Salah: ghoda g1 se f3. Yahi chaal chalein? Haan ya nahi.');
    assert.equal(afterYes, 'Nf3');
    assert.equal(fallback.san, 'Ra1#');
    assert.ok(askedNoEngine[0].startsWith('Salah: ') && askedNoEngine[0].endsWith(' Yahi chaal chalein? Haan ya nahi.'));
  });
}
t('family ludo: four colours have their own start, home lane and yard', () => {
  const cells = new Set();
  for (const c of ['green', 'blue', 'red', 'yellow']) {
    const P = PLAYERS[c];
    assert.ok(new Set([0, 13, 26, 39]).has(P.start));
    [...P.homeCol, ...P.yard].forEach((rc) => { assert.ok(!cells.has(String(rc)), 'cell used twice ' + rc); cells.add(String(rc)); });
  }
  TRACK.forEach((rc) => assert.ok(!cells.has(String(rc)), 'track overlaps lane/yard ' + rc));
  // Blue's last track square leads into its home lane at the top middle.
  const g = new Ludo(Math.random, COLORS_FOR[4]);
  assert.deepEqual(TRACK[g.abs('blue', 50)], [0, 7]);
  assert.deepEqual(TRACK[g.abs('yellow', 50)], [14, 7]);
});
t('family ludo: turn order and captures between any players', () => {
  const g = new Ludo(Math.random, ['yellow', 'red', 'green', 'blue']);
  assert.deepEqual(g.players, ['green', 'blue', 'red', 'yellow']);
  ['blue', 'red', 'yellow', 'green'].forEach((next) => { g.roll(2); g.endTurn(false); assert.equal(g.turn, next); });
  // Blue lands on a yellow token: yellow goes home, blue gets another turn.
  g.turn = 'blue';
  g.tokens.blue[0] = 5;                         // abs 18
  g.tokens.yellow[2] = (20 - 39 + 52) % 52; // yellow token on abs 20, two squares ahead
  g.roll(2);
  const m = g.options.find((o) => o.token === 0);
  assert.deepEqual(m.captures, [{ color: 'yellow', token: 2 }]);
  g.apply(m);
  assert.equal(g.tokens.yellow[2], -1);
  assert.equal(g.turn, 'blue');
});
t('family ludo: names from speech, old two-player saves still load', () => {
  assert.equal(nameFrom('mera naam Rahul hai'), 'Rahul');
  assert.equal(nameFrom('neha'), 'Neha');
  assert.equal(nameFrom('राहुल'), 'राहुल');
  assert.equal(nameFrom('hai'), null);
  const old = Ludo.fromJSON({ tokens: { green: [-1, -1, -1, -1], red: [3, -1, -1, -1] }, turn: 'red', dice: 3, phase: 'roll', winner: null });
  assert.deepEqual(old.players, ['green', 'red']);
});
t('family ludo: a 4-player game always finishes with a winner', () => {
  let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const g = new Ludo(rng, COLORS_FOR[4]);
  let steps = 0;
  while (g.phase !== 'over' && steps < 20000) {
    const { options } = g.roll();
    if (!options.length) g.endTurn(false); else g.apply(g.chooseAI('hard'));
    steps++;
  }
  assert.equal(g.phase, 'over');
  assert.ok(COLORS_FOR[4].includes(g.winner));
});
// Family setup by voice: number of players, then each name; "chhodo" uses the colour name.
{
  const said = [];
  const app = { say: async (t) => { said.push(t); }, settings: { level: 'easy' }, persist() {} };
  const ls = new LudoScreen(app, { family: true });
  const before = ls.prompt();
  await ls.handle(normalise('teen log'));
  await ls.handle(normalise('mera naam Rahul hai'));
  await ls.handle(normalise('Neha'));
  await ls.handle(normalise('chhodo'));
  t('family ludo: setup by voice gives each person a colour and announces turns by name', () => {
    assert.equal(before, 'Kitne log khelenge? Do, teen ya chaar?');
    assert.equal(said[0], 'Theek hai, 3 log. Pehle khiladi, apna naam boliye. Ya "chhodo" boliye.');
    assert.equal(said[1], 'Rahul, aap hara hain. Doosre khiladi, apna naam boliye. Ya "chhodo" boliye.');
    assert.equal(said[3], 'Laal, aap laal hain. Game shuru! Rahul ki baari. Dice phenko.');
    assert.deepEqual(ls.game.players, ['green', 'blue', 'red']);
    assert.equal(ls.nameOf('blue'), 'Neha');
    assert.equal(ls.setup, null);
    assert.equal(ls.prompt(), 'Rahul ki baari. Dice phenko.');
    const saved = LudoScreen.restore(app, JSON.parse(JSON.stringify(ls.serialize())));
    assert.equal(saved.nameOf('blue'), 'Neha');
    assert.equal(saved.isHuman('red'), true);
  });
}
// Promotion through the real handler: "e8" must ask, then "ghoda" makes a knight.
{
  const said = [];
  const app = { say: async (t) => { said.push(t); }, settings: { level: 'easy' }, persist() {}, voice: { prefetch() {} } };
  const cs = new ChessScreen(app);
  cs.chess = new Chess('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
  await cs.handle(normalise('e8'));
  const askedFirst = said[0];
  const movedBeforeAnswer = cs.chess.history().length;
  await cs.handle(normalise('ghoda'));
  t('promotion by voice through the handler asks before moving', () => {
    assert.equal(askedFirst, 'Pyada kya banega? Rani, ghoda, haathi ya oont?');
    assert.equal(movedBeforeAnswer, 0);
    assert.equal(cs.chess.history({ verbose: true })[0].promotion, 'n');
  });
}
console.log(`\n${passed} tests passed`);
