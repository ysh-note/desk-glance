// 타건음이 거리에 따라 얼마나 줄고, 누가 듣는지 계산하는 순수 함수 모음.
// 서버(정적 생성)와 브라우저가 같은 파일을 쓴다.

export const REF_METERS = 0.3;

export const SEATS = [
  { id: 'me', label: '내 자리', meters: 0.3 },
  { id: 'peer', label: '옆자리', meters: 1.2 },
  { id: 'lead', label: '팀장님', meters: 2.5 },
];

export const ROOMS = [
  { db: 35, label: '도서관·정숙실' },
  { db: 45, label: '조용한 사무실' },
  { db: 55, label: '오픈 오피스' },
];

export const DEFAULT_ROOM = 45;

// 스위치 구조별 30cm 참고 음향 대역(dBA). 제조사 공표값도, 이 작품의 측정값도 아닌 비교용 기준이다.
export const STRUCTURES = {
  silent_membrane: { db: 36, label: '저소음 멤브레인' },
  scissor: { db: 41, label: '팬터그래프(시저)' },
  plunger_silent: { db: 43, label: '저소음 플런저' },
  silent_linear: { db: 44, label: '저소음 기계식' },
  electro_capacitive: { db: 49, label: '정전용량 무접점' },
  standard_membrane: { db: 50, label: '일반 멤브레인' },
  mech_linear: { db: 58, label: '일반 기계식 리니어' },
  mech_tactile: { db: 60, label: '일반 기계식 택타일' },
  mech_clicky: { db: 66, label: '기계식 클릭(청축)' },
};

// 저소음이라 부를 수 있는 구조. 이름에 든 '축' 글자가 아니라 이 목록으로 저소음 여부를 가린다.
export const QUIET_STRUCTURES = new Set(['silent_membrane', 'scissor', 'plunger_silent', 'silent_linear']);

// 구조별 합성 타건음. 브라우저와 시연 영상이 같은 값을 쓴다.
// thud: 바닥음 주파수, noise: 마찰음 대역, click: 클릭 스프링, up: 키가 올라올 때 소리 비율
export const VOICE = {
  silent_membrane: { thud: 95, thudT: 0.045, noise: 500, noiseT: 0.03, up: 0.1 },
  scissor: { thud: 170, thudT: 0.03, noise: 1500, noiseT: 0.018, up: 0.25 },
  plunger_silent: { thud: 110, thudT: 0.05, noise: 650, noiseT: 0.03, up: 0.15 },
  silent_linear: { thud: 130, thudT: 0.05, noise: 800, noiseT: 0.025, up: 0.15 },
  electro_capacitive: { thud: 150, thudT: 0.07, noise: 1000, noiseT: 0.03, up: 0.35 },
  standard_membrane: { thud: 125, thudT: 0.06, noise: 1100, noiseT: 0.04, up: 0.3 },
  mech_linear: { thud: 210, thudT: 0.06, noise: 2400, noiseT: 0.03, up: 0.5 },
  mech_tactile: { thud: 200, thudT: 0.06, noise: 2900, noiseT: 0.035, up: 0.55 },
  mech_clicky: { thud: 220, thudT: 0.05, noise: 3400, noiseT: 0.025, up: 0.6, click: 4600 },
};
// 휴대폰 스피커에서도 들리도록 음량 차이를 실제 dB 차이의 절반으로 줄인다.
export const strikeGain = (structure) => 0.8 * 10 ** ((STRUCTURES[structure].db - 66) / 40);

export const LEVELS = [
  { id: 'calm', label: '평온', text: '모니터만 봅니다' },
  { id: 'heard', label: '눈치', text: '들립니다' },
  { id: 'turn', label: '주의', text: '고개를 돌립니다' },
  { id: 'stare', label: '경고', text: '시선이 꽂힙니다' },
];

