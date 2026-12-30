import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MSG } from '../public/messages.js';
import { chromePath, launch, sleep } from '../scripts/cdp.mjs';
import { HUSH } from '../lib/acoustics.mjs';
import { LONG_TEXTS, STALE_AT, bannerProblems, measure, setClock } from '../scripts/check-phone.mjs';
import { start } from '../server.mjs';

const skip = !chromePath() && 'Chrome 없음';
let web;
let browser;
before(async () => {
  if (skip) return;
  web = await start();
  browser = await launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
});
after(async () => { await browser?.close(); await web?.close(); });

async function on(path, fn, size) {
  const page = await browser.page(size);
  try {
    await page.goto(web.url + path);
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    await fn(page);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
}
const levels = () => ['peer', 'lead'].map((id) => document.getElementById(id).dataset.level).join('');
const model = () => document.getElementById('model-name').textContent;
const toast = () => document.getElementById('toast').textContent;

test('처음에는 조용하고, 한 줄 치면 옆자리가 돌아보며 말풍선이 뜬다', { skip }, () => on('/', async (page) => {
  assert.equal(await page.evaluate(levels), '00');
  await page.click('#play');
  await page.waitFor(() => document.getElementById('typed').textContent === '확인했습니다');
  assert.equal(await page.evaluate(levels), '10');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#peer .say-1')).display), 'block');
  await page.click('[data-sw="peach"]');
  await page.waitFor(() => document.getElementById('peer').dataset.level === '0');
  assert.match(await page.evaluate(() => document.getElementById('headline').textContent), /평온 · 눈치 0/);
}));

test('실제 키보드로 쳐도 반응하고, 검색창 입력과 단축키는 건드리지 않는다', { skip }, () => on('/', async (page) => {
  await page.evaluate(() => document.getElementById('search').focus());
  await page.key('a');
  assert.equal(await page.evaluate(levels), '00');
  await page.evaluate(() => document.activeElement.blur());
  await page.key('Tab');
  assert.equal(await page.evaluate(levels), '00');
  await page.key('a');
  assert.equal(await page.evaluate(levels), '10');
  assert.equal(await page.evaluate(() => document.getElementById('typed').textContent), 'a');
}));

test('MK295로 바꾸면 둘 다 평온하다', { skip }, () => on('/', async (page) => {
  await page.click('#to-mk295');
  await page.waitFor(() => document.getElementById('typed').textContent === '확인했습니다');
  assert.equal(await page.evaluate(model), '로지텍 MK295');
  assert.equal(await page.evaluate(levels), '00');
}));

test('다들 멈추자 나만 들켰다: 0명 → 2명 → 0명으로 바뀌고, 끝나면 11-15 두 원문과 GenRank 링크를 나란히 보여 준다', { skip }, () => on('/', async (page) => {
  // 화면이 단계마다 어떻게 보였는지와, 그동안 난 소리의 수를 적어 둔다.
  await page.evaluate(() => {
    window.seen = [];
    window.sounds = {};
    const id = (x) => document.getElementById(x);
    new MutationObserver(() => {
      const step = id('stage').dataset.scene;
      if (!step) return;
      const pressed = (s) => document.querySelector(`${s} [aria-pressed="true"]`)?.dataset;
      const now = [step, id('headline').textContent, ['peer', 'lead'].map((x) => id(x).dataset.level).join(''), pressed('#switches').sw, pressed('.room').room].join('|');
      if (window.seen.at(-1) !== now) window.seen.push(now);
    }).observe(id('typed'), { childList: true });
    const { start } = OscillatorNode.prototype;
    OscillatorNode.prototype.start = function (t) { const step = id('stage').dataset.scene; window.sounds[step] = (window.sounds[step] ?? 0) + 1; return start.call(this, t); };
    return true;
  });
  assert.ok(await page.evaluate(() => document.getElementById('k660-notes').hidden));
  await page.click('#to-k660');
  await page.waitFor(() => !document.getElementById('k660-notes').hidden);
  const [crowd, hush, swap] = HUSH.map((s) => s.caption);
  assert.deepEqual(await page.evaluate(() => window.seen), [`crowd|${crowd}|00|clicky|55`, `hush|${hush}|31|clicky|45`, `swap|${swap}|00|silentred|45`]);
  // 동료 타건음은 첫 단계에만 있고, 내 리듬은 0.1초에 한 번씩 세 단계 내내 이어진다.
  const sounds = await page.evaluate(() => window.sounds);
  assert.ok(sounds.crowd > 30 && sounds.hush <= 17 && sounds.swap <= 15 && sounds.hush >= 14, JSON.stringify(sounds));
  assert.equal(await page.evaluate(() => document.getElementById('headline').textContent), swap);
  const notes = await page.evaluate(() => { const el = document.getElementById('k660-notes'); return { text: el.textContent, links: [...el.querySelectorAll('a')].map((a) => a.href) }; });
  assert.match(notes.text, /11-15 Naver AI Tab은 둘 다 ‘앱코 K660’으로/);
  assert.match(notes.text, /사무실: 무소음 적축 \(해커 K660\)[\s\S]*앱코 해커 K660 완전방수 무소음 적축[\s\S]*입문: 청축 \(K660 ARC\)[\s\S]*ABKONCORE K660 · 104키, 청축/);
  assert.equal(notes.links.length, 4);
  for (const l of notes.links) assert.match(l, /^https:\/\/www\.genrank\.com\/ko-kr\/(q|e)\//);
  assert.match(await page.evaluate(() => document.querySelector('.after').textContent), /연출용 모의 상황이며, 옆자리 시점 연출 음량/);
}));

test('연출 도중 다른 버튼이나 키를 누르면 소리와 단계를 멈추고 시작 전 상태로 돌아간다', { skip }, () => on('/?kb=logitech-mk295&sw=silent&room=35', async (page) => {
  const at = () => [document.getElementById('model-name').textContent, document.querySelector('.room [aria-pressed="true"]')?.dataset.room, document.getElementById('stage').dataset.scene ?? '', document.getElementById('k660-notes').hidden].join('|');
  const during = async (step) => { await page.click('#to-k660'); await page.waitFor((s) => document.getElementById('stage').dataset.scene === s, step); };
  const before = '로지텍 MK295|35||true';
  await during('crowd');
  await page.click('#save-item');
  assert.equal(await page.evaluate(at), before);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('desk-glance:saved')).map((x) => [x.id, x.room])), [['logitech-mk295', 35]]);
  // 남은 예약이 모두 지워져 뒤늦게 단계가 바뀌지 않는다.
  await sleep(HUSH.reduce((s, x) => s + x.ms, 0));
  assert.equal(await page.evaluate(at), before);
  assert.equal(await page.evaluate(() => document.getElementById('typed').textContent), '');
  await during('hush');
  await page.key('a');
  assert.equal(await page.evaluate(at), before);
  await during('hush');
  await page.click('[data-room="55"]');
  assert.equal(await page.evaluate(at), '로지텍 MK295|55||true');
  // 연출 중 보이는 K660 축을 고르면 그 축으로, 배경소음은 시작 전 값으로 친다.
  await during('hush');
  await page.click('[data-sw="silentred"]');
  assert.equal(await page.evaluate(at), '앱코 HACKER K660|55||true');
  assert.equal(await page.evaluate(() => document.querySelector('#switches [aria-pressed="true"]').dataset.sw), 'silentred');
  // 연출을 다시 눌러도 겹치지 않고 처음부터 시작한다.
  await during('hush');
  await page.click('#to-k660');
  assert.equal(await page.evaluate(() => document.getElementById('stage').dataset.scene), 'crowd');
  await page.click('#play');
  assert.equal(await page.evaluate(at), '앱코 HACKER K660|55||true');
}));

