// VoicePlay UI layer: draws screens, the voice orb, captions, conversation log and the "say this" chips.
// Nothing here listens for taps or clicks: the voice is the only controller. Chips are labels, not buttons.
import { diceHTML } from './pieces.js';
import { leaderboard, rankOf, initials } from './profile.js';
import { PIECE_NAME_HI } from './nlu.js';

const LIGHT = new Set(['home', 'leaderboard', 'settings']);
const NAV = { home: 'home', ludo: 'ludo', chess: 'chess', leaderboard: 'leaderboard', settings: 'settings' };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MIC = '<svg width="14" height="14" aria-hidden="true"><use href="#i-mic"/></svg>';
const q = (s) => `“${s}”`;

export class UI {
  constructor(app) {
    this.app = app;
    this.log = [];
    this.lastHeard = '';
    const gd = $('gate-dice'); if (gd) gd.innerHTML = diceHTML(5);
    const dd = $('dash-dice'); if (dd) dd.innerHTML = diceHTML(6);
  }

  // ---------- voice state ----------
  status(state, text) {
    const v = $('voice');
    if (v) v.className = `voice ${state || ''}`;
    const t = $('mic-text'); if (t) t.textContent = text;
    this.chips();
  }

  caption(kind, text) {
    const el = $(kind === 'heard' ? 'cap-heard' : 'cap-said');
    if (el) el.textContent = text;
    if (!text || text === '—') return;
    if (kind === 'heard') {
      if (text.endsWith('…') || text.startsWith('(ignored')) return; // interim or noise: caption only
      if (text === this.lastHeard) return;
      this.lastHeard = text;
      this.addLog('u', text);
    } else {
      this.lastHeard = '';
      this.addLog('a', text);
    }
  }

  addLog(who, text) {
    const last = this.log[this.log.length - 1];
    if (last && last.who === who && last.text === text) return;
    this.log.push({ who, text });
    if (this.log.length > 8) this.log.shift();
    const box = $('vlog');
    if (!box) return;
    box.innerHTML = this.log.map((m) => `<p class="${m.who}"><span class="who">${m.who === 'u' ? 'Aap' : 'VoicePlay'}</span>${esc(m.who === 'u' ? q(m.text) : m.text)}</p>`).join('');
  }

