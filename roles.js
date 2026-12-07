/* 직업 목록: 이름, 세력, 분류, 유일 여부, 설명, 직업별 세부 설정 항목
 * 기준: 기획서 "직업 목록" 탭 (한국 서버 -마피아- 나무위키 + 원작 SC2 Mafia)
 * faction: town | mafia | nb(중립 선) | ne(중립 악) | nk(중립 살인)
 * cats: 슬롯 분류 (한 직업이 여러 분류에 걸칠 수 있음)
 * cult: 이교 집단(이교도, 요술사) — 중립 악이지만 승패 판정에서는 따로 한 세력
 * defense: 기본 방어 등급(0 없음, 1 기본, 2 강력, 3 절대) — 한국판 방어 등급
 * opts: 방 설정 "직업별 세부 설정"에 나오는 항목. b(켜고 끄기) 또는 n(숫자, 0 = 무제한)
 *       기본값은 원작 기본값을 따르되, 자료에 없으면 한국판 일반 설정에 맞춤
 * 능력 동작: 모든 직업 구현 (세부 규칙은 engine.js 의 밤 처리 순서 참고).
 */
var MafiaRoles = (function () {
  function b(k, label, def) { return { k: k, t: 'b', label: label, def: !!def }; }
  function n(k, label, def, min, max) { return { k: k, t: 'n', label: label, def: def, min: min, max: max }; }
  var R = [
    // ── 시민 ──
    { id: 'mayor', abbr: '시장', name: '시장', faction: 'town', cats: ['admin'], unique: true, excludes: ['marshal'],
      desc: '낮에 정체를 공개하면 그 뒤로 투표할 때 추가 표를 행사한다.',
      opts: [n('extraVotes', '추가 투표 수', 2, 1, 5), b('healable', '등판 후 의사에게 치료 가능 여부', false), b('loseOnConvert', '개종, 회계당하면 투표권 잃음', true)] },
    { id: 'marshal', abbr: '원수', name: '원수', faction: 'town', cats: ['admin'], unique: true, excludes: ['mayor'],
      desc: '낮에 정체를 공개하고 집단처형을 선포한다. 그날은 과반 득표자가 변론 없이 바로 처형되고, 정한 인원까지 투표가 이어진다.',
      opts: [n('uses', '사용 횟수', 1, 1, 2), n('maxLynch', '하루에 처형 가능 인원', 3, 2, 4), n('extraVotes', '집단처형 날 추가 투표 수', 0, 0, 3)] },
    { id: 'citizen', abbr: '시민', name: '시민', faction: 'town', cats: ['admin'],
      desc: '특별한 능력이 없다. 토론과 투표로 마을을 지킨다.',
      opts: [b('vest', '방탄조끼 1벌', true), b('winDuel', '마피아와 1대1이면 승리', true), b('recruitToMafioso', '영입되면 마피아 일원이 됨', true)] },
    { id: 'masonLeader', abbr: '조장', name: '비밀조합장', faction: 'town', cats: ['admin'], unique: true,
      desc: '밤마다 직업이 "시민"인 사람을 비밀조합원으로 영입한다. 이교 세력을 영입하려 하면 그 사람을 처단한다(기본 공격, 시도만 해도 횟수가 준다). 조합원끼리 밤에 대화한다. 시민, 회계사, 이교도, 요술사 중 하나가 있는 판에만 무작위로 나온다.',
      opts: [n('recruits', '영입 횟수', 2, 0, 4), b('killZealot', '광신도 계열도 제거', true)] },
    { id: 'mason', abbr: '조원', name: '비밀조합원', faction: 'town', cats: ['admin'],
      desc: '비밀조합원끼리 서로 알고 밤에 대화한다. 이교도에게 개종당하지 않는다.',
      opts: [b('promote', '조합장이 없으면 조합장으로 승격', false)] },
    { id: 'crier', abbr: '포고', name: '포고꾼', faction: 'town', cats: ['admin'], unique: true, anonSpeak: true,
      desc: '밤에 익명으로 마을 전체에 말한다. 밤이 시작될 때 마을 소식을 듣는다.', opts: [] },
    { id: 'sheriff', abbr: '보안', name: '보안관', faction: 'town', cats: ['invest'],
      desc: '밤에 한 명을 조사해 수상한지 알아낸다. 수상하면 마피아는 "마피아 세력", 중립 살인직은 그 직업 이름으로 나온다. 어떤 세력을 찾아낼 수 있는지는 설정에 따른다. 검출 면역인 직업은 수상하지 않다고 나온다.',
      opts: [b('findMafia', '마피아 발견', true), b('findSK', '연쇄 살인마 발견', true), b('findArson', '방화범 발견', true), b('findMM', '대량 학살자 발견', true), b('findCult', '이교도 발견', true), b('findElectro', '감전마 발견', true)] },
    { id: 'investigator', abbr: '탐정', name: '탐정', faction: 'town', cats: ['invest'],
      desc: '밤에 한 명이 그날 밤까지 저지른 범죄 목록을 확인한다. 검출 면역인 대상은 범죄가 없다고 나온다.', opts: [b('exactRole', '정확한 직업까지 확인', false)] },
    { id: 'coroner', abbr: '검시', name: '검시관', faction: 'town', cats: ['invest'],
      desc: '밤에 죽은 사람 한 명을 검시한다. 그 사람이 방문한 대상과, 설정에 따라 직업, 유언, 사인, 그 사람을 방문한 직업을 알아낸다.',
      opts: [b('seeWill', '유언 확인', true), b('seeRole', '직업 확인', true), b('seeCause', '사인 확인', true), b('seeVisitors', '방문한 직업 확인', true)] },
    { id: 'detective', abbr: '형사', name: '형사', faction: 'town', cats: ['invest'],
      desc: '밤에 한 명이 누구를 방문했는지 확인한다.', opts: [b('ignoreImmune', '검출 면역 무시', true)] },
    { id: 'lookout', abbr: '감시', name: '감시자', faction: 'town', cats: ['invest'],
      desc: '밤에 한 명의 집을 지켜보고 그 집을 방문한 사람을 모두 확인한다.', opts: [b('ignoreImmune', '검출 면역 무시', true), b('self', '자기 자신 감시 가능', true)] },
    { id: 'doctor', abbr: '의사', name: '의사', faction: 'town', cats: ['protect'],
      desc: '밤에 한 명을 방문해, 공격받으면 살린다. 공격 수가 의사 수보다 많으면 살리지 못한다.',
      opts: [b('selfHeal', '자신 치료 가능', false), b('knowAttacked', '대상이 공격받았는지 알림', true), b('blockConvert', '대상의 개종 막기', false), b('knowConvert', '대상의 개종 알림', false), b('toWitchDoctor', '개종되면 요술사가 됨', false)] },
    { id: 'escort', abbr: '기생', name: '기생', faction: 'town', cats: ['protect'],
      desc: '밤에 한 명을 찾아가 그날 밤 능력을 쓰지 못하게 막는다. 버스기사가 첫 번째로 고른 집을 노리면 버스가 먼저라 자리가 바뀐 사람을 막고, 그 밖의 집(버스기사 자신 포함)을 노리면 버스보다 먼저 막는다.',
      opts: [b('unblockable', '자신은 막히지 않음', false), b('detectImmune', '막기 면역 대상 알아챔', false), b('recruitToConsort', '영입되면 매춘부가 됨', true)] },
    { id: 'busDriver', abbr: '버기', name: '버스기사', faction: 'town', cats: ['protect', 'power'],
      desc: '밤에 두 명의 자리를 바꾼다. 한쪽에게 오는 능력이 다른 쪽에게 간다. 첫 번째로 고른 집은 버스가 먼저 차지하고, 두 번째 집이나 버스기사 자신을 노린 차단은 버스보다 먼저라 막히면 자리를 바꾸지 못한다. 마녀에게 조종당하면 그날 밤 능력이 무효가 된다. 바꾼 탓에 살인직이 자기 공격에 죽으면 로드킬이다.', opts: [b('self', '자기 자신 선택 가능', true)] },
    { id: 'bodyguard', abbr: '경호', name: '경호원', faction: 'town', cats: ['protect', 'killing'],
      desc: '밤에 한 명을 지킨다. 그 사람이 공격받으면 공격자와 싸워 둘 다 죽는다. 자경대원, 조합장의 처단, 퇴역군인의 경계 사격도 막는다. 처형, 자살, 방화, 저주는 막지 못한다.',
      opts: [b('ignoreImmune', '강력한 반격(밤 무적 무시)', true), b('unhealable', '의사에게 치료 받지 못함', true), b('blockConvert', '대상의 개종 막기', false), b('blockRecruit', '대상의 영입 막기', false)] },
    { id: 'vigilante', abbr: '자경', name: '자경대원', faction: 'town', cats: ['killing'],
      desc: '밤에 한 명을 공격한다(기본 공격).', opts: [n('shots', '공격 횟수', 2, 0, 4), b('guiltSuicide', '시민을 쏘면 죄책감에 자살', true), b('firstNight', '첫날 밤에도 공격 가능', false)] },
    { id: 'jailor', abbr: '간수', name: '간수', faction: 'town', cats: ['killing', 'power'],
      desc: '낮에 한 명을 골라 두면, 처형이 없던 날 밤 그 사람을 가두고 능력을 막는다. 갇힌 사람은 그날 밤 기본 방어를 얻지만, 조사 같은 다른 사람의 능력은 그대로 받는다. 갇힌 사람과 익명으로 대화하고, 원하면 처형한다(치료할 수 없음).',
      opts: [n('executions', '처형 횟수', 1, 0, 3), b('firstNight', '첫날 밤에도 처형 가능', false)] },
    { id: 'veteran', abbr: '퇴군', name: '퇴역군인', faction: 'town', cats: ['killing', 'power'],
      desc: '밤에 경계를 서면 그날 강력한 방어를 얻고, 자신을 찾아온 사람을 모두 쏜다. 감시자, 관리인, 기억상실자는 찾아와도 쏘지 않는다.', opts: [n('alerts', '경계 횟수', 2, 0, 3), b('ignoreImmune', '강력한 사격(밤 무적 무시)', false)] },
    { id: 'spy', abbr: '정보', name: '정보원', faction: 'town', cats: ['power'], needs: 'mafia',
      desc: '밤에 마피아의 대화를 엿듣는다. 마피아가 있어야 등장한다.',
      opts: [b('seeTargets', '마피아가 방문한 대상 확인', false), b('seeKill', '마피아가 죽이려는 대상 확인', true)] },
    // ── 마피아 ──
    { id: 'godfather', abbr: '대부', name: '대부', faction: 'mafia', cats: ['killing'], unique: true, mafiaLeader: true, defense: 1,
      desc: '마피아의 지도자. 밤에 마피아 일원과 함께 공격 대상을 고르고, 의견이 갈리면 대부의 선택이 우선이다. 설정에 따라 공격 대신 한 명을 마피아로 영입할 수 있다.',
      opts: [b('recruit', '영입 허용(밤에 1명을 마피아로)', false), n('recruits', '영입 가능 인원', 0, 0, 3), b('nightImmune', '밤 무적(기본 방어)', true), b('unblockable', '능력 차단 무시', false), b('detectImmune', '검출 면역', true), b('killAlone', '마피아 일원 없이 직접 공격', true), b('demote', '혼자 남으면 마피아 일원으로 격하', false)] },
    { id: 'mafioso', abbr: '마일', name: '마피아 일원', faction: 'mafia', cats: ['killing'], mafiaKiller: true, noRandom: true,
      desc: '밤에 한 명을 공격한다. 공격할 수 있는 마피아가 여럿이면 가장 많이 고른 대상을 공격하고, 그 대상을 고른 사람 중 한 명이 실행한다.', opts: [] },
    { id: 'disguiser', abbr: '변장', name: '변장자', faction: 'mafia', cats: ['killing', 'deception'],
      desc: '한 번, 밤에 한 명을 죽이고 그 사람의 신분을 훔친다.', opts: [b('hideRole', '변장 대상의 직업을 감춤', false), b('toMafioso', '혼자 남으면 마피아 일원이 됨', true)] },
    { id: 'kidnapper', abbr: '납치', name: '납치범', faction: 'mafia', cats: ['killing', 'support'],
      desc: '낮에 한 명을 골라 그날 밤 가두고 능력을 막는다. 갇힌 사람과 대화하고, 원하면 처형한다(치료할 수 없음). 낮에 처형이 있었으면 가둘 수 없다.',
      opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), b('kidnapMafia', '마피아도 납치 가능', false), n('executions', '처형 횟수', 1, 0, 3), b('firstNight', '첫날 밤에도 처형 가능', false)] },
    { id: 'consort', abbr: '매춘', name: '매춘부', faction: 'mafia', cats: ['support'],
      desc: '밤에 한 명의 능력을 막는다(마피아의 기생). 버스기사와 겹칠 때의 순서는 기생과 같다.', opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), b('unblockable', '자신은 막히지 않음', false), b('detectImmune', '막기 면역 대상 알아챔', false)] },
    { id: 'consigliere', abbr: '조언', name: '조언자', faction: 'mafia', cats: ['support'],
      desc: '밤에 한 명의 정체를 조사한다.', opts: [b('succeed', '대부가 죽으면 대부를 계승', false), b('exactRole', '정확한 직업 확인', true), b('toMafioso', '혼자 남으면 마피아 일원이 됨', true)] },
    { id: 'blackmailer', abbr: '협박', name: '협박자', faction: 'mafia', cats: ['support'],
      desc: '밤에 한 명을 협박해 다음 날 말하지 못하게 한다.', opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), b('trialTalk', '협박당한 사람도 최후의 변론은 가능', false)] },
    { id: 'agent', abbr: '요원', name: '요원', faction: 'mafia', cats: ['support'],
      desc: '밤에 한 명이 누구를 방문했고 누가 찾아왔는지 확인한다.', opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), n('cooldown', '다시 쓰기까지 쉬는 밤', 1, 0, 2)] },
    { id: 'framer', abbr: '조작', name: '조작자', faction: 'mafia', cats: ['deception'],
      desc: '밤에 한 명을 조작해 조사 결과가 마피아나 중립 악으로 나오게 하고, 범죄 목록을 하나 더한다.',
      opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), b('detectImmune', '검출 면역', false)] },
    { id: 'janitor', abbr: '관리', name: '관리인', faction: 'mafia', cats: ['deception'],
      desc: '밤에 한 명을 정해, 그날 그 사람이 죽으면 직업과 유언을 숨기고 유언을 혼자 본다.',
      opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), n('uses', '사용 횟수', 2, 0, 3)] },
    { id: 'beguiler', abbr: '잠입', name: '잠입자', faction: 'mafia', cats: ['deception'],
      desc: '밤에 한 명 뒤에 숨어, 자신을 찾아오는 사람을 모두 그 사람에게 보낸다.',
      opts: [b('toMafioso', '혼자 남으면 마피아 일원이 됨', true), n('uses', '숨기 횟수', 2, 2, 4), b('targetKnows', '대상이 알아챔', false), b('hideBehindMafia', '마피아 뒤에도 숨을 수 있음', false)] },
    // ── 중립 선 ──
    { id: 'survivor', abbr: '생존', name: '생존자', faction: 'nb', cats: ['nb'],
      desc: '끝까지 살아남으면 승리. 밤에 방탄조끼를 입으면 그날 밤 기본 방어를 얻는다.', opts: [n('vests', '방탄조끼 수', 3, 0, 4)] },
    { id: 'amnesiac', abbr: '기상', name: '기억상실자', faction: 'nb', cats: ['nb'],
      desc: '한 번, 밤에 죽은 사람의 직업으로 바뀐다. 기억을 되찾는 밤에는 마녀의 조종과 능력 차단을 받지 않는다. 바뀐 뒤에는 그 직업의 승리 조건을 따른다. 대부, 시장, 원수, 포고꾼, 판사, 비밀조합장, 요술사는 될 수 없다.',
      opts: [b('revealed', '바뀐 직업을 마을에 공개', true), b('canTown', '시민 직업 가능', true), b('canMafia', '마피아 직업 가능', true), b('canKilling', '살인 직업 가능', true)] },
    { id: 'jester', abbr: '광대', name: '어릿광대', faction: 'nb', cats: ['nb'],
      desc: '투표로 처형당하면 승리. 밤에 한 명을 괴롭혀 어릿광대가 있다는 것만 알린다.', opts: [b('curse', '처형되면 유죄 투표자 중 1명이 자살', true)] },
    { id: 'executioner', abbr: '처형', name: '처형자', faction: 'nb', cats: ['nb'],
      desc: '게임 시작 때 정해진 목표 1명이 낮에 처형되면 승리.',
      opts: [b('toJester', '목표가 밤에 죽으면 어릿광대가 됨', true), b('townTarget', '목표는 항상 시민', true), b('mustSurvive', '끝까지 살아야 승리', false), b('nightImmune', '밤 무적', true)] },
    // ── 중립 악 ──
    { id: 'witch', abbr: '마녀', name: '마녀', faction: 'ne', cats: ['ne'],
      desc: '밤에 두 명을 골라 한 사람이 다른 사람에게 능력을 쓰게 조종한다. 쓸 능력이 없는 사람은 그 집을 방문만 하고, 경계가 남은 퇴역군인을 조종하면 경계를 서게 되어 마녀가 죽는다. 조종당한 버스기사는 그날 밤 능력이 무효가 된다. 기억상실자는 조종되지 않는다.',
      opts: [b('self', '자기 자신 선택 가능', true), b('victimKnows', '조종당한 사람이 알아챔', true), b('toWitchDoctor', '개종되면 요술사가 됨', true), b('curse', '다섯 번째 밤부터 저주 1회', true)] },
    { id: 'auditor', abbr: '회계', name: '회계사', faction: 'ne', cats: ['ne'],
      desc: '밤에 한 명을 그 세력의 가장 약한 직업으로 바꾼다(시민→시민, 마피아→마피아 일원, 중립→인간쓰레기). 이교 세력은 회계할 수 없다.',
      opts: [b('auditMafia', '마피아 회계 가능', true), b('auditImmune', '밤 무적 직업 회계 가능', false), n('uses', '회계 횟수', 3, 2, 4)] },
    { id: 'judge', abbr: '판사', name: '판사', faction: 'ne', cats: ['ne'], unique: true, anonSpeak: true,
      desc: '밤에 익명으로 마을 전체에 말한다. 낮에 "부패한 재판"을 열어 익명 투표를 강제하고 자신은 여러 표를 가진다.',
      opts: [b('twoCourts', '재판 2번 가능', false), b('cooldown', '재판 사이 하루 쉬기', false), n('votes', '재판 때 투표 수', 3, 2, 4)] },
    { id: 'scumbag', abbr: '인쓰', name: '인간쓰레기', faction: 'ne', cats: ['ne'],
      desc: '능력이 없다. 시민이 지고 살아남으면 승리.', opts: [] },
    { id: 'nymph', abbr: '님프', name: '님프', faction: 'ne', cats: ['ne'], chatOnly: true,
      desc: '밤에 한 명을 현혹해 다음 날 말하지 못하게 하고, 그 사람 이름으로 대신 채팅한다. 채팅 모드에서만 등장.',
      opts: [b('repeat', '같은 대상 연속 현혹 가능', false)] },
    { id: 'cultist', abbr: '이교', name: '이교도', faction: 'ne', cats: ['ne'], cult: true,
      desc: '이교도끼리 밤에 대화하고 투표로 한 명을 개종한다(비밀조합 제외 시민, 중립). 개종할 수 있는 수는 "마피아가 아닌 사람 수의 1/3 - 처음 이교 세력 수"까지이고, 이교 세력이 두 명 죽을 때마다 한 명 늘어난다. 시민, 마피아, 살인 직업이 모두 죽거나 개종되면 승리.',
      opts: [b('convertImmune', '밤 무적 대상도 개종', false), n('cooldown', '다시 개종하기까지 쉬는 밤', 1, 0, 2)] },
    { id: 'witchDoctor', abbr: '요술', name: '요술사', faction: 'ne', cats: ['ne'], cult: true, unique: true,
      desc: '이교 집단의 지도자. 밤에 한 명을 치료하고, 그 사람이 공격받았으면 이교도로 개종(구원)한다.',
      opts: [n('saves', '구원 횟수', 2, 2, 3), b('cooldown', '구원 뒤 하루 쉬기', false), b('detectImmune', '검출 면역', false)] },
    // ── 중립 살인 (원작처럼 중립 악 분류에도 걸침: 방 설정으로 끌 수 있음) ──
    { id: 'arsonist', abbr: '방화', name: '방화범', faction: 'nk', cats: ['nk', 'ne'], defense: 1,
      desc: '밤에 한 명에게 휘발유를 뿌리거나, 뿌려 둔 사람을 모두 한꺼번에 태운다(불 지른 밤은 아무 집도 방문하지 않음). 휘발유를 뿌려 둔 사람이 먼저 다른 살인에 죽으면 휘발유도 사라진다. 밤에 아무것도 하지 않고 집에 있으면 자기 집에 묻은 휘발유를 걷어 낸다. 보안관에게는 늘 보인다. 마지막까지 살아남으면 승리.',
      opts: [b('spread', '불탄 사람의 방문 대상에게 불이 번짐', true), b('absolute', '강력한 불(밤 무적 무시, 치료 불가)', true), b('defense', '기본 방어', true), b('victimKnows', '휘발유 묻은 걸 알아챔', true), b('douseBlockers', '능력을 막은 사람에게 휘발유', true)] },
    { id: 'serialKiller', abbr: '연살', name: '연쇄 살인마', faction: 'nk', cats: ['nk', 'ne'], defense: 1,
      desc: '밤에 한 명을 죽인다. 마지막까지 살아남으면 승리.',
      opts: [b('defense', '기본 방어', true), b('killBlockers', '능력을 막은 사람을 죽임', false), b('beatsArson', '방화범과 1대1이면 승리', false), b('detectImmune', '검출 면역', false), b('chargeUp', '공격을 쉬면 다음 밤 강력한 공격', false)] },
    { id: 'massMurderer', abbr: '대학', name: '대량 학살자', faction: 'nk', cats: ['nk', 'ne'], defense: 1,
      desc: '밤에 집 한 곳을 골라 그 집에 온 사람을 모두 죽이고, 주인이 집에 있었으면 주인도 죽인다. 마지막까지 살아남으면 승리.',
      opts: [b('defense', '기본 방어', true), b('self', '자기 집 선택 가능', true), n('cooldown', '다시 하기까지 쉬는 밤', 1, 0, 2), b('detectImmune', '검출 면역', false)] },
    { id: 'electro', abbr: '감전', name: '감전마', faction: 'nk', cats: ['nk', 'ne'], defense: 0,
      desc: '밤마다 최대 2명을 대전시킨다. 대전된 사람끼리 방문하면 둘 다 죽고, 감전마가 다시 찾아가면 즉사한다. 감전사는 모든 보호, 면역을 무시한다. 자신은 밤 면역이 없다.',
      opts: [b('chargeBlockers', '능력을 막은 사람도 대전', true)] }
  ];
  var byId = {};
  R.forEach(function (r) { byId[r.id] = r; });

  var FACTION_NAME = { town: '시민', mafia: '마피아', nb: '중립 선', ne: '중립 악', nk: '중립 살인' };
  var CAT_NAME = {
    admin: '행정직', invest: '조사직', protect: '방어직', killing: '살인직', power: '능력직',
    support: '지원직', deception: '속임수직', nb: '중립 선', ne: '중립 악', nk: '중립 살인'
  };
  var SLOT_LABEL = {
    'cat:town:admin': '시민 행정직', 'cat:town:invest': '시민 조사직', 'cat:town:protect': '시민 방어직',
    'cat:town:killing': '시민 살인직', 'cat:town:power': '시민 능력직', 'fac:town': '시민 랜덤직',
    'cat:mafia:killing': '마피아 살인직', 'cat:mafia:support': '마피아 지원직', 'cat:mafia:deception': '마피아 속임수직',
    'fac:mafia': '마피아 랜덤직', 'cat:nb:nb': '중립 선', 'cat:ne:ne': '중립 악', 'cat:nk:nk': '중립 살인직',
    'neutral': '중립 랜덤직', 'any': '모든 랜덤직', 'anySafe': '모든 랜덤직 (마피아, 살인직 제외)'
  };
  // 1대1 우선순위 (앞일수록 이김)
  var DUEL_ORDER = ['nk:arsonist', 'nk:serialKiller', 'nk:massMurderer', 'nk:electro', 'mafia', 'cult', 'ne', 'town', 'nb'];

  function slotLabel(s) { return byId[s] ? byId[s].name : (SLOT_LABEL[s] || s); }
  // 직업별 설정: 저장된 값이 없으면 기본값
  function opt(roleOpts, id, k) {
    var r = byId[id]; if (!r) return undefined;
    var o = (roleOpts && roleOpts[id]) || {};
    if (k in o) return o[k];
    for (var i = 0; i < r.opts.length; i++) if (r.opts[i].k === k) return r.opts[i].def;
    return undefined;
  }

  return { list: R, byId: byId, FACTION_NAME: FACTION_NAME, CAT_NAME: CAT_NAME, SLOT_LABEL: SLOT_LABEL, DUEL_ORDER: DUEL_ORDER, slotLabel: slotLabel, opt: opt };
})();
if (typeof module !== 'undefined') module.exports = MafiaRoles;


;if (typeof window !== 'undefined') (window.MAFIA_BUILDS = window.MAFIA_BUILDS || {})['roles'] = 'b671ed0d';