test('연출이 끝나면 원래 배경소음으로 되돌릴 수 있고, 11-15 원문이 화면에 들어온다', { skip }, () => on('/?room=52', async (page) => {
  // 부드러운 스크롤 도중에 누르면 좌표가 빗나가므로 동작 줄이기로 바로 옮긴다.
  await page.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.click('#to-k660');
  await page.waitFor(() => !document.getElementById('restore-room').hidden);
  assert.match(await page.evaluate(() => document.getElementById('restore-room').textContent), /연출은 45dB 기준입니다 · 원래 배경소음\(52dB\)으로 되돌리기/);
  await page.waitFor(() => { const r = document.getElementById('k660-notes').getBoundingClientRect(); return r.top < innerHeight - 40 && r.bottom > 0; });
  await page.click('#restore-room');
  assert.ok(await page.evaluate(() => document.getElementById('restore-room').hidden));
  assert.match(await page.evaluate(() => document.querySelector('#verdict-card .spec').textContent), /배경소음52dB/);
}, { width: 320, height: 568 }));

test('공유 주소로 같은 판정이 열리고, 잘못된 값은 기본값으로 돌아간다', { skip }, async () => {
  await on('/?kb=abko-k660&sw=clicky&room=35', async (page) => {
    assert.equal(await page.evaluate(model), '앱코 HACKER K660');
    assert.equal(await page.evaluate(() => document.querySelector('[data-room="35"]').getAttribute('aria-pressed')), 'true');
    assert.match(await page.evaluate(() => document.getElementById('verdict-card').textContent), /경고/);
  });
  await on('/?kb=%3Cimg%20src=x%3E&sw=zz&room=9999', async (page) => {
    assert.equal(await page.evaluate(model), 'AULA F87 Pro');
    assert.equal(await page.evaluate(() => document.querySelector('[data-room="45"]').getAttribute('aria-pressed')), 'true');
  });
});

