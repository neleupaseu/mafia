/* 연출 문구표 — 기획서처럼 여기만 고치면 게임 전체에 반영된다 (node tools/build.js 로 다시 만들기)
 *
 * FX: 밤 능력을 "당한 사람"에게만 보이는 효과. 본인이 알 수 없는 능력(조사, 감시 등)은 넣지 않는다.
 *   title : 화면 가운데 큰 글씨
 *   sub   : 그 아래 작은 글씨 설명 (없으면 '')
 *   who   : 어떤 직업 능력에서 나오는지 (설명용)
 *   같은 효과 이름을 여러 직업이 쓰면 문구도 같다 (예: 간수, 납치범 → jailed)
 *
 *   sub 안에 /n 을 쓰면 줄바꿈
 *
 * NIGHT: 밤에 일어난 일을 모두에게 알려 주는 소리 묘사 (아래 설명 참고)
 * MORNING: 아침에 죽은 사람을 하나씩 밝히는 문구 (발견 모습 → 사인 → 직업 → 유언)
 * ABILITY: 직업별 능력 버튼 글자와 대상을 고른 뒤 나만 보는 문구
 * KILLER, DAY_DEATH: 묘지의 짧은 사인과 마우스를 올리면 보이는 묘사
 * EVENT: 모두에게 보이는 큰 사건 팝업
 */
