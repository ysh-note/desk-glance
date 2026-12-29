import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MSG } from '../public/messages.js';
import { chromePath, launch, sleep } from '../scripts/cdp.mjs';
import { LONG_TEXTS, measure } from '../scripts/check-phone.mjs';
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

test('MK295로 바꾸면 둘 다 평온, K660은 청축에서 경고 뒤 무소음 적축에서 평온', { skip }, () => on('/', async (page) => {
  await page.click('#to-mk295');
  await page.waitFor(() => document.getElementById('typed').textContent === '확인했습니다');
  assert.equal(await page.evaluate(model), '로지텍 MK295');
  assert.equal(await page.evaluate(levels), '00');
  await page.click('#to-k660');
  await page.waitFor(() => document.getElementById('peer').dataset.level === '3' && document.getElementById('lead').dataset.level === '1');
  await page.waitFor(() => document.querySelector('[data-sw="silentred"]').getAttribute('aria-pressed') === 'true');
  await page.waitFor(() => document.getElementById('peer').dataset.level === '0');
}));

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
  assert.ok(m.playBottom <= 568, `${m.playBottom}px`);
}, { width: 320, height: 568 }));

test('인쇄하면 쪽지만 남는다', { skip }, () => on('/', async (page) => {
  await page.cmd('Emulation.setEmulatedMedia', { media: 'print' });
  const shown = await page.evaluate(() => ['.top', '#stage', '#verdict', '#facts', '#memo-card'].map((s) => document.querySelector(s).getBoundingClientRect().height > 0));
  assert.deepEqual(shown, [false, false, false, false, true]);
}));
