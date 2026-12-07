/* 계정과 재화 (서버 Apps Script와 데모가 함께 쓰는 규칙)
 * - 저장소는 바깥에서 넣어 준다: 서버는 구글 시트, 데모는 브라우저 저장소.
 *   store = { all(): [계정], put(계정), log(기록 줄 배열) }
 * - 계정: { id, nick, nickChanges, coins, games, wins, survived, owned: [아이템 id], inv: { 소모품: 개수 }, title, nickFx, bg, exec, joined, last, pwHash, salt, tokens: [토큰 해시] }
 * - 아이디(로그인용)는 본인만 본다. 남에게는 닉네임만 보인다 (아이디를 알면 로그인 시도로 계정을 잠글 수 있으니).
 * - 관리자: store.admins() 가 돌려주는 아이디 목록 (서버는 스크립트 속성 ADMIN_IDS)
 * - 아이템 종류(kind)마다 쓰고 있는 것 하나: title 칭호, nickFx 닉네임 효과, bg 배경
 * - 비밀번호와 로그인 토큰은 해시만 저장한다. sha(문자열) → 16진 문자열 함수도 바깥에서 넣어 준다.
 * - 보상 숫자와 상점 목록은 texts.js 의 REWARD, SHOP 표에서 고친다.
 */
var MafiaAccounts = (function (Roles, Texts) {
  var ID_RE = /^[0-9A-Za-z가-힣_]{2,12}$/;
  var MAX_TOKENS = 5;   // 한 계정으로 로그인해 둘 수 있는 기기 수

  function err(code) { var e = new Error(code); e.code = code; throw e; }
  function byId(store, id) { return store.all().filter(function (a) { return a.id === id; })[0] || null; }
  function pwHash(sha, salt, pw) { var h = salt + ':' + pw; for (var i = 0; i < 300; i++) h = sha(salt + h); return h; }   // 여러 번 돌려 추측을 느리게
  function issue(acc, sha, rand) {
    var tk = rand();
    acc.tokens = [sha('tk:' + tk)].concat(acc.tokens || []).slice(0, MAX_TOKENS);
    return tk;
  }
  var FREE_NICK_CHANGES = 1;   // 닉네임은 한 번까지 무료로 바꿈. 그 뒤로는 닉네임 변경권
  function nickTaken(store, nick, me) { var n = nick.toLowerCase(); return store.all().some(function (a) { return a !== me && String(a.nick || a.id).toLowerCase() === n; }); }
  function checkNick(store, nick, me) {
    nick = String(nick || '').trim();
    if (!ID_RE.test(nick)) err('acct_nick');
    if (nickTaken(store, nick, me)) err('acct_nick_taken');
    return nick;
  }
  function checkPw(pw) { pw = String(pw || ''); if (pw.length < 4 || pw.length > 32) err('acct_pw'); return pw; }
  function register(store, id, pw, nick, now, sha, rand) {
    id = String(id || '').trim(); pw = checkPw(pw);
    if (!ID_RE.test(id)) err('acct_id');
    if (store.all().some(function (a) { return a.id.toLowerCase() === id.toLowerCase(); })) err('acct_taken');
    nick = checkNick(store, nick, null);
    var salt = rand();
    var acc = { id: id, nick: nick, nickChanges: 0, xp: 0, createdAt: Date.now(), coins: 0, games: 0, wins: 0, survived: 0, owned: [], inv: {}, title: '', nickFx: '', bg: '', exec: '', hat: '', outfit: '', base: '', scene: '', joined: now, last: '', pwHash: pwHash(sha, salt, pw), salt: salt, tokens: [] };
    var tk = issue(acc, sha, rand);
    store.put(acc);
    return { token: tk, account: pub(acc, store) };
  }
  // 닉네임 바꾸기: 처음 한 번은 무료, 그 뒤로는 닉네임 변경권 하나씩
  function changeNick(store, acc, nick) {
    nick = checkNick(store, nick, acc);
    if (nick === acc.nick) err('acct_nick_same');
    acc.inv = acc.inv || {};
    var have = Math.max(0, Math.floor(+acc.inv.nickTicket || 0));   // 이상한 값(음수, 글자)은 0으로
    var free = (+acc.nickChanges || 0) < FREE_NICK_CHANGES;          // 무료 변경이 남았으면 그것부터 (변경권은 그대로)
    if (!free && have < 1) err('acct_nick_ticket');
    acc.inv.nickTicket = free ? have : have - 1;
    if (!acc.inv.nickTicket) delete acc.inv.nickTicket;
    acc.nick = nick; acc.nickChanges = (+acc.nickChanges || 0) + 1;
    store.put(acc); return pub(acc, store);
  }
  // 비밀번호 바꾸기: 지금 비밀번호 확인, 다른 기기의 로그인은 모두 끊고 이 기기만 새 토큰
  function changePw(store, acc, oldPw, newPw, sha, rand) {
    if (pwHash(sha, acc.salt, String(oldPw || '')) !== acc.pwHash) err('acct_login');
    newPw = checkPw(newPw);
    acc.salt = rand(); acc.pwHash = pwHash(sha, acc.salt, newPw); acc.tokens = [];
    var tk = issue(acc, sha, rand); store.put(acc);
    return { token: tk, account: pub(acc, store) };
  }
  function isAdmin(store, acc) { var L = store && store.admins ? store.admins() : []; return !!acc && L.some(function (x) { return String(x).toLowerCase() === acc.id.toLowerCase(); }); }
  function login(store, id, pw, sha, rand) {
    var acc = store.all().filter(function (a) { return a.id.toLowerCase() === String(id || '').trim().toLowerCase(); })[0];
    if (!acc || pwHash(sha, acc.salt, String(pw || '')) !== acc.pwHash) err('acct_login');
    var tk = issue(acc, sha, rand); migrateTitles(acc); store.put(acc);
    return { token: tk, account: pub(acc, store) };
  }
  function byToken(store, token, sha) {
    if (!token) return null;
    var h = sha('tk:' + token);
    var a = store.all().filter(function (a) { return (a.tokens || []).indexOf(h) >= 0; })[0] || null;
    if (a && migrateTitles(a)) store.put(a);
    return a;
  }
  /* 칭호: 상점에서 사지 않고, 달성한 업적이나 직업별 10승으로 얻는다. 대기실에서만 닉네임 앞에 보임
   * acc.title = 업적 id 또는 'rt_직업' (그 직업으로 10번 이긴 칭호). acc.rwc = 직업별 승리 수, acc.titleGrants = 관리자가 준 직업 칭호 */
  var ROLE_TITLE_WINS = 10;
  // 예전에 상점에서 팔던 칭호: 산 사람에게 값을 돌려주고 칭호란에서 뺀다
  var LEGACY_TITLES = { t_rookie: 30, t_liar: 60, t_survivor: 80, t_judge: 120, t_shadow: 200, t_legend: 400, t_night: 50, t_sharp: 90, t_silent: 140, t_reverse: 300, t_roadkill: 300,
    t_veteran: 300, t_doctor: 300, t_hell: 300, t_leather: 300, t_birth: 300 };
  function migrateTitles(a) {
    var own = a.owned || [], back = 0, keep = own.filter(function (x) { if (LEGACY_TITLES[x] != null) { back += LEGACY_TITLES[x]; return false; } return true; });
    var badTitle = !!a.title && !titleName(a, a.title);
    if (keep.length === own.length && !badTitle) return false;
    a.owned = keep; a.coins = (a.coins || 0) + back; if (back) a.titleRefund = (a.titleRefund || 0) + back;
    if (badTitle) a.title = '';
    return true;
  }
  // 업적 칭호 이름: 직업 첫 승리 업적은 그 직업 이름 그대로 (예: "이교도"), 나머지는 업적 이름
  function achTitle(x) { if (!x) return ''; if (x.kind === 'role') { var r = Roles.byId[x.id.slice(2)]; if (r) return r.name; } return x.name; }
  function roleTitleName(role) { var r = Roles.byId[role]; return r ? (Texts.ROLE_TITLES[role] || r.name) : ''; }
  function titleEarned(a, id) {
    if (!id) return false;
    if (id.indexOf('rt_') === 0) { var role = id.slice(3); return !!Roles.byId[role] && (((a.rwc || {})[role] || 0) >= ROLE_TITLE_WINS || (a.titleGrants || []).indexOf(id) >= 0); }
    return (a.ach || []).indexOf(id) >= 0 && !!achById(id);
  }
  function titleName(a, id) {
    if (!titleEarned(a, id)) return '';
    if (id.indexOf('rt_') === 0) return roleTitleName(id.slice(3));
    return achTitle(achById(id));
  }
  function titleList(a) {
    var L = (a.ach || []).filter(function (id) { return achById(id); }).map(function (id) { return { id: id, name: achTitle(achById(id)) }; });
    Roles.list.forEach(function (r) { var id = 'rt_' + r.id; if (titleEarned(a, id)) L.push({ id: id, name: roleTitleName(r.id), role: true }); });
    return L;
  }
  function setTitle(store, acc, id) {
    id = id || '';
    if (id && !titleEarned(acc, id)) err('title_locked');
    acc.title = id; store.put(acc); return pub(acc, store);
  }
  function ackRefund(store, acc) { acc.titleRefund = 0; store.put(acc); return pub(acc, store); }
  function logout(store, token, sha) {
    var acc = byToken(store, token, sha); if (!acc) return;
    var h = sha('tk:' + token); acc.tokens = acc.tokens.filter(function (x) { return x !== h; }); store.put(acc);
  }
  // 남에게 보여도 되는 것만
  var KINDS = ['nickFx', 'bg', 'exec', 'hat', 'outfit', 'base', 'scene', 'will', 'pet', 'face'];   // exec: 시간 안에 고르지 않았을 때 쓸 기본 처형 방식
  // 본인에게만 (아이디 포함)
  // 레벨: 판, 승리, 생존으로 쌓는 경험치 (나중에 따로 저장할 때까지 임시 계산)
  // 경험치 = 판이 끝나서 받은 재화 (미션 보상, 그 밖에 판 밖에서 받은 재화는 빼고). xp 칸이 없던 예전 계정은 판, 승리, 생존으로 한 번 환산
  function oldXp(a) { return (+a.games || 0) * 10 + (+a.wins || 0) * 20 + (+a.survived || 0) * 5; }
  function xpOf(a) { return a.xp === undefined || a.xp === null || a.xp === '' ? oldXp(a) : +a.xp || 0; }
  function level(a) {
    var xp = xpOf(a), lv = 1, need = 60;
    while (xp >= need) { xp -= need; lv++; need = 60 + (lv - 1) * 40; }
    return { level: lv, xp: xp, xpNext: need };
  }
  function pub(a, store) { var L = level(a); return { level: L.level, xp: L.xp, xpNext: L.xpNext, hat: a.hat || '', outfit: a.outfit || '', base: a.base || '', scene: a.scene || '', will: a.will || '', pet: a.pet || '', face: a.face || '', ach: (a.ach || []).slice(), rw: (a.rw || []).slice(), rwc: Object.assign({}, a.rwc || {}), titleName: titleName(a, a.title), titles: titleList(a), titleRefund: a.titleRefund || 0, id: a.id, nick: a.nick || a.id, nickFree: Math.max(0, FREE_NICK_CHANGES - (+a.nickChanges || 0)), inv: (function (o) { var r = {}; Object.keys(o || {}).forEach(function (k) { var v = Math.max(0, Math.floor(+o[k] || 0)); if (v) r[k] = v; }); return r; })(a.inv), admin: isAdmin(store, a) || undefined, coins: a.coins, games: a.games, wins: a.wins, survived: a.survived, owned: (a.owned || []).slice(), title: a.title || '', nickFx: a.nickFx || '', bg: a.bg || '', exec: a.exec || '' }; }
  function item(id) { return Texts.SHOP.filter(function (x) { return x.id === id; })[0] || null; }
  function buy(store, acc, itemId) {
    var it = item(itemId); if (!it) err('shop_item');
    if (!it.consumable && (acc.owned || []).indexOf(it.id) >= 0) err('shop_owned');
    if (it.req && (acc.ach || []).indexOf(it.req) < 0) err('shop_locked');   // 업적을 달성해야 살 수 있는 상품
    if (acc.coins < it.price) err('shop_coins');
    acc.coins -= it.price;
    if (it.consumable) { acc.inv = acc.inv || {}; acc.inv[it.fx] = (acc.inv[it.fx] || 0) + 1; }   // 소모품(닉네임 변경권 등)은 여러 개
    else acc.owned = (acc.owned || []).concat(it.id);
    store.put(acc); return pub(acc, store);
  }
  // 아이템 쓰기 / 벗기 (같은 종류는 하나만)
  function equip(store, acc, itemId, kind) {
    if (!itemId) { if (KINDS.indexOf(kind) < 0) err('shop_item'); acc[kind] = ''; store.put(acc); return pub(acc, store); }   // 벗기 (기본으로)
    var it = item(itemId); if (!it || it.consumable || (acc.owned || []).indexOf(it.id) < 0) err('shop_item');
    acc[it.kind] = it.id;
    store.put(acc); return pub(acc, store);
  }
  function rank(store) {
    return store.all().slice().sort(function (a, b) { return b.coins - a.coins || b.wins - a.wins; }).slice(0, 20)
      .map(function (a) { return { nick: a.nick || a.id, title: titleName(a, a.title), coins: a.coins, games: a.games, wins: a.wins }; });   // 순위표에는 아이디 없이
  }
  // 게임 안에서 보일 꾸미기 (칭호 이름, 닉네임 효과 이름)
  function look(acc) {
    var f = item(acc.nickFx), e = item(acc.exec);
    var execOwned = (acc.owned || []).map(item).filter(function (x) { return x && x.kind === 'exec'; }).map(function (x) { return x.fx; });
    var titles = titleList(acc).map(function (x) { return x.name; });   // 가진 칭호 모두 (대기실에서 이름을 누르면 보임)
    var w = item(acc.will);
    var banner = {}; ['hat', 'outfit', 'face', 'pet', 'base', 'scene'].forEach(function (k) { var it = item(acc[k]); if (it && it.fx) banner[k] = it.fx; });   // 사형대에 오르면 모두에게 보일 배너 (테마는 넣지 않음)
    return { banner: banner, nick: acc.nick || acc.id, willFx: w ? w.fx : '', title: titleName(acc, acc.title), titles: titles, nickFx: f ? f.fx : '', execOwned: execOwned, execDefault: e ? e.fx : 'hang' };
  }
  // 판이 끝났을 때 보상 계산: 계정이 연결된 참가자만
  // 6명 이상, 5분 이상 진행한 판만. 인원 보너스: 5명 넘는 한 명마다 10% 더 (15명이면 200%)
  function eligible(room, now) {
    var R = Texts.REWARD, mins = ((room.result && room.result.at) || now || 0) - (room.startedAt || 0);
    return room.players.length >= R.minPlayers && !!room.startedAt && mins >= R.minMinutes * 60000;
  }
  var XP_PARTS = ['join', 'win', 'survive', 'faction', 'bonus'];   // 경험치가 되는 보상 항목
  function rewards(room, now) {
    var R = Texts.REWARD, res = room.result; if (!res || !eligible(room, now)) return [];
    var mult = 1 + R.perPlayer * Math.max(0, room.players.length - R.basePlayers);
    return room.players.filter(function (p) { return p.acct; }).map(function (p) {
      var won = res.winners.indexOf(p.id) >= 0, role = p.startRole || p.role;
      var parts = { join: R.join, win: won ? R.win : 0, survive: p.alive ? R.survive : 0 };
      var raw = parts.join + parts.win + parts.survive, fac = (Roles.byId[p.role] || Roles.byId[role] || {}).faction, fm = (R.factionMult || {})[fac] || 1;
      parts.faction = Math.round(parts.win * fm) - parts.win; parts.facPct = Math.round(fm * 100);   // 세력 배율: 승리 보상에만 (시민 100%, 마피아 150%, 중립 선 130%, 중립 악 150%, 중립 살인 300%)
      var base = raw + parts.faction, total = Math.round(base * mult);
      parts.bonus = total - base; parts.pct = Math.round(mult * 100);
      var xp = XP_PARTS.reduce(function (n, k) { return n + (+parts[k] || 0); }, 0);
      return { pid: p.id, acct: p.acct, won: won, alive: p.alive, role: p.role, parts: parts, total: total, xp: xp };
    });
  }
  /* 러시안 룰렛 (무덤): room.roulette = { pool: 모인 수수료, rounds: { pid: { bet, fee, pulls, bullet } }, last: { pid: 마지막 결과 }, net: { pid: 이번 판 손익 } }
   * 총알 위치는 방에만 있고 화면에는 보내지 않는다. 판돈은 거는 순간 계정에서 빠지므로 나가도 되돌릴 수 없다 */
  function mult(pulls) { var C = Texts.ROULETTE.chambers; return pulls ? C / (C - pulls) : 1; }
  function rlLog(room, now, text) { var c = room.chat.dead = room.chat.dead || []; c.push({ n: ++room.seq, at: now, day: room.dayNo, text: text, mark: 'log-roulette' }); if (c.length > 300) c.shift(); }
  function roulette(store, room, pid, args, now, rnd) {
    var R0 = Texts.ROULETTE, p = room.players.filter(function (q) { return q.id === pid; })[0];
    if (!p) err('auth');
    if (['lobby', 'nick', 'end'].indexOf(room.phase) >= 0 || !room.startedAt) err('rl_phase');
    if (p.alive) err('rl_alive');
    var acc = p.acct && byId(store, p.acct); if (!acc) err('rl_guest');
    var R = room.roulette = room.roulette || { pool: 0, rounds: {}, last: {}, net: {} }, cur = R.rounds[pid], what = args && args.do, tk = '[[p:' + pid + ']]';
    var net = function (n) { R.net[pid] = (R.net[pid] || 0) + n; };
    if (what === 'bet') {
      if (cur) err('rl_busy');
      var bet = Math.floor(+args.bet || 0); if (bet < R0.min || bet > R0.max) err('rl_bet');
      var fee = Math.floor(bet * R0.fee); if (acc.coins < bet + fee) err('shop_coins');
      acc.coins -= bet + fee; R.pool += fee; net(-(bet + fee));
      R.rounds[pid] = { bet: bet, fee: fee, pulls: 0, bullet: 1 + Math.floor((rnd || Math.random)() * R0.chambers) % R0.chambers };
      R.last[pid] = { kind: 'bet', bet: bet, fee: fee, at: now };
    } else if (what === 'pull') {
      if (!cur) err('rl_none');
      cur.pulls++;
      if (cur.pulls === cur.bullet) { delete R.rounds[pid]; R.last[pid] = { kind: 'bang', bet: cur.bet, pulls: cur.pulls, at: now }; rlLog(room, now, tk + '님이 러시안 룰렛에서 ' + cur.pulls + '번째에 총알을 맞고 ' + cur.bet + '을(를) 잃었습니다.'); }
      else if (cur.pulls >= R0.chambers - 1) what = 'cash';   // 남은 칸에 총알이 있으니 자동으로 받기
      else R.last[pid] = { kind: 'safe', bet: cur.bet, pulls: cur.pulls, at: now };
    } else if (what !== 'cash') err('rl_do');
    if (what === 'cash') {
      cur = R.rounds[pid]; if (!cur || !cur.pulls) err('rl_none');
      var pay = Math.floor(cur.bet * mult(cur.pulls));
      acc.coins += pay; net(pay); delete R.rounds[pid];
      R.last[pid] = { kind: 'cash', bet: cur.bet, pulls: cur.pulls, pay: pay, at: now };
      rlLog(room, now, tk + '님이 러시안 룰렛에서 ' + cur.pulls + '번 버티고 ' + pay + '을(를) 받았습니다. (판돈 ' + cur.bet + ')');
    }
    room.ver++; room.at = now; store.put(acc);
    return pub(acc, store);
  }
  // 판이 끝날 때: 아직 진행 중인 룰렛은 그때 배당으로 받기(한 번도 안 당겼으면 판돈만 돌려줌, 수수료는 그대로), 모인 수수료는 산 계정 플레이어에게 나눔
  function rouletteEnd(store, room, now) {
    var R = room.roulette; if (!R) return { share: 0, n: 0, pool: 0 };
    Object.keys(R.rounds || {}).forEach(function (pid) {
      var cur = R.rounds[pid], p = room.players.filter(function (q) { return q.id === pid; })[0], acc = p && p.acct && byId(store, p.acct); if (!acc) return;
      var pay = Math.floor(cur.bet * mult(cur.pulls)); acc.coins += pay; R.net[pid] = (R.net[pid] || 0) + pay; store.put(acc);
      rlLog(room, now, '[[p:' + pid + ']]님의 러시안 룰렛이 게임 종료로 끝나 ' + pay + '을(를) 받았습니다.');
    });
    R.rounds = {};
    var surv = room.players.filter(function (p) { return p.alive && p.acct; }), share = surv.length ? Math.floor(R.pool / surv.length) : 0;
    return { share: share, n: surv.length, pool: R.pool, surv: surv };
  }

  /* 업적: 직업마다 첫 승리, 분류(시민 조사직 등)의 직업으로 모두 한 번씩 승리, 세력(시민, 마피아, 중립) 전체, 모든 직업, 특수 상황
   * acc.rw = 이겨 본 직업 id 목록, acc.ach = 달성한 업적 id 목록. 보상 재화는 달성하는 순간 한 번 */
  var ACH = null;
  function achList() {
    if (ACH) return ACH;
    var T = Texts.ACH_TEXT, RW = Texts.ACH_REWARD, L = [], all = Roles.list.map(function (r) { return r.id; });
    var has = function (f, c) { return Roles.list.filter(function (r) { return r.faction === f && (!c || r.cats.indexOf(c) >= 0); }).map(function (r) { return r.id; }); };
    Roles.list.forEach(function (r) { L.push({ id: 'r_' + r.id, kind: 'role', group: r.faction, name: Texts.fill(T.role, { 직업: r.name }), desc: Texts.fill(T.roleDesc, { 직업: r.name }), reward: RW.role, roles: [r.id] }); });
    [['town', 'admin'], ['town', 'invest'], ['town', 'protect'], ['town', 'killing'], ['town', 'power'], ['mafia', 'killing'], ['mafia', 'support'], ['mafia', 'deception'], ['nb'], ['ne'], ['nk'], ['cult']].forEach(function (g) {
      var ids = g[0] === 'cult' ? Roles.list.filter(function (r) { return r.cult; }).map(function (r) { return r.id; }) : has(g[0], g[1]);
      var nm = g[0] === 'cult' ? '이교도' : g[1] ? Roles.FACTION_NAME[g[0]] + ' ' + Roles.CAT_NAME[g[1]] : Roles.FACTION_NAME[g[0]];
      L.push({ id: 'g_' + g.join('_'), kind: 'group', group: g[0] === 'cult' ? 'ne' : g[0], name: Texts.fill(T.group, { 분류: nm }), desc: Texts.fill(T.groupDesc, { 분류: nm, 수: ids.length }), reward: RW.group, roles: ids });
    });
    [['town', '시민 세력', has('town')], ['mafia', '마피아 세력', has('mafia')], ['neutral', '중립', has('nb').concat(has('ne'), has('nk'))]].forEach(function (f) {
      L.push({ id: 'f_' + f[0], kind: 'faction', group: f[0], name: Texts.fill(T.faction, { 세력: f[1] }), desc: Texts.fill(T.factionDesc, { 세력: f[1], 수: f[2].length }), reward: RW.faction, roles: f[2] });
    });
    L.push({ id: 'all', kind: 'all', group: 'all', name: T.all, desc: Texts.fill(T.allDesc, { 수: all.length }), reward: RW.all, roles: all });
    Texts.ACH_SPECIAL.forEach(function (x) { L.push({ id: x.id, kind: 'special', group: 'special', name: x.name, desc: x.desc, reward: x.reward }); });
    Texts.ACH_SOLO.forEach(function (x) { var r = Roles.byId[x.role]; if (r) L.push({ id: 'solo_' + x.role, kind: 'solo', group: r.faction, name: x.name, desc: x.desc, reward: x.reward }); });
    return (ACH = L);
  }
  function achById(id) { return achList().filter(function (x) { return x.id === id; })[0] || null; }
  function achCheck(acc, role, won, feats) {
    acc.rw = acc.rw || []; acc.ach = acc.ach || [];
    if (won && role && acc.rw.indexOf(role) < 0) acc.rw.push(role);
    if (won && role) { acc.rwc = acc.rwc || {}; acc.rwc[role] = (acc.rwc[role] || 0) + 1; }   // 직업별 승리 수 (10승이면 그 직업 칭호)
    var got = [];
    achList().forEach(function (x) {
      if (acc.ach.indexOf(x.id) >= 0) return;
      var ok = x.kind === 'special' || x.kind === 'solo' ? (feats || []).indexOf(x.id) >= 0 : x.roles.every(function (r) { return acc.rw.indexOf(r) >= 0; });
      if (ok) { acc.ach.push(x.id); got.push(x); }
    });
    return got;
  }
  // 다른 사람의 업적 보기 (대기실): 닉네임, 레벨, 업적, 이겨 본 직업
  function profile(store, id) {
    var a = byId(store, id); if (!a) err('acct_none');
    var L = level(a);
    return { nick: a.nick || a.id, level: L.level, title: titleName(a, a.title), games: a.games || 0, wins: a.wins || 0, ach: (a.ach || []).slice(), rw: (a.rw || []).slice() };
  }

  /* 관리자: 계정 목록, 자세히 보기, 재화 조정, 업적과 칭호 부여 (업적 보상 재화는 부여하는 순간 들어감) */
  function adminList(store) {
    return store.all().map(function (a) { var L = level(a); return { id: a.id, nick: a.nick || a.id, level: L.level, coins: a.coins || 0, games: a.games || 0, wins: a.wins || 0, ach: (a.ach || []).length, joined: a.joined || '', last: a.last || '' }; })
      .sort(function (x, y) { return y.games - x.games || (x.nick < y.nick ? -1 : 1); });
  }
  function adminDetail(store, id) {
    var a = byId(store, id); if (!a) err('acct_none');
    var L = level(a), titles = titleList(a);
    return { id: a.id, nick: a.nick || a.id, level: L.level, xp: L.xp, coins: a.coins || 0, games: a.games || 0, wins: a.wins || 0, survived: a.survived || 0,
      joined: a.joined || '', last: a.last || '', title: titleName(a, a.title), titles: titles, rwc: Object.assign({}, a.rwc || {}), ach: (a.ach || []).slice(), rw: (a.rw || []).slice(), owned: (a.owned || []).length, admin: isAdmin(store, a) || false };
  }
  function adminCoins(store, id, mode, n) {
    var a = byId(store, id); if (!a) err('acct_none');
    n = Math.floor(+n); if (!isFinite(n)) err('admin_value');
    a.coins = Math.max(0, mode === 'set' ? n : (a.coins || 0) + n); store.put(a);
    return adminDetail(store, id);
  }
  function adminGrant(store, id, achIds, titleIds) {
    var a = byId(store, id); if (!a) err('acct_none');
    a.ach = a.ach || []; a.owned = a.owned || [];
    var gotCoins = 0, got = [];
    (achIds || []).forEach(function (x) { var d = achById(x); if (d && a.ach.indexOf(x) < 0) { a.ach.push(x); gotCoins += d.reward; got.push(x); } });
    a.titleGrants = a.titleGrants || [];
    (titleIds || []).forEach(function (x) { if (/^rt_/.test(x) && Roles.byId[x.slice(3)] && a.titleGrants.indexOf(x) < 0) a.titleGrants.push(x); });   // 관리자가 직업 칭호를 줌
    a.coins = (a.coins || 0) + gotCoins; store.put(a);
    return { detail: adminDetail(store, id), coins: gotCoins, ach: got };
  }
  function settle(store, room, now, dateText) {
    if (room.phase !== 'end' || !room.result || room.settled === room.gameNo) return [];
    var list = rewards(room, now), rows = [], RL = rouletteEnd(store, room, now);
    // 러시안 룰렛 수수료 정산: 기본 생존비에 더해 (+n). 경험치에는 넣지 않는다
    if (RL.share) RL.surv.forEach(function (p) {
      var r = list.filter(function (x) { return x.pid === p.id; })[0];
      if (r) { r.parts.roulette = RL.share; r.total += RL.share; }
      else list.push({ pid: p.id, acct: p.acct, won: room.result.winners.indexOf(p.id) >= 0, alive: true, role: p.role, parts: { roulette: RL.share }, total: RL.share, xp: 0, only: true });
    });
    if (!eligible(room, now) && room.players.some(function (p) { return p.acct; }))
      room.log.push({ n: ++room.seq, at: now, day: room.dayNo, phase: 'end', kind: 'reward', text: Texts.REWARD_NONE });
    list.forEach(function (r) {
      var acc = byId(store, r.acct); if (!acc) return;
      if (r.only) { acc.coins += r.total; store.put(acc); r.coins = acc.coins; return; }   // 보상 없는 판: 룰렛 수수료만
      acc.xp = xpOf(acc) + r.xp;
      acc.coins += r.total; acc.games++; if (r.won) acc.wins++; if (r.alive) acc.survived++; acc.last = dateText;
      misTrack(acc, r.role, r.won, r.alive, now);
      var fs = ((room.feats || {})[r.pid] || []).slice();
      if (r.won && room.result && !room.result.group && Texts.ACH_SOLO.some(function (x) { return x.role === r.role; })) fs.push('solo_' + r.role);   // 대립 세력 없이 끝난 판에서 이긴 중립 선, 중립 악: 단독 승리
      r.ach = achCheck(acc, r.role, r.won, fs);   // 새로 달성한 업적 (보상 재화는 바로 더함)
      r.ach.forEach(function (x) { acc.coins += x.reward; });
      store.put(acc);
      var p = room.players.filter(function (q) { return q.id === r.pid; })[0];
      rows.push([dateText, room.code, room.gameNo || 1, acc.id, p.nick || p.name, (Roles.byId[r.role] || {}).name || '', r.won ? '승리' : '패배', r.alive ? '생존' : '사망', r.total, acc.coins]);
      r.coins = acc.coins;
    });
    if (rows.length) store.log(rows);
    room.settled = room.gameNo;
    room.rewards = {}; list.forEach(function (r) { room.rewards[r.pid] = { parts: r.parts, total: r.total, coins: r.coins, xp: r.xp, ach: (r.ach || []).map(function (x) { return x.id; }) }; });
    list.forEach(function (r) {   // 나만 보는 알림
      if (r.only) { room.notes.push({ n: ++room.seq, at: now, day: room.dayNo, to: r.pid, text: Texts.fill(Texts.ROULETTE_TEXT, { 수수료: RL.share, 모인: RL.pool, 인원: RL.n }) + ' 지금 ' + r.coins + '개.' }); return; }
      var P = r.parts, t = Texts.fill(Texts.REWARD_TEXT, { 세력: P.facPct, 세력보너스: P.faction, 경험치: r.xp, 합계: r.total, 참가: P.join, 승리: P.win, 생존: P.survive, 인원: P.pct, 보너스: P.bonus, 보유: r.coins });
      if (P.roulette) t += ' ' + Texts.fill(Texts.ROULETTE_TEXT, { 수수료: P.roulette, 모인: RL.pool, 인원: RL.n });
      room.notes.push({ n: ++room.seq, at: now, day: room.dayNo, to: r.pid, text: t });
      (r.ach || []).forEach(function (x) { room.notes.push({ n: ++room.seq, at: now, day: room.dayNo, to: r.pid, text: Texts.fill(Texts.ACH_TEXT.got, { 업적: x.name, 재화: x.reward }) }); });
    });
    list.forEach(function (r) {   // 모두에게: 누가 재화를 얼마나 받았는지
      room.log.push({ n: ++room.seq, at: now, day: room.dayNo, phase: 'end', kind: 'reward', text: '[[p:' + r.pid + ']]님이 재화를 ' + r.total + ' 받았습니다.' });
    });
    list.forEach(function (r) {   // 모두에게: 누가 어떤 업적을 달성해 재화를 얼마나 받았는지
      (r.ach || []).forEach(function (x) { room.log.push({ n: ++room.seq, at: now, day: room.dayNo, phase: 'end', kind: 'reward', text: Texts.fill(Texts.ACH_TEXT.all_got, { 이름: '[[p:' + r.pid + ']]', 업적: x.name, 재화: x.reward }) }); });
    });
    return list;
  }
  /* 미션: acc.mis = { day: 'YYYY-MM-DD', week: 'YYYY-MM-DD'(그 주 월요일), d: { id: [진행, 받음] }, w: [[id, 진행, 받음] x3], rr: '마지막 새로 고침한 날' }
   * 날짜는 한국 시각 기준. 새로 고침은 주간 미션 아무거나 하루에 한 번, 누른 미션 하나만 같은 세력의 다른 미션으로 */
  var KST = 9 * 3600000, DAY = 86400000;
  function dayKey(now) { return new Date(now + KST).toISOString().slice(0, 10); }
  function weekStart(now) { var t = Math.floor((now + KST) / DAY) * DAY, wd = (new Date(t).getUTCDay() + 6) % 7; return t - wd * DAY; }   // 그 주 월요일 0시 (한국 시각을 UTC 숫자로)
  function weekKey(now) { return new Date(weekStart(now)).toISOString().slice(0, 10); }
  var M = Texts.MISSIONS, FACS = ['town', 'mafia', 'neutral'];
  function mdef(id) { if (!id) return null; var d = M.daily.filter(function (x) { return x.id === id; })[0]; if (d) return d; var r = null; FACS.forEach(function (f) { M.weekly[f].forEach(function (x) { if (x.id === id) r = x; }); }); return r; }
  function facOf(id) { var r = null; FACS.forEach(function (f) { if (M.weekly[f].some(function (x) { return x.id === id; })) r = f; }); return r; }
  function pick(list, not, rnd) { var c = list.filter(function (x) { return not.indexOf(x.id) < 0; }); return c[Math.floor((rnd || Math.random)() * c.length) % c.length]; }
  // 날, 주가 바뀌었으면 새로. 바뀌었으면 true
  function misFresh(acc, now, rnd) {
    var m = acc.mis && typeof acc.mis === 'object' ? acc.mis : {}, ch = false, dk = dayKey(now), wk = weekKey(now);
    if (m.day !== dk || !m.d) { m.day = dk; m.d = {}; ch = true; }
    if (m.week !== wk || !Array.isArray(m.w) || m.w.length !== 3 || m.w.some(function (x) { return !mdef(x && x[0]); })) { m.week = wk; m.w = FACS.map(function (f) { return [pick(M.weekly[f], [], rnd).id, 0, 0]; }); ch = true; }
    if (acc.mis !== m) { acc.mis = m; ch = true; }
    return ch;
  }
  function misView(acc, now) {
    var m = acc.mis, row = function (def, n, got, fac) { return { id: def.id, name: def.name, goal: def.goal, reward: def.reward, n: Math.min(def.goal, n), done: n >= def.goal, claimed: !!got, fac: fac || null, facName: fac ? M.FAC_NAME[fac] : null }; };
    return {
      daily: M.daily.map(function (def) { var x = m.d[def.id] || [0, 0]; return row(def, def.need === 'attend' ? 1 : x[0], x[1]); }),
      weekly: m.w.map(function (x) { return row(mdef(x[0]), x[1], x[2], facOf(x[0])); }),
      reroll: m.rr !== m.day, dayEnds: weekStart(now) + Math.floor((now + KST - weekStart(now)) / DAY + 1) * DAY - KST, weekEnds: weekStart(now) + 7 * DAY - KST
    };
  }
  function missions(store, acc, now, rnd) { if (misFresh(acc, now, rnd)) store.put(acc); return misView(acc, now); }
  function claimMission(store, acc, id, now) {
    misFresh(acc, now); var m = acc.mis, def = mdef(id); if (!def) err('mis_id');
    var reward = def.reward;
    if (M.daily.indexOf(def) >= 0) {
      var x = m.d[id] || [0, 0]; if (x[1]) err('mis_claimed');
      if (def.need !== 'attend' && x[0] < def.goal) err('mis_not_done');
      m.d[id] = [def.need === 'attend' ? 1 : x[0], 1];
    } else {
      var w = m.w.filter(function (y) { return y[0] === id; })[0]; if (!w) err('mis_id');
      if (w[2]) err('mis_claimed'); if (w[1] < def.goal) err('mis_not_done');
      w[2] = 1;
    }
    acc.coins = (+acc.coins || 0) + reward; store.put(acc);
    return { account: pub(acc, store), missions: misView(acc, now), reward: reward };
  }
  function rerollMission(store, acc, id, now, rnd) {
    misFresh(acc, now, rnd); var m = acc.mis;
    if (m.rr === m.day) err('mis_reroll_used');
    var i = -1; m.w.forEach(function (y, k) { if (y[0] === id) i = k; }); if (i < 0) err('mis_id');
    if (m.w[i][2]) err('mis_claimed');
    var f = facOf(id); m.w[i] = [pick(M.weekly[f], [id], rnd).id, 0, 0]; m.rr = m.day;
    store.put(acc); return misView(acc, now);
  }
  // 한 판 결과를 미션에 반영 (보상이 나오는 판만 settle 에서 부른다)
  function misTrack(acc, role, won, alive, now) {
    misFresh(acc, now); var R = Roles.byId[role] || {}, fac = R.faction, cats = R.cats || [], m = acc.mis;
    function hits(def) {
      var w = def.who;
      var okWho = !w || (w === 'town' ? fac === 'town' : w === 'notTown' ? !!fac && fac !== 'town' : w === 'neutral' ? fac === 'nb' || fac === 'ne' || fac === 'nk' : fac === w);
      if (!okWho || (def.cat && cats.indexOf(def.cat) < 0)) return false;
      return def.need === 'play' || (def.need === 'win' && won) || (def.need === 'winAlive' && won && alive);
    }
    M.daily.forEach(function (def) { if (def.need === 'attend' || !hits(def)) return; var x = m.d[def.id] || [0, 0]; if (!x[1]) m.d[def.id] = [Math.min(def.goal, x[0] + 1), x[1]]; });
    m.w.forEach(function (x) { var def = mdef(x[0]); if (!x[2] && hits(def)) x[1] = Math.min(def.goal, x[1] + 1); });
  }
  // 여러 개 한꺼번에 사기: 재화가 모두 될 때만, 이미 가진 것은 건너뜀
  function buyMany(store, acc, ids) {
    var list = (ids || []).map(item).filter(function (it, i, a) { return it && a.indexOf(it) === i && (it.consumable || (acc.owned || []).indexOf(it.id) < 0) && (!it.req || (acc.ach || []).indexOf(it.req) >= 0); });
    if (!list.length) err('shop_item');
    var sum = list.reduce(function (s, it) { return s + it.price; }, 0); if (acc.coins < sum) err('shop_coins');
    list.forEach(function (it) { acc.coins -= it.price; if (it.consumable) { acc.inv = acc.inv || {}; acc.inv[it.fx] = (acc.inv[it.fx] || 0) + 1; } else acc.owned = (acc.owned || []).concat(it.id); });
    store.put(acc); return pub(acc, store);
  }
  return { achTitle: achTitle, setTitle: setTitle, ackRefund: ackRefund, titleList: titleList, titleName: titleName, roleTitleName: roleTitleName, ROLE_TITLE_WINS: ROLE_TITLE_WINS, migrateTitles: migrateTitles, adminList: adminList, adminDetail: adminDetail, adminCoins: adminCoins, adminGrant: adminGrant, achList: achList, achById: achById, achCheck: achCheck, profile: profile, roulette: roulette, rouletteMult: mult, missions: missions, claimMission: claimMission, rerollMission: rerollMission, misTrack: misTrack, dayKey: dayKey, weekKey: weekKey, buyMany: buyMany, level: level, register: register, login: login, logout: logout, byToken: byToken, pub: pub, changeNick: changeNick, changePw: changePw, isAdmin: isAdmin, buy: buy, equip: equip, rank: rank, look: look, rewards: rewards, eligible: eligible, settle: settle, item: item };
})(typeof MafiaRoles !== 'undefined' ? MafiaRoles : require('./roles.js'), typeof MafiaTexts !== 'undefined' ? MafiaTexts : require('./texts.js'));

