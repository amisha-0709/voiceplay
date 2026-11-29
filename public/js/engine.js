// Stockfish 19 (lite, single-threaded WASM) in a Web Worker, spoken to over UCI.
// Loaded only when chess needs it. If it cannot load or is too slow, callers fall back to the built-in players.

const ENGINE_URL = 'vendor/stockfish/stockfish-19-lite-single.js';

// Computer strength per spoken level. Skill Level is Stockfish's own 0-20 handicap.
export const LEVELS = {
  easy: { skill: 0, depth: 1, label: 'aasaan' },
  medium: { skill: 6, movetime: 300, label: 'madhyam' },
  hard: { skill: 15, movetime: 700, label: 'mushkil' },
};
const HINT = { skill: 20, movetime: 600 };

// "e7e8q" -> { from: 'e7', to: 'e8', promotion: 'q' }
export function parseUci(uci) {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci || '');
  return m ? { from: m[1], to: m[2], promotion: m[3] } : null;
}

export class Engine {
  constructor(url = ENGINE_URL) {
    this.url = url;
    this.worker = null;
    this.ready = null; // promise: resolves when the engine answered "readyok", rejects if it cannot start
    this.queue = Promise.resolve();
    this.listeners = new Set();
    this.broken = false;
  }

  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(this.url);
      } catch (e) { this.broken = true; reject(e); return; }
      this.worker.onmessage = (e) => { const line = String(e.data); this.listeners.forEach((fn) => fn(line)); };
      this.worker.onerror = () => { this.broken = true; reject(new Error('engine failed to load')); };
      const timer = setTimeout(() => { this.broken = true; reject(new Error('engine start timeout')); }, 12000);
      this.waitFor((l) => l === 'readyok').then(() => { clearTimeout(timer); resolve(); });
      this.send('uci');
      this.send('isready');
    });
    this.ready.catch(() => {});
    return this.ready;
  }

  send(cmd) { this.worker && this.worker.postMessage(cmd); }

  waitFor(test, ms = 0) {
    return new Promise((resolve, reject) => {
      const fn = (line) => { if (test(line)) { this.listeners.delete(fn); clearTimeout(t); resolve(line); } };
      const t = ms ? setTimeout(() => { this.listeners.delete(fn); reject(new Error('engine timeout')); }, ms) : null;
      this.listeners.add(fn);
    });
  }

  // Best move for the side to move in `fen`, or null if the engine is unavailable or too slow.
  bestMove(fen, { skill = 20, depth, movetime } = {}) {
    const run = async () => {
      if (this.broken) return null;
      try {
        await this.start();
        this.send(`setoption name Skill Level value ${skill}`);
        this.send('ucinewgame');
        this.send('isready');
        await this.waitFor((l) => l === 'readyok', 4000);
        this.send(`position fen ${fen}`);
        this.send(depth ? `go depth ${depth}` : `go movetime ${movetime || 500}`);
        const line = await this.waitFor((l) => l.startsWith('bestmove'), (movetime || 1000) + 4000);
        return parseUci(line.split(' ')[1]);
      } catch {
        this.send('stop');
        return null;
      }
    };
    // One search at a time.
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  forLevel(fen, level) { return this.bestMove(fen, LEVELS[level] || LEVELS.easy); }
  hint(fen) { return this.bestMove(fen, HINT); }
}