export function atDistance(db30cm, meters) {
  if (!Number.isFinite(db30cm) || !(meters > 0)) throw new RangeError('dB와 거리(m)는 유효한 수여야 합니다');
  return db30cm - 20 * Math.log10(meters / REF_METERS);
}

// 소리가 배경소음과 같아지는 거리(m).
export function reachMeters(db30cm, roomDb) {
  return REF_METERS * 10 ** ((db30cm - roomDb) / 20);
}

// 0 평온 · 1 들림(눈치) · 2 고개 돌림(주의) · 3 시선 집중(경고)
export function levelOf(arrivedDb, roomDb) {
  const over = arrivedDb - roomDb;
  if (over >= 8) return 3;
  if (over >= 4) return 2;
  if (over >= 0) return 1;
  return 0;
}

export function judge(db30cm, roomDb) {
  const seats = SEATS.map((s) => {
    const db = atDistance(db30cm, s.meters);
    // 내 자리는 치는 사람 본인이라 눈치 판정에서 뺀다.
    return { ...s, db, over: db - roomDb, level: s.id === 'me' ? 0 : levelOf(db, roomDb) };
  });
  const noticed = seats.filter((s) => s.level > 0).length;
  const worst = Math.max(...seats.map((s) => s.level));
  return { seats, noticed, worst, reach: reachMeters(db30cm, roomDb), headline: headlineOf(seats[1].level, seats[2].level) };
}

const PEER_SAYS = ['', '옆자리에 들립니다', '옆자리가 고개를 돌립니다', '옆자리가 쳐다봅니다'];
const LEAD_SAYS = ['', ', 팀장님께도 들립니다', ', 팀장님도 고개를 돌립니다', ', 팀장님도 쳐다봅니다'];
function headlineOf(peer, lead) {
  // 팀장님이 더 멀어서 옆자리보다 단계가 높아지는 일은 없다.
  return peer ? `${LEVELS[peer].label} · ${PEER_SAYS[peer]}${LEAD_SAYS[lead]}` : '평온 · 눈치 0';
}

export function clampRoom(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 25 && n <= 75 ? n : DEFAULT_ROOM;
}

// 마이크 RMS(0~1) 목록의 중앙값을 배경소음 추정치로 바꾼다. 문 닫는 소리 같은 순간 피크에는 흔들리지 않는다.
// 기기마다 감도가 달라 보정하지 않은 상대 참고값이다.
export const MIC_OFFSET_DB = 94;
export const MIC_CAVEAT = '미보정 상대 참고값(기기별 편차 있음)';
export function roomFromRms(rmsList) {
  const sorted = rmsList.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const half = Math.floor(sorted.length / 2);
  const mid = sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  return Math.min(75, Math.max(25, Math.round(20 * Math.log10(mid) + MIC_OFFSET_DB)));
}

export const fmtDb = (db) => `${db.toFixed(1)}dB`;
export const fmtReach = (m) => (m < 0.3 ? '30cm 안쪽' : m >= 10 ? '10m 이상' : `${m.toFixed(1)}m`);

// 배경소음보다 옆자리 도달 음압이 낮은 옵션만, 사무실 질문 추천 횟수가 많은 순으로 고른다.
export function quietPicks(items, roomDb, { exclude = '', limit = 3 } = {}) {
  return items
    .filter((p) => p.id !== exclude)
    .map((p) => {
      const sw = p.switches
        .map((s) => ({ ...s, db: STRUCTURES[s.structure].db }))
        .filter((s) => levelOf(atDistance(s.db, 1.2), roomDb) === 0)
        .sort((a, b) => a.db - b.db)[0];
      return sw && { id: p.id, name: p.name, sw: sw.id, swName: sw.name, db: sw.db, office: p.counts?.office ?? 0, genrankUrl: sw.genrankUrl ?? p.genrankUrl };
    })
    .filter(Boolean)
    .sort((a, b) => b.office - a.office || a.db - b.db)
    .slice(0, limit);
}
