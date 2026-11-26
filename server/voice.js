'use strict';
/**
 * Voice chat via LiveKit Cloud.
 * Two LiveKit rooms per game room:
 *   main   -> the town square (everyone)
 *   mafia  -> the mafia's night channel (only living mafia, only at night)
 * Who may publish / subscribe is decided here (server side) and pushed to LiveKit
 * whenever the phase or a player's alive state changes, so a modified client can't cheat.
 */
const { AccessToken, RoomServiceClient, TrackSource } = require('livekit-server-sdk');
const { isMafia } = require('./game');

const URL_ = process.env.LIVEKIT_URL || '';
const KEY = process.env.LIVEKIT_API_KEY || '';
const SECRET = process.env.LIVEKIT_API_SECRET || '';

const enabled = () => !!(URL_ && KEY && SECRET);
const lkName = (code, channel) => `lam-${code}${channel === 'mafia' ? '-m' : ''}`;

let admin = null;
function adminClient() {
  if (!admin) admin = new RoomServiceClient(URL_.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:'), KEY, SECRET);
  return admin;
}

/** Permission matrix: what a player may do in a channel right now. */
function permsFor(room, player, channel) {
  const phase = room.phase;
  if (channel === 'main') {
    if (phase === 'night') return { pub: false, sub: true }; // the town sleeps
    if (phase === 'lobby' || phase === 'ended') return { pub: true, sub: true };
    return { pub: player.alive, sub: true }; // day / vote: the dead listen but stay silent
  }
  const open = phase === 'night' && player.alive && isMafia(player.role);
  return { pub: open, sub: open };
}

const toGrantPermission = ({ pub, sub }) => ({
  canPublish: pub, canSubscribe: sub, canPublishData: false,
  canPublishSources: pub ? [TrackSource.MICROPHONE] : [],
});

async function issueToken(room, player, channel) {
  if (!enabled()) return null;
  if (channel === 'mafia' && !(room.phase !== 'lobby' && isMafia(player.role))) return null;
  const { pub, sub } = permsFor(room, player, channel);
  const at = new AccessToken(KEY, SECRET, { identity: player.id, name: player.name, ttl: '6h' });
  at.addGrant({
    room: lkName(room.code, channel), roomJoin: true,
    canPublish: pub, canSubscribe: sub, canPublishData: false,
    canPublishSources: pub ? [TrackSource.MICROPHONE] : [],
  });
  return { url: URL_, token: await at.toJwt(), room: lkName(room.code, channel) };
}

/** Push the current permissions of every player to LiveKit (best effort). */
async function syncRoom(room) {
  if (!enabled()) return;
  const jobs = [];
  for (const p of room.players) {
    for (const channel of ['main', 'mafia']) {
      if (channel === 'mafia' && !isMafia(p.role)) continue;
      jobs.push(
        adminClient()
          .updateParticipant(lkName(room.code, channel), p.id, { permission: toGrantPermission(permsFor(room, p, channel)) })
          .catch(() => { /* participant not connected to this channel (yet): fine */ }),
      );
    }
  }
  await Promise.all(jobs);
}

/** Cheap signature: sync only when something that affects permissions changed. */
function signature(room) {
  return `${room.phase}|${room.round}|${room.players.map((p) => `${p.id}${p.alive ? 1 : 0}${p.role || ''}`).join(',')}`;
}
function syncIfChanged(room) {
  if (!enabled()) return;
  const sig = signature(room);
  if (room._voiceSig === sig) return;
  room._voiceSig = sig;
  syncRoom(room).catch((e) => console.error('voice sync failed:', e.message));
}

module.exports = { enabled, issueToken, syncIfChanged, permsFor, lkName, toGrantPermission };
