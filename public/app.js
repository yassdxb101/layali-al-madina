'use strict';
(() => {
  const ROLE = {
    mafia: { name: 'المافيا', icon: '🔪', desc: 'فالليل تفاهمو مع صحابك شكون تقتلو. فالنهار تبانو بريئين.' },
    citizen: { name: 'مواطن', icon: '🧕', desc: 'ما عندك حتى قدرة خاصة. استعمل راسك وصوت مزيان.' },
    doctor: { name: 'الطبيب', icon: '🩺', desc: 'كل ليلة تنقذ واحد من الموت (تقدر تنقذ راسك).' },
    detective: { name: 'الشرطي', icon: '🕵️', desc: 'كل ليلة تفتش على واحد وتعرف واش مافيا ولا لا.' },
    godfather: { name: 'العرّاب', icon: '🎩', desc: 'نتا من المافيا، ولكن الشرطي كيشوفك بريء. استغل هادشي.' },
    sniper: { name: 'القناص', icon: '🎯', desc: 'عندك رصاصة وحدة: تقدر تضرب شي حد فالليل. إيلا ضربتي بريء كتموت معاه!' },
  };
  const isMafia = (r) => r === 'mafia' || r === 'godfather';
  const PHASE = { lobby: 'قاعة الانتظار', night: '🌙 الليل', day: '☀️ النهار', vote: '🗳️ التصويت', ended: 'سالات اللعبة' };
  const NIGHT_HINT = {
    kill: 'اختار شكون تقتلو هاد الليلة. خاصكم تتفاهمو كاملين.',
    save: 'اختار شكون تنقذ هاد الليلة.',
    check: 'اختار شكون تفتش عليه.',
    shoot: 'عندك رصاصة وحدة. بغيتي تضرب شي حد؟ (إيلا ضربتي بريء كتموت معاه)',
  };
  const COLORS = ['#c0392b', '#2e86c1', '#1e8449', '#b9770e', '#7d3c98', '#117a65', '#a04000', '#2874a6', '#922b60', '#5d6d7e', '#af601a', '#1a5276'];

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
  const $offline = document.getElementById('offline');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  // ---------- sound effects (WebAudio, no files) ----------
  const sfx = (() => {
    let ctx = null;
    let muted = store.get('lam_muted') === '1';
    const note = (f, at, dur, type = 'sine', vol = 0.13) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, ctx.currentTime + at);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + dur + 0.05);
    };
    const SONGS = {
      night: [[392, 0, .5], [294, .25, .7]],
      day: [[523, 0, .25], [659, .15, .25], [784, .3, .5]],
      vote: [[440, 0, .15, 'square', .06], [440, .25, .15, 'square', .06], [587, .5, .3, 'square', .06]],
      death: [[220, 0, .5, 'sawtooth', .08], [110, .2, .8, 'sawtooth', .08]],
      win: [[523, 0, .2], [659, .15, .2], [784, .3, .2], [1047, .45, .7]],
      lose: [[392, 0, .35], [311, .3, .35], [247, .6, .8]],
    };
    return {
      get muted() { return muted; },
      toggle() { muted = !muted; store.set('lam_muted', muted ? '1' : '0'); return muted; },
      play(kind, delay = 0) {
        if (muted || !SONGS[kind]) return;
        setTimeout(() => {
          try {
            ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
            if (ctx.state === 'suspended') ctx.resume();
            SONGS[kind].forEach(([f, at, dur, type, vol]) => note(f, at, dur, type, vol));
          } catch { /* audio not available */ }
        }, delay);
      },
    };
  })();
  const $mute = h('button', { class: 'mute', 'aria-label': 'الصوت', onclick: () => { $mute.textContent = sfx.toggle() ? '🔇' : '🔊'; } }, sfx.muted ? '🔇' : '🔊');
  document.body.append($mute);

  // ---------- install on phone (PWA) ----------
  let deferredPrompt = null;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (!state) render(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('تثبتات اللعبة ✅'); if (!state) render(); });
  function installCard() {
    if (standalone) return null;
    return h('div', { class: 'card stack' },
      h('h2', null, '📲 ثبت اللعبة فالتيليفون'),
      deferredPrompt
        ? h('button', { class: 'btn block', onclick: async () => { deferredPrompt.prompt(); try { await deferredPrompt.userChoice; } catch { /* ignore */ } deferredPrompt = null; render(); } }, 'ثبت دابا')
        : h('p', { class: 'muted' }, isIOS
          ? 'فـ iPhone (Safari): ضغط على زر المشاركة (Share) ثم "Add to Home Screen".'
          : 'فـ Android (Chrome): ضغط على القائمة ⋮ ثم "Install app" ولا "Add to Home screen".'));
  }

  let state = null;
  let session = null; // { code, token }
  let ui = { name: store.get('lam_name') || '', joinCode: '', chatDraft: '', revealRole: false };
  let timerEl = null;
  let skewMs = 0;

  const socket = io({ reconnectionDelayMax: 3000 });

  // ---------- helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') el.style.cssText = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  function toast(msg) {
    $toast.textContent = msg; $toast.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { $toast.hidden = true; }, 3200);
  }

  function emit(event, payload) {
    return new Promise((resolve) => {
      socket.timeout(8000).emit(event, payload || {}, (err, res) => {
        if (err) { toast('السيرفر ما جاوبش، عاود.'); return resolve({ ok: false }); }
        if (!res.ok && res.error) toast(res.error);
        resolve(res);
      });
    });
  }

  const hue = (id) => COLORS[parseInt(id.slice(0, 4), 16) % COLORS.length];
  const initial = (name) => Array.from(name)[0] || '?';

  // ---------- session ----------
  function saveSession(s) { session = s; store.set('lam_session', JSON.stringify(s)); render(); }
  function clearSession() { leaveVoice(); session = null; state = null; store.del('lam_session'); }
  try { session = JSON.parse(store.get('lam_session') || 'null'); } catch { session = null; }

  async function tryResume() {
    if (!session) return render();
    const r = await emit('resume', session);
    if (!r.ok) { clearSession(); }
    render();
  }

  socket.on('connect', () => { $offline.hidden = true; tryResume(); });
  socket.on('disconnect', () => { $offline.hidden = false; });
  socket.on('state', (s) => {
    skewMs = s.serverNow - Date.now();
    const phaseChanged = !state || state.phase !== s.phase;
    const prev = state;
    state = s;
    if (prev && prev.code === s.code) {
      const deaths = (x) => x.events.filter((e) => e.kind === 'death').length;
      if (phaseChanged) sfx.play(s.phase === 'ended' ? (s.winner === 'mafia' ? 'lose' : 'win') : s.phase);
      if (deaths(s) > deaths(prev)) sfx.play('death', phaseChanged ? 700 : 0);
    }
    voiceSync();
    if (phaseChanged && s.phase === 'night') ui.revealRole = false;
    render();
  });

  // ---------- voice chat (LiveKit) ----------
  // Permissions are enforced by the server (phase/alive based); the client only mirrors them.
  const voice = { main: null, mafia: null, busy: false, wantMic: true, applied: { main: null, mafia: null }, speaking: { main: new Set(), mafia: new Set() } };

  function canSpeak(s, channel) {
    if (!s || !s.you) return false;
    const me = s.you;
    if (channel === 'main') {
      if (s.phase === 'night') return false;
      if (s.phase === 'lobby' || s.phase === 'ended') return true;
      return me.alive;
    }
    return s.phase === 'night' && me.alive && isMafia(me.role);
  }

  function paintSpeaking() {
    const on = new Set([...voice.speaking.main, ...voice.speaking.mafia]);
    document.querySelectorAll('.pcard[data-pid]').forEach((el) => el.classList.toggle('speaking', on.has(el.dataset.pid)));
  }

  async function connectChannel(channel) {
    const r = await emit('voice', { channel });
    if (!r.ok) return null;
    const { Room, RoomEvent } = window.LivekitClient;
    const room = new Room();
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== 'audio') return;
      const el = track.attach(); el.dataset.lk = channel; el.style.display = 'none';
      document.body.append(el);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()));
    room.on(RoomEvent.ActiveSpeakersChanged, (sp) => { voice.speaking[channel] = new Set(sp.map((x) => x.identity)); paintSpeaking(); });
    room.on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
      if (participant && participant.isLocal) { voice.applied[channel] = null; applyMic(); }
    });
    room.on(RoomEvent.Disconnected, () => {
      if (voice[channel] === room) { voice[channel] = null; voice.applied[channel] = null; voice.speaking[channel] = new Set(); paintSpeaking(); render(); }
    });
    await room.connect(r.url, r.token);
    return room;
  }

  async function applyMic() {
    if (!state) return;
    for (const channel of ['main', 'mafia']) {
      const room = voice[channel];
      if (!room) continue;
      const want = voice.wantMic && canSpeak(state, channel);
      if (voice.applied[channel] === want) continue;
      voice.applied[channel] = want;
      try {
        await room.localParticipant.setMicrophoneEnabled(want);
      } catch (e) {
        voice.applied[channel] = null; // retry on the next state change / permission event
        if (want && e && /permission|denied|NotAllowed/i.test(String(e.name || e.message))) {
          toast('عطي الإذن للميكرو فالمتصفح باش يهضرو معاك.');
          voice.wantMic = false; render();
        }
      }
    }
  }

  async function ensureMafiaChannel() {
    if (!voice.main || voice.mafia || voice.mafiaBusy || !state) return;
    if (!(state.phase === 'night' && state.you && state.you.alive && isMafia(state.you.role))) return;
    voice.mafiaBusy = true;
    try { voice.mafia = await connectChannel('mafia'); } catch { voice.mafia = null; }
    voice.mafiaBusy = false;
    applyMic();
  }

  function voiceSync() {
    if (!voice.main) return;
    applyMic();
    ensureMafiaChannel();
  }

  async function joinVoice() {
    if (voice.busy || voice.main) return;
    if (!window.LivekitClient) return toast('ما قدرناش نحملو الصوت، عاود حمل الصفحة.');
    voice.busy = true; render();
    try {
      voice.main = await connectChannel('main');
      if (!voice.main) throw new Error('no-token');
      try { await voice.main.startAudio(); } catch { /* needs a gesture; join click counts */ }
      voice.wantMic = true;
      voice.applied = { main: null, mafia: null };
      await applyMic();
      await ensureMafiaChannel();
    } catch {
      toast('ما قدرناش نتصلو بالصوت، عاود جرب.');
      leaveVoice();
    }
    voice.busy = false; render();
  }

  function leaveVoice() {
    for (const ch of ['main', 'mafia']) {
      const room = voice[ch]; voice[ch] = null; voice.speaking[ch] = new Set(); voice.applied[ch] = null;
      if (room) try { room.disconnect(); } catch { /* ignore */ }
    }
    document.querySelectorAll('audio[data-lk]').forEach((el) => el.remove());
    paintSpeaking();
  }

  function voiceBar(s) {
    if (!s.voice) return null;
    if (!voice.main) {
      return h('div', { class: 'card row voicebar' },
        h('div', { class: 'muted', style: 'flex:1' }, '🎙️ الصوت: هضرو بالصوت بدل الكتابة'),
        h('button', { class: 'btn small', disabled: voice.busy, onclick: joinVoice }, voice.busy ? '...' : 'فعّل الصوت'));
    }
    const mafiaNight = s.phase === 'night' && isMafia(s.you.role);
    const note = s.phase === 'night'
      ? (mafiaNight && s.you.alive ? '🔪 كتهضر مع المافيا فقط' : '😴 الليل: المدينة ساكتة')
      : (canSpeak(s, 'main') ? '🗣️ تقدر تهضر' : '👻 نتا ميت: تسمع فقط');
    return h('div', { class: 'card row voicebar' },
      h('div', { class: 'muted', style: 'flex:1' }, note),
      h('button', { class: 'btn small' + (voice.wantMic ? '' : ' ghost'), onclick: () => { voice.wantMic = !voice.wantMic; voice.applied = { main: null, mafia: null }; applyMic(); render(); } },
        voice.wantMic ? '🎙️ شاعل' : '🔇 مطفي'),
      h('button', { class: 'btn small ghost', 'aria-label': 'خرج من الصوت', onclick: () => { leaveVoice(); render(); } }, '✖'));
  }

  // ---------- views ----------
  function homeView() {
    const nameInput = h('input', { class: 'input', placeholder: 'السمية ديالك', maxlength: 16, value: ui.name, autocomplete: 'nickname',
      oninput: (e) => { ui.name = e.target.value; } });
    const codeInput = h('input', { class: 'input code', placeholder: 'ABCD', maxlength: 4, value: ui.joinCode, autocapitalize: 'characters',
      oninput: (e) => { e.target.value = e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase(); ui.joinCode = e.target.value; } });

    const go = async (event, extra) => {
      const name = ui.name.trim();
      if (name.length < 2) return toast('كتب السمية ديالك (2 حروف على الأقل).');
      store.set('lam_name', name);
      const r = await emit(event, { name, ...extra });
      if (r.ok) saveSession({ code: r.code, token: r.token });
    };

    return [
      h('div', { class: 'hero' },
        h('div', { class: 'moon' }, '🌙'),
        h('h1', null, 'ليالي المدينة'),
        h('p', null, 'لعبة المافيا بالدارجة المغربية · 4 حتى لـ 12 لاعب')),
      h('div', { class: 'card stack' },
        h('label', { class: 'muted' }, 'شنو سميتك؟'), nameInput,
        h('button', { class: 'btn block', onclick: () => go('create') }, '➕ دير غرفة جديدة'),
        h('div', { class: 'divider' }, '— ولا —'),
        h('div', { class: 'row' }, codeInput,
          h('button', { class: 'btn', onclick: () => {
            if (ui.joinCode.length !== 4) return toast('كود الغرفة فيه 4 حروف.');
            go('join', { code: ui.joinCode });
          } }, 'دخل'))),
      installCard(),
      h('div', { class: 'card' },
        h('h2', null, 'كيفاش كتلعب؟'),
        h('p', { class: 'muted' }, 'كل لاعب كياخد دور بالسر. فالليل المافيا كتقتل، الطبيب كينقذ، والشرطي كيفتش. فالنهار الكل كيناقش وكيصوت على شكون خاصو يخرج. المواطنين كيربحو إيلا قضاو على المافيا، والمافيا كتربح إيلا ولاو بعدد المواطنين.')),
    ];
  }

  function lobbyView(s) {
    const isHost = s.you.host;
    const n = s.players.length;
    const c = s.composition;
    const link = `${location.origin}/?room=${s.code}`;
    const share = async () => {
      try {
        if (navigator.share) await navigator.share({ title: 'ليالي المدينة', text: `ؤجي نلعبو! كود الغرفة: ${s.code}`, url: link });
        else { await navigator.clipboard.writeText(link); toast('تنسخ الرابط ✅'); }
      } catch { /* cancelled */ }
    };
    return [
      h('div', { class: 'card' },
        h('div', { class: 'muted', style: 'text-align:center' }, 'كود الغرفة'),
        h('div', { class: 'roomcode' }, s.code),
        h('button', { class: 'btn ghost block', onclick: share }, '🔗 شارك الرابط مع صحابك')),
      h('div', { class: 'card' },
        h('h2', null, `اللاعبين (${n}/${s.maxPlayers})`),
        playerGrid(s, {})),
      h('div', { class: 'card' },
        h('h2', null, 'الأدوار فهاد العدد'),
        h('div', { class: 'chips' },
          chip(`🔪 مافيا × ${c.mafia}`), chip(`🧕 مواطن × ${c.citizen}`),
          chip(`🩺 طبيب × ${c.doctor}`, !c.doctor), chip(`🕵️ شرطي × ${c.detective}`, !c.detective),
          chip(`🎩 عرّاب × ${c.godfather}`, !c.godfather), chip(`🎯 قناص × ${c.sniper}`, !c.sniper)),
        n < s.minPlayers && h('p', { class: 'muted' }, `خاصكم على الأقل ${s.minPlayers} لاعبين باش تبداو.`)),
      chatBox(s, s.chat, 'هضر مع صحابك...'),
      h('div', { class: 'row' },
        isHost
          ? h('button', { class: 'btn block', disabled: n < s.minPlayers, onclick: () => emit('start') }, '🎬 بدا اللعبة')
          : h('div', { class: 'muted', style: 'flex:1;text-align:center' }, 'كنتسناو المضيف يبدا اللعبة...'),
        h('button', { class: 'btn ghost', onclick: async () => { await emit('leave'); clearSession(); render(); } }, 'خرج')),
    ];
  }

  const chip = (t, off) => h('span', { class: 'chip' + (off ? ' off' : '') }, t);

  function playerGrid(s, { selectable, selected, onPick, tally }) {
    return h('div', { class: 'grid' }, s.players.map((p) => {
      const can = selectable && selectable(p);
      const role = p.role ? ROLE[p.role] : null;
      return h(can ? 'button' : 'div', {
        'data-pid': p.id,
        class: ['pcard', can && 'selectable', selected === p.id && 'selected', !p.alive && 'dead', p.id === s.you.id && 'me'].filter(Boolean).join(' '),
        onclick: can ? () => onPick(p) : null, type: can ? 'button' : null,
      },
      tally && tally[p.id] ? h('span', { class: 'tally' }, tally[p.id]) : null,
      h('div', { class: 'avatar', style: `background:${hue(p.id)}` }, initial(p.name)),
      h('div', { class: 'pname' }, p.name),
      !p.alive ? h('span', { class: 'badge' + (isMafia(p.role) ? ' mafia' : '') }, `💀 ${role ? role.name : 'مات'}`)
        : role && p.id !== s.you.id ? h('span', { class: 'badge mafia' }, `${role.icon} ${role.name}`)
        : p.host && s.phase === 'lobby' ? h('span', { class: 'badge' }, '👑 المضيف')
        : !p.connected ? h('span', { class: 'badge' }, '📴 مقطوع') : null);
    }));
  }

  function roleCard(s) {
    const r = ROLE[s.you.role];
    if (!r) return null;
    const shown = ui.revealRole;
    return h('div', { class: `card rolecard role-${isMafia(s.you.role) ? 'mafia' : s.you.role}`, onclick: () => { ui.revealRole = !ui.revealRole; render(); } },
      shown
        ? [h('div', { class: 'big' }, r.icon), h('div', { class: 'rname' }, r.name), h('div', { class: 'muted' }, r.desc),
          !s.you.alive && h('div', { class: 'bad' }, 'نتا مت 💀 ولكن تقدر تبقى تتفرج.')]
        : [h('div', { class: 'big' }, '🎴'), h('div', { class: 'rname' }, 'ضغط باش تشوف الدور ديالك'), h('div', { class: 'muted' }, 'تأكد بلي حد ما كيشوف الشاشة')]);
  }

  function topbar(s) {
    timerEl = h('div', { class: 'timer' }, '--');
    return h('div', { class: 'topbar' },
      h('div', { class: 'phase-title' }, PHASE[s.phase], s.round ? ` · ${s.round}` : ''),
      s.phaseEndsAt ? timerEl : null);
  }

  function eventsCard(s) {
    const box = h('div', { class: 'feed' }, s.events.map((e) => h('div', { class: `ev ${e.kind}` }, e.text)));
    queueMicrotask(() => { box.scrollTop = box.scrollHeight; });
    return h('div', { class: 'card' }, h('h2', null, 'اللي وقع'), box);
  }

  function chatBox(s, msgs, placeholder, enabled = true) {
    const list = h('div', { class: 'msgs' }, msgs.map((m) => h('div', { class: 'msg' + (m.id === s.you.id ? ' mine' : '') }, h('b', null, m.name), m.text)));
    queueMicrotask(() => { list.scrollTop = list.scrollHeight; });
    const input = h('input', { class: 'input', id: 'chat-input', maxlength: 200, placeholder, value: ui.chatDraft, disabled: !enabled, autocomplete: 'off',
      oninput: (e) => { ui.chatDraft = e.target.value; } });
    const send = async () => {
      const text = ui.chatDraft.trim(); if (!text) return;
      ui.chatDraft = ''; input.value = '';
      await emit('chat', { text });
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    return h('div', { class: 'card chat' }, h('h2', null, 'الدردشة'), list,
      h('div', { class: 'row' }, input, h('button', { class: 'btn', disabled: !enabled, onclick: send }, 'صيفط')));
  }

  function gameView(s) {
    const me = s.you;
    const parts = [topbar(s), roleCard(me.role ? s : s)];
    const hostSkip = me.host && s.phase !== 'ended'
      ? h('button', { class: 'btn ghost small', onclick: () => emit('skip') }, '⏭️ فوت المرحلة (المضيف)') : null;

    if (s.phase === 'night') {
      if (me.alive && s.night) {
        const nm = s.night;
        const tally = {};
        if (nm.mafiaVotes) Object.values(nm.mafiaVotes).forEach((t) => { tally[t] = (tally[t] || 0) + 1; });
        parts.push(h('div', { class: 'card' },
          h('h2', null, NIGHT_HINT[nm.action]),
          playerGrid(s, {
            selectable: (p) => p.alive && nm.targets.includes(p.id) && !nm.locked,
            selected: nm.chosen, tally: nm.action === 'kill' ? tally : null,
            onPick: (p) => emit('action', { target: p.id }),
          }),
          nm.action === 'shoot' && !nm.locked && h('button', { class: 'btn ghost block', style: 'margin-top:10px',
            onclick: () => emit('action', { target: 'none' }) }, '🤐 ما نضرب حد هاد الليلة'),
          nm.locked && h('p', { class: 'muted' }, 'تسجل الاختيار ديالك ✅ تسنى حتى يطلع النهار.')));
        if (me.role === 'detective' && s.intel.length) {
          parts.push(h('div', { class: 'card' }, h('h2', null, '🗂️ ملف التحقيقات'),
            h('ul', { class: 'intel' }, s.intel.map((i) => h('li', null, `الليلة ${i.round}: `, h('b', null, i.name), ' ← ',
              h('span', { class: i.result === 'mafia' ? 'bad' : 'good' }, i.result === 'mafia' ? 'مافيا!' : 'بريء'))))));
        }
      } else if (me.alive) {
        parts.push(h('div', { class: 'card ghost-note' }, '😴 المدينة نعسانة... تسنى حتى يطلع النهار.'));
      } else {
        parts.push(h('div', { class: 'card ghost-note' }, '👻 نتا مت. تفرج فسكات.'));
      }
      if (isMafia(me.role)) parts.push(chatBox(s, s.mafiaChat, '🔪 هضر مع المافيا فقط...', me.alive));
    } else {
      if (s.phase === 'vote' && me.alive) {
        parts.push(h('div', { class: 'card' },
          h('h2', null, `شكون خاصو يخرج؟ (${s.votes.voted}/${s.votes.total} صوتو)`),
          playerGrid(s, {
            selectable: (p) => p.alive && p.id !== me.id, selected: s.votes.yours, tally: s.votes.counts,
            onPick: (p) => emit('vote', { target: p.id }),
          }),
          h('button', { class: 'btn ghost block', style: 'margin-top:10px' + (s.votes.yours === 'skip' ? ';outline:2px solid var(--gold)' : ''),
            onclick: () => emit('vote', { target: 'skip' }) }, '🤝 ما نخرج حد (تخطّى)')));
      } else {
        parts.push(h('div', { class: 'card' }, h('h2', null, 'المدينة'), playerGrid(s, {})));
      }
      parts.push(chatBox(s, s.chat, me.alive ? 'ناقش وشكك...' : '👻 الموتى ما كيهضروش', me.alive && s.phase !== 'ended'));
    }
    parts.push(eventsCard(s));
    if (hostSkip) parts.push(hostSkip);
    return parts;
  }

  function endedView(s) {
    const mafiaWon = s.winner === 'mafia';
    return [
      h('div', { class: 'banner' + (mafiaWon ? ' mafia' : '') }, mafiaWon ? '🔪 ربحات المافيا!' : '🎉 ربحو المواطنين!'),
      h('div', { class: 'card' }, h('h2', null, 'الأدوار الحقيقية'), playerGrid(s, {})),
      eventsCard(s),
      chatBox(s, s.chat, 'GG 👏'),
      h('div', { class: 'row' },
        s.you.host ? h('button', { class: 'btn block', onclick: () => emit('again') }, '🔁 عاود لعب فنفس الغرفة')
          : h('div', { class: 'muted', style: 'flex:1;text-align:center' }, 'كنتسناو المضيف...'),
        h('button', { class: 'btn ghost', onclick: async () => { await emit('leave'); clearSession(); render(); } }, 'خرج')),
    ];
  }

  // ---------- render ----------
  function render() {
    const focus = document.activeElement;
    const keep = focus && focus.id === 'chat-input' ? { start: focus.selectionStart, end: focus.selectionEnd } : null;

    const phase = state ? state.phase : 'lobby';
    document.body.className = `phase-${phase === 'ended' ? 'lobby' : phase}`;

    let nodes;
    if (!session || !state) nodes = homeView();
    else if (state.phase === 'lobby') nodes = lobbyView(state);
    else if (state.phase === 'ended') nodes = endedView(state);
    else nodes = gameView(state);

    if (session && state && state.voice) nodes.splice(1, 0, voiceBar(state));
    $app.replaceChildren(...nodes.filter(Boolean));
    paintSpeaking();
    if (keep) {
      const el = document.getElementById('chat-input');
      if (el) { el.focus(); try { el.setSelectionRange(keep.start, keep.end); } catch { /* ignore */ } }
    }
    tick();
  }

  function tick() {
    if (!timerEl || !state || !state.phaseEndsAt) return;
    const left = Math.max(0, Math.ceil((state.phaseEndsAt - (Date.now() + skewMs)) / 1000));
    timerEl.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
  setInterval(tick, 500);

  // prefill room code from ?room=ABCD
  const qp = new URLSearchParams(location.search).get('room');
  if (qp && /^[a-zA-Z]{4}$/.test(qp)) ui.joinCode = qp.toUpperCase();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  render();
})();