test('후보 저장: 배지가 늘고 새로고침 뒤에도 남으며 지울 수 있다', { skip }, () => on('/', async (page) => {
  await page.click('#save-item');
  assert.equal(await page.evaluate(() => document.getElementById('saved-count').textContent), '1');
  await page.click('#save-item');
  assert.equal(await page.evaluate(toast), MSG.ALREADY_SAVED);
  await page.goto(`${web.url}/how/`);
  await page.waitFor(() => document.getElementById('saved-count').textContent === '1');
  await page.goto(web.url);
  await page.click('[data-drop="0"]');
  assert.equal(await page.evaluate(() => document.getElementById('saved-count').textContent), '0');
}));

test('저장 후보: 저장한 주와 그때 추천한 AI를 적어 두고, 새 주의 추천과 견준다', { skip }, () => on('/', async (page) => {
  const { week, models, measured } = await page.evaluate(() => {
    const c = JSON.parse(document.getElementById('catalog').textContent);
    return { ...c.items.find((i) => i.id === 'aula-f87-pro').weeklyOffice.at(-1), measured: c.officeWeeks.at(-1).models.map((m) => m.id) };
  });
  assert.match(await page.evaluate(() => document.getElementById('saved').textContent), /지난주엔 추천했는데, 이번 주는\?[\s\S]*예: /);
  await page.click('#save-item');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('desk-glance:saved'))), [{ id: 'aula-f87-pro', sw: 'hoemok', room: 45, mic: false, savedWeek: week, savedModels: models, savedMeasured: measured }]);
  // 앞선 주에 저장한 후보와, 제품 번호를 kb로 적던 때의 후보
  await page.evaluate((now) => localStorage.setItem('desk-glance:saved', JSON.stringify([
    { id: 'aula-f87-pro', sw: 'hoemok', room: 45, mic: false, savedWeek: '2026-11-29', savedModels: ['Microsoft Copilot', ...now] },
    { kb: 'logitech-mk295', sw: 'silent', room: 45 },
  ])), models);
  await page.goto(web.url);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#saved-list li')].map((l) => l.textContent));
  assert.equal(rows.length, 2);
  assert.match(rows[0], /11-29 → [\d-]+ 사무실 추천: .*측정 제외 Microsoft Copilot/);
  assert.match(rows[1], /로지텍 MK295.*사무실 추천: /);
}));

test('판정표 이미지는 1080×1350 PNG, 알림 파일에는 VALARM이 있다', { skip }, () => on('/', async (page) => {
  const png = await page.evaluate(async () => {
    const c = await (await import('/app.js')).drawCard();
    return [c.width, c.height, c.toDataURL('image/png').length];
  });
  assert.deepEqual(png.slice(0, 2), [1080, 1350]);
  assert.ok(png[2] > 30000);
  const ics = await page.evaluate(async () => (await import('/app.js')).icsText('2027-01-03', 'https://example.com/'));
  assert.match(ics, /DTSTART:20270103T020000Z\r\n/);
  assert.match(ics, /BEGIN:VALARM\r\n[\s\S]*TRIGGER:-PT10M\r\nEND:VALARM/);
}));

test('마이크: 허용하면 배경소음이 바뀌고, 거부하거나 없으면 NO_MIC 안내', { skip }, async () => {
  await on('/', async (page) => {
    await page.click('#mic');
    await page.waitFor(() => /어림했습니다/.test(document.getElementById('headline').textContent));
    assert.match(await page.evaluate(() => document.getElementById('headline').textContent), /미보정 상대 참고값\(기기별 편차 있음\)/);
    assert.match(await page.evaluate(() => document.querySelector('#verdict-card .spec').textContent), /배경소음\d+dB 미보정 상대 참고값/);
    assert.ok(!(await page.evaluate(() => document.getElementById('mic').disabled)));
  });
  for (const breakMic of ['navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("x", "NotAllowedError"))', 'Object.defineProperty(navigator, "mediaDevices", { value: undefined })']) {
    await on('/', async (page) => {
      await page.evaluate(`${breakMic}; true`);
      await page.click('#mic');
      await page.waitFor((t) => document.getElementById('headline').textContent === t, MSG.NO_MIC);
      assert.ok(!(await page.evaluate(() => document.getElementById('mic').disabled)));
    });
  }
});

