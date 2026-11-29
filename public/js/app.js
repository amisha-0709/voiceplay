// VoicePlay app shell: home hub, global commands, confirmations, silence and failure handling,
// voice settings, voice training, save/resume and keeping the screen awake.
import { Voice, unlockAudio } from './speech.js';
import { normalise, has, yesNo, firstNumber, cleanText, inLexicon, setUserLexicon } from './nlu.js';
import { LudoScreen } from './ludo.js';
import { ChessScreen } from './chessgame.js';
import { Engine } from './engine.js';

const KNOWN = new Set(['ludo', 'chess', 'dice', 'roll', 'token', 'capture', 'ahead', 'danger', 'board', 'tell', 'repeat',
  'slow', 'home', 'help', 'stop', 'start', 'which', 'moves', 'castle', 'king', 'queen', 'rook', 'bishop', 'knight', 'pawn',
  'first', 'second', 'third', 'yes', 'no', 'short', 'long', '1', '2', '3', '4', '5', '6',
  'undo', 'last', 'fast', 'easy', 'hard', 'beep', 'on', 'train', 'skip', 'voice', 'change',
  'what', 'where', 'howmany', 'left', 'medium', 'hint', 'good', 'family', 'people']);

// Voice training: the user repeats these, and we remember how the recogniser hears *their* voice.
const CALIB = ['Ludo', 'Chess', 'dice phenko', 'haan', 'nahi', 'token chaar', 'doosra', 'ghoda'];

const KEYS = { save: 'vp-save', settings: 'vp-settings', lex: 'vp-user-lexicon', phrases: 'vp-user-phrases', trained: 'vp-trained' };
const load = (k, fallback) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
const store = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

class App {
  constructor() {
    this.screen = 'home';
    this.game = null;
    this.confirm = null; // { question, onYes, onNo }
    this.calib = null; // { i } while voice training runs
    this.failures = 0;
    this.busy = false;
    this.silenceTimer = null;
    this.engine = new Engine(); // Stockfish, loaded the first time chess opens
    this.settings = { rate: 0.9, level: 'easy', chime: true, voice: null, speaker: null, ...load(KEYS.settings, {}) };
    this.userLex = load(KEYS.lex, {});
    this.phrases = load(KEYS.phrases, {});
    setUserLexicon(this.userLex);
    this.voice = new Voice({
      onHeard: (alts) => this.onHeard(alts),
      onInterim: (text) => this.onInterim(text),
      onStatus: (s, msg) => this.setStatus(s, msg),
      onCaption: (kind, text) => this.caption(kind, text),
      onVoiceInfo: (label) => { const el = document.getElementById('voice-label'); if (el) el.textContent = `Awaaz: ${label}`; },
    });
    this.applySettings();
    this.voice.setupCloud(); // Sarvam voice if the server has a key
    this.voice.debug = new URLSearchParams(location.search).has('debug'); // ?debug=1 shows reply timings
  }

  say(text) { return this.voice.say(text).then(() => this.armSilence()); }

  // Hindi verbs follow the speaker's gender: g('bolunga', 'bolungi') matches the current voice.
  g(male, female) { return this.voice.isMale() ? male : female; }

  // ---------- settings ----------
  applySettings() {
    this.voice.rate = this.settings.rate;
    this.voice.chime = this.settings.chime;
    this.voice.voiceName = this.settings.voice;
    this.voice.speakerName = this.settings.speaker;
    store(KEYS.settings, this.settings);
  }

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

  async open(kind, opts = {}) {
    this.game = kind === 'ludo' ? new LudoScreen(this, opts) : new ChessScreen(this);
    if (kind === 'chess') this.engine.start().catch(() => {}); // load while the intro is spoken
    this.show(kind);
    this.game.render();
    this.failures = 0;
    store(KEYS.save, null); // a new game replaces any unfinished one
    await this.say(this.game.intro());
  }

  // ---------- save / resume ----------
  isOver() {
    const g = this.game;
    if (!g) return true;
    return g instanceof LudoScreen ? g.game.phase === 'over' : g.chess.isGameOver();
  }

