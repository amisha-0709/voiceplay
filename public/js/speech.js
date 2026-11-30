// Voice engine: always-on recognition + spoken replies, never hearing itself.
// Listening uses the browser's built-in Web Speech API (no keys).
// Speaking uses Sarvam Bulbul through our server when SARVAM_API_KEY is set, else the browser's own voice.

const CONFIDENCE_MIN = 0.6;
const CLOUD_WAIT_MS = 2500; // if Sarvam has not answered by then, say this reply with the browser voice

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
// Male voices, so the app can say "bolunga" instead of "bolungi" (Hindi verbs follow the speaker's gender).
const MALE_SPEAKERS = new Set(['shubh', 'rahul', 'aditya', 'amit', 'ashutosh', 'kabir', 'manan', 'sumit', 'tarun', 'aayan',
  'anand', 'mohit', 'rohan', 'dev', 'varun', 'ratan', 'sunny', 'mani', 'gokul', 'vijay', 'rehan', 'soham', 'advait', 'ashok',
  'mahesh', 'kunal', 'nachiket', 'girish', 'mukul', 'vaibhav', 'vipul', 'chirag', 'aryaman', 'arnab', 'bimal', 'ashwin',
  'deven', 'kalpit', 'ojas', 'rustom', 'sarang', 'bhavik', 'chetan', 'nilesh', 'harpreet', 'jaspal', 'aravind', 'manan']);
const MALE_DEVICE_VOICE = /\b(ravi|hemant|madhur|prabhat|david|mark|george|guy|rishi)\b/i;
export function isMaleVoice(cloudSpeaker, deviceVoiceName) {
  if (cloudSpeaker) return MALE_SPEAKERS.has(cloudSpeaker.split('_')[0]);
  return MALE_DEVICE_VOICE.test(deviceVoiceName || '');
}

// "simran_enhi_companion" -> "Simran"
export const speakerLabel = (s) => s.split('_')[0].replace(/^./, (c) => c.toUpperCase());

export class Voice {
  constructor({ onHeard, onInterim, onStatus, onCaption, onVoiceInfo }) {
    this.onHeard = onHeard;
    this.onInterim = onInterim || (() => false);
    this.onStatus = onStatus;
    this.onCaption = onCaption;
    this.onVoiceInfo = onVoiceInfo || (() => {});
    this.rate = 0.9;
    this.chime = true;
    this.speaking = false;
    this.wantListening = false;
    this.lastSaid = '';
    this.utterId = 0;
    this.current = null;
    this.voiceName = null; // chosen browser voice, by name
    this.speakerName = null; // chosen Sarvam speaker
    this.cloud = null; // { speakers, fails } when the server has a Sarvam key
    this.audioCache = new Map();
    this.voices = [];
    this.loadVoices();
    if (window.speechSynthesis) {
      window.speechSynthesis.addEventListener?.('voiceschanged', () => { this.loadVoices(); this.reportVoice(); });
    }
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
    // Chime when the mic is really open, so a user who speaks on the beep is heard from the first word.
    this.rec.onstart = () => {
      if (this.chimeNext) { this.chimeNext = false; if (this.chime) chime(); }
      this.onStatus('listening');
    };
  }

  // ---------- listening ----------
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

  safeStart() {
    try { this.rec.start(); this.handled.clear(); this.onStatus('listening'); } catch { /* already running */ }
  }

  listen() {
    if (!this.supported) { this.onStatus('error', 'Voice not supported here. Please use Chrome.'); return; }
    this.wantListening = true;
    if (!this.speaking) this.safeStart();
  }

  // ---------- which voice ----------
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

  usingCloud() { return !!(this.cloud && this.cloud.fails < 3); }
  cloudSpeaker() { return this.cloud.speakers.includes(this.speakerName) ? this.speakerName : this.cloud.speakers[0]; }

  voiceLabel() {
    if (this.usingCloud()) return `${speakerLabel(this.cloudSpeaker())} (Sarvam)`;
    const v = this.currentVoice();
    return v ? shortVoiceName(v) : 'browser';
  }
  reportVoice() { this.onVoiceInfo(this.voiceLabel()); }
  isMale() { return this.usingCloud() ? isMaleVoice(this.cloudSpeaker()) : isMaleVoice(null, this.currentVoice()?.name); }

  // Ask our server whether a Sarvam key is set. Safe to call many times.
  setupCloud() {
    if (!this.cloudReady) {
      this.cloudReady = fetch('/api/config', { cache: 'no-store' })
        .then((r) => r.json())
        .then((c) => { if (c.tts === 'sarvam' && c.speakers && c.speakers.length) this.cloud = { speakers: c.speakers, fails: 0 }; })
        .catch(() => {})
        .then(() => this.reportVoice());
    }
    return this.cloudReady;
  }

  // "awaaz badlo": move to the next voice. Returns its display name, or null if there is only one.
  nextVoice() {
    if (this.usingCloud()) {
      const list = this.cloud.speakers;
      if (list.length < 2) return null;
      this.speakerName = list[(list.indexOf(this.cloudSpeaker()) + 1) % list.length];
    } else {
      this.loadVoices();
      if (this.voices.length < 2) return null;
      const i = this.voices.indexOf(this.currentVoice());
      this.voiceName = this.voices[(i + 1) % this.voices.length].name;
    }
    this.reportVoice();
    return this.voiceLabel().replace(' (Sarvam)', '');
  }