test('복사가 막히면 글을 화면에 보여 주고, 저장이 막히면 안내한다', { skip }, () => on('/', async (page) => {
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('x'));
    Storage.prototype.setItem = () => { throw new Error('x'); };
    return true;
  });
  await page.click('#copy-memo');
  await page.waitFor(() => /길게 눌러 복사하세요.*AULA F87 Pro 주문 시 기본 회목축 X → 저소음 피치축 확인/s.test(document.getElementById('toast').textContent));
  // 손으로 복사해야 하는 글은 6초가 지나도 남아 있어야 한다.
  await sleep(6300);
  assert.match(await page.evaluate(toast), /길게 눌러 복사하세요/);
  await page.click('#save-item');
  assert.equal(await page.evaluate(toast), MSG.SAVE_FAIL);
}));

test('소리 장치는 누른 순간에 만들고, 만들지 못해도 판정은 되며 버튼 옆에 안내한다', { skip }, async () => {
  const wrap = (fail) => page => page.evaluate((f) => {
    window.made = [];
    window.AudioContext = class extends AudioContext {
      constructor() {
        super();
        window.made.push(window.event?.type ?? '비동기');
        if (f) throw new Error('막힘');
      }
    };
    return true;
  }, fail);
  for (const [act, event] of [[(p) => p.click('#play'), 'click'], [(p) => p.click('#to-k660'), 'click'], [(p) => p.click('#mic'), 'click'], [(p) => p.key('a'), 'keydown']]) {
    await on('/', async (page) => {
      await wrap(false)(page);
      await act(page);
      assert.deepEqual(await page.evaluate(() => window.made), [event]);
    });
  }
  await on('/', async (page) => {
    await wrap(true)(page);
    await page.click('#play');
    await page.waitFor(() => document.getElementById('peer').dataset.level === '1');
    const note = await page.evaluate(() => { const el = document.getElementById('sound-note'); const r = el.getBoundingClientRect(); return [el.textContent, r.height > 0 && r.top >= 0 && r.bottom <= innerHeight]; });
    assert.deepEqual(note, [MSG.NO_SOUND, true]);
  });
});

test('판정표 이미지에도 분류 추정과 축 미언급 안내가 들어가고 아래 출처 줄을 넘지 않는다', { skip }, async () => {
  const drawn = () => {
    const seen = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (t, x, y) { seen.push([t, y]); return fillText.call(this, t, x, y); };
    return import('/app.js').then((m) => m.drawCard()).then(() => seen);
  };
  const text = (list) => list.map(([t]) => t).join(' ');
  await on('/?kb=wobkey-rainy75&sw=linear&room=52', async (page) => {
    const list = await page.evaluate(drawn);
    const quote = await page.evaluate(() => JSON.parse(document.getElementById('catalog').textContent).items.find((i) => i.id === 'wobkey-rainy75').quotes.linear ?? null);
    assert.match(text(list), /\(분류 추정, 주문 전 확인\)/);
    assert.equal(text(list).includes('이 축을 짚어 말한 답변은 없습니다'), quote?.exact === false);
    assert.match(text(list), /미보정 상대 참고값/);
    const last = list.findIndex(([t]) => t.includes('주 측정 · 출처'));
    assert.ok(list.slice(0, last).every(([, y]) => y <= 1152), JSON.stringify(list.slice(0, last)));
  });
  await on('/?kb=logitech-mk295&sw=silent&room=45', async (page) => {
    assert.doesNotMatch(text(await page.evaluate(drawn)), /추정|짚어|미보정/);
  });
});

test('320×568에서 판정 문장과 마이크 안내가 버튼 영역에 가려지지 않고, 버튼도 첫 화면에 있다', { skip }, () => on('/', async (page) => {
  const m = await page.evaluate(measure, LONG_TEXTS);
  assert.deepEqual(m.hidden, []);
  assert.ok(m.playBottom <= 560, `${m.playBottom}px`);
}, { width: 320, height: 568 }));

test('320×568에서 새 측정 미반영 배너(1월 5일 09:01 KST)가 떠도 넘치지 않고 핵심 버튼이 보인다', { skip }, async () => {
  const size = { width: 320, height: 568 };
  const page = await browser.page(size);
  try {
    await setClock(page, STALE_AT);
    await page.goto(web.url);
    await page.waitFor((t) => document.getElementById('status-text').textContent === t, MSG.STALE_WEEK);
    assert.deepEqual(await bannerProblems(page, size), []);
    await page.click('#play');
    await page.waitFor(() => document.getElementById('peer').dataset.level === '1');
  } finally {
    await page.close();
  }
});

test('인쇄하면 쪽지만 남는다', { skip }, () => on('/', async (page) => {
  await page.cmd('Emulation.setEmulatedMedia', { media: 'print' });
  const shown = await page.evaluate(() => ['.top', '#stage', '#verdict', '#facts', '#memo-card'].map((s) => document.querySelector(s).getBoundingClientRect().height > 0));
  assert.deepEqual(shown, [false, false, false, false, true]);
}));
