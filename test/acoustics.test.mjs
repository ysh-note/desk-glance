import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HUSH, STRUCTURES, atDistance, clampRoom, crowdTaps, fmtDb, judge, levelOf, quietPicks, reachMeters, roomFromRms, seatGain } from '../lib/acoustics.mjs';

const near = (a, b, d = 0.05) => assert.ok(Math.abs(a - b) <= d, `${a} ≉ ${b}`);

test('거리 감쇠: 1.2m에서 12.0dB, 2.5m에서 18.4dB 줄어든다', () => {
  near(atDistance(58, 0.3), 58);
  near(58 - atDistance(58, 1.2), 12.0);
  near(58 - atDistance(58, 2.5), 18.4);
  assert.throws(() => atDistance(58, 0), RangeError);
  assert.throws(() => atDistance(Number.NaN, 1), RangeError);
});

test('판정 경계: 같으면 눈치, +4 주의, +8 경고', () => {
  assert.deepEqual([44.9, 45, 48.9, 49, 52.9, 53].map((d) => levelOf(d, 45)), [0, 1, 1, 2, 2, 3]);
});

test('들리는 거리에서 음압은 배경소음과 같다', () => {
  for (const db of [36, 58, 66]) near(atDistance(db, reachMeters(db, 45)), 45, 1e-9);
});

test('45dB 사무실: 회목축은 옆자리만, 청축은 팀장님까지, 저소음은 아무도 못 듣는다', () => {
  const by = (s) => judge(STRUCTURES[s].db, 45);
  assert.deepEqual(by('mech_linear').seats.map((s) => s.level), [0, 1, 0]);
  assert.deepEqual(by('mech_clicky').seats.map((s) => s.level), [0, 3, 1]);
  assert.match(by('mech_clicky').headline, /쳐다봅니다, 팀장님께도 들립니다/);
  for (const s of ['silent_membrane', 'scissor', 'plunger_silent', 'silent_linear']) assert.equal(by(s).headline, '평온 · 눈치 0');
});

test('다들 멈추자 나만 들켰다: 문구의 0명→2명→0명이 계산과 같고, 음량 비율은 옆자리 계산값 차이 그대로다', () => {
  const structure = { clicky: 'mech_clicky', silentred: 'silent_linear' };
  const steps = HUSH.map((s) => ({ ...s, j: judge(STRUCTURES[structure[s.sw]].db, s.room) }));
  assert.deepEqual(steps.map((s) => s.j.noticed), [0, 2, 0]);
  assert.deepEqual(steps.map((s) => fmtDb(s.j.seats[1].db)), ['54.0dB', '54.0dB', '32.0dB']);
  assert.deepEqual(steps.map((s) => s.j.seats[1].over.toFixed(1)), ['-1.0', '9.0', '-13.0']);
  for (const s of steps) assert.ok(s.caption.includes(`${s.room}dB`) && s.caption.includes(`${s.j.noticed}명)`), s.caption);
  near(20 * Math.log10(seatGain('mech_clicky') / seatGain('silent_linear')), 22, 1e-9);
  // 동료들은 정적이 시작되기 전에 여음(약 0.1초)까지 끝난다.
  const taps = crowdTaps();
  assert.ok(taps.length >= 25 && taps.every((t) => t.at >= 0 && t.at + 100 <= HUSH[0].ms));
  assert.ok(new Set(taps.map((t) => t.structure)).size >= 3);
});

test('배경소음 값은 25~75dB만 받고 나머지는 45dB로 돌린다', () => {
  assert.deepEqual(['35', '62.4', 'abc', null, undefined, 999, -5].map(clampRoom), [35, 62, 45, 45, 45, 45, 45]);
});

test('마이크 추정: 무음이면 null, 결과는 25~75dB 안', () => {
  assert.equal(roomFromRms([0, 0]), null);
  assert.equal(roomFromRms([0.001, 0.001, 0.5]), 34);
  assert.equal(roomFromRms([1]), 75);
});

test('마이크 중앙값: 큰 피크나 끊긴 값이 섞여도 추정값이 그대로다', () => {
  const steady = Array.from({ length: 30 }, () => 0.003);
  const calm = roomFromRms(steady);
  assert.equal(roomFromRms(steady.map((x, i) => (i % 3 ? x : 0.9))), calm);
  assert.equal(roomFromRms([...steady, Number.NaN, Infinity, 0, -1]), calm);
  // 짝수 개면 가운데 두 값의 평균: (0.001 + 0.003) / 2 = 0.002
  assert.equal(roomFromRms([0.001, 0.003]), roomFromRms([0.002]));
});

test('조용한 대체 추천은 옆자리에 안 들리는 축만, 사무실 추천 순으로', () => {
  const p = (id, structure, office) => ({ id, name: id, counts: { office }, switches: [{ id: 's', name: 's', structure }] });
  const items = [p('loud', 'mech_clicky', 99), p('a', 'scissor', 3), p('b', 'silent_membrane', 7), p('me', 'scissor', 50)];
  assert.deepEqual(quietPicks(items, 45, { exclude: 'me' }).map((x) => x.id), ['b', 'a']);
});
