import { CROWD_GAIN, HUSH, HUSH_KB, LEVELS, MIC_CAVEAT, VOICE, clampRoom, crowdTaps, fmtDb, fmtReach, judge, roomFromRms, seatGain, strikeGain } from './lib/acoustics.mjs';
import { ASSUMED, NOT_EXACT, dbOf, memoHtml, memoLines, modelListHtml, pick, quietHtml, quoted, savedHtml, searchItems, sourceLine, switchButtons, verdictHtml } from './lib/view.mjs';
import { bannerFor, createLoader, isStale, readEmbedded } from './load-state.js';
import { MSG, micDone } from './messages.js';
import { readSaved, writeSaved } from './badge.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let catalog = readEmbedded($('catalog')?.textContent ?? '');
const state = { kb: params.get('kb'), sw: params.get('sw'), room: clampRoom(params.get('room')), mic: false, played: false };
const current = () => pick(catalog, state.kb, state.sw);
// 고르는 버튼에 없는 값은 마이크로 어림해 공유하거나 저장한 값이다.
const offPreset = (room) => !catalog.rooms.some((r) => r.db === room);
const uncalibrated = () => state.mic || offPreset(state.room);

/* ---------- 타건음 합성 ---------- */
let audio = null;
let noiseBuffer = null;

function soundOff() {
  $('sound-note').textContent = MSG.NO_SOUND;
  $('sound-note').hidden = false;
}

// 브라우저는 사용자가 누른 바로 그 순간에만 소리를 허락한다. 클릭·키 입력 처리 함수에서 곧바로 부르고
// 타이머나 await 뒤에서는 부르지 않는다. 실패해도 판정 화면은 그대로 움직인다.
function unlockAudio() {
  try {
    if (!audio) {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.12), ctx.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
      audio = ctx;
    }
    if (audio.state !== 'running') audio.resume()?.catch(soundOff);
  } catch {
    soundOff();
  }
}

function burst(at, freq, dur, level, q) {
  const src = audio.createBufferSource();
  src.buffer = noiseBuffer;
  const band = audio.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const g = audio.createGain();
  g.gain.setValueAtTime(level, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(band).connect(g).connect(audio.destination);
  src.start(at);
  src.stop(at + dur + 0.01);
}

function strike(structure, level = strikeGain(structure)) {
  if (!audio) return;
  const v = VOICE[structure];
  const vary = 0.94 + Math.random() * 0.12;
  const t = audio.currentTime + 0.002;
  const osc = audio.createOscillator();
  const g = audio.createGain();
  osc.frequency.setValueAtTime(v.thud * 1.6 * vary, t);
  osc.frequency.exponentialRampToValueAtTime(v.thud * vary, t + 0.012);
  g.gain.setValueAtTime(level * 0.7, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + v.thudT);
  osc.connect(g).connect(audio.destination);
  osc.start(t);
  osc.stop(t + v.thudT + 0.01);
  burst(t, v.noise * vary, v.noiseT, level * 0.8, 0.8);
  if (v.click) burst(t, v.click * vary, 0.008, level, 4);
  burst(t + 0.065, v.noise * 1.2 * vary, v.noiseT * 0.7, level * v.up * 0.6, 1);
}

/* ---------- 화면 갱신 ---------- */
const still = matchMedia('(prefers-reduced-motion: reduce)');
const PX_PER_M = 104;

function paintPlan() {
  const { sw } = current();
  const j = judge(dbOf(sw), state.room);
  for (const s of j.seats) {
    $(`tag-${s.id}`).querySelector('.db').textContent = fmtDb(s.db);
    if (s.id !== 'me') $(s.id).dataset.level = state.played ? s.level : 0;
  }
  $('plan').dataset.worst = state.played ? j.worst : 0;
  $('reach').setAttribute('r', state.played ? Math.max(8, Math.min(420, j.reach * PX_PER_M)).toFixed(1) : 0);
  if (scene) $('headline').textContent = scene.step.caption;
  else $('headline').textContent = state.played ? `${j.headline} (들리는 거리 ${fmtReach(j.reach)})` : '아직 조용합니다. 한 줄 쳐 보세요.';
}

function paint() {
  if (!catalog) return;
  const { item, sw } = current();
  state.kb = item.id;
  state.sw = sw.id;
  $('model-name').textContent = item.name;
  $('switches').innerHTML = switchButtons(item, sw);
  for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed', String(Number(b.dataset.room) === state.room));
  $('verdict-card').innerHTML = verdictHtml(catalog, item, sw, state.room, { uncalibrated: uncalibrated() });
  $('memo-card').innerHTML = memoHtml(catalog, item, sw, state.room, { uncalibrated: uncalibrated() });
  $('quiet-list').innerHTML = quietHtml(catalog, item, state.room);
  // 연출 뒤 배경소음을 따로 바꿨으면 되돌리기 제안은 거둔다.
  if (!scene && (state.room !== HUSH.at(-1).room || state.mic)) restore = null;
  paintRestore();
  paintPlan();
}

function paintRestore() {
  const button = $('restore-room');
  button.hidden = !restore;
  if (restore) button.textContent = `연출은 ${HUSH.at(-1).room}dB 기준입니다 · 원래 배경소음(${restore.room}dB)으로 되돌리기`;
}

function choose(kb, sw) {
  stopTyping();
  state.kb = kb;
  state.sw = sw;
  if (kb !== HUSH_KB) $('k660-notes').hidden = true;
  paint();
}

let toastTimer;
// keep: 사용자가 읽고 직접 해야 할 일이 담긴 안내는 다음 안내가 나올 때까지 남긴다.
function toast(text, { keep = false } = {}) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  if (!keep) toastTimer =setTimeout(() => { $('toast').textContent = ''; }, 6000);
}

