/* 마피아 게임 엔진 (직업 능력 제외한 진행 규칙 전부)
 * - 순수 함수 모음: 상태(room) 객체를 받아 고치고, 화면용 보기(view)를 만든다.
 * - Apps Script 서버와 브라우저 데모가 같은 파일을 쓴다. 저장·잠금·토큰 발급은 바깥(server)에서.
 * - 시간은 밖에서 now(ms)로, 무작위는 rng()로 넘긴다 (시험에서 고정하려고).
 * 규칙 기준: 기획서 "진행 흐름 / 투표와 재판 / 교착 방지와 승패 / 대화, 유언, 죽은 뒤"
 */
var MafiaEngine = (function () {
  var Roles = (typeof MafiaRoles !== 'undefined') ? MafiaRoles : require('./roles.js');
  var Texts = (typeof MafiaTexts !== 'undefined') ? MafiaTexts : require('./texts.js');   // 연출 문구표

  var PHASE_NAME = {
    // 하루: 새벽(판정 묘사) → 아침(죽은 사람 공개) → 낮(토론) → 저녁(투표·재판) → 밤(능력·세력 채팅)
    lobby: '대기실', nick: '닉네임 정하기', resolve: '새벽', morning: '아침', day: '낮', vote: '저녁 (투표)', defense: '저녁 (최후의 변론)', judgment: '저녁 (찬반 투표)',
    sentence: '저녁 (판결)', lastwords: '저녁 (처형 방식)', farewell: '저녁 (마지막 인사)', execute: '저녁 (처형)', night: '밤', dawn: '새벽 (공개 대기)', end: '게임 끝'
  };
  var COLORS = 15; // 사람별 고유 색상 수 (실제 색은 화면에서 정함, 흰색·검은색 제외)
  var MAX_WHISPER = 60;
  var MAX_CHAT = 150, MAX_LOG = 300, MAX_WILL = 400, MAX_MSG = 200, MAX_NAME = 12;
  var NICK_POOL = ['네르파스', '루미엘', '카르텐', '벨로아', '시렌', '모르간', '테시아', '오닉스', '라벤', '이브렌', '칼리스', '도미닉', '세레나', '파울로',
    '엘리안', '노바', '실바', '케이든', '로웰', '아르테', '미라벨', '하이델', '베른', '클로이', '레녹스', '이자크', '피오나', '그레타', '오스카', '유리엘'];

  function err(code) { var e = new Error(code); e.code = code; throw e; }

  /* ── 설정 ─────────────────────────────── */
  // 대화 방식별 권장 세팅. 지금은 채팅 기준만 있음(원작 시간 수치는 확인 필요 → 기획서 메모).
  var PRESETS = {
    chat: { times: { nick: 30, day: 50, vote: 40, defense: 20, judgment: 15, lastwords: 8, farewell: 3, night: 40 } },
    voice: { times: { nick: 30, day: 50, vote: 40, defense: 20, judgment: 15, lastwords: 8, farewell: 3, night: 40 } } // 보이스 권장값 미정: 채팅값 임시 사용
  };
  function defaultSettings(talk) {
    talk = talk === 'voice' ? 'voice' : 'chat';
    return {
      maxPlayers: 15,
      talk: talk,                    // chat | voice
      progress: 'auto',              // auto(완전 자동) | semi(부분 자동) | manual(수동)
      hostPlays: true,               // 수동이면 강제로 false
      startPhase: 'day',             // day | night
      times: clone(PRESETS[talk].times),
      nicknames: true,               // 이번 판 전용 닉네임
      revealRoleOnDeath: true,
      anonymousVote: false,
      deadSeeRoles: false,
      deadlockRule: true,
      firstDayVote: false,           // 첫날(1일차 낮)에도 투표. 끄면 1일차 낮 → 1일차 밤
      whisperNotice: true,
      countRoles: false,             // 초보 모드: 직업 카운팅 (밝혀진 직업을 직업 명단 슬롯에 표시)           // 귓속말하면 "A가 B에게 귓속말했습니다"를 모두에게 알림(원작)
      nkInNeSlot: true,
      randomExclude: { 'fac:town': [], 'fac:mafia': [], 'neutral': [], 'any': [] }, // 랜덤 슬롯에서 뺄 범주
      slotWeights: {},               // 슬롯 종류마다 직업별 등장 빈도 { slot: { roleId: 0~4 } } (기본 2 = 보통)
      disabledRoles: ['citizen', 'mafioso', 'scumbag'],   // 각 세력의 기본 직업(시민, 마피아 일원, 인간쓰레기)은 기본으로 무작위에서 뺌
      roleOpts: {},                  // 직업별 세부 설정 { roleId: { key: value } }
      slots: null                    // null이면 인원에 맞춘 기본 슬롯
    };
  }
  // 랜덤 슬롯별로 뺄 수 있는 범주. any의 killingAll = 모든 세력의 살인직
  var RANDOM_EXCLUDE = {
    'fac:town': ['admin', 'invest', 'protect', 'killing', 'power'],
    'fac:mafia': ['killing', 'support', 'deception'],
    'neutral': ['nb', 'ne', 'nk', 'cult'],
    'any': ['town', 'mafia', 'nb', 'ne', 'nk', 'killingAll']
  };
  function excludedBy(slot, r, s) {
    var ex = (s.randomExclude && s.randomExclude[slot]) || [];
    if (!ex.length) return false;
    if (slot === 'fac:town' || slot === 'fac:mafia') return r.cats.some(function (c) { return ex.indexOf(c) >= 0; });
    if (slot === 'neutral') return ex.indexOf(r.faction) >= 0 || (r.cult && ex.indexOf('cult') >= 0);
    if (slot === 'any') return ex.indexOf(r.faction) >= 0 || (ex.indexOf('killingAll') >= 0 && (r.faction === 'nk' || r.cats.indexOf('killing') >= 0));
    return false;
  }
  // 등장 빈도 5단계: 0 안 나옴, 1 드물게(×0.5), 2 보통(×1), 3 자주(×2), 4 아주 자주(×4)
  var WEIGHT = [0, 0.5, 1, 2, 4];
  var WEIGHT_SLOTS = ['cat:town:admin', 'cat:town:invest', 'cat:town:protect', 'cat:town:killing', 'cat:town:power', 'fac:town',
    'cat:mafia:killing', 'cat:mafia:support', 'cat:mafia:deception', 'fac:mafia', 'cat:nb:nb', 'cat:ne:ne', 'cat:nk:nk', 'neutral', 'any', 'anySafe'];
  function level(s, slot, id) { var w = s.slotWeights && s.slotWeights[slot]; var l = w && w[id]; return l == null ? 2 : l; }
  function weightOf(s, slot, id) { return WEIGHT[level(s, slot, id)]; }
  function applyPreset(s, talk) { s.talk = talk === 'voice' ? 'voice' : 'chat'; s.times = clone(PRESETS[s.talk].times); return s; }

  function defaultSlots(n) {
    if (n >= 15) { // 원작 공식 기본 설정 8/3/3/1 FULL
      var full = ['cat:town:invest', 'cat:town:invest', 'cat:town:protect', 'cat:town:killing', 'cat:town:power', 'cat:town:admin', 'fac:town', 'fac:town',
        'godfather', 'fac:mafia', 'fac:mafia', 'cat:nk:nk', 'neutral', 'neutral', 'anySafe'];
      for (var k = 15; k < n; k++) full.push('fac:town');
      return full;
    }
    var mafia = n <= 6 ? 1 : n <= 10 ? 2 : 3;
    var neutral = n >= 8 ? (n >= 12 ? 2 : 1) : 0;
    var town = n - mafia - neutral;
    var townPattern = ['cat:town:invest', 'cat:town:protect', 'cat:town:invest', 'cat:town:killing', 'cat:town:admin', 'cat:town:power', 'fac:town'];
    var s = [];
    for (var i = 0; i < town; i++) s.push(townPattern[i] || 'fac:town');
    s.push('godfather'); for (i = 1; i < mafia; i++) s.push('fac:mafia');
    if (neutral >= 1) s.push('cat:nk:nk');
    for (i = 1; i < neutral; i++) s.push('neutral');
    return s;
  }

  /* ── 방 만들기 · 입장 ───────────────────── */
  function newRoom(code, hostHash, now, opts) {
    opts = opts || {};
    var s = defaultSettings(opts.talk);
    if (opts.progress) s.progress = opts.progress;
    if (s.progress === 'manual') s.hostPlays = false;
    else if (opts.hostPlays === false) s.hostPlays = false;
    s.preset = '기본';   // 공식 세이브 슬롯을 불러오면 그 이름, 직접 바꾸면 '커스텀'
    var hostName = cleanName(opts.hostName) || '방장';
    return {
      name: cleanRoomName(opts.name) || hostName + '의 방', private: !!opts.private, hostName: hostName,
      code: code, ver: 1, seq: 0, createdAt: now, at: now, hostHash: hostHash, hostPid: null,
      settings: s, phase: 'lobby', dayNo: 0, phaseEndsAt: null, phaseStartedAt: now,
      players: [], votes: {}, trial: null, voteRemain: 0, night: null,
      chat: { all: [], mafia: [], anon: [], dead: [] }, whispers: {}, log: [], marks: [], notes: [], pending: null,
      deaths: 0, noDeathStreak: 0, deadlockDay: false, result: null, rejoin: {}, gameNo: 0
    };
  }

  function cleanName(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f<>&"()]/g, '').trim().slice(0, MAX_NAME); }

  // th = 토큰 해시(바깥에서 계산). 같은 이름 재입장은 방장이 허락한 경우만(직업 비밀 보호).
  function join(room, name, th, now) {
    var nm = cleanName(name); if (!nm) err('name');
    var same = find(room, function (p) { return p.name === nm; });
    if (same) {
      if (!room.rejoin[nm]) err('name_taken');
      same.th = th; delete room.rejoin[nm]; touch(room, now); return same;
    }
    if (room.phase !== 'lobby') err('started');
    if (room.players.length >= room.settings.maxPlayers) err('full');
    var p = { id: 'p' + (++room.seq), name: nm, th: th, seat: room.players.length + 1, color: room.players.length % COLORS, alive: true, role: null, will: '', joinedAt: now };
    room.players.push(p); touch(room, now); return p;
  }

  /* ── 공통 도우미 ─────────────────────────── */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function find(room, f) { for (var i = 0; i < room.players.length; i++) if (f(room.players[i])) return room.players[i]; return null; }
  function byPid(room, id) { return find(room, function (p) { return p.id === id; }); }
  function alive(room) { return room.players.filter(function (p) { return p.alive; }); }
  function roleOf(p) { return p && p.role ? Roles.byId[p.role] : null; }
  function ropt(room, id, k) { return Roles.opt(room.settings.roleOpts, id, k); }
  function nm(p) { return p ? (p.nick || p.name) : '?'; }   // 게임 안에서 부르는 이름(닉네임)
  function touch(room, now) { room.ver++; room.at = now; }
  function dur(room, key) { return Math.max(3, +room.settings.times[key] || 10) * 1000; }
  function setPhase(room, phase, now, ms) {
    room.phase = phase; room.phaseStartedAt = now; room.phaseEndsAt = ms ? now + ms : null;
  }
  function announce(room, text, now, kind) {
    var item = { n: ++room.seq, at: now, day: room.dayNo, phase: room.phase, text: text, kind: kind || 'sys' };
    if (room.pending && kind !== 'host') room.pending.log.push(item); else pushCap(room.log, item, MAX_LOG);
  }
  // 채팅 구분선 (모든 채팅창에 같은 자리에 끼워 보여 준다)
  function mark(room, text, now, kind) {
    var item = { n: ++room.seq, at: now, day: room.dayNo, text: text, mark: kind || 'phase' };
    if (room.pending) room.pending.marks.push(item); else pushCap(room.marks, item, MAX_LOG);
  }
  function note(room, pid, text, now) {
    var item = { n: ++room.seq, at: now, day: room.dayNo, to: pid, text: text };
    if (room.pending) room.pending.notes.push(item); else pushCap(room.notes, item, MAX_LOG);
  }
  function pushCap(arr, x, cap) { arr.push(x); if (arr.length > cap) arr.splice(0, arr.length - cap); }
  function shuffle(a, rng) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  // 받침 있으면 a, 없으면 b (예: 검시관이었습니다 / 시장이었습니다 / 마피아 일원이었습니다 / 대부였습니다)
  function josa(word, a, b) { var c = String(word).charCodeAt(String(word).length - 1); return (c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28) ? a : b; }
  function pick(a, rng) { return a[Math.floor(rng() * a.length)]; }
  function pickW(a, w, rng) {
    var tot = 0; a.forEach(function (x) { tot += w(x); });
    var r = rng() * tot;
    for (var i = 0; i < a.length; i++) { r -= w(a[i]); if (r < 0) return a[i]; }
    return a[a.length - 1];
  }
  function isMafia(p) { var r = roleOf(p); return !!r && r.faction === 'mafia'; }
  function isCult(p) { var r = roleOf(p); return !!r && !!r.cult; }
  function groupOf(p) {
    var r = roleOf(p); if (!r) return null;
    if (r.faction === 'town') return 'town';
    if (r.faction === 'mafia') return 'mafia';
    if (r.cult) return 'cult';
    if (r.faction === 'nk') return 'nk:' + r.id;
    return null; // 중립 선·중립 악(이교 제외)은 승패를 막지 않음
  }
  var GROUP_NAME = { town: '시민 세력', mafia: '마피아 세력', cult: '이교 집단' };
  function groupName(g) { if (!g) return '없음'; if (GROUP_NAME[g]) return GROUP_NAME[g]; return Roles.byId[g.slice(3)].name; }
  // 한국판 방어 등급: 0 없음, 1 기본, 2 강력, 3 절대 (직업별 설정 반영)
  function defenseOf(room, p) {
    var r = roleOf(p);
    if (r.id === 'godfather') return ropt(room, 'godfather', 'nightImmune') ? 1 : 0;
    if (r.faction === 'nk' && r.opts.some(function (o) { return o.k === 'defense'; })) return ropt(room, r.id, 'defense') ? 1 : 0;
    if (r.id === 'executioner') return ropt(room, 'executioner', 'nightImmune') ? 1 : 0;
    return r.defense || 0;
  }

  /* ── 슬롯 → 직업 배정 ────────────────────── */
  function candidates(slot, s, used, hasMafiaSlot) {
    var all = Roles.list.filter(function (r) {
      if (r.chatOnly && s.talk !== 'chat') return false;
      if (r.unique && used[r.id]) return false;
      if (r.excludes && r.excludes.some(function (x) { return used[x]; })) return false;
      if (r.needs === 'mafia' && !hasMafiaSlot) return false;
      return true;
    });
    if (Roles.byId[slot]) return all.filter(function (r) { return r.id === slot; });
    var rnd = all.filter(function (r) { return !r.noRandom && (s.disabledRoles || []).indexOf(r.id) < 0 && weightOf(s, slot, r.id) > 0; });   // "무작위에서 뺌"은 무작위 슬롯에만
    var m = /^cat:(\w+):(\w+)$/.exec(slot);
    if (m) return rnd.filter(function (r) {
      if (m[1] === 'ne' && r.faction === 'nk') return s.nkInNeSlot && r.cats.indexOf('ne') >= 0;
      return r.faction === m[1] && r.cats.indexOf(m[2]) >= 0;
    });
    m = /^fac:(\w+)$/.exec(slot);
    if (m) return rnd.filter(function (r) { return r.faction === m[1] && !excludedBy(slot, r, s); });
    if (slot === 'neutral') return rnd.filter(function (r) { return (r.faction === 'nb' || r.faction === 'ne' || r.faction === 'nk') && !excludedBy(slot, r, s); });
    if (slot === 'any') return rnd.filter(function (r) { return !excludedBy(slot, r, s); });
    if (slot === 'anySafe') return rnd.filter(function (r) { return r.faction !== 'mafia' && r.faction !== 'nk' && r.cats.indexOf('killing') < 0; });
    err('slot_unknown');
  }
  function slotRank(slot) {
    if (Roles.byId[slot]) return 0;
    if (/^cat:/.test(slot)) return 1;
    if (/^fac:/.test(slot)) return 2;
    if (slot === 'neutral') return 3;
    return 4;
  }
  function hasMafiaSlot(slots) { return slots.some(function (x) { return x === 'fac:mafia' || /^cat:mafia/.test(x) || (Roles.byId[x] && Roles.byId[x].faction === 'mafia'); }); }
  function resolveSlots(slots, s, rng) {
    var used = {}, out = new Array(slots.length), hm = hasMafiaSlot(slots);
    var order = slots.map(function (x, i) { return i; }).sort(function (a, b) { return slotRank(slots[a]) - slotRank(slots[b]); });
    order.forEach(function (i) {
      var c = candidates(slots[i], s, used, hm);
      if (!c.length) err('slot_empty:' + slots[i]);
      var r = Roles.byId[slots[i]] ? c[0] : pickW(c, function (x) { return weightOf(s, slots[i], x.id); }, rng);
      used[r.id] = true; out[i] = r.id;
    });
    // 비밀조합장은 영입하거나 처치할 사람이 있을 수 있는 판(시민, 회계사, 이교도, 요술사 중 하나가 있음)에만. 무작위로 나왔는데 없으면 그 슬롯을 다시 뽑는다
    var ML = out.indexOf('masonLeader');
    if (ML >= 0 && !Roles.byId[slots[ML]] && !out.some(function (x) { return MASON_NEEDS.indexOf(x) >= 0; })) {
      delete used.masonLeader;
      var c2 = candidates(slots[ML], s, used, hm).filter(function (r) { return r.id !== 'masonLeader'; });
      if (c2.length) out[ML] = pickW(c2, function (x) { return weightOf(s, slots[ML], x.id); }, rng).id;
    }
    return out;
  }
  var MASON_NEEDS = ['citizen', 'auditor', 'cultist', 'witchDoctor'];
  // 이번 판에 나올 수 있는 모든 직업 (직업 도감용)
  // 이번 판에 나올 수 있는 직업과 최대 몇 명까지 나올 수 있는지
  function possibleRoles(slots, s) {
    var cnt = {}, hm = hasMafiaSlot(slots), mafiaSlots = 0;
    slots.forEach(function (sl) {
      var c = []; try { c = candidates(sl, s, {}, hm); } catch (e) {}
      if (c.some(function (r) { return r.faction === 'mafia'; })) mafiaSlots++;
      c.forEach(function (r) { cnt[r.id] = (cnt[r.id] || 0) + 1; });
    });
    if (mafiaSlots) cnt.mafioso = Math.max(cnt.mafioso || 0, mafiaSlots); // 공격자가 없으면 마피아가 마피아 일원이 될 수 있음
    return Roles.list.filter(function (r) { return cnt[r.id]; }).map(function (r) { return { id: r.id, max: r.unique ? 1 : cnt[r.id] }; });
  }
  function currentSlots(room) {
    var s = room.settings;
    if (room.usedSlots) return room.usedSlots;
    return s.slots && s.slots.length ? s.slots : defaultSlots(Math.max(3, room.players.length));   // 방장이 정한 슬롯은 개수와 상관없이 그대로 보인다
  }

  /* ── 게임 시작 ─────────────────────────── */
  function start(room, now, rng) {
    if (room.phase !== 'lobby') err('started');
    var n = room.players.length;
    if (n < 3) err('too_few');
    room.startedAt = now; room.nights = 0;   // 보상 조건(5분 이상), 몇 번째 밤인지(자살 버튼)
    var s = room.settings;
    if (s.slots && s.slots.length && s.slots.length !== n) err('slot_count:' + s.slots.length + ':' + n);   // 직접 정한 슬롯은 인원과 같아야 시작
    var slots = s.slots && s.slots.length ? s.slots : defaultSlots(n);
    var roles = resolveSlots(slots, s, rng);
    shuffle(roles, rng);
    room.gameNo = (room.gameNo || 0) + 1; room.feats = {}; room.featN = {};
    // 자리 순서를 섞는다(입장 순서로 누군지 알아보지 못하게)
    shuffle(room.players, rng);
    var pool = shuffle(NICK_POOL.slice(), rng);
    room.players.forEach(function (p, i) {
      p.seat = i + 1; p.color = i % COLORS; p.role = roles[i]; p.startRole = roles[i]; p.alive = true; p.will = '';
      p.nick = s.nicknames ? pool[i % pool.length] + (i >= pool.length ? i : '') : null; p.nickReady = false; p.nickColors = null;
      delete p.away; delete p.suicideNight; delete p.chatTs; delete p.deathDay; delete p.deathNight; delete p.deathAt; delete p.deathCause; delete p.revealed; delete p.revealAt; delete p.execMethod; delete p.hideCause; delete p.won; delete p.execTarget; delete p.silencedDay; delete p.uses; delete p.lastCourt;
      delete p.crimes; delete p.guilt; delete p.deathInfo; delete p.hideRole; delete p.hideWill; delete p.lastAgent; delete p.framed;
      delete p.deathCauses; delete p.doused; delete p.charged; delete p.skRested; delete p.lastMM; delete p.wdRest; delete p.lastNymph;
    });
    room.jailPicks = {}; room.lastExecDay = null; room.cultLast = null; room.jesterCurse = null; room.nymph = null;
    // 이교도 개종 한도: 마피아가 아닌 사람 수의 1/3 - 처음부터 있던 이교 세력 수. 이교 세력이 두 명 죽을 때마다 한 명 더 (요술사의 구원은 한도와 무관)
    var nonMafia = room.players.filter(function (p) { return roleOf(p).faction !== 'mafia'; }).length, cult0 = room.players.filter(isCult).length;
    room.cult = { cap: Math.max(1, Math.floor(nonMafia / 3) - cult0), used: 0, dead: 0 };   // 작은 판에서도 최소 한 번은
    room.usedSlots = slots;
    room.log = []; room.marks = []; room.notes = [];
    room.chat = { all: [], mafia: [], anon: [], dead: [], mason: [], jail: [], cult: [] }; room.whispers = {}; room.events = []; room.fx = []; room.morning = null; room.nightDeaths = []; room.court = null; room.groupLynch = null; room.exec = null; room.resolve = null;
    room.result = null; room.rewards = null; room.roulette = null; room.deaths = 0; room.noDeathStreak = 0; room.cycleDeaths = 0; room.deadlockDay = false; room.pending = null;
    room.dayNo = 0;
    if (s.nicknames) {
      setPhase(room, 'nick', now, dur(room, 'nick'));
      announce(room, '이번 판에서 쓸 닉네임을 정하세요. 정하지 않으면 지금 닉네임으로 시작합니다.', now, 'phase');
    } else beginPlay(room, now, rng);
  }
  function beginPlay(room, now, rng) {   // 따로 알릴 것이 없으면 '게임 시작' 구분선 없이 바로 1일차로
    // 처형자 목표: 무작위 시민
    room.players.forEach(function (p) {
      if (p.role === 'executioner') {
        var town = room.players.filter(function (q) { return q !== p && (roleOf(q).faction === 'town' || !ropt(room, 'executioner', 'townTarget')); });
        if (town.length) { p.execTarget = pick(town, rng).id; note(room, p.id, '당신의 목표는 ' + nm(byPid(room, p.execTarget)) + '입니다. 낮에 처형되게 만드세요.', now); }
      }
    });
    if (room.settings.startPhase === 'night') toNight(room, now);
    else startDay(room, now, rng);
  }
  var NICK_COLORS = ['#f3f4f6', '#f87171', '#fb923c', '#facc15', '#a3e635', '#4ade80', '#2dd4bf', '#38bdf8', '#60a5fa', '#c084fc', '#f472b6', '#9ca3af'];
  function setNick(room, p, name, now, rng, colors) {
    if (room.phase !== 'nick') err('phase');
    var v = cleanName(name); if (!v) err('name');
    if (room.players.some(function (q) { return q !== p && (q.nick === v || q.name === v); })) err('nick_taken');
    var first = !p.nickReady;
    p.nick = v; p.nickReady = true;
    // 한 글자씩 고른 색 (정해진 색 중에서만, 모두 기본이면 저장하지 않음)
    var chars = Array.from(v), cs = Array.isArray(colors) ? colors.slice(0, chars.length).map(function (c) { return /^#[0-9a-fA-F]{6}$/.test(String(c)) ? String(c).toLowerCase() : null; }) : [];
    p.nickColors = cs.some(Boolean) ? chars.map(function (ch, i) { return cs[i] || null; }) : null;
    if (first) pushCap(room.log, { n: ++room.seq, at: now, day: 0, phase: 'nick', text: '[[p:' + p.id + ']]님이 마을로 들어왔습니다.', kind: 'arrive' }, MAX_LOG);
    if (room.settings.progress === 'auto' && room.players.every(function (q) { return q.nickReady; })) beginPlay(room, now, rng);
  }

  /* ── 단계 전환 ─────────────────────────── */
  function startDay(room, now, rng, keepDay) {
    if (!keepDay) room.dayNo++;   // 아침을 거쳐 오면 아침에 이미 날짜가 바뀜
    room.votes = {}; room.trial = null; room.trialsToday = 0;
    if (room.result) return;
    if (checkWin(room, now, true)) return; // 낮이 될 때 2명 이하 → 1대1 판정
    room.deadlockDay = !!(room.settings.deadlockRule && room.noDeathStreak >= 3);
    setPhase(room, 'day', now, dur(room, 'day'));
    mark(room, room.dayNo + '일차 낮', now, 'day');
    announce(room, room.dayNo + '일차 낮이 되었습니다.', now, 'phase');
    if (room.deadlockDay) announce(room, '3일 동안 아무도 죽지 않았습니다. 오늘 투표는 익명이고 건너뛸 수 없으며, 최다 득표자가 바로 처형됩니다.', now, 'warn');
  }
  function noVoteToday(room) { return room.dayNo === 1 && !room.settings.firstDayVote; }
  function toVote(room, now, remainMs) {
    room.votes = {};
    setPhase(room, 'vote', now, remainMs || dur(room, 'vote'));
    mark(room, room.dayNo + '일차 저녁 (투표' + (remainMs ? ' 이어서)' : ')'), now, 'vote');
    announce(room, remainMs ? '투표를 이어갑니다.' : '투표 시간입니다. 사형대에 올릴 사람을 고르세요.', now, 'phase');
  }
  function toNight(room, now) {
    room.votes = {}; room.trial = null;
    room.nightAlive = alive(room).length;   // 이 밤 직전(낮이 끝날 때)의 생존 인원: 지옥불 업적 기준
    room.night = { actions: {}, jails: [] };
    room.nights = (room.nights || 0) + 1;
    room.chat.jail = [];
    setPhase(room, 'night', now, dur(room, 'night'));
    mark(room, nightNo(room) + '일차 밤', now, 'night');
    announce(room, '밤이 되었습니다.', now, 'phase');
    var RT = Texts.RESULT;
    // 비밀조합장이 죽었으면 조합원 한 명이 이어받는다 (설정)
    if (ropt(room, 'mason', 'promote') && !alive(room).some(function (q) { return q.role === 'masonLeader'; })) {
      var m0 = alive(room).filter(function (q) { return q.role === 'mason'; })[0];
      if (m0) { m0.role = 'masonLeader'; note(room, m0.id, RT.masonLeader.promoted, now); }
    }
    mafiaSuccession(room, now);
    // 간수, 납치범: 낮에 골라 둔 사람을 가둔다. 그날 투표로 처형된 사람이 있으면 가두지 못한다
    var picks = room.jailPicks || {}; room.jailPicks = {};
    Object.keys(picks).sort(function (x, y) { return picks[x].at - picks[y].at; }).forEach(function (by) {
      var jp = picks[by], j = byPid(room, by), t = byPid(room, jp.target);
      if (jp.day !== room.dayNo || !j || !j.alive || (j.role !== 'jailor' && j.role !== 'kidnapper') || !t || !t.alive) return;
      var T = j.role === 'jailor' ? RT.jailor : RT.kidnapper;
      if (room.lastExecDay === room.dayNo) { note(room, j.id, T.skipped, now); return; }
      if (jailOf(room, t.id) || jailOf(room, j.id)) { note(room, j.id, Texts.fill(RT.kidnapper.taken, { 이름: '[[p:' + t.id + ']]' }), now); return; }
      room.night.jails.push({ by: j.id, target: t.id, kind: j.role });
      crime(room, j.id, 'kidnap');
      note(room, j.id, Texts.fill(T.jailed, { 이름: '[[p:' + t.id + ']]' }), now);
      note(room, t.id, RT.jailedMe, now);
      fx(room, { pid: t.id, fx: 'jailed' }, now);
    });
  }
  // 마피아 승계: 대부가 죽으면 조언자가 대부로(설정), 공격할 마피아가 없으면 한 명이 마피아 일원으로, 대부만 남으면 격하(설정)
  function mafiaSuccession(room, now) {
    var RT = Texts.RESULT, maf = alive(room).filter(isMafia); if (!maf.length) return;
    if (!maf.some(function (q) { return q.role === 'godfather'; })) {
      var cg = maf.filter(function (q) { return q.role === 'consigliere' && ropt(room, 'consigliere', 'succeed'); })[0];
      if (cg) { cg.role = 'godfather'; note(room, cg.id, RT.promoted.godfather, now); }
    }
    if (!maf.some(function (q) { return q.role === 'godfather' || q.role === 'mafioso'; })) {
      var nx = maf.filter(function (q) { return Roles.opt(room.settings.roleOpts, q.role, 'toMafioso') !== false; })[0];
      if (nx) { nx.role = 'mafioso'; note(room, nx.id, RT.promoted.mafioso, now); }
    }
    if (maf.length === 1 && maf[0].role === 'godfather' && ropt(room, 'godfather', 'demote')) { maf[0].role = 'mafioso'; note(room, maf[0].id, RT.godfather.demoted, now); }
  }

  // 시간이 다 됐거나 방장이 "다음"을 눌렀을 때
  function advance(room, now, rng, byHost) {
    switch (room.phase) {
      case 'nick': beginPlay(room, now, rng); break;
      case 'day': if (noVoteToday(room)) toNight(room, now); else toVote(room, now); break;   // 첫날 투표 없음(설정)
      case 'vote': endVote(room, now, rng); break;
      case 'defense':
        setPhase(room, 'judgment', now, dur(room, 'judgment'));
        mark(room, '찬반 투표', now, 'judgment');
        announce(room, tok(byPid(room, room.trial.target)) + '님의 처형 여부를 투표하세요.', now, 'phase');
        break;
      case 'judgment': endJudgment(room, now, rng); break;
      case 'sentence': afterSentence(room, now); break;
      case 'lastwords': toFarewell(room, now); break;
      case 'farewell': doExecute(room, now); break;
      case 'night': resolveNight(room, now, rng); break;
      case 'dawn': if (byHost) publish(room, now, rng); break;
      case 'resolve': afterResolve(room, now, rng); break;
      case 'morning': endMorning(room, now, rng); break;
      case 'execute': afterExecute(room, now); break;
      default: err('phase');
    }
  }

  /* ── 투표 ──────────────────────────────── */
  // 투표 수 보정은 서로 겹쳐 적용된다
  function voteWeight(room, p) {
    var w = 1;
    if (p.role === 'mayor' && p.revealed) w = 1 + ropt(room, 'mayor', 'extraVotes');                      // 정체를 밝힌 시장
    if (groupLynchToday(room) && room.groupLynch.pid === p.id) w += ropt(room, 'marshal', 'extraVotes');   // 집단처형 날 원수
    if (courtToday(room) && room.court.pid === p.id) w = Math.max(w, ropt(room, 'judge', 'votes'));         // 부패한 재판 날 판사
    return w;
  }
  function tally(room) {
    var c = {}, voted = 0;
    alive(room).forEach(function (p) {
      var t = room.votes[p.id]; if (!t) return;
      voted++; c[t] = (c[t] || 0) + voteWeight(room, p);
    });
    return { counts: c, voted: voted };
  }
  // 밤은 그날의 밤: 낮부터 시작하면 1일차 낮 → 1일차 밤 → 2일차 새벽. 밤부터 시작하면 1일차 밤 → 1일차 새벽
  function hasWill(p) { return !!(p.will && String(p.will).trim() && !p.hideWill); }
  function nightNo(room) { return Math.max(1, room.dayNo); }
  function need(room) { return Math.floor(alive(room).filter(function (q) { return !q.away; }).length / 2) + 1; }   // 탈주한 사람은 과반 계산에서 뺀다

  // 팀원에게도 투표할 수 있다(투표 가능 여부로 팀원을 알아내지 못하게). 자기 자신에게는 못 한다.
  function castVote(room, p, target, now, rng) {
    if (room.phase !== 'vote') err('phase');
    if (!p.alive) err('dead');
    if (target === null || target === '') {
      if (room.votes[p.id]) voteLog(room, p, null, now);
      delete room.votes[p.id]; return;
    }
    if (target === 'skip') { if (room.deadlockDay) err('no_skip'); }
    else { var t = byPid(room, target); if (!t || !t.alive) err('target'); if (t === p) err('self_vote'); }   // 자기 자신에게는 투표 못 함
    if (room.votes[p.id] === target) return;
    room.votes[p.id] = target;
    voteLog(room, p, target, now);
    recheckVote(room, now, rng);
  }
  // 공개 투표면 누가 누구에게 투표했는지(취소했는지) 채팅에 알림. 투표는 투표한 사람 색 배경으로
  function voteLog(room, p, target, now) {
    if (isAnonVote(room)) return;
    var who = '[[p:' + p.id + ']]';
    var text = target === null ? who + '님이 투표를 취소했습니다.' : target === 'skip' ? who + '님이 건너뛰기에 투표했습니다.' : who + '님이 [[p:' + target + ']]님에게 투표했습니다.';
    pushCap(room.log, { n: ++room.seq, at: now, day: room.dayNo, phase: room.phase, text: text, kind: target === null ? 'unvote' : target === 'skip' ? 'skipvote' : 'vote', by: p.id }, MAX_LOG);
  }
  function recheckVote(room, now, rng) {
    if (room.phase !== 'vote') return;
    var tl = tally(room), nd = need(room);
    if (room.deadlockDay) {
      var hit = Object.keys(tl.counts).filter(function (k) { return tl.counts[k] >= nd; })[0];
      if (hit) return deadlockExecute(room, hit, now, rng);
      if (tl.voted === alive(room).length) { var top = topOf(tl.counts); if (top) return deadlockExecute(room, top, now, rng); }
      return;
    }
    if (tl.counts.skip >= nd) { announce(room, '건너뛰기가 과반이 되어 오늘 투표를 마칩니다.', now); return toNight(room, now); }
    var up = Object.keys(tl.counts).filter(function (k) { return k !== 'skip' && tl.counts[k] >= nd; })[0];
    if (up && groupLynchToday(room) && room.groupLynch.left > 0) return startGroupExec(room, up, now);
    if (up) startTrial(room, up, now);
  }
  // 원수의 집단처형: 사형대, 최후의 변론, 찬반 없이 바로 사형 확정 (처형 방식은 고르지 않음)
  function startGroupExec(room, pid, now) {
    room.voteRemain = Math.max(0, (room.phaseEndsAt || now) - now);
    announce(room, '집단처형: 과반수 투표로 ' + tok(byPid(room, pid)) + '님이 처형됩니다.', now, 'warn');
    condemn(room, pid, 'group', now, 0);
  }
  function topOf(counts) {
    var best = null, bv = 0, tie = false;
    Object.keys(counts).forEach(function (k) { if (k === 'skip') return; if (counts[k] > bv) { best = k; bv = counts[k]; tie = false; } else if (counts[k] === bv) tie = true; });
    return tie ? null : best;
  }
  function startTrial(room, pid, now) {
    room.voteRemain = Math.max(0, (room.phaseEndsAt || now) - now);
    room.trial = { target: pid, verdicts: {} };
    room.trialsToday = (room.trialsToday || 0) + 1;
    room.votes = {};
    setPhase(room, 'defense', now, dur(room, 'defense'));
    mark(room, '최후의 변론', now, 'defense');
    announce(room, tok(byPid(room, pid)) + '님이 사형대에 올랐습니다. 최후의 변론을 들으세요.', now, 'phase');
  }
  function endVote(room, now, rng) {
    if (room.deadlockDay) {
      var top = topOf(tally(room).counts);
      if (top) return deadlockExecute(room, top, now, rng);
      return tiebreak(room, now, '교착 방지 투표에서도 처형자가 나오지 않았습니다.');
    }
    announce(room, '투표 시간이 끝났습니다.', now);
    toNight(room, now);
  }
  function deadlockExecute(room, pid, now, rng) {
    var p = byPid(room, pid);
    announce(room, '최다 득표자 ' + tok(p) + '님이 바로 처형됩니다.', now, 'warn');
    condemn(room, pid, 'deadlock', now, 0);
  }
  function castVerdict(room, p, v, now) {
    if (room.phase !== 'judgment') err('phase');
    if (!p.alive) err('dead');
    if (room.trial.target === p.id) err('self');
    if (['g', 'i', 'a'].indexOf(v) < 0) err('verdict');
    var before = room.trial.verdicts[p.id];
    room.trial.verdicts[p.id] = v;
    if (before !== v && !isAnonVote(room)) pushCap(room.log, { n: ++room.seq, at: now, day: room.dayNo, phase: room.phase, kind: 'verdict', by: p.id,
      text: tok(p) + (v === 'g' ? '님이 {{유죄}}를 선고합니다.' : v === 'i' ? '님이 {{무죄}}를 선고합니다.' : '님이 기권합니다.') }, MAX_LOG);
  }
  function endJudgment(room, now, rng) {
    var t = byPid(room, room.trial.target), g = 0, i = 0, anon = isAnonVote(room);
    alive(room).forEach(function (p) {
      var v = room.trial.verdicts[p.id]; if (!v) return;
      if (v === 'g') g += voteWeight(room, p); else if (v === 'i') i += voteWeight(room, p);
    });
    var X = Texts.EXEC, v = { 이름: tok(t), 유죄: g, 무죄: i };
    announce(room, '찬반 결과: 유죄 ' + g + ', 무죄 ' + i, now);
    event(room, 'tally', X.tallyTitle, Texts.fill(X.tally, v), now);
    var guilty = Object.keys(room.trial.verdicts).filter(function (k) { return room.trial.verdicts[k] === 'g'; });
    room.trial = null;
    if (g > i) return condemn(room, t.id, 'lynch', now, TALLY_MS, guilty);
    // 무죄: 팝업을 보여 준 뒤 투표로 돌아가거나 밤
    event(room, 'acquit', X.acquitTitle, Texts.fill(X.acquit, v), now + TALLY_MS);
    announce(room, Texts.fill(X.acquit, v), now + TALLY_MS);
    room.acquit = true;
    setPhase(room, 'sentence', now, TALLY_MS + SENTENCE_MS);
  }

  /* ── 처형 (사형대) ─────────────────────────
   * 찬반 결과 팝업 → 사형 확정 팝업(sentence) → 사형수 혼자 처형 방식 고르기(lastwords, 집단처형은 건너뜀)
   * → 모두 함께 마지막 인사(farewell, 사형수도 말함) → 처형 묘사 팝업 → 직업 공개 팝업 → 5초 뒤 밤(execute)
   * 사형수는 처형 묘사 순간에 죽는다. 그 전까지는 산 사람이라 말할 수 있다.
   */
  var TALLY_MS = 1600, SENTENCE_MS = 1600, EXEC_DESC_MS = 4800, REVEAL_MS = 2400, AFTER_EXEC_MS = 5000;
  function condemn(room, pid, cause, now, delay, guilty) {   // cause: lynch 사형대 | deadlock 교착 방지 | group 집단처형
    var t = byPid(room, pid), at = now + (delay || 0), X = Texts.EXEC;
    room.exec = { target: pid, cause: cause, method: null, guilty: guilty || Object.keys(room.votes || {}).filter(function (k) { return room.votes[k] === pid; }) };
    room.votes = {};
    event(room, 'sentence', X.sentenceTitle, Texts.fill(X.sentence, { 이름: tok(t) }), at);
    announce(room, Texts.fill(X.sentence, { 이름: tok(t) }), at, 'death');
    setPhase(room, 'sentence', now, (delay || 0) + SENTENCE_MS);
  }
  function afterSentence(room, now) {
    if (room.acquit) { room.acquit = false; if (room.voteRemain >= 3000) return toVote(room, now, room.voteRemain); return toNight(room, now); }
    if (room.exec.cause === 'group') return toFarewell(room, now);   // 집단처형은 처형 방식을 고르지 않음
    var t = byPid(room, room.exec.target);
    setPhase(room, 'lastwords', now, dur(room, 'lastwords'));
    mark(room, '처형 방식 고르기', now, 'lastwords');
    announce(room, Texts.fill(Texts.EXEC.choose, { 이름: tok(t) }), now, 'phase');
  }
  function chooseMethod(room, p, method) {
    if (room.phase !== 'lastwords' || !room.exec || room.exec.target !== p.id) err('phase');
    if (execMethods(p).indexOf(method) < 0) err('target');
    room.exec.method = method;
  }
  function execMethods(p) { return ['hang'].concat((p.execOwned || []).filter(function (m) { return Texts.EXEC.METHODS[m] && m !== 'hang'; })); }
  function toFarewell(room, now) {
    var t = byPid(room, room.exec.target);
    setPhase(room, 'farewell', now, dur(room, 'farewell'));
    mark(room, '마지막 인사', now, 'lastwords');
    announce(room, Texts.fill(Texts.EXEC.farewell, { 이름: tok(t) }), now, 'phase');
  }
  function doExecute(room, now) {
    var E = room.exec, t = byPid(room, E.target), X = Texts.EXEC;
    var method = E.cause === 'group' ? 'hang' : (E.method || (execMethods(t).indexOf(t.execDefault) >= 0 ? t.execDefault : 'hang'));
    var M = X.METHODS[method], v = { 이름: tok(t) };
    t.execMethod = method;
    var b = t.banner || {}, look = {}; ['hat', 'outfit', 'face'].forEach(function (k) { if (typeof b[k] === 'string') look[k] = b[k]; });
    event(room, 'execdesc', M.name, Texts.fill(M.text, v), now, { method: method, look: look });   // 처형 연출: 방식과 그 사람의 캐릭터 꾸미기
    kill(room, t, E.cause, now);
    announce(room, deathLine(t, true), now, 'death');   // 채팅에는 사인만. 정체와 유언은 팝업과 묘지에서
    var revealAt = now + EXEC_DESC_MS;
    if (t.revealed) { t.revealAt = revealAt; var r = roleOf(t); event(room, 'reveal', Texts.fill(X.revealTitle, v), r.name, revealAt, { role: r.id }); }
    if (E.cause === 'group') room.groupLynch.left--;
    if (checkWin(room, now)) return;
    setPhase(room, 'execute', now, EXEC_DESC_MS + (t.revealed ? REVEAL_MS : 0) + AFTER_EXEC_MS);
  }
  function afterExecute(room, now) {
    var E = room.exec; room.exec = null;
    if (E && E.cause === 'group' && room.groupLynch.left > 0 && room.voteRemain >= 3000) {
      announce(room, '집단처형: 오늘 ' + room.groupLynch.left + '명 더 처형할 수 있습니다.', now, 'warn');
      return toVote(room, now, room.voteRemain);
    }
    toNight(room, now);
  }

  /* ── 죽음 · 공개 ─────────────────────────── */
  var CAUSE_TEXT = { lynch: '투표로 처형', group: '집단처형', deadlock: '교착 방지 투표로 처형', mafia: '마피아에게 살해', suicide: '자살' };
  // 죽음 상태만 바꾸고, 공개할 줄(직업·유언)은 돌려준다. at = 다른 사람에게 죽음이 보이기 시작하는 시각
  function kill(room, p, cause, now, at) {
    if (!p || !p.alive) return [];
    var night = ['night', 'dawn', 'resolve'].indexOf(room.phase) >= 0;
    p.alive = false; p.deathDay = room.dayNo; p.deathNight = night ? nightNo(room) : null; p.deathCause = cause;
    p.deathAt = at == null ? now : at;
    room.deaths++; room.cycleDeaths = (room.cycleDeaths || 0) + 1;
    if (isCult(p) && room.cult) room.cult.dead++;   // 이교 세력이 두 명 죽을 때마다 개종 한도 +1
    var byVote = cause === 'lynch' || cause === 'deadlock' || cause === 'group';
    if (!byVote) room.players.forEach(function (q) {   // 처형자의 목표가 투표가 아닌 이유로 죽으면 어릿광대로(설정)
      if (q.alive && q.role === 'executioner' && q.execTarget === p.id && !q.won && ropt(room, 'executioner', 'toJester')) {
        if (at != null && at > now) (room.pendingJester = room.pendingJester || []).push(q.id);   // 밤 죽음: 아침 공개 때
        else { q.role = 'jester'; note(room, q.id, Texts.RESULT.executioner.toJester, now); }
      } else if (q.alive && q.role === 'executioner' && q.execTarget === p.id && !q.won) {   // 어릿광대가 되지 않는 설정: 실패한 처형자는 다음 밤 자살
        q.suicideNight = (room.nights || 0) + 1; note(room, q.id, Texts.RESULT.executioner.failed, now);
      }
    });
    if (byVote && p.role === 'jester' && ropt(room, 'jester', 'curse')) {   // 처형된 어릿광대: 다음 밤 유죄 투표자 중 한 명에게 저주
      var gv = room.exec && room.exec.target === p.id ? room.exec.guilty.slice() : Object.keys(room.votes || {}).filter(function (k) { return room.votes[k] === p.id; });
      gv = gv.filter(function (k) { return k !== p.id; });
      if (gv.length) { room.jesterCurse = { by: p.id, voters: gv }; announce(room, Texts.RESULT.jester.curse, now, 'warn'); }
    }
    if (byVote) {   // 투표로 죽음: 광대·처형자 승리 조건
      room.lastExecDay = room.dayNo;   // 이날 밤에는 간수가 가두지 못함
      if (p.role === 'marshal' && groupLynchToday(room)) room.players.forEach(function (q) { if (q.alive && q.role === 'judge') feat(room, q.id, 'reverse'); });   // 역전 재판: 집단처형을 선포한 원수가 처형됨
      if (p.role === 'jester') p.won = true;
      room.players.forEach(function (q) { if (q.role === 'executioner' && q.execTarget === p.id) q.won = true; });
    }
    var r = roleOf(p), lines = [];
    if (room.settings.revealRoleOnDeath && !p.hideRole) { p.revealed = true; lines.push({ text: tok(p) + '님의 정체는 ' + r.name + josa(r.name, '이었', '였') + '습니다.', kind: 'reveal' }); }
    if (hasWill(p)) lines.push({ text: tok(p) + '님의 유언: ' + p.will, kind: 'will' });
    return lines;
  }
  function killNow(room, p, cause, now) { kill(room, p, cause, now); announce(room, deathLine(p), now, 'death'); }
  // 모두에게 보이는 큰 사건(부패한 재판, 집단처형, 역전 재판) — 화면에서 팝업으로
  function event(room, kind, title, text, now, extra) { var e = { n: ++room.seq, at: now, kind: kind, title: title, text: text }; for (var k in (extra || {})) e[k] = extra[k]; pushCap(room.events || (room.events = []), e, 30); }
  function fx(room, f, at) { pushCap(room.fx || (room.fx = []), { n: ++room.seq, at: at, pid: f.pid, fx: f.fx, style: f.style || null, ms: fxMs(f) }, 80); }
  // 효과 길이(ms). 화면도 이 값으로 끄므로 겹치지 않는다
  var FX_MS = { attacked: 1600, survived: 1700, dead: 2600, silenced: 2400, def: 1800 };
  function fxMs(f) { return f.ms || FX_MS[f.fx] || FX_MS.def; }
  var FX_AFTER = 500;     // 묘사 먼저일 때 효과는 0.5초 뒤
  var READ_MS = 1200;     // 효과 뒤에 묘사가 나올 때 읽을 시간

  /* ── 밤 ───────────────────────────────── */
  // 처리 순서: 감금·납치 → 마녀 조종 → 경계, 방탄조끼 → 기생·매춘부 차단 → 버스 기사 → 잠입자 → 방문 기록
  //   → 조작, 협박, 청소, 현혹, 휘발유, 장난 → 공격(감옥 처형, 저주, 감전, 경계, 마피아, 변장자, 자경대원, 연쇄 살인마, 대량 학살자, 방화)
  //     공격마다 경호원 → 방어 등급 → 의사(요술사) 순으로 막음 → 개종, 영입, 회계, 기억 → 조사 결과 → 변장자 신분 바꾸기
  function isMason(p) { return !!p && (p.role === 'mason' || p.role === 'masonLeader'); }
  function jails(room) { return (room.night && room.night.jails) || []; }
  function jailOf(room, id) { return jails(room).filter(function (j) { return j.target === id; })[0] || null; }      // 이 사람을 가둔 감옥
  function myJail(room, id) { return jails(room).filter(function (j) { return j.by === id || j.target === id; })[0] || null; }
  // 횟수 설정: 0 이면 무제한
  function usesLeft(room, p, k, role) { var max = ropt(room, role || p.role, k); return max === 0 ? 99 : max - ((p.uses || {})[k] || 0); }
  function useOne(p, k) { p.uses = p.uses || {}; p.uses[k] = (p.uses[k] || 0) + 1; }
  function rested(room, p, key, cd) { return !(p[key] && nightNo(room) - p[key] <= cd); }   // 쉬는 밤이 끝났는지
  // 지금 밤에 쓸 수 있는 능력: { kind, on, two, label, alt, selfLabel }. on: other 다른 사람 | self 나 | any 아무나 | dead 죽은 사람 | jailed 갇힌 사람
  function cultLeft(room) { var c = room.cult; return c ? c.cap + Math.floor(c.dead / 2) - c.used : 99; }   // 이교도가 더 개종할 수 있는 수
  function nightSpec(room, p) {
    if (room.phase !== 'night' || !room.night || !p || !p.alive || !p.role) return null;
    if (jailOf(room, p.id)) return null;
    var A = Texts.ABILITY[p.role], N = A && A.night;
    if (!N) return null;
    var r = p.role, sp = { kind: r, on: N.on, two: !!N.two, label: N.label };
    switch (r) {
      case 'godfather': case 'mafioso':
        sp.kind = 'mafiaKill';
        if (r === 'godfather' && ropt(room, r, 'recruit') && usesLeft(room, p, 'recruits') > 0) sp.alt = { kind: 'recruit', label: A.recruit.label, on: 'other' };
        return sp;
      case 'vigilante': if (usesLeft(room, p, 'shots') <= 0 || (nightNo(room) === 1 && !ropt(room, 'vigilante', 'firstNight'))) return null; break;   // 첫날 밤에는 총이 없음(기본)
      case 'veteran': if (usesLeft(room, p, 'alerts') <= 0) return null; break;
      case 'citizen': if (!ropt(room, r, 'vest') || (p.uses || {}).vest) return null; break;
      case 'masonLeader': if (usesLeft(room, p, 'recruits') <= 0) return null; break;
      case 'jailor': case 'kidnapper':
        var J = jails(room).filter(function (j) { return j.by === p.id; })[0];
        if (!J || usesLeft(room, p, 'executions') <= 0 || (nightNo(room) === 1 && !ropt(room, r, 'firstNight'))) return null; break;   // 첫날 밤에는 처형 불가(기본)
      case 'lookout': case 'busDriver': if (ropt(room, r, 'self')) sp.on = 'any'; break;
      case 'janitor': case 'beguiler': case 'auditor': if (usesLeft(room, p, 'uses') <= 0) return null; break;
      case 'disguiser': if ((p.uses || {}).disguise) return null; break;   // 변장은 한 판에 한 번
      case 'agent': if (!rested(room, p, 'lastAgent', ropt(room, 'agent', 'cooldown'))) return null; break;
      case 'survivor': if (usesLeft(room, p, 'vests') <= 0) return null; break;
      case 'amnesiac': if ((p.uses || {}).remember) return null; break;
      case 'witch': if (ropt(room, r, 'self')) sp.on = 'any';
        if (ropt(room, 'witch', 'curse') && nightNo(room) >= 5 && !(p.uses || {}).curse) sp.alt = { kind: 'curse', label: A.curse.label, on: 'other' };   // 다섯 번째 밤부터 한 번: 저주
        break;
      case 'cultist': sp.kind = 'convert'; if (!rested(room, room, 'cultLast', ropt(room, 'cultist', 'cooldown')) || cultLeft(room) <= 0) return null; break;
      case 'witchDoctor': if (usesLeft(room, p, 'saves') <= 0 || (p.wdRest && p.wdRest >= nightNo(room))) return null; break;
      case 'arsonist': sp.on = 'any'; sp.selfLabel = N.self.label; break;
      case 'massMurderer': if (!rested(room, p, 'lastMM', ropt(room, r, 'cooldown'))) return null; if (ropt(room, r, 'self')) sp.on = 'any'; break;
      case 'electro': sp.optionalSecond = true; break;
      case 'doctor': if (ropt(room, 'doctor', 'selfHeal')) { sp.on = 'any'; sp.selfLabel = '자신 치료'; } break;
      case 'sheriff': case 'investigator': case 'coroner': case 'detective': case 'escort': case 'bodyguard':
      case 'consort': case 'consigliere': case 'blackmailer': case 'framer': case 'jester': case 'nymph': case 'serialKiller': break;
      default: return null;   // 능력이 없는 직업
    }
    return sp;
  }
  function nightAct(room, p, targets, now, alt) {
    if (room.phase !== 'night') err('phase');
    if (!p.alive) err('dead');
    if (jailOf(room, p.id)) err('jailed');
    var sp = nightSpec(room, p); if (!sp) err('no_ability');
    if (alt) { if (!sp.alt || sp.alt.kind !== alt) err('no_ability'); sp = { kind: sp.alt.kind, on: sp.alt.on, two: false, label: sp.alt.label }; }
    targets = (targets || []).filter(Boolean).slice(0, sp.two ? 2 : 1);
    if (!targets.length) {
      if (room.night.actions[p.id]) note(room, p.id, Texts.ABILITY_CANCEL, now);
      delete room.night.actions[p.id]; return;
    }
    if (targets.length === 2 && targets[0] === targets[1]) err('target');
    var J = jails(room).filter(function (j) { return j.by === p.id; })[0];
    targets.forEach(function (id, i) {
      var t = byPid(room, id); if (!t) err('target');
      if (sp.on === 'dead') { if (seenAlive(t, now)) err('target'); }
      else if (!t.alive) err('target');
      if (sp.on === 'self' && t !== p) err('target');
      if (sp.on === 'other' && t === p) err('target');
      if (sp.on === 'jailed' && (!J || t.id !== J.target)) err('target');
      if (p.role === 'witch' && i === 0 && t === p) err('target');   // 마녀: 첫 번째(꼭두각시)는 남
      if (isMafia(p) && sp.on === 'other' && isMafia(t) && !(p.role === 'beguiler' && ropt(room, 'beguiler', 'hideBehindMafia'))) err('target');
      if ((sp.kind === 'convert' || sp.kind === 'witchDoctor') && isCult(t)) err('target');
      if (sp.kind === 'masonLeader' && isMason(t)) err('target');
      if (sp.kind === 'nymph' && p.lastNymph && p.lastNymph.t === t.id && p.lastNymph.n === nightNo(room) - 1 && !ropt(room, 'nymph', 'repeat')) err('repeat');
    });
    room.night.actions[p.id] = { kind: sp.kind, targets: targets, at: now };
    note(room, p.id, pickText(room, p, targets, sp), now);
  }
  // 대상을 고른 뒤 나만 보는 문구. [[p:아이디]] 는 화면에서 그 사람 색 이름으로 바뀐다
  function pickText(room, p, ids, sp) {
    var A = Texts.ABILITY[p.role] || Texts.ABILITY.mafioso, a = (sp && sp.kind === 'recruit') ? A.recruit : (sp && sp.kind === 'curse') ? A.curse : (A.night || A.day);
    if (p.role === 'arsonist' && ids[0] === p.id) a = A.night.self;
    var t = (sp && sp.two && ids.length === 1 && a.text1) ? a.text1 : a.text;
    return t.replace(/\{이름1?\}/g, '[[p:' + ids[0] + ']]').replace(/\{이름2\}/g, '[[p:' + (ids[1] || '') + ']]');
  }
  // 지금 이 사람이 참가자 줄에서 쓸 수 있는 버튼
  function actButton(room, p) {
    if (!p || !p.alive) return null;
    var da0 = dayAbilityInfo(room, p), dayBtn = da0 && da0.ok ? { ability: da0.kind, label: (Texts.ABILITY[p.role].day || {}).label || da0.label, on: da0.on || 'self' } : null;
    if (room.phase === 'vote') return { kind: 'vote', label: Texts.VOTE_LABEL, on: 'other', day: dayBtn };
    if (room.phase === 'night') { var sp = nightSpec(room, p); return sp ? { kind: 'night', label: sp.label, on: sp.on, two: sp.two, alt: sp.alt || null, selfLabel: sp.selfLabel || null } : null; }
    var da = dayAbilityInfo(room, p);
    if (da && da.ok) return { kind: 'day', ability: da.kind, label: (Texts.ABILITY[p.role].day || {}).label || da.label, on: da.on || 'self' };
    return null;
  }
  // 여럿이 고르는 공격·개종: 가장 많이 고른 대상(같으면 무작위). 실행은 그 대상을 고른 사람 중 무작위 한 명
  function groupPick(room, members, kind, rng) {
    var c = {}, by = {};
    members.forEach(function (q) { var a = room.night.actions[q.id]; if (a && a.kind === kind) { var t = a.targets[0]; c[t] = (c[t] || 0) + 1; (by[t] = by[t] || []).push(q.id); } });
    var keys = Object.keys(c); if (!keys.length) return null;
    var max = Math.max.apply(null, keys.map(function (k) { return c[k]; }));
    var t = pick(keys.filter(function (k) { return c[k] === max; }), rng);
    return { target: t, voters: by[t] };
  }
  // 보안관이 알아낸 것: 'mafia' 마피아 세력, 'cult' 이교 집단, 중립 살인직이면 그 직업 id, 못 찾으면 null (조작당하면 마피아로)
  function sheriffFind(room, t) {
    if (t.framed) return 'mafia';
    if (detectImmune(room, t)) return null;
    var r = roleOf(t);
    if (r.faction === 'mafia') return ropt(room, 'sheriff', 'findMafia') ? 'mafia' : null;
    if (r.cult) return ropt(room, 'sheriff', 'findCult') ? 'cult' : null;
    var k = { serialKiller: 'findSK', arsonist: 'findArson', massMurderer: 'findMM', electro: 'findElectro' }[t.role];
    return k && ropt(room, 'sheriff', k) ? t.role : null;
  }
  function detectImmune(room, q) {
    return ['godfather', 'framer', 'serialKiller', 'massMurderer', 'witchDoctor'].indexOf(q.role) >= 0 && !!ropt(room, q.role, 'detectImmune');
  }
  function healable(room, q) {
    if (q.role === 'marshal') return false;
    if (q.role === 'mayor' && q.revealed && !ropt(room, 'mayor', 'healable')) return false;
    return true;
  }
  // 특수 업적: 판이 끝날 때 계정 정산에서 업적으로 바뀐다
  function feat(room, pid, id) { if (!pid) return; room.feats = room.feats || {}; var L = room.feats[pid] = room.feats[pid] || []; if (L.indexOf(id) < 0) L.push(id); }
  function featCount(room, pid, id) { room.featN = room.featN || {}; var k = pid + ':' + id; return (room.featN[k] = (room.featN[k] || 0) + 1); }
  function crime(room, pid, c) { var q = byPid(room, pid); if (!q) return; q.crimes = q.crimes || []; if (q.crimes.indexOf(c) < 0) q.crimes.push(c); }
  // 대부의 영입: 시민 직업이면 마피아로 (시민 → 마피아 일원, 기생 → 매춘부, 그 밖의 시민 직업 → 마피아 일원)
  function recruitInto(room, t) {
    if (roleOf(t).faction !== 'town' || isMason(t)) return null;
    if (t.role === 'citizen') return ropt(room, 'citizen', 'recruitToMafioso') ? 'mafioso' : null;
    if (t.role === 'escort') return ropt(room, 'escort', 'recruitToConsort') ? 'consort' : 'mafioso';
    return 'mafioso';
  }
  // 이교 집단 개종: 비밀조합을 뺀 시민과 중립(살인 직업, 이교 제외). 의사·마녀는 설정에 따라 요술사로
  function convertInto(room, t, ignoreImmune) {
    var r = roleOf(t);
    if (isMason(t) || isCult(t) || r.faction === 'mafia' || r.faction === 'nk') return null;
    if (!ignoreImmune && defenseOf(room, t) > 0 && !ropt(room, 'cultist', 'convertImmune')) return null;
    var hasWD = alive(room).some(function (q) { return q.role === 'witchDoctor'; });
    if (!hasWD && ((t.role === 'doctor' && ropt(room, 'doctor', 'toWitchDoctor')) || (t.role === 'witch' && ropt(room, 'witch', 'toWitchDoctor')))) return 'witchDoctor';
    return 'cultist';
  }
  var VISITS = { visit: 1, mafiaKill: 1, recruit: 1, sheriff: 1, investigator: 1, detective: 1, lookout: 1, doctor: 1, escort: 1, bodyguard: 1, vigilante: 1, masonLeader: 1, busDriver: 1,
    consort: 1, consigliere: 1, blackmailer: 1, agent: 1, framer: 1, janitor: 1, beguiler: 1, disguiser: 1,
    witch: 1, jester: 1, auditor: 1, nymph: 1, convert: 1, witchDoctor: 1, arsonist: 1, serialKiller: 1, massMurderer: 1, electro: 1 };
  var BLOCKERS = { escort: 1, consort: 1 };
  // 범죄 기록 (한국판 범죄목록 표): 찾아가면 무단침입이 붙는 능력
  var TRESPASS = { detective: 1, investigator: 1, lookout: 1, consigliere: 1, agent: 1, framer: 1, janitor: 1, beguiler: 1,
    mafiaKill: 1, vigilante: 1, serialKiller: 1, massMurderer: 1, electro: 1, arsonist: 1 };   // 변장자는 무단침입 없이 살인, 신분도용
  var CRIME_ORDER = ['trespass', 'kidnap', 'corruption', 'identity', 'soliciting', 'murder', 'disturbing', 'conspiracy', 'destruction', 'arson'];
  // 밤이 끝나는 순간 = 판정. 결과는 "단계(step)" 목록으로 모아 두고, 능력 적용 시간에 하나씩 공개한다.
  // step: { lines: [{text, kind}] 모두에게, fx: [{pid, fx}] 본인에게만, notes: [{pid, text}] 능력을 쓴 사람에게만(조사 결과 등) }
  function resolveNight(room, now, rng) {
    var steps = [], N = room.night, RT = Texts.RESULT, results = [], nightDeaths = [];
    function res(pid, text) { results.push({ pid: pid, text: text }); }
    function P(id) { return '[[p:' + id + ']]'; }
    function F(t, v) { return Texts.fill(t, v); }
    function names(ids) { return ids.map(P).join(', '); }
    var jailedIds = {}; jails(room).forEach(function (j) { jailedIds[j.target] = j; });
    // 0. 마녀: 꼭두각시가 될 사람의 능력을 두 번째 대상에게 쓰게 한다 (단계가 밤일 때 능력을 알아낸다)
    var fxCtl = [];
    Object.keys(N.actions).forEach(function (id) {
      var a = N.actions[id], w = byPid(room, id); if (a.kind !== 'witch' || !w.alive || jailedIds[id] || a.targets.length < 2) return;
      var A = byPid(room, a.targets[0]), B = a.targets[1];
      if (!A || !A.alive || jailedIds[A.id]) return;
      if (A.role === 'amnesiac') { res(id, F(RT.witch.fail, { 이름1: P(A.id) })); return; }   // 기억상실자는 조종되지 않음
      if (A.role === 'busDriver') {   // 조종당한 버스기사: 그날 밤 능력이 아예 무효 (원작)
        delete N.actions[A.id]; res(id, F(RT.witch.bus, { 이름1: P(A.id) })); res(A.id, RT.witch.busVictim); a.targets = [A.id]; return;
      }
      if (A.role === 'veteran' && usesLeft(room, A, 'alerts') > 0) {   // 경계가 남은 퇴역군인: 경계를 서게 되고, 찾아간 마녀는 경계에 걸린다
        N.actions[A.id] = { kind: 'veteran', targets: [A.id], at: (N.actions[A.id] || a).at };
        res(id, F(RT.witch.done, { 이름1: P(A.id), 이름2: P(A.id) })); a.targets = [A.id];
        if (ropt(room, 'witch', 'victimKnows')) fxCtl.push({ pid: A.id, fx: 'controlled' });
        return;
      }
      var sp = nightSpec(room, A);
      if (!sp || sp.two || ['other', 'any'].indexOf(sp.on) < 0 || (sp.on === 'other' && B === A.id)) {   // 쓸 능력이 없으면 대상 집을 방문만
        N.actions[A.id] = { kind: 'visit', targets: [B], at: (N.actions[A.id] || a).at };
        res(id, F(RT.witch.done, { 이름1: P(A.id), 이름2: P(B) })); a.targets = [A.id];
        if (ropt(room, 'witch', 'victimKnows')) fxCtl.push({ pid: A.id, fx: 'controlled' });
        return;
      }
      if (sp.on === 'other' && B === A.id) { res(id, F(RT.witch.fail, { 이름1: P(A.id) })); return; }
      N.actions[A.id] = { kind: sp.kind, targets: [B], at: (N.actions[A.id] || a).at };
      res(id, F(RT.witch.done, { 이름1: P(A.id), 이름2: P(B) }));
      if (ropt(room, 'witch', 'victimKnows')) fxCtl.push({ pid: A.id, fx: 'controlled' });
      a.targets = [A.id];
    });
    room.phase = 'dawn';   // 판정 시작: 유언 잠금
    if (fxCtl.length) steps.push({ fx: fxCtl });
    var acts = {};
    Object.keys(N.actions).forEach(function (id) {
      var q = byPid(room, id), a = N.actions[id];
      if (q && q.alive && !jailedIds[id] && a.kind !== 'mafiaKill' && a.kind !== 'convert') acts[id] = { kind: a.kind, targets: a.targets.slice(), by: id };
    });
    var killersAll = alive(room).filter(function (q) { return q.role === 'godfather' || q.role === 'mafioso'; });
    var mPick = groupPick(room, killersAll, 'mafiaKill', rng), mTarget = mPick && mPick.target;
    var gfA = killersAll.filter(function (q) { return q.role === 'godfather' && !jailedIds[q.id] && N.actions[q.id] && N.actions[q.id].kind === 'mafiaKill'; })[0];
    if (gfA) {   // 대부가 고른 대상이 곧 마피아의 대상. 실행은 마피아 일원이 있으면 그중 한 명이 (원작)
      mTarget = N.actions[gfA.id].targets[0];
      var mfs = killersAll.filter(function (q) { return q.role === 'mafioso'; }).map(function (q) { return q.id; });
      mPick = { target: mTarget, voters: mfs.length ? mfs : [gfA.id] };
    }
    var cPick = groupPick(room, alive(room).filter(function (q) { return q.role === 'cultist'; }), 'convert', rng), cTarget = cPick && cPick.target;
    // 1. 퇴역군인 경계, 방탄조끼 (막을 수 없음, 방문 아님)
    var alert = {}, vest = {};
    Object.keys(acts).forEach(function (id) {
      var a = acts[id], q = byPid(room, id);
      if (a.kind === 'veteran') { alert[id] = true; useOne(q, 'alerts'); crime(room, id, 'destruction'); delete acts[id]; }
      else if (a.kind === 'citizen') { vest[id] = true; useOne(q, 'vest'); res(id, RT.citizen.vestUsed); delete acts[id]; }
      else if (a.kind === 'survivor') { vest[id] = true; useOne(q, 'vests'); res(id, RT.survivor.vestUsed); delete acts[id]; }
    });
    // 갇힌 사람: 자기 능력은 못 쓰고(위에서 뺌) 일반 공격으로는 죽지 않는다(공격 단계). 조사, 치료, 감시 같은 다른 사람의 능력은 그대로 적용
    if (cTarget && jailedIds[cTarget]) cTarget = null;   // 감옥 안에서는 개종되지 않음
    // 2. 능력 차단(기생, 매춘부)과 3. 버스 기사 (원작 방식)
    //    버스의 첫 번째 대상 집은 버스가 먼저 차지한다: 그 집을 노린 차단은 버스가 바꾼 뒤의 사람에게 간다.
    //    그 밖의 집(버스의 두 번째 대상, 버스기사 자신 등)을 노린 차단은 버스보다 먼저: 버스기사가 막히면 버스는 서지 않는다.
    var blocked = {}, blockedBy = {}, fxBlock = [], pairs = [], fxBus = [];
    function unblockable(q) {
      return (q.role === 'escort' && ropt(room, 'escort', 'unblockable')) || (q.role === 'consort' && ropt(room, 'consort', 'unblockable')) ||
        (q.role === 'godfather' && ropt(room, 'godfather', 'unblockable')) || q.role === 'jailor' || q.role === 'kidnapper' || !!alert[q.id] ||
        (q.role === 'amnesiac' && acts[q.id] && acts[q.id].kind === 'amnesiac');   // 기억을 되찾는 밤의 기억상실자
    }
    function moved(x) { pairs.forEach(function (pr) { if (x === pr[0]) x = pr[1]; else if (x === pr[1]) x = pr[0]; }); return x; }
    var seatOf = function (x) { var q = byPid(room, x); return q ? q.seat : 99; };
    var busIds = Object.keys(acts).filter(function (id) { return acts[id].kind === 'busDriver' && acts[id].targets.length >= 2; }).sort(function (x, y) { return N.actions[x].at - N.actions[y].at; });
    var busFirst = {}; busIds.forEach(function (id) { busFirst[acts[id].targets[0]] = true; });
    var blockIds = Object.keys(acts).filter(function (id) { return BLOCKERS[acts[id].kind]; }).sort(function (x, y) { return seatOf(acts[x].targets[0]) - seatOf(acts[y].targets[0]) || N.actions[x].at - N.actions[y].at; });
    function applyBlock(id, viaBus) {
      if (blocked[id] || !acts[id]) return;
      var a = acts[id];
      if (viaBus) { a.targets = [moved(a.targets[0])]; a.bussed = true; }
      var t = byPid(room, a.targets[0]);
      if (!t) return;
      (blockedBy[t.id] = blockedBy[t.id] || []).push(id);
      if (unblockable(t)) return;
      crime(room, id, 'soliciting'); if (roleOf(t).faction === 'town') crime(room, id, 'disturbing');   // 호객행위, 시민을 막았으면 치안을 어지럽힘
      if (!blocked[t.id]) { blocked[t.id] = true; fxBlock.push({ pid: t.id, fx: 'blocked' }); }
    }
    blockIds.forEach(function (id) { if (!busFirst[acts[id].targets[0]]) applyBlock(id, false); });
    busIds.forEach(function (id) {
      if (blocked[id] || !acts[id]) return;
      var tg = acts[id].targets; pairs.push([tg[0], tg[1]]);
      fxBus.push(tg.filter(function (x, i) { return tg.indexOf(x) === i; }).map(function (x) { return { pid: x, fx: 'transported' }; }));   // 버스마다 따로 연출과 알림 (여러 번 타면 그때마다)
    });
    blockIds.forEach(function (id) { if (busFirst[acts[id].targets[0]] && !acts[id].bussed) applyBlock(id, true); });
    Object.keys(blocked).forEach(function (id) { if (acts[id]) delete acts[id]; });
    if (fxBlock.length) steps.push({ fx: fxBlock });
    // 여럿이 고른 공격·개종의 실행자: 그 대상을 고른 사람 중 무작위 (갇히거나 막히면 다른 사람)
    function executor(voters, pool, allow) {
      var ok = function (id) { var q = byPid(room, id); return q.alive && !jailedIds[id] && !blocked[id] && allow(q); };
      var c = voters.filter(ok); if (!c.length) c = pool.map(function (q) { return q.id; }).filter(ok);
      return c.length ? byPid(room, pick(c, rng)) : null;
    }
    var killer = null;
    if (mTarget) {
      var gfOk = function (q) { return q.role !== 'godfather' || ropt(room, 'godfather', 'killAlone') || !alive(room).some(function (x) { return x.role === 'mafioso'; }); };
      killer = executor(mPick.voters, killersAll, gfOk);
      if (killer) acts[killer.id] = { kind: 'mafiaKill', targets: [mTarget], by: killer.id };
    }
    var converter = null;
    if (cTarget) {
      converter = executor(cPick.voters, alive(room).filter(function (q) { return q.role === 'cultist'; }), function () { return true; });
      if (converter) acts[converter.id] = { kind: 'convert', targets: [cTarget], by: converter.id };
    }
    // 버스: 남은 능력의 대상을 바꾼 자리로 (막기는 위에서 이미 바꿈). 누가 버스 때문에 대상이 바뀌었는지 기록 (버스기사 살인 범죄)
    var busOf = {};
    Object.keys(acts).forEach(function (id) {
      var a = acts[id]; if (a.kind === 'busDriver' || a.bussed || !VISITS[a.kind] || (a.kind === 'arsonist' && a.targets[0] === id)) return;
      var nt = a.targets.map(function (x0) {   // 자리를 마지막으로 바꾼 버스가 그 결과의 책임자
        var x = x0, by = null; pairs.forEach(function (pr) { if (x === pr[0]) { x = pr[1]; by = pr; } else if (x === pr[1]) { x = pr[0]; by = pr; } });
        if (x !== x0 && by) busOf[id] = busDriverOf(by);
        return x;
      });
      a.targets = nt;
    });
    function busDriverOf(pr) { var d = null; Object.keys(acts).forEach(function (x) { var b = acts[x]; if (b.kind === 'busDriver' && b.targets[0] === pr[0] && b.targets[1] === pr[1]) d = x; }); return d; }
    fxBus.forEach(function (f) { steps.push({ fx: f }); });
    // 잠입자: 자신을 찾아오는 사람을 숨은 대상에게 보낸다
    var hideOf = {};
    Object.keys(acts).forEach(function (id) {
      var a = acts[id]; if (a.kind !== 'beguiler') return;
      var b = byPid(room, id), hide = a.targets[0]; useOne(b, 'uses'); hideOf[hide] = id;
      if (ropt(room, 'beguiler', 'targetKnows')) res(hide, RT.beguiler.known);
      Object.keys(acts).forEach(function (x) { var o = acts[x]; if (x !== id && VISITS[o.kind]) o.targets = o.targets.map(function (t) { return t === id ? hide : t; }); });
    });
    // 4. 방문 기록 (조사·감시·검시에 쓰임). 밤에 남의 집에 가면 무단침입
    var visits = {}, visitOf = {}, visitKind = {};
    Object.keys(acts).forEach(function (id) {
      var a = acts[id]; if (!VISITS[a.kind]) return;
      visitKind[id] = a.kind;
      a.targets.forEach(function (t) {
        if (t === id) return;
        (visits[t] = visits[t] || []).push(id); (visitOf[id] = visitOf[id] || []).push(t);
        if (TRESPASS[a.kind]) crime(room, id, 'trespass');
      });
    });
    // 조작, 협박, 청소, 현혹, 장난, 휘발유, 대전
    var cleanBy = {}, charged = {};
    room.players.forEach(function (q) { if (q.charged) charged[q.id] = true; });   // 지난 밤까지 대전된 사람
    Object.keys(acts).forEach(function (id) {
      var a = acts[id], t = byPid(room, a.targets[0]), me = byPid(room, id); if (!t) return;
      if (a.kind === 'framer') {   // 조작: 보안관에게 수상, 탐정에게 무작위 범죄 하나 (지워지지 않음)
        t.framed = true; var fc = CRIME_ORDER.filter(function (c) { return (t.crimes || []).indexOf(c) < 0; });
        if (fc.length) crime(room, t.id, pick(fc, rng));
      }
      else if (a.kind === 'blackmailer') { t.silencedDay = room.dayNo + 1; steps.push({ fx: [{ pid: t.id, fx: 'silenced' }] }); }
      else if (a.kind === 'janitor') { cleanBy[t.id] = id; useOne(me, 'uses'); }
      else if (a.kind === 'nymph') { crime(room, id, 'disturbing'); t.silencedDay = room.dayNo + 1; room.nymph = { by: id, target: t.id, day: room.dayNo + 1 }; me.lastNymph = { t: t.id, n: nightNo(room) }; res(id, F(RT.nymph.done, { 이름: P(t.id) })); res(t.id, RT.nymph.me); }
      else if (a.kind === 'jester') steps.push({ fx: [{ pid: t.id, fx: 'pranked' }] });
      else if (a.kind === 'arsonist' && t.id !== id) { t.doused = true; res(id, F(RT.arsonist.doused, { 이름: P(t.id) })); if (ropt(room, 'arsonist', 'victimKnows')) steps.push({ fx: [{ pid: t.id, fx: 'doused' }] }); }
    });
    // 막힌 방화범은 막은 사람에게 휘발유(설정), 막힌 감전마는 막은 사람을 대전(설정)
    room.players.forEach(function (q) {
      if (!blocked[q.id] || !q.alive) return;
      if (q.role === 'arsonist' && ropt(room, 'arsonist', 'douseBlockers')) (blockedBy[q.id] || []).forEach(function (b) { byPid(room, b).doused = true; });
      if (q.role === 'electro' && ropt(room, 'electro', 'chargeBlockers')) (blockedBy[q.id] || []).forEach(function (b) { byPid(room, b).charged = true; });
    });
    // 5. 공격
    var attacks = [];
    alive(room).forEach(function (q) { if (q.guilt) { q.guilt = false; attacks.push({ target: q.id, by: 'vigiSuicide', from: q.id, power: 9 }); } });
    if (room.jesterCurse) {   // 처형된 어릿광대의 저주: 유죄에 투표한 사람 중 한 명
      var cv = room.jesterCurse.voters.map(function (id) { return byPid(room, id); }).filter(function (q) { return q && q.alive; });
      if (cv.length) attacks.push({ target: pick(cv, rng).id, by: 'jester', from: room.jesterCurse.by, power: 9, healable: true });   // 방어로는 못 막지만 의사가 살릴 수 있음 (원작)
      room.jesterCurse = null;
    }
    Object.keys(acts).forEach(function (id) {
      var a = acts[id], q = byPid(room, id);
      if (a.kind === 'jailor' || a.kind === 'kidnapper') { useOne(q, 'executions'); attacks.push({ target: a.targets[0], by: a.kind === 'jailor' ? 'jail' : 'kidnap', from: id, power: 9 }); }
    });
    // 감전마: 이미 대전된 사람을 다시 찾아가면 즉사, 대전된 사람끼리 방문하면 둘 다 죽음 (모든 보호 무시)
    var zap = {};
    Object.keys(acts).forEach(function (id) {
      var a = acts[id]; if (a.kind !== 'electro') return;
      a.targets.forEach(function (t) {
        if (charged[t]) { zap[t] = id; res(id, F(RT.electro.zapped, { 이름: P(t) })); }
        else { byPid(room, t).charged = true; res(id, F(RT.electro.charged, { 이름: P(t) })); }
      });
    });
    Object.keys(visitOf).forEach(function (v) { visitOf[v].forEach(function (t) { if (charged[v] && charged[t]) { zap[v] = zap[v] || 'chain'; zap[t] = zap[t] || 'chain'; } }); });
    Object.keys(zap).forEach(function (t) { attacks.push({ target: t, by: 'electro', from: zap[t] === 'chain' ? null : zap[t], power: 9 }); });
    Object.keys(alert).forEach(function (v) {
      (visits[v] || []).forEach(function (x) {   // 감시자(집 밖에서 잠복), 관리인, 기억상실자는 경계에 걸리지 않음 (원작)
        if (['lookout', 'janitor', 'amnesiac'].indexOf(visitKind[x]) >= 0) return;
        attacks.push({ target: x, by: 'veteran', from: v, power: ropt(room, 'veteran', 'ignoreImmune') ? 2 : 1 });   // 기본 공격, '강력한 공격' 설정이면 강력
      });
    });
    if (killer) attacks.push({ target: acts[killer.id].targets[0], by: 'mafia', from: killer.id, power: 1 });
    Object.keys(acts).forEach(function (id) {
      var a = acts[id], q = byPid(room, id);
      if (a.kind === 'disguiser') attacks.push({ target: a.targets[0], by: 'disguiser', from: id, power: 1 });
      if (a.kind === 'vigilante') { useOne(q, 'shots'); attacks.push({ target: a.targets[0], by: 'vigilante', from: id, power: 1 }); }
      if (a.kind === 'serialKiller') { attacks.push({ target: a.targets[0], by: 'serialKiller', from: id, power: q.skRested && ropt(room, 'serialKiller', 'chargeUp') ? 2 : 1 }); q.skRested = false; }
      if (a.kind === 'massMurderer') {
        q.lastMM = nightNo(room);
        var H = a.targets[0], vic = (visits[H] || []).filter(function (x) { return x !== id; });
        if (H !== id && !visitOf[H]) vic.unshift(H);   // 주인이 집에 있었으면 주인도
        res(id, vic.length ? F(RT.massMurderer.killed, { 이름: P(H), 목록: names(vic) }) : F(RT.massMurderer.none, { 이름: P(H) }));
        vic.forEach(function (x) { attacks.push({ target: x, by: 'massMurderer', from: id, power: 1, quiet: true, mm: true }); });   // 밤 문구는 아래에서 실제로 죽인 수로 한 번만
      }
      if (a.kind === 'arsonist' && a.targets[0] === id) {   // 방화: 휘발유 뿌린 집을 모두 태운다. 불탄 사람이 찾아간 집에도 번짐(설정)
        var burn = alive(room).filter(function (x) { return x.doused && x.id !== id; }).map(function (x) { return x.id; });
        if (ropt(room, 'arsonist', 'spread')) burn.slice().forEach(function (b) { (visitOf[b] || []).forEach(function (t) { if (burn.indexOf(t) < 0) burn.push(t); }); });   // 불탄 사람이 방화범 집을 찾아갔으면 방화범도 탄다 (원작)
        res(id, burn.length ? RT.arsonist.ignite : RT.arsonist.none);
        var strongFire = ropt(room, 'arsonist', 'absolute');   // 강력한 불(기본): 밤 무적을 뚫고 치료도 안 됨
        burn.forEach(function (b, i) { attacks.push({ target: b, by: 'arsonist', from: id, power: strongFire ? 2 : 1, unhealable: strongFire, quiet: i > 0 }); });
        room.players.forEach(function (x) { delete x.doused; });
        crime(room, id, 'trespass'); crime(room, id, 'destruction'); crime(room, id, 'arson');
      }
    });
    Object.keys(acts).forEach(function (id) {   // 마녀의 저주: 모든 능력과 효과를 무시하고 죽인다. 범죄도 방문도 남지 않음
      var a = acts[id], q = byPid(room, id); if (a.kind !== 'curse') return;
      q.uses = q.uses || {}; q.uses.curse = 1;
      attacks.push({ target: a.targets[0], by: 'witchCurse', from: id, power: 9 });
    });
    // 방화범이 밤에 아무것도 하지 않고 집에 있으면 자기 집에 묻은 휘발유를 걷어 낸다 (원작)
    alive(room).forEach(function (q) { if (q.role === 'arsonist' && !N.actions[q.id] && !jailedIds[q.id] && q.doused) { delete q.doused; res(q.id, RT.arsonist.cleaned); } });
    // 연쇄 살인마: 막히면 막은 사람을 죽임(설정), 공격을 쉰 밤 기록
    alive(room).forEach(function (q) {
      if (q.role !== 'serialKiller') return;
      if (blocked[q.id] && ropt(room, 'serialKiller', 'killBlockers')) (blockedBy[q.id] || []).forEach(function (b) { attacks.push({ target: b, by: 'serialKiller', from: q.id, power: 1 }); res(q.id, F(RT.serialKiller.blocker, { 이름: P(b) })); });
      if (!acts[q.id] || acts[q.id].kind !== 'serialKiller') q.skRested = true;
    });
    // 살인 처리 순서 (원작 사망 원인 순서): 퇴역군인 → 간수·납치범 처형 → 감전 → 자경대원 → 마피아 → 연쇄 살인마 → 방화범 → 대량 학살자 → 어릿광대 저주 → 변장자 → 자살 → 마녀의 저주
    var KILL_ORDER = { veteran: 1, jail: 2, kidnap: 2, electro: 3, vigilante: 4, mafia: 5, serialKiller: 7, arsonist: 9, massMurderer: 11, jester: 12, disguiser: 14, vigiSuicide: 16, witchCurse: 17 };
    attacks.forEach(function (a, i) { a.i = i; });
    attacks.sort(function (x, y) { return (KILL_ORDER[x.by] || 10) - (KILL_ORDER[y.by] || 10) || x.i - y.i; });
    var heals = {}, healUsed = {}, guards = {}, usedBg = {};
    Object.keys(acts).forEach(function (id) {
      var a = acts[id];
      if (a.kind === 'doctor' || a.kind === 'witchDoctor') (heals[a.targets[0]] = heals[a.targets[0]] || []).push(id);
      if (a.kind === 'bodyguard') (guards[a.targets[0]] = guards[a.targets[0]] || []).push(id);
    });
    function healsLeft(q) { return healable(room, q) ? (heals[q.id] || []).length - (healUsed[q.id] || 0) : 0; }
    var disguised = null, wdSaves = [], mmKills = {}, mmVic = {}, mmStep = {}, mmTried = {};
    function die(q, cause, from) {
      if (!q || !q.alive) return false;
      if (cleanBy[q.id]) { q.hideRole = true; q.hideWill = true; q.hideCause = true; }   // 관리인: 직업, 유언, 사인을 숨긴다 (누가 죽였는지 모르게)
      kill(room, q, cause, now, HIDDEN);           // 모두에게는 아침에 발견될 때 공개
      nightDeaths.push({ pid: q.id, by: cause });
      q.deathCauses = [cause];
      if (from && from !== q.id && ['vigiSuicide', 'jester', 'witchCurse'].indexOf(cause) < 0) crime(room, from, 'murder');
      if (from && busOf[from]) crime(room, busOf[from], 'murder');   // 버스 때문에 바뀐 대상이 죽으면 버스기사에게 살인
      if (hideOf[q.id]) crime(room, hideOf[q.id], 'murder');
      if (cause === 'busDriver' && busOf[q.id]) feat(room, busOf[q.id], 'roadkill');   // 로드킬: 바꾼 자리 때문에 살인직이 자기 공격에
      if (cause === 'veteran' && from && featCount(room, from, 'vetNight' + nightNo(room)) === 4) feat(room, from, 'vetMulti');   // 노장은 죽지 않는다: 한 밤에 네 명 사살
      if (cause === 'arsonist' && from && featCount(room, from, 'arsonNight' + nightNo(room)) >= Math.ceil((room.nightAlive || 99) / 2)) feat(room, from, 'hellfire');   // 지옥불: 한 번에 이전 낮 인원의 절반 이상
      if (from && isMM(cause)) { mmKills[from] = (mmKills[from] || 0) + 1; (mmVic[from] = mmVic[from] || []).push(q.id); }   // 잠입자가 숨은 대상이 죽으면 잠입으로 살인
      return true;
    }
    function healOne(q) {   // 치료 하나를 쓴다. 요술사였으면 구원 기록
      var i = healUsed[q.id] || 0, h = heals[q.id][i]; healUsed[q.id] = i + 1;
      var H = byPid(room, h);
      if (H.role === 'witchDoctor') wdSaves.push({ wd: h, t: q.id });
      return H;
    }
    attacks.forEach(function (a) {
      if (a.from && a.from === a.target && busOf[a.from]) a = { target: a.target, by: 'busDriver', from: a.from, power: a.power, quiet: a.quiet };   // 버스 때문에 자기 공격이 자기에게: 버스에 치임
      // 밤 문구 (원작): 공격이 들어가면 붉은 문구(비명까지), 방어에 막히면 소리만. 죽었는지는 아침에 발견될 때 안다. 관리인이 치운 시신도 밤 문구는 그대로
      var t = byPid(room, a.target), from = a.from && byPid(room, a.from), NT = Texts.NIGHT[a.by] || Texts.NIGHT.mafia, style = a.by === 'kidnap' ? 'jail' : isMM(a.by) ? 'massMurderer' : a.by;
      if (a.mm && from && !mmStep[from.id]) { mmStep[from.id] = { lines: [] }; steps.push(mmStep[from.id]); }
      var line = function (txt) { return a.quiet || !txt ? [] : [{ text: txt, kind: 'sound' }]; };
      var noise = function () { return a.quiet || !NT.sound ? [] : [{ text: NT.sound, kind: 'noise' }]; };
      if (!t) return;
      if (a.by === 'disguiser' && (!from || !from.alive || !t.alive)) return;   // 변장은 가장 나중: 그 전에 변장자나 대상이 죽으면 실행되지 않음
      if (a.by === 'arsonist' && !t.alive) return;   // 먼저 다른 살인에 죽은 사람은 휘발유도 함께 사라져 불이 붙지 않음 (원작)
      if (!t.alive) {
        // 오늘 밤 이미 죽은 사람에게 또 죽을 만한 공격이 들어오면 사인을 겹쳐 적는다 (예: 마피아 총격 + 어릿광대 저주)
        var dd = nightDeaths.filter(function (d) { return d.pid === t.id; })[0];
        var wouldKill = a.power >= 9 || a.power > Math.max(defenseOf(room, t), vest[t.id] ? 1 : 0, alert[t.id] ? 2 : 0, jailedIds[t.id] ? 1 : 0);
        if (dd && wouldKill && t.deathCauses.indexOf(a.by) < 0) {
          t.deathCauses.push(a.by); steps.push({ lines: line(NT.kill) });
          if (a.from && ['vigiSuicide', 'jester', 'witchCurse'].indexOf(a.by) < 0) crime(room, a.from, 'murder');
        }
        return;
      }
      if (a.power >= 9) {   // 감옥 처형, 자살, 저주, 감전: 방어로 막을 수 없다 (어릿광대로 인한 자살만 의사가 살릴 수 있음)
        var hl9 = a.healable && healsLeft(t) > 0;
        steps.push({ lines: line(NT.kill), fx: [{ pid: t.id, fx: a.by === 'vigiSuicide' ? 'suicide' : 'attacked', style: style }].concat(hl9 ? [{ pid: t.id, fx: 'healed' }] : []) });
        if (hl9) { healOne(t); return; }
        die(t, a.by, a.from); steps.push({ fx: [{ pid: t.id, fx: 'dead' }] });
        return;
      }
      // 경호원: 공격자와 맞서 싸워 둘 다 죽는다. 퇴역군인의 경계 사격도 막는다(퇴역군인은 경계 중 강력한 방어라 보통 살아남음). 방화는 막지 못함
      if (a.by !== 'arsonist') {
        var bgs = (guards[t.id] || []).filter(function (id) { var b = byPid(room, id); return b.alive && !usedBg[id]; });
        if (bgs.length) {
          var bg = byPid(room, bgs[0]); usedBg[bg.id] = true;
          steps.push({ lines: line(Texts.NIGHT.bodyguard.kill), fx: [{ pid: t.id, fx: 'protected' }] });
          res(bg.id, F(RT.bodyguard.fought, { 이름: P(t.id) }));
          var bgPow = ropt(room, 'bodyguard', 'ignoreImmune') ? 2 : 1, fromDef = from ? Math.max(defenseOf(room, from), alert[from.id] ? 2 : 0, vest[from.id] ? 1 : 0) : 0;
          if (from && from.alive && from.id !== bg.id && bgPow > fromDef) { die(from, 'bodyguard', bg.id); steps.push({ fx: [{ pid: from.id, fx: 'dead' }] }); }
          if (!ropt(room, 'bodyguard', 'unhealable') && healsLeft(bg) > 0) { healOne(bg); steps.push({ fx: [{ pid: bg.id, fx: 'attacked', style: style }, { pid: bg.id, fx: 'healed' }] }); }
          else { steps.push({ fx: [{ pid: bg.id, fx: 'attacked', style: style }] }); die(bg, a.by, a.from); steps.push({ fx: [{ pid: bg.id, fx: 'dead' }] }); }
          return;
        }
      }
      // 방어 등급: 직업 기본 방어, 방탄조끼 = 기본, 감옥 안 = 기본, 경계 중 퇴역군인 = 강력
      var baseDef = defenseOf(room, t), def = Math.max(baseDef, vest[t.id] ? 1 : 0, alert[t.id] ? 2 : 0, jailedIds[t.id] ? 1 : 0);
      if (a.power > def) {
        var hl = !a.unhealable && healsLeft(t) > 0;
        steps.push({ lines: line(NT.kill), fx: [{ pid: t.id, fx: 'attacked', style: style }].concat(hl ? [{ pid: t.id, fx: 'healed' }] : []) });
        if (hl) {
          var hr = healOne(t);
          if (hr.role === 'doctor' && ropt(room, 'doctor', 'knowAttacked')) res(hr.id, F(RT.doctor.saved, { 이름: P(t.id) }));
          if (hr.role === 'doctor' && featCount(room, hr.id, 'save') === 3) feat(room, hr.id, 'docSaves');   // 한 판에 세 번 살림
        } else {
          die(t, a.by, a.from); steps.push({ fx: [{ pid: t.id, fx: 'dead' }] });
          if (a.by === 'vigilante' && from && roleOf(t).faction === 'town' && ropt(room, 'vigilante', 'guiltSuicide')) { from.guilt = true; res(from.id, F(RT.vigilante.guilt, { 이름: P(t.id) })); }
          if (a.by === 'disguiser' && from && from.alive) { disguised = { by: from.id, victim: t.id }; crime(room, from.id, 'identity'); }   // 그날 밤 조사에도 보이게
        }
        if (a.by === 'veteran') res(a.from, F(RT.veteran.shot, { 이름: P(t.id) }));
      } else {
        // 밤 무적·방어 등급·방탄조끼·경계: 공격받은 연출을 0.5초 만에 끊고 막아 냈다는 연출로
        steps.push({ lines: noise(), fx: [{ pid: t.id, fx: 'attacked', style: style, ms: 500 }, { pid: t.id, fx: vest[t.id] && baseDef < 1 && !alert[t.id] && !jailedIds[t.id] ? 'vest' : 'survived' }] });
        if (a.by === 'busDriver' && from) res(from.id, RT.busDriver.dodged);   // 버스에 치일 뻔했으나 밤 무적이라 피함
      }
    });
    Object.keys(mmStep).forEach(function (id) {   // 대량 학살: 실제로 죽인 수로 한 번만 (죽인 사람이 없으면 소리만)
      var k = mmKills[id] || 0; mmStep[id].lines = k ? [{ text: Texts.NIGHT[mmKey(k)].kill, kind: 'sound' }] : [{ text: Texts.NIGHT.massMurderer.sound, kind: 'noise' }];
    });
    Object.keys(mmKills).forEach(function (id) { if (mmKills[id] >= 2) crime(room, id, 'destruction'); if (mmKills[id] >= 4) feat(room, id, 'leatherface'); });   // 레더페이스: 한 번에 네 명 이상
    // 대량 학살: 한 번에 죽인 수(1, 2, 3, 4, 5 이상)에 따라 아침 발견 모습과 사인을 더 끔찍하게
    Object.keys(mmVic).forEach(function (id) {
      var k = mmKey(mmVic[id].length);
      mmVic[id].forEach(function (pid) {
        var q = byPid(room, pid); if (q && q.deathCauses && isMM(q.deathCauses[0])) { q.deathCauses[0] = k; q.deathCause = k; }
        nightDeaths.forEach(function (d) { if (d.pid === pid && isMM(d.by)) d.by = k; });
      });
    });   // 대량 학살 성공: 재물 손괴
    // 탈주한 채 밤이 끝났거나 자살 버튼을 누른 사람: 자살 (막을 수 없음)
    alive(room).forEach(function (q) {
      if (q.away || q.suicideNight === room.nights) { delete q.suicideNight; die(q, 'suicide', null); }
    });
    // 6. 개종(이교도), 구원(요술사), 영입(비밀조합장, 대부), 회계, 기억
    var convSounded = false;
    function convert(t, by, ignoreImmune) {
      var into = convertInto(room, t, ignoreImmune); if (!into) return false;
      t.role = into;
      steps.push({ fx: [{ pid: t.id, fx: 'converted' }] });   // 개종 성공은 본인과 이교 집단만 안다 (모두에게는 시도할 때의 소리뿐)
      res(t.id, F(RT.cult.me, { 직업: Roles.byId[into].name }));
      return true;
    }
    if (converter) {
      var ct = byPid(room, cTarget);
      var masonOffer = ct && Object.keys(acts).some(function (id) { return acts[id].kind === 'masonLeader' && acts[id].targets[0] === ct.id && byPid(room, id).alive; });   // 조합장의 영입 제안을 받는 사람은 개종되지 않음 (원작)
      var blockC = !converter.alive || masonOffer || ct && ct.alive && ((ropt(room, 'doctor', 'blockConvert') && (heals[ct.id] || []).some(function (h) { return byPid(room, h).role === 'doctor'; })) ||
        (ropt(room, 'bodyguard', 'blockConvert') && (guards[ct.id] || []).length));
      if (ct && ct.alive && ropt(room, 'doctor', 'knowConvert')) (heals[ct.id] || []).forEach(function (h) { if (byPid(room, h).role === 'doctor') res(h, F(RT.cult.doctorKnow, { 이름: P(ct.id) })); });
      if (ct) crime(room, converter.id, 'soliciting');
      if (ct && ct.alive && converter.alive) { steps.push({ lines: [{ text: Texts.NIGHT.convert.kill, kind: 'sound' }] }); convSounded = true; }   // 개종하러 간 이교도가 그날 밤 죽으면 시도 자체가 무효   // 개종 시도를 당하면 소리가 난다 (원작: 시도만으로도)
      if (ct && ct.alive && !blockC && convert(ct, converter.id)) { room.cult.used++; crime(room, converter.id, 'conspiracy'); room.cultLast = nightNo(room); alive(room).filter(isCult).forEach(function (q) { if (q !== ct) res(q.id, F(RT.cult.converted, { 이름: P(ct.id) })); }); }
      else if (ct) res(converter.id, F(RT.cult.fail, { 이름: P(ct.id) }));
    }
    wdSaves.forEach(function (s) {
      var wd = byPid(room, s.wd), t = byPid(room, s.t); if (!t.alive) return;
      useOne(wd, 'saves'); if (ropt(room, 'witchDoctor', 'cooldown')) wd.wdRest = nightNo(room) + 1;
      var wasCult = isCult(t), conv = wd.alive && convert(t, wd.id, true);   // 그날 밤 요술사가 죽었으면 치료만 (원작)
      if (conv) crime(room, wd.id, 'conspiracy');
      if (!wasCult) {   // 태생의 차이: 구원한 두 사람 중 한 명은 개종되고, 다른 한 명은 개종되지 않음
        room.featN = room.featN || {}; var ok = room.featN['wdok:' + wd.id] = room.featN['wdok:' + wd.id] || [], no = room.featN['wdno:' + wd.id] = room.featN['wdno:' + wd.id] || [];
        (conv ? ok : no).push(t.id);
        if (ok.some(function (a) { return no.some(function (b) { return a !== b; }); })) feat(room, wd.id, 'birth');
      }
      if (t.role === 'cultist' || t.role === 'witchDoctor') res(wd.id, F(RT.witchDoctor.saved, { 이름: P(t.id) })); else res(wd.id, F(RT.witchDoctor.healed, { 이름: P(t.id) }));
    });
    Object.keys(acts).forEach(function (id) {
      var a = acts[id], t = byPid(room, a.targets[0]), L = byPid(room, id); if (!t) return;
      if (a.kind === 'amnesiac') {   // 기억상실자: 죽은 사람의 직업으로 (설정으로 막은 분류, 이미 있는 유일 직업은 안 됨)
        var nr = roleOf(t), kil = nr.cats.indexOf('killing') >= 0 || nr.faction === 'nk';
        var okA = !(nr.faction === 'town' && !ropt(room, 'amnesiac', 'canTown')) && !(nr.faction === 'mafia' && !ropt(room, 'amnesiac', 'canMafia')) && !(kil && !ropt(room, 'amnesiac', 'canKilling'))
          && !(nr.unique && alive(room).some(function (q) { return q.role === nr.id; })) && nr.id !== 'amnesiac'
          && ['godfather', 'mayor', 'marshal', 'crier', 'judge', 'masonLeader', 'witchDoctor'].indexOf(nr.id) < 0;   // 원작: 설정과 무관하게 될 수 없는 직업
        if (!okA || !L.alive) { res(id, F(RT.amnesiac.fail, { 이름: P(t.id), 직업: nr.name })); return; }
        useOne(L, 'remember'); L.role = nr.id;
        res(id, F(RT.amnesiac.done, { 이름: P(t.id), 직업: nr.name }));
        if (ropt(room, 'amnesiac', 'revealed')) steps.push({ lines: [{ text: F(RT.amnesiac.public, { 직업: nr.name }), kind: 'sys' }] });
        return;
      }
      if (!t.alive || !L.alive) return;
      if (a.kind === 'masonLeader') {
        crime(room, id, 'soliciting');
        if (t.role === 'citizen') { t.role = 'mason'; useOne(L, 'recruits'); res(id, F(RT.masonLeader.ok, { 이름: P(t.id) })); res(t.id, RT.masonLeader.joined); }
        else if (isCult(t)) {   // 이교 세력 처치: 기본 공격 (밤 무적, 감옥, 치료에 막힘). 시도만 해도 횟수가 준다
          crime(room, id, 'trespass'); useOne(L, 'recruits');
          var mDef = Math.max(defenseOf(room, t), vest[t.id] ? 1 : 0, jailedIds[t.id] ? 1 : 0), mHeal = mDef < 1 && healsLeft(t) > 0;
          steps.push({ lines: [mDef >= 1 ? { text: Texts.NIGHT.masonLeader.sound, kind: 'noise' } : { text: Texts.NIGHT.masonLeader.kill, kind: 'sound' }], fx: [{ pid: t.id, fx: 'attacked', style: 'masonLeader', ms: mDef >= 1 ? 500 : undefined }].concat(mHeal ? [{ pid: t.id, fx: 'healed' }] : mDef >= 1 ? [{ pid: t.id, fx: 'survived' }] : []) });
          if (mHeal) healOne(t);
          else if (mDef < 1) { die(t, 'masonLeader', id); steps.push({ fx: [{ pid: t.id, fx: 'dead' }] }); }
          res(id, F(RT.masonLeader.zealot, { 이름: P(t.id) }));
        } else res(id, F(RT.masonLeader.fail, { 이름: P(t.id) }));
      } else if (a.kind === 'recruit') {   // 대부 영입: 성공해야 횟수가 줄어든다
        var guarded = ropt(room, 'bodyguard', 'blockRecruit') && (guards[t.id] || []).length;
        var into = guarded ? null : recruitInto(room, t);
        crime(room, id, 'soliciting');
        if (into) { useOne(L, 'recruits'); t.role = into; var rn = Roles.byId[into].name; res(id, F(RT.godfather.recruited, { 이름: P(t.id), 직업: rn })); res(t.id, F(RT.godfather.joined, { 직업: rn })); }
        else res(id, F(RT.godfather.fail, { 이름: P(t.id) }));
      } else if (a.kind === 'auditor') {   // 회계사: 그 세력의 가장 약한 직업으로
        useOne(L, 'uses');
        var tf = roleOf(t).faction, nr2 = tf === 'town' ? 'citizen' : tf === 'mafia' ? 'mafioso' : 'scumbag';
        if (isCult(t) || (tf === 'mafia' && !ropt(room, 'auditor', 'auditMafia')) || (defenseOf(room, t) > 0 && !ropt(room, 'auditor', 'auditImmune')) || t.role === nr2) { res(id, F(RT.auditor.fail, { 이름: P(t.id) })); return; }   // 이교 세력은 설정과 관계없이 회계 불가 (원작)
        t.role = nr2; var an = Roles.byId[nr2].name; crime(room, id, 'corruption');
        res(id, F(RT.auditor.done, { 이름: P(t.id), 직업: an })); res(t.id, F(RT.auditor.me, { 직업: an }));
      }
    });
    // 밤에 죽은 사람: 검시관용 기록 (찾아온 직업, 찾아간 곳). 관리인에게는 청소한 사람의 직업과 유언
    nightDeaths.forEach(function (d) {
      var q = byPid(room, d.pid);
      q.deathInfo = { visitors: (visits[d.pid] || []).map(function (id) { return roleOf(byPid(room, id)).name; }), visited: visitOf[d.pid] || [] };
      var jn = cleanBy[d.pid];
      if (jn) {
        var qr = roleOf(q).name; crime(room, q.id, 'destruction');   // 훼손당한 시체에 재물 손괴
        res(jn, F(RT.janitor.cleaned, { 이름: P(q.id), 직업: qr, 였: josa(qr, '이었', '였') }));
        res(jn, (q.will || '').trim() ? F(RT.janitor.will, { 이름: P(q.id), 목록: q.will }) : F(RT.janitor.noWill, { 이름: P(q.id) }));
      }
    });
    // 7. 조사 결과 (새벽이 시작되면 바로 알려 준다)
    var invStart = results.length;
    Object.keys(acts).forEach(function (id) {
      var a = acts[id], t = byPid(room, a.targets[0]); if (!t) return;
      var v = { 이름: P(t.id) };
      if (a.kind === 'sheriff') { var sf = sheriffFind(room, t); res(id, !sf ? F(RT.sheriff.clean, v) : sf === 'mafia' ? F(RT.sheriff.mafia, v) : sf === 'cult' ? F(RT.sheriff.cult, v) : F(RT.sheriff.role, { 이름: v.이름, 직업: Roles.byId[sf].name })); }
      else if (a.kind === 'investigator') {
        var cs = detectImmune(room, t) ? [] : (t.crimes || []).slice();
        if (t.role === 'spy' && cs.indexOf('trespass') < 0) cs.push('trespass');   // 정보원: 기본 범죄 이력
        cs.sort(function (x, y) { return CRIME_ORDER.indexOf(x) - CRIME_ORDER.indexOf(y); });
        res(id, cs.length ? F(RT.investigator.crimes, { 이름: v.이름, 목록: cs.map(function (c) { return RT.CRIME[c] || c; }).join(', ') }) : F(RT.investigator.none, v));
        if (ropt(room, 'investigator', 'exactRole')) res(id, F(RT.investigator.role, { 이름: v.이름, 직업: roleOf(t).name }));
      } else if (a.kind === 'detective' || a.kind === 'agent') {
        var hideD = a.kind === 'detective' && detectImmune(room, t) && !ropt(room, 'detective', 'ignoreImmune');
        var went = hideD ? [] : (visitOf[t.id] || []), D = a.kind === 'agent' ? RT.agent : RT.detective;
        res(id, went.length ? F(D.went, { 이름: v.이름, 대상: names(went) }) : F(D.stay, v));
        if (a.kind === 'agent') {
          byPid(room, id).lastAgent = nightNo(room);
          var came = (visits[t.id] || []).filter(function (x) { return x !== id; });
          res(id, came.length ? F(RT.agent.seen, { 이름: v.이름, 목록: names(came) }) : F(RT.agent.none, v));
        }
      } else if (a.kind === 'lookout') {
        var seen = (visits[t.id] || []).filter(function (x) { return x !== id && !(detectImmune(room, byPid(room, x)) && !ropt(room, 'lookout', 'ignoreImmune')); });
        res(id, seen.length ? F(RT.lookout.seen, { 이름: v.이름, 목록: names(seen) }) : F(RT.lookout.none, v));
      } else if (a.kind === 'consigliere') {
        var tr = roleOf(t);
        res(id, ropt(room, 'consigliere', 'exactRole') ? F(RT.consigliere.role, { 이름: v.이름, 직업: tr.name }) : F(RT.consigliere.faction, { 이름: v.이름, 직업: Roles.FACTION_NAME[tr.faction] }));
      } else if (a.kind === 'coroner') {
        var r = roleOf(t), di = t.deathInfo, C = RT.coroner;
        if (t.hideCause) { res(id, F(C.cleaned, v)); return; }
        if (ropt(room, 'coroner', 'seeRole')) res(id, F(C.role, { 이름: v.이름, 직업: r.name, 였: josa(r.name, '이었', '였') }));
        if (ropt(room, 'coroner', 'seeCause')) res(id, F(C.cause, { 이름: v.이름, 목록: causesOf(t).map(function (c) { return Texts.MORNING.CAUSE[c] || Texts.KILLER[c] || '알 수 없음'; }).join(' ') }));
        if (ropt(room, 'coroner', 'seeWill')) res(id, (t.will || '').trim() ? F(C.will, { 이름: v.이름, 목록: t.will }) : F(C.noWill, v));
        if (di) {
          if (ropt(room, 'coroner', 'seeVisitors')) res(id, di.visitors.length ? F(C.visitors, { 이름: v.이름, 목록: di.visitors.join(', ') }) : F(C.noVisitors, v));
          if (di.visited.length) res(id, F(C.visited, { 이름: v.이름, 대상: names(di.visited) }));
        }
      }
    });
    // 정보원: 마피아가 노린 사람, 마피아가 찾아간 곳
    alive(room).concat(nightDeaths.map(function (d) { return byPid(room, d.pid); })).forEach(function (q) {
      if (q.role !== 'spy') return;
      if (ropt(room, 'spy', 'seeKill')) res(q.id, mTarget ? F(RT.spy.kill, { 이름: P(mTarget) }) : RT.spy.none);
      if (ropt(room, 'spy', 'seeTargets')) Object.keys(visitOf).forEach(function (x) {
        var m = byPid(room, x); if (!isMafia(m)) return;
        visitOf[x].forEach(function (t) { var rn = roleOf(m).name; res(q.id, F(RT.spy.visit, { 직업: rn, 가: josa(rn, '이', '가'), 이름: P(t) })); });
      });
    });
    var invEnd = results.length;
    room.players.forEach(function (q) { delete q.framed; if (!q.alive) delete q.charged; });   // 조작은 그날 밤 조사에만
    // 8. 변장자: 죽인 사람과 모습을 바꾼다 (모두에게는 변장자가 죽은 것으로, 변장자는 그 사람으로 보임)
    if (disguised) {
      var dg = byPid(room, disguised.by), vc = byPid(room, disguised.victim);
      useOne(dg, 'disguise');
      if (ropt(room, 'disguiser', 'hideRole')) { vc.hideRole = true; vc.revealed = false; }
      swapIdentity(room, dg, vc, nightDeaths);
      var swp = function (id) { return id === dg.id ? vc.id : id === vc.id ? dg.id : id; };
      steps.forEach(function (st) { (st.fx || []).forEach(function (f) { f.pid = swp(f.pid); }); });
      results.forEach(function (x) { x.pid = swp(x.pid); });
      res(vc.id, F(RT.disguiser.done, { 이름: P(vc.id) }));
      res(dg.id, RT.disguiser.stolen);
    }
    var invRes = results.splice(invStart, invEnd - invStart);
    if (invRes.length) steps.unshift({ notes: invRes });   // 조사 결과: 새벽 첫 순서
    if (results.length) steps.push({ notes: results });
    room.nightDeaths = nightDeaths;
    // 교착 방지: 낮+밤 한 바퀴 동안 죽은 사람이 없으면 하루 추가
    if (room.cycleDeaths) room.noDeathStreak = 0; else room.noDeathStreak++;
    room.cycleDeaths = 0;
    room.night = null;
    // 묘사와 효과의 순서는 단계마다 무작위: desc 묘사 → 0.5초 뒤 효과 / fx 효과 → 묘사 / same 동시
    steps.forEach(function (st) { if (st.fx && st.fx.length && st.lines && st.lines.length) st.order = pick(['desc', 'fx', 'same'], rng); });
    room.resolve = steps;
    if (room.settings.progress === 'manual') {
      setPhase(room, 'dawn', now, null);
      announce(room, '밤 결과가 정리되었습니다. 사회자가 공개하면 능력 적용 결과가 차례로 나옵니다.', now, 'host');
      return;
    }
    playResolve(room, now);
  }
  // 변장: 자리(아이디, 번호, 색, 닉네임)는 그대로 두고, 그 자리를 쓰는 사람(접속, 직업, 생사, 기록)을 서로 바꾼다.
  //   그래서 지난 채팅과 투표 기록은 그 모습 그대로 남고, 앞으로는 변장자가 피해자의 모습으로 말한다.
  var PERSON = ['th', 'role', 'startRole', 'alive', 'will', 'deathDay', 'deathNight', 'deathAt', 'deathCause', 'revealed', 'won', 'execTarget', 'silencedDay',
    'uses', 'lastCourt', 'crimes', 'deathCauses', 'guilt', 'deathInfo', 'hideRole', 'hideWill', 'lastAgent', 'doused', 'charged', 'skRested', 'lastMM', 'wdRest', 'lastNymph'];
  function swapIdentity(room, a, b, nightDeaths) {
    PERSON.forEach(function (k) { var x = a[k], y = b[k]; if (y === undefined) delete a[k]; else a[k] = y; if (x === undefined) delete b[k]; else b[k] = x; });
    if (room.settings.nicknames) { var n = a.name; a.name = b.name; b.name = n; }   // 실제 이름은 사람을 따라간다 (닉네임 모드일 때만 화면에 안 보임)
    if (room.hostPid === a.id) room.hostPid = b.id; else if (room.hostPid === b.id) room.hostPid = a.id;
    function sw(id) { return id === a.id ? b.id : id === b.id ? a.id : id; }
    room.notes.forEach(function (x) { x.to = sw(x.to); });
    (room.fx || []).forEach(function (x) { x.pid = sw(x.pid); });
    (room.chat.mafia || []).forEach(function (m) { m.pid = sw(m.pid); });
    nightDeaths.forEach(function (d) { d.pid = sw(d.pid); });
    room.players.forEach(function (q) { if (q.execTarget) q.execTarget = sw(q.execTarget); });
  }
  var STEP_MS = 2000;   // 밤 묘사는 2초에 하나씩
  var HIDDEN = 9e15; // 공개 전 죽음 시각(JSON에 저장 가능한 큰 수)
  function playResolve(room, now) {
    var t = now + 700;
    mark(room, (room.dayNo + 1) + '일차 새벽', now, 'resolve');
    // 한 단계의 묘사·효과가 모두 끝난 뒤에 다음 단계가 시작된다
    (room.resolve || []).forEach(function (step) {
      var fxs = step.fx || [], F = 0;
      fxs.forEach(function (f) { F += fxMs(f); });
      var lineAt = t, fxAt = t, end;
      if (!fxs.length) end = t + STEP_MS;
      else if (step.order === 'fx') { lineAt = t + F; end = lineAt + READ_MS; }
      else if (step.order === 'same') { end = t + Math.max(F, READ_MS); }
      else { fxAt = t + FX_AFTER; end = fxAt + F; }
      (step.lines || []).forEach(function (l) { pushCap(room.log, { n: ++room.seq, at: lineAt, day: room.dayNo, phase: 'resolve', text: l.text, kind: l.kind || 'sys' }, MAX_LOG); });
      var at = fxAt;
      fxs.forEach(function (f) {
        pushCap(room.notes, { n: ++room.seq, at: lineAt, day: room.dayNo, to: f.pid, text: Texts.fxText(f.fx) }, MAX_LOG);
        fx(room, f, at); at += fxMs(f);
      });
      (step.notes || []).forEach(function (x) { pushCap(room.notes, { n: ++room.seq, at: lineAt, day: room.dayNo, to: x.pid, text: x.text }, MAX_LOG); });   // 조사 결과 등
      t = (fxs.length || (step.lines || []).length) ? Math.max(end, t + STEP_MS) + 300 : t + 300;
    });
    room.resolve = null;
    setPhase(room, 'resolve', now, Math.max(2500, t - now + 300));
  }
  function afterResolve(room, now, rng) { startMorning(room, now); }

  /* ── 아침: 밤사이 죽은 사람을 한 명씩 공개 (발견 → 사인 → 직업 → 유언, 항목마다 2초) ── */
  var MORNING_MS = 2000;
  function startMorning(room, now) {
    room.dayNo++;
    mark(room, room.dayNo + '일차 아침', now, 'morning');
    var M = Texts.MORNING, t = now + 1100, items = [];   // 1초 '아침' 팝업 뒤부터
    function add(kind, title, text, logKind, logText, fx) {   // 팝업에는 text, 채팅에는 logText 가 있을 때만 (사인 한 줄). fx: 유언 꾸미기
      items.push({ n: ++room.seq, at: t, kind: kind, title: title, text: text, fx: fx || undefined });
      if (logText) pushCap(room.log, { n: room.seq, at: t, day: room.dayNo, phase: 'morning', text: logText, kind: logKind }, MAX_LOG);
      t += MORNING_MS;
    }
    (room.nightDeaths || []).forEach(function (d) {
      var p = byPid(room, d.pid);
      if (!p) return;
      var v = { name: tok(p) };
      p.deathAt = t;   // 발견되는 순간부터 모두에게 죽은 사람으로 보임
      add('found', Texts.fill(M.LABEL.found, v), Texts.fill(p.hideCause ? M.FOUND.cleaned : (M.FOUND[d.by] || M.FOUND.mafia), v), 'death');
      var ct = p.hideCause ? M.CAUSE.cleaned : causesOf(p).map(function (c) { return M.CAUSE[c] || ''; }).filter(Boolean).join(' ');
      add('cause', M.LABEL.cause, ct, 'death', deathLine(p));
      var r = roleOf(p);
      if (p.revealed) add('role', M.LABEL.role, Texts.fill(M.role, { name: v.name, role: r.name, '였': josa(r.name, '이었', '였') }), 'reveal');
      else add('role', M.LABEL.role, Texts.fill(M.roleHidden, v), 'reveal');
      // 유언이 없거나 공백뿐이면 유언 장면은 건너뛴다 (관리인에게 지워졌으면 그 사실은 알림)
      if (p.hideWill && (p.will || '').trim()) add('will', M.LABEL.will, Texts.fill(M.willGone, v), 'will');
      else if (hasWill(p)) { add('will', M.LABEL.will, Texts.fill(M.will, { name: v.name, will: p.will }), 'will', null, p.willFx); items[items.length - 1].pid = p.id; }   // 유언장 오른쪽 위에 쓸 이름
    });
    if (!items.length) add('none', M.noneLabel, M.none, 'sys', M.none);
    room.nightDeaths = [];
    room.morning = items;
    setPhase(room, 'morning', now, t - now + 200);   // 아침 공개 시간은 낮 시간과 따로
  }
  function endMorning(room, now, rng) {
    room.morning = null;
    (room.pendingJester || []).forEach(function (id) {   // 목표가 밤에 죽은 처형자: 아침 공개가 끝나면 어릿광대로
      var q = byPid(room, id); if (q && q.alive && q.role === 'executioner') { q.role = 'jester'; note(room, q.id, Texts.RESULT.executioner.toJester, now); }
    });
    room.pendingJester = [];
    if (checkWin(room, now)) return;
    startDay(room, now, rng, true);
  }
  function publish(room, now, rng) {
    if (room.phase !== 'dawn' || !room.resolve) err('phase');
    playResolve(room, now);
  }

  /* ── 낮 능력: 판사의 부패한 재판, 원수의 집단처형 ─────────── */
  function courtToday(room) { return !!(room.court && room.court.day === room.dayNo); }
  function groupLynchToday(room) { return !!(room.groupLynch && room.groupLynch.day === room.dayNo); }
  // 부패한 재판이면 늘 익명. 집단처형만 열린 날은 공개. 그 밖에는 방 설정·교착 방지
  function isAnonVote(room) {
    if (courtToday(room)) return true;
    if (groupLynchToday(room)) return false;
    return !!(room.settings.anonymousVote || room.deadlockDay);
  }
  var SUN_PHASES = ['morning', 'day', 'vote'];   // 낮 능력을 쓸 수 있는 때: 해가 떠 있을 때(아침, 낮)와 투표 시간
  function dayAbilityInfo(room, p) {
    if (!p || !p.alive || SUN_PHASES.indexOf(room.phase) < 0) return null;
    var u = p.uses || {};
    if (p.role === 'judge') {
      var max = ropt(room, 'judge', 'twoCourts') ? 2 : 1, left = max - (u.court || 0);
      var cool = ropt(room, 'judge', 'cooldown') && p.lastCourt === room.dayNo - 1;
      return { kind: 'court', label: '부패한 재판 열기', left: left, ok: left > 0 && !courtToday(room) && !cool && !isSilenced(room, p) };
    }
    if (p.role === 'mayor') return { kind: 'mayor', label: '등판', left: p.revealed ? 0 : 1, ok: !p.revealed && !isSilenced(room, p), on: 'self' };
    if (p.role === 'jailor' || p.role === 'kidnapper') {
      var jp = (room.jailPicks || {})[p.id];
      return { kind: p.role === 'jailor' ? 'jail' : 'kidnap', label: p.role === 'jailor' ? '감금' : '납치', left: 1, ok: true, on: 'other', pick: jp && jp.day === room.dayNo ? jp.target : null };
    }
    if (p.role === 'marshal') {
      var leftM = ropt(room, 'marshal', 'uses') - (u.marshal || 0);
      return { kind: 'marshal', label: '집단처형 선포', left: leftM, ok: leftM > 0 && !groupLynchToday(room) && !isSilenced(room, p) };
    }
    return null;
  }
  function dayAbility(room, p, kind, now, rng, target) {
    if (SUN_PHASES.indexOf(room.phase) < 0) err('phase');
    if (!p.alive) err('dead');
    var info = dayAbilityInfo(room, p);
    if (!info || info.kind !== kind) err('no_ability');
    if (kind === 'jail' || kind === 'kidnap') {   // 간수, 납치범: 오늘 밤 가둘 사람 (다시 누르면 취소)
      room.jailPicks = room.jailPicks || {};
      var JT = kind === 'jail' ? Texts.RESULT.jailor : Texts.RESULT.kidnapper;
      if (!target || target === info.pick) { delete room.jailPicks[p.id]; if (info.pick) note(room, p.id, JT.cancel, now); return; }
      var jt = byPid(room, target); if (!jt || !jt.alive || jt === p) err('target');
      if (kind === 'kidnap' && isMafia(jt) && !ropt(room, 'kidnapper', 'kidnapMafia')) err('target');
      room.jailPicks[p.id] = { day: room.dayNo, target: jt.id, at: now };
      note(room, p.id, Texts.fill(Texts.ABILITY[p.role].day.text, { 이름: '[[p:' + jt.id + ']]' }), now);
      return;
    }
    if (isSilenced(room, p)) err('silenced');
    if (info.left <= 0) err('no_uses');
    if (!info.ok) err('already');
    p.uses = p.uses || {};
    var DA = Texts.ABILITY[p.role] && Texts.ABILITY[p.role].day;
    if (DA) note(room, p.id, DA.text, now);
    crime(room, p.id, 'corruption');   // 시장·원수·판사: 능력을 쓰면 부패
    if (kind === 'court') {
      p.uses.court = (p.uses.court || 0) + 1; p.lastCourt = room.dayNo;
      room.court = { day: room.dayNo, pid: p.id, n: room.seq + 1 };
      var v = ropt(room, 'judge', 'votes');
      if (groupLynchToday(room)) {   // 이스터에그: 집단처형 중에 부패한 재판 → 역전 재판 (두 효과 모두 적용)
        event(room, 'reverse', Texts.EVENT.reverse.title, '부패한 재판이 집단처형을 뒤집었습니다! 과반 득표자는 여전히 변론 없이 바로 처형되지만, 이제 투표는 익명이고 판사는 ' + v + '표를 행사합니다. 판사와 포고꾼만 "재판관"으로 말하고 나머지는 모두 익명입니다.', now);
        mark(room, '역전 재판', now, 'court');
        announce(room, '역전 재판! 부패한 재판이 집단처형을 뒤집었습니다. 과반 득표자는 여전히 변론 없이 바로 처형되지만, 투표는 익명이고 판사는 ' + v + '표를 행사합니다. 판사와 포고꾼만 "재판관"으로 말하고 나머지는 익명입니다.', now, 'warn');
      } else {
        event(room, 'court', Texts.EVENT.court.title, '판사가 재판을 열었습니다. 오늘 투표는 익명이 되고 판사는 ' + v + '표를 행사합니다. 판사와 포고꾼을 뺀 모든 채팅은 이름이 가려집니다.', now);
        mark(room, '부패한 재판', now, 'court');
        announce(room, '부패한 재판이 열렸습니다.', now, 'warn');
      }
    } else if (kind === 'mayor') {
      p.uses.mayor = 1; p.revealed = true;
      var mv = 1 + ropt(room, 'mayor', 'extraVotes');
      event(room, 'mayor', Texts.EVENT.mayor.title, Texts.fill(Texts.EVENT.mayor.text, { 이름: nm(p), 표: mv }), now);
      mark(room, '시장 등판', now, 'mayor');
      announce(room, nm(p) + '이(가) 시장임을 밝혔습니다. 이제 ' + mv + '표를 행사합니다.', now, 'warn');
    } else {
      p.uses.marshal = (p.uses.marshal || 0) + 1; p.revealed = true;
      var mx = ropt(room, 'marshal', 'maxLynch');
      room.groupLynch = { day: room.dayNo, left: mx, pid: p.id };
      event(room, 'marshal', Texts.EVENT.marshal.title, nm(p) + '님이 원수입니다. 오늘은 과반 득표자가 변론 없이 바로 처형되고, 최대 ' + mx + '명까지 남은 시간 동안 투표가 이어집니다.' + (courtToday(room) ? ' 부패한 재판 중이라 투표는 계속 익명입니다.' : ' 오늘 투표는 공개됩니다.'), now);
      mark(room, '집단처형', now, 'marshal');
      announce(room, nm(p) + '이(가) 원수임을 밝히고 집단처형을 선포했습니다.', now, 'warn');
    }
    if (room.phase === 'vote') recheckVote(room, now, rng);
  }

  /* ── 승패 ──────────────────────────────── */
  function blockingGroups(room) {
    var g = {};
    alive(room).forEach(function (p) { var k = groupOf(p); if (k) g[k] = (g[k] || 0) + 1; });
    return g;
  }
  function duelRank(g) { var i = Roles.DUEL_ORDER.indexOf(g); return i < 0 ? 99 : i; }
  /* 승부가 이미 난 상황 (원작의 타이브레이커를 기다리지 않고 바로 끝냄)
   * 시민 세력과 다른 한 세력만 남았고, 그 세력을 뺀 나머지가 모두 힘을 합쳐도 처형 과반을 못 채우며,
   * 시민 쪽에 판을 뒤집을 수 있는 직업이 없으면 그 세력이 이긴다. (밤 공격을 의사, 기생 등이 막아도 결국 교착 방지 → 타이브레이커에서 같은 결과)
   * 탈주한 사람도 돌아와 투표할 수 있으므로 셈에 넣는다 (밤이 끝나 죽은 뒤에 다시 판정) */
  function canSwing(room, q) {
    if (!q.alive) return false;
    switch (q.role) {
      case 'mayor': return true;                                           // 표가 늘어 과반을 뒤집을 수 있음
      case 'vigilante': return usesLeft(room, q, 'shots') > 0;             // 밤에 직접 쏨
      case 'veteran': return usesLeft(room, q, 'alerts') > 0;              // 경계로 찾아온 사람을 죽임
      case 'jailor': return usesLeft(room, q, 'executions') > 0;           // 가둔 사람 처형
      case 'bodyguard': return true;                                       // 지키다 공격자를 죽임
      case 'busDriver': return true;                                       // 자리를 바꿔 공격이 자기 편에게 가게 함
      case 'masonLeader': return usesLeft(room, q, 'recruits') > 0;        // 영입하려다 상대를 죽일 수 있음
      case 'amnesiac': return true;                                        // 죽은 직업을 기억해 시민 살인직이 될 수 있음
    }
    return false;
  }
  function decided(room) {
    var g = blockingGroups(room), keys = Object.keys(g);
    if (keys.length !== 2 || keys.indexOf('town') < 0) return null;
    var opp = keys[0] === 'town' ? keys[1] : keys[0], al = alive(room);
    // 나머지가 모이면 처형 과반이 되는지: 탈주한 사람이 돌아오는 경우와 안 돌아오는 경우 둘 다 막혀야 승부가 난 것
    var blocked = function (L) { var n = L.length, o = L.filter(function (q) { return groupOf(q) === opp; }).length; return n - o < Math.floor(n / 2) + 1; };
    if (!blocked(al) || !blocked(al.filter(function (q) { return !q.away; }))) return null;
    if (al.some(function (q) { return canSwing(room, q); })) return null;
    return opp;
  }
  function checkWin(room, now, dayStart) {
    if (room.result) return true;
    var al = alive(room);
    if (!al.length) { finish(room, null, '모두 죽었습니다.', now); return true; }   // 처형된 어릿광대, 목표를 이룬 처형자 등은 그래도 승리 (원작)
    var g = blockingGroups(room), keys = Object.keys(g);
    if (keys.length <= 1) { finish(room, keys[0] || null, keys[0] ? groupName(keys[0]) + '만 남았습니다.' : '중립 세력만 남았습니다.', now); return true; }
    // 1대1 (2명 이하): 원작대로 낮이 될 때만 판정. 처형으로 2명이 남아도 밤을 한 번 더 보낸다
    if (dayStart && al.length === 2 && ropt(room, 'citizen', 'winDuel')) {
      var cz = al.filter(function (q) { return q.role === 'citizen'; })[0], mf = al.filter(isMafia)[0];
      if (cz && mf) { finish(room, 'town', '시민과 마피아가 1대1로 남아 시민이 이겼습니다.', now); return true; }
    }
    var dg = decided(room);
    if (dg && al.length > 2) { finish(room, dg, groupName(dg) + '이(가) 남은 사람들의 처형 과반을 막을 수 있고, 시민 쪽에 판을 뒤집을 직업이 없어 승부가 났습니다.', now); return true; }
    if (dayStart && al.length <= 2) {
      keys.sort(function (a, b) {
        if (ropt(room, 'serialKiller', 'beatsArson') && a === 'nk:serialKiller' && b === 'nk:arsonist') return -1;
        if (ropt(room, 'serialKiller', 'beatsArson') && b === 'nk:serialKiller' && a === 'nk:arsonist') return 1;
        return duelRank(a) - duelRank(b);
      });
      finish(room, keys[0], '2명 이하가 남아 1대1 우선순위로 판정했습니다.', now); return true;
    }
    return false;
  }
  function tiebreak(room, now, why) {
    var g = blockingGroups(room), keys = Object.keys(g);
    var max = Math.max.apply(null, keys.map(function (k) { return g[k]; }));
    var top = keys.filter(function (k) { return g[k] === max; });
    if (top.length >= 3) return finish(room, null, why + ' 타이브레이커: 세 세력 이상이 같은 인원이라 무승부입니다.', now);
    top.sort(function (a, b) { return duelRank(a) - duelRank(b); });
    finish(room, top[0], why + ' 타이브레이커: 남은 인원으로 판정했습니다.', now);
  }
  function finish(room, group, reason, now) {
    var winners = [];
    room.players.forEach(function (p) {
      var r = roleOf(p), win = false;
      if (group && groupOf(p) === group) win = true;
      else if (r.faction === 'ne' && !r.cult) win = p.alive && group !== 'town';
      else if (r.faction === 'nb') win = p.role === 'jester' ? !!p.won : p.role === 'executioner' ? (!!p.won && (p.alive || !ropt(room, 'executioner', 'mustSurvive'))) : p.alive;
      if (win) winners.push(p.id);
    });
    // 대립 세력 없이 끝나면(중립만 남았거나 모두 죽음): 원작의 결말 순서로 누구의 승리인지 정한다
    //   중립 악만: 님프 > 마녀 > 판사 > 회계사 > 인간쓰레기 / 중립 선만 또는 아무도 없음: 처형자 > 어릿광대 > 생존자 > 기억상실자 (승리 조건을 채운 사람)
    var ending = null;
    if (!group && winners.length) {
      var W = winners.map(function (id) { return byPid(room, id); });
      var neAlive = W.filter(function (q) { return q.alive && roleOf(q).faction === 'ne' && !roleOf(q).cult; }).map(function (q) { return q.role; });
      ending = ['nymph', 'witch', 'judge', 'auditor', 'scumbag'].filter(function (r) { return neAlive.indexOf(r) >= 0; })[0] || null;
      if (!ending) { var nbW = W.map(function (q) { return q.role; }); ending = ['executioner', 'jester', 'survivor', 'amnesiac'].filter(function (r) { return nbW.indexOf(r) >= 0; })[0] || null; }
    }
    var gName = group ? groupName(group) : ending ? Roles.byId[ending].name : '무승부';
    room.result = { group: group, ending: ending, groupName: gName, reason: reason, winners: winners, at: now };
    if (room.pending) { // 수동 모드에서 밤에 끝나면 모아 둔 결과를 바로 공개
      var pd = room.pending; room.pending = null;
      pd.log.forEach(function (x) { pushCap(room.log, x, MAX_LOG); });
      pd.notes.forEach(function (x) { pushCap(room.notes, x, MAX_LOG); });
      pd.marks.forEach(function (x) { pushCap(room.marks, x, MAX_LOG); });
    }
    setPhase(room, 'end', now, null);
    mark(room, '게임 끝', now, 'end');
    announce(room, '게임 끝! ' + (group || ending ? gName + ' 승리. ' : '') + reason, now, 'end');
  }

  // 묘지에서 사인에 마우스를 올리면 보이는 설명 (아침 공개 문장과 같은 결)
  // 사인 목록: 밤에 여러 공격을 받았으면 모두 (첫 번째가 실제로 죽인 공격)
  function isMM(c) { return /^massMurder/.test(c || ''); }
  function mmKey(n) { return n >= 5 ? 'massMurder5' : n >= 2 ? 'massMurder' + n : 'massMurderer'; }
  function tok(p) { return '[[p:' + p.id + ']]'; }   // 화면에서 그 사람 색 이름으로, 본인에게는 '당신'으로 바뀐다
  // 묘지와 채팅에 짧게 쓰는 사인
  function graveCause(q) { return q.hideCause ? '미상' : q.execMethod ? Texts.EXEC.METHODS[q.execMethod].name : causesOf(q).map(function (c) { return Texts.KILLER[c] || '알 수 없음'; }).join(', '); }
  function deathLine(q, executed) { return tok(q) + (executed ? '님이 처형되었습니다. 사인: ' : '님이 사망했습니다. 사인: ') + graveCause(q); }
  function causesOf(q) { return q.deathCauses && q.deathCauses.length ? q.deathCauses : [q.deathCause]; }
  function deathStory(q) {
    var v = { name: nm(q) }, M = Texts.MORNING;
    if (q.hideCause) return Texts.fill(M.FOUND.cleaned, v) + ' ' + M.CAUSE.cleaned;
    if (q.execMethod && Texts.EXEC.METHODS[q.execMethod]) return Texts.fill(Texts.EXEC.METHODS[q.execMethod].text, { 이름: v.name });
    if (Texts.DAY_DEATH[q.deathCause]) return Texts.fill(Texts.DAY_DEATH[q.deathCause], v);
    var f = M.FOUND[q.deathCause], c = causesOf(q).map(function (x) { return M.CAUSE[x] || ''; }).filter(Boolean).join(' ');
    return f ? Texts.fill(f, v) + (c ? ' ' + c : '') : '';
  }
  // 직업 카운팅: 공개된 죽은 사람의 직업을 가장 좁은 슬롯부터 채운다 (특정 직업 > 분류 > 진영 랜덤 > 중립 랜덤 > 모든 랜덤)
  function countSlots(room, slots, now, seeAll) {
    var out = slots.map(function () { return null; }), s = room.settings, hm = hasMafiaSlot(slots);
    function rank(sl) { return Roles.byId[sl] ? 0 : sl.indexOf('cat:') === 0 ? 1 : sl.indexOf('fac:') === 0 ? 2 : sl === 'neutral' ? 3 : 4; }
    var order = slots.map(function (sl, i) { return i; }).sort(function (a, b) { return rank(slots[a]) - rank(slots[b]); });
    room.players.filter(function (q) { return !seenAlive(q, now) && (shownRole(q, now) || seeAll) && q.role; }).sort(function (a, b) { return a.deathAt - b.deathAt; }).forEach(function (q) {
      var id = q.startRole || q.role;
      for (var k = 0; k < order.length; k++) {
        var i = order[k]; if (out[i]) continue;
        var c = []; try { c = candidates(slots[i], s, {}, hm); } catch (e) {}
        if (slots[i] === id || c.some(function (r) { return r.id === id; })) { out[i] = { pid: q.id, role: Roles.byId[id].name }; return; }
      }
    });
    return out;
  }

  /* ── 탈주 · 자살 ─────────────────────────
   * 게임 중에 나가거나(나가기 버튼) 한동안 응답이 없으면 탈주. 모두에게 알리고, 그날 밤이 끝날 때까지 돌아오지 않으면 그 밤에 자살 처리.
   * 자살 버튼: 4번째 밤부터. 누른 밤이 끝날 때 죽는다(의사 등으로 막을 수 없음). 밤이 끝나기 전에는 취소할 수 있다.
   */
  var AWAY_MS = 60000, SUICIDE_FROM_NIGHT = 4;
  function inGame(room) { return ['lobby', 'end'].indexOf(room.phase) < 0; }
  function setAway(room, p, on, now) {
    if (!p || !inGame(room) || !p.alive) return false;
    if (on && !p.away) { p.away = now; announce(room, tok(p) + '님이 탈주했습니다. 이번 밤이 끝나기 전에 돌아오지 않으면 자살 처리됩니다.', now, 'warn'); return true; }
    if (!on && p.away) { delete p.away; announce(room, tok(p) + '님이 돌아왔습니다.', now, 'sys'); return true; }
    return false;
  }
  // 서버가 기억해 둔 마지막 접속 시각(seen: pid → ms)으로 탈주, 복귀를 정한다. seen 에 없는 사람은 건드리지 않는다. 바뀌었으면 true
  function presence(room, seen, now, ms) {
    if (!inGame(room)) return false;
    var ch = false;
    room.players.forEach(function (p) {
      if (!p.alive || seen[p.id] == null) return;
      var gone = now - seen[p.id] > (ms || AWAY_MS);
      if (gone && !p.away) ch = setAway(room, p, true, now) || ch;
      else if (!gone && p.away && seen[p.id] > p.away) ch = setAway(room, p, false, now) || ch;
    });
    if (ch) touch(room, now);
    return ch;
  }
  // 무엇이 바뀌어야 하는지만 미리 본다 (서버가 잠금을 잡을지 정할 때)
  function presenceDue(room, seen, now, ms) {
    if (!inGame(room)) return false;
    return room.players.some(function (p) {
      if (!p.alive || seen[p.id] == null) return false;
      var gone = now - seen[p.id] > (ms || AWAY_MS);
      return gone ? !p.away : (p.away && seen[p.id] > p.away);
    });
  }
  // 방장 바꾸기: 자리 기준 방장으로. 방장 계정(한 계정당 방 하나 규칙)도 함께 넘어감
  function setHost(room, q) { room.hostPid = q.id; room.hostHash = null; room.hostByPid = true; room.settings.hostPlays = true; room.hostName = q.name; room.hostAcct = q.acct || null; }
  // 방장 넘기기: 대기실이나 게임 끝에서, 같은 방의 다른 플레이어에게. 받은 사람은 자리 기준 방장(방장 토큰은 더 이상 쓰지 않음)
  function giveHost(room, actor, p, pid, now) {
    if (room.phase !== 'lobby' && room.phase !== 'end') err('started');
    if (!p) err('host_moderator');   // 플레이하지 않는 사회자는 나가면 자동으로 넘어감
    var t = byPid(room, pid); if (!t || t === p || t.left) err('target');
    setHost(room, t);
    announce(room, '[[p:' + p.id + ']]님이 [[p:' + t.id + ']]님에게 방장을 넘겼습니다.', now, 'warn');
  }
  function leave(room, p, now, host) {
    if (room.phase === 'lobby' || room.phase === 'end') {
      // 대기실: 자리를 바로 뺀다. 게임 끝: 결과 화면은 그대로 두고 '나감' 표시만 (다음 대기실로 갈 때 빠짐)
      var wasHost = p ? p.id === room.hostPid : !!host;
      if (p && room.phase === 'lobby') { room.players = room.players.filter(function (q) { return q !== p; }); room.players.forEach(function (q, i) { q.seat = i + 1; q.color = i % COLORS; }); }
      else if (p) p.left = true;
      var stay = room.players.filter(function (q) { return !q.left; });
      if (!stay.length) { room.closed = true; return; }   // 아무도 없으면 방을 닫는다 (서버가 지움)
      if (wasHost) {   // 방장이 나가면 남은 첫 사람이 방장
        var nh = stay[0];
        setHost(room, nh);
        announce(room, '[[p:' + nh.id + ']]님이 새 방장이 되었습니다.', now, 'warn');
      }
      return;
    }
    // 게임 중에 방장이 나가면 다음 자리 사람에게 방장 (나가거나 탈주한 사람은 건너뜀)
    if (p ? p.id === room.hostPid : host) {
      var order = room.players.slice().sort(function (x, y) { return x.seat - y.seat; }), from = p ? order.indexOf(p) : -1;
      var nx = order.slice(from + 1).concat(order.slice(0, Math.max(0, from))).filter(function (q) { return q !== p && !q.left && !q.away; })[0];
      if (nx) { setHost(room, nx); announce(room, '방장이 나가 [[p:' + nx.id + ']]님이 새 방장이 되었습니다.', now, 'warn'); }
    }
    if (!p) return;
    if (!setAway(room, p, true, now)) return;
    p.away = now + 1;   // 나가기 요청 자체가 마지막 접속으로 잡히므로 그보다 뒤에 와야 복귀
  }
  function canSuicide(room, p) { return !!(p && p.alive && room.phase === 'night' && (room.nights || 0) >= SUICIDE_FROM_NIGHT); }
  function setSuicide(room, p, on, now) {
    if (!canSuicide(room, p)) err('phase');
    if (on) { p.suicideNight = room.nights; note(room, p.id, '오늘 밤이 끝나면 스스로 목숨을 끊습니다. 밤이 끝나기 전에는 취소할 수 있습니다.', now); }
    else { delete p.suicideNight; note(room, p.id, '자살을 취소했습니다.', now); }
  }

  /* ── 대화 · 유언 ─────────────────────────── */
  var DAY_PHASES = ['day', 'vote', 'defense', 'judgment', 'sentence', 'lastwords', 'farewell', 'execute'];
  function isSilenced(room, p) { return p.silencedDay === room.dayNo && (DAY_PHASES.indexOf(room.phase) >= 0 || room.phase === 'morning'); }
  // 채널: all(전체), mafia(마피아·정보원만 보임), anon(익명 발언 직업만 탭이 보임, 글은 모두의 전체 채팅에 섞여 보임), dead(죽은 사람만)
  function seenAlive(p, now) { return p.alive || (p.deathAt != null && now != null && p.deathAt > now); }
  function chatRights(room, p, hostView, now) {
    var pal = p ? seenAlive(p, now) : false;
    var s = room.settings, chat = s.talk === 'chat', r = roleOf(p), ingame = ['lobby', 'end'].indexOf(room.phase) < 0;
    var day = DAY_PHASES.indexOf(room.phase) >= 0 || room.phase === 'nick', night = room.phase === 'night';
    var rights = { all: { read: true, write: false }, mafia: { read: false, write: false }, mason: { read: false, write: false }, cult: { read: false, write: false }, voice: { read: false, write: false }, jail: { read: false, write: false }, anon: { read: false, write: false }, dead: { read: false, write: false } };
    if (hostView) {
      rights.mafia.read = chat; rights.mason.read = chat; rights.cult.read = chat; rights.jail.read = true; rights.anon.read = true; rights.dead.read = true;
      rights.all.write = !ingame; return rights;
    }
    if (!p) return rights;
    if (!ingame) rights.all.write = true;
    else if (chat && pal && day) {
      var silenced = isSilenced(room, p);
      if (room.phase === 'sentence' || room.phase === 'lastwords') rights.all.write = false;
      else if (room.phase === 'defense') rights.all.write = !!room.trial && room.trial.target === p.id && (!silenced || !!ropt(room, 'blackmailer', 'trialTalk'));
      else rights.all.write = !silenced;
    }
    var spyJailed = r && r.id === 'spy' && night && (myJail(room, p.id) || {}).target === p.id;   // 감옥에 갇힌 정보원은 그날 밤 마피아 대화를 못 들음 (원작)
    if (chat && ingame && (isMafia(p) || (r && r.id === 'spy' && p.alive && !spyJailed))) {
      rights.mafia.read = true; rights.mafia.write = isMafia(p) && pal && night;
    }
    if (chat && ingame && isMason(p)) { rights.mason.read = true; rights.mason.write = pal && night; }
    var J = myJail(room, p.id);   // 감옥: 가둔 사람과 갇힌 사람만, 그날 밤에만
    if (night && J && pal) { rights.jail.read = true; rights.jail.write = true; }   // 음성 모드여도 감옥 대화는 채팅으로 (밤에는 말할 수 없으므로)
    if (ingame && r && r.anonSpeak) { rights.anon.read = true; rights.anon.write = pal && night; }
    if (chat && ingame && isCult(p)) { rights.cult.read = true; rights.cult.write = pal && night; }
    var NY = room.nymph;   // 님프: 현혹한 다음 날, 그 사람 이름으로 전체 채팅
    if (chat && NY && NY.by === p.id && NY.day === room.dayNo && pal && day && room.phase !== 'defense') { rights.voice.read = true; rights.voice.write = true; }
    rights.dead.read = !pal || room.phase === 'end';
    rights.dead.write = !pal && ingame;
    return rights;
  }
  // 채팅 도배 막기: 한 사람이 1초에 2개까지 (귓속말 포함)
  var CHAT_PER_SEC = 2;
  function rateCheck(p, now) {
    if (!p) return;
    p.chatTs = (p.chatTs || []).filter(function (t) { return now - t < 1000 && t <= now; });
    if (p.chatTs.length >= CHAT_PER_SEC) err('chat_fast');
    p.chatTs.push(now);
  }
  function say(room, p, ch, text, now, isHost) {
    text = String(text == null ? '' : text).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, MAX_MSG);
    if (!text) err('empty');
    var rt = chatRights(room, p, isHost && !p, now);
    if (!rt[ch] || !rt[ch].write) err(p && isSilenced(room, p) ? 'silenced' : 'no_chat');
    rateCheck(p, now);
    var msg = { n: ++room.seq, at: now, day: room.dayNo, text: text, ch: ch };
    if (ch === 'anon') msg.anon = true; else msg.pid = p ? p.id : 'host';
    if (ch === 'voice') { msg.pid = room.nymph.target; msg.ch = 'all'; msg.voiceBy = p.id; ch = 'all'; }
    if (p && room.phase === 'night' && ch === 'anon') crime(room, p.id, 'disturbing');
    if (p && room.phase === 'night' && ch === 'mason' && p.role === 'masonLeader') crime(room, p.id, 'conspiracy');
    if (ch === 'jail' && p) { var MJ = myJail(room, p.id); msg.jail = MJ.by; msg.jk = MJ.kind; }
    pushCap(room.chat[ch] = room.chat[ch] || [], msg, MAX_CHAT);
  }
  // 귓속말: 낮 동안 살아 있는 두 사람끼리. 협박당하면 못 함. (방장 사회자는 모두 볼 수 있음)
  function wkey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function canWhisper(room, p) { return !!p && p.alive && DAY_PHASES.indexOf(room.phase) >= 0 && !isSilenced(room, p); }
  function whisper(room, p, to, text, now) {
    rateCheck(p, now);
    text = String(text == null ? '' : text).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, MAX_MSG);
    if (!text) err('empty');
    if (p && isSilenced(room, p)) err('silenced');
    if (!canWhisper(room, p)) err('no_chat');
    var t = byPid(room, to); if (!t || !t.alive || t === p) err('target');
    var k = wkey(p.id, t.id);
    if (!room.whispers) room.whispers = {};
    if (!room.whispers[k]) room.whispers[k] = [];
    pushCap(room.whispers[k], { n: ++room.seq, at: now, day: room.dayNo, pid: p.id, text: text }, MAX_WHISPER);
    if (room.settings.whisperNotice) announce(room, nm(p) + '이(가) ' + nm(t) + '에게 귓속말을 했습니다.', now, 'whisper');
  }
  // 유언: 밤에도 고칠 수 있다. 판정 시점(밤 끝)부터 아침 공개 전까지만 잠근다.
  function setWill(room, p, text) {
    if (!p.alive) err('dead');
    if (['dawn', 'resolve', 'morning'].indexOf(room.phase) >= 0) err('will_locked');
    p.will = String(text == null ? '' : text).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, MAX_WILL);
  }

  /* ── 설정 바꾸기 (대기실, 방장) ──────────────── */
  var TIME_KEYS = ['nick', 'day', 'vote', 'defense', 'judgment', 'lastwords', 'farewell', 'night'];
  function cleanRoomName(t) { return String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24); }
  function updateSettings(room, patch) {
    if (room.phase !== 'lobby' && room.phase !== 'end') err('started');
    var s = room.settings;
    // 방 이름, 공개 여부는 설정 출처(세이브 슬롯)와 상관없음
    if (patch.roomName != null) { var rn = cleanRoomName(patch.roomName); if (rn) room.name = rn; }
    if (patch.private != null) room.private = !!patch.private;
    var keys = Object.keys(patch).filter(function (k) { return ['roomName', 'private', 'preset'].indexOf(k) < 0; });
    if (keys.length) s.preset = typeof patch.preset === 'string' && patch.preset ? String(patch.preset).slice(0, 30) : '커스텀';
    if (patch.talk && patch.talk !== s.talk) applyPreset(s, patch.talk);
    if (patch.progress && ['auto', 'semi', 'manual'].indexOf(patch.progress) >= 0) s.progress = patch.progress;
    if (patch.startPhase === 'day' || patch.startPhase === 'night') s.startPhase = patch.startPhase;
    if (patch.maxPlayers) s.maxPlayers = Math.max(3, Math.min(15, +patch.maxPlayers | 0));
    ['nicknames', 'revealRoleOnDeath', 'anonymousVote', 'deadSeeRoles', 'deadlockRule', 'firstDayVote', 'whisperNotice', 'nkInNeSlot', 'hostPlays', 'countRoles']
      .forEach(function (k) { if (typeof patch[k] === 'boolean') s[k] = patch[k]; });
    if (patch.times) TIME_KEYS.forEach(function (k) { if (patch.times[k] != null) s.times[k] = Math.max(3, Math.min(600, +patch.times[k] | 0)); });
    if (Array.isArray(patch.disabledRoles)) s.disabledRoles = patch.disabledRoles.filter(function (x) { return Roles.byId[x]; });
    if (patch.slots === null) s.slots = null;
    else if (Array.isArray(patch.slots)) { var ok = patch.slots.map(String).filter(function (x) { return x === 'any' || x === 'anySafe' || x === 'neutral' || Roles.byId[x] || /^(cat|fac):/.test(x); }).slice(0, 15); s.slots = ok.length ? ok : null; }
    if (patch.roleOpts && typeof patch.roleOpts === 'object') {
      Object.keys(patch.roleOpts).forEach(function (id) {
        var r = Roles.byId[id]; if (!r) return;
        var cur = s.roleOpts[id] || {}, inc = patch.roleOpts[id] || {};
        r.opts.forEach(function (o) {
          if (!(o.k in inc)) return;
          if (o.t === 'b') cur[o.k] = !!inc[o.k];
          else cur[o.k] = Math.max(o.min, Math.min(o.max, +inc[o.k] | 0));
        });
        s.roleOpts[id] = cur;
      });
    }
    if (patch.randomExclude && typeof patch.randomExclude === 'object') {
      if (!s.randomExclude) s.randomExclude = {};
      Object.keys(RANDOM_EXCLUDE).forEach(function (k) {
        if (Array.isArray(patch.randomExclude[k])) s.randomExclude[k] = patch.randomExclude[k].filter(function (c) { return RANDOM_EXCLUDE[k].indexOf(c) >= 0; });
      });
    }
    if (patch.slotWeights && typeof patch.slotWeights === 'object') {
      if (!s.slotWeights) s.slotWeights = {};
      Object.keys(patch.slotWeights).forEach(function (sl) {
        if (WEIGHT_SLOTS.indexOf(sl) < 0) return;
        var cur = s.slotWeights[sl] || {}, inc = patch.slotWeights[sl] || {};
        Object.keys(inc).forEach(function (id) { if (Roles.byId[id]) cur[id] = Math.max(0, Math.min(4, +inc[id] | 0)); });
        s.slotWeights[sl] = cur;
      });
    }
    if (patch.resetRoleOpts) { s.roleOpts = {}; s.randomExclude = { 'fac:town': [], 'fac:mafia': [], 'neutral': [], 'any': [] }; s.slotWeights = {}; }
    if (s.progress === 'manual') s.hostPlays = false;
  }

  /* ── 한 번의 요청 처리 (서버·데모 공용 입구) ──────── */
  // actor: { pid: 'p3' 또는 null, host: true/false }
  // 방장: 방장 토큰을 가진 사람, 또는 방장이 나가서 방장을 넘겨받은 사람(자리 기준)
  function isHostActor(room, actor) { return !!actor.host || (!!room.hostByPid && !!actor.pid && actor.pid === room.hostPid); }
  function act(room, actor, op, a, now, rng) {
    rng = rng || Math.random; a = a || {};
    var p = actor.pid ? byPid(room, actor.pid) : null;
    var host = isHostActor(room, actor);
    function needHost() { if (!host) err('host'); }
    function needPlayer() { if (!p) err('auth'); }
    switch (op) {
      case 'settings': needHost(); updateSettings(room, a); syncHostPlayer(room); break;
      case 'kick': needHost(); if (room.phase !== 'lobby') err('started'); if (a.pid && a.pid === room.hostPid) err('target');
        room.players = room.players.filter(function (q) { return q.id !== a.pid; }); room.players.forEach(function (q, i) { q.seat = i + 1; q.color = i % COLORS; }); break;
      case 'giveHost': needHost(); giveHost(room, actor, p, a.pid, now); break;
      case 'allowRejoin': needHost(); var q = byPid(room, a.pid); if (!q) err('target'); room.rejoin[q.name] = true; break;
      case 'start': needHost(); syncHostPlayer(room); countdown(room, now, rng); break;
      case 'cancelStart': needHost(); if (room.phase !== 'lobby' || !room.countdown) err('phase');
        delete room.countdown; room.phaseEndsAt = null;
        room.log = room.log.filter(function (x) { return !(x.kind === 'count' && x.at > now); });   // 아직 안 나온 숫자는 지움
        announce(room, '시작이 취소되었습니다.', now, 'warn'); break;
      case 'startNow': needHost(); syncHostPlayer(room); start(room, now, rng); break;   // 시험, 데모용 (카운트다운 없이)
      case 'lobby': needHost(); if (room.phase !== 'end') err('phase'); toLobby(room, now); break;
      case 'next': needHost(); if (room.phase === 'lobby' || room.phase === 'end') err('phase'); advance(room, now, rng, true); break;
      case 'publish': needHost(); publish(room, now, rng); break;
      case 'nick': needPlayer(); setNick(room, p, a.name, now, rng, a.colors); break;
      case 'vote': needPlayer(); castVote(room, p, a.target, now, rng); break;
      case 'verdict': needPlayer(); castVerdict(room, p, a.v, now); maybeEarlyJudgment(room, now, rng); break;
      case 'execMethod': needPlayer(); chooseMethod(room, p, String(a.method || '')); break;
      case 'night': needPlayer(); nightAct(room, p, a.targets, now, a.alt); break;
      case 'chat': say(room, p, a.ch, a.text, now, host); break;
      case 'will': needPlayer(); setWill(room, p, a.text); break;
      case 'whisper': needPlayer(); whisper(room, p, a.to, a.text, now); break;
      case 'dayAbility': needPlayer(); dayAbility(room, p, a.kind, now, rng, a.target); break;
      case 'leave': if (!p && !host) err('auth'); leave(room, p, now, host); break;
      case 'suicide': needPlayer(); setSuicide(room, p, !!a.on, now); break;
      default: err('op');
    }
    if (p && p.away && op !== 'leave') setAway(room, p, false, now);   // 무언가 했으면 돌아온 것
    touch(room, now);
  }
  // 게임 시작 버튼: 대기실 채팅에 (6명 미만이면 보상 없음 안내) → 3, 2, 1 → 시작. 시작할 수 없는 설정이면 바로 알려 준다
  var COUNT_MS = 1000;
  function countdown(room, now, rng) {
    if (room.phase !== 'lobby') err('started');
    if (room.countdown) err('phase');
    start(clone(room), now, Math.random);   // 미리 시험 (게임에 쓸 rng 는 건드리지 않음): 인원, 슬롯 문제는 카운트다운 전에 오류로
    if (room.players.length < Texts.REWARD.minPlayers) announce(room, '5인 이하의 게임은 재화를 지급하지 않습니다.', now, 'warn');
    [3, 2, 1].forEach(function (k, i) { announce(room, String(k), now + i * COUNT_MS, 'count'); });
    room.countdown = now + 3 * COUNT_MS; room.phaseEndsAt = room.countdown;
  }
  // 게임이 끝난 뒤 같은 사람들로 대기실로 돌아가기
  function toLobby(room, now) {
    room.players = room.players.filter(function (q) { return !q.left && !q.away; });   // 결과 화면에서 나간 사람, 게임 중 탈주한 사람은 빠짐
    room.players.forEach(function (q) { delete q.away; delete q.left; });
    room.phase = 'lobby'; room.phaseEndsAt = null; room.dayNo = 0; room.usedSlots = null; room.result = null;
    room.players.forEach(function (p, i) { p.alive = true; p.role = null; p.nick = null; p.seat = i + 1; p.color = i % COLORS; });
    room.chat = { all: [], mafia: [], anon: [], dead: [], mason: [], jail: [] }; room.whispers = {}; room.log = []; room.marks = []; room.notes = [];
    room.feats = {}; room.featN = {};   // 이번 판 특수 업적 (판이 끝나면 계정에 기록)
  }
  // 방장이 플레이어가 아닌 설정이면 방장 자리 빼기
  function syncHostPlayer(room) {
    if (room.hostByPid) { room.settings.hostPlays = true; return; }   // 넘겨받은 방장은 자리로 방장이므로 플레이어에서 빠질 수 없음
    if (!room.settings.hostPlays && room.hostPid) {
      room.players = room.players.filter(function (q) { return q.id !== room.hostPid; });
      room.players.forEach(function (q, i) { q.seat = i + 1; });
      room.hostPid = null;
    }
  }
  // 자동 진행: 찬반을 모두 냈으면 바로 결과
  function maybeEarlyJudgment(room, now, rng) {
    if (room.settings.progress !== 'auto' || room.phase !== 'judgment') return;
    var voters = alive(room).filter(function (q) { return q.id !== room.trial.target; });
    if (voters.every(function (q) { return room.trial.verdicts[q.id]; })) endJudgment(room, now, rng);
  }

  // 시간 확인: 완전 자동에서만 스스로 넘어간다. 넘어갔으면 true.
  function tick(room, now, rng) {
    rng = rng || Math.random;
    var auto = room.settings.progress === 'auto';
    var moved = false, guard = 0;
    if (room.phase === 'lobby' && room.countdown && now >= room.countdown) {   // 카운트다운 끝: 시작
      var at0 = room.countdown; delete room.countdown; room.phaseEndsAt = null; moved = true;
      try { start(room, at0, rng); } catch (e) { announce(room, '게임을 시작할 수 없습니다. 인원이나 직업 슬롯을 확인하세요.', now, 'warn'); }
    }
    // 능력 적용 시간은 연출이라 진행 방식과 상관없이 시간이 되면 넘어간다
    while (room.phaseEndsAt && now >= room.phaseEndsAt && room.phase !== 'end' && room.phase !== 'lobby' && (auto || room.phase === 'resolve' || room.phase === 'morning' || room.phase === 'execute') && guard++ < 10) {
      var at = room.phaseEndsAt; advance(room, at, rng, false); moved = true;
    }
    if (moved) touch(room, now);
    return moved;
  }

  /* ── 화면용 보기 ─────────────────────────── */
  function view(room, actor, now) {
    var p = actor.pid ? byPid(room, actor.pid) : null;
    actor = { pid: actor.pid, host: isHostActor(room, actor) };
    var hostOnly = !!actor.host && !p;  // 플레이하지 않는 사회자: 모두 봄
    var s = room.settings, end = room.phase === 'end', lobby = room.phase === 'lobby';
    var meAlive = p ? seenAlive(p, now) : false;   // 밤에 죽었어도 능력 적용 시간에 공개되기 전까지는 산 사람으로 보임
    var seeAll = end || hostOnly || (p && !meAlive && s.deadSeeRoles);
    // 이름 보이기: 살아 있는 사람에게는 닉네임만, 죽은 사람·사회자·게임 끝에는 닉네임(원래 이름)
    var showReal = lobby || end || hostOnly || (p && !meAlive);
    var court = courtToday(room) ? room.court : null;
    function dn(q) {
      if (!q) return '?';
      if (lobby || !q.nick) return q.name;
      return showReal ? q.nick + '(' + q.name + ')' : q.nick;
    }
    function msgView(m) {
      if (m.mark) { var mo = { n: m.n, day: m.day, mark: m.mark, text: m.text }; if (m.by) mo.by = m.by; return mo; }
      var o = { n: m.n, day: m.day, text: m.text, at: m.at };
      if (m.anon) { o.name = '익명'; o.anon = true; } else if (m.pid === 'host') o.name = '사회자'; else {
        var q = byPid(room, m.pid);
        // 부패한 재판 중 전체 채팅: 판사·포고꾼은 "재판관", 나머지는 이름을 가림
        if (court && m.ch === 'all' && m.n > court.n && !end && !hostOnly) {
          var judge = q && (q.role === 'judge' || q.role === 'crier');
          o.anon = true; o.court = judge ? 'judge' : 'anon'; o.name = judge ? '재판관' : '익명';
          if (p && m.pid === p.id) o.pid = m.pid;
          return o;
        }
        // 감옥 채팅에서 간수는 "간수"로만 보인다
        if (m.ch === 'jail' && m.pid === m.jail && !end && !hostOnly && !(p && m.pid === p.id)) { o.anon = true; o.name = Texts.RESULT.jailName[m.jk] || '간수'; return o; }
        o.pid = m.pid; o.name = dn(q); if (q) o.color = q.color;
      }
      return o;
    }
    function merge(lists, limit) {
      var all = [].concat.apply([], lists).sort(function (a, b) { return a.n - b.n; });
      return all.slice(-limit).map(msgView);
    }
    var team = [];
    if (p && p.role && (isMafia(p) || isCult(p))) {
      team = room.players.filter(function (q) { return q !== p && (isMafia(p) ? isMafia(q) : isCult(q)); })
        .map(function (q) { return { id: q.id, name: dn(q), role: roleView(room, q), alive: seenAlive(q, now), pick: (room.night && room.night.actions[q.id] && ['mafiaKill', 'convert'].indexOf(room.night.actions[q.id].kind) >= 0) ? room.night.actions[q.id].targets[0] : null }; });
    } else if (p && isMason(p)) {   // 비밀조합원끼리 서로 안다
      team = room.players.filter(function (q) { return q !== p && isMason(q); })
        .map(function (q) { return { id: q.id, name: dn(q), role: roleView(room, q), alive: seenAlive(q, now), pick: null }; });
    }
    var teamName = !p || !p.role ? null : (isMafia(p) || isCult(p)) ? (isMafia(p) ? '마피아' : '이교도') : isMason(p) ? '비밀조합' : null;
    var tl = (room.phase === 'vote') ? tally(room) : null;
    var anonVote = isAnonVote(room);
    var rights = chatRights(room, p, hostOnly, now);
    var marks = room.marks;
    // 가운데 채팅: 전체 채팅 + 익명 발언 + 알림 + 구분선을 시간순으로
    var shownLog = room.log.filter(function (x) { return !x.at || x.at <= now; });
    var nickLog = room.phase === 'nick' ? shownLog.filter(function (x) { return x.kind === 'arrive'; }).map(function (x) { return { n: x.n, text: x.text }; }) : null;   // 능력 적용 메시지는 정해진 시각에 하나씩
    shownLog = shownLog.filter(function (x) { return x.phase !== 'nick' || x.kind === 'warn' || x.kind === 'sys'; });   // 닉네임 단계 알림(설정 안내, 입장)은 게임 채팅에 넣지 않음
    var feedLists = [marks, shownLog.map(function (x) { return { n: x.n, day: x.day, mark: 'log-' + (x.kind || 'sys'), text: x.text, by: x.by }; }), room.chat.anon];
    if (s.talk === 'chat' || lobby || end) feedLists.push(room.chat.all);
    if (p) feedLists.push(room.notes.filter(function (x) { return x.to === p.id && (!x.at || x.at <= now); }).map(function (x) { return { n: x.n, day: x.day, mark: 'log-me', text: x.text }; }));
    var chats = { all: merge(feedLists, 160) };
    var myNotes = p ? feedLists[feedLists.length - 1] : [];   // 나만 보는 문구는 세력 채팅에도
    if (rights.mafia.read) chats.mafia = merge([marks, room.chat.mafia].concat(p ? [myNotes] : []), 120);
    if (rights.cult.read) chats.cult = merge([marks, room.chat.cult || []].concat(p ? [myNotes] : []), 120);
    if (rights.voice.read) chats.voice = merge([marks, room.chat.all], 120);
    if (rights.mason.read) chats.mason = merge([marks, room.chat.mason || []].concat(p ? [myNotes] : []), 120);
    if (rights.jail.read) { var VJ = p ? myJail(room, p.id) : null; chats.jail = merge([(room.chat.jail || []).filter(function (m) { return !VJ || m.jail === VJ.by; })], 60); }
    if (rights.anon.read) chats.anon = merge([marks, room.chat.anon], 120);
    if (rights.dead.read) chats.dead = merge([marks, room.chat.dead], 120);
    var me = null;
    if (p) {
      me = {
        id: p.id, name: dn(p), realName: p.name, nick: p.nick || null, nickReady: !!p.nickReady, alive: meAlive, seat: p.seat, will: p.will, color: p.color,
        acct: !!p.acct, reward: room.rewards && room.rewards[p.id] || null,
        execTarget: p.role === 'executioner' && p.execTarget ? p.execTarget : null,
        roulette: (function () {   // 무덤의 러시안 룰렛: 총알 위치는 보내지 않음
          var R = room.roulette || {}, cur = R.rounds && R.rounds[p.id], can = !p.alive && !!p.acct && ['lobby', 'nick', 'end'].indexOf(room.phase) < 0;
          if (!can && !R.last) return null;
          return { can: can, pool: R.pool || 0, net: (R.net && R.net[p.id]) || 0, last: (R.last && R.last[p.id]) || null,
            round: cur ? { bet: cur.bet, pulls: cur.pulls } : null, rule: Texts.ROULETTE };
        })(),
        execMethods: execMethods(p).map(function (m) { return { id: m, name: Texts.EXEC.METHODS[m].name }; }), execDefault: p.execDefault || 'hang',
        role: p.role ? roleView(room, p) : null,
        silenced: !!(p.role && isSilenced(room, p)), team: team, teamName: teamName,
        myPick: (room.night && room.night.actions[p.id]) ? room.night.actions[p.id].targets[0] : null,
        myPicks: (room.night && room.night.actions[p.id]) ? room.night.actions[p.id].targets.slice() : [],
        jailed: (function () { var J = myJail(room, p.id); return J ? (J.target === p.id ? 'me' : J.target) : null; })(),
        myJail: (room.jailPicks || {})[p.id] && room.jailPicks[p.id].day === room.dayNo ? room.jailPicks[p.id].target : null,
        myKind: (room.night && room.night.actions[p.id]) ? room.night.actions[p.id].kind : null,
        canNight: !!nightSpec(room, p),
        act: actButton(room, p),
        myVote: room.votes[p.id] || null,
        myVerdict: room.trial && room.trial.verdicts[p.id] || null,
        willLocked: ['dawn', 'resolve', 'morning'].indexOf(room.phase) >= 0,
        dayAbility: dayAbilityInfo(room, p),
        suicide: canSuicide(room, p) ? { set: p.suicideNight === room.nights } : (p.alive && room.phase === 'night' ? { from: SUICIDE_FROM_NIGHT, night: room.nights || 0 } : null),
        away: !!p.away,
        fx: (room.fx || []).filter(function (x) { return x.pid === p.id && x.at <= now; }).slice(-10),
        notes: room.notes.filter(function (x) { return x.to === p.id && (!x.at || x.at <= now); }).slice(-30)
      };
    }
    // 귓속말: 내가 낀 대화만 (사회자는 전부)
    var whispers = [];
    Object.keys(room.whispers || {}).forEach(function (k) {
      var ids = k.split('|');
      if (!hostOnly && !(p && ids.indexOf(p.id) >= 0)) return;
      var other = p ? (ids[0] === p.id ? ids[1] : ids[0]) : null;
      whispers.push({ key: k, with: other, between: ids, msgs: room.whispers[k].slice(-60).map(msgView) });
    });
    var slots = currentSlots(room);
    return {
      ok: true, code: room.code, ver: room.ver, now: now, phase: room.phase, phaseName: PHASE_NAME[room.phase],
      stage: stageOf(room), dayNo: room.dayNo, endsAt: room.phaseEndsAt, deadlockDay: room.deadlockDay, noVoteToday: noVoteToday(room), gameNo: room.gameNo || 0,
      settings: clone(s), isHost: !!actor.host, hostPid: room.hostPid || null, countdown: room.countdown || null, roomName: room.name, private: !!room.private, hostName: room.hostName, preset: s.preset || '커스텀', hostPlays: s.hostPlays,
      players: room.players.map(function (q) {
        var vis = seenAlive(q, now);
        var o = { id: q.id, name: dn(q), seat: q.seat, alive: vis, color: q.color, away: vis && q.away ? true : undefined, left: q.left ? true : undefined, nickColors: q.nick ? q.nickColors || null : null, nickFx: q.nickFx || null };
        // 계정 칭호는 대기실과 게임 끝에만 (게임 중에 보이면 닉네임 뒤의 사람을 알 수 있음)
        if (room.phase === 'lobby' || room.phase === 'end') { if (q.title) o.title = q.title; if (q.titles && q.titles.length) o.titles = q.titles.slice(); }
        if (q.role && ((shownRole(q, now) && (vis ? q.alive : true)) || seeAll || (p && q.id === p.id))) o.role = roleView(room, q);
        if (!vis) o.deathDay = q.deathDay;
        if (room.phase === 'nick') o.nickReady = !!q.nickReady;
        return o;
      }),
      me: me,
      vote: tl ? { need: need(room), counts: tl.counts, ballots: anonVote ? null : clone(room.votes), noSkip: room.deadlockDay } : null,
      trial: room.trial ? { target: room.trial.target, done: Object.keys(room.trial.verdicts).length } : null,
      chats: chats, rights: rights, whispers: whispers, canWhisper: canWhisper(room, p),
      // 묘지: 죽음이 공개된 사람만, 죽은 순서대로
      graveyard: room.players.filter(function (q) { return !seenAlive(q, now); }).sort(function (a, b) { return a.deathAt - b.deathAt; }).map(function (q) {
        return { id: q.id, name: dn(q), color: q.color, when: q.deathNight ? q.deathNight + '일차 밤' : q.deathDay + '일차 저녁',
          cause: graveCause(q), story: deathStory(q),
          will: hasWill(q) ? q.will : null, willFx: hasWill(q) ? q.willFx || null : null,
          role: (shownRole(q, now) || seeAll) ? roleView(room, q) : null };
      }),
      events: (room.events || []).filter(function (x) { return x.at <= now; }).slice(-10),
      morning: (room.morning || []).filter(function (x) { return x.at <= now; }),
      exec: room.exec ? { target: room.exec.target, cause: room.exec.cause, method: room.exec.method } : null,
      arrivals: nickLog, nickColors: NICK_COLORS,
      court: !!court, groupLynch: groupLynchToday(room) ? { left: room.groupLynch.left } : null, anonVote: anonVote,
      pending: (actor.host && room.phase === 'dawn' && room.resolve) ? (hostOnly ? { steps: room.resolve.map(function (st) { return { lines: st.lines || [], fx: (st.fx || []).map(function (f) { return { name: dn(byPid(room, f.pid)), text: Texts.fxText(f.fx) }; }) }; }) } : { waiting: true }) : null,
      nightActions: hostOnly && room.night ? room.night.actions : null,
      slots: slots,                                   // 원작처럼 이번 판 직업 구성(슬롯)은 모두에게 공개
      slotDone: s.countRoles ? countSlots(room, slots, now, seeAll) : null,   // 초보 모드 직업 카운팅
      possibleRoles: possibleRoles(slots, s),         // 직업 도감: 이번 판에 나올 수 있는 직업
      result: room.result ? { group: room.result.group, ending: room.result.ending || null, groupName: room.result.groupName, reason: room.result.reason, winners: room.result.winners } : null,
      // 판이 끝나면 모두의 재화 획득량 (계정 없는 손님은 acct: false, 보상 없는 판은 모두 0)
      rewards: room.phase === 'end' && room.settled === room.gameNo ? room.players.map(function (q) { var r = room.rewards && room.rewards[q.id]; return { id: q.id, acct: !!q.acct, total: r ? r.total : 0 }; }) : null
    };
  }
  function shownRole(q, now) { return q.revealed && (!q.revealAt || now >= q.revealAt); }   // 처형된 사람 직업은 공개 팝업 때부터
  function roleView(room, q) { var r = roleOf(q); return { id: r.id, name: r.name, faction: r.faction, factionName: Roles.FACTION_NAME[r.faction] + (r.cult ? '(이교)' : '') }; }

  // 나중 시각(at)으로 잡아 둔 사건·알림(처형 묘사, 직업 공개)이 막 보이기 시작했는지. 그동안은 ver가 같아도 새 화면을 보내야 한다
  // 로비의 공개 방 목록에 보일 요약 (비공개 방은 서버가 목록에서 뺀다)
  function summary(room, now) {
    var hp = room.hostPid && room.players.filter(function (q) { return q.id === room.hostPid && !q.left; })[0];   // 지금 방장 (넘겨받았으면 그 사람)
    return { code: room.code, name: room.name || (room.hostName || '방장') + '의 방', host: (hp && hp.name) || room.hostName || '방장', players: room.players.filter(function (q) { return !q.left; }).length, max: room.settings.maxPlayers,
      preset: room.settings.preset || '커스텀', phase: room.phase === 'lobby' ? (room.countdown ? 'starting' : 'lobby') : room.phase === 'end' ? 'end' : 'playing', private: !!room.private, at: now };
  }
  // 사형대에 오른 사람(변론, 찬반, 처형): 그 사람이 꾸민 배너(캐릭터, 얼굴, 펫, 거점, 풍경)를 모두에게. 테마는 넣지 않는다
  function stageOf(room) {
    if (['defense', 'judgment', 'sentence', 'lastwords', 'farewell', 'execute'].indexOf(room.phase) < 0) return null;
    var pid = (room.trial && room.trial.target) || (room.exec && room.exec.target); if (!pid) return null;
    var p = byPid(room, pid); if (!p) return null;
    var b = p.banner || {}, look = {}; ['hat', 'outfit', 'face', 'pet', 'base', 'scene'].forEach(function (k) { if (typeof b[k] === 'string') look[k] = b[k]; });
    return { pid: pid, look: look };
  }
  function timed(room, now, seenAt) {
    var lo = seenAt ? Math.max(+seenAt, room.at || 0) : Math.max(room.at || 0, now - 4000);
    var near = function (x) { return x.at && x.at <= now && x.at > lo; };   // 마지막 변경 뒤에야 보이기 시작한 것만
    return (room.events || []).some(near) || (room.log || []).slice(-30).some(near);
  }
  return {
    defaultSettings: defaultSettings, defaultSlots: defaultSlots, newRoom: newRoom, join: join, act: act, tick: tick, view: view,
    timed: timed, summary: summary, presence: presence, presenceDue: presenceDue, AWAY_MS: AWAY_MS, nightSpec: nightSpec, resolveSlots: resolveSlots, candidates: candidates, RANDOM_EXCLUDE: RANDOM_EXCLUDE, WEIGHT: WEIGHT, WEIGHT_SLOTS: WEIGHT_SLOTS, weightOf: weightOf, possibleRoles: possibleRoles, PHASE_NAME: PHASE_NAME, Roles: Roles, Texts: Texts, FX_MS: FX_MS,
    _i: { checkWin: checkWin, kill: kill, tiebreak: tiebreak }
  };
})();
if (typeof module !== 'undefined') module.exports = MafiaEngine;


;if (typeof window !== 'undefined') (window.MAFIA_BUILDS = window.MAFIA_BUILDS || {})['engine'] = 'b671ed0d';
