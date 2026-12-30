import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { bannerFor, createLoader, isStale, readEmbedded, validCatalog } from '../public/load-state.js';
import { MSG } from '../public/messages.js';
import { chromePath, launch, sleep } from '../scripts/cdp.mjs';
import { start } from '../server.mjs';

const good = JSON.parse(readFileSync(new URL('../dist/data/catalog.json', import.meta.url), 'utf8'));
const homeHtml = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');

const run = async (load, ms = {}) => {
  const seen = [];
  const loader = createLoader({ load, onState: (s, d) => seen.push(d?.reason ? `${s}:${d.reason}` : s), slowMs: 20, failMs: 60, ...ms });
  await loader.start();
  return { seen, loader };
};

test('정상: loading → ready', async () => assert.deepEqual((await run(async () => good)).seen, ['loading', 'ready']));

test('지연: loading → slow → ready', async () => {
  const { seen } = await run(async () => { await sleep(35); return good; });
  assert.deepEqual(seen, ['loading', 'slow', 'ready']);
});

test('시간 초과: slow → failed, 늦게 온 응답은 무시하고 요청을 끊는다', async () => {
  let aborted = false;
  const { seen } = await run(async (signal) => { signal.addEventListener('abort', () => { aborted = true; }); await sleep(90); return good; });
  assert.deepEqual(seen, ['loading', 'slow', 'failed:timeout']);
  assert.ok(aborted);
});

test('네트워크 오류·손상·빈 자료를 구분한다', async () => {
  assert.deepEqual((await run(async () => { throw new Error('x'); })).seen, ['loading', 'failed:network']);
  assert.deepEqual((await run(async () => ({ week: 1 }))).seen, ['loading', 'failed:corrupt']);
  assert.deepEqual((await run(async () => ({ ...good, items: [] }))).seen, ['loading', 'empty']);
});

test('재시도하면 다시 loading부터 시작해 ready가 된다', async () => {
  let n = 0;
  const { seen, loader } = await run(async () => { n += 1; if (n === 1) throw new Error('x'); return good; });
  await loader.retry();
  assert.deepEqual(seen, ['loading', 'failed:network', 'loading', 'ready']);
});

test('내장 #catalog 검증: 손상된 구조는 null', () => {
  assert.equal(readEmbedded(JSON.stringify(good)).items.length, 20);
  assert.equal(readEmbedded('{"week":'), null);
  assert.equal(readEmbedded(''), null);
  assert.ok(!validCatalog({ ...good, items: [{ ...good.items[0], switches: [{ id: 'x', name: 'x', structure: '없는구조' }] }] }));
});

test('카탈로그 검증: 질문·배경소음·기본 제품·인용이 하나라도 빠지면 손상으로 본다', async () => {
  assert.ok(validCatalog(good));
  const without = (id) => good.items.filter((i) => i.id !== id);
  const [first, ...others] = good.items;
  const bad = {
    '빈 질문': { questions: {} },
    '질문 하나 없음': { questions: { ...good.questions, best: undefined } },
    '질문 주소 없음': { questions: { ...good.questions, office: { ...good.questions.office, url: '' } } },
    '제품 목록 없음': { items: undefined },
    '배경소음 없음': { rooms: undefined },
    '빈 배경소음': { rooms: [] },
    '기본 제품 없음': { items: without('aula-f87-pro') },
    '빠른 버튼 제품 없음': { items: without('abko-k660') },
    '모르는 질문의 인용': { items: [{ ...first, quotes: { hoemok: { ...first.quotes.hoemok, q: '없는질문' } } }, ...others] },
  };
  for (const [name, part] of Object.entries(bad)) {
    assert.ok(!validCatalog({ ...good, ...part }), name);
    assert.equal(readEmbedded(JSON.stringify({ ...good, ...part })), null, name);
  }
  assert.deepEqual((await run(async () => ({ ...good, questions: {} }))).seen, ['loading', 'failed:corrupt']);
});