/* ---------- 타건 ---------- */
const LINE = ['ㅎ', '호', '화', '확', '확ㅇ', '확이', '확인', '확인ㅎ', '확인해', '확인했', '확인했ㅅ', '확인했스', '확인했습', '확인했습ㄴ', '확인했습니', '확인했습니ㄷ', '확인했습니다'];
let typing = [];
const later = (fn, ms) => typing.push(setTimeout(fn, ms));
function stopTyping() {
  typing.forEach(clearTimeout);
  typing = [];
}

function ring() {
  if (still.matches) return;
  const { sw } = current();
  const end = Math.max(8, Math.min(420, judge(dbOf(sw), state.room).reach * PX_PER_M));
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  c.setAttribute('cx', 44);
  c.setAttribute('cy', 112);
  c.setAttribute('r', 4);
  $('rings').append(c);
  const anim = c.animate([{ r: '4px', opacity: 0.9 }, { r: `${end}px`, opacity: 0 }], { duration: 300 + end * 2.2, easing: 'ease-out' });
  anim.onfinish = () => c.remove();
}

function tap() {
  const { sw } = current();
  try { strike(sw.structure, scene ? seatGain(sw.structure) : undefined); } catch { soundOff(); }
  state.played = true;
  paintPlan();
  ring();
  const caps = document.querySelectorAll('#keyboard .caps rect');
  const cap = caps[Math.floor(Math.random() * caps.length)];
  cap.classList.add('down');
  setTimeout(() => cap.classList.remove('down'), 70);
}

function play() {
  unlockAudio();
  stopTyping();
  LINE.forEach((text, i) => later(() => {
    $('typed').textContent = text;
    tap();
  }, i * 95 + (i % 3) * 14));
}

/* ---------- 다들 멈추자 나만 들켰다 (0명 → 2명 → 0명) ---------- */
let scene = null; // { before: 시작 전 상태, step: 지금 단계 }
let restore = null; // 연출이 덮어쓴 { room, mic }

function playHush() {
  unlockAudio();
  stopTyping();
  scene = { before: { ...state } };
  $('k660-notes').hidden = true;
  const enter = (step) => {
    scene.step = step;
    Object.assign(state, { kb: HUSH_KB, sw: step.sw, room: step.room, mic: false, played: true });
    $('stage').dataset.scene = step.id;
    paint();
  };
  let from = 0;
  let n = 0;
  for (const step of HUSH) {
    if (from) later(() => enter(step), from); else enter(step);
    for (let at = 0; at < step.ms; at += 100, n += 1) {
      // 마지막 글자가 문장 끝과 맞도록 세 번째 단계는 문장 중간부터 친다.
      const text = LINE[(step.id === 'swap' ? at / 100 + LINE.length - step.ms / 100 : n) % LINE.length];
      later(() => { $('typed').textContent = text; tap(); }, from + at + (n % 3) * 14);
    }
    from += step.ms;
  }
  for (const { at, structure } of crowdTaps()) later(() => { try { strike(structure, CROWD_GAIN); } catch { soundOff(); } }, at);
  later(() => {
    const { room, mic } = scene.before;
    if (room !== HUSH.at(-1).room || mic) restore = { room, mic };
    scene = null;
    delete $('stage').dataset.scene;
    $('k660-notes').hidden = false;
    paintRestore();
    $('k660-notes').scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
  }, from);
  document.querySelector('.plan').scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
}

