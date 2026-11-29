// VoicePlay app shell: home hub, global commands, confirmations, silence and failure handling.
import { Voice } from './speech.js';
import { normalise, has, yesNo } from './nlu.js';
import { LudoScreen } from './ludo.js';
import { ChessScreen } from './chessgame.js';

const KNOWN = new Set(['ludo', 'chess', 'dice', 'roll', 'token', 'capture', 'ahead', 'danger', 'board', 'tell', 'repeat',
  'slow', 'home', 'help', 'stop', 'start', 'which', 'moves', 'castle', 'king', 'queen', 'rook', 'bishop', 'knight', 'pawn',
  'first', 'second', 'third', 'yes', 'no', 'short', 'long', '1', '2', '3', '4', '5', '6']);

class App {
  constructor() {
    this.screen = 'home';
    this.game = null;
    this.confirm = null; // { question, onYes }
    this.failures = 0;
    this.busy = false;
    this.silenceTimer = null;
    this.voice = new Voice({
      onHeard: (alts) => this.onHeard(alts),
      onStatus: (s, msg) => this.setStatus(s, msg),
      onCaption: (kind, text) => this.caption(kind, text),
    });
  }

  say(text) { return this.voice.say(text).then(() => this.armSilence()); }

  // ---------- screen ----------
  show(name) {
    this.screen = name;
    document.querySelectorAll('[data-screen]').forEach((el) => { el.hidden = el.dataset.screen !== name; });
  }

  async goHome() {
    this.game = null;
    this.show('home');
    await this.say('Namaste! VoicePlay mein swagat hai. Ludo khelna hai ya Chess?');
  }

  async open(kind) {
    this.game = kind === 'ludo' ? new LudoScreen(this) : new ChessScreen(this);
    this.show(kind);
    this.game.render();
    this.failures = 0;
    await this.say(this.game.intro());
  }

  setStatus(state, msg) {
    const dot = document.getElementById('mic-dot');
    dot.className = `dot ${state}`;
    document.getElementById('mic-text').textContent = msg || { listening: 'Sun rahi hoon', speaking: 'Bol rahi hoon', error: 'Mic error' }[state];
  }

  caption(kind, text) {
    document.getElementById(kind === 'heard' ? 'cap-heard' : 'cap-said').textContent = text;
  }

  // ---------- silence: repeat options after 10s, reassure after 30s, never skip a turn ----------
  armSilence() {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.longSilence);
    const waitingOnUser = this.screen === 'home' || (this.game && this.isUsersTurn());
    if (!waitingOnUser) return;
    this.silenceTimer = setTimeout(() => {
      if (this.busy || this.voice.speaking) return;
      this.voice.say(this.confirm ? this.confirm.question : this.currentPrompt());
    }, 10000);
    this.longSilence = setTimeout(() => {
      if (!this.busy && !this.voice.speaking) this.voice.say('Main intezaar kar rahi hoon. Jab chahein boliye.');
    }, 30000);
  }

  isUsersTurn() {
    const g = this.game;
    if (g instanceof LudoScreen) return g.game.turn === 'green' || g.game.phase === 'over';
    return g.chess.turn() === 'w' || g.chess.isGameOver();
  }

  currentPrompt() {
    if (this.screen === 'home') return 'Ludo ya Chess? Boliye.';
    return this.game.prompt();
  }

  // ---------- input ----------
  async onHeard(alternatives) {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.silenceTimer);
    clearTimeout(this.longSilence);
    try {
      let result = false;
      let recognisedSomething = false;
      for (const alt of alternatives) {
        const n = normalise(alt);
        if (n.words.some((w) => KNOWN.has(w))) recognisedSomething = true;
        result = await this.route(n);
        if (result) break;
      }
      if (result === true) this.failures = 0;
      else if (result === 'error') this.failures += 1;
      else if (recognisedSomething) {
        this.failures += 1;
        await this.say('Samajh nahi aaya. Dobara boliye, ya help boliye.');
      }
      // Two failed attempts in a row: switch to the simple numbered mode.
      if (this.failures >= 2 && this.game) {
        this.failures = 0;
        await this.say(this.game.enterSimpleMode());
      }
    } finally {
      this.busy = false;
      this.armSilence();
    }
  }

  async route(n) {
    // A pending yes/no question takes priority.
    if (this.confirm) {
      const yn = yesNo(n);
      if (yn === 'yes') { const c = this.confirm; this.confirm = null; await c.onYes(); return true; }
      if (yn === 'no') { this.confirm = null; await this.say(`Theek hai. ${this.currentPrompt()}`); return true; }
    }
    // Global commands work on every screen.
    if (has(n, 'repeat')) { await this.voice.repeat(); return true; }
    if (has(n, 'slow')) { await this.voice.slower(); return true; }
    if (has(n, 'help')) {
      await this.say(this.screen === 'home' ? 'Boliye: Ludo ya Chess. Kabhi bhi: dobara bolo, dheere bolo, home.' : this.game.help());
      return true;
    }
    if (has(n, 'home') && this.screen !== 'home') {
      return this.ask('Game chhod kar home jaana hai? Haan ya nahi.', () => this.goHome());
    }
    if (has(n, 'stop')) {
      return this.ask('VoicePlay band karna hai? Haan ya nahi.', async () => {
        await this.voice.say('Phir milenge! Alvida.');
        this.voice.wantListening = false;
        try { this.voice.rec.abort(); } catch { /* ignore */ }
        this.show('bye');
      });
    }
    if (this.screen === 'home') {
      if (has(n, 'ludo')) { await this.open('ludo'); return true; }
      if (has(n, 'chess')) { await this.open('chess'); return true; }
      return false;
    }
    return this.game.handle(n);
  }

  async ask(question, onYes) {
    this.confirm = { question, onYes };
    await this.say(question);
    return true;
  }

  async begin() {
    document.getElementById('gate').hidden = true;
    try { localStorage.setItem('vp-mic-ok', '1'); } catch { /* ignore */ }
    // Load voices (Chrome loads them asynchronously).
    window.speechSynthesis && window.speechSynthesis.getVoices();
    this.voice.listen();
    await this.goHome();
  }
}

const app = new App();
window.voiceplay = app;

document.getElementById('gate-btn').addEventListener('click', () => app.begin());
if (!app.voice.supported) {
  document.getElementById('gate-note').textContent = 'Is browser mein voice support nahi hai. Android par Chrome use karein.';
}

// Test console (for judges/devs without a mic): open with ?test=1. Typed text goes through the same voice pipeline.
if (new URLSearchParams(location.search).has('test')) {
  const box = document.getElementById('test-console');
  box.hidden = false;
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = box.querySelector('input');
    app.caption('heard', input.value);
    app.onHeard([input.value]);
    input.value = '';
  });
}