  // ---------- speaking ----------
  async fetchCloud(text) {
    const speaker = this.cloudSpeaker();
    const pace = Math.round(Math.min(2, Math.max(0.5, this.rate / 0.9)) * 100) / 100;
    const key = `${speaker}|${pace}|${text}`;
    // The cache holds promises, so a reply already being prefetched is not requested twice.
    if (this.audioCache.has(key)) return this.audioCache.get(key);
    const p = (async () => {
      const r = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, speaker, pace }),
        signal: AbortSignal.timeout(8000), // keeps filling the cache even after we gave up waiting
      });
      if (!r.ok) throw new Error(`tts ${r.status}`);
      return audioCtx.decodeAudioData(await r.arrayBuffer());
    })();
    this.audioCache.set(key, p);
    p.catch(() => this.audioCache.delete(key)); // failures are retried next time
    if (this.audioCache.size > 150) this.audioCache.delete(this.audioCache.keys().next().value);
    return p;
  }

  speakBrowser(text, done) {
    if (!window.speechSynthesis) { done(); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voice = this.currentVoice();
    u.lang = voice ? voice.lang : 'hi-IN';
    if (voice) u.voice = voice;
    u.rate = this.rate;
    u.onend = done;
    u.onerror = done;
    // Safety net: some browsers never fire onend.
    setTimeout(done, 1500 + text.length * 90 / this.rate);
    const reason = this.browserReason;
    this.browserReason = null;
    u.onstart = () => this.markAudio(reason ? `browser, cloud ${reason}` : 'browser');
    window.speechSynthesis.speak(u);
  }

  speakCloud(text, done, token) {
    const fetchStart = performance.now();
    let settled = false; // cloud audio started, or we switched to the browser voice
    const fallback = (why) => {
      if (settled) return;
      settled = true;
      console.warn(`[VoicePlay] cloud voice ${why}; using the browser voice for this reply`);
      if (this.utterId !== token) { done(); return; }
      this.browserReason = why;
      this.speakBrowser(text, done);
    };
    const slow = setTimeout(() => fallback(`slow (no audio after ${CLOUD_WAIT_MS} ms)`), CLOUD_WAIT_MS);
    this.fetchCloud(text).then((buf) => {
      clearTimeout(slow);
      this.cloud.fails = 0;
      if (settled) return; // too late for this reply, but the audio is cached for next time
      settled = true;
      this.lastFetchCached = performance.now() - fetchStart < 30; // already fetched or prefetched
      if (this.utterId !== token) { done(); return; }
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      src.onended = done;
      if (this.current) this.current.stop = () => { try { src.stop(); } catch { /* ended */ } };
      src.start();
      this.markAudio(this.lastFetchCached ? 'cache' : 'cloud');
      setTimeout(done, buf.duration * 1000 + 3000);
    }).catch((e) => {
      // A real error (no internet, quota, server error). Slowness alone never turns the cloud voice off.
      clearTimeout(slow);
      this.cloud.fails += 1;
      if (!this.usingCloud()) this.reportVoice();
      fallback(`failed (${e.name === 'TimeoutError' ? 'timeout' : e.message})`);
    });
  }

  say(text) {
    this.lastSaid = text;
    this.onCaption('said', text);
    if (this.current && this.current.stop) this.current.stop();
    const token = ++this.utterId;
    this.speaking = true;
    this.onStatus('speaking');
    try { this.rec && this.rec.abort(); } catch { /* ignore */ }
    return new Promise((resolve) => {
      // Each reply tracks its own finish, so cancelling an older reply cannot strand this one.
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.utterId !== token) { resolve(); return; }
        this.speaking = false;
        if (this.wantListening) {
          this.chimeNext = true; // played from rec.onstart
          // A short pause so speaker lag (Bluetooth, TV audio) is not heard as the user. The chime marks the start.
          setTimeout(() => this.safeStart(), 350);
        }
        resolve();
      };
      this.current = { stop: null };
      if (this.usingCloud() && audioCtx) this.speakCloud(text, done, token);
      else this.speakBrowser(text, done);
    });
  }

  // Fetch a reply's audio ahead of time (e.g. the computer's move while yours is spoken). Never counts as a failure.
  prefetch(text) {
    if (this.usingCloud() && audioCtx && text) this.fetchCloud(text).catch(() => {});
  }

  // ?debug=1: time from "heard" to the reply's first sound.
  markHeard() { this.heardAt = performance.now(); }
  markAudio(source) {
    if (!this.heardAt) return;
    const ms = Math.round(performance.now() - this.heardAt);
    this.heardAt = null;
    (window.__vpTimings = window.__vpTimings || []).push({ ms, source, text: this.lastSaid });
    if (this.debug) {
      console.log(`[VoicePlay] heard -> audio ${ms} ms (${source})`);
      this.onStatus(this.speaking ? 'speaking' : 'listening', `${ms} ms (${source})`);
    }
  }

  repeat() { return this.say(this.lastSaid || 'Abhi kuch nahi kaha.'); }
}
