// 자료 불러오기 상태: loading → slow(4초) → ready / empty / failed(10초)
import { MSG } from './messages.js';

export const SLOW_MS = 4000;
export const FAIL_MS = 10000;
const STRUCTURES = new Set(['silent_membrane', 'scissor', 'plunger_silent', 'silent_linear', 'electro_capacitive', 'standard_membrane', 'mech_linear', 'mech_tactile', 'mech_clicky']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const QUESTIONS = ['office', 'starter', 'value', 'best'];
// 첫 화면이 바로 쓰는 제품: 기본 선택과 빠른 바꿔 치기 버튼 두 개
const CORE_ITEMS = ['aula-f87-pro', 'logitech-mk295', 'abko-k660'];

const text = (v) => typeof v === 'string' && v.length > 0;
const validQuote = (q) => Boolean(q && QUESTIONS.includes(q.q) && text(q.text) && text(q.model) && DATE.test(q.week));
// 주별로 사무실 질문에 답한(또는 제품을 추천한) AI 목록
// 주차는 오래된 것부터 겹치지 않게 놓여야 한다.
const validWeeks = (list) => Array.isArray(list) && list.length > 0 &&
  list.every((w, i) => w && DATE.test(w.week) && (i === 0 || list[i - 1].week < w.week) && Array.isArray(w.models) && w.models.every((m) => m && text(m.id) && text(m.name)));
// 전체와 제품별 주차가 같고, 마지막 주가 자료의 측정 주여야 한다.
const alignedWeeks = (c) => c.officeWeeks.at(-1).week === c.week &&
  c.items.every((p) => p.weeklyOffice.length === c.officeWeeks.length && p.weeklyOffice.every((w, i) => w.week === c.officeWeeks[i].week));
const validItem = (p) =>
  Boolean(p && validWeeks(p.weeklyOffice)) && Boolean(p && text(p.id) && text(p.name) && text(p.url) && text(p.genrankUrl) && p.quotes && typeof p.quotes === 'object') &&
  Object.values(p.quotes).every(validQuote) && Array.isArray(p.switches) && p.switches.length > 0 &&
  p.switches.every((s) => s && text(s.id) && text(s.name) && STRUCTURES.has(s.structure));
const validRooms = (rooms) => Array.isArray(rooms) && rooms.length > 0 && rooms.every((r) => r && Number.isFinite(r.db) && text(r.label));
const validQuestions = (qs) => QUESTIONS.every((k) => text(qs?.[k]?.text) && text(qs[k].short) && text(qs[k].url));

// 제품이 0개인 자료는 손상이 아니라 '빈 자료'로 따로 다룬다.
export function validCatalog(c) {
  return Boolean(c && DATE.test(c.week) && DATE.test(c.nextWeek)) && validQuestions(c.questions) && validRooms(c.rooms) && validWeeks(c.officeWeeks) &&
    Array.isArray(c.items) && c.items.every(validItem) && alignedWeeks(c) &&
    (c.items.length === 0 || CORE_ITEMS.every((id) => c.items.some((p) => p.id === id)));
}

// 첫 HTML에 넣어 둔 #catalog를 검증해 읽는다. 손상됐으면 null.
export function readEmbedded(text) {
  try {
    const c = JSON.parse(text);
    return validCatalog(c) && c.items.length ? c : null;
  } catch {
    return null;
  }
}

export function isStale(nextWeek, now = Date.now()) {
  // 다음 측정 주가 시작되고 이틀이 지나도록 갱신되지 않았을 때
  return now > Date.parse(`${nextWeek}T00:00:00Z`) + 2 * 864e5;
}

export function createLoader({ load, onState, slowMs = SLOW_MS, failMs = FAIL_MS }) {
  let run = 0;
  async function start() {
    const id = (run += 1);
    const abort = new AbortController();
    let settled = false;
    const settle = (state, detail) => {
      if (settled || id !== run) return;
      settled = true;
      clearTimeout(slow);
      clearTimeout(fail);
      try {
        onState(state, detail);
      } catch {
        // 검증을 통과한 자료라도 화면에 그리다 실패하면 다시 시도할 수 있는 실패로 바꾼다.
        onState('failed', { reason: 'render' });
      }
    };
    onState('loading');
    const slow = setTimeout(() => { if (!settled && id === run) onState('slow'); }, slowMs);
    const fail = setTimeout(() => { settle('failed', { reason: 'timeout' }); abort.abort(); }, failMs);
    try {
      const data = await load(abort.signal);
      if (!validCatalog(data)) settle('failed', { reason: 'corrupt' });
      else if (!data.items.length) settle('empty');
      else settle('ready', { data });
    } catch {
      settle('failed', { reason: 'network' });
    }
  }
  return { start, retry: start };
}

// 상태를 배너 문구로 바꾼다. hasCatalog: 이미 쓸 수 있는 자료가 화면에 있는지
export function bannerFor(state, { hasCatalog, stale = false }) {
  if (state === 'slow') return { text: hasCatalog ? MSG.SLOW : '키보드 자료를 받는 데 시간이 걸리고 있습니다. 조금만 기다려 주세요.', retry: false };
  if (state === 'failed') return { text: hasCatalog ? MSG.FALLBACK : MSG.LOAD_FAIL, retry: true };
  if (state === 'empty') return { text: hasCatalog ? MSG.EMPTY_DATA : MSG.LOAD_FAIL, retry: true };
  if (state === 'ready' && stale) return { text: MSG.STALE_WEEK, retry: false };
  return null;
}
