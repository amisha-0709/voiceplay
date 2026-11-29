// Vercel function for the whole voice API, so the settings check at page load also wakes up the
// code that makes speech (no separate cold start on the first reply).
// vercel.json routes /api/config and /api/tts here: GET = config, POST = text-to-speech.
import { handleConfig, handleTts } from '../lib/voice-api.js';

export default function handler(req, res) {
  return req.method === 'POST' ? handleTts(req, res) : handleConfig(req, res);
}
