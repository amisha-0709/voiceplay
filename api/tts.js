// Vercel function: POST /api/tts (same as the Docker server). Sarvam Bulbul speech; the key stays on the server.
import { handleTts } from '../lib/voice-api.js';

export default function handler(req, res) { return handleTts(req, res); }
