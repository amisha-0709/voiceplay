// VoicePlay server: serves the app and, if SARVAM_API_KEY is set, proxies Sarvam Bulbul text-to-speech.
// No dependencies. Without a key the app still starts and uses the browser's own voice.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT) || 3000;
const RAW_KEY = (process.env.SARVAM_API_KEY || '').trim();
const KEY = /^your-/i.test(RAW_KEY) ? '' : RAW_KEY; // the .env.example placeholder counts as "not set"
const MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash';
// Hinglish ("enhi") and Hindi conversational voices. The first one is the default.
const SPEAKERS = (process.env.SARVAM_SPEAKERS
  || 'simran_enhi_companion,shubh_enhi_companion,ishita_enhi_companion,ritu_hi_conversation,rahul_hi_conversational')
  .split(',').map((s) => s.trim()).filter(Boolean);
const MAX_TEXT = 400; // VoicePlay replies are short; this also limits cost if the link is abused
const PER_MINUTE = 60; // per client IP

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.LICENSE': 'text/plain; charset=utf-8',
};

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
  return list.length <= PER_MINUTE;
}

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

function readBody(req, limit = 4096) {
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

async function tts(req, res) {
  if (!KEY) return json(res, 503, { error: 'key not set' });
  if (!allowed(req.socket.remoteAddress || '')) return json(res, 429, { error: 'too many requests' });
  let input;
  try { input = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad json' }); }
  const text = String(input.text || '').trim();
  if (!text || text.length > MAX_TEXT) return json(res, 400, { error: `text must be 1-${MAX_TEXT} characters` });
  const speaker = SPEAKERS.includes(input.speaker) ? input.speaker : SPEAKERS[0];
  const pace = Math.min(2, Math.max(0.5, Number(input.pace) || 1));
  const key = `${speaker}|${pace.toFixed(2)}|${text}`;
  try {
    let audio = cacheGet(key);
    if (!audio) { audio = await sarvam(text, speaker, pace); cacheSet(key, audio); }
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=86400' });
    res.end(audio);
  } catch (e) {
    console.error('[tts]', e.message);
    json(res, 502, { error: 'tts failed' });
  }
}

async function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url === '/api/config') {
    return json(res, 200, KEY ? { tts: 'sarvam', model: MODEL, speakers: SPEAKERS } : { tts: 'browser', note: 'SARVAM_API_KEY not set' });
  }
  if (url === '/api/tts' && req.method === 'POST') return tts(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  return serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log(`VoicePlay on http://localhost:${PORT}`);
  console.log(KEY ? `Voice: Sarvam ${MODEL} (${SPEAKERS[0]})` : 'Voice: browser speech (SARVAM_API_KEY not set)');
});