test('카탈로그 검증: 주간 대조의 주차 순서·측정 주·모델 id가 어긋나면 손상으로 본다', () => {
  const [prev, now] = good.officeWeeks;
  const [first, ...others] = good.items;
  const item = (weeklyOffice) => ({ items: [{ ...first, weeklyOffice }, ...others] });
  const bad = {
    '순서 뒤집힘': { officeWeeks: [now, prev] },
    '측정 주 불일치': { week: '2027-01-03' },
    '제품 주차 뒤집힘': item([...first.weeklyOffice].reverse()),
    '제품 주차 부족': item(first.weeklyOffice.slice(-1)),
    '모델 id 없음': { officeWeeks: [prev, { ...now, models: ['이름만'] }] },
  };
  for (const [name, part] of Object.entries(bad)) assert.ok(!validCatalog({ ...good, ...part }), name);
  // 한 주뿐인 자료는 손상이 아니다(화면에서 비교 불가로 알린다).
  assert.ok(validCatalog({ ...good, officeWeeks: [now], items: good.items.map((p) => ({ ...p, weeklyOffice: p.weeklyOffice.slice(-1) })) }));
});

test('화면에 그리다 실패하면 멈추지 않고 failed로 바꾸며, 다시 시도할 수 있다', async () => {
  const seen = [];
  let broken = true;
  const loader = createLoader({ load: async () => good, onState: (s, d) => { if (s === 'ready' && broken) throw new Error('paint'); seen.push(d?.reason ? `${s}:${d.reason}` : s); } });
  await loader.start();
  broken = false;
  await loader.retry();
  assert.deepEqual(seen, ['loading', 'failed:render', 'loading', 'ready']);
});

test('새 측정 미반영은 다음 측정 주에서 이틀이 지난 뒤부터 알린다', () => {
  const at = (d) => Date.parse(d);
  assert.ok(!isStale('2027-01-03', at('2027-01-04T23:00:00Z')));
  assert.ok(isStale('2027-01-03', at('2027-01-05T01:00:00Z')));
  assert.equal(bannerFor('ready', { hasCatalog: true, stale: true }).text, MSG.STALE_WEEK);
  assert.equal(bannerFor('ready', { hasCatalog: true }), null);
  assert.equal(bannerFor('failed', { hasCatalog: false }).text, MSG.LOAD_FAIL);
});

const chrome = { skip: !chromePath() && 'Chrome 없음' };
let browser;
before(async () => { if (chromePath()) browser = await launch(); });
after(async () => { await browser?.close(); });

async function open(intercept, fn) {
  const web = await start({ intercept });
  const page = await browser.page();
  try {
    await page.goto(web.url);
    await fn(page);
  } finally {
    await page.close();
    await web.close();
  }
}
const isCatalog = (req) => req.url.startsWith('/data/catalog.json');
// 다음 측정 주가 지난 뒤에 테스트를 돌리면 정상 상태에서도 미반영 안내가 떠 있다.
const idle = isStale(good.nextWeek) ? MSG.STALE_WEEK : '';
const bannerText = () => (document.getElementById('status-banner').hidden ? '' : document.getElementById('status-text').textContent);

test('Chrome: 자료가 4초 넘게 걸리면 안내하고, 그동안에도 타건은 된다', chrome, () =>
  open(async (req) => { if (isCatalog(req)) await sleep(5500); return false; }, async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'slow');
    assert.equal(await page.evaluate(bannerText), MSG.SLOW);
    await page.click('#play');
    await page.waitFor(() => document.getElementById('peer').dataset.level === '1');
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    assert.equal(await page.evaluate(bannerText), idle);
  }));

test('Chrome: 실패하면 내장 자료로 보여 주고 다시 시도로 회복한다', chrome, () => {
  let calls = 0;
  return open((req, res) => {
    if (!isCatalog(req) || (calls += 1) > 1) return false;
    res.writeHead(503).end();
    return true;
  }, async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'failed');
    assert.equal(await page.evaluate(bannerText), MSG.FALLBACK);
    assert.ok(!(await page.evaluate(() => document.getElementById('play').disabled)));
    await page.click('#status-retry');
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    assert.equal(await page.evaluate(bannerText), idle);
  });
});

