// VoicePlay app shell: home hub, global commands, confirmations, silence and failure handling,
// voice settings, voice training, save/resume and keeping the screen awake.
import { Voice, unlockAudio } from './speech.js';
import { normalise, has, yesNo, firstNumber, cleanText, inLexicon, setUserLexicon } from './nlu.js';
import { LudoScreen } from './ludo.js';
import { ChessScreen } from './chessgame.js';
import { Engine } from './engine.js';
import { UI } from './ui.js';
import { nameFrom } from './ludo.js';
import { loadProfile, saveProfile, newProfile, demoProfile, dailyCheckIn, awardGame, rankLine } from './profile.js';

const KNOWN = new Set(['ludo', 'chess', 'dice', 'roll', 'token', 'capture', 'ahead', 'danger', 'board', 'tell', 'repeat',
  'slow', 'home', 'help', 'stop', 'start', 'which', 'moves', 'castle', 'king', 'queen', 'rook', 'bishop', 'knight', 'pawn',
  'first', 'second', 'third', 'yes', 'no', 'short', 'long', '1', '2', '3', '4', '5', '6',
  'undo', 'last', 'fast', 'easy', 'hard', 'beep', 'on', 'train', 'skip', 'voice', 'change',
  'what', 'where', 'howmany', 'left', 'medium', 'hint', 'good', 'family', 'people',
  'leaderboard', 'points', 'settings', 'demo', 'continue']);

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
    this.profile = loadProfile();
    this.signup = null; // { stage: 'name' | 'confirm', name } while a new player says their name
    this.pendingPoints = null; // spoken with the game-over line
    this.settings = { rate: 0.9, level: 'easy', chime: true, voice: null, speaker: null, ...load(KEYS.settings, {}) };
    this.userLex = load(KEYS.lex, {});
    this.phrases = load(KEYS.phrases, {});
    setUserLexicon(this.userLex);
    this.ui = new UI(this);
    this.voice = new Voice({
      onHeard: (alts) => this.onHeard(alts),
      onInterim: (text) => this.onInterim(text),
      onStatus: (s, msg) => this.setStatus(s, msg),
      onCaption: (kind, text) => this.caption(kind, text),
      onVoiceInfo: (label) => {
        const el = document.getElementById('voice-label');
        if (el) el.textContent = `Awaaz: ${label}`;
        if (this.screen === 'settings') this.ui.renderSettings();
      },
    });
    this.applySettings();
    this.voice.setupCloud(); // Sarvam voice if the server has a key
    this.voice.debug = new URLSearchParams(location.search).has('debug'); // ?debug=1 shows reply timings
  }

  say(text) {
    if (this.pendingPoints) {
      // "... Aap jeet gaye! 80 point mile. Ek aur game?"
      const pts = this.pendingPoints;
      this.pendingPoints = null;
      text = text.includes('Ek aur game?') ? text.replace('Ek aur game?', `${pts} Ek aur game?`) : `${text} ${pts}`;
    }
    this.ui.chips();
    return this.voice.say(text).then(() => this.armSilence());
  }

  // Hindi verbs follow the speaker's gender: g('bolunga', 'bolungi') matches the current voice.
  g(male, female) { return this.voice.isMale() ? male : female; }

  // ---------- settings ----------
  applySettings() {
    this.voice.rate = this.settings.rate;
    this.voice.chime = this.settings.chime;
    this.voice.voiceName = this.settings.voice;
    this.voice.speakerName = this.settings.speaker;
    store(KEYS.settings, this.settings);
    if (this.ui && this.screen === 'settings') this.ui.renderSettings(this.lastChanged);
  }

  savedGame() {
    const save = load(KEYS.save, null);
    return save && (save.kind === 'ludo' || save.kind === 'chess') ? save : null;
  }
  isTrained() { return !!load(KEYS.trained, false); }
  calibWord() { return this.calib ? CALIB[Math.min(this.calib.i, CALIB.length - 1)] : ''; }

  // ---------- screen ----------
  show(name) {
    this.screen = name;
    document.querySelectorAll('section[data-screen]').forEach((el) => { el.hidden = el.dataset.screen !== name; });
    this.ui.screen(name);
  }

  async goHome() {
    this.game = null;
    this.show('home');
    const name = this.profile && !this.profile.demo ? ` ${this.profile.name}` : '';
    await this.say(`Namaste${name}! Ludo khelna hai ya Chess?`);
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

  persist() {
    store(KEYS.save, this.game && !this.isOver() ? this.game.serialize() : null);
    this.checkOver();
  }

  // ---------- points when a game ends ----------
  checkOver() {
    const g = this.game;
    if (!g || !this.isOver() || !this.profile) return;
    const board = g instanceof LudoScreen ? g.game : g.chess;
    if (g.awardedFor === board) return; // once per game
    g.awardedFor = board;
    let outcome; let kind; let detail;
    if (g instanceof LudoScreen) {
      kind = 'Ludo';
      outcome = g.family ? 'family' : g.game.winner === 'green' ? 'win' : 'loss';
      detail = g.family ? `${g.nameOf(g.game.winner)} jeete` : 'vs computer';
    } else {
      kind = 'Shatranj';
      const c = g.chess;
      outcome = c.isCheckmate() ? (c.turn() === 'b' ? 'win' : 'loss') : 'draw';
      detail = `${Math.ceil(c.history().length / 2)} chaal · ${{ easy: 'Aasaan', medium: 'Madhyam', hard: 'Mushkil' }[this.settings.level] || 'Aasaan'}`;
    }
    const res = awardGame(this.profile, outcome);
    const name = this.profile.demo ? '' : this.profile.name;
    const title = outcome === 'win' ? `Shabaash,<br><em>${name || 'champion'}!</em>`
      : outcome === 'draw' ? 'Barabar <em>mukabla!</em>'
      : outcome === 'family' ? `Badhai ho, <em>${g.nameOf ? g.nameOf(g.game.winner) : ''}!</em>`
      : 'Agli baar <em>pakka!</em>';
    const moved = res.rankAfter < res.rankBefore ? `Rank ${res.rankBefore} → ${res.rankAfter}` : `Rank ${res.rankAfter}`;
    this.ui.showResult({ kind, detail, outcome, title, coin: outcome === 'win' ? 'Jeet' : outcome === 'draw' ? 'Draw' : 'Khel', lines: res.lines, total: res.total, sum: this.profile.points, badges: res.badges, rankText: moved });
    const badge = res.badges.length ? ` Naya badge: ${res.badges[0]}.` : '';
    this.pendingPoints = `${res.total} point mile.${badge}`;
  }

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
    this.ui.status(state, msg || { listening: `Sun ${this.g('raha', 'rahi')} hoon`, speaking: `Bol ${this.g('raha', 'rahi')} hoon`, error: 'Mic error' }[state]);
  }

  caption(kind, text) { this.ui.caption(kind, text); }

  // ---------- silence: repeat options after 10s, reassure after 30s, never skip a turn ----------
  armSilence() {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.longSilence);
    const waitingOnUser = !this.game || this.calib || this.signup || this.isUsersTurn();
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
    if (this.signup) return this.signup.stage === 'confirm' ? `Kya aapka naam ${this.signup.name} hai? Haan ya nahi.` : 'Apna naam boliye. Ya demo boliye.';
    if (this.screen === 'bye') return '';
    if (!this.game) return 'Ludo ya Chess? Boliye.';
    return this.game.prompt();
  }

  // ---------- input ----------
  applyPhrases(text) { return this.phrases[cleanText(text)] || text; }

  // Interim transcripts: act at once only on an exact, legal game command (saves ~1 second a move).
  onInterim(text) {
    if (this.busy || this.voice.speaking || this.confirm || this.calib || this.signup || !text) return false;
    const n = normalise(this.applyPhrases(text));
    let ok = false;
    if (!this.game) ok = has(n, 'ludo') !== has(n, 'chess') && n.words.length <= 3 && !has(n, 'family', 'people');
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
      if (this.signup) { await this.signupHeard(alternatives); return; }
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
      await this.say(!this.game
        ? 'Boliye: Ludo, Chess, continue, leaderboard ya settings. Kabhi bhi: dobara bolo, tez bolo, awaaz badlo, awaaz sikhao, home.'
        : this.game.help());
      return true;
    }
    if (has(n, 'home') && this.screen !== 'home') {
      if (!this.game || this.isOver()) { await this.goHome(); return true; }
      return this.ask('Game chhod kar home jaana hai? Haan ya nahi.', () => this.goHome());
    }
    // Leaderboard and settings: open the page when no game is running; mid-game, just say the answer.
    if (has(n, 'leaderboard') || (has(n, 'points') && !has(n, 'token'))) {
      if (this.game && !this.isOver()) { await this.say(rankLine(this.profile)); return true; }
      this.game = null;
      this.show('leaderboard');
      await this.say(this.leaderboardText());
      return true;
    }
    if (has(n, 'settings')) {
      if (this.game && !this.isOver()) { await this.say(this.settingsText()); return true; }
      this.game = null;
      this.show('settings');
      await this.say(this.settingsText());
      return true;
    }
    if (has(n, 'stop')) {
      return this.ask('VoicePlay band karna hai? Haan ya nahi.', async () => {
        await this.voice.say('Phir milenge! Alvida.');
        this.voice.wantListening = false;
        try { this.voice.rec.abort(); } catch { /* ignore */ }
        this.show('bye');
      });
    }
    if (!this.game) {
      if (has(n, 'continue')) {
        const save = this.savedGame();
        if (!save) { await this.say('Koi adhoora game nahi hai. Ludo ya Chess boliye.'); return true; }
        await this.resume(save);
        return true;
      }
      // Both games in one phrase is usually the app's own question heard back ("Ludo khelna hai ya Chess?")
      // or room noise: ask instead of guessing.
      if (has(n, 'ludo') && has(n, 'chess')) { await this.say('Ludo ya Chess? Ek hi boliye.'); return true; }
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
    this.lastChanged = has(n, 'voice') ? 'voice' : has(n, 'beep') ? 'chime' : has(n, 'slow', 'fast') ? 'rate' : 'level';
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
    const prev = this.screen === 'train' ? this.calib?.prev : this.screen;
    this.calib = { i: 0, learned: 0, flags: [], prev };
    this.show('train');
    this.ui.train(CALIB, 0, []);
    await this.say(`Main shabd ${this.g('bolunga', 'bolungi')}, aap wahi doharaiye. Chhodna ho to chhodo boliye. Boliye: ${CALIB[0]}.`);
  }

  async calibHeard(alts) {
    const first = normalise(alts[0]);
    if (has(first, 'skip')) return this.finishCalib();
    if (has(first, 'repeat')) return this.voice.repeat();
    const target = CALIB[this.calib.i];
    const learned = this.learn(alts, target);
    if (learned) this.calib.learned += 1;
    this.calib.flags.push(learned);
    this.calib.i += 1;
    this.ui.train(CALIB, this.calib.i, this.calib.flags);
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
    const prev = this.calib?.prev;
    this.calib = null;
    store(KEYS.trained, true);
    this.show(prev && !['signup', 'train', 'gate', 'bye'].includes(prev) ? prev : 'home');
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
    if (!this.profile) return this.startSignup();
    return this.afterProfile();
  }

  // ---------- voice signup: say your name, confirm with haan / nahi, or say "demo" ----------
  async startSignup() {
    this.signup = { stage: 'name', name: null };
    this.show('signup');
    this.ui.signupName('…', 'Apna naam boliye.');
    await this.say('Namaste! VoicePlay mein swagat hai. Aapka naam kya hai? Bas naam boliye. Sirf dekhna ho to demo boliye.');
  }

  async signupHeard(alts) {
    const s = this.signup;
    const n = normalise(this.applyPhrases(alts[0]));
    if (has(n, 'demo')) return this.finishSignup(demoProfile());
    if (has(n, 'repeat')) return this.voice.repeat();
    if (s.stage === 'confirm') {
      const yn = yesNo(n);
      if (yn === 'yes') return this.finishSignup(newProfile(s.name));
      if (yn === 'no') {
        s.stage = 'name';
        this.ui.signupName('…', 'Naam dobara boliye. Ya spell karein.');
        return this.say('Theek hai. Apna naam dobara boliye.');
      }
    }
    if (s.stage === 'name' && yesNo(n)) return this.say('Apna naam boliye. Ya demo boliye.');
    // A new name, either first time or straight after a wrong guess ("nahi, Amisha").
    const name = nameFrom(alts[0].replace(/\b(nahi|nahin|no|mera|naam|hai|my|name|is)\b/gi, ' '));
    if (!name) return this.say('Naam samajh nahi aaya. Dobara boliye.');
    s.name = name;
    s.stage = 'confirm';
    this.ui.signupName(name, 'Sahi hai to “haan” boliye, galat ho to “nahi”.');
    return this.say(`Kya aapka naam ${name} hai? Haan ya nahi.`);
  }

  async finishSignup(profile) {
    this.signup = null;
    this.profile = profile;
    saveProfile(profile);
    if (profile.demo) await this.say('Demo account khul gaya. Isme pehle se kuch points hain.');
    else await this.say(`Swagat hai, ${profile.name}!`);
    return this.afterProfile();
  }

  async afterProfile() {
    this.show('home');
    dailyCheckIn(this.profile); // +5 once a day, shown in the points pill
    this.ui.renderProfile();
    const save = load(KEYS.save, null);
    if (save && (save.kind === 'ludo' || save.kind === 'chess')) {
      const name = save.kind === 'ludo' ? 'Ludo' : 'Chess';
      return this.ask(`Namaste${this.profile.demo ? '' : ` ${this.profile.name}`}! Aapka pichla ${name} game adhoora hai. Jaari rakhein? Haan ya nahi.`,
        () => this.resume(save),
        async () => { store(KEYS.save, null); await this.say('Theek hai. Ludo khelna hai ya Chess?'); });
    }
    if (!load(KEYS.trained, false)) {
      return this.ask('Kya main aapki awaaz seekh loon? Ek minute lagega. Haan ya nahi.',
        () => this.startCalib(),
        async () => { store(KEYS.trained, true); await this.say('Theek hai. Ludo khelna hai ya Chess?'); });
    }
    return this.goHome();
  }

  leaderboardText() {
    return `${rankLine(this.profile)} Khelne ke liye Ludo ya Chess boliye.`;
  }

  settingsText() {
    const s = this.settings;
    const rate = s.rate < 0.85 ? 'dheere' : s.rate > 1.0 ? 'tez' : 'normal';
    const level = { easy: 'aasaan', medium: 'madhyam', hard: 'mushkil' }[s.level] || 'aasaan';
    return `Speed ${rate}, level ${level}, beep ${s.chime ? 'chalu' : 'band'}. Badalne ke liye boliye, jaise dheere bolo, ya mushkil.`;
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
