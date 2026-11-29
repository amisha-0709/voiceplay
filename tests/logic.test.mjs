// Run: node tests/logic.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import { normalise, squares, pieces, firstNumber, ordinal, yesNo } from '../public/js/nlu.js';
import { Ludo, TRACK } from '../public/js/ludo.js';
import { Chess } from '../public/vendor/chess.js';
import { resolveMove } from '../public/js/chessgame.js';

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
  assert.deepEqual(m.captures, [0]);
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
console.log(`\n${passed} tests passed`);
