# VoicePlay – Ludo aur Chess, sirf awaaz se

**Theme: Everyday access for all**

VoicePlay is a voice-first game app for people in India who can't reliably use their hands: spinal cord injury, cerebral palsy, Parkinson's, severe arthritis, or a temporary injury like a fractured arm or recent stroke. You play Ludo and Chess entirely by speaking in Hindi, English or Hinglish. After one first-time tap to allow the microphone, there is no touch, keyboard or mouse.

## Run it

```bash
git clone <this repo>
cd voiceplay
docker compose up --build
```

Open **http://localhost:3000** in **Google Chrome**, ideally on Android or desktop.

- No API keys and no `.env` are needed. Speech recognition uses the browser's built-in Web Speech API, and replies use the browser's own voice.
- **Optional natural voice:** copy `.env.example` to `.env`, set `SARVAM_API_KEY`, and run `docker compose up --build` again. Replies then use **Sarvam Bulbul** (`bulbul:v4-flash`, Hinglish voices; the VoicePlay voice is Shubh), and the header shows "Awaaz: Shubh (Sarvam)". If Sarvam fails (no internet, quota, slow), the app falls back to the browser voice by itself.
- Without Docker: `node server.js` (Node 20+, no `npm install` needed). Tests: `npm test`.
- The microphone works on `localhost` or HTTPS only, which is a browser rule.
- **No mic?** Open `http://localhost:3000/?test=1` to get a test box. Text typed there goes through exactly the same voice pipeline.

## Deploy on Vercel (live link)

The same code deploys to Vercel with no changes: `public/` is served as static files and `api/config.js`, `api/tts.js` run the voice API as serverless functions (`vercel.json`). Vercel gives HTTPS, which browsers require for the microphone.

```bash
npx vercel login
npx vercel --prod
# optional natural voice: add the key, then deploy again
npx vercel env add SARVAM_API_KEY production
npx vercel --prod
```

Without `SARVAM_API_KEY` the live app works with the browser voice.

## How to play (just speak)

| Screen | Say |
|---|---|
| Home | "Ludo", "Ludo kholo", "Chess", "Shatranj" |
| Ludo | "Dice phenko" / "roll" / "chalo" → "Token 4", "chaar", "doosra wala", "jo aage hai", "kaat do", "board batao" |
| Chess | "Knight f3", "ghoda f3", "e2 se e4", "pyada e chaar", "ghoda se oont maaro", "castle", "chhota castle", "e8 rani" (promotion), "wapas lo" (undo), "aakhri chaal" (last move), "acchi chaal batao" (hint, then "haan" plays it), "e4 par kya hai", "mera ghoda kahan hai", "khatre mein kya hai", "kitne mohre bache hain", "board batao" |
| Anywhere | "dobara bolo" (repeat), "dheere bolo" / "tez bolo" (speed), "aasaan" / "madhyam" / "mushkil" (computer level), "beep band" / "beep chalu", "awaaz badlo" (next voice), "awaaz sikhao" (voice training), "help", "home" / "menu", "band karo" (exit) |

Hindi in Devanagari (for example "लूडो", "घोड़ा f3", "टोकन ४") works too, because Chrome's `hi-IN` recogniser often returns Devanagari.

## How it handles real-world speech

- **Noise or TV:** results under 0.6 confidence, and phrases that match no command, are ignored.
- **Accents or mishearing:** fuzzy matching (`tokan char` → token 4, `night` → knight). A move is only made when it is a legal one.
- **Mixed language:** ek/one/1, chaar/four/4 and similar pairs are all the same. English and Hindi piece names both work.
- **Ambiguity:** "Kaunsa ghoda, b1 wala ya g1 wala?"
- **Two failed attempts:** simple mode, which offers numbered options ("Pehla / Doosra").
- **Silence:** options repeat after 10 seconds and a reassurance plays after 30 seconds. Your turn is never skipped.
- **Mic errors:** a red status dot and an automatic retry every 3 seconds.
- The app pauses listening while it speaks, so it never hears itself. A soft chime tells the user when it is listening again.
- **Voice training:** on first launch (or "awaaz sikhao") the user repeats 8 key words. Words the recogniser mishears for *this* voice are remembered on the device and understood from then on.
- **Faster replies:** a clear, legal command acts on the interim transcript, without waiting for the final result.
- **Never lose a game:** the game is saved after every move. Next launch asks "Pichla game jaari rakhein?"
- **Screen stays on** during play (Screen Wake Lock), because a sleeping screen stops the mic.
- Settings (speech speed, chime, computer level, voice) are spoken, and saved on the device.
- **Most natural voice first:** the app picks natural/neural Hindi voices (Edge: Swara, Madhur), then Google Hindi (Chrome, Android), then other Hindi voices, then Indian English. It never uses a US English voice for Hinglish.

## Voices

| Part | Default (no key) | With `SARVAM_API_KEY` |
|---|---|---|
| Listening | Browser Web Speech API, `hi-IN` | same |
| Speaking | Best voice on the device: natural Hindi (Edge: Swara, Madhur) > Google Hindi (Chrome, Android) > other Hindi > Indian English. Never US English. | Sarvam Bulbul `bulbul:v4-flash` through our server (`/api/tts`), so the key never reaches the browser |
| "awaaz badlo" | next voice on the device | next Sarvam speaker (`SARVAM_SPEAKERS`) |

Cost control: replies are short (max 400 characters), the server caches repeated phrases ("Dice phenko boliye", "Aapki chaal"), and each IP is limited to 60 voice requests a minute. Bulbul v4-flash is about ₹2 per 1,000 characters.

## Chess engine

The computer plays with **Stockfish 19** (lite, single-threaded WASM, about 1.9 MB) running in a Web Worker in the browser: `aasaan` (Skill 0, depth 1), `madhyam` (Skill 6, 0.3 s), `mushkil` (Skill 15, 0.7 s). Hints use full strength for 0.6 s. If the engine cannot load, the built-in players take over automatically. Stockfish is GPL-3.0; its licence and source links are in `public/vendor/stockfish/`.

## Project structure

```
public/
  index.html        screens: mic gate, home, ludo, chess, captions
  styles.css        large, high-contrast UI
  js/app.js         app shell: routing, global commands, confirmations, silence + failure handling
  js/speech.js      always-on recognition, voice ranking, Sarvam cloud voice with browser fallback
  js/nlu.js         Hindi/English/Hinglish/Devanagari normaliser, fuzzy matching, chess square parsing
  js/ludo.js        Ludo rules, computer opponent, voice controller, board rendering
  js/chessgame.js   spoken-move resolver, computer opponent, voice controller, board rendering
  js/engine.js      Stockfish worker wrapper: levels, hints, timeouts
  vendor/chess.js   chess rules library (BSD-2, Jeff Hlywa)
  vendor/stockfish/ Stockfish 19 lite WASM engine (GPL-3.0)
server.js           Node server for Docker (no dependencies): serves public/ and the voice API
lib/voice-api.js    voice API shared by Docker and Vercel: /api/config, /api/tts (Sarvam proxy, cache, limits)
api/config.js, api/tts.js   Vercel serverless functions (same voice API); vercel.json
tests/logic.test.mjs   parser + game logic tests
tests/server.test.mjs  server tests (no key, placeholder key, fake key)
Dockerfile, docker-compose.yml, .env.example
```

## Limits of the prototype

- Speech quality depends on the browser engine. Chrome works best. iOS Safari's support is partial.
- The computer opponents are deliberately simple (beginner level).
- Users with severe speech impairment (dysarthria) may need custom voice training, which is planned after the prototype.
