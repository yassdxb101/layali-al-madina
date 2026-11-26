'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const { Room, GameError } = require('./game');
const voice = require('./voice');

const PORT = Number(process.env.PORT) || 3000;
const cfg = {
  nightSec: Number(process.env.NIGHT_SECONDS) || 45,
  daySec: Number(process.env.DAY_SECONDS) || 120,
  voteSec: Number(process.env.VOTE_SECONDS) || 45,
  minPlayers: Number(process.env.MIN_PLAYERS) || 4,
  maxPlayers: 12,
};

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss: https://*.livekit.cloud; media-src 'self' blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.get('/health', (req, res) => res.json({ ok: true, rooms: rooms.size }));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: '1h',
  setHeaders(res, file) {
    if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    if (file.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
  },
}));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 10_000, pingTimeout: 20000 });

/** @type {Map<string, Room>} */
const rooms = new Map();

function broadcast(room) {
  voice.syncIfChanged(room);
  for (const p of room.players) {
    if (p.connected && p.socketId) io.to(p.socketId).emit('state', room.view(p.id));
  }
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  throw new GameError('السيرفر عامر، عاود من بعد.');
}

function cleanName(raw) {
  const name = String(raw || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 16) throw new GameError('السمية خاصها تكون بين 2 و 16 حرف.');
  return name;
}

function bind(socket, room, player) {
  player.socketId = socket.id;
  player.connected = true;
  if (player.dcTimer) { clearTimeout(player.dcTimer); player.dcTimer = null; }
  socket.data.code = room.code;
  socket.data.token = player.token;
  room.touch();
}

function ctx(socket) {
  const room = rooms.get(socket.data.code);
  const player = room && room.byToken(socket.data.token);
  if (!room || !player) throw new GameError('ما نتا فتا غرفة.');
  return { room, player };
}

// simple per-socket rate limit: 25 events / 5s
function limited(socket) {
  const now = Date.now();
  const w = (socket.data.hits ||= []);
  while (w.length && now - w[0] > 5000) w.shift();
  if (w.length >= 25) return true;
  w.push(now);
  return false;
}

function on(socket, event, fn) {
  socket.on(event, (payload, cb) => {
    if (typeof cb !== 'function') cb = () => {};
    if (limited(socket)) return cb({ ok: false, error: 'بشوية شوية، بزاف د الطلبات.' });
    if (!payload || typeof payload !== 'object') payload = {};
    try {
      const res = fn(payload) || {};
      cb({ ok: true, ...res });
    } catch (e) {
      if (e instanceof GameError) cb({ ok: false, error: e.message });
      else { console.error(e); cb({ ok: false, error: 'وقع مشكل فالسيرفر.' }); }
    }
  });
}

io.on('connection', (socket) => {
  on(socket, 'create', ({ name }) => {
    const room = new Room(newCode(), cfg, broadcast);
    room.voiceEnabled = voice.enabled();
    rooms.set(room.code, room);
    const player = room.addPlayer(cleanName(name));
    bind(socket, room, player);
    broadcast(room);
    return { code: room.code, token: player.token };
  });

  on(socket, 'join', ({ code, name }) => {
    const c = String(code || '').toUpperCase().trim();
    const room = /^[A-Z]{4}$/.test(c) ? rooms.get(c) : null;
    if (!room) throw new GameError('هاد الغرفة ما كايناش.');
    const player = room.addPlayer(cleanName(name));
    bind(socket, room, player);
    broadcast(room);
    return { code: room.code, token: player.token };
  });

  on(socket, 'resume', ({ code, token }) => {
    const room = rooms.get(String(code || '').toUpperCase());
    const player = room && room.byToken(token);
    if (!room || !player) throw new GameError('الجلسة سالات.');
    bind(socket, room, player);
    broadcast(room);
    return { code: room.code };
  });

  socket.on('voice', async (payload, cb) => {
    if (typeof cb !== 'function') cb = () => {};
    try {
      if (limited(socket)) return cb({ ok: false, error: 'بشوية شوية، بزاف د الطلبات.' });
      const { room, player } = ctx(socket);
      const channel = payload && payload.channel === 'mafia' ? 'mafia' : 'main';
      if (!voice.enabled()) throw new GameError('الصوت ما مفعلش فهاد السيرفر.');
      const t = await voice.issueToken(room, player, channel);
      if (!t) throw new GameError('ما عندكش صلاحية لهاد القناة.');
      cb({ ok: true, ...t });
    } catch (e) {
      if (e instanceof GameError) cb({ ok: false, error: e.message });
      else { console.error(e); cb({ ok: false, error: 'وقع مشكل فالسيرفر.' }); }
    }
  });

  on(socket, 'start', () => { const { room, player } = ctx(socket); room.start(player.id); broadcast(room); });
  on(socket, 'action', ({ target }) => { const { room, player } = ctx(socket); room.nightAction(player.id, String(target)); broadcast(room); });
  on(socket, 'vote', ({ target }) => { const { room, player } = ctx(socket); room.vote(player.id, String(target)); broadcast(room); });
  on(socket, 'chat', ({ text }) => { const { room, player } = ctx(socket); room.sendChat(player.id, text); broadcast(room); });
  on(socket, 'skip', () => { const { room, player } = ctx(socket); room.skipPhase(player.id); broadcast(room); });
  on(socket, 'again', () => { const { room, player } = ctx(socket); room.playAgain(player.id); broadcast(room); });
  on(socket, 'leave', () => {
    const { room, player } = ctx(socket);
    if (room.phase === 'lobby') {
      room.removePlayer(player.id);
      if (room.players.length === 0) { room.destroy(); rooms.delete(room.code); } else broadcast(room);
    } else {
      player.connected = false; player.socketId = null; broadcast(room);
    }
    socket.data.code = null; socket.data.token = null;
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.code);
    const player = room && room.byToken(socket.data.token);
    if (!room || !player || player.socketId !== socket.id) return;
    player.connected = false;
    player.socketId = null;
    if (room.phase === 'lobby') {
      player.dcTimer = setTimeout(() => {
        if (player.connected || room.phase !== 'lobby') return;
        room.removePlayer(player.id);
        if (room.players.length === 0) { room.destroy(); rooms.delete(room.code); } else broadcast(room);
      }, 30_000);
    }
    broadcast(room);
  });
});

// drop idle rooms (nobody connected for 30 min)
setInterval(() => {
  for (const [code, room] of rooms) {
    const anyone = room.players.some((p) => p.connected);
    if (!anyone && Date.now() - room.lastActivity > 30 * 60_000) { room.destroy(); rooms.delete(code); }
  }
}, 5 * 60_000).unref();

server.listen(PORT, () => console.log(`Layali Al Madina listening on :${PORT}`));

module.exports = { server, rooms };