/* 버그 제보 (서버와 데모가 함께 쓰는 규칙)
 * store = { all(): [제보], add(제보), put(제보) }
 * 제보: { no, at, nick, id, title, body, env, status: '미확인' | '검토 중' | '처리됨', report, doneAt }
 * 처리 순서: 관리자가 미확인 제보를 골라 "Claude에게 보낼 묶음"을 복사 → Claude 보고서를 붙여 넣으면 제보마다 보고가 붙어 '검토 중'
 *           → 관리자가 보고를 읽고 최종 확인하면 한꺼번에 '처리됨' (마음에 안 들면 미확인으로 되돌림)
 */
var MafiaBugs = (function () {
  var ST = { NEW: '미확인', REVIEW: '검토 중', DONE: '처리됨' };
  var MAX_TITLE = 60, MAX_BODY = 2000;
  function err(code) { var e = new Error(code); e.code = code; throw e; }
  function clean(t, n) { return String(t == null ? '' : t).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n); }
  function add(store, acc, title, body, env, now, when) {
    title = clean(title, MAX_TITLE); body = clean(String(body || '').replace(/\r/g, ''), MAX_BODY);
    if (title.length < 2) err('bug_title'); if (body.length < 5) err('bug_body');
    var no = store.all().reduce(function (m, b) { return Math.max(m, +b.no || 0); }, 0) + 1;
    var b = { no: no, at: when, nick: acc ? (acc.nick || acc.id) : '손님', id: acc ? acc.id : '', title: title, body: body, env: clean(env, 300), status: ST.NEW, report: '', doneAt: '' };
    store.add(b); return { no: no };
  }
  function list(store) { return store.all().slice().sort(function (a, b) { return b.no - a.no; }); }
  // Claude 에게 보낼 묶음: 이 글을 그대로 복사해 붙여 넣으면 된다
  function bundle(bugs) {
    return ['[마피아 게임 버그 처리 요청]',
      '아래 버그 제보를 읽고, 제보마다 어떻게 처리할지 보고해 줘.',
      '형식: 제보마다 "### #번호 제목" 줄로 시작하고, 그 아래에 판정(수정 / 재현 불가 / 의도된 동작 / 중복 / 추가 정보 필요), 원인 추정, 처리 방법을 적어 줘.',
      '보고서를 관리자 페이지에 붙여 넣으면 번호별로 나뉘어 들어간다. 실제 코드 수정은 내가 최종 확인한 뒤에 따로 부탁할게.', ''].concat(bugs.map(function (b) {
      return '### #' + b.no + ' ' + b.title + '\n제보: ' + b.at + ', ' + b.nick + (b.env ? '\n환경: ' + b.env : '') + '\n\n' + b.body + '\n';
    })).join('\n');
  }
  // 붙여 넣은 보고서를 번호별로 나눈다: { 번호: 보고 }
  function parse(text) {
    var out = {}, re = /^#{2,4}\s*#?(\d+)[^\n]*\n?/gm, m, marks = [];
    text = String(text || '');
    while ((m = re.exec(text))) marks.push({ no: +m[1], start: m.index, body: re.lastIndex });
    marks.forEach(function (k, i) { out[k.no] = text.slice(k.start, i + 1 < marks.length ? marks[i + 1].start : text.length).trim(); });
    return out;
  }
  // 보고서 붙이기 → 검토 중. 미확인이나 검토 중인 것만
  function attach(store, text) {
    var R = parse(text), done = [];
    store.all().forEach(function (b) { if (R[b.no] && b.status !== ST.DONE) { b.report = clean(R[b.no], 5000); b.status = ST.REVIEW; store.put(b); done.push(b.no); } });
    if (!done.length) err('bug_report');
    return done;
  }
  function setStatus(store, nos, status, when) {
    if ([ST.NEW, ST.REVIEW, ST.DONE].indexOf(status) < 0) err('bug_status');
    var set = {}; (nos || []).forEach(function (n) { set[+n] = true; }); var n = 0;
    store.all().forEach(function (b) { if (set[b.no]) { b.status = status; b.doneAt = status === ST.DONE ? when : ''; store.put(b); n++; } });
    return n;
  }
  return { ST: ST, add: add, list: list, bundle: bundle, parse: parse, attach: attach, setStatus: setStatus };
})();
MafiaAccounts.Bugs = MafiaBugs;