// 연출 도중 다른 조작을 하면 소리와 단계를 멈추고 시작 전 상태로 되돌린다.
function cancelHush({ keepKeyboard = false } = {}) {
  if (!scene) return;
  stopTyping();
  const { before } = scene;
  scene = null;
  delete $('stage').dataset.scene;
  $('typed').textContent = '';
  Object.assign(state, before, keepKeyboard && { kb: state.kb, sw: state.sw });
  paint();
}

let physical = '';
function onKey(e) {
  if (!catalog || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const printable = e.key.length === 1 || e.key === 'Process' || e.key === 'Backspace' || e.key === 'Enter';
  if (!printable) return;
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('button, a, summary')) return;
  unlockAudio();
  if (e.key === ' ') e.preventDefault();
  cancelHush();
  stopTyping();
  if (e.key === 'Backspace') physical = physical.slice(0, -1);
  else if (e.key.length === 1) physical = (physical + e.key).slice(-18);
  $('typed').textContent = physical;
  tap();
}

/* ---------- 마이크 ---------- */
async function measureRoom() {
  unlockAudio();
  const button = $('mic');
  if (!audio || !navigator.mediaDevices?.getUserMedia) return micFailed();
  let stream;
  button.disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const source = audio.createMediaStreamSource(stream);
    const analyser = audio.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    micNote(MSG.MIC_LISTENING);
    const buf = new Float32Array(analyser.fftSize);
    const list = [];
    for (let i = 0; i < 30; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
      analyser.getFloatTimeDomainData(buf);
      list.push(Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length));
    }
    source.disconnect();
    const db = roomFromRms(list);
    if (db === null) return micFailed();
    cancelHush();
    state.room = db;
    state.mic = true;
    paint();
    micNote(micDone(db, MIC_CAVEAT));
  } catch {
    micFailed();
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    button.disabled = false;
  }
  return undefined;
}

function micNote(text) {
  cancelHush();
  $('headline').textContent = text;
}
function micFailed() {
  micNote(MSG.NO_MIC);
  $('mic').disabled = false;
}

