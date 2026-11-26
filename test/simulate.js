'use strict';
// End-to-end test: spins up the real server and plays full games with socket.io bots.
process.env.PORT = process.env.PORT || '3456';
process.env.NIGHT_SECONDS = '30';
process.env.DAY_SECONDS = '30';
process.env.VOTE_SECONDS = '30';
const assert = require('assert');
const { io } = require('socket.io-client');
const { server } = require('../server/index.js');

const URL = `http://localhost:${process.env.PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ✓', msg); };

class Bot {
  constructor(name) { this.name = name; this.state = null; this.s = io(URL, { forceNew: true }); this.s.on('state', (st) => { this.state = st; }); }
  emit(ev, p) { return new Promise((res) => this.s.emit(ev, p || {}, res)); }
  async create() { const r = await this.emit('create', { name: this.name }); this.code = r.code; this.token = r.token; return r; }
  async join(code) { const r = await this.emit('join', { name: this.name, code }); this.code = r.code; this.token = r.token; return r; }
}

async function until(fn, ms = 4000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); }
  return false;
}

async function playFullGame(n, mafiaWins = false) {
  const bots = Array.from({ length: n }, (_, i) => new Bot(`Bot${i + 1}`));
  await bots[0].create();
  for (const b of bots.slice(1)) assert.ok((await b.join(bots[0].code)).ok);
  await until(() => bots.every((b) => b.state && b.state.players.length === n));
  const r = await bots[0].emit('start');
  assert.ok(r.ok, 'start failed ' + r.error);
  await until(() => bots.every((b) => b.state.phase === 'night'));

  // --- secrecy checks at game start ---
  for (const b of bots) {
    const me = b.state.you;
    for (const p of b.state.players) {
      if (p.id === me.id) continue;
      const isM = (r) => r === 'mafia' || r === 'godfather';
      if (isM(me.role) && isM(p.role)) continue;
      assert.strictEqual(p.role, null, `${b.name} can see role of ${p.name}`);
    }
    if (me.role !== 'mafia' && me.role !== 'godfather') assert.strictEqual(b.state.mafiaChat.length, 0);
    if (me.role !== 'detective') assert.strictEqual(b.state.intel.length, 0);
  }
  ok(true, `n=${n}: roles hidden from other players (mafia see only mafia)`);

  let rounds = 0;
  while (bots[0].state.phase !== 'ended' && rounds++ < 30) {
    const ph = bots[0].state.phase;
    if (ph === 'night') {
      const startRound = bots[0].state.round;
      for (const b of bots) {
        const v = b.state.night;
        if (!v) continue;
        // pick a deterministic target
        const t = v.action === 'shoot' ? 'none' : v.action === 'kill' ? v.targets[0] : v.targets[v.targets.length - 1];
        await b.emit('action', { target: t });
      }
      await until(() => bots[0].state.phase !== 'night' || bots[0].state.round !== startRound);
    } else if (ph === 'day') {
      await bots[0].emit('chat', { text: 'مرحبا' });
      await bots[0].emit('skip');
      await until(() => bots[0].state.phase === 'vote' || bots[0].state.phase === 'ended');
    } else if (ph === 'vote') {
      const alive = bots.filter((b) => b.state.you.alive);
      // everybody votes for the first alive mafia-or-other target that isn't themselves
      const isM = (b) => ['mafia', 'godfather'].includes(b.state.you.role);
      const target = mafiaWins ? (alive.find((b) => !isM(b))) : (alive.find(isM) || alive[0]);
      for (const b of alive) {
        const t = b.state.you.id === target.state.you.id ? alive.find((x) => x !== b).state.you.id : target.state.you.id;
        await b.emit('vote', { target: t });
      }
      await until(() => bots[0].state.phase !== 'vote');
    }
    await sleep(30);
  }
  ok(bots[0].state.phase === 'ended' && ['mafia', 'citizens'].includes(bots[0].state.winner), `n=${n}: game finished, winner = ${bots[0].state.winner}`);
  ok(bots[0].state.players.every((p) => p.role), `n=${n}: all roles revealed at end`);
  return bots;
}

(async () => {
  console.log('Full games');
  for (const n of [4, 6, 8, 12]) {
    const bots = await playFullGame(n);
    bots.forEach((b) => b.s.close());
  }

  {
    const bots = await playFullGame(6, true);
    ok(bots[0].state.winner === 'mafia', 'n=6: mafia win path works');
    bots.forEach((b) => b.s.close());
  }

  console.log('Validation & security');
  const a = new Bot('Alice'); await a.create();
  const b = new Bot('Bob');
  ok(!(await b.join('ZZZZ')).ok, 'join unknown room rejected');
  ok(!(await b.emit('join', { name: '<img>', code: 'x' })).ok, 'invalid code rejected');
  const bj = await b.join(a.code); ok(bj.ok, 'join valid room');
  const dup = new Bot('alice'); ok(!(await dup.join(a.code)).ok, 'duplicate name (case-insensitive) rejected');
  ok(!(await b.emit('start')).ok, 'non-host cannot start');
  ok(!(await a.emit('start')).ok, 'cannot start with too few players');
  const bad = new Bot('x'); ok(!(await bad.emit('create', { name: 'x' })).ok, 'short name rejected');
  ok(!(await bad.emit('action', { target: 'nope' })).ok, 'action without room rejected');
  const ev = new Bot('Eve'); ok((await ev.emit('create', { name: '<b>Evee</b>' })).ok, 'create with html chars ok');
  await until(() => ev.state);
  ok(!/[<>]/.test(ev.state.you.name), 'html chars stripped from names');

  console.log('Reconnect');
  const c = new Bot('Cara'); const d = new Bot('Dan'); const e = new Bot('Eli'); const f = new Bot('Fay');
  await c.create(); await d.join(c.code); await e.join(c.code); await f.join(c.code);
  await c.emit('start'); await until(() => [c, d, e, f].every((x) => x.state && x.state.phase === 'night'));
  const old = e.s; const before = e.state.you.role;
  old.close(); await sleep(150);
  const e2 = io(URL, { forceNew: true }); let st; e2.on('state', (x) => { st = x; });
  const rr = await new Promise((res) => e2.emit('resume', { code: c.code, token: e.token }, res));
  await until(() => st);
  ok(rr.ok && st.you.role === before, 'resume with token restores same player & role');
  const hijack = await new Promise((res) => e2.emit('resume', { code: c.code, token: 'deadbeef' }, res));
  ok(!hijack.ok, 'resume with bad token rejected');
  e2.close();

  console.log(`\nAll ${passed} checks passed ✅`);
  process.exit(0);
})().catch((err) => { console.error('\n❌ FAILED:', err); process.exit(1); });