  // ---------- screens ----------
  screen(name) {
    document.body.dataset.screen = name;
    document.body.dataset.theme = LIGHT.has(name) ? 'light' : 'dark';
    document.querySelectorAll('[data-nav]').forEach((el) => el.classList.toggle('on', el.dataset.nav === NAV[name]));
    if (name !== 'ludo' && name !== 'chess') this.hideResult();
    if (name === 'home') this.renderHome();
    if (name === 'leaderboard') this.renderLeaderboard();
    if (name === 'settings') this.renderSettings();
    this.renderProfile();
    this.chips();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  renderProfile() {
    const p = this.app.profile;
    const pts = $('pts-text'); if (pts) pts.textContent = `${p ? p.points : 0} points`;
    const av = $('avatar'); if (av) av.textContent = initials(p?.name);
    const you = $('chess-you'); if (you) you.textContent = `${p?.name || 'Aap'} · Safed`;
    const yav = $('chess-you-av'); if (yav) yav.textContent = initials(p?.name);
  }

  renderHome() {
    const p = this.app.profile;
    const set = (k, v) => document.querySelectorAll(`[data-bind="${k}"]`).forEach((el) => { el.textContent = v; });
    set('name', p?.name || 'dost');
    set('streak', `${p?.streak || 0} din streak`);
    set('rank', `Rank ${rankOf(p) || '–'}`);
    set('wins', `${p?.wins || 0} jeet · ${p?.games || 0} games`);
    const save = this.app.savedGame();
    const card = $('continue-card');
    if (card) card.classList.toggle('empty', !save);
    const ct = $('continue-text');
    if (ct) ct.textContent = save ? `${save.kind === 'ludo' ? 'Ludo' : 'Shatranj'} · adhoora game, wahin se shuru` : 'Koi adhoora game nahi.';
  }

  renderLeaderboard() {
    const list = leaderboard(this.app.profile);
    const top = [list[1], list[0], list[2]];
    const heights = [96, 132, 76];
    const pod = $('podium');
    if (pod) {
      pod.innerHTML = top.map((x, i) => `<div class="pcol${x.me ? ' me' : ''}">
        ${i === 1 ? '<svg class="crown" viewBox="0 0 26 18" aria-hidden="true"><path d="M2 16 L4 4 L9 10 L13 2 L17 10 L22 4 L24 16 Z" fill="#C9A96E"/></svg>' : ''}
        <span class="av">${esc(initials(x.name))}<span class="on${x.rank % 3 === 0 ? ' away' : ''}"></span></span>
        <span class="nm2">${esc(x.name)}${x.me ? ' (Aap)' : ` · ${esc(x.city)}`}</span><span class="pt2">${x.points.toLocaleString('en-IN')}</span>
        <div class="blk${x.rank === 1 ? ' one' : ''}" style="height:${heights[i]}px"><b>${x.rank}</b></div></div>`).join('');
    }
    const me = list.find((x) => x.me);
    let rows = list.slice(3, 8);
    if (me && me.rank > 8) rows = [...list.slice(3, 7), me];
    const box = $('lrows');
    if (box) {
      box.innerHTML = rows.map((x) => `<div class="lrow${x.me ? ' me' : ''}"><span class="rk">${x.rank}</span>
        <span class="av">${esc(initials(x.name))}<span class="on${x.rank % 2 ? '' : ' away'}"></span></span>
        <span class="nm"><b>${esc(x.name)}${x.me ? ' (Aap)' : ''}</b><span>${x.me ? `${x.streak} din streak` : `${esc(x.city)} · ${x.streak} din streak`}</span></span>
        <span class="sc">${x.points.toLocaleString('en-IN')}</span></div>`).join('');
    }
  }

  renderSettings(changed) {
    const s = this.app.settings;
    const rate = s.rate < 0.85 ? 'Dheere' : s.rate > 1.0 ? 'Tez' : 'Normal';
    const level = { easy: 'Aasaan', medium: 'Madhyam', hard: 'Mushkil' }[s.level] || 'Aasaan';
    const voice = ($('voice-label')?.textContent || '').replace('Awaaz: ', '') || 'Default';
    const trained = this.app.isTrained() ? 'Ho gaya' : 'Baaki hai';
    const rows = [
      ['rate', 'Bolne ki speed', rate, ['dheere bolo', 'tez bolo']],
      ['level', 'Computer ka level', level, ['aasaan', 'madhyam', 'mushkil']],
      ['voice', 'VoicePlay ki awaaz', voice, ['awaaz badlo']],
      ['chime', 'Sunne ki beep', s.chime ? 'Chalu' : 'Band', ['beep band', 'beep chalu']],
      ['train', 'Awaaz training', trained, ['awaaz sikhao']],
      ['lang', 'Bhasha', 'Hindi · English · Hinglish', ['kisi bhi bhasha mein boliye']],
    ];
    const box = $('sets');
    if (!box) return;
    box.innerHTML = rows.map(([k, label, val, says]) => `<div class="set${k === changed ? ' changed' : ''}"><div class="hd"><b>${label}</b><span class="val">${esc(val)}</span></div>
      <span class="sayit">Boliye ${says.map((x) => `<q>${x}</q>`).join(' ya ')}</span></div>`).join('');
  }

  // ---------- signup + training ----------
  signupName(name, hint) {
    const n = $('signup-name'); if (n) n.textContent = name || '…';
    const h = $('signup-hint'); if (h) h.textContent = hint || '';
    this.chips();
  }

  train(words, i, learned) {
    const box = $('train-tiles');
    if (box) {
      box.innerHTML = words.map((w, k) => {
        const state = k < i ? 'ok' : k === i ? 'now' : '';
        const label = k < i ? `<svg width="14" height="14" aria-hidden="true"><use href="#i-check"/></svg>${learned[k] ? 'Yaad rakh liya' : 'Samajh gaya'}`
          : k === i ? '<span style="width:8px;height:8px;border-radius:50%;background:#C4B2FA"></span>Ab boliye…' : 'Agla';
        return `<div class="tile ${state}"><span class="w">${esc(w)}</span><span class="s">${label}</span></div>`;
      }).join('');
    }
    const done = Math.min(i, words.length);
    const c = $('train-count'); if (c) c.textContent = `${done} / ${words.length} shabd`;
    const pct = Math.round((done / words.length) * 100);
    const p = $('train-pct'); if (p) p.textContent = `${pct}%`;
    const bar = $('train-bar'); if (bar) bar.style.width = `${pct}%`;
    this.chips();
  }

  // ---------- result ----------
  showResult(r) {
    const box = $('result');
    if (!box) return;
    $('res-kind').textContent = `${r.kind} · ${r.detail}`;
    $('res-title').innerHTML = r.title;
    $('res-coin').innerHTML = `<em>${esc(r.coin)}</em>`;
    box.querySelector('.coin').classList.toggle('dim', r.outcome === 'loss');
    $('res-lines').innerHTML = r.lines.map((l) => `<div class="prow"><span>${esc(l.label)}</span><b>+${l.pts}</b></div>`).join('');
    $('res-total').textContent = `+${r.total}`;
    $('res-sum').textContent = `${r.sum} points`;
    const badges = [...r.badges.map((b) => `Naya badge: ${b}`), r.rankText].filter(Boolean);
    $('res-badges').innerHTML = badges.map((b) => `<span class="pill"><svg width="16" height="16" aria-hidden="true"><use href="#i-badge"/></svg>${esc(b)}</span>`).join('');
    box.hidden = false;
    this.renderProfile();
    this.chips();
  }

  hideResult() { const box = $('result'); if (box && !box.hidden) { box.hidden = true; this.chips(); } }

  // Called by the boards after each render.
  boardRendered(over) { if (!over) this.hideResult(); this.chips(); }

  // ---------- "say this" chips ----------
  chips() {
    const box = $('chips');
    if (!box) return;
    const list = this.chipList();
    box.innerHTML = list.map((c, i) => {
      const cls = typeof c === 'object' ? c.cls : i === 0 ? 'main' : '';
      const text = typeof c === 'object' ? c.text : c;
      return `<span class="chip ${cls}">${cls === 'main' || cls === 'rose' ? MIC : ''}${esc(text)}</span>`;
    }).join('');
  }

  chipList() {
    const a = this.app;
    if (a.confirm) return [q('Haan'), q('Nahi')];
    if (a.signup) return a.signup.stage === 'confirm' ? [q('Haan'), q('Nahi'), q('Demo')] : ['Apna naam boliye', q('Demo')];
    if (a.calib) return [q(a.calibWord()), q('Dobara'), q('Chhodo')];
    const g = a.game;
    const over = [q('Haan — ek aur game'), q('Leaderboard'), q('Home')];
    if (g && g.game) { // Ludo
      const lg = g.game;
      if (g.setup) return g.setup.count ? ['Apna naam boliye', q('Chhodo')] : [q('Do'), q('Teen'), q('Chaar')];
      if (lg.phase === 'over') return over;
      if (!g.isHuman(lg.turn)) return [{ text: 'Computer ki baari…', cls: '' }, q('Board batao')];
      if (lg.phase === 'roll') return [q('Dice phenko'), q('Board batao'), q('Help'), q('Home')];
      const opts = lg.options.map((m) => q(`Token ${m.token + 1}`));
      const cap = lg.options.some((m) => m.captures?.length) ? [{ text: q('Kaat do'), cls: 'rose' }] : [];
      return [...cap, ...opts, q('Board batao')];
    }
    if (g && g.chess) { // Shatranj
      const c = g.chess;
      if (c.isGameOver()) return over;
      const p = g.pending;
      if (p) {
        if (p.kind === 'promo') return [q('Rani'), q('Ghoda'), q('Haathi'), q('Oont')];
        if (p.kind === 'castle') return [q('Chhota castle'), q('Lamba castle')];
        if (p.kind === 'list') return p.moves.map((_, i) => q(['Pehla', 'Doosra', 'Teesra', 'Chautha', 'Paanchva'][i]));
        return p.moves.map((m) => q(`${m.from} wala`));
      }
      if (c.turn() !== 'w') return [{ text: 'Computer soch raha hai…', cls: '' }, q('Board batao')];
      const legal = c.moves({ verbose: true });
      const ex = legal.find((m) => m.piece === 'n') || legal.find((m) => m.piece === 'p') || legal[0];
      const example = ex ? q(`${PIECE_NAME_HI[ex.piece]} ${ex.to}`) : q('e2 se e4');
      return [example, q('Acchi chaal batao'), q('Wapas lo'), q('Board batao'), q('Home')];
    }
    if (a.screen === 'leaderboard') return [q('Ludo'), q('Shatranj'), q('Mere points'), q('Home')];
    if (a.screen === 'settings') return [q('Dheere bolo'), q('Tez bolo'), q('Mushkil'), q('Awaaz badlo'), q('Beep band'), q('Home')];
    if (a.screen === 'bye') return [];
    const home = [q('Ludo'), q('Shatranj')];
    if (a.savedGame()) home.push(q('Continue'));
    return [...home, q('Chaar log ludo'), q('Leaderboard'), q('Settings'), q('Awaaz sikhao')];
  }
}
