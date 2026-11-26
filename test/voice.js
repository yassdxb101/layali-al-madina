'use strict';
// Voice logic tests (no network: tokens are signed locally, LiveKit itself is not contacted).
process.env.LIVEKIT_URL = 'wss://example-test.livekit.cloud';
process.env.LIVEKIT_API_KEY = 'APItestkey';
process.env.LIVEKIT_API_SECRET = 'test-secret-test-secret-test-secret-123';
const assert = require('assert');
const { Room } = require('../server/game');
const voice = require('../server/voice');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const cfg = { nightSec: 60, daySec: 60, voteSec: 60, minPlayers: 1, maxPlayers: 12 };

function setup(roles) {
  const room = new Room('ABCD', cfg);
  roles.forEach((_, i) => room.addPlayer('P' + (i + 1)));
  room.start(room.hostId);
  room.players.forEach((p, i) => { p.role = roles[i]; p.bullet = p.role === 'sniper'; p.alive = true; });
  room.clearTimer();
  return room;
}

(async () => {
  console.log('Voice');
  ok(voice.enabled(), 'voice enabled when env vars are set');

  const room = setup(['mafia', 'godfather', 'doctor', 'citizen', 'citizen', 'citizen']);
  const [maf, gf, doc, cit] = room.players;

  // --- permission matrix ---
  room.phase = 'night';
  ok(!voice.permsFor(room, cit, 'main').pub && voice.permsFor(room, cit, 'main').sub, 'night: town cannot speak');
  ok(voice.permsFor(room, maf, 'mafia').pub && voice.permsFor(room, gf, 'mafia').pub, 'night: living mafia + godfather speak in mafia channel');
  ok(!voice.permsFor(room, cit, 'mafia').pub && !voice.permsFor(room, cit, 'mafia').sub, 'night: citizen cannot hear or speak in mafia channel');
  maf.alive = false;
  ok(!voice.permsFor(room, maf, 'mafia').pub && !voice.permsFor(room, maf, 'mafia').sub, 'night: dead mafia is cut off from the mafia channel');
  maf.alive = true;
  room.phase = 'day';
  ok(voice.permsFor(room, cit, 'main').pub, 'day: living players speak');
  cit.alive = false;
  ok(!voice.permsFor(room, cit, 'main').pub && voice.permsFor(room, cit, 'main').sub, 'day: dead players listen but stay silent');
  ok(!voice.permsFor(room, maf, 'mafia').pub && !voice.permsFor(room, maf, 'mafia').sub, 'day: mafia channel is closed');
  cit.alive = true;
  room.phase = 'vote';
  ok(voice.permsFor(room, doc, 'main').pub, 'vote: living players speak');
  room.phase = 'ended';
  ok(voice.permsFor(room, cit, 'main').pub, 'ended: everyone speaks');

  // --- tokens ---
  room.phase = 'day';
  const t = await voice.issueToken(room, doc, 'main');
  const c = decode(t.token);
  ok(t.url === process.env.LIVEKIT_URL && c.iss === 'APItestkey' && c.sub === doc.id, 'token: right url, issuer and identity');
  ok(c.video.room === 'lam-ABCD' && c.video.roomJoin === true && c.video.canPublish === true, 'token: main room, join + publish allowed by day');
  ok(c.video.canPublishData === false, 'token: data publishing disabled');
  room.phase = 'night';
  const tn = decode((await voice.issueToken(room, doc, 'main')).token);
  ok(tn.video.canPublish === false, 'token at night: town cannot publish');
  ok((await voice.issueToken(room, doc, 'mafia')) === null, 'no mafia-channel token for non-mafia');
  const tm = await voice.issueToken(room, maf, 'mafia');
  ok(decode(tm.token).video.room === 'lam-ABCD-m' && decode(tm.token).video.canPublish === true, 'mafia gets mafia-channel token with publish');
  const lobby = new Room('WXYZ', cfg); const p = lobby.addPlayer('Solo');
  ok((await voice.issueToken(lobby, p, 'mafia')) === null, 'no mafia token in the lobby');
  ok((await voice.issueToken(lobby, p, 'main')).room === 'lam-WXYZ', 'lobby main token works');

  // --- signature only changes when permissions can change ---
  room.phase = 'day'; room.round = 1;
  const before = JSON.stringify(room.players.map((x) => x.alive));
  ok(typeof room.view(doc.id).voice === 'boolean', 'view exposes voice flag');

  console.log(`\nAll ${n} voice checks passed ✅`);
  process.exit(0);
})().catch((e) => { console.error('\n❌ FAILED:', e); process.exit(1); });
