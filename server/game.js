'use strict';
/**
 * Layali Al Madina - core game logic (pure, no networking).
 * Phases: lobby -> night -> day -> vote -> (night | ended)
 */
const crypto = require('crypto');

class GameError extends Error {}

const ROLE_AR = {
  mafia: 'المافيا',
  citizen: 'مواطن',
  doctor: 'الطبيب',
  detective: 'الشرطي',
  godfather: 'العرّاب',
  sniper: 'القناص',
};

const isMafia = (role) => role === 'mafia' || role === 'godfather';

function nightActionFor(p) {
  if (isMafia(p.role)) return 'kill';
  if (p.role === 'doctor') return 'save';
  if (p.role === 'detective') return 'check';
  if (p.role === 'sniper' && p.bullet) return 'shoot';
  return null;
}

function composition(n) {
  const totalMafia = n >= 12 ? 3 : n >= 8 ? 2 : 1;
  const godfather = n >= 9 ? 1 : 0;
  const mafia = totalMafia - godfather;
  const doctor = n >= 5 ? 1 : 0;
  const detective = n >= 6 ? 1 : 0;
  const sniper = n >= 8 ? 1 : 0;
  const citizen = Math.max(0, n - totalMafia - doctor - detective - sniper);
  return { mafia, godfather, doctor, detective, sniper, citizen };
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const rid = () => crypto.randomBytes(4).toString('hex');

class Room {
  constructor(code, cfg, onChange) {
    this.code = code;
    this.cfg = cfg;
    this.onChange = onChange || (() => {});
    this.players = [];
    this.hostId = null;
    this.timer = null;
    this.lastActivity = Date.now();
    this.resetGameState();
  }

  resetGameState() {
    this.clearTimer();
    this.phase = 'lobby';
    this.round = 0;
    this.events = [];
    this.chat = [];
    this.mafiaChat = [];
    this.night = null;
    this.votes = {};
    this.winner = null;
    this.investigations = {};
    this.composition = null;
  }

  touch() { this.lastActivity = Date.now(); }
  get alive() { return this.players.filter((p) => p.alive); }
  byId(id) { return this.players.find((p) => p.id === id); }
  byToken(t) { return typeof t === 'string' ? this.players.find((p) => p.token === t) : undefined; }

  // ---------- timers ----------
  setTimer(sec, fn) {
    this.clearTimer();
    this.phaseEndsAt = Date.now() + sec * 1000;
    this.timer = setTimeout(() => {
      this.timer = null;
      try { fn(); } catch (e) { console.error(e); }
      this.onChange(this);
    }, sec * 1000);
  }
  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phaseEndsAt = null;
  }
  destroy() {
    this.clearTimer();
    this.players.forEach((p) => p.dcTimer && clearTimeout(p.dcTimer));
  }

  addEvent(kind, text) {
    this.events.push({ round: this.round, kind, text });
    if (this.events.length > 200) this.events.shift();
  }

  // ---------- lobby ----------
  addPlayer(name) {
    if (this.phase !== 'lobby') throw new GameError('اللعبة بدات، ما تقدرش تدخل دابا.');
    if (this.players.length >= this.cfg.maxPlayers) throw new GameError('الغرفة عامرة.');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      throw new GameError('هاد السمية مأخوذة فهاد الغرفة، بدل وحدة أخرى.');
    }
    const p = {
      id: rid(),
      token: crypto.randomBytes(16).toString('hex'),
      name, role: null, alive: true, connected: true, socketId: null, dcTimer: null,
    };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.touch();
    return p;
  }

  removePlayer(id) {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const [p] = this.players.splice(i, 1);
    if (p.dcTimer) clearTimeout(p.dcTimer);
    if (this.hostId === id) {
      const next = this.players.find((x) => x.connected) || this.players[0];
      this.hostId = next ? next.id : null;
    }
    this.touch();
  }

  requireHost(pid) {
    if (pid !== this.hostId) throw new GameError('غير المضيف اللي يقدر يدير هادشي.');
  }

  start(pid) {
    this.requireHost(pid);
    if (this.phase !== 'lobby') throw new GameError('اللعبة بدات من قبل.');
    this.players.filter((p) => !p.connected).forEach((p) => this.removePlayer(p.id));
    const n = this.players.length;
    if (n < this.cfg.minPlayers) throw new GameError(`خاصكم على الأقل ${this.cfg.minPlayers} لاعبين.`);
    const comp = composition(n);
    const roles = [];
    for (const [role, count] of Object.entries(comp)) for (let i = 0; i < count; i++) roles.push(role);
    shuffle(roles);
    this.players.forEach((p, i) => { p.role = roles[i]; p.alive = true; p.bullet = p.role === 'sniper'; });
    this.composition = comp;
    this.events = [];
    this.chat = [];
    this.mafiaChat = [];
    this.investigations = {};
    this.winner = null;
    this.round = 0;
    this.addEvent('phase', 'بدات اللعبة! الأدوار تفرقات، كل واحد شوف الدور ديالو بالسر 🤫');
    this.beginNight();
    this.touch();
  }

  playAgain(pid) {
    this.requireHost(pid);
    if (this.phase !== 'ended') throw new GameError('اللعبة باقا ما سالاتش.');
    this.players.filter((p) => !p.connected).forEach((p) => this.removePlayer(p.id));
    this.players.forEach((p) => { p.role = null; p.alive = true; });
    this.resetGameState();
    this.touch();
  }

  // ---------- phases ----------
  beginNight() {
    this.round += 1;
    this.phase = 'night';
    this.night = { mafiaVotes: {}, save: null, check: null, shot: null };
    this.addEvent('phase', `🌙 الليلة ${this.round}: المدينة نعسات...`);
    this.setTimer(this.cfg.nightSec, () => this.resolveNight());
  }

  nightComplete() {
    const alive = this.alive;
    const mafia = alive.filter((p) => isMafia(p.role));
    const votes = mafia.map((m) => this.night.mafiaVotes[m.id]);
    if (votes.some((v) => !v)) return false;
    if (new Set(votes).size > 1) return false; // mafia must agree to finish early
    if (alive.some((p) => p.role === 'doctor') && !this.night.save) return false;
    if (alive.some((p) => p.role === 'detective') && !this.night.check) return false;
    if (alive.some((p) => p.role === 'sniper' && p.bullet) && !this.night.shot) return false;
    return true;
  }

  nightAction(pid, target) {
    if (this.phase !== 'night') throw new GameError('هادشي ماشي وقتو.');
    const me = this.byId(pid);
    if (!me || !me.alive) throw new GameError('نتا ما تقدرش دير هادشي.');
    const action = nightActionFor(me);
    if (!action) throw new GameError('الدور ديالك ما عندو حتى action فالليل.');
    if (action === 'shoot' && target === 'none') {
      if (this.night.shot) throw new GameError('درتي الاختيار ديالك ديجا.');
      this.night.shot = 'none';
      this.touch();
      if (this.nightComplete()) this.resolveNight();
      return;
    }
    const t = this.byId(target);
    if (!t || !t.alive) throw new GameError('الهدف ماشي صالح.');

    if (action === 'kill') {
      if (isMafia(t.role)) throw new GameError('ما تقدرش تقتل واحد من المافيا.');
      this.night.mafiaVotes[me.id] = t.id;
    } else if (action === 'save') {
      if (this.night.save) throw new GameError('درتي الاختيار ديالك ديجا.');
      this.night.save = t.id;
    } else if (action === 'shoot') {
      if (this.night.shot) throw new GameError('درتي الاختيار ديالك ديجا.');
      if (t.id === me.id) throw new GameError('ما تقدرش تضرب راسك.');
      this.night.shot = t.id;
    } else if (action === 'check') {
      if (this.night.check) throw new GameError('درتي الاختيار ديالك ديجا.');
      if (t.id === me.id) throw new GameError('ما تقدرش تفتش على راسك.');
      this.night.check = t.id;
      (this.investigations[me.id] ||= []).push({
        round: this.round, name: t.name, result: t.role === 'mafia' ? 'mafia' : 'innocent',
      });
    }
    this.touch();
    if (this.nightComplete()) this.resolveNight();
  }

  resolveNight() {
    if (this.phase !== 'night') return;
    // plurality of mafia votes (ties broken randomly)
    const tally = {};
    for (const [voter, t] of Object.entries(this.night.mafiaVotes)) {
      const v = this.byId(voter);
      if (v && v.alive) tally[t] = (tally[t] || 0) + 1;
    }
    let victim = null;
    const max = Math.max(0, ...Object.values(tally));
    if (max > 0) {
      const top = Object.keys(tally).filter((k) => tally[k] === max);
      victim = this.byId(top[crypto.randomInt(top.length)]);
    }
    let deaths = 0;
    if (victim && victim.id !== this.night.save) {
      victim.alive = false;
      deaths++;
      this.addEvent('death', `💀 فالليل تقتل ${victim.name}، وكان ${ROLE_AR[victim.role]}.`);
    }
    const target = this.night.shot && this.night.shot !== 'none' ? this.byId(this.night.shot) : null;
    const sniper = this.players.find((p) => p.role === 'sniper' && p.bullet);
    if (target && sniper) {
      sniper.bullet = false;
      if (target.alive && target.id !== this.night.save) {
        target.alive = false;
        deaths++;
        this.addEvent('death', `🎯 سمعو طلقة فالليل! طاح ${target.name}، وكان ${ROLE_AR[target.role]}.`);
        if (!isMafia(target.role) && sniper.alive) {
          sniper.alive = false;
          deaths++;
          this.addEvent('death', `😔 القناص ${sniper.name} ضرب بريء وطاح معاه.`);
        }
      } else if (target.alive) {
        this.addEvent('info', '🎯 سمعو طلقة فالليل، ولكن الطبيب لحق.');
      }
    }
    if (deaths === 0 && !this.events.slice(-1)[0]?.text.includes('طلقة')) {
      this.addEvent('info', '☀️ طلع النهار وما مات حتى واحد هاد الليلة.');
    }
    this.night = null;
    if (this.checkWin()) return;
    this.beginDay();
  }

  beginDay() {
    this.phase = 'day';
    this.addEvent('phase', `☀️ النهار ${this.round}: ناقشو وشوفو شكون المافيا.`);
    this.setTimer(this.cfg.daySec, () => this.beginVote());
  }

  beginVote() {
    if (this.phase !== 'day') return;
    this.phase = 'vote';
    this.votes = {};
    this.addEvent('phase', '🗳️ وقت التصويت! شكون غادي يخرج من المدينة؟');
    this.setTimer(this.cfg.voteSec, () => this.resolveVote());
  }

  vote(pid, target) {
    if (this.phase !== 'vote') throw new GameError('التصويت ماشي دابا.');
    const me = this.byId(pid);
    if (!me || !me.alive) throw new GameError('الموتى ما كيصوتوش.');
    if (target !== 'skip') {
      const t = this.byId(target);
      if (!t || !t.alive) throw new GameError('الهدف ماشي صالح.');
      if (t.id === me.id) throw new GameError('ما تقدرش تصوت على راسك.');
    }
    this.votes[pid] = target;
    this.touch();
    if (this.alive.every((p) => this.votes[p.id])) this.resolveVote();
  }

  resolveVote() {
    if (this.phase !== 'vote') return;
    const counts = {};
    for (const [voter, t] of Object.entries(this.votes)) {
      const v = this.byId(voter);
      if (v && v.alive) counts[t] = (counts[t] || 0) + 1;
    }
    const skip = counts.skip || 0;
    const entries = Object.entries(counts).filter(([k]) => k !== 'skip').sort((a, b) => b[1] - a[1]);
    const summary = entries.map(([id, n]) => `${this.byId(id).name}: ${n}`).concat(skip ? [`تخطّى: ${skip}`] : []).join(' | ');
    if (summary) this.addEvent('info', `📊 النتيجة: ${summary}`);

    const top = entries[0];
    const tie = entries.length > 1 && entries[1][1] === top[1];
    if (!top || tie || skip >= top[1]) {
      this.addEvent('info', '⚖️ ما تفاهمو على حتى واحد، ما خرج حد.');
    } else {
      const out = this.byId(top[0]);
      out.alive = false;
      this.addEvent('death', `⚰️ المدينة قررات تخرج ${out.name}، وكان ${ROLE_AR[out.role]}.`);
    }
    this.votes = {};
    if (this.checkWin()) return;
    this.beginNight();
  }

  checkWin() {
    const mafia = this.alive.filter((p) => isMafia(p.role)).length;
    const others = this.alive.length - mafia;
    let winner = null;
    if (mafia === 0) winner = 'citizens';
    else if (mafia >= others) winner = 'mafia';
    if (!winner) return false;
    this.winner = winner;
    this.phase = 'ended';
    this.clearTimer();
    this.night = null;
    this.addEvent('phase', winner === 'mafia' ? '🔪 ربحات المافيا! المدينة طاحت.' : '🎉 ربحو المواطنين! المافيا تقضات.');
    return true;
  }

  skipPhase(pid) {
    this.requireHost(pid);
    if (this.phase === 'night') this.resolveNight();
    else if (this.phase === 'day') this.beginVote();
    else if (this.phase === 'vote') this.resolveVote();
    else throw new GameError('ما كاين ما نفوتو.');
  }

  // ---------- chat ----------
  sendChat(pid, text) {
    const me = this.byId(pid);
    if (!me) throw new GameError('ما لقيناكش فالغرفة.');
    text = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
    if (!text) throw new GameError('الرسالة خاوية.');
    const msg = { id: me.id, name: me.name, text };
    if (this.phase === 'lobby' || this.phase === 'ended') {
      this.chat.push(msg);
    } else if (this.phase === 'night') {
      if (!isMafia(me.role) || !me.alive) throw new GameError('الليل، غير المافيا اللي كتهضر.');
      this.mafiaChat.push(msg);
    } else {
      if (!me.alive) throw new GameError('الموتى ما كيهضروش.');
      this.chat.push(msg);
    }
    if (this.chat.length > 100) this.chat.shift();
    if (this.mafiaChat.length > 100) this.mafiaChat.shift();
    this.touch();
  }

  // ---------- per-player view (never leaks hidden roles) ----------
  view(pid) {
    const me = this.byId(pid);
    const ended = this.phase === 'ended';
    const started = this.phase !== 'lobby';
    const meMafia = !!me && isMafia(me.role);

    const players = this.players.map((p) => ({
      id: p.id, name: p.name, alive: p.alive, connected: p.connected, host: p.id === this.hostId,
      role: started && (!p.alive || ended || p.id === pid || (meMafia && isMafia(p.role))) ? p.role : null,
    }));

    let night = null;
    if (this.phase === 'night' && me && me.alive && nightActionFor(me)) {
      const action = nightActionFor(me);
      const targets = this.alive
        .filter((p) => (action === 'kill' ? !isMafia(p.role) : action === 'save' ? true : p.id !== me.id))
        .map((p) => p.id);
      const chosen = action === 'kill' ? this.night.mafiaVotes[me.id] || null
        : action === 'save' ? this.night.save : action === 'shoot' ? this.night.shot : this.night.check;
      night = {
        action, targets, chosen,
        locked: action !== 'kill' && !!chosen,
        mafiaVotes: action === 'kill' ? { ...this.night.mafiaVotes } : undefined,
      };
    }

    let votes = null;
    if (this.phase === 'vote') {
      const counts = {};
      for (const t of Object.values(this.votes)) counts[t] = (counts[t] || 0) + 1;
      votes = { counts, yours: this.votes[pid] || null, voted: Object.keys(this.votes).length, total: this.alive.length };
    }

    const lobbyComp = composition(this.players.length);
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      hostId: this.hostId,
      minPlayers: this.cfg.minPlayers,
      maxPlayers: this.cfg.maxPlayers,
      composition: started ? this.composition : lobbyComp,
      you: me ? { id: me.id, name: me.name, role: started ? me.role : null, alive: me.alive, host: me.id === this.hostId } : null,
      players, night, votes,
      intel: me && me.role === 'detective' ? this.investigations[me.id] || [] : [],
      events: this.events.slice(-60),
      chat: this.chat,
      mafiaChat: meMafia || ended ? this.mafiaChat : [],
      winner: this.winner,
      voice: !!this.voiceEnabled,
    };
  }
}

module.exports = { Room, GameError, composition, ROLE_AR, isMafia };
