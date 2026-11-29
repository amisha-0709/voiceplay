// Helper for tests: calls a Vercel function (api/<file>) the way Vercel does: req.body already parsed, no socket.
// Usage: node tests/vercel-call.mjs <file> '<req json>'   (env vars decide whether a key is set)
const [file, reqJson] = process.argv.slice(2);
const { default: handler } = await import(`../api/${file}`);
const out = {};
const res = {
  writeHead: (code, headers) => { out.status = code; out.type = headers['content-type']; },
  end: (body) => { out.body = String(body ?? ''); },
};
await handler(JSON.parse(reqJson), res);
console.log(JSON.stringify(out));
