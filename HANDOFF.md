# VoicePlay handover

Notes for picking up this project in a new session (for example a Claude Code cloud session on this repo).
Last updated 30 Nov 2026.

## Where things stand

- **App:** voice-only Ludo and Chess for people in India who cannot use their hands. Hindi, English and Hinglish (Devanagari too). One tap to allow the mic, then everything is spoken.
- **Live site:** https://voiceplay-tau.vercel.app (Vercel project `voiceplay`, voice functions in Mumbai, `bom1`).
- **Code:** everything is on `main`. `npm test` runs 29 logic tests and 8 server tests; all pass.
- **Hackathon:** Build for Bharat, Round 2, theme "Everyday access for all". The code part of the submission is ready (public repo, `docker compose up` on port 3000 with no keys, `.env.example`).

## Still to do for the submission (deadline 30 Nov, 11:59 pm IST)

1. **Demo video:** YouTube, public or unlisted, 3 minutes or less. Good moments to show:
   - Chess: "shatranj" → "madhyam" → "e2 se e4" → "koi acchi chaal batao" (suggest a good move) → "haan" → "e4 par kya hai" (what's on e4?)
   - Family Ludo: "chaar log ludo" (four-player Ludo) → four names → "dice phenko" (throw the dice)
   - Voice training: "awaaz sikhao" (learn my voice)
2. **Pitch deck:** export as PDF (judges read the text only).
3. **Live link:** optional; https://voiceplay-tau.vercel.app

## What a cloud session can and cannot do

| Can | Cannot (these live on the developer's Windows PC) |
|---|---|
| Read and change the code, run `npm test`, commit and push | Use the Sarvam API key (`.env` is gitignored on purpose) |
| Run `node server.js` locally (browser voice, no Sarvam) | Redeploy with the Vercel CLI (not logged in there) |
| Write the demo script and deck text | Run Docker or control the developer's Chrome |

Without a Sarvam key the app falls back to the browser's own voice by design. The live site has its own `SARVAM_API_KEY` set in Vercel's environment variables. To redeploy without the PC, connect this GitHub repo to the Vercel project in the Vercel dashboard so pushes to `main` deploy automatically.

## Code map

| File | What it does |
|---|---|
| `public/js/app.js` | App shell: home, global commands, spoken settings, voice training, save/resume, silence reminders |
| `public/js/ui.js` | Immersive UI layer: screens, voice orb, captions, conversation log, "say this" chips (labels only, nothing is clickable), dashboard, leaderboard, settings, training and result screens |
| `public/js/profile.js` | Voice signup profile, points (win +50, finished game +20, daily +5, streak +10), badges, leaderboard with seeded demo players |
| `public/js/pieces.js` | 3D-shaded SVG chess pieces and the 3D dice cube |
| `public/styles.css` | One page, two layouts: app view under 960px wide (voice dock at the bottom), website view from 960px (top bar + voice panel on the right) |
| `public/js/speech.js` | Listening (Web Speech API, `hi-IN`), chime, voice choice, Sarvam cloud voice with a 2.5 s fallback to the browser voice |
| `public/js/nlu.js` | Hinglish and Devanagari word list, fuzzy matching, words learnt in voice training |
| `public/js/chessgame.js` | Spoken moves, promotion, undo, board questions, hints |
| `public/js/engine.js` | Stockfish 19 lite (WASM, Web Worker): levels aasaan / madhyam / mushkil, hints. GPL-3.0, files in `public/vendor/stockfish/` |
| `public/js/ludo.js` | Ludo vs the computer, and family mode for 2–4 players on one phone |
| `lib/voice-api.js` | Sarvam Bulbul v4-flash proxy: cache, rate limit, one log line per reply |
| `server.js` / `api/voice.js` | Same voice API for Docker and for Vercel (`vercel.json` rewrites `/api/config` and `/api/tts`) |
| `tests/` | `logic.test.mjs` (game and parser logic), `server.test.mjs` (server and Vercel function) |

Default voice is Shubh (male; the app uses masculine Hindi verbs for male voices). "awaaz badlo" (change voice) cycles Simran, Ishita, Ritu and Rahul.

## Immersive UI (Dec 2026)

- New look from the approved wireframes (luxury style: Instrument Serif + Manrope, glass panels, violet / rose / gold). Phone = app view, desktop = website view, chosen automatically by screen width.
- New voice flows: name signup ("Amisha" → "haan", or "demo"), training screen, "leaderboard", "mere points", "settings", "continue" (resume a saved game from home), game-over screen with points and badges.
- Still voice only: the one tap is the browser's mic permission on the splash screen.

## Tested so far

- Two full chess games and one full Ludo game on the live site in real Chrome: every command understood, 0 errors. New Sarvam replies take about 0.7–0.9 s; repeated phrases play instantly from the cache.
- Family Ludo setup and turns, and the Stockfish hint flow, checked on the live site on 30 Nov.
- **Not tested:** real speech recognition (tests send typed text through the same handler the mic uses), phones, slow mobile networks.

## Ideas for after the hackathon

On-device recognition (Vosk) limited to the command words, for weak networks and slurred speech; installable app with "Hey Google, VoicePlay kholo"; online games with relatives; more Indian languages; a caregiver or therapist view of progress.

## Working conventions

- Commit or push only when asked; ask before pushing to `main`.
- Never commit secrets; `.env` stays out of git.
- Spoken replies are short (about 15 words) and in simple Hinglish.
