// Run: node tests/server.test.mjs   Starts the server without a key and with a fake key. No network calls to Sarvam.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

function start(port, env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['server.js'], { env: { ...process.env, SARVAM_API_KEY: '', PORT: String(port), ...env } });
    p.stdout.on('data', (d) => { if (String(d).includes('VoicePlay on')) resolve(p); });
    p.on('error', reject);
    setTimeout(() => reject(new Error('server did not start')), 5000);
  });
}
const post = (port, body) => fetch(`http://localhost:${port}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const plain = await start(3901);
try {
  await t('serves the app without any key', async () => {
    const r = await fetch('http://localhost:3901/');
    assert.equal(r.status, 200);
    assert.match(await r.text(), /VoicePlay/);
    assert.match((await fetch('http://localhost:3901/js/app.js')).headers.get('content-type'), /javascript/);
  });
  await t('no key: config says browser voice, tts says key not set', async () => {
    assert.equal((await (await fetch('http://localhost:3901/api/config')).json()).tts, 'browser');
    const r = await post(3901, { text: 'Namaste' });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error, 'key not set');
  });
  await t('blocks path traversal', async () => {
    const r = await fetch('http://localhost:3901/..%2f..%2fserver.js');
    assert.ok([403, 404].includes(r.status));
  });
} finally { plain.kill(); }

const placeholder = await start(3902, { SARVAM_API_KEY: 'your-sarvam-api-key-here' });
try {
  await t('.env.example placeholder key counts as not set', async () => {
    assert.equal((await (await fetch('http://localhost:3902/api/config')).json()).tts, 'browser');
  });
} finally { placeholder.kill(); }

const keyed = await start(3903, { SARVAM_API_KEY: 'test-key', SARVAM_SPEAKERS: 'simran_enhi_companion,shubh_enhi_companion' });
try {
  await t('with key: config lists Sarvam speakers', async () => {
    const c = await (await fetch('http://localhost:3903/api/config')).json();
    assert.equal(c.tts, 'sarvam');
    assert.deepEqual(c.speakers, ['simran_enhi_companion', 'shubh_enhi_companion']);
  });
  await t('with key: rejects empty or very long text before calling Sarvam', async () => {
    assert.equal((await post(3903, { text: '' })).status, 400);
    assert.equal((await post(3903, { text: 'a'.repeat(401) })).status, 400);
  });
} finally { keyed.kill(); }

console.log(`\n${passed} server tests passed`);
