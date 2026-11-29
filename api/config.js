// Vercel function: GET /api/config (same as the Docker server). Says whether the Sarvam voice is on.
import { handleConfig } from '../lib/voice-api.js';

export default function handler(req, res) { return handleConfig(req, res); }