  persist() { store(KEYS.save, this.game && !this.isOver() ? this.game.serialize() : null); }

  async resume(save) {
    try {
      this.game = save.kind === 'ludo' ? LudoScreen.restore(this, save) : ChessScreen.restore(this, save);
      if (save.kind === 'chess') this.engine.start().catch(() => {});
    } catch {
      store(KEYS.save, null);
      return this.say('Pichla game khul nahi paaya. Ludo khelna hai ya Chess?');
    }
    this.show(save.kind);
    this.game.render();
    this.failures = 0;
    await this.say(this.game.resumeText());
    return this.game.afterResume();
  }

  setStatus(state, msg) {
    const dot = document.getElementById('mic-dot');
    dot.className = `dot ${state}`;
    document.getElementById('mic-text').textContent = msg || { listening: `Sun ${this.g('raha', 'rahi')} hoon`, speaking: `Bol ${this.g('raha', 'rahi')} hoon`, error: 'Mic error' }[state];
  }

  caption(kind, text) {
    document.getElementById(kind === 'heard' ? 'cap-heard' : 'cap-said').textContent = text;
  }

  // ---------- silence: repeat options after 10s, reassure after 30s, never skip a turn ----------
  armSilence() {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.longSilence);
    const waitingOnUser = this.screen === 'home' || this.calib || (this.game && this.isUsersTurn());
    if (!waitingOnUser) return;
    this.silenceTimer = setTimeout(() => {
      if (this.busy || this.voice.speaking) return;
      this.voice.say(this.confirm ? this.confirm.question : this.currentPrompt());
    }, 10000);
    this.longSilence = setTimeout(() => {
      if (!this.busy && !this.voice.speaking) this.voice.say(`Main intezaar kar ${this.g('raha', 'rahi')} hoon. Jab chahein boliye.`);
    }, 30000);
  }

  isUsersTurn() {
    const g = this.game;
    if (g instanceof LudoScreen) return g.waitingForPerson();
    return g.chess.turn() === 'w' || g.chess.isGameOver();
  }

  currentPrompt() {
    if (this.calib) return `Boliye: ${CALIB[this.calib.i]}.`;
    if (this.screen === 'home') return 'Ludo ya Chess? Boliye.';
    return this.game.prompt();
  }

  // ---------- input ----------
  applyPhrases(text) { return this.phrases[cleanText(text)] || text; }

  // Interim transcripts: act at once only on an exact, legal game command (saves ~1 second a move).
  onInterim(text) {
    if (this.busy || this.voice.speaking || this.confirm || this.calib || !text) return false;
    const n = normalise(this.applyPhrases(text));
    let ok = false;
    if (this.screen === 'home') ok = has(n, 'ludo') !== has(n, 'chess') && n.words.length <= 3;
    else if (this.game) ok = this.game.quickMatch(n);
    if (!ok) return false;
    this.caption('heard', text);
    this.onHeard([text]);
    return true;
  }

  async onHeard(alternatives) {
    if (this.busy) return;
    this.busy = true;
    this.voice.markHeard();
    const replyBefore = this.voice.utterId;
    clearTimeout(this.silenceTimer);
    clearTimeout(this.longSilence);
    try {
      if (this.calib) { await this.calibHeard(alternatives); return; }
      let result = false;
      let recognisedSomething = false;
      for (const alt of alternatives.map((a) => this.applyPhrases(a))) {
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
      // Nothing was said (e.g. TV noise ignored): don't let a later reminder count as this reply's delay.
      if (this.voice.utterId === replyBefore) this.voice.heardAt = null;
      this.busy = false;
      this.armSilence();
    }
  }

  async route(n) {
    // A pending yes/no question takes priority.
    if (this.confirm) {
      const yn = yesNo(n);
      const c = this.confirm;
      if (yn === 'yes') { this.confirm = null; await c.onYes(); return true; }
      if (yn === 'no') {
        this.confirm = null;
        if (c.onNo) await c.onNo(); else await this.say(`Theek hai. ${this.currentPrompt()}`);
        return true;
      }
    }
    // Global commands work on every screen.
    if (has(n, 'repeat')) { await this.voice.repeat(); return true; }
    if (await this.settingsCommand(n)) return true;
    if (has(n, 'train')) { await this.startCalib(); return true; }
    if (has(n, 'help')) {
      await this.say(this.screen === 'home'
        ? 'Boliye: Ludo ya Chess. Kabhi bhi: dobara bolo, tez bolo, awaaz badlo, awaaz sikhao, home.'
        : this.game.help());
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
      if (has(n, 'ludo')) {
        // "family ludo", "parivaar ke saath ludo", "chaar log ludo": 2-4 people on one phone
        const family = has(n, 'family', 'people');
        await this.open('ludo', family ? { family, count: firstNumber(n) } : {});
        return true;
      }
      if (has(n, 'chess')) { await this.open('chess'); return true; }
      return false;
    }
    return this.game.handle(n);
  }

  // "dheere bolo", "tez bolo", "beep band/chalu", "aasaan", "mushkil". Saved for next time.
  async settingsCommand(n) {
    const s = this.settings;
    let reply = null;
    if (has(n, 'voice') && has(n, 'change')) {
      const name = this.voice.nextVoice();
      if (!name) reply = 'Is phone mein abhi ek hi awaaz hai.';
      else {
        s.voice = this.voice.voiceName;
        s.speaker = this.voice.speakerName;
        reply = `Ab meri nayi awaaz, ${name}. Kaisi lagi?`;
      }
    } else if (has(n, 'beep')) {
      if (has(n, 'stop', 'no')) { s.chime = false; reply = 'Theek hai, beep band.'; }
      else { s.chime = true; reply = 'Theek hai, beep chalu.'; }
    } else if (has(n, 'slow')) {
      s.rate = Math.max(0.6, Math.round((s.rate - 0.15) * 100) / 100);
      reply = s.rate <= 0.6 ? `Isse dheere nahi bol ${this.g('sakta', 'sakti')}.` : `Theek hai, ab dheere ${this.g('bolunga', 'bolungi')}.`;
    } else if (has(n, 'fast')) {
      s.rate = Math.min(1.35, Math.round((s.rate + 0.15) * 100) / 100);
      reply = s.rate >= 1.35 ? `Isse tez nahi bol ${this.g('sakta', 'sakti')}.` : `Theek hai, ab thoda tez ${this.g('bolunga', 'bolungi')}.`;
    } else if (has(n, 'easy') && !has(n, 'token')) {
      s.level = 'easy'; reply = 'Theek hai, computer ab aasaan khelega.';
    } else if (has(n, 'medium') && !has(n, 'token')) {
      s.level = 'medium'; reply = 'Theek hai, computer ab madhyam khelega.';
    } else if (has(n, 'hard') && !has(n, 'token')) {
      s.level = 'hard'; reply = 'Theek hai, computer ab mushkil khelega.';
    }
    if (!reply) return false;
    this.applySettings();
    await this.say(reply);
    return true;
  }

  async ask(question, onYes, onNo) {
    this.confirm = { question, onYes, onNo };
    await this.say(question);
    return true;
  }

  // ---------- voice training ("awaaz sikhao") ----------
  async startCalib() {
    this.calib = { i: 0, learned: 0 };
    await this.say(`Main shabd ${this.g('bolunga', 'bolungi')}, aap wahi doharaiye. Chhodna ho to chhodo boliye. Boliye: ${CALIB[0]}.`);
  }

  async calibHeard(alts) {
    const first = normalise(alts[0]);
    if (has(first, 'skip')) return this.finishCalib();
    if (has(first, 'repeat')) return this.voice.repeat();
    const target = CALIB[this.calib.i];
    const learned = this.learn(alts, target);
    if (learned) this.calib.learned += 1;
    this.calib.i += 1;
    const ack = learned ? 'Yaad rakh liya.' : 'Badhiya.';
    if (this.calib.i >= CALIB.length) return this.finishCalib(ack);
    return this.say(`${ack} Ab boliye: ${CALIB[this.calib.i]}.`);
  }

  // Returns true if we learnt something new about how this user's speech is transcribed.
  learn(alts, target) {
    const targetWords = normalise(target).words;
    const matches = (a) => { const w = normalise(this.applyPhrases(a)).words; return targetWords.every((t) => w.includes(t)); };
    if (alts.some(matches)) return false; // already understood
    const heard = cleanText(alts[0]);
    const hn = normalise(heard);
    // Never learn a phrase that already means a different command (e.g. hearing "nahi" for "haan").
    if (!heard || hn.words.some((w) => KNOWN.has(w) && !targetWords.includes(w))) return false;
    this.phrases[heard] = target;
    const hw = heard.split(' ');
    const tw = cleanText(target).split(' ');
    if (hw.length === tw.length) {
      hw.forEach((w, i) => {
        if (w !== tw[i] && !inLexicon(w) && !/^([a-h]|\d+)$/.test(w)) this.userLex[w] = normalise(tw[i]).words[0];
      });
    }
    setUserLexicon(this.userLex);
    store(KEYS.lex, this.userLex);
    store(KEYS.phrases, this.phrases);
    return true;
  }

  async finishCalib(ack) {
    const done = this.calib && this.calib.i >= CALIB.length;
    this.calib = null;
    store(KEYS.trained, true);
    const msg = done ? `${ack} Ho gaya! Ab main aapki awaaz behtar ${this.g('samjhunga', 'samjhungi')}.` : 'Theek hai, chhod diya.';
    await this.say(`${msg} ${this.currentPrompt()}`);
  }

  // ---------- start ----------
  async keepAwake() {
    // A sleeping screen stops the mic, and these users cannot tap to wake it.
    try { if ('wakeLock' in navigator) this.wakeLock = await navigator.wakeLock.request('screen'); } catch { /* not supported */ }
  }

  async begin() {
    document.getElementById('gate').hidden = true;
    this.started = true;
    store('vp-mic-ok', 1);
    unlockAudio();
    this.keepAwake();
    // Load voices (Chrome loads them asynchronously).
    window.speechSynthesis && window.speechSynthesis.getVoices();
    await this.voice.setupCloud();
    setTimeout(() => this.prewarm(), 3000); // after the first reply has started, whichever screen comes first
    this.voice.listen();
    this.show('home');
    const save = load(KEYS.save, null);
    if (save && (save.kind === 'ludo' || save.kind === 'chess')) {
      const name = save.kind === 'ludo' ? 'Ludo' : 'Chess';
      return this.ask(`Namaste! Aapka pichla ${name} game adhoora hai. Jaari rakhein? Haan ya nahi.`,
        () => this.resume(save),
        async () => { store(KEYS.save, null); await this.say('Theek hai. Ludo khelna hai ya Chess?'); });
    }
    if (!load(KEYS.trained, false)) {
      return this.ask('Namaste! Kya main aapki awaaz seekh loon? Ek minute lagega. Haan ya nahi.',
        () => this.startCalib(),
        async () => { store(KEYS.trained, true); await this.say('Theek hai. Ludo khelna hai ya Chess?'); });
    }
    return this.goHome();
  }

  // Load the fixed replies' audio in the background after the first tap, so they play instantly later.
  async prewarm() {
    const phrases = [
      'Aap green hain. Dice phenko boliye.', "Aap white hain. Apni chaal boliye, jaise 'knight f3'.",
      'Dice phenko boliye.', 'Aapki chaal?', 'Ludo ya Chess? Boliye.',
      'Samajh nahi aaya. Dobara boliye, ya help boliye.', 'Game chhod kar home jaana hai? Haan ya nahi.',
    ];
    for (const text of phrases) {
      if (!this.voice.usingCloud()) return;
      await this.voice.fetchCloud(text).catch(() => {});
    }
  }
}

const app = new App();
window.voiceplay = app;

document.getElementById('gate-btn').addEventListener('click', () => app.begin());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && app.started) app.keepAwake();
});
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