var MafiaTexts = (function () {
  var FX = {
    attacked:    { who: '공격당함(모든 살인 능력)', title: '누군가에게 공격받았습니다!', sub: '' },
    survived:    { who: '공격을 방어 등급으로 버팀', title: '공격을 버텨 냈습니다.', sub: '' },
    vest:        { who: '시민이나 생존자의 방탄조끼', title: '방탄조끼가 공격을 막아 냈습니다!', sub: '당신의 불안감이 사실이었네요.' },
    healed:      { who: '의사',                     title: '누군가가 당신을 치료했습니다!', sub: '치료의 손길이 당신을 편안하게 해줍니다.' },
    protected:   { who: '경호원',                   title: '누군가가 당신을 지켜줍니다!', sub: '당신을 대신해 싸우는 소리가 들립니다.' },
    blocked:     { who: '기생, 매춘부',              title: '누군가와 즐거운 시간을 보냈습니다.', sub: '오늘 밤 무엇을 하려 했었죠...?' },
    doused:      { who: '방화범',                   title: '기름이 뿌려졌습니다.', sub: '휘발유와 죽음의 냄새가 납니다...' },
    jailed:      { who: '간수, 납치범',              title: '감금되었습니다!', sub: '서늘한 공간이 당신을 구속합니다...' },
    silenced:    { who: '협박자',                   title: '협박당했습니다!', sub: '누군가가 당신의 목숨을 위협하며 협박했습니다. 내일은 말할 수 없습니다.' },
    controlled:  { who: '마녀',                     title: '당신의 몸이 멋대로 움직입니다!', sub: '' },
    transported: { who: '버스 기사',                title: '누군가 당신을 버스에 태웠습니다.', sub: '어디로 가는 걸까요...?' },
    pranked:     { who: '어릿광대',                  title: '어릿광대가 찾아왔습니다!', sub: '밤새 짓궂은 장난에 시달렸습니다./n마을에 어릿광대가 있는 것 같습니다.' },
    converted:   { who: '이교도, 요술사',            title: '개종되었습니다!', sub: '누군가가 찾아와 함께하자고 말하자, 그에 응했습니다./n당신은 이제 이교 집단의 일원입니다.' },
    suicide:     { who: '자살(광대, 처형자, 마녀 등)', title: '당신은 스스로 목숨을 끊었습니다.', sub: '' },
    dead:        { who: '사망',                     title: '당신은 죽었습니다.', sub: '' }
  };
  // 밤 묘사: 능력 적용 시간에 모두에게 2초에 하나씩 나오는 소리 묘사.
  //   kill  : 그 공격으로 누군가 죽었을 때 (의사 치료로 살아도 이 문구는 나오고 죽음 알림만 없음 — 한국판 규칙)
  //   sound : 공격했지만 막혔을 때 (밤 무적, 방어 등급, 방탄조끼, 감금 등) 소리만 들림 — 한국판에 따로 문구가 없어 새로 만든 것
  //   from  : 문구 출처 (한국판 = 나무위키 -마피아- "사망 메세지", 새로 = 이 게임에서 만든 것)
  var NIGHT = {
    mafia:        { who: '대부, 마피아 일원',      from: '한국판', kill: '거리에 총성이 울리는 것을 들었습니다.', sound: '총성이 들렸습니다.' },
    vigilante:    { who: '자경대원',              from: '한국판', kill: '마을을 완전히 뒤흔드는 총성을 들었습니다.', sound: '마을을 뒤흔드는 총성이 들렸습니다.' },
    vigiSuicide:  { who: '자경대원(시민을 죽여 자살)', from: '한국판', kill: '밤에 묵직한 한 발의 총성을 들었습니다.', sound: '' },
    kidnap:       { who: '납치범의 처형',           from: '한국판', kill: '감옥에서 처형을 집행하는 라이플 소리를 들었습니다.', sound: '' },
    jail:         { who: '간수, 납치범의 처형',     from: '한국판', kill: '감옥에서 처형을 집행하는 라이플 소리를 들었습니다.', sound: '감옥에서 라이플 소리가 들렸습니다.' },
    veteran:      { who: '퇴역군인(방문자 사망)',  from: '한국판', kill: '이 조용한 마을에서 누군가 싸우는 소리를 들을 수 있었습니다.', sound: '누군가 싸우는 소리가 들렸습니다.' },
    bodyguard:    { who: '경호원과 공격자의 맞대결', from: '한국판', kill: '격렬한 총격전의 소리를 들었습니다.', sound: '' },
    masonLeader:  { who: '조합장(이교도, 요술사 처치)', from: '한국판', kill: '두개골이 부서지는 역겨운 소리를 들었습니다.', sound: '무언가를 내리치는 둔탁한 소리가 들렸습니다.' },
    busDriver:    { who: '버스 기사(로드킬)',      from: '한국판', kill: '누군가가 차에 치이는 소리를 들었습니다.', sound: '자동차가 급정거하는 소리가 들렸습니다.' },
    serialKiller: { who: '연쇄 살인마',            from: '한국판', kill: '살인사건의 비명소리를 들었습니다.', sound: '칼이 무언가에 부딪히는 소리가 들렸습니다.' },
    massMurderer: { who: '대량 학살자(1명)',       from: '한국판', kill: '소름끼치는 비명이 뒤섞인 소리를 들었습니다.', sound: '체인톱이 돌아가는 소리가 들렸습니다.' },
    massMurder2:  { who: '대량 학살자(2명)',       from: '한국판', kill: '체인톱이 살을 갈아버리는 끔찍한 불협화음을 들었습니다.', sound: '' },
    massMurder3:  { who: '대량 학살자(3명)',       from: '새로',   kill: '여러 사람의 비명이 체인톱 굉음에 하나씩 끊겨 나가는 소리를 들었습니다.', sound: '' },
    massMurder4:  { who: '대량 학살자(4명)',       from: '새로',   kill: '뼈가 갈리는 소리와 애원하는 울부짖음이 한참 동안 이어지는 것을 들었습니다.', sound: '' },
    massMurder5:  { who: '대량 학살자(5명 이상)',  from: '새로',   kill: '온 마을이 잠에서 깰 만큼 끝없는 체인톱 굉음과 비명이 뒤엉킨 지옥 같은 소리를 들었습니다.', sound: '' },
    arsonist:     { who: '방화범(점화)',           from: '한국판', kill: '불이 타오르는 소리와 함께 운명을 저주하는 비명소리를 들을 수 있었습니다.', sound: '불이 타오르는 소리가 들렸습니다.' },
    beguiler:     { who: '잠입자(자살시킴)',       from: '한국판', kill: '둔탁한 소리에 의한 짧은 몸부림과 힘든 기침을 들었습니다.', sound: '' },
    disguiser:    { who: '변장자(살인 후 변장)',   from: '한국판', kill: "둔탁한 '쿵' 소리와 함께 미세한 총소리를 간신히 들을 수 있었습니다.", sound: "둔탁한 '쿵' 소리가 들렸습니다." },
    convert:      { who: '이교도(개종 시도)',      from: '한국판', kill: '신비로운 힘이 소용돌이치는 소리를 들었습니다.', sound: '' },
    suicide:      { who: '자살(광대, 처형자, 마녀 등)', from: '한국판', kill: '밤에 한 발의 총성을 들었습니다.', sound: '' },
    cleaned:      { who: '관리인이 치운 시신(사인 숨김)', from: '새로', kill: '어디선가 둔탁한 소리가 들렸습니다.', sound: '' },
    jester:       { who: '어릿광대로 인한 자살(처형된 뒤)', from: '한국판', kill: '밤에 한 발의 총성을 들었습니다.', sound: '' },
    witchCurse:   { who: '마녀의 저주',            from: '한국판', kill: '소름끼치는 웃음소리가 들립니다.', sound: '' },
    electro:      { who: '감전마',                 from: '새로',   kill: '전기가 지지직 튀는 소리와 함께 비명소리를 들었습니다.', sound: '전기가 튀는 소리가 들렸습니다.' }
  };
  // 아침: 밤사이 죽은 사람을 한 명씩, 발견 → 사인 → 직업 → 유언 순서로 팝업과 채팅에 공개 (항목마다 2초)
  //   {name} 닉네임, {role} 직업 이름, {였} 받침에 맞춰 '이었'/'였', {will} 유언
  //   FOUND / CAUSE 의 이름은 위 NIGHT 와 같은 공격 이름
  var MORNING = {
    FOUND: {
      mafia:        '{name}님이 온몸에 총탄이 박힌 채 골목에서 발견되었습니다.',
      vigilante:    '{name}님이 정확히 한 발의 총상을 입은 채 광장에서 발견되었습니다.',
      vigiSuicide:  '{name}님이 자신의 총을 쥔 채 집에서 발견되었습니다.',
      jail:         '{name}님이 감옥 안에서 싸늘한 시신으로 발견되었습니다.',
      kidnap:       '{name}님이 낯선 창고 안에서 싸늘한 시신으로 발견되었습니다.',
      veteran:      '{name}님이 누군가의 집 앞에서 총에 맞아 쓰러진 채 발견되었습니다.',
      bodyguard:    '{name}님이 탄피가 흩어진 거리 한복판에서 발견되었습니다.',
      masonLeader:  '{name}님이 머리가 깨진 채 발견되었습니다.',
      busDriver:    '{name}님이 바퀴 자국이 남은 도로 위에서 발견되었습니다.',
      serialKiller: '{name}님이 수십 군데 칼에 찔린 채 피 웅덩이 속에서 발견되었습니다.',
      massMurderer: '{name}님이 처참하게 훼손된 채 집 안에서 발견되었습니다.',
      massMurder2:  '{name}님이 다른 희생자와 함께 처참하게 훼손된 채 피범벅이 된 집 안에서 발견되었습니다.',
      massMurder3:  '{name}님이 토막 난 채 다른 희생자들의 잔해와 뒤섞여 발견되었습니다. 벽까지 피가 튀어 있었습니다.',
      massMurder4:  '{name}님의 시신은 누구의 것인지 구분하기 어려울 만큼 다른 희생자들과 뒤엉켜 갈기갈기 찢겨 있었습니다.',
      massMurder5:  '{name}님이 있던 집은 도살장이 되어 있었습니다. 바닥을 덮은 살점과 피 웅덩이 속에서 겨우 신원을 확인했습니다.',
      arsonist:     '{name}님이 불타 무너진 집 잿더미 속에서 발견되었습니다.',
      beguiler:     '{name}님이 목을 움켜쥔 채 침대 위에서 발견되었습니다.',
      disguiser:    '{name}님이 얼굴을 알아볼 수 없는 상태로 발견되었습니다.',
      suicide:      '{name}님이 스스로 목숨을 끊은 채 발견되었습니다.',
      witchCurse:   '{name}님이 공포에 질린 얼굴로 굳은 채 발견되었습니다.',
      jester:       '{name}님이 광대 분장을 한 채 웃는 얼굴로 굳어 발견되었습니다.',
      cleaned:      '{name}님이 있던 자리가 흔적 하나 없이 깨끗하게 치워져 있었습니다.',
      electro:      '{name}님이 새카맣게 그을린 채 발견되었습니다.'
    },
    CAUSE: {
      mafia:        '마피아의 총격으로 사망했습니다.',
      vigilante:    '자경대원의 총격으로 사망했습니다.',
      vigiSuicide:  '죄책감에 스스로 목숨을 끊었습니다.',
      jail:         '감옥에서 처형되었습니다.',
      kidnap:       '납치된 곳에서 처형되었습니다.',
      veteran:      '경계 중인 퇴역군인에게 사살되었습니다.',
      bodyguard:    '경호원과의 총격전 끝에 사망했습니다.',
      masonLeader:  '조합장에게 처단되었습니다.',
      busDriver:    '버스에 치여 사망했습니다.',
      serialKiller: '연쇄 살인마에게 살해되었습니다.',
      massMurderer: '대량 학살자에게 살해되었습니다.',
      massMurder2:  '대량 학살자의 체인톱에 다른 한 명과 함께 학살되었습니다.',
      massMurder3:  '대량 학살자의 체인톱에 세 명이 한꺼번에 도륙되었습니다.',
      massMurder4:  '대량 학살자의 체인톱에 네 명이 한꺼번에 도륙되었습니다.',
      massMurder5:  '대량 학살자가 한 집에서 다섯 명 이상을 도륙하는 참극을 벌였습니다.',
      arsonist:     '방화로 불타 사망했습니다.',
      beguiler:     '질식사했습니다.',
      disguiser:    '살해된 뒤 누군가 그 모습을 빼앗았습니다.',
      suicide:      '자살했습니다.',
      witchCurse:   '마녀의 저주로 사망했습니다.',
      jester:       '어릿광대의 저주로 사망했습니다.',
      cleaned:      '사인은 미상입니다.',
      electro:      '감전되어 사망했습니다.'
    },
    LABEL:     { found: '{name}님 발견', cause: '사인', role: '정체', will: '유언장' },   // 팝업 윗줄
    role:      '{name}님의 정체는 {role}{였}습니다.',
    roleHidden:'{name}님의 정체는 밝혀지지 않았습니다.',
    will:      '{will}',
    noWill:    '{name}님은 유언을 남기지 않았습니다.',
    willGone:  '{name}님의 유언은 찾을 수 없었습니다.',
    none:      '밤사이 아무도 죽지 않았습니다.',
    noneLabel: '평온한 아침'
  };
  // 능력 버튼과 대상을 고른 뒤 나만 보는 문구
  //   day / night: 그 시간에 참가자 줄에 나오는 버튼. label 버튼 글자(2~3자), text 고른 뒤 문구
  //   on: 'other'(다른 사람) | 'self'(내 줄) | 'dead'(죽은 사람 빈 칸) | 'jailed'(갇힌 사람)
  //   두 명을 고르는 능력: label 뒤에 1, 2가 붙고, text1 은 첫 번째를 고른 뒤, text 는 두 명을 다 고른 뒤
  //   {이름} {이름1} {이름2} 자리에는 그 사람 번호 색의 이름이 들어감
  var ABILITY = {
    mayor:        { day:   { label: '등판', on: 'self',  text: '당신은 마을 사람들 앞에 나서 시장임을 밝힙니다.' } },
    marshal:      { day:   { label: '등판', on: 'self',  text: '당신은 원수임을 밝히고 집단처형을 선포합니다.' } },
    masonLeader:  { night: { label: '영입', on: 'other', text: '당신은 오늘 밤 {이름}님을 찾아가 비밀조합에 들어오라고 권하기로 합니다.' } },
    sheriff:      { night: { label: '조사', on: 'other', text: '당신은 오늘 밤 {이름}님을 조사하기로 합니다.' } },
    investigator: { night: { label: '수사', on: 'other', text: '당신은 오늘 밤 {이름}님이 저질러 온 일들을 캐 보기로 합니다.' } },
    coroner:      { night: { label: '검시', on: 'dead',  text: '당신은 오늘 밤 {이름}님의 시신을 살펴보기로 합니다.' } },
    detective:    { night: { label: '미행', on: 'other', text: '당신은 오늘 밤 {이름}님의 뒤를 몰래 밟기로 합니다.' } },
    lookout:      { night: { label: '감시', on: 'other', text: '당신은 오늘 밤 {이름}님의 집이 보이는 곳에 숨어 지켜보기로 합니다.' } },
    doctor:       { night: { label: '치료', on: 'other', text: '당신은 오늘 밤 왕진 가방을 들고 {이름}님의 집으로 향하기로 합니다.' } },
    escort:       { night: { label: '차단', on: 'other', text: '당신은 오늘 밤 {이름}님을 찾아가 즐거운 시간을 보내기로 합니다.' } },
    busDriver:    { night: { label: '수송', on: 'other', two: true, text1: '{이름1}님을 첫 번째 손님으로 태웠습니다. 한 명을 더 고르세요.', text: '당신은 오늘 밤 {이름1}님과 {이름2}님을 버스에 태워 자리를 바꾸기로 합니다.' } },
    bodyguard:    { night: { label: '경호', on: 'other', text: '당신은 오늘 밤 {이름}님의 집 앞을 지키기로 합니다.' } },
    vigilante:    { night: { label: '사격', on: 'other', text: '당신은 오늘 밤 {이름}님에게 총구를 겨누기로 합니다.' } },
    citizen:      { night: { label: '착용', on: 'self',  text: '당신은 오늘 밤 하나뿐인 방탄조끼를 입고 잠들기로 합니다.' } },
    jailor:       { day:   { label: '감금', on: 'other', text: '당신은 오늘 밤 {이름}님을 감옥에 가두기로 합니다.' },
                    night: { label: '처형', on: 'jailed', text: '당신은 갇혀 있는 {이름}님을 처형하기로 결정합니다.' } },
    veteran:      { night: { label: '경계', on: 'self',  text: '당신은 오늘 밤 소총을 들고 집 앞에서 경계를 서기로 합니다.' } },
    godfather:    { night: { label: '살해', on: 'other', text: '당신은 오늘 밤 {이름}님을 살해하기로 결심합니다.' },
                    recruit: { label: '영입', on: 'other', text: '당신은 오늘 밤 {이름}님을 찾아가 조직에 들어오라고 제안하기로 합니다.' } },
    mafioso:      { night: { label: '살해', on: 'other', text: '당신은 오늘 밤 {이름}님을 살해하기로 결심합니다.' } },
    disguiser:    { night: { label: '변장', on: 'other', text: '당신은 오늘 밤 {이름}님을 죽이고 그 모습을 빼앗기로 합니다.' } },
    kidnapper:    { day:   { label: '납치', on: 'other', text: '당신은 오늘 밤 {이름}님을 납치해 가두기로 합니다.' },
                    night: { label: '처형', on: 'jailed', text: '당신은 납치해 온 {이름}님을 처형하기로 결정합니다.' } },
    consort:      { night: { label: '차단', on: 'other', text: '당신은 오늘 밤 {이름}님을 유혹해 붙잡아 두기로 합니다.' } },
    consigliere:  { night: { label: '조사', on: 'other', text: '당신은 오늘 밤 {이름}님의 정체를 캐내기로 합니다.' } },
    blackmailer:  { night: { label: '협박', on: 'other', text: '당신은 오늘 밤 {이름}님의 집 문틈에 협박 편지를 밀어 넣기로 합니다.' } },
    agent:        { night: { label: '추적', on: 'other', text: '당신은 오늘 밤 {이름}님의 집 주변을 은밀히 살피기로 합니다.' } },
    framer:       { night: { label: '조작', on: 'other', text: '당신은 오늘 밤 {이름}님에게 누명을 씌울 증거를 꾸미기로 합니다.' } },
    janitor:      { night: { label: '청소', on: 'other', text: '당신은 오늘 밤 {이름}님이 죽는다면 그 흔적을 지우기로 합니다.' } },
    beguiler:     { night: { label: '잠입', on: 'other', text: '당신은 오늘 밤 {이름}님의 뒤에 숨어 있기로 합니다.' } },
    survivor:     { night: { label: '착용', on: 'self',  text: '당신은 오늘 밤 방탄조끼를 입고 잠들기로 합니다.' } },
    amnesiac:     { night: { label: '기억', on: 'dead',  text: '당신은 {이름}님의 무덤 앞에서 잃어버린 기억을 떠올리기로 합니다.' } },
    jester:       { night: { label: '장난', on: 'other', text: '당신은 오늘 밤 {이름}님에게 짓궂은 장난을 치기로 합니다.' } },
    witch:        { night: { label: '조종', on: 'other', two: true, text1: '{이름1}님을 조종할 꼭두각시로 정했습니다. 그 능력을 쓸 대상을 고르세요.', text: '당신은 오늘 밤 {이름1}님을 조종해 {이름2}님에게 능력을 쓰게 하기로 합니다.' },
                    curse: { label: '저주', on: 'other', text: '당신은 오늘 밤 {이름}님에게 단 한 번뿐인 저주를 걸기로 합니다.' } },
    auditor:      { night: { label: '회계', on: 'other', text: '당신은 오늘 밤 {이름}님의 장부를 고쳐 가장 낮은 자리로 끌어내리기로 합니다.' } },
    judge:        { day:   { label: '재판', on: 'self',  text: '당신은 법봉을 들고 부패한 재판을 열기로 합니다.' } },
    nymph:        { night: { label: '현혹', on: 'other', text: '당신은 오늘 밤 {이름}님을 현혹해 내일 그 목소리를 빌리기로 합니다.' } },
    cultist:      { night: { label: '개종', on: 'other', text: '당신은 오늘 밤 {이름}님을 집회로 끌어들이자고 제안합니다.' } },
    witchDoctor:  { night: { label: '구원', on: 'other', text: '당신은 오늘 밤 {이름}님 곁에서 보호의 주문을 외우기로 합니다.' } },
    arsonist:     { night: { label: '기름', on: 'other', text: '당신은 오늘 밤 {이름}님의 집에 몰래 기름을 뿌리기로 합니다.',
                             self: { label: '방화', text: '당신은 오늘 밤 기름을 뿌려 둔 집들에 불을 붙이기로 합니다.' } } },
    serialKiller: { night: { label: '살인', on: 'other', text: '당신은 오늘 밤 칼을 품고 {이름}님의 집으로 향하기로 합니다.' } },
    massMurderer: { night: { label: '학살', on: 'other', text: '당신은 오늘 밤 전기톱을 들고 {이름}님의 집에서 기다리기로 합니다.' } },
    electro:      { night: { label: '감전', on: 'other', two: true, optionalSecond: true, text1: '당신은 오늘 밤 {이름1}님에게 전기를 흘려 두기로 합니다.', text: '당신은 오늘 밤 {이름1}님과 {이름2}님에게 전기를 흘려 두기로 합니다.' } }
  };
  var ABILITY_CANCEL = '오늘 밤에는 능력을 쓰지 않기로 합니다.';
  var VOTE_LABEL = '투표';

  // 묘지에 짧게 보이는 사인(죽인 쪽). 마녀 조종이나 버스기사 자리 바꾸기로 엉뚱한 사람이 죽어도 실제로 공격한 쪽으로 적는다
  var KILLER = {
    mafia: '마피아', vigilante: '자경대원', vigiSuicide: '자살', jail: '간수', kidnap: '납치범', veteran: '퇴역군인', bodyguard: '경호원', masonLeader: '조합장',
    busDriver: '버스기사', serialKiller: '연쇄 살인마', massMurderer: '대량 학살자', massMurder2: '대량 학살자', massMurder3: '대량 학살자', massMurder4: '대량 학살자', massMurder5: '대량 학살자', arsonist: '방화범', beguiler: '잠입자',
    disguiser: '변장자', suicide: '자살', witchCurse: '마녀', jester: '어릿광대', electro: '감전마', lynch: '사형', deadlock: '사형', group: '집단처형'
  };
  // 낮에 죽은 경우의 묘사 (밤사이 죽음은 위 MORNING 의 발견 + 사인 문장을 이어 씀)
  var DAY_DEATH = {
    lynch:    '{name}님이 마을 사람들의 투표로 사형대에 올라 처형되었습니다.',
    deadlock: '{name}님이 교착을 끝내기 위한 투표로 바로 처형되었습니다.',
    group:    '{name}님이 원수의 집단처형으로 벽 앞에 세워져 총살되었습니다.'
  };

  // 직업 카드의 승리 조건 (진영 기본값, 직업별로 다르면 ROLE 에)
  var WIN = {
    town: '마을을 위협하는 모든 세력을 없앤다.', mafia: '마피아가 마을을 장악한다.', nk: '마지막까지 혼자 살아남는다.',
    ne: '시민이 지는 것을 보고 끝까지 살아남는다.', nb: '자신의 목표를 이룬다.',
    ROLE: { survivor: '게임이 끝날 때까지 살아남는다.', jester: '투표로 처형당한다.', executioner: '정해진 목표가 낮에 처형된다.',
      amnesiac: '바꾼 직업의 승리 조건을 따른다.', cultist: '시민, 마피아, 살인 직업을 모두 없애거나 개종한다.', witchDoctor: '시민, 마피아, 살인 직업을 모두 없애거나 개종한다.' }
  };
  // 승리 조건에 마우스를 올리면 보이는 자세한 설명 (진영 기본값, 직업별로 다르면 ROLE 에)
  var WIN_DETAIL = {
    town: '마피아, 중립 살인직, 이교 집단처럼 마을에 적대적인 세력이 모두 사라지면 승리합니다. 중립 선과 중립 악은 살아 있어도 됩니다. 적대 세력과 단둘이 남으면 정해진 우선순위로 승패를 가립니다.',
    mafia: '시민, 중립 살인직, 이교 집단이 모두 사라지고 마피아만 남으면 승리합니다. 중립 선과 중립 악은 살아 있어도 됩니다. 적대 세력과 단둘이 남으면 정해진 우선순위로 승패를 가리며, 마피아는 중립 살인직에게만 집니다.',
    nk: '시민, 마피아, 이교 집단, 다른 중립 살인직이 모두 사라지고 자신만 남으면 승리합니다. 중립 선과 중립 악은 살아 있어도 됩니다. 단둘이 남으면 정해진 우선순위로 승패를 가리며, 중립 살인직이 가장 앞섭니다.',
    ne: '게임이 끝날 때 살아 있고, 시민 세력이 이기지 않았다면 함께 승리합니다. 어느 세력이 이기든 시민만 아니면 됩니다.',
    nb: '자신의 목표를 이루면 승리합니다.',
    ROLE: {
      survivor: '게임이 끝날 때 살아 있기만 하면, 어느 세력이 이기든 함께 승리합니다.',
      amnesiac: '직업을 바꾸기 전에는 게임이 끝날 때 살아 있으면 승리합니다. 죽은 사람의 직업으로 바꾼 뒤에는 그 직업의 승리 조건을 따릅니다.',
      jester: '낮 투표로 처형당하면 그 순간 승리가 확정됩니다. 밤에 죽거나 끝까지 살아남으면 이기지 못합니다.',
      executioner: '게임 시작 때 정해진 목표가 낮 투표로 처형되면 승리가 확정됩니다. 목표가 밤에 죽으면 이기지 못합니다.',
      cultist: '시민, 마피아, 중립 살인직이 모두 죽거나 개종되어 이교 집단만 남으면 승리합니다.',
      witchDoctor: '시민, 마피아, 중립 살인직이 모두 죽거나 개종되어 이교 집단만 남으면 승리합니다.'
    }
  };
  // 직업 카드의 특성 (직업 데이터에서 자동으로 만들고, 여기 있으면 덧붙임)
  var TRAIT = {
    DEFENSE: ['', '밤에 기본 방어.', '밤에 강력한 방어.', '밤에 절대 방어.'],
    unique: '한 판에 한 명만 등장 가능.', anonSpeak: '밤에 익명으로 마을 전체에 발언 가능.', chatOnly: '채팅 모드에서만 등장.',
    none: '특별한 특성 없음.',
    ROLE: { marshal: '의사에게 치료 받지 못함.', mason: '이교도에게 개종되지 않음.', jailor: '낮에 처형이 있던 날 밤에는 가두기 불가.', kidnapper: '낮에 처형이 있던 날 밤에는 납치 불가.' },
    // 직업별 세부 설정을 문장으로: 'role.key': [켜짐 또는 숫자({n}), 꺼짐 또는 0일 때]. 빈 문자열이면 쓰지 않음.
    // 방어 설정(nightImmune, defense)은 위 DEFENSE 문장으로 대신한다. 모든 마피아 공통 toMafioso 는 '*.toMafioso'
    OPT: {
      '*.toMafioso': ['마피아 중 혼자 남으면 마피아 일원이 됨.', '마피아 중 혼자 남아도 직업 유지.'],
      'mayor.extraVotes': ['정체 공개 후 투표 시 {n}표 추가.', ''],
      'mayor.healable': ['정체 공개 후에도 의사에게 치료 받을 수 있음.', '정체 공개 후 의사에게 치료 받지 못함.'],
      'mayor.loseOnConvert': ['개종이나 회계를 당하면 추가 투표권 상실.', '개종이나 회계를 당해도 추가 투표권 유지.'],
      'marshal.uses': ['집단처형 선포 {n}회 가능.', '집단처형 선포 횟수 무제한.'],
      'marshal.maxLynch': ['집단처형 날 최대 {n}명 처형.', ''],
      'marshal.extraVotes': ['집단처형 날 투표 시 {n}표 추가.', '집단처형 날에도 추가 표 없음.'],
      'citizen.vest': ['방탄조끼 1벌 보유(밤 공격 1회 방어).', '방탄조끼 없음.'],
      'citizen.winDuel': ['마피아와 1대1로 남으면 시민 승리.', '마피아와 1대1로 남으면 마피아 승리.'],
      'citizen.recruitToMafioso': ['영입되면 마피아 일원이 됨.', '영입되면 직업 그대로 마피아 편이 됨.'],
      'masonLeader.recruits': ['조합원 영입 {n}회 가능.', '조합원 영입 횟수 무제한.'],
      'masonLeader.killZealot': ['이교도와 요술사 모두 영입 시도 시 처단.', '이교도만 처단, 요술사는 처단하지 않음.'],
      'mason.promote': ['조합장이 죽으면 조합원 한 명이 조합장으로 승격.', '조합장이 죽어도 승격 없음.'],
      'sheriff.findMafia': ['마피아를 "마피아 세력"으로 찾아냄.', '마피아를 찾아내지 못함.'],
      'sheriff.findSK': ['연쇄 살인마를 찾아냄.', '연쇄 살인마를 찾아내지 못함.'],
      'sheriff.findArson': ['방화범을 찾아냄.', '방화범을 찾아내지 못함.'],
      'sheriff.findMM': ['대량 학살자를 찾아냄.', '대량 학살자를 찾아내지 못함.'],
      'sheriff.findCult': ['이교도를 찾아냄.', '이교도를 찾아내지 못함.'],
      'sheriff.findElectro': ['감전마를 찾아냄.', '감전마를 찾아내지 못함.'],
      'investigator.exactRole': ['범죄 목록과 정확한 직업 확인.', '범죄 목록만 확인.'],
      'coroner.seeWill': ['유언 확인 가능.', '유언 확인 불가.'],
      'coroner.seeRole': ['직업 확인 가능.', '직업 확인 불가.'],
      'coroner.seeCause': ['사인 확인 가능.', '사인 확인 불가.'],
      'coroner.seeVisitors': ['방문한 직업 확인 가능.', '방문한 직업 확인 불가.'],
      'detective.ignoreImmune': ['검출 면역 직업의 방문도 확인.', '검출 면역 직업의 방문은 확인 불가.'],
      'lookout.ignoreImmune': ['검출 면역 방문자도 확인.', '검출 면역 방문자는 보이지 않음.'],
      'lookout.self': ['자기 집 감시 가능.', '자기 집 감시 불가.'],
      'doctor.selfHeal': ['자가 치료 가능.', '자가 치료 불가.'],
      'doctor.knowAttacked': ['치료 대상이 공격받았는지 확인 가능.', '치료 대상의 공격 여부 확인 불가.'],
      'doctor.blockConvert': ['치료 대상의 개종을 막음.', '치료로 개종은 막지 못함.'],
      'doctor.knowConvert': ['치료 대상의 개종 시도 확인 가능.', '치료 대상의 개종 시도 확인 불가.'],
      'doctor.toWitchDoctor': ['개종되면 요술사가 됨.', '개종되면 이교도가 됨.'],
      'escort.unblockable': ['능력 차단 면역.', '다른 기생이나 매춘부에게 차단될 수 있음.'],
      'escort.detectImmune': ['차단 면역 대상을 찾아가면 알아챔.', '차단 면역 대상을 찾아가도 모름.'],
      'escort.recruitToConsort': ['영입되면 매춘부가 됨.', '영입되면 직업 그대로 마피아 편이 됨.'],
      'busDriver.self': ['자기 자신 선택 가능.', '자기 자신 선택 불가.'],
      'bodyguard.ignoreImmune': ['밤 무적 공격자도 반격으로 죽임.', '밤 무적 공격자는 죽이지 못함.'],
      'bodyguard.unhealable': ['의사에게 치료 받지 못함.', '의사에게 치료 받을 수 있음.'],
      'bodyguard.blockConvert': ['지키는 대상의 개종을 막음.', '지켜도 개종은 막지 못함.'],
      'bodyguard.blockRecruit': ['지키는 대상의 영입을 막음.', '지켜도 영입은 막지 못함.'],
      'vigilante.shots': ['총알 {n}발.', '총알 무제한.'],
      'vigilante.guiltSuicide': ['시민을 쏘아 죽이면 다음 밤 죄책감에 자살.', '시민을 쏘아 죽여도 자살하지 않음.'],
      'vigilante.firstNight': ['첫날 밤에도 공격 가능.', '첫날 밤에는 공격 불가.'],
      'jailor.executions': ['처형 {n}회 가능.', '처형 횟수 무제한.'],
      'jailor.firstNight': ['첫날 밤에도 처형 가능.', '첫날 밤에는 처형 불가.'],
      'veteran.alerts': ['경계 {n}회 가능.', '경계 횟수 무제한.'],
      'veteran.ignoreImmune': ['밤 무적 방문자도 사격으로 죽임.', '밤 무적 방문자는 죽이지 못함.'],
      'spy.seeTargets': ['마피아가 방문한 대상 확인 가능.', '마피아가 방문한 대상 확인 불가.'],
      'spy.seeKill': ['마피아가 죽이려는 대상 확인 가능.', '마피아가 죽이려는 대상 확인 불가.'],
      'godfather.recruit': ['공격 대신 한 명을 마피아로 영입 가능.', '영입 불가.'],
      'godfather.recruits': ['영입 {n}명까지 가능.', '영입 인원 무제한.'],
      'godfather.nightImmune': ['밤에 기본 방어.', '밤 방어 없음.'],
      'godfather.unblockable': ['능력 차단 면역.', '능력이 차단되면 그날 밤 공격 불가.'],
      'godfather.detectImmune': ['검출 면역(보안관에게 수상하지 않음, 탐정에게 범죄가 안 보임).', '검출 면역 없음.'],
      'godfather.killAlone': ['마피아 일원이 없으면 직접 공격.', '마피아 일원이 없어도 직접 공격하지 않음.'],
      'godfather.demote': ['혼자 남으면 마피아 일원으로 격하.', '혼자 남아도 대부 유지.'],
      'disguiser.hideRole': ['변장 대상의 직업을 감춤.', '변장 대상의 직업은 그대로 공개.'],
      'kidnapper.kidnapMafia': ['마피아도 납치 가능.', '마피아 납치 불가.'],
      'kidnapper.executions': ['처형 {n}회 가능.', '처형 횟수 무제한.'],
      'kidnapper.firstNight': ['첫날 밤에도 처형 가능.', '첫날 밤에는 처형 불가.'],
      'consort.unblockable': ['능력 차단 면역.', '다른 기생이나 매춘부에게 차단될 수 있음.'],
      'consort.detectImmune': ['차단 면역 대상을 찾아가면 알아챔.', '차단 면역 대상을 찾아가도 모름.'],
      'consigliere.succeed': ['대부가 죽으면 대부 계승.', '대부가 죽어도 계승하지 않음.'],
      'consigliere.exactRole': ['정확한 직업 확인.', '세력만 확인.'],
      'blackmailer.trialTalk': ['협박당한 사람도 최후의 변론 가능.', '협박당한 사람은 최후의 변론도 불가.'],
      'agent.cooldown': ['사용 후 {n}밤 휴식.', '매일 밤 사용 가능.'],
      'framer.detectImmune': ['검출 면역.', '검출 면역 없음.'],
      'janitor.uses': ['{n}회 사용 가능.', '사용 횟수 무제한.'],
      'beguiler.uses': ['{n}회 숨기 가능.', '숨기 횟수 무제한.'],
      'beguiler.targetKnows': ['숨은 대상이 알아챔.', '숨은 대상은 모름.'],
      'beguiler.hideBehindMafia': ['마피아 뒤에도 숨기 가능.', '마피아 뒤에는 숨기 불가.'],
      'survivor.vests': ['방탄조끼 {n}벌.', '방탄조끼 무제한.'],
      'amnesiac.revealed': ['바뀐 직업을 마을에 공개.', '바뀐 직업은 비공개.'],
      'amnesiac.canTown': ['시민 직업으로 변경 가능.', '시민 직업으로 변경 불가.'],
      'amnesiac.canMafia': ['마피아 직업으로 변경 가능.', '마피아 직업으로 변경 불가.'],
      'amnesiac.canKilling': ['살인 직업으로 변경 가능.', '살인 직업으로 변경 불가.'],
      'jester.curse': ['처형되면 다음 밤 유죄 투표자 중 1명이 자살(방어 무시, 치료 가능).', '처형되어도 저주 없음.'],
      'executioner.toJester': ['목표가 밤에 죽으면 어릿광대가 됨.', '목표가 밤에 죽으면 다음 밤 자살.'],
      'executioner.townTarget': ['목표는 항상 시민 세력.', '목표는 아무 세력이나 가능.'],
      'executioner.mustSurvive': ['목표 처형 후에도 끝까지 살아야 승리.', '목표가 처형되면 이후 죽어도 승리.'],
      'executioner.nightImmune': ['밤에 기본 방어.', '밤 방어 없음.'],
      'witch.self': ['자기 자신 선택 가능.', '자기 자신 선택 불가.'],
      'witch.victimKnows': ['조종당한 사람이 알아챔.', '조종당한 사람은 모름.'],
      'witch.toWitchDoctor': ['개종되면 요술사가 됨.', '개종되면 이교도가 됨.'],
      'witch.curse': ['다섯 번째 밤부터 1회 저주 가능(모든 방어 무시, 범죄와 방문 기록 없음).', '저주 불가.'],
      'auditor.auditMafia': ['마피아 회계 가능.', '마피아 회계 불가.'],
      'auditor.auditImmune': ['밤 무적 직업 회계 가능.', '밤 무적 직업 회계 불가.'],
      'auditor.uses': ['회계 {n}회 가능.', '회계 횟수 무제한.'],
      'judge.twoCourts': ['부패한 재판 2회 가능.', '부패한 재판 1회만 가능.'],
      'judge.cooldown': ['재판 사이 하루 휴식.', '재판을 연달아 열 수 있음.'],
      'judge.votes': ['재판 때 {n}표 행사.', ''],
      'nymph.repeat': ['같은 대상 연속 현혹 가능.', '같은 대상 연속 현혹 불가.'],
      'cultist.convertImmune': ['밤 무적 대상도 개종 가능.', '밤 무적 대상은 개종 불가.'],
      'cultist.cooldown': ['개종 후 {n}밤 휴식.', '매일 밤 개종 가능.'],
      'witchDoctor.saves': ['구원 {n}회 가능.', '구원 횟수 무제한.'],
      'witchDoctor.cooldown': ['구원 후 하루 휴식.', '구원 후 휴식 없음.'],
      'witchDoctor.detectImmune': ['검출 면역.', '검출 면역 없음.'],
      'arsonist.spread': ['불탄 사람이 방문한 집에도 불이 번짐.', '휘발유가 묻은 집에만 불이 붙음.'],
      'arsonist.absolute': ['강력한 불(밤 무적 무시, 치료 불가).', '기본 불(밤 방어에 막히고 치료 가능).'],
      'arsonist.defense': ['밤에 기본 방어.', '밤 방어 없음.'],
      'arsonist.victimKnows': ['휘발유가 묻은 사람이 알아챔.', '휘발유가 묻은 사람은 모름.'],
      'arsonist.douseBlockers': ['능력을 막으러 온 사람에게 휘발유를 뿌림.', '능력을 막으러 온 사람에게 휘발유를 뿌리지 않음.'],
      'serialKiller.defense': ['밤에 기본 방어.', '밤 방어 없음.'],
      'serialKiller.killBlockers': ['능력을 막으러 온 사람을 죽임.', '능력이 차단되면 그날 밤 공격 불가.'],
      'serialKiller.beatsArson': ['방화범과 1대1이면 승리.', '방화범과 1대1이면 방화범 승리.'],
      'serialKiller.detectImmune': ['검출 면역.', '검출 면역 없음.'],
      'serialKiller.chargeUp': ['공격을 하룻밤 쉬면 다음 밤 강력한 공격.', '쉬어도 공격 세기 그대로.'],
      'massMurderer.defense': ['밤에 기본 방어.', '밤 방어 없음.'],
      'massMurderer.self': ['자기 집 선택 가능.', '자기 집 선택 불가.'],
      'massMurderer.cooldown': ['학살 후 {n}밤 휴식.', '매일 밤 학살 가능.'],
      'massMurderer.detectImmune': ['검출 면역.', '검출 면역 없음.'],
      'electro.chargeBlockers': ['능력을 막으러 온 사람도 대전.', '능력을 막으러 온 사람은 대전하지 않음.']
    },
    // 보안관이 수상하다고 보는 대상, 검시관이 확인하는 것 (설정에 따라 목록으로)
    SHERIFF: { findMafia: '마피아', findSK: '연쇄 살인마', findArson: '방화범', findMM: '대량 학살자', findCult: '이교도', findElectro: '감전마' },
    CORONER: { seeRole: '직업', seeWill: '유언', seeCause: '사인', seeVisitors: '방문한 직업' },
    DEF_OPT: { godfather: 'nightImmune', executioner: 'nightImmune', arsonist: 'defense', serialKiller: 'defense', massMurderer: 'defense' }
  };

  // 밤 능력 결과: 능력을 쓴 사람에게만 보이는 문구 (능력 적용 시간 끝에 한꺼번에)
  //   {이름} 대상, {대상} 대상이 찾아간 사람, {목록} 여러 이름이나 항목, {직업} 직업 이름, {였} 받침에 맞춰 '이었'/'였'
  var RESULT = {
    sheriff:      { mafia: '{이름}님은 마피아 세력입니다!', cult: '{이름}님은 이교 집단입니다!', role: '{이름}님은 {직업}입니다!', clean: '{이름}님은 수상하지 않습니다.' },
    investigator: { crimes: '{이름}님이 저지른 범죄: {목록}', none: '{이름}님은 아무 범죄도 저지르지 않았습니다.', role: '{이름}님의 정체는 {직업}입니다.' },
    detective:    { went: '{이름}님은 오늘 밤 {대상}님의 집에 갔습니다.', stay: '{이름}님은 오늘 밤 아무 데도 가지 않았습니다.' },
    lookout:      { seen: '오늘 밤 {이름}님의 집을 찾아온 사람: {목록}', none: '오늘 밤 {이름}님의 집에는 아무도 찾아오지 않았습니다.' },
    coroner:      { role: '{이름}님의 정체는 {직업}{였}습니다.', cause: '{이름}님의 사인: {목록}', will: '{이름}님의 유언: {목록}', noWill: '{이름}님은 유언을 남기지 않았습니다.',
                    visitors: '그날 밤 {이름}님을 찾아온 직업: {목록}', noVisitors: '그날 밤 {이름}님을 찾아온 사람은 없었습니다.', visited: '그날 밤 {이름}님은 {대상}님의 집에 갔습니다.',
                    cleaned: '{이름}님의 시신은 누군가 깨끗이 치워 버려 아무것도 알아낼 수 없었습니다.' },
    doctor:       { saved: '{이름}님이 공격받았지만 당신이 살려 냈습니다!' },
    bodyguard:    { fought: '{이름}님을 노린 공격자와 맞서 싸웠습니다.' },
    masonLeader:  { ok: '{이름}님이 비밀조합에 들어왔습니다.', joined: '비밀조합장이 찾아와 함께하자고 했고, 당신은 비밀조합원이 되었습니다. 이제 밤에 조합원끼리 대화할 수 있습니다.',
                    fail: '{이름}님은 시민이 아니라 영입하지 못했습니다.', zealot: '{이름}님은 이교 세력이었습니다. 처단하러 찾아갔습니다.', promoted: '비밀조합장이 죽어 당신이 새 비밀조합장이 되었습니다.' },
    spy:          { kill: '마피아가 오늘 밤 {이름}님을 노렸습니다.', visit: '마피아 {직업}{가} 오늘 밤 {이름}님의 집에 갔습니다.', none: '마피아는 오늘 밤 아무도 노리지 않았습니다.' },
    jailor:       { jailed: '{이름}님을 감옥에 가뒀습니다. 감옥 채팅으로 대화하고, 원하면 처형할 수 있습니다.', skipped: '오늘은 처형이 있었기 때문에 아무도 가두지 못했습니다.', cancel: '오늘은 아무도 가두지 않기로 합니다.' },
    jailedMe:     '당신은 감옥에 갇혔습니다. 오늘 밤에는 능력을 쓸 수 없고, 간수와 대화할 수 있습니다.',
    vigilante:    { guilt: '당신이 쏜 {이름}님은 시민이었습니다. 죄책감이 밀려옵니다...' },
    veteran:      { shot: '경계 중에 찾아온 {이름}님을 쐈습니다.' },
    citizen:      { vestUsed: '방탄조끼를 입었습니다. 이제 조끼가 없습니다.' },
    visitJailed:  '{이름}님의 집에 갔지만 아무도 없었습니다.',
    kidnapper:    { jailed: '{이름}님을 납치해 가뒀습니다. 감옥 채팅으로 대화하고, 원하면 처형할 수 있습니다.', skipped: '오늘은 처형이 있었기 때문에 아무도 납치하지 못했습니다.', cancel: '오늘은 아무도 납치하지 않기로 합니다.', taken: '{이름}님은 이미 다른 사람에게 갇혀 있어 납치하지 못했습니다.' },
    jailName:     { jailor: '간수', kidnapper: '간수' },   // 감옥 채팅에서 가둔 사람의 이름 대신 보이는 글자
    consigliere:  { role: '{이름}님의 정체는 {직업}입니다.', faction: '{이름}님은 {직업} 세력입니다.' },
    agent:        { went: '{이름}님은 오늘 밤 {대상}님의 집에 갔습니다.', stay: '{이름}님은 오늘 밤 아무 데도 가지 않았습니다.', seen: '오늘 밤 {이름}님의 집을 찾아온 사람: {목록}', none: '오늘 밤 {이름}님의 집에는 아무도 찾아오지 않았습니다.' },
    janitor:      { cleaned: '{이름}님의 흔적을 지웠습니다. 정체는 {직업}{였}습니다.', will: '{이름}님의 유언: {목록}', noWill: '{이름}님은 유언을 남기지 않았습니다.' },
    beguiler:     { known: '누군가가 당신 뒤에 숨어 있는 것 같습니다.' },
    disguiser:    { done: '당신은 {이름}님의 모습을 빼앗았습니다. 이제부터 모두에게 {이름}님으로 보입니다.', stolen: '변장자가 당신의 모습을 빼앗았습니다.' },
    godfather:    { recruited: '{이름}님이 조직에 들어왔습니다. 이제 {직업}입니다.', joined: '대부의 제안을 받아들여 마피아가 되었습니다. 당신은 이제 {직업}입니다.', fail: '{이름}님은 영입 제안을 거절했습니다.', demoted: '마피아가 당신 혼자 남아 마피아 일원으로 직접 나서게 되었습니다.' },
    survivor:     { vestUsed: '방탄조끼를 입었습니다.' },
    amnesiac:     { done: '{이름}님의 무덤 앞에서 기억을 되찾았습니다. 당신은 이제 {직업}입니다.', fail: '{이름}님의 정체({직업})으로는 바뀔 수 없습니다.', public: '기억상실자가 {직업}의 기억을 되찾았습니다.' },
    jester:       { curse: '처형된 어릿광대의 저주가 유죄에 투표한 사람에게 내립니다...' },
    executioner:  { toJester: '목표가 밤에 죽어 버렸습니다. 당신은 이제 어릿광대입니다. 투표로 처형당하면 승리합니다.', failed: '목표가 처형되지 못하고 죽었습니다. 당신은 실패자입니다. 다음 밤 스스로 목숨을 끊습니다.' },
    busDriver:    { dodged: '버스에 치일 뻔했지만 가까스로 피했습니다.' },
    witch:        { done: '{이름1}님을 조종해 {이름2}님에게 능력을 쓰게 했습니다.', fail: '{이름1}님은 조종할 수 있는 능력이 없었습니다.',
                    bus: '{이름1}님을 조종하자 버스가 멈춰 섰습니다. 오늘 밤 버스는 아무도 태우지 못합니다.', busVictim: '행동을 제어하는 사악한 지배 마법을 느낍니다. 당신은 하던 행동을 멈추었습니다!' },
    auditor:      { done: '{이름}님의 장부를 고쳐 {직업}로 만들었습니다.', fail: '{이름}님의 장부는 고칠 수 없었습니다.', me: '누군가 당신의 장부를 고쳤습니다. 당신은 이제 {직업}입니다.' },
    nymph:        { done: '내일 낮에는 {이름}님의 목소리로 말할 수 있습니다. "빌린 목소리" 채팅을 쓰세요.', me: '님프에게 현혹되어 내일은 말할 수 없습니다.', repeat: '같은 사람을 이틀 연속 현혹할 수 없습니다.' },
    cult:         { converted: '{이름}님을 이교 집단으로 개종했습니다.', fail: '{이름}님은 개종되지 않았습니다.', me: '당신은 이교 집단에 개종되었습니다. 이제 {직업}입니다. 이교 집단만 남으면 승리합니다.', doctorKnow: '{이름}님에게 누군가 개종을 시도했습니다.' },
    witchDoctor:  { saved: '{이름}님을 구원해 이교 집단으로 이끌었습니다.', healed: '{이름}님이 공격받았지만 당신이 살려 냈습니다.' },
    arsonist:     { doused: '{이름}님의 집에 휘발유를 뿌렸습니다.', ignite: '휘발유를 뿌려 둔 집들에 불을 붙였습니다.', none: '휘발유를 뿌려 둔 집이 없습니다.', cleaned: '집에 머물며 집에 묻은 휘발유를 걷어 냈습니다.' },
    serialKiller: { blocker: '당신을 붙잡아 둔 {이름}님을 대신 죽였습니다.' },
    massMurderer: { none: '{이름}님의 집에는 아무도 없었습니다.', killed: '{이름}님의 집에서 {목록}님을 죽였습니다.' },
    electro:      { charged: '{이름}님에게 전기를 흘려 두었습니다.', zapped: '이미 전기가 흐르던 {이름}님을 다시 찾아가 감전시켰습니다.' },
    promoted:     { mafioso: '공격할 수 있는 마피아가 없어 당신이 마피아 일원이 되었습니다.', godfather: '대부가 죽어 당신이 새 대부가 되었습니다.' },
    // 탐정이 보는 범죄 이름 (한국판 범죄목록 표)
    CRIME: { trespass: '무단침입', kidnap: '납치', corruption: '부패', identity: '신분도용', soliciting: '호객행위', murder: '살인', disturbing: '치안을 어지럽힘', conspiracy: '음모', destruction: '재물 손괴', arson: '방화' }
  };

  // 판이 끝나면 받는 재화 (계정이 연결된 참가자만)
  //   join 끝까지 참가, win 이긴 쪽 (세력 배율이 붙음), survive 끝까지 생존
  var REWARD = {
    join: 10, win: 20, survive: 5,
    // 세력 배율: 시민 기준. 이겼을 때의 승리 보상에만 곱한다 (직업별 보너스는 없앰). 참가, 생존은 그대로. 그 뒤 인원 보너스. 직업은 판이 끝났을 때의 직업 기준
    factionMult: { town: 1, mafia: 1.5, nb: 1.3, ne: 1.5, nk: 3 },
    minPlayers: 6, minMinutes: 5,   // 6명 이상, 5분 이상 진행한 판만 보상
    perPlayer: 0.1, basePlayers: 5,  // 인원 보너스: 5명 넘는 한 명마다 10% 더 (6명 110%, 15명 200%)
  };

  var REWARD_TEXT = '이번 판 보상: 재화 +{합계}, 경험치 +{경험치} (참가 {참가}, 승리 {승리}, 세력 {세력}% +{세력보너스}, 생존 {생존}, 인원 보너스 {인원}% +{보너스}). 지금 {보유}개.';
  // 러시안 룰렛: 죽은 사람(계정)만 무덤에서. 판돈과 수수료는 거는 순간 계정에서 빠지고, 결과도 그 자리에서 정해진다 (나가도 취소 안 됨)
  // 총알 1발, 약실 6칸. 방아쇠를 당길 때마다 살아남으면 배당이 오른다: 1번 1.2배, 2번 1.5배, 3번 2배, 4번 3배, 5번 6배 (5번이면 자동으로 받음)
  // 수수료: 판돈의 fee 만큼 따로 낸다 (판돈 100, 수수료 10% → 110이 빠짐). 모인 수수료는 판이 끝날 때 살아남은 계정 플레이어가 똑같이 나눔 (소수점 버림)
  // 직업별로 저지를 수 있는 범죄 (탐정 조사에 나오는 것. engine.js 의 crime() 호출과 맞춘 표). 키는 RESULT.CRIME
  // [범죄, 생기는 조건]. 조건 문장은 직업 도감과 직업 카드에 그대로 보인다
  var V = '밤에 능력을 쓰려고 남의 집에 가면', K = '자기 능력으로 누군가 죽으면';
  var ROLE_CRIME_RULES = {
    mayor: [['corruption', '낮에 정체를 공개하면']], marshal: [['corruption', '낮에 집단처형을 선포하면']],
    masonLeader: [['soliciting', '영입하러 가면'], ['trespass', '영입하려던 사람이 이교도라 죽이면'], ['murder', '영입하려던 이교도를 죽이면'], ['conspiracy', '밤에 비밀조합 대화를 하면']],
    crier: [['disturbing', '밤에 익명으로 말하면']],
    investigator: [['trespass', V]], detective: [['trespass', V]], lookout: [['trespass', V]],
    escort: [['soliciting', '누군가를 막으러 가면'], ['disturbing', '막은 사람이 시민 세력이면']],
    busDriver: [['murder', '자리를 바꾼 탓에 바뀐 대상이 죽으면']],
    bodyguard: [['murder', '지키던 사람을 공격한 사람을 반격으로 죽이면']],
    vigilante: [['trespass', V], ['murder', K]],
    jailor: [['kidnap', '누군가를 가두면'], ['murder', '가둔 사람을 처형하면']],
    veteran: [['destruction', '경계를 서면'], ['murder', '경계 중 찾아온 사람을 쏘아 죽이면']],
    spy: [['trespass', '처음부터 늘 있음']],
    godfather: [['trespass', '마피아 공격을 직접 실행하러 가면'], ['soliciting', '영입하러 가면'], ['murder', K]],
    mafioso: [['trespass', '마피아 공격을 직접 실행하러 가면'], ['murder', K]],
    disguiser: [['identity', '사람을 죽이고 신분을 훔치면 (무단침입은 남지 않음)'], ['murder', K]],
    kidnapper: [['kidnap', '누군가를 가두면'], ['murder', '가둔 사람을 처형하면']],
    consort: [['soliciting', '누군가를 막으러 가면'], ['disturbing', '막은 사람이 시민 세력이면']],
    consigliere: [['trespass', V]], agent: [['trespass', V]], framer: [['trespass', V]], janitor: [['trespass', V]],
    beguiler: [['trespass', V], ['murder', '숨어 있던 사람이 그날 밤 죽으면']],
    auditor: [['corruption', '회계를 하면']],
    judge: [['corruption', '부패한 재판을 열면'], ['disturbing', '밤에 익명으로 말하면']],
    nymph: [['disturbing', '누군가를 현혹하면']],
    cultist: [['soliciting', '개종을 실행하러 가면'], ['conspiracy', '개종에 성공하면']],
    witchDoctor: [['conspiracy', '구원으로 개종시키면']],
    arsonist: [['trespass', V], ['destruction', '불을 지르면'], ['arson', '불을 지르면'], ['murder', K]],
    serialKiller: [['trespass', V], ['murder', K]],
    massMurderer: [['trespass', V], ['murder', K], ['destruction', '한 밤에 두 명 이상 죽이면']],
    electro: [['trespass', V], ['murder', K]]
  };
  var ROLE_CRIMES = {}; Object.keys(ROLE_CRIME_RULES).forEach(function (k) { ROLE_CRIMES[k] = ROLE_CRIME_RULES[k].map(function (x) { return x[0]; }).filter(function (c, i, a) { return a.indexOf(c) === i; }); });
  // 조작자에게 조작당하면 누구든 범죄 하나가 무작위로 더해지고, 관리인이 청소한 시체에는 재물 손괴가 남는다
  var CRIME_EXTRA = ['조작자에게 조작당하면 직업과 관계없이 범죄 하나가 무작위로 더해집니다.', '관리인이 청소한 시체에는 재물 손괴가 남습니다.'];
  var ROULETTE = { fee: 0.1, min: 10, max: 300, chambers: 6 };
  var ROULETTE_TEXT = '러시안 룰렛 수수료 정산 +{수수료} (무덤에서 모인 수수료 {모인}을 살아남은 {인원}명이 나눔).';
  var REWARD_NONE = '이번 판은 보상이 없습니다. 6명 이상이 5분 넘게 진행한 판만 재화를 받습니다.';
  // 미션: 6명 이상, 5분 넘게 진행한 판(보상이 나오는 판)만 센다. 날은 한국 시각 0시, 주는 월요일 0시에 바뀐다
  // who: town 시민 세력, mafia 마피아 세력, neutral 중립 (nb, ne, nk), notTown 시민이 아닌 세력. cat: 직업 분류 (roles.js 의 cats)
  // need: 'win' 승리, 'winAlive' 살아서 승리, 'play' 판 수
  var MISSIONS = {
    daily: [
      { id: 'd_att',   name: '출석 체크',                    goal: 1, reward: 30, need: 'attend' },
      { id: 'd_town',  name: '시민 세력으로 1회 승리',        goal: 1, reward: 50, need: 'win', who: 'town' },
      { id: 'd_other', name: '시민이 아닌 세력으로 1회 승리', goal: 1, reward: 60, need: 'win', who: 'notTown' }
    ],
    weekly: {
      town: [
        { id: 'w_t_invest',  name: '시민 조사직으로 3회 승리',     goal: 3, reward: 300, need: 'win', who: 'town', cat: 'invest' },
        { id: 'w_t_killing', name: '시민 살인직으로 3회 승리',     goal: 3, reward: 300, need: 'win', who: 'town', cat: 'killing' },
        { id: 'w_t_protect', name: '시민 방어직으로 3회 승리',     goal: 3, reward: 300, need: 'win', who: 'town', cat: 'protect' },
        { id: 'w_t_admin',   name: '시민 행정직으로 3회 승리',     goal: 3, reward: 250, need: 'win', who: 'town', cat: 'admin' },
        { id: 'w_t_alive',   name: '시민 세력으로 살아서 3회 승리', goal: 3, reward: 300, need: 'winAlive', who: 'town' },
        { id: 'w_t_play',    name: '시민 세력으로 5판 플레이',      goal: 5, reward: 250, need: 'play', who: 'town' }
      ],
      mafia: [
        { id: 'w_m_win',     name: '마피아 세력으로 3회 승리',       goal: 3, reward: 320, need: 'win', who: 'mafia' },
        { id: 'w_m_killing', name: '마피아 살인직으로 2회 승리',     goal: 2, reward: 300, need: 'win', who: 'mafia', cat: 'killing' },
        { id: 'w_m_support', name: '마피아 지원직으로 2회 승리',     goal: 2, reward: 300, need: 'win', who: 'mafia', cat: 'support' },
        { id: 'w_m_decept',  name: '마피아 속임수직으로 2회 승리',   goal: 2, reward: 300, need: 'win', who: 'mafia', cat: 'deception' },
        { id: 'w_m_alive',   name: '마피아 세력으로 살아서 2회 승리', goal: 2, reward: 320, need: 'winAlive', who: 'mafia' },
        { id: 'w_m_play',    name: '마피아 세력으로 4판 플레이',      goal: 4, reward: 250, need: 'play', who: 'mafia' }
      ],
      neutral: [
        { id: 'w_n_nk',    name: '중립 살인직으로 2회 승리',   goal: 2, reward: 350, need: 'win', who: 'nk' },
        { id: 'w_n_ne',    name: '중립 악으로 2회 승리',       goal: 2, reward: 330, need: 'win', who: 'ne' },
        { id: 'w_n_nb',    name: '중립 선으로 3회 승리',       goal: 3, reward: 300, need: 'win', who: 'nb' },
        { id: 'w_n_alive', name: '중립으로 살아서 2회 승리',   goal: 2, reward: 330, need: 'winAlive', who: 'neutral' },
        { id: 'w_n_play',  name: '중립으로 4판 플레이',        goal: 4, reward: 250, need: 'play', who: 'neutral' }
      ]
    },
    FAC_NAME: { town: '시민', mafia: '마피아', neutral: '중립' }
  };

  // 직업 칭호: 그 직업으로 10번 이기면 얻는다
  var ROLE_TITLES = {
    mayor: '민심의 대변자',
    marshal: '철의 지휘관',
    citizen: '평범함의 힘',
    masonLeader: '비밀결사의 수장',
    mason: '맹세한 형제',
    crier: '광장의 목소리',
    sheriff: '마을의 보안관',
    investigator: '명탐정',
    coroner: '시신이 말하는 자',
    detective: '끈질긴 추적자',
    lookout: '잠들지 않는 눈',
    doctor: '백의의 수호자',
    escort: '밤의 꽃',
    busDriver: '막차의 운전수',
    bodyguard: '살아 있는 방패',
    vigilante: '정의의 방아쇠',
    jailor: '철창의 주인',
    veteran: '전장의 생존자',
    spy: '그림자 속 귀',
    godfather: '밤의 대부',
    mafioso: '충직한 총잡이',
    disguiser: '천의 얼굴',
    kidnapper: '어둠의 손길',
    consort: '유혹의 손길',
    consigliere: '대부의 오른팔',
    blackmailer: '침묵의 거래상',
    agent: '보이지 않는 요원',
    framer: '누명의 설계자',
    janitor: '흔적 없는 청소부',
    beguiler: '숨어든 그림자',
    survivor: '끝까지 버틴 자',
    amnesiac: '되찾은 기억',
    jester: '광장의 광대',
    executioner: '집요한 집행자',
    witch: '꼭두각시 조종사',
    auditor: '냉정한 회계사',
    judge: '부패한 법관',
    scumbag: '마을의 골칫거리',
    nymph: '달콤한 속삭임',
    cultist: '광신의 전도사',
    witchDoctor: '저주받은 치유사',
    arsonist: '불꽃의 예술가',
    serialKiller: '피 묻은 칼날',
    massMurderer: '학살의 밤',
    electro: '번개를 부르는 자'
  };
  // 꾸미기 상점: kind title 칭호(대기실, 순위표에 이름 옆) / nickFx 닉네임 효과(게임 안 이름 글자) / bg 배경(내 화면 뒤) / exec 처형 방식(사형대에서 고름)
  //   fx 는 화면 꾸미기 이름(index.html 의 .nfx-이름, .bg-이름). desc 는 상점에 보이는 한 줄 설명. 줄을 더해서 상품을 늘릴 수 있다
  //   배경을 사지 않으면 무지색. 시간의 흐름은 낮, 저녁, 밤에 따라 하늘이 바뀌는 배경
  // 업적: 직업 첫 승리, 분류 정복, 세력 정복, 모든 직업, 특수 상황. 보상 재화는 달성할 때 한 번
  var ACH_REWARD = { role: 30, group: 150, faction: 500, all: 2000 };
  var ACH_TEXT = {
    role: '{직업} 첫 승리', roleDesc: '{직업} 직업으로 처음 승리한다.',
    group: '{분류} 정복', groupDesc: '{분류} {수}개 직업으로 모두 한 번씩 승리한다.',
    faction: '{세력} 정복', factionDesc: '{세력}의 {수}개 직업으로 모두 한 번씩 승리한다.',
    all: '모든 직업 정복', allDesc: '{수}개 직업으로 모두 한 번씩 승리한다.',
    got: '업적 달성: {업적} (재화 +{재화})', 
    all_got: '{이름}님이 업적 "{업적}"을(를) 달성해 재화 {재화}을(를) 받았습니다.'
  };
  // 중립 선, 중립 악 단독 승리 (대립 세력 없이 끝난 판에서 이김. 중립 살인직, 이교 집단 제외)
  var ACH_SOLO = [
    { role: 'survivor',    name: '홀로 살아남은 자', reward: 400, desc: '생존자로 단독 승리한다.' },
    { role: 'jester',      name: '최후의 웃음',     reward: 300, desc: '어릿광대로 단독 승리한다.' },
    { role: 'executioner', name: '집행 완료',       reward: 500, desc: '처형자로 단독 승리한다.' },
    { role: 'amnesiac',    name: '기억 없는 승자',  reward: 500, desc: '직업을 기억하지 않은 기억상실자로 단독 승리한다.' },
    { role: 'witch',       name: '영원한 고독',     reward: 350, desc: '마녀로 단독 승리한다.' },
    { role: 'auditor',     name: '장부 정리',       reward: 500, desc: '회계사로 단독 승리한다.' },
    { role: 'judge',       name: '공포의 판결',     reward: 300, desc: '판사로 단독 승리한다.' },
    { role: 'nymph',       name: '빼앗은 목소리',   reward: 300, desc: '님프로 단독 승리한다.' },
    { role: 'scumbag',     name: '세상의 끝에서',   reward: 300, desc: '인간쓰레기로 단독 승리한다.' }
  ];
  var ACH_SPECIAL = [
    { id: 'reverse',     name: '역전 재판',          reward: 300, desc: '판사로 살아 있는 날, 집단처형을 선포한 원수가 그날 처형된다.' },
    { id: 'roadkill',    name: '로드킬',             reward: 300, desc: '버스기사로 자리를 바꿔, 살인직이 자기 공격에 죽게 한다.' },
    { id: 'vetMulti',    name: '노장은 죽지 않는다', reward: 400, desc: '퇴역군인으로 한 밤에 네 명 이상을 사살한다.' },
    { id: 'docSaves',    name: '신의 손',            reward: 300, desc: '의사로 한 판에 공격받은 사람을 세 번 살린다.' },
    { id: 'hellfire',    name: '지옥불',             reward: 400, desc: '방화범으로 한 번에 불을 질러, 바로 전 낮의 생존 인원 절반 이상을 죽인다.' },
    { id: 'leatherface', name: '레더페이스',         reward: 400, desc: '대량 학살자로 한 번에 네 명 이상을 죽인다.' },
    { id: 'birth',       name: '태생의 차이',        reward: 300, desc: '요술사로 서로 다른 두 사람을 구원했는데, 한 명은 개종되고 다른 한 명은 개종되지 않는다.' }
  ];
  var SHOP = [
    { id: 'f_glow',    kind: 'nickFx', name: '은은한 빛',    price: 100, fx: 'glow' },
    { id: 'f_shadow',  kind: 'nickFx', name: '짙은 그림자',  price: 100, fx: 'shadow' },
    { id: 'f_breath',  kind: 'nickFx', name: '숨 쉬는 빛',   price: 250, fx: 'breath' },
    { id: 'x_nick',    kind: 'etc',  name: '닉네임 변경권', price: 100, fx: 'nickTicket', consumable: true, desc: '계정 닉네임을 한 번 더 바꿀 수 있습니다 (처음 한 번은 무료)' },
    { id: 'e_shoot',   kind: 'exec', name: '총살형',      price: 80,  fx: 'shoot',      desc: '벽 앞에서 총살형' },
    { id: 'e_poison',  kind: 'exec', name: '독배',        price: 100, fx: 'poison',     desc: '독이 든 잔을 스스로 비움' },
    { id: 'e_guillotine', kind: 'exec', name: '단두대',   price: 120, fx: 'guillotine', desc: '단두대의 칼날' },
    { id: 'e_burn',    kind: 'exec', name: '화형',        price: 150, fx: 'burn',       desc: '장작더미 위의 화형' },
    { id: 'e_electric', kind: 'exec', name: '전기의자',   price: 180, fx: 'electric',   desc: '깜박이는 불빛과 전기의자' },
    { id: 'e_cement',  kind: 'exec', name: '시멘트 신발', price: 250, fx: 'cement',     desc: '마피아식 처형. 시멘트 신발을 신고 강물 속으로' },
    { id: 'b_rain',    kind: 'bg', name: '비 내리는 골목', price: 120, fx: 'rain',   desc: '가로등 아래로 빗줄기가 비스듬히 떨어집니다' },
    { id: 'b_fog',     kind: 'bg', name: '안개 낀 부두',   price: 120, fx: 'fog',    desc: '짙은 안개가 천천히 흘러갑니다' },
    { id: 'b_time',    kind: 'bg', name: '시간의 흐름',    price: 150, fx: 'time',   desc: '낮, 저녁, 밤에 따라 하늘과 사형대가 바뀝니다' },
    { id: 'b_search',  kind: 'bg', name: '서치라이트',     price: 150, fx: 'search', desc: '두 줄기 불빛이 어둠을 천천히 훑습니다' },
    { id: 'b_moon',    kind: 'bg', name: '핏빛 달',        price: 180, fx: 'moon',   desc: '붉은 보름달 앞으로 구름이 지나갑니다' },
    { id: 'b_cards',   kind: 'bg', name: '뒷골목 도박판',  price: 200, fx: 'cards',  desc: '초록 탁자 위로 카드가 천천히 떨어집니다' },
    { id: 'b_space',   kind: 'bg', name: '은하 저편',      price: 600, fx: 'space',  desc: '별이 반짝이고, 은하가 돌고, 태양이 타오릅니다' },
    // 유언: 내가 죽었을 때 모두에게 뜨는 유언 팝업의 테두리, 바탕, 글꼴
    { id: 'w_parch',   kind: 'will', name: '양피지',      price: 120, fx: 'parch',  desc: '누렇게 바랜 종이에 명조 글씨' },
    { id: 'w_type',    kind: 'will', name: '타자기',      price: 140, fx: 'type',   desc: '잉크가 번진 타자기 글자' },
    { id: 'w_blood',   kind: 'will', name: '피로 쓴 편지', price: 200, fx: 'blood', desc: '검붉은 테두리와 떨리는 손글씨' },
    { id: 'w_gold',    kind: 'will', name: '금박 장식',   price: 260, fx: 'gold',   desc: '금빛 이중 테두리의 격식 있는 편지' },
    { id: 'w_eldritch', kind: 'will', name: '심연의 인장', price: 320, fx: 'eldritch', desc: '청록 촉수가 감싼 봉인된 유언' },
    // 펫: 로비에서 캐릭터 오른쪽, 게임 장면 그림에도 함께
    { id: 'p_cat',   kind: 'pet', name: '검은 고양이',   price: 180, fx: 'cat',   desc: '불길한 밤에 어울리는 노란 눈의 고양이' },
    { id: 'p_crow',  kind: 'pet', name: '까마귀',       price: 200, fx: 'crow',  desc: '어깨 높이에서 마을을 내려다보는 까마귀' },
    { id: 'p_hound', kind: 'pet', name: '사냥개',       price: 240, fx: 'hound', desc: '충직하게 곁을 지키는 검은 사냥개' },
    { id: 'p_owl',   kind: 'pet', name: '부엉이',       price: 260, fx: 'owl',   desc: '밤을 지켜보는 커다란 눈' },
    { id: 'p_toad',  kind: 'pet', name: '늪 두꺼비',    price: 150, fx: 'toad',  desc: '인스머스 늪에서 데려온 두꺼비' },
    { id: 'p_spawn', kind: 'pet', name: '심연의 새끼',  price: 420, fx: 'spawn', desc: '작은 촉수가 꿈틀거리는 무언가' },
    // 캐릭터 (모자, 옷): 장면 가운데의 내 캐릭터와 로비 캐릭터
    { id: 'h_fedora',  kind: 'hat', name: '중절모',     price: 120, fx: 'fedora', desc: '진홍 띠를 두른 검은 중절모' },
    { id: 'h_beret',   kind: 'hat', name: '베레모',     price: 90,  fx: 'beret',  desc: '비스듬히 눌러 쓴 베레모' },
    { id: 'h_top',     kind: 'hat', name: '실크햇',     price: 150, fx: 'top',    desc: '높고 반듯한 신사의 모자' },
    { id: 'h_hood',    kind: 'hat', name: '교단 두건',  price: 160, fx: 'hood',   desc: '얼굴을 가리는 뾰족한 두건' },
    { id: 'o_trench',  kind: 'outfit', name: '트렌치코트', price: 150, fx: 'trench', desc: '깃을 세운 탐정의 코트' },
    { id: 'o_suit',    kind: 'outfit', name: '검은 정장',  price: 180, fx: 'suit',   desc: '진홍 넥타이를 맨 정장' },
    { id: 'o_robe',    kind: 'outfit', name: '교단 로브',  price: 220, fx: 'robe',   desc: '바닥까지 끌리는 짙은 초록 로브' },
    { id: 'o_cape',    kind: 'outfit', name: '진홍 망토',  price: 260, fx: 'cape',   desc: '안감이 붉은 긴 망토' },
    // 거점: 장면 왼쪽의 내 건물과 로비 뒤의 건물 (기본은 오두막)
    { id: 'k_mansion', kind: 'base', name: '저택',       price: 300, fx: 'mansion', desc: '불 켜진 창이 많은 2층 저택' },
    { id: 'k_light',   kind: 'base', name: '등대',       price: 260, fx: 'light',   desc: '바다를 비추는 외딴 등대' },
    { id: 'k_clock',   kind: 'base', name: '시계탑',     price: 320, fx: 'clock',   desc: '멈춘 시계가 달린 탑' },
    { id: 'k_church',  kind: 'base', name: '낡은 교회',  price: 280, fx: 'church',  desc: '뾰족한 첨탑의 버려진 교회' },
    // 배경 풍경: 장면 뒤쪽 먼 풍경
    { id: 'v_city',    kind: 'scene', name: '아컴 시가지',  price: 150, fx: 'city',     desc: '굴뚝과 지붕이 겹친 먼 도시' },
    { id: 'v_forest',  kind: 'scene', name: '검은 숲',      price: 150, fx: 'forest',   desc: '뾰족한 침엽수가 늘어선 숲' },
    { id: 'v_harbor',  kind: 'scene', name: '인스머스 항구', price: 200, fx: 'harbor',  desc: '물결과 부두, 멀리 보이는 배' },
    { id: 'v_mount',   kind: 'scene', name: '광기의 산맥',  price: 300, fx: 'mountain', desc: '하늘을 찌르는 검은 산봉우리' },
    // ── 추가 상품 (종류마다 5개). req 가 있으면 그 업적을 달성해야 살 수 있다 ──
    { id: 'f_ember',   kind: 'nickFx', name: '타오르는 불씨', price: 180, fx: 'ember' },
    { id: 'f_frost',   kind: 'nickFx', name: '서리',          price: 180, fx: 'frost' },
    { id: 'f_neon',    kind: 'nickFx', name: '네온사인',      price: 220, fx: 'neon' },
    { id: 'f_gold',    kind: 'nickFx', name: '금빛',          price: 400, fx: 'gold', req: 'f_town' },
    { id: 'f_abyss',   kind: 'nickFx', name: '심연의 물결',   price: 400, fx: 'abyss', req: 'g_cult' },
    { id: 'e_arrow',   kind: 'exec', name: '화살 세례',   price: 120, fx: 'arrow',  desc: '성벽 위 궁수들의 화살' },
    { id: 'e_plank',   kind: 'exec', name: '판자 걷기',   price: 140, fx: 'plank',  desc: '해적선 뱃전의 판자 끝으로' },
    { id: 'e_cannon',  kind: 'exec', name: '대포',        price: 200, fx: 'cannon', desc: '광장 한가운데의 대포' },
    { id: 'e_beast',   kind: 'exec', name: '맹수 우리',   price: 240, fx: 'beast',  desc: '굶주린 짐승이 기다리는 우리 속으로' },
    { id: 'e_abyss',   kind: 'exec', name: '심연의 제물', price: 500, fx: 'abyss',  desc: '촉수가 사형수를 바다 밑으로 끌고 간다', req: 'all' },
    { id: 'b_snow',    kind: 'bg', name: '눈 내리는 밤',   price: 150, fx: 'snow',   desc: '굵은 눈송이가 천천히 내려앉습니다' },
    { id: 'b_ember',   kind: 'bg', name: '불타는 마을',    price: 180, fx: 'ember',  desc: '붉은 불씨가 하늘로 날아오릅니다' },
    { id: 'b_aurora',  kind: 'bg', name: '오로라',         price: 220, fx: 'aurora', desc: '초록과 보랏빛 커튼이 일렁입니다' },
    { id: 'b_sea',     kind: 'bg', name: '밤바다',         price: 200, fx: 'sea',    desc: '달빛 아래 파도가 밀려옵니다' },
    { id: 'b_eye',     kind: 'bg', name: '지켜보는 눈',    price: 500, fx: 'eye',    desc: '어둠 속에서 거대한 눈이 천천히 깜박입니다', req: 'f_mafia' },
    { id: 'w_news',    kind: 'will', name: '신문 1면',     price: 140, fx: 'news',   desc: '호외로 뿌려진 신문 기사' },
    { id: 'w_ice',     kind: 'will', name: '얼어붙은 편지', price: 160, fx: 'ice',   desc: '서리가 낀 푸른 종이' },
    { id: 'w_ash',     kind: 'will', name: '타다 남은 쪽지', price: 180, fx: 'ash',  desc: '가장자리가 그을린 종이' },
    { id: 'w_royal',   kind: 'will', name: '왕실 칙서',    price: 300, fx: 'royal',  desc: '보랏빛 바탕에 금색 인장' },
    { id: 'w_neon',    kind: 'will', name: '네온 간판',    price: 400, fx: 'neon',   desc: '분홍빛 네온으로 빛나는 유언', req: 'f_neutral' },
    { id: 'p_rat',     kind: 'pet', name: '시궁쥐',       price: 120, fx: 'rat',    desc: '하수구에서 따라온 회색 쥐' },
    { id: 'p_bat',     kind: 'pet', name: '박쥐',         price: 180, fx: 'bat',    desc: '날개를 접고 매달린 작은 박쥐' },
    { id: 'p_snake',   kind: 'pet', name: '독사',         price: 220, fx: 'snake',  desc: '똬리를 튼 초록 독사' },
    { id: 'p_spider',  kind: 'pet', name: '거미',         price: 200, fx: 'spider', desc: '털이 북슬한 커다란 거미' },
    { id: 'p_fox',     kind: 'pet', name: '여우',         price: 450, fx: 'fox',    desc: '꼬리가 풍성한 붉은 여우' },
    { id: 'h_bowler',  kind: 'hat', name: '중산모',       price: 110, fx: 'bowler', desc: '둥근 꼭대기의 검은 모자' },
    { id: 'h_cap',     kind: 'hat', name: '헌팅캡',       price: 90,  fx: 'cap',    desc: '챙이 짧은 체크무늬 모자' },
    { id: 'h_cowboy',  kind: 'hat', name: '카우보이모자', price: 140, fx: 'cowboy', desc: '챙이 넓게 휜 가죽 모자' },
    { id: 'h_witch',   kind: 'hat', name: '마녀 모자',    price: 170, fx: 'witch',  desc: '끝이 꺾인 뾰족한 모자' },
    { id: 'h_crown',   kind: 'hat', name: '왕관',         price: 800, fx: 'crown',  desc: '모든 직업을 정복한 사람의 왕관', req: 'all' },
    { id: 'o_vest',    kind: 'outfit', name: '조끼와 셔츠', price: 120, fx: 'vest',    desc: '회색 조끼와 흰 셔츠' },
    { id: 'o_lab',     kind: 'outfit', name: '의사 가운',   price: 160, fx: 'lab',     desc: '청진기를 건 흰 가운' },
    { id: 'o_police',  kind: 'outfit', name: '경찰 제복',   price: 200, fx: 'police',  desc: '금빛 배지를 단 남색 제복' },
    { id: 'o_prison',  kind: 'outfit', name: '죄수복',      price: 140, fx: 'prison',  desc: '흑백 줄무늬 죄수복' },
    { id: 'o_judge',   kind: 'outfit', name: '법복',        price: 400, fx: 'judgeRobe', desc: '흰 깃을 단 검은 법복', req: 'reverse' },
    { id: 'k_mill',    kind: 'base', name: '풍차',         price: 260, fx: 'mill',    desc: '날개가 천천히 도는 풍차' },
    { id: 'k_circus',  kind: 'base', name: '서커스 천막', price: 280, fx: 'circus',  desc: '줄무늬 지붕의 커다란 천막' },
    { id: 'k_factory', kind: 'base', name: '공장',         price: 300, fx: 'factory', desc: '굴뚝 두 개가 솟은 벽돌 공장' },
    { id: 'k_tower',   kind: 'base', name: '마법사의 탑', price: 340, fx: 'tower',   desc: '창이 하나 켜진 외딴 돌탑' },
    { id: 'k_castle',  kind: 'base', name: '성',           price: 700, fx: 'castle',  desc: '깃발이 걸린 성벽과 망루', req: 'f_town' },
    { id: 'v_desert',  kind: 'scene', name: '사막 언덕',   price: 150, fx: 'desert',  desc: '모래 언덕과 선인장' },
    { id: 'v_swamp',   kind: 'scene', name: '늪지대',      price: 160, fx: 'swamp',   desc: '죽은 나무가 선 늪' },
    { id: 'v_ruins',   kind: 'scene', name: '고대 유적',   price: 220, fx: 'ruins',   desc: '무너진 기둥이 늘어선 유적' },
    { id: 'v_grave',   kind: 'scene', name: '공동묘지',    price: 200, fx: 'grave',   desc: '비석과 십자가가 늘어선 언덕' },
    { id: 'v_volcano', kind: 'scene', name: '화산',        price: 450, fx: 'volcano', desc: '연기를 뿜는 붉은 화산', req: 'vetMulti' },
    // 특수 업적 전용 상품
    { id: 'p_dove',    kind: 'pet',   name: '흰 비둘기',     price: 400, fx: 'dove', desc: '상처를 낫게 한다는 하얀 비둘기', req: 'docSaves' },
    { id: 'b_hell',    kind: 'bg',    name: '지옥불',        price: 500, fx: 'hell', desc: '바닥에서 불길이 치솟고 하늘이 붉게 탑니다', req: 'hellfire' },
    { id: 'a_mask',    kind: 'face',  name: '가죽 가면',     price: 450, fx: 'mask', desc: '꿰맨 자국이 남은 가죽 가면', req: 'leatherface' },
    { id: 'o_voodoo',  kind: 'outfit', name: '부두 주술복',  price: 450, fx: 'voodoo', desc: '뼈 장식을 단 주술사의 옷', req: 'birth' },
    { id: 'h_helmet',  kind: 'hat',   name: '낡은 철모',     price: 400, fx: 'helmet', desc: '총알 자국이 남은 퇴역군인의 철모', req: 'vetMulti' },
    // 중립 단독 승리 전용 상품
    { id: 'o_bulletvest', kind: 'outfit', name: '낡은 방탄조끼', price: 450, fx: 'bulletvest', desc: '총알 자국이 남은 생존자의 조끼', req: 'solo_survivor' },
    { id: 'h_jester',  kind: 'hat',   name: '광대 모자',     price: 400, fx: 'jesterhat', desc: '방울이 달린 두 갈래 모자', req: 'solo_jester' },
    { id: 'h_exechood', kind: 'hat',  name: '집행인 두건',   price: 500, fx: 'exechood', desc: '눈구멍만 뚫린 검은 두건', req: 'solo_executioner' },
    { id: 'a_bandage', kind: 'face',  name: '머리 붕대',     price: 500, fx: 'bandage', desc: '기억을 잃게 한 상처를 감싼 붕대', req: 'solo_amnesiac' },
    { id: 'p_cauldron', kind: 'pet',  name: '끓는 가마솥',   price: 450, fx: 'cauldron', desc: '보랏빛 거품이 끓어오르는 가마솥', req: 'solo_witch' },
    { id: 'h_visor',   kind: 'hat',   name: '회계사 차양',   price: 500, fx: 'visor', desc: '초록 차양이 달린 장부 정리용 모자', req: 'solo_auditor' },
    { id: 'h_wig',     kind: 'hat',   name: '판사 가발',     price: 400, fx: 'wig', desc: '하얀 곱슬 가발', req: 'solo_judge' },
    { id: 'p_fairy',   kind: 'pet',   name: '요정 불빛',     price: 400, fx: 'fairy', desc: '날개 달린 작은 빛', req: 'solo_nymph' },
    { id: 'v_dump',    kind: 'scene', name: '쓰레기장',      price: 400, fx: 'dump', desc: '버려진 것들이 쌓인 언덕', req: 'solo_scumbag' },
    // 얼굴: 캐릭터 얼굴에 쓰는 소품
    { id: 'a_glasses', kind: 'face', name: '안경',     price: 80,  fx: 'glasses',  desc: '동그란 금속테 안경' },
    { id: 'a_shades',  kind: 'face', name: '선글라스', price: 120, fx: 'shades',   desc: '빛 한 줄 안 들어오는 검은 안경' },
    { id: 'a_monocle', kind: 'face', name: '모노클',   price: 150, fx: 'monocle',  desc: '금줄이 달린 외알 안경' },
    { id: 'a_cig',     kind: 'face', name: '담배',     price: 90,  fx: 'cig',      desc: '연기가 피어오르는 담배' },
    { id: 'a_cigar',   kind: 'face', name: '시가',     price: 160, fx: 'cigar',    desc: '굵은 시가' },
    { id: 'a_gills',   kind: 'face', name: '아가미',   price: 220, fx: 'gills',    desc: '인스머스의 피를 이은 목덜미의 아가미' }
  ];

  // 직업 색: 직업 이름 글자, 직업 아이콘(등장 가능 직업), 직업 카드 제목에 쓰인다.
  //   한국판 -마피아- 나무위키 "방어 수준", "범죄목록" 표의 색상 코드 그대로. 표에 없던 직업은 '임시'로 표시 (세력 색 계열에서 골라 둠)
  var ROLE_COLOR = {
    // 시민
    mayor: '#44FF44', marshal: '#23EF32', citizen: '#33CC33', spy: '#66AA00', detective: '#00FF44', investigator: '#00FF66', lookout: '#44FF00',
    mason: '#00FF44', sheriff: '#00FF00', doctor: '#00FF00', coroner: '#00DD55', veteran: '#AAFF55',
    masonLeader: '#22FF77',  // 한국판(범죄목록 표)
    crier: '#66CC33',        // 한국판(범죄목록 표)
    escort: '#00FF00',       // 한국판(범죄목록 표)
    busDriver: '#55CC11',    // 한국판(범죄목록 표)
    bodyguard: '#00CC66',    // 한국판(범죄목록 표)
    vigilante: '#88CC00',    // 한국판(범죄목록 표)
    jailor: '#66CC00',       // 한국판(범죄목록 표)
    // 마피아
    mafioso: '#CC0000', godfather: '#FF4488', consigliere: '#FF5533', agent: '#FF2244', beguiler: '#BB3355', framer: '#DD6600', janitor: '#FF3333', blackmailer: '#DD0000',
    disguiser: '#DD6644',    // 한국판(범죄목록 표)
    kidnapper: '#AA3333',    // 한국판(범죄목록 표)
    consort: '#FF0000',      // 한국판(범죄목록 표)
    // 중립
    survivor: '#DDDD00', jester: '#FFAAFF', amnesiac: '#66FFDD', executioner: '#AACCFF',
    serialKiller: '#FF00CC', massMurderer: '#BB4455', arsonist: '#FFAA00', cultist: '#BB44AA', witchDoctor: '#AA55FF',
    witch: '#6622CC',        // 한국판(범죄목록 표)
    auditor: '#BBCC88',      // 한국판(범죄목록 표)
    judge: '#BB6655',        // 한국판(범죄목록 표)
    scumbag: '#993322',      // 한국판(범죄목록 표)
    nymph: '#EDF3D1',        // 한국판(범죄목록 표)
    electro: '#33CCFF'       // 임시
  };

  // 사형대 처형: 판결 팝업과 처형 방식. {이름} 사형수, {유죄} {무죄} 찬반 수
  //   METHODS: 처형 방식(상점에서 사서 사형대에서 고름. hang 은 기본). text 는 처형 직후 모두에게 보이는 묘사
  var EXEC = {
    tallyTitle: '찬반 결과', tally: '유죄 {유죄}, 무죄 {무죄}',
    sentenceTitle: '사형 확정', sentence: '{이름}님의 처형이 확정되었습니다.',
    acquitTitle: '무죄', acquit: '{이름}님은 무죄로 풀려났습니다.',
    choose: '{이름}님이 처형 방식을 고르고 있습니다.',
    farewell: '{이름}님과 마지막으로 이야기할 시간입니다.',
    revealTitle: '{이름}님의 정체',
    METHODS: {
      hang:       { name: '교수형',     text: '사형대의 발판이 꺼지고, {이름}님은 밧줄에 매달렸습니다.' },
      shoot:      { name: '총살형',     text: '벽 앞에 선 {이름}님에게 총성이 울렸습니다.' },
      guillotine: { name: '단두대',     text: '단두대의 칼날이 떨어지고, {이름}님의 처형이 끝났습니다.' },
      poison:     { name: '독배',       text: '{이름}님은 독이 든 잔을 비우고 조용히 눈을 감았습니다.' },
      burn:       { name: '화형',       text: '장작더미에 불이 붙고, {이름}님은 불길 속으로 사라졌습니다.' },
      electric:   { name: '전기의자',   text: '불빛이 깜박이고, 전기의자 위의 {이름}님이 고개를 떨궜습니다.' },
      cement:     { name: '시멘트 신발', text: '{이름}님은 시멘트 신발을 신은 채 강물 아래로 가라앉았습니다.' },
      arrow:      { name: '화살 세례',   text: '성벽 위에서 화살이 쏟아지고, {이름}님이 쓰러졌습니다.' },
      plank:      { name: '판자 걷기',   text: '{이름}님은 판자 끝까지 걸어가 검은 바다로 떨어졌습니다.' },
      cannon:     { name: '대포',        text: '굉음과 함께 대포가 불을 뿜고, {이름}님의 처형이 끝났습니다.' },
      beast:      { name: '맹수 우리',   text: '우리 문이 열리고, 굶주린 짐승이 {이름}님에게 달려들었습니다.' },
      abyss:      { name: '심연의 제물', text: '바다에서 솟은 촉수가 {이름}님을 감아 깊은 곳으로 끌고 들어갔습니다.' }
    }
  };

  var EVENT = {
    mayor:   { title: '시장이 나타났습니다!', text: '{이름}님이 시장임을 밝혔습니다. 이제부터 투표할 때 {표}표를 행사합니다.' },
    court:   { title: '부패한 재판이 시작됩니다!' },
    marshal: { title: '집단처형이 선포됩니다!' },
    reverse: { title: '역전 재판이 시작됩니다!' }
  };
  function br(t) { return String(t || '').replace(/\/n|\\n/g, '\n'); }   // 문구 안의 /n 은 줄바꿈
  function fxText(kind) { var f = FX[kind]; return f ? (f.title + (f.sub ? ' ' + br(f.sub) : '')).replace(/\n/g, ' ') : kind; }
  function fill(t, v) { return String(t).replace(/\{([^{}\s]+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; }); }
  return { ROLE_TITLES: ROLE_TITLES, EXEC: EXEC, REWARD: REWARD, REWARD_TEXT: REWARD_TEXT, REWARD_NONE: REWARD_NONE, MISSIONS: MISSIONS, ROULETTE: ROULETTE, ROLE_CRIMES: ROLE_CRIMES, ACH_REWARD: ACH_REWARD, ACH_TEXT: ACH_TEXT, ACH_SPECIAL: ACH_SPECIAL, ACH_SOLO: ACH_SOLO, ROLE_CRIME_RULES: ROLE_CRIME_RULES, CRIME_EXTRA: CRIME_EXTRA, ROULETTE_TEXT: ROULETTE_TEXT, SHOP: SHOP, ROLE_COLOR: ROLE_COLOR, RESULT: RESULT, WIN: WIN, WIN_DETAIL: WIN_DETAIL, TRAIT: TRAIT, FX: FX, NIGHT: NIGHT, MORNING: MORNING, ABILITY: ABILITY, ABILITY_CANCEL: ABILITY_CANCEL, VOTE_LABEL: VOTE_LABEL, KILLER: KILLER, DAY_DEATH: DAY_DEATH, EVENT: EVENT, fxText: fxText, br: br, fill: fill };
})();
if (typeof module !== 'undefined') module.exports = MafiaTexts;


;if (typeof window !== 'undefined') (window.MAFIA_BUILDS = window.MAFIA_BUILDS || {})['texts'] = 'b671ed0d';