/* ---------- 공유·저장 ---------- */
const shareUrl = () => `${location.origin}/?${new URLSearchParams({ kb: state.kb, sw: state.sw, room: String(state.room) })}`;

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast(`${MSG.COPY_FAIL} ${text}`, { keep: true });
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > width) { lines.push(line); line = ''; }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function drawCard() {
  const { item, sw } = current();
  const j = judge(dbOf(sw), state.room);
  const faces = await Promise.all([400, 700, 800].map((w) => document.fonts.load(`${w} 40px Pretendard`, '눈치')));
  if (faces.some((f) => !f.length)) throw new Error('font');
  const css = getComputedStyle(document.documentElement);
  const color = (n) => css.getPropertyValue(n).trim();
  const levels = [color('--calm'), color('--heard'), color('--turn'), color('--stare')];
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const c = canvas.getContext('2d');
  const text = (str, x, y, size, weight, fill, max = 936, lines = 3, gap = 1.35) => {
    c.font = `${weight} ${size}px Pretendard`;
    c.fillStyle = fill;
    let all = wrap(c, str, max);
    if (all.length > lines) { all = all.slice(0, lines); all[lines - 1] = `${all[lines - 1].slice(0, -2)}…`; }
    all.forEach((l, i) => c.fillText(l, x, y + i * size * gap));
    return y + all.length * size * gap;
  };
  const rule = (y, w = 2) => { c.fillStyle = color('--ink'); c.fillRect(72, y, 936, w); };
  c.fillStyle = color('--paper');
  c.fillRect(0, 0, 1080, 1350);
  text('사무실 타건 눈치 판정표', 72, 124, 44, 800, color('--ink'));
  text('수신: 옆자리 동료 · 팀장님', 72, 176, 28, 400, color('--muted'));
  rule(206, 4);
  let y = text(j.headline, 72, 292, 60, 800, levels[j.worst], 936, 2, 1.2);
  y = text(`${item.name} · ${sw.name}${sw.basis === 'assumed' ? ` ${ASSUMED}` : ''}`, 72, y + 8, 38, 700, color('--ink'), 936, 2);
  y = text(`배경소음 ${state.room}dB${uncalibrated() ? ` ${MIC_CAVEAT}` : ''} · 들리는 거리 ${fmtReach(j.reach)}`, 72, y + 4, 30, 400, color('--muted'));
  y += 4;
  for (const s of j.seats) {
    rule(y);
    text(`${s.label} ${s.meters}m`, 72, y + 62, 36, 700, color('--ink'));
    text(fmtDb(s.db), 470, y + 62, 40, 800, color('--ink'));
    text(s.id === 'me' ? '치는 사람' : LEVELS[s.level].label, 800, y + 62, 36, 800, s.id === 'me' ? color('--muted') : levels[s.level]);
    y += 96;
  }
  rule(y);
  const q = item.quotes[sw.id];
  if (q) {
    // 아래 출처 줄(y=1160)을 넘지 않도록 남은 높이에 맞춰 인용 줄 수를 정한다.
    const notes = q.exact === false ? 2 : 1;
    const fits = Math.floor((1150 - (notes - 1) * 36 - (y + 60)) / 46.4);
    y = text(quoted(q.text), 72, y + 60, 32, 400, color('--ink'), 936, Math.max(1, Math.min(4, fits)), 1.45);
    y = text(`${q.model} · ${q.week} 주 ${catalog.questions[q.q].short} 질문 답변`, 72, y, 26, 700, color('--muted'), 936, 1);
    if (notes === 2) text(NOT_EXACT, 72, y, 26, 700, color('--muted'), 936, 1);
  }
  rule(1160);
  text(sourceLine(catalog.week), 72, 1210, 28, 700, color('--ink'));
  text(`다음 측정 ${catalog.nextWeek} · dB는 구조별 참고 대역으로 계산한 비교값`, 72, 1252, 26, 400, color('--muted'));
  text(location.host, 72, 1294, 26, 400, color('--muted'));
  return canvas;
}

async function savePng() {
  try {
    const canvas = await drawCard();
    const blob = await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('blob'))), 'image/png'));
    download(blob, `눈치판정표-${state.kb}-${state.sw}.png`);
    toast(MSG.IMAGE_SAVED);
  } catch {
    toast(MSG.IMAGE_FAIL, { keep: true });
  }
}

