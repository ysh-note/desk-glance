import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { STRUCTURES } from '../lib/acoustics.mjs';
import { buildSnapshot, checkResult, entityUrl, flatten, hasDb, linesOf, pinnedQuotes } from '../lib/evidence.mjs';
import { measuredWeeks } from '../scripts/refresh.mjs';
import { fixedOnly } from './fixed.mjs';

const root = new URL('../', import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const evidence = json('data/evidence.json');
const snapshot = json('data/snapshot.json');
const official = json('data/official.json');
const questions = json('data/questions.json');
const cached = existsSync(new URL('.cache/raw/runs.json', root));

const loadAnswers = () => flatten(snapshot.weeks.flatMap((w) => readdirSync(new URL(`.cache/raw/${w}/`, root)).map((f) => json(`.cache/raw/${w}/${f}`))), questions);

test('dB 인식: 본문 수치만 세고 링크 주소 속 글자는 빼며 단위만 있으면 세지 않는다', () => {
  assert.ok(hasDb('소음 30~40dB 수준'));
  assert.ok(hasDb('약 45 데시벨'));
  assert.ok(!hasDb('[링크](https://google.com/goto?url=CAES3dBX54C)'));
  assert.ok(!hasDb('dB 단위를 확인하세요'));
});

test('집계 수치끼리 앞뒤가 맞는다', () => {
  const { db } = evidence;
  assert.equal(db.withDb + db.missing, evidence.answers);
  assert.equal(db.series.reduce((s, r) => s + r.total, 0), evidence.answers);
  assert.equal(db.series.reduce((s, r) => s + r.db, 0), db.withDb);
  assert.equal(Object.values(evidence.perQuestion).reduce((a, b) => a + b), evidence.answers);
  assert.equal(evidence.weeks.length, 10);
});

test('정기 측정만 주로 센다', () => {
  const run = (week_start, extra = {}) => ({ week_start, status: 'completed', trigger_type: 'scheduled', questions_total: 2900, language: 'ko', ...extra });
  assert.deepEqual(measuredWeeks([run('2026-12-27'), run('2027-01-03', { status: 'failed' }), run('2026-10-18', { questions_total: 49 }), run('2026-12-20')]), ['2026-12-20', '2026-12-27']);
});

const result = (responses, extra = {}) => ({ week_start: '2026-12-27', question: { slug: 'q' }, models: [{ model_id: 'a', name: 'A' }], responses, ...extra });
const reply = (model_id, response_text, extra = {}) => ({ model_id, response_text, status: 'ok', measured_at: '2026-12-26T01:00:00Z', entities: [], ...extra });
const want = { week: '2026-12-27', slug: 'q' };

test('캐시 무결성: 다른 주·다른 질문·쓸 답변이 없는 파일은 거부한다', () => {
  assert.throws(() => checkResult(result([reply('a', '답')], { week_start: '2026-12-20' }), want), /2026-12-20 주 자료/);
  assert.throws(() => checkResult(result([reply('a', '답')], { question: { slug: 'z' } }), want), /다른 질문/);
  for (const empty of [[], undefined, [reply('a', ' ')], [reply('a', '답', { status: 'error' })]]) assert.throws(() => checkResult(result(empty), want), /쓸 수 있는 답변이 없습니다/);
});

test('캐시 무결성: 같은 AI는 나중 답 하나만, 실패·빈 응답은 뺀다', () => {
  const file = result([reply('a', '새 답', { measured_at: '2026-12-26T02:00:00Z' }), reply('a', '옛 답'), reply('b', ''), reply('c', '오류 본문', { status: 'failed' }), reply('d', '지난주 답', { week_start: '2026-12-20' })]);
  assert.deepEqual(flatten([file], [{ key: 'office', slug: 'q' }]).map((a) => [a.model, a.text]), [['A', '새 답']]);
});

test('10주 답변에 없는 제품도 멈추지 않고 0편으로 센다', () => {
  const answers = flatten([result([reply('a', '답')])], [{ key: 'office', slug: 'q' }]);
  const { products } = buildSnapshot(answers, official.items, [{ key: 'office', slug: 'q' }]);
  const p = products.find((x) => x.id === 'hansung-gk787s');
  assert.deepEqual([p.answers, p.counts.office, p.weekly, p.quotes, p.genrankSlug], [0, 0, [0], {}, '한성-gk787s-officemaster']);
});

test('제품 주소는 20종 모두 제품 페이지이고 검색 결과가 아니다', () => {
  assert.deepEqual(Object.keys(official.urlKinds), ['official', 'danawa_product']);
  for (const i of official.items) {
    assert.doesNotMatch(i.url, /search|dsearch|query=/, i.id);
    assert.equal(/^https:\/\/prod\.danawa\.com\/info\/\?pcode=\d+$/.test(i.url), i.urlKind === 'danawa_product', i.id);
  }
  assert.equal(new Set(official.items.map((i) => i.url)).size, 20);
});

test('상품명의 저소음·무소음 글자만으로 구조를 인용했다고 하지 않는다', () => {
  const sw = (id) => official.items.find((i) => i.id === id).switches[0];
  for (const i of official.items) for (const s of i.switches.filter((x) => x.basis === 'cited')) {
    assert.ok(!new RegExp(s.find, 'i').test('무소음 저소음 조용한 키보드'), `${i.id}/${s.id}`);
  }
  assert.ok(!new RegExp(sw('logitech-mk270r').find).test('무소음'));
  assert.equal(sw('spm-pl87w').basis, 'assumed');
});

test('축마다 상품이 다르면 GenRank 제품도 축마다 다르고, 집계하는 목록 안에 있다', () => {
  const k660 = official.items.find((i) => i.id === 'abko-k660');
  assert.deepEqual(Object.fromEntries(k660.switches.map((s) => [s.id, s.entitySlug])), { clicky: '앱코-k660-arc', silentred: '앱코-hacker-k660' });
  for (const i of official.items) for (const s of i.switches.filter((x) => x.entitySlug)) assert.ok(i.entities.includes(s.entitySlug), `${i.id}/${s.id}`);
});

test('제품 20종: 구조 코드와 주소가 모두 있고, 추천 답변이 있으면 근거도 있다', () => {
  assert.equal(official.items.length, 20);
  assert.equal(new Set(official.items.map((i) => i.id)).size, 20);
  for (const i of official.items) {
    assert.ok(i.switches.every((s) => STRUCTURES[s.structure] && ['cited', 'assumed'].includes(s.basis)), i.id);
    assert.ok(['exact_model', 'series_representative'].includes(i.matchType), i.id);
    assert.equal(new URL(i.url).protocol, 'https:');
    assert.ok(official.urlKinds[i.urlKind], i.id);
    const s = snapshot.products.find((p) => p.id === i.id);
    assert.equal(s.weekly.reduce((a, b) => a + b, 0), s.answers, i.id);
    for (const q of Object.values(s.quotes)) assert.equal(typeof q.exact, 'boolean', i.id);
  }
});

test('고정 스냅샷: 288편, dB 7편, 제품마다 축별 근거가 있다', fixedOnly, () => {
  assert.deepEqual([evidence.answers, evidence.db.withDb, evidence.db.officeMissing, evidence.pairs.list.length, evidence.notSilent.weeks], [288, 7, 66, 9, 10]);
  for (const i of official.items) {
    const s = snapshot.products.find((p) => p.id === i.id);
    assert.ok(s.answers > 0 && i.switches.every((sw) => s.quotes[sw.id]), `${i.id} 근거`);
  }
});

test('고정 스냅샷: 출처표의 주소·근거·편수·GenRank 링크가 자료와 같다', fixedOnly, () => {
  const rows = readFileSync(new URL('docs/official-sources.md', root), 'utf8').split('\n').filter((l) => l.startsWith('| '));
  for (const i of official.items) {
    const row = rows.find((r) => r.startsWith(`| ${i.name} |`));
    const s = snapshot.products.find((p) => p.id === i.id);
    assert.ok(row?.includes(`[${official.urlKinds[i.urlKind]}](${i.url})`), `${i.id} 주소`);
    assert.ok(row.includes(`| ${s.answers}편 |`), `${i.id} 편수`);
    for (const sw of i.switches) {
      assert.ok(row.includes(`${sw.name} (\`${sw.structure}\` · ${sw.basis === 'cited' ? '인용' : '추정'})`), `${i.id}/${sw.id}`);
      assert.ok(row.includes(entityUrl(sw.entitySlug ?? s.genrankSlug)), `${i.id}/${sw.id} GenRank`);
    }
  }
});

test('원문이 창에서 밀려나면 저장한 발췌를 쓰고, 저장본도 없으면 멈춘다', () => {
  assert.deepEqual(pinnedQuotes([], evidence.quotes), evidence.quotes);
  assert.throws(() => pinnedQuotes([], {}), /원문이 없습니다/);
});

test('원문 대조: 편수가 같고, 집계 기간 안의 발췌가 캐시 원문에 그대로 있다', { skip: !cached && '.cache/raw 없음' }, () => {
  const answers = loadAnswers();
  assert.equal(answers.length, evidence.answers);
  assert.equal(answers.filter((a) => hasDb(a.text)).length, evidence.db.withDb);
  const quotes = [...Object.values(evidence.quotes), ...evidence.notSilent.quotes, ...snapshot.products.flatMap((p) => Object.values(p.quotes))];
  for (const q of quotes.filter((x) => evidence.weeks.includes(x.week))) {
    const a = answers.find((x) => x.week === q.week && x.model === q.model && x.slug === q.slug);
    assert.ok(a && linesOf(a.text).some((l) => l.includes(q.text)), `${q.week} ${q.model}: ${q.text}`);
  }
});

test('고정 스냅샷: 인용(cited)으로 표시한 축은 실제 원문 문장이 받쳐 준다', fixedOnly, () => {
  for (const i of official.items) for (const sw of i.switches.filter((s) => s.basis === 'cited')) {
    assert.ok(snapshot.products.find((p) => p.id === i.id).quotes[sw.id].exact, `${i.id}/${sw.id}`);
  }
});
