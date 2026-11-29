// Voice engine: always-on recognition + spoken replies, never hearing itself.
// Uses the browser's built-in Web Speech API, so no API keys are needed.

const CONFIDENCE_MIN = 0.6;

// Short two-note chime that tells the user "your turn to speak".
let audioCtx = null;
export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && !audioCtx) audioCtx = new AC();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* no audio: the chime is optional */ }
}
function chime() {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    [660, 880].forEach((freq, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.12);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.09);
      o.stop(t + i * 0.09 + 0.14);
    });
  } catch { /* ignore */ }
}

// Rank the voices this device has: natural/neural Hindi first (Edge: Swara, Madhur), then Google Hindi
// (Chrome, Android), then any Hindi voice, then Indian English (reads Hinglish far better than US voices).
export function voiceScore(v) {
  const name = v.name.toLowerCase();
  const hindi = /^hi/i.test(v.lang);
  const indianEnglish = /^en[-_]in/i.test(v.lang);
  if (!hindi && !indianEnglish) return -1;
  let s = hindi ? 100 : 40;
  if (/natural|neural|wavenet|premium|enhanced|online/.test(name)) s += 50;
  if (/google/.test(name)) s += 30;
  if (!v.localService) s += 5;
  return s;
}
export function shortVoiceName(v) {
  return v.name.replace(/^(Microsoft|Google|Apple)\s+/i, '').replace(/\s*[-(].*$/, '').replace(/\s+Online.*$/i, '').trim() || v.name;
}

export class Voice {
  constructor({ onHeard, onInterim, onStatus, onCaption }) {
    this.onHeard = onHeard;
    this.onInterim = onInterim || (() => false);
    this.onStatus = onStatus;
    this.onCaption = onCaption;
    this.rate = 0.9;
    this.chime = true;
    this.speaking = false;
    this.wantListening = false;
    this.lastSaid = '';
    this.voiceName = null; // user's chosen voice, by name
    this.voices = [];
    this.loadVoices();
    if (window.speechSynthesis) window.speechSynthesis.addEventListener?.('voiceschanged', () => this.loadVoices());
    this.handled = new Set(); // result indices (this session) already acted on from an interim transcript
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.supported = !!SR;
    if (!SR) return;
    this.rec = new SR();
    this.rec.lang = 'hi-IN';
    this.rec.continuous = true;
    this.rec.interimResults = true;
    this.rec.maxAlternatives = 3;
    this.rec.onresult = (e) => this.handleResult(e);
    this.rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.onStatus('error', e.error === 'not-allowed' ? 'Mic permission blocked'
        : e.error === 'network' ? 'Internet nahi hai, dobara koshish…' : `Mic error: ${e.error}`);
      setTimeout(() => this.listen(), 3000);
    };
    this.rec.onend = () => { if (this.wantListening && !this.speaking) this.safeStart(); };
  }

  handleResult(e) {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      const alt = res[0];
      if (this.handled.has(i)) continue;
      if (!res.isFinal) {
        this.onCaption('heard', `${alt.transcript}…`);
        // Fast path: an exact, legal command acts now instead of waiting ~1s for the final result.
        if (this.onInterim(alt.transcript.trim())) this.handled.add(i);
        continue;
      }
      // Chrome on some phones reports confidence 0 for every result; only filter when it is real.
      if (alt.confidence > 0 && alt.confidence < CONFIDENCE_MIN) {
        this.onCaption('heard', `(ignored: "${alt.transcript.trim()}")`);
        continue;
      }
      const alternatives = Array.from(res).map((a) => a.transcript.trim());
      this.onCaption('heard', alternatives[0]);
      this.onHeard(alternatives);
    }
  }

  loadVoices() {
    if (!window.speechSynthesis) return;
    this.voices = window.speechSynthesis.getVoices()
      .filter((v) => voiceScore(v) >= 0)
      .sort((a, b) => voiceScore(b) - voiceScore(a));
  }

  currentVoice() {
    if (!this.voices.length) this.loadVoices();
    return this.voices.find((v) => v.name === this.voiceName) || this.voices[0] || null;
  }

  // "awaaz badlo": move to the next voice on this device. Returns the new voice, or null if there is only one.
  nextVoice() {
    this.loadVoices();
    if (this.voices.length < 2) return null;
    const i = this.voices.indexOf(this.currentVoice());
    const v = this.voices[(i + 1) % this.voices.length];
    this.voiceName = v.name;
    return v;
  }

  safeStart() {
    try { this.rec.start(); this.handled.clear(); this.onStatus('listening'); } catch { /* already running */ }
  }

  listen() {
    if (!this.supported) { this.onStatus('error', 'Voice not supported here. Please use Chrome.'); return; }
    this.wantListening = true;
    if (!this.speaking) this.safeStart();
  }

  say(text) {
    this.lastSaid = text;
    this.onCaption('said', text);
    if (!window.speechSynthesis) return Promise.resolve();
    return new Promise((resolve) => {
      this.speaking = true;
      this.onStatus('speaking');
      try { this.rec && this.rec.abort(); } catch { /* ignore */ }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voice = this.currentVoice();
      u.lang = voice ? voice.lang : 'hi-IN';
      if (voice) u.voice = voice;
      u.rate = this.rate;
      // Each utterance tracks its own finish, so cancelling an older reply cannot strand this one.
      const token = (this.utterId = (this.utterId || 0) + 1);
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.utterId !== token) { resolve(); return; }
        this.speaking = false;
        if (this.wantListening) {
          if (this.chime) chime();
          // Start listening just after the chime so the mic does not hear it.
          setTimeout(() => this.safeStart(), this.chime ? 300 : 250);
        }
        resolve();
      };
      u.onend = done;
      u.onerror = done;
      // Safety net: some browsers never fire onend.
      setTimeout(done, 1500 + text.length * 90 / this.rate);
      window.speechSynthesis.speak(u);
    });
  }

  repeat() { return this.say(this.lastSaid || 'Abhi kuch nahi kaha.'); }
}
