// Mystery Signing server. No packages to install: run "node server.js".
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { Room, fail } = require('./game');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const rooms = new Map();     // code -> Room
const streams = new Map();   // Room -> Map(response -> token)
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

const FILES = {};
for (const f of fs.readdirSync(PUB)) FILES['/' + f] = { body: fs.readFileSync(path.join(PUB, f)), type: TYPES[path.extname(f)] || 'application/octet-stream' };
FILES['/'] = FILES['/index.html'];

function newRoom(pool) {
  if (rooms.size >= 500) fail('The server is full. Try again later.');
  let code; do code = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
  const r = new Room(code, pool); rooms.set(code, r); streams.set(r, new Map()); return r;
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
function push(room) {
  for (const [res, token] of streams.get(room) || []) {
    const who = room.role(token);
    res.write(who ? `data: ${JSON.stringify(room.view(who))}\n\n` : 'event: gone\ndata: {}\n\n');
  }
}
const brief = p => ({ id: p.id, n: p.n, sub: [p.club || p.clubs[p.clubs.length - 1], p.nat].filter(Boolean).join(', ') });

function readBody(req) {
  return new Promise((ok, no) => {
    let s = ''; req.on('data', d => { s += d; if (s.length > 4000) { req.destroy(); no(new Error('too big')); } });
    req.on('end', () => { try { const b = JSON.parse(s || '{}'); ok(b && typeof b === 'object' ? b : {}); } catch { no(new Error('bad json')); } }); req.on('error', no);
  });
}
const findRoom = code => rooms.get(String(code || '').toUpperCase()) || fail('No game with that code. Check it with your host.');

function act(name, b) {
  if (name === 'create') { const r = newRoom(b.pool); return { code: r.code, token: r.hostToken }; }
  const room = findRoom(b.code); room.touched = Date.now();
  if (name === 'peek') return { teams: room.teams.map(t => ({ id: t.id, name: t.name })) };
  if (name === 'join') { const token = room.join(b.name, b.team); push(room); return { code: room.code, token }; }
  const who = room.role(b.token) || fail('You\u2019re no longer in this game.');
  if (name === 'ping') return {};
  if (name === 'search') return { players: room.search(b.q).map(brief) };
  let out = {};
  if (who.host) {
    if (name === 'random') return { player: brief(room.random()) };
    if (name === 'custom') return { player: brief(room.addCustom(b.name)) };
    if (name === 'start') room.start(b.player, b.minutes);
    else if (name === 'answer') room.answer(b.question, b.answer);
    else if (name === 'end') room.end();
    else if (name === 'lobby') room.lobby(b.pool);
    else if (name === 'remove') room.removeTeam(b.team);
    else fail('Unknown action.');
  } else {
    if (name === 'ask') room.ask(who.team, b.text);
    else if (name === 'guess') out = { right: room.guess(who.team, b.player) };
    else fail('Only the host can do that.');
  }
  push(room); return out;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/events') {
      const room = rooms.get(url.searchParams.get('code')), token = url.searchParams.get('token');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      const who = room && room.role(token);
      if (!who) return res.end('event: gone\ndata: {}\n\n');
      streams.get(room).set(res, token); req.on('close', () => streams.get(room)?.delete(res));
      return res.write(`retry: 1500\ndata: ${JSON.stringify(room.view(who))}\n\n`);
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) return send(res, 200, act(url.pathname.slice(5), await readBody(req)));
    const f = req.method === 'GET' && Object.hasOwn(FILES, url.pathname) && FILES[url.pathname];
    if (!f) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': f.type + '; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(f.body);
  } catch (e) {
    if (!e.user && !/too big|bad json/.test(e.message)) console.error(e);
    if (!res.headersSent) send(res, 400, { error: e.user ? e.message : 'Something went wrong. Try again.' });
  }
});

setInterval(() => { // end rounds on time
  for (const r of rooms.values()) if (r.phase === 'live' && r.endsAt && Date.now() >= r.endsAt) { r.end(); push(r); }
}, 500).unref();
setInterval(() => { // keep connections open, clear out games idle for 3 hours
  for (const [code, r] of rooms) {
    if (Date.now() - r.touched > 3 * 3600e3) { for (const res of streams.get(r).keys()) res.end(); streams.delete(r); rooms.delete(code); }
    else for (const res of streams.get(r).keys()) res.write(': hi\n\n');
  }
}, 20000).unref();

server.listen(PORT, () => {
  console.log(`Mystery Signing is running.\n  On this computer:  http://localhost:${PORT}`);
  if (!process.env.RENDER) for (const list of Object.values(os.networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  Phones on the same Wi-Fi:  http://${a.address}:${PORT}`);
});
