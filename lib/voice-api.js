// Shared voice API used by both the Docker server (server.js) and Vercel functions (api/*.js).
// If SARVAM_API_KEY is set, /api/tts turns text into speech with Sarvam Bulbul; the key never reaches the browser.

const RAW_KEY = (process.env.SARVAM_API_KEY || '').trim();
const KEY = /^your-/i.test(RAW_KEY) ? '' : RAW_KEY; // the .env.example placeholder counts as "not set"
export const MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash';
// Hinglish ("enhi") and Hindi conversational voices. The first one is the default VoicePlay voice.
export const SPEAKERS = (process.env.SARVAM_SPEAKERS
  || 'shubh_enhi_companion,simran_enhi_companion,ishita_enhi_companion,ritu_hi_conversation,rahul_hi_conversational')
  .split(',').map((s) => s.trim()).filter(Boolean);
const MAX_TEXT = 400; // VoicePlay replies are short; this also limits cost if the link is abused
const PER_MINUTE = 60; // per client IP

export const hasKey = () => !!KEY;
let coldStart = true; // first request handled by this server instance

// Most replies repeat ("Dice phenko boliye", "Aapki chaal"), so cache the audio: faster and cheaper.
const cache = new Map();
const CACHE_MAX = 800;
const cacheGet = (k) => { const v = cache.get(k); if (v) { cache.delete(k); cache.set(k, v); } return v; };
const cacheSet = (k, v) => { cache.set(k, v); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); };

const hits = new Map();
function allowed(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length <= PER_MINUTE;
}

function clientIp(req) {
  // On Vercel the platform sets the forwarded header; elsewhere it could be faked, so use the socket.
  if (process.env.VERCEL) return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return req.socket?.remoteAddress || '';
}

export function sendJson(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 4096) {
  // Vercel has usually parsed JSON already.
  if (req.body !== undefined) return Promise.resolve(typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function sarvam(text, speaker, pace) {
  const body = {
    text, language_code: 'hi-IN', model: MODEL, speaker, pace,
    output_audio_codec: 'mp3', speech_sample_rate: 24000, enable_preprocessing: true,
  };
  const call = (b) => fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'api-subscription-key': KEY },
    body: JSON.stringify(b),
    signal: AbortSignal.timeout(10000),
  });
  let r = await call(body);
  // A speaker name the model does not know returns 400: retry once with the model's default voice.
  if (r.status === 400) { const { speaker: _s, ...rest } = body; r = await call(rest); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Sarvam ${r.status}: ${data.error?.message || 'error'}`);
  const audio = (data.audios || []).map((a) => Buffer.from(a, 'base64'));
  if (!audio.length) throw new Error('Sarvam returned no audio');
  return Buffer.concat(audio);
}

// GET /api/config
export function handleConfig(req, res) {
  coldStart = false; // the page-load check is what warms this instance
  sendJson(res, 200, KEY ? { tts: 'sarvam', model: MODEL, speakers: SPEAKERS } : { tts: 'browser', note: 'SARVAM_API_KEY not set' });
}

// POST /api/tts  { text, speaker, pace } -> audio/mpeg
export async function handleTts(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  if (!KEY) return sendJson(res, 503, { error: 'key not set' });
  if (!allowed(clientIp(req))) return sendJson(res, 429, { error: 'too many requests' });
  let input;
  try { input = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { error: 'bad json' }); }
  const text = String(input.text || '').trim();
  if (!text || text.length > MAX_TEXT) return sendJson(res, 400, { error: `text must be 1-${MAX_TEXT} characters` });
  const speaker = SPEAKERS.includes(input.speaker) ? input.speaker : SPEAKERS[0];
  const pace = Math.min(2, Math.max(0.5, Number(input.pace) || 1));
  const key = `${speaker}|${pace.toFixed(2)}|${text}`;
  const t0 = Date.now();
  const cold = coldStart;
  coldStart = false;
  try {
    let audio = cacheGet(key);
    const cached = !!audio;
    if (!audio) { audio = await sarvam(text, speaker, pace); cacheSet(key, audio); }
    // One line per reply, so slow replies show up in Vercel / Docker logs.
    console.log(`[tts] ${cached ? 'cache' : 'sarvam'} ${Date.now() - t0}ms speaker=${speaker} chars=${text.length}`
      + ` region=${process.env.VERCEL_REGION || 'local'}${cold ? ' cold-start' : ''}`);
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=86400' });
    res.end(audio);
  } catch (e) {
    console.error(`[tts] FAILED after ${Date.now() - t0}ms: ${e.message}${cold ? ' (cold-start)' : ''}`);
    sendJson(res, 502, { error: 'tts failed' });
  }
}
