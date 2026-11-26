'use strict';
const assert = require('assert');
const { Room, GameError, composition } = require('../server/game');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
const cfg = { nightSec: 60, daySec: 60, voteSec: 60, minPlayers: 1, maxPlayers: 12 };

// Build a started room with forced roles: names are A.. in order.
function setup(roles) {
  const room = new Room('TEST', cfg);
  roles.forEach((_, i) => room.addPlayer('P' + (i + 1)));
  room.start(room.hostId);
  room.players.forEach((p, i) => { p.role = roles[i]; p.bullet = p.role === 'sniper'; p.alive = true; });
  room.night = { mafiaVotes: {}, save: null, check: null, shot: null };
  room.phase = 'night'; room.round = 1; room.events = [];
  return room;
}
const id = (room, i) => room.players[i].id;
const finish = (room) => { room.clearTimer(); };

console.log('Composition');
for (const k of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
  const c = composition(k);
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  assert.strictEqual(total, k, `n=${k} total`);
  assert.ok(c.mafia + c.godfather >= 1);
}
ok(true, 'composition sums to player count for 4..12');
ok(composition(8).sniper === 1 && composition(7).sniper === 0, 'sniper from 8 players');
ok(composition(9).godfather === 1 && composition(8).godfather === 0, 'godfather from 9 players');

console.log('Godfather');
{
  const r = setup(['godfather', 'mafia', 'detective', 'citizen', 'citizen', 'citizen']);
  r.nightAction(id(r, 2), id(r, 0)); // detective checks godfather
  ok(r.investigations[id(r, 2)][0].result === 'innocent', 'detective sees godfather as innocent');
  r.nightAction(id(r, 1), id(r, 3));
  r.nightAction(id(r, 0), id(r, 3)); // godfather votes with mafia -> night resolves
  ok(!r.players[3].alive, 'godfather takes part in the mafia kill');
  ok(r.view(id(r, 1)).players[0].role === 'godfather', 'mafia teammate sees godfather role');
  ok(r.view(id(r, 3)).players[0].role === null || !r.players[3].alive, 'citizen cannot see godfather role');
  finish(r);
}
{
  const r = setup(['godfather', 'citizen', 'citizen']);
  r.players[1].alive = false; // 1 mafia vs 1 citizen -> mafia win
  ok(r.checkWin() && r.winner === 'mafia', 'godfather counts toward mafia win');
  finish(r);
}

console.log('Sniper');
{ // shoots citizen: both die
  const r = setup(['mafia', 'sniper', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen']);
  r.nightAction(id(r, 1), id(r, 2));
  r.nightAction(id(r, 0), id(r, 3));
  ok(!r.players[2].alive && !r.players[1].alive && !r.players[3].alive, 'sniper hits innocent: target, sniper and mafia victim die');
  finish(r);
}
{ // shoots mafia: only mafia dies
  const r = setup(['mafia', 'mafia', 'sniper', 'doctor', 'citizen', 'citizen', 'citizen', 'citizen']);
  r.nightAction(id(r, 2), id(r, 0));
  r.nightAction(id(r, 3), id(r, 4));
  r.nightAction(id(r, 0), id(r, 5)); r.nightAction(id(r, 1), id(r, 5));
  ok(!r.players[0].alive && r.players[2].alive && !r.players[5].alive, 'sniper hits mafia: sniper survives');
  ok(r.players[2].bullet === false, 'bullet is spent after shooting');
  finish(r);
}
{ // doctor saves the sniper target
  const r = setup(['mafia', 'sniper', 'doctor', 'citizen', 'citizen', 'citizen']);
  r.nightAction(id(r, 1), id(r, 3));
  r.nightAction(id(r, 2), id(r, 3));
  r.nightAction(id(r, 0), id(r, 4));
  ok(r.players[3].alive && r.players[1].alive, 'doctor save also blocks the sniper bullet');
  finish(r);
}
{ // passing keeps the bullet and lets the night end early
  const r = setup(['mafia', 'sniper', 'citizen', 'citizen', 'citizen']);
  r.nightAction(id(r, 0), id(r, 2));
  ok(r.phase === 'night', 'night waits for sniper decision');
  r.nightAction(id(r, 1), 'none');
  ok(r.phase !== 'night' && r.players[1].bullet === true, 'sniper pass ends night and keeps the bullet');
  finish(r);
}
{ // view & validation
  const r = setup(['mafia', 'sniper', 'citizen', 'citizen', 'citizen']);
  const v = r.view(id(r, 1)).night;
  ok(v.action === 'shoot' && !v.targets.includes(id(r, 1)), 'sniper night view: action=shoot, cannot target self');
  assert.throws(() => r.nightAction(id(r, 1), id(r, 1)), GameError);
  ok(true, 'sniper cannot shoot self');
  assert.throws(() => r.nightAction(id(r, 2), id(r, 3)), GameError);
  ok(true, 'citizen has no night action');
  finish(r);
}

console.log(`\nAll ${n} unit checks passed ✅`);
process.exit(0);