test('Chrome: 제품이 0개인 응답이면 EMPTY_DATA를 알리고 내장 자료로 계속 치며, 다시 시도로 회복한다', chrome, () => {
  let calls = 0;
  return open((req, res) => {
    if (!isCatalog(req) || (calls += 1) > 1) return false;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...good, items: [] }));
    return true;
  }, async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'empty');
    assert.equal(await page.evaluate(bannerText), MSG.EMPTY_DATA);
    await page.click('#play');
    await page.waitFor(() => document.getElementById('peer').dataset.level === '1');
    await page.click('#status-retry');
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    assert.equal(await page.evaluate(bannerText), idle);
  });
});

test('Chrome: 내장 자료가 깨져도 서버 자료로 회복하고, 둘 다 안 되면 LOAD_FAIL', chrome, async () => {
  const broken = homeHtml.replace(/(id="catalog">)[\s\S]*?(<\/script>)/, '$1{"week":$2');
  const serve = (alsoFail) => {
    let fail = alsoFail;
    return (req, res) => {
      if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(broken); return true; }
      if (isCatalog(req) && fail) { fail = false; res.writeHead(500).end(); return true; }
      return false;
    };
  };
  await open(serve(false), async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    assert.ok(!(await page.evaluate(() => document.getElementById('play').disabled)));
  });
  await open(serve(true), async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'failed');
    assert.equal(await page.evaluate(bannerText), MSG.LOAD_FAIL);
    assert.ok(await page.evaluate(() => document.getElementById('play').disabled));
    await page.click('#status-retry');
    await page.waitFor(() => !document.getElementById('play').disabled);
    await page.click('#play');
    await page.waitFor(() => document.getElementById('peer').dataset.level === '1');
  });
});

test('Chrome: 내장 자료의 질문이 비어 있으면 서버 자료로 회복하고, 서버도 같으면 다시 시도 배너를 띄운다', chrome, async () => {
  const empty = JSON.stringify({ ...good, questions: {} });
  const html = homeHtml.replace(/(id="catalog">)[\s\S]*?(<\/script>)/, (_, a, b) => a + empty.replace(/</g, '\\u003c') + b);
  const serve = (serverToo) => (req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html); return true; }
    if (isCatalog(req) && serverToo) { res.writeHead(200, { 'content-type': 'application/json' }).end(empty); return true; }
    return false;
  };
  await open(serve(false), async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    await page.click('#play');
    await page.waitFor(() => document.getElementById('peer').dataset.level === '1');
    assert.deepEqual(page.errors, []);
  });
  await open(serve(true), async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'failed');
    assert.equal(await page.evaluate(bannerText), MSG.LOAD_FAIL);
    assert.ok(!(await page.evaluate(() => document.getElementById('status-retry').hidden)));
    assert.deepEqual(page.errors, []);
  });
});

test('Chrome: 자료는 멀쩡한데 화면에 그리지 못하면 LOAD_FAIL과 다시 시도로 바뀐다', chrome, () =>
  open((req, res) => {
    if (req.url !== '/') return false;
    // 판정표 자리가 없는 화면: 그리기만 실패한다.
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(homeHtml.replace('id="verdict-card"', 'id="verdict-gone"'));
    return true;
  }, async (page) => {
    await page.waitFor(() => document.documentElement.dataset.load === 'failed');
    assert.equal(await page.evaluate(bannerText), MSG.LOAD_FAIL);
    assert.ok(await page.evaluate(() => document.getElementById('play').disabled));
    await page.evaluate(() => { document.getElementById('verdict-gone').id = 'verdict-card'; return true; });
    await page.click('#status-retry');
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    assert.ok(!(await page.evaluate(() => document.getElementById('play').disabled)));
    assert.deepEqual(page.errors, []);
  }));

test('Chrome: 맞는 키보드가 없으면 빈 검색 안내, 지우면 20종이 돌아온다', chrome, () => open(null, async (page) => {
  const type = (v) => page.evaluate((x) => { const s = document.getElementById('search'); s.value = x; s.dispatchEvent(new Event('input')); return [document.querySelectorAll('#model-list li').length, document.getElementById('search-empty').textContent]; }, v);
  assert.deepEqual(await type('없는 키보드'), [0, MSG.EMPTY_SEARCH]);
  assert.equal((await type('f99'))[0], 1);
  assert.deepEqual(await type(''), [20, '']);
}));
