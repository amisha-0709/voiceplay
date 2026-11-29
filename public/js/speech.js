// Voice engine: always-on recognition + spoken replies, never hearing itself.
// Uses the browser's built-in Web Speech API, so no API keys are needed.

const CONFIDENCE_MIN = 0.6;

export class Voice {
  constructor({ onHeard, onStatus, onCaption }) {
    this.onHeard = onHeard;
    this.onStatus = onStatus;
    this.onCaption = onCaption;
    this.rate = 0.9;
    this.speaking = false;
    this.wantListening = false;
    this.lastSaid = '';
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
      this.onStatus('error', e.error === 'not-allowed' ? 'Mic permission blocked' : `Mic error: ${e.error}`);
      setTimeout(() => this.listen(), 3000);
    };
    this.rec.onend = () => { if (this.wantListening && !this.speaking) this.safeStart(); };
  }

  handleResult(e) {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      const alt = res[0];
      if (!res.isFinal) { this.onCaption('heard', `${alt.transcript}…`); continue; }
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
    try { this.rec.start(); this.onStatus('listening'); } catch { /* already running */ }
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
      u.lang = 'hi-IN';
      u.rate = this.rate;
      const hindi = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith('hi'));
      if (hindi) u.voice = hindi;
      // Each utterance tracks its own finish, so cancelling an older reply cannot strand this one.
      const token = (this.utterId = (this.utterId || 0) + 1);
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.utterId === token) this.speaking = false;
        else { resolve(); return; }
        if (this.wantListening) setTimeout(() => this.safeStart(), 250);
        resolve();
      };
      u.onend = done;
      u.onerror = done;
      // Safety net: some browsers never fire onend.
      setTimeout(done, 1500 + text.length * 90);
      window.speechSynthesis.speak(u);
    });
  }

  repeat() { return this.say(this.lastSaid || 'Abhi kuch nahi kaha.'); }
  slower() { this.rate = Math.max(0.6, this.rate - 0.15); return this.say('Theek hai, ab dheere bolungi.'); }
}
