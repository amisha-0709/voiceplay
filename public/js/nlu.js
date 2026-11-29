// VoicePlay language understanding: Hindi (Devanagari + romanised), English and Hinglish.
// Turns a raw transcript into normalised tokens that the game handlers can match.

export function cleanText(transcript) {
  return (transcript || '').toLowerCase().replace(/[.,!?'"।]/g, ' ').replace(/\s+/g, ' ').trim();
}

const DEVANAGARI_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

// Every spoken variant maps to one canonical word.
const LEXICON = {
  // numbers
  ek: '1', one: '1', won: '1', 'एक': '1',
  do: '2', two: '2', 'दो': '2',
  teen: '3', tin: '3', three: '3', tree: '3', 'तीन': '3',
  char: '4', chaar: '4', four: '4', for: '4', 'चार': '4',
  paanch: '5', panch: '5', five: '5', 'पांच': '5', 'पाँच': '5',
  chhe: '6', che: '6', chhah: '6', six: '6', 'छह': '6', 'छः': '6', 'छे': '6',
  saat: '7', seven: '7', 'सात': '7',
  aath: '8', eight: '8', 'आठ': '8',
  // ordinals (for "doosra wala", simple mode)
  pehla: 'first', pahla: 'first', pehle: 'first', first: 'first', 'पहला': 'first', 'पहले': 'first', 'पहली': 'first',
  doosra: 'second', dusra: 'second', doosri: 'second', dusri: 'second', second: 'second', 'दूसरा': 'second', 'दूसरी': 'second',
  teesra: 'third', tisra: 'third', third: 'third', 'तीसरा': 'third', 'तीसरी': 'third',
  // yes / no
  haan: 'yes', han: 'yes', ha: 'yes', haa: 'yes', yes: 'yes', yeah: 'yes', ok: 'yes', okay: 'yes', theek: 'yes', 'हाँ': 'yes', 'हां': 'yes', 'हा': 'yes', 'ठीक': 'yes',
  nahi: 'no', nahin: 'no', nai: 'no', no: 'no', nope: 'no', 'नहीं': 'no', 'नही': 'no', 'ना': 'no',
  // games
  ludo: 'ludo', ludu: 'ludo', 'लूडो': 'ludo', 'लुडो': 'ludo',
  chess: 'chess', ches: 'chess', shatranj: 'chess', 'चेस': 'chess', 'शतरंज': 'chess',
  // actions
  dice: 'dice', dais: 'dice', 'डाइस': 'dice', 'पासा': 'dice', pasa: 'dice',
  phenko: 'roll', feko: 'roll', phenk: 'roll', roll: 'roll', role: 'roll', chalo: 'roll', 'फेंको': 'roll', 'फेको': 'roll', 'रोल': 'roll', 'चलो': 'roll',
  token: 'token', tokan: 'token', goti: 'token', gitti: 'token', 'टोकन': 'token', 'गोटी': 'token',
  kaat: 'capture', kaato: 'capture', kat: 'capture', maaro: 'capture', maro: 'capture', takes: 'capture', take: 'capture', capture: 'capture', 'काट': 'capture', 'काटो': 'capture', 'मारो': 'capture',
  aage: 'ahead', aagey: 'ahead', ahead: 'ahead', furthest: 'ahead', 'आगे': 'ahead',
  khatre: 'danger', khatra: 'danger', danger: 'danger', 'खतरे': 'danger', 'खतरा': 'danger',
  board: 'board', bord: 'board', 'बोर्ड': 'board',
  batao: 'tell', bataiye: 'tell', tell: 'tell', describe: 'tell', 'बताओ': 'tell', 'बताइए': 'tell',
  dobara: 'repeat', dubara: 'repeat', repeat: 'repeat', again: 'repeat', 'दोबारा': 'repeat',
  dheere: 'slow', dhire: 'slow', slow: 'slow', slower: 'slow', 'धीरे': 'slow',
  home: 'home', menu: 'home', 'होम': 'home', 'मेनू': 'home', 'मेन्यू': 'home',
  help: 'help', madad: 'help', 'मदद': 'help', 'हेल्प': 'help',
  band: 'stop', stop: 'stop', exit: 'stop', 'बंद': 'stop',
  shuru: 'start', start: 'start', new: 'start', naya: 'start', kholo: 'start', open: 'start', 'शुरू': 'start', 'खोलो': 'start', 'नया': 'start',
  kaunsi: 'which', konsi: 'which', which: 'which', 'कौन': 'which', 'कौनसी': 'which',
  chaalein: 'moves', chalein: 'moves', moves: 'moves', 'चालें': 'moves',
  se: 'from', from: 'from', 'से': 'from',
  castle: 'castle', castling: 'castle', 'कैसल': 'castle', 'कासल': 'castle',
  chhota: 'short', short: 'short', 'छोटा': 'short', lamba: 'long', long: 'long', 'लंबा': 'long',
  // Phase A: undo, last move, settings, voice training
  wapas: 'undo', vapas: 'undo', waapas: 'undo', undo: 'undo', 'वापस': 'undo',
  aakhri: 'last', akhri: 'last', aakhiri: 'last', last: 'last', pichli: 'last', 'आखिरी': 'last', 'आख़िरी': 'last', 'पिछली': 'last',
  tez: 'fast', fast: 'fast', faster: 'fast', jaldi: 'fast', 'तेज़': 'fast', 'तेज': 'fast', 'जल्दी': 'fast',
  aasaan: 'easy', asaan: 'easy', aasan: 'easy', asan: 'easy', easy: 'easy', 'आसान': 'easy',
  mushkil: 'hard', muskil: 'hard', hard: 'hard', kathin: 'hard',
  madhyam: 'medium', madhyum: 'medium', medium: 'medium', beech: 'medium', 'मध्यम': 'medium',
  salah: 'hint', salaah: 'hint', sujhav: 'hint', hint: 'hint', suggest: 'hint', 'सलाह': 'hint', 'सुझाव': 'hint',
  acchi: 'good', achhi: 'good', achchi: 'good', acha: 'good', accha: 'good', good: 'good', best: 'good', 'अच्छी': 'good', 'अच्छा': 'good', 'मुश्किल': 'hard', 'कठिन': 'hard',
  beep: 'beep', bip: 'beep', chime: 'beep', 'बीप': 'beep',
  chalu: 'on', chaalu: 'on', 'चालू': 'on',
  sikhao: 'train', sikho: 'train', seekho: 'train', sikhaao: 'train', train: 'train', calibrate: 'train', 'सिखाओ': 'train', 'सीखो': 'train',
  chhodo: 'skip', chodo: 'skip', skip: 'skip', 'छोड़ो': 'skip', 'छोडो': 'skip',
  awaaz: 'voice', aawaz: 'voice', awaz: 'voice', voice: 'voice', 'आवाज़': 'voice', 'आवाज': 'voice',
  badlo: 'change', badliye: 'change', badal: 'change', change: 'change', 'बदलो': 'change', 'बदलिए': 'change',
  // board questions ("e4 par kya hai", "mera ghoda kahan hai", "kitne mohre bache hain")
  kya: 'what', kyaa: 'what', what: 'what', 'क्या': 'what',
  kahan: 'where', kaha: 'where', kahaan: 'where', where: 'where', 'कहाँ': 'where', 'कहां': 'where',
  kitne: 'howmany', kitna: 'howmany', kitni: 'howmany', many: 'howmany', 'कितने': 'howmany', 'कितना': 'howmany', 'कितनी': 'howmany',
  bache: 'left', bacha: 'left', bachi: 'left', remaining: 'left', 'बचे': 'left', 'बचा': 'left',
  family: 'family', parivaar: 'family', pariwar: 'family', parivar: 'family', 'परिवार': 'family',
  log: 'people', logon: 'people', players: 'people', khiladi: 'people', 'लोग': 'people', 'खिलाड़ी': 'people',
  // app screens: leaderboard, points, settings, demo account, continue a saved game
  leaderboard: 'leaderboard', leader: 'leaderboard', ranking: 'leaderboard', 'लीडरबोर्ड': 'leaderboard', 'रैंकिंग': 'leaderboard',
  points: 'points', point: 'points', ank: 'points', score: 'points', 'पॉइंट': 'points', 'पॉइंट्स': 'points', 'अंक': 'points', 'स्कोर': 'points',
  settings: 'settings', setting: 'settings', 'सेटिंग': 'settings', 'सेटिंग्स': 'settings',
  demo: 'demo', 'डेमो': 'demo',
  continue: 'continue', jaari: 'continue', jari: 'continue', resume: 'continue', 'जारी': 'continue',
  // chess pieces
  king: 'king', raja: 'king', badshah: 'king', 'राजा': 'king',
  queen: 'queen', rani: 'queen', wazir: 'queen', vazir: 'queen', 'रानी': 'queen', 'वज़ीर': 'queen', 'वजीर': 'queen',
  rook: 'rook', haathi: 'rook', hathi: 'rook', elephant: 'rook', 'हाथी': 'rook',
  bishop: 'bishop', oont: 'bishop', unt: 'bishop', camel: 'bishop', 'ऊंट': 'bishop', 'ऊँट': 'bishop',
  knight: 'knight', night: 'knight', ghoda: 'knight', ghora: 'knight', horse: 'knight', 'घोड़ा': 'knight', 'घोडा': 'knight',
  pawn: 'pawn', pyada: 'pawn', pyaada: 'pawn', sipahi: 'pawn', paun: 'pawn', 'प्यादा': 'pawn', 'सिपाही': 'pawn',
  // spoken file letters (chess)
  ay: 'a', 'ए': 'a', bee: 'b', be: 'b', 'बी': 'b', see: 'c', sea: 'c', si: 'c', 'सी': 'c', dee: 'd', 'डी': 'd',
  ee: 'e', 'ई': 'e', ef: 'f', eff: 'f', 'एफ': 'f', gee: 'g', ji: 'g', 'जी': 'g', aitch: 'h', edge: 'h', 'एच': 'h',
};

const PIECE_LETTER = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };
const PIECE_NAME_HI = { k: 'raja', q: 'rani', r: 'haathi', b: 'oont', n: 'ghoda', p: 'pyada' };

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// Words this user's voice produces, learnt during voice training ("awaaz sikhao"). Checked first.
let USER_LEXICON = {};
export function setUserLexicon(map) { USER_LEXICON = map || {}; }
export function canonical(word) { return USER_LEXICON[word] || LEXICON[word] || null; }
export function inLexicon(word) { return Object.prototype.hasOwnProperty.call(LEXICON, word); }

const LATIN_KEYS = Object.keys(LEXICON).filter((k) => /^[a-z]+$/.test(k) && k.length >= 4);

// Returns { words: [...canonical], raw, fuzzy: boolean }
export function normalise(transcript) {
  let text = (transcript || '').toLowerCase();
  text = text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d]);
  // split letter+digit squares spoken as one chunk e.g. "e4", "ई4"
  text = text.replace(/([a-h])([1-8])\b/g, '$1 $2');
  text = text.replace(/([a-zऀ-ॿ])(\d)/g, '$1 $2');
  text = text.replace(/[.,!?'"।]/g, ' ').replace(/-/g, ' ');
  const words = [];
  let fuzzy = false;
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (USER_LEXICON[w]) { words.push(USER_LEXICON[w]); continue; }
    if (LEXICON[w]) { words.push(LEXICON[w]); continue; }
    if (/^[a-h]$/.test(w) || /^\d+$/.test(w)) { words.push(w); continue; }
    // fuzzy match latin words against the lexicon (e.g. "tokan" -> token)
    if (/^[a-z]+$/.test(w) && w.length >= 4) {
      let best = null; let bestD = 2;
      for (const k of LATIN_KEYS) {
        const d = levenshtein(w, k);
        if (d < bestD) { best = k; bestD = d; }
      }
      if (best) { words.push(LEXICON[best]); fuzzy = true; continue; }
    }
    words.push(w);
  }
  return { words, raw: transcript, fuzzy };
}

export const has = (n, ...keys) => keys.some((k) => n.words.includes(k));
export const firstNumber = (n) => { const w = n.words.find((x) => /^\d+$/.test(x)); return w ? Number(w) : null; };
export const ordinal = (n) => {
  if (has(n, 'first')) return 0;
  if (has(n, 'second')) return 1;
  if (has(n, 'third')) return 2;
  return null;
};
export const yesNo = (n) => (has(n, 'yes') ? 'yes' : has(n, 'no') ? 'no' : null);

// Chess helpers
export function squares(n) {
  const out = [];
  const w = n.words;
  for (let i = 0; i < w.length - 1; i++) {
    if (/^[a-h]$/.test(w[i]) && /^[1-8]$/.test(w[i + 1])) out.push(w[i] + w[i + 1]);
  }
  return out;
}
export function pieces(n) {
  return n.words.filter((w) => PIECE_LETTER[w]).map((w) => PIECE_LETTER[w]);
}
export { PIECE_NAME_HI };