/* 우편 (서버와 데모가 함께 쓰는 규칙)
 * 우편 저장소 = { all(), add(우편) }. 우편: { no, at(글자 시각), atMs, to: '*'(모두) 또는 '아이디,아이디', from, title, body, coins }
 * 받는 사람마다의 상태는 계정의 mailSt: { 번호: 'r' 읽음 | 'c' 첨부 받음 | 'd' 지움 }
 * 모두에게 보낸 우편은 보낸 때 이미 가입해 있던 계정만 받는다 (createdAt 이 없는 예전 계정은 받음)
 */
var MafiaMail = (function () {
  var MAX_TITLE = 60, MAX_BODY = 2000, MAX_COINS = 100000;
  function err(code) { var e = new Error(code); e.code = code; throw e; }
  function clean(t, n) { return String(t == null ? '' : t).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n); }
  function st(acc) { if (!acc.mailSt || typeof acc.mailSt !== 'object') acc.mailSt = {}; return acc.mailSt; }
  function forMe(m, acc) {
    if (m.to === '*') return !acc.createdAt || !m.atMs || +acc.createdAt <= +m.atMs;
    return String(m.to || '').split(',').indexOf(acc.id) >= 0;
  }
  function mine(store, acc) { var S = st(acc); return store.all().filter(function (m) { return forMe(m, acc) && S[m.no] !== 'd'; }); }
  function view(m, acc) { var f = st(acc)[m.no]; return { no: m.no, at: m.at, from: m.from, title: m.title, body: m.body, coins: +m.coins || 0, read: !!f, claimed: f === 'c', all: m.to === '*' }; }
  function list(store, acc) { return mine(store, acc).sort(function (a, b) { return b.no - a.no; }).map(function (m) { return view(m, acc); }); }
  function unread(store, acc) { var S = st(acc); return mine(store, acc).filter(function (m) { return !S[m.no]; }).length; }
  function find(store, acc, no) { var m = mine(store, acc).filter(function (x) { return x.no === +no; })[0]; if (!m) err('mail_none'); return m; }
  function read(store, accStore, acc, no) { var m = find(store, acc, no), S = st(acc); if (!S[m.no]) { S[m.no] = 'r'; accStore.put(acc); } return view(m, acc); }
  function claim(store, accStore, acc, no) {
    var m = find(store, acc, no), S = st(acc), c = +m.coins || 0;
    if (!c) err('mail_nocoins'); if (S[m.no] === 'c') err('mail_claimed');
    acc.coins = (+acc.coins || 0) + c; S[m.no] = 'c'; accStore.put(acc); return c;
  }
  // 지우기: 받지 않은 첨부 재화가 있으면 먼저 받는다 (잃지 않게)
  function del(store, accStore, acc, no) {
    var m = find(store, acc, no), S = st(acc), got = 0;
    if ((+m.coins || 0) > 0 && S[m.no] !== 'c') { got = +m.coins; acc.coins = (+acc.coins || 0) + got; }
    S[m.no] = 'd'; accStore.put(acc); return got;
  }
  // 관리자가 보내기: to 'all' 이면 모두, 아니면 닉네임 목록. 없는 닉네임이 있으면 보내지 않고 알려 준다
  function send(store, accStore, from, q, nowMs, whenText) {
    var title = clean(q.title, MAX_TITLE), body = clean(String(q.body || '').replace(/\r/g, ''), MAX_BODY), coins = Math.floor(+q.coins || 0);
    if (title.length < 1) err('mail_title'); if (coins < 0 || coins > MAX_COINS) err('mail_coins');
    var to = '*', n = 0, missing = [];
    if (q.to !== 'all') {
      var names = (Array.isArray(q.to) ? q.to : String(q.to || '').split(/[,\s]+/)).map(function (x) { return String(x).trim(); }).filter(Boolean);
      if (!names.length) err('mail_to');
      var ids = [];
      names.forEach(function (nk) {
        var a = accStore.all().filter(function (x) { return String(x.nick || x.id).toLowerCase() === nk.toLowerCase(); })[0];
        if (a) { if (ids.indexOf(a.id) < 0) ids.push(a.id); } else missing.push(nk);
      });
      if (missing.length) return { sent: 0, missing: missing };
      to = ids.join(','); n = ids.length;
    } else n = accStore.all().length;
    var no = store.all().reduce(function (m, x) { return Math.max(m, +x.no || 0); }, 0) + 1;
    store.add({ no: no, at: whenText, atMs: nowMs, to: to, from: from || '운영자', title: title, body: body, coins: coins });
    return { sent: n, missing: [], no: no };
  }
  return { list: list, unread: unread, read: read, claim: claim, del: del, send: send, MAX_COINS: MAX_COINS };
})();
MafiaAccounts.Mail = MafiaMail;
if (typeof module !== 'undefined') module.exports = MafiaAccounts;


;if (typeof window !== 'undefined') (window.MAFIA_BUILDS = window.MAFIA_BUILDS || {})['accounts'] = 'b671ed0d';