export function icsText(nextWeek, url) {
  const day = nextWeek.replaceAll('-', '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//desk-glance//KO', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:desk-glance-${day}@genrank-weekly`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    // 일요일 11시(KST): 새 측정이 끝나고 자료를 갱신하는 시각 뒤
    `DTSTART:${day}T020000Z`, `DTEND:${day}T021500Z`, 'SUMMARY:키보드 눈치 판정 다시 확인', 'DESCRIPTION:이번 주 AI 추천이 바뀌었는지 확인',
    `URL:${url}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:키보드 눈치 판정 다시 확인', 'TRIGGER:-PT10M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

function saveItem() {
  const list = readSaved();
  if (list.some((x) => x.id === state.kb && x.sw === state.sw && x.room === state.room && Boolean(x.mic) === state.mic)) return toast(MSG.ALREADY_SAVED);
  // 저장한 주에 사무실용으로 추천한 AI를 함께 적어 두고, 다음 측정 뒤에 견준다.
  const { week, models } = current().item.weeklyOffice.at(-1);
  // 그때 측정한 모델도 적어 두어, 나중에 처음 합류한 모델을 새 추천과 가른다.
  const savedMeasured = catalog.officeWeeks.at(-1).models.map((m) => m.id);
  try {
    writeSaved([...list, { id: state.kb, sw: state.sw, room: state.room, mic: state.mic, savedWeek: week, savedModels: models, savedMeasured }]);
    toast(MSG.SAVED);
    paintSaved();
  } catch {
    toast(MSG.SAVE_FAIL, { keep: true });
  }
  return undefined;
}

function paintSaved() {
  if (catalog) $('saved-list').innerHTML = savedHtml(catalog, readSaved());
}

/* ---------- 자료 상태 ---------- */
function banner(info) {
  $('status-banner').hidden = !info;
  $('status-text').textContent = info?.text ?? '';
  $('status-retry').hidden = !info?.retry;
}

function setUsable(on) {
  for (const el of document.querySelectorAll('#stage button, .actions button')) el.disabled = !on;
}

// 자료를 화면에 그린다. 그리다 실패하면 앞서 쓰던 자료로 되돌리고, 오류를 다시 던져 createLoader가 실패로 다루게 한다.
function show(next) {
  const before = catalog;
  try {
    catalog = next;
    paint();
    paintModels();
    paintSaved();
  } catch (error) {
    catalog = before;
    try { paint(); } catch { catalog = null; }
    throw error;
  }
}

const loader = createLoader({
  load: async (signal) => {
    const res = await fetch('/data/catalog.json', { signal, cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  },
  onState: (name, detail) => {
    document.documentElement.dataset.load = name;
    if (name === 'ready') {
      const fresh = !catalog || detail.data.week !== catalog.week || detail.data.checkedAt !== catalog.checkedAt;
      if (fresh) show(detail.data);
      else catalog = detail.data;
    }
    setUsable(Boolean(catalog));
    banner(bannerFor(name, { hasCatalog: Boolean(catalog), stale: Boolean(catalog) && isStale(catalog.nextWeek) }));
  },
});

function paintModels() {
  const found = searchItems(catalog.items, $('search').value);
  $('model-list').innerHTML = modelListHtml(found);
  $('models-src').textContent = sourceLine(catalog.week);
  $('search-empty').hidden = found.length > 0;
  $('search-empty').textContent = found.length ? '' : MSG.EMPTY_SEARCH;
}

/* ---------- 연결 ---------- */
$('status-retry').addEventListener('click', () => loader.retry());
$('play').addEventListener('click', play);
$('mic').addEventListener('click', measureRoom);
$('switches').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sw]');
  if (!b) return;
  choose(state.kb, b.dataset.sw);
  $('switches').querySelector(`[data-sw="${CSS.escape(state.sw)}"]`)?.focus({ preventScroll: true });
  play();
});
for (const b of document.querySelectorAll('[data-room]')) {
  b.addEventListener('click', () => { restore = null; state.room = Number(b.dataset.room); state.mic = false; paint(); });
}
$('restore-room').addEventListener('click', () => {
  Object.assign(state, restore);
  restore = null;
  paint();
});
$('to-mk295').addEventListener('click', () => { choose('logitech-mk295', 'silent'); play(); });
$('to-k660').addEventListener('click', playHush);
// 버튼마다 따로 처리하지 않도록, 각 버튼의 동작보다 먼저 연출을 멈춘다. 축 버튼은 보이는 K660의 축을 고른 것으로 본다.
document.addEventListener('click', (e) => {
  const b = scene && e.target.closest?.('button');
  if (b) cancelHush({ keepKeyboard: Boolean(b.closest('#switches')) });
}, true);
document.addEventListener('click', (e) => {
  const drop = e.target.closest('[data-drop]');
  if (drop) {
    writeSaved(readSaved().filter((_, i) => i !== Number(drop.dataset.drop)));
    paintSaved();
    return;
  }
  const b = e.target.closest('.pick');
  if (!b || !catalog) return;
  if (b.dataset.at) { state.room = clampRoom(b.dataset.at); state.mic = 'mic' in b.dataset; }
  choose(b.dataset.kb, b.dataset.sw);
  $('stage').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' });
  $('play').focus({ preventScroll: true });
  play();
});
$('search').addEventListener('input', () => catalog && paintModels());
$('save-png').addEventListener('click', savePng);
$('copy-link').addEventListener('click', () => copy(shareUrl(), MSG.LINK_COPIED));
$('save-item').addEventListener('click', saveItem);
$('save-ics').addEventListener('click', () => {
  download(new Blob([icsText(catalog.nextWeek, shareUrl())], { type: 'text/calendar;charset=utf-8' }), `다음측정-${catalog.nextWeek}.ics`);
  toast(MSG.ICS_SAVED);
});
$('copy-memo').addEventListener('click', () => {
  const { item, sw } = current();
  copy([...memoLines(item, sw, state.room, { uncalibrated: uncalibrated() }), sourceLine(catalog.week)].join('\n'), MSG.MEMO_COPIED);
});
$('print-memo').addEventListener('click', () => window.print());
document.addEventListener('keydown', onKey);

// 내장 자료로 먼저 그린다. 그리지 못하면 비워 두고 서버 자료로 회복한다.
try {
  if (catalog) show(catalog);
} catch {
  catalog = null;
}
setUsable(Boolean(catalog));
loader.start();
