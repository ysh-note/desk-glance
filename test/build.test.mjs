import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { QUIET_STRUCTURES, ROOMS } from '../lib/acoustics.mjs';
import { entityUrl } from '../lib/evidence.mjs';
import { dbCopy, home, mk295Copy, notSilentCopy } from '../lib/render.mjs';
import { esc, memoHtml, memoLines, officeDiff, officeDiffText, savedHtml, verdictHtml } from '../lib/view.mjs';
import { MSG } from '../public/messages.js';
import { context } from '../scripts/build.mjs';
import { MAX_SECONDS, SCENES, audioFilter, hushTaps, strikeSamples, tapTrack, wav } from '../scripts/record-demo.mjs';
import { fixedOnly } from './fixed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const walk = (dir) => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const pages = walk('dist').filter((f) => f.endsWith('.html'));
const evidence = json('data/evidence.json');
const status = json('data/status.json');
const readme = read('README.md');
const submission = read('docs/SUBMISSION.md');

test('26쪽과 404가 있고 사이트맵·robots·공유 이미지가 맞는다', () => {
  assert.equal(pages.length, 27);
  const urls = [...read('dist/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc><lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g)];
  assert.equal(urls.length, 26);
  for (const [, u] of urls) assert.ok(existsSync(path.join(ROOT, 'dist', new URL(u).pathname, 'index.html')), u);
  assert.match(read('dist/robots.txt'), /Sitemap: https:\/\/.+\/sitemap\.xml/);
  const og = readdirSync(path.join(ROOT, 'dist/og'));
  assert.equal(og.length, 26);
  for (const f of og) {
    const b = readFileSync(path.join(ROOT, 'dist/og', f));
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1200, 630], f);
  }
});

test('페이지마다 고유한 제목·설명과 필수 메타, 출처, 상태 배너가 있다', () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const p of pages) {
    const html = read(p);
    const get = (re) => html.match(re)?.[1];
    titles.add(get(/<title>([^<]+)<\/title>/));
    descriptions.add(get(/<meta name="description" content="([^"]+)"/));
    assert.ok(existsSync(path.join(ROOT, 'dist', new URL(get(/og:image" content="([^"]+)"/)).pathname)), p);
    assert.ok(get(/og:image:alt" content="([^"]+)"/), p);
    assert.match(html, /og:locale" content="ko_KR"/);
    assert.match(html, /<div id="status-banner" role="alert" hidden>/);
    assert.match(html, /<noscript>/);
    assert.ok(html.includes(`${status.latestWeek} 주 측정 · 출처: GenRank.com`), p);
    assert.equal((html.match(/<h1[ >]/g) ?? []).length, 1, p);
    if (!p.endsWith('404.html')) {
      const ld = JSON.parse(get(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
      assert.equal(ld['@type'], p === 'dist/index.html' ? 'WebApplication' : 'Article');
      assert.match(html, /https:\/\/www\.genrank\.com\/ko-kr\/(q|e)\//, p);
    }
  }
  assert.equal(titles.size, pages.length);
  assert.equal(descriptions.size, pages.length);
});

test('GenRank 링크는 모든 쪽·자료·문서에서 https://www.genrank.com/으로 시작한다', () => {
  const files = [...pages, 'dist/data/catalog.json', 'README.md', 'docs/SUBMISSION.md', 'docs/official-sources.md'];
  for (const f of files) {
    const urls = read(f).match(/https?:\/\/[\w.]*genrank\.com[^\s"')<]*/gi) ?? [];
    assert.ok(urls.length > 0, f);
    assert.deepEqual(urls.filter((u) => !u.startsWith('https://www.genrank.com/')), [], f);
  }
});

test('홈과 제품 쪽에서 질문 4쪽으로 가는 내부 링크와 GenRank 직링크가 함께 있다', () => {
  const slugs = json('data/questions.json').map((q) => q.slug);
  for (const p of pages.filter((f) => f === 'dist/index.html' || f.startsWith('dist/p/'))) {
    const html = read(p);
    assert.deepEqual([...html.matchAll(/<a href="\/q\/([^"/]+)\/">/g)].map((m) => m[1]), slugs, p);
    for (const s of slugs) assert.ok(html.includes(`href="https://www.genrank.com/ko-kr/q/${s}"`), `${p} ${s}`);
  }
  for (const doc of [readme, submission]) for (const route of ['q/electronics-peripherals-best-general', 'p/abko-k660']) assert.ok(doc.includes(`https://desk-glance-nine.vercel.app/${route}/`), route);
});

test('주간 대조: 유지·새로 추천·빠짐·측정 제외를 가르고, 그대로면 유지라고 적는다', async () => {
  const model = (name) => ({ id: `id-${name}`, name });
  const week = (w, names) => ({ week: w, models: names.map(model) });
  const catalog = { officeWeeks: [week('2026-12-20', ['A', 'B', 'C', 'D']), week('2026-12-27', ['A', 'B', 'D'])] };
  const text = (prev, now, saved) => officeDiffText(officeDiff(catalog, { weeklyOffice: [week('2026-12-20', prev), week('2026-12-27', now)] }, saved));
  assert.equal(text(['A', 'B', 'C'], ['A', 'D']), '12-20 → 12-27 사무실 추천: 유지 A · 새로 추천 D · 이번 주 빠짐 B · 측정 제외 C');
  assert.equal(text(['A'], ['A']), '12-20 → 12-27 사무실 추천: 지난주와 같은 AI가 추천 유지 (A)');
  assert.equal(text([], []), '12-20 → 12-27 사무실 추천: 두 주 모두 추천한 AI 없음');
  assert.equal(text([], ['A'], { savedWeek: '2026-12-13', savedModels: ['A'] }), '12-13 → 12-27 사무실 추천: 12-13 주와 같은 AI가 추천 유지 (A)');
  // 이번 주에 저장했으면 바로 앞 주와 견준다.
  assert.equal(text([], ['A'], { savedWeek: '2026-12-27', savedModels: ['A'] }), '12-20 → 12-27 사무실 추천: 새로 추천 A');
  for (const { weeklyOffice, id } of (await context()).catalog.items) assert.deepEqual(weeklyOffice.map((w) => w.week), evidence.weeks.slice(-2), id);
});

test('주간 대조: 이름이 바뀌어도 id로 잇고, 처음 측정한 모델은 새로 측정으로 가른다', () => {
  const office = (week, ...models) => ({ week, models: models.map(([id, name]) => ({ id, name })) });
  const catalog = { officeWeeks: [office('2026-12-20', ['a', 'A']), office('2026-12-27', ['a', 'A 2'], ['b', 'B'], ['n', 'N'])] };
  const item = { weeklyOffice: [catalog.officeWeeks[0], catalog.officeWeeks[1]] };
  assert.equal(officeDiffText(officeDiff(catalog, item)), '12-20 → 12-27 사무실 추천: 유지 A 2 · 새로 측정 B, N');
  // 저장할 때 B는 이미 측정 중이었다.
  const saved = { savedWeek: '2026-12-13', savedModels: [{ id: 'a', name: '옛 이름' }], savedMeasured: ['a', 'b'] };
  assert.equal(officeDiffText(officeDiff(catalog, item, saved)), '12-13 → 12-27 사무실 추천: 유지 A 2 · 새로 추천 B · 새로 측정 N');
  // 한 주뿐이면 자기 자신과 견주지 않는다.
  const single = { weeklyOffice: [catalog.officeWeeks[1]] };
  assert.equal(officeDiff(catalog, single), null);
  assert.match(officeDiffText(officeDiff(catalog, single)), /비교할 지난주 자료가 없습니다/);
});

test('저장 후보: 목록에서 빠진 제품은 다른 제품과 견주지 않고 안내와 삭제만 보여 준다', async () => {
  const { catalog } = await context();
  const html = savedHtml(catalog, [{ id: 'gone-kb', sw: 'x', room: 45 }]);
  assert.match(html, /현재 목록에 없는 제품[\s\S]*data-drop="0"/);
  assert.doesNotMatch(html, /class="pick"|class="week"|F87/);
});

test('1단계: 동료 타건음만의 RMS가 청축 단독 이상이고, 합쳐도 잘리지 않는다', () => {
  const clicky = Array.from({ length: 10 }, (_, n) => ({ at: (n * 100 + (n % 3) * 14) / 1000, structure: 'mech_clicky', scene: 'crowd' }));
  const all = hushTaps(clicky);
  const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  const crowdRms = rms(tapTrack(all.slice(clicky.length), 1));
  const clickyRms = rms(tapTrack(all.slice(0, clicky.length), 1));
  assert.ok(crowdRms >= clickyRms, `${crowdRms} < ${clickyRms}`);
  assert.ok(tapTrack(all, 1).every((x) => Math.abs(x) < 1));
});

test('고정 스냅샷: 저장 후보가 없을 때의 예시는 12-20 → 12-27의 실제 변화다', fixedOnly, () => {
  const saved = read('dist/index.html').split('id="saved-list"')[1].split('</section>')[0];
  assert.match(saved, /예: 로지텍 MK295, 12-20 → 12-27 사무실 추천: 유지 Naver AI Tab · 새로 추천 GPT-6 Luna · 이번 주 빠짐 Google AI Overviews/);
  assert.doesNotMatch(pages.map(read).join(''), /급등|급증/);
});

test('첫 화면과 README의 짧은 인용도 원문 발췌에 그대로 있다', () => {
  const originals = Object.values(evidence.quotes).map((q) => q.text);
  const fact = read('dist/index.html').match(/<p class="fact">([\s\S]*?)<\/p>/)[1];
  const found = readme.split('## 10주')[1].split('\n## ')[0];
  const short = [...(fact + found).matchAll(/“([^”]+)”/g)].map((m) => m[1]);
  assert.equal(short.length, 5);
  for (const s of short) assert.ok(originals.some((o) => o.includes(s)), s);
});

test('쪽지: 어느 배경소음에서도 저소음이 아닌 축을 고르라면서 저소음 글자를 확인하라고 하지 않는다', async () => {
  const { items } = (await context()).catalog;
  for (const item of items) for (const sw of item.switches) for (const room of [25, ...ROOMS.map((r) => r.db), 75]) {
    const [head, ...rest] = memoLines(item, sw, room);
    const asksQuiet = rest.some((l) => /'저소음'/.test(l));
    const picked = item.switches.filter((s) => head.endsWith(`${s.name} 확인`));
    if (asksQuiet) assert.ok(picked.length === 1 && QUIET_STRUCTURES.has(picked[0].structure), `${head} / ${rest[1]}`);
  }
  const k660 = items.find((i) => i.id === 'abko-k660');
  const memo = memoLines(k660, k660.switches[0], 55);
  assert.match(memo[0], /청축 \(K660 ARC\) 확인/);
  assert.doesNotMatch(memo.join('\n'), /저소음/);
  assert.match(memoLines(k660, k660.switches[0], 45).join('\n'), /무소음 적축 \(해커 K660\) 확인[\s\S]*'저소음' 또는 '무소음' 글자/);
});

test('판정표: 축마다 맞는 GenRank 제품으로 잇고, 참고 설명과 미보정 안내를 보여 준다', async () => {
  const { catalog } = await context();
  const item = catalog.items.find((i) => i.id === 'abko-k660');
  const href = (sw, opt) => verdictHtml(catalog, item, item.switches.find((s) => s.id === sw), 45, opt);
  assert.ok(href('clicky').includes(entityUrl('앱코-k660-arc')) && !href('clicky').includes(entityUrl('앱코-hacker-k660')));
  assert.ok(href('silentred').includes(entityUrl('앱코-hacker-k660')) && !href('silentred').includes(entityUrl('앱코-k660-arc')));
  assert.ok(href('clicky').includes(esc(item.note)));
  assert.doesNotMatch(href('clicky'), /미보정/);
  assert.match(href('clicky', { uncalibrated: true }), /45dB <small>미보정 상대 참고값\(기기별 편차 있음\)/);
});

test('질문 페이지: GenRank 자료의 순위 번호를 그대로 보여 준다', () => {
  for (const { slug, byModel } of json('data/snapshot.json').latestAnswers) {
    const html = read(`dist/q/${slug}/index.html`);
    const shown = [...html.matchAll(/<li value="(\d+)"><b class="rank">(\d+)위<\/b>/g)].map((m) => [Number(m[1]), Number(m[2])]);
    assert.deepEqual(shown, byModel.flatMap((m) => m.picks.map((p) => [p.rank, p.rank])), slug);
  }
});

test('고정 스냅샷: 입문 질문 Gemini 답변의 네 번째 제품은 4위가 아니라 8위다', fixedOnly, () => {
  assert.match(read('dist/q/electronics-peripherals-best-general-2/index.html'), /<li value="8"><b class="rank">8위<\/b> <a href="\/p\/wobkey-rainy75\/">/);
});

test('제품 목록·조용한 대체 추천·10주 표의 모든 줄에 GenRank 링크와 측정 주·출처가 있다', () => {
  const homeHtml = read('dist/index.html');
  const source = `${status.latestWeek} 주 측정 · 출처: GenRank.com`;
  const block = (html, start, end) => html.split(start)[1].split(end)[0];
  const check = (part, cell, count) => {
    const lines = part.match(cell) ?? [];
    assert.ok(count ? lines.length === count : lines.length > 0);
    for (const l of lines) assert.match(l, /href="https:\/\/www\.genrank\.com\/ko-kr\/e\/[^"]+"/);
    assert.ok(part.includes(source));
  };
  check(block(homeHtml, 'id="model-list"', '</section>'), /<li>[\s\S]*?<\/li>/g, 20);
  check(block(homeHtml, 'id="quiet-list"', '</section>'), /<li>[\s\S]*?<\/li>/g);
  for (const q of json('data/questions.json')) check(block(read(`dist/q/${q.slug}/index.html`), '<h2>10주 동안', '</article>'), /<tr><th scope="row">[\s\S]*?<\/tr>/g);
});

test('K660: 10주 표와 홈 목록의 GenRank 링크는 표시한 청축의 K660 ARC 페이지다', () => {
  const arc = `href="${entityUrl('앱코-k660-arc')}"`;
  const homeRow = read('dist/index.html').split('id="model-list"')[1].split('</ul>')[0].match(/<li><button[^>]*data-kb="abko-k660"[\s\S]*?<\/li>/)[0];
  assert.ok(homeRow.includes('data-sw="clicky"') && homeRow.includes(arc), homeRow);
  const rows = json('data/questions.json').flatMap((q) => read(`dist/q/${q.slug}/index.html`).match(/<tr><th scope="row"><a href="\/p\/abko-k660\/">[\s\S]*?<\/tr>/g) ?? []);
  assert.ok(rows.length > 0);
  for (const row of rows) assert.ok(row.includes(arc), row);
});

test('쪽지: 축 이름 확인은 옵션이 둘 이상일 때만, 마이크 추정값에는 미보정 단서를 붙인다', async () => {
  const { catalog } = await context();
  for (const item of catalog.items) {
    const lines = memoLines(item, item.switches[0], 45);
    assert.equal(lines.some((l) => l.includes('옵션 칸에 적힌 축 이름')), item.switches.length > 1, item.id);
    assert.doesNotMatch(lines.join('\n'), /미보정/);
  }
  const [item] = catalog.items;
  assert.match(memoLines(item, item.switches[0], 52, { uncalibrated: true }).at(-1), /52dB 기준 \(미보정 참고값\)/);
  assert.match(memoHtml(catalog, item, item.switches[0], 52, { uncalibrated: true }), /52dB 기준 \(미보정 참고값\) ·/);
});

test('첫 화면의 엇갈린 조언에는 어느 질문의 답인지 적는다', () => {
  assert.match(read('dist/index.html'), /<p class="fact">.*Gemini\(사무실 질문\) “.*Naver AI 브리핑\(입문 질문\) “/);
});

test('수치가 0건이거나 일부 주뿐이어도 문장이 말이 된다', async () => {
  const ctx = await context();
  const { evidence: e } = ctx;
  assert.match(mk295Copy(['A', 'B'], '2026-12-27').button, /^12-27 1위/);
  assert.doesNotMatch(mk295Copy([], '2026-12-27').button, /1위/);
  const none = { ...e, db: { ...e.db, models: [], withDb: 0, lastDbWeek: null, retired: [], after: { weeks: 10, answers: 288, office: 72 } }, notSilent: { ...e.notSilent, weeks: 0, quotes: [] }, pairs: { ...e.pairs, weeks: 0, list: [] } };
  assert.match(dbCopy(none).title, /AI가 없습니다/);
  const some = { ...e.db, models: ['A'], lastDbWeek: '2026-11-29', retired: [], after: { weeks: 4, answers: 96, office: 24 } };
  assert.match(dbCopy({ ...e, db: some }).text, /2026-11-29 주 뒤 4주 동안 사무실 답변 24편에는/);
  assert.doesNotMatch(dbCopy({ ...e, db: { ...some, after: { weeks: 0, answers: 0, office: 0 } } }).text, /주 동안/);
  assert.match(notSilentCopy({ weeks: Array(10), notSilent: { model: 'GPT-6 Luna', weeks: 7 } }), /10주 가운데 7주에/);
  assert.match(notSilentCopy(none), /최근 10주에 없습니다/);
  const html = home({ ...ctx, evidence: none, mk295First: [] });
  assert.doesNotMatch(html, /null|undefined|NaN|AI 0곳|0주 내내|0개 주|0번입니다/);
});

test('내부 링크와 앵커가 모두 실제 대상으로 이어진다', () => {
  const home = read('dist/index.html');
  for (const p of pages) {
    for (const [, href] of read(p).matchAll(/(?:href|src)="([/#][^"]*)"/g)) {
      const [route, hash] = href.replace(/\?.*$/, '').split('#');
      if (route) {
        const target = path.join(ROOT, 'dist', route);
        assert.ok(existsSync(target) && (statSync(target).isFile() || existsSync(path.join(target, 'index.html'))), `${p} → ${href}`);
      }
      if (hash) assert.ok((route ? home : read(p)).includes(`id="${hash}"`), `${p} → ${href}`);
    }
  }
});

test('디자인 규칙: 금지한 효과가 없고 CSS 변수는 모두 정의돼 있다', () => {
  const css = read('public/style.css') + read('public/phone.css');
  const all = css + pages.map(read).join('') + read('public/app.js');
  for (const bad of [/gradient\(/, /box-shadow/, /text-shadow/, /backdrop-filter/, /drop-shadow/, /border-left/, /border-right/, /border-inline/]) assert.doesNotMatch(all, bad);
  // 위쪽 선은 아래쪽 선과 짝을 이루거나 목록 구분용 1px만 허용한다.
  for (const [, width] of css.matchAll(/border-(?:top|bottom):\s*([\d.]+)px/g)) assert.ok(Number(width) <= 1, `${width}px 띠`);
  assert.doesNotMatch(all, /\p{Extended_Pictographic}/u);
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...(css + read('public/app.js')).matchAll(/(?:var\(|color\(')(--[\w-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((v) => !defined.has(v)), []);
  assert.deepEqual([...defined].filter((v) => !used.has(v)), []);
});

test('README: 길이, 앞부분 배치, 실측 표, 문구가 맞는다', () => {
  const lines = readme.trimEnd().split('\n');
  assert.ok(lines.length >= 115 && lines.length <= 135, `${lines.length}줄`);
  assert.ok(readme.length >= 4500 && readme.length <= 5500, `${readme.length}자`);
  const top = lines.slice(0, 25).join('\n');
  for (const s of ['npm run build', 'npm test', 'npm start', 'npm run refresh', '/runs', '/models', '/questions/{slug}/results']) assert.ok(top.includes(s), s);
  const table = read('docs/phone-layout.md').split('\n').filter((l) => /^\| \d+×/.test(l));
  assert.equal(table.length, 7);
  for (const row of table) assert.ok(readme.includes(row), row);
  for (const k of ['SLOW', 'FALLBACK', 'EMPTY_DATA', 'LOAD_FAIL', 'EMPTY_SEARCH', 'NO_MIC', 'STALE_WEEK', 'NO_SOUND']) assert.ok(readme.includes(`\`${k}\``) && readme.includes(MSG[k]), k);
  for (const k of ['FALLBACK', 'EMPTY_DATA', 'LOAD_FAIL', 'EMPTY_SEARCH', 'NO_MIC', 'STALE_WEEK']) assert.ok(submission.includes(k), k);
  assert.match(top, /0명→2명→0명/);
  // 화면 5장마다 서체나 색, 크기를 적은 대체 텍스트가 있다.
  const shots = [...readme.matchAll(/!\[([^\]]+)\]\(docs\/([\w-]+\.png)\)/g)];
  assert.deepEqual(shots.map((m) => m[2]), ['w320.png', 'w390.png', 'glance.png', 'w1280.png', 'error-state.png']);
  for (const [, alt] of shots) assert.match(alt, /Pretendard|#[0-9a-f]{6}|\dpx/);
  const row390 = table.find((r) => r.startsWith('| 390×844')).match(/\| (\d+px) \/ 844px/)[1];
  assert.ok(submission.includes(`390×844 버튼 하단 ${row390}`), row390);
  for (const [, file] of readme.matchAll(/\]\((?!https?:)([^)]+)\)/g)) assert.ok(existsSync(path.join(ROOT, file)), file);
});

test('제출 문구: 설명 1,950자·도구 500자 이하(CRLF)', () => {
  const section = (name) => submission.split(`## ${name}\n`)[1].split('\n## ')[0].trim().replace(/\n/g, '\r\n');
  assert.ok(section('작품 이름').length > 0);
  assert.ok(section('작품 설명').length <= 1950, `${section('작품 설명').length}자`);
  assert.ok(section('쓴 도구').length <= 500, `${section('쓴 도구').length}자`);
});

test('고정 스냅샷: README와 제출 문구의 수치가 자료와 같다', fixedOnly, () => {
  const { db, pairs, notSilent } = evidence;
  for (const s of [`${db.officeTotal}편 중 ${db.officeMissing}편(${db.officeMissingPct}%)`, `${evidence.answers}편 중 ${db.missing}편(${db.missingPct}%)`, `사무실 답변 ${db.after.office}편은 0편`, `${pairs.weeks}개 주에 ${pairs.list.length}번`, `GPT-6 Luna는 ${notSilent.weeks}주`]) assert.ok(readme.includes(s), s);
  for (const s of [`AI 답변 ${evidence.answers}편`, `${db.officeTotal}편 중 ${db.officeMissing}편`, `최근 ${evidence.weeks.length}주`, `GPT-6 Luna는 ${notSilent.weeks}주`, `${db.models[0]} ${db.models.length}곳`]) assert.ok(submission.includes(s), s);
});

test('시연 장면은 45~55초이고, 타건음은 구조마다 다른 WAV로 제때 들어간다', () => {
  const total = SCENES.reduce((s, x) => s + x.seconds, 0);
  assert.ok(total >= 45 && total <= MAX_SECONDS, `${total}초`);
  const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const kinds = ['mech_linear', 'silent_linear', 'silent_membrane', 'mech_clicky'].map(strikeSamples);
  const [linear, peach, membrane, clicky] = kinds.map(peak);
  assert.ok(clicky > linear && linear > peach && peach > membrane && membrane > 0.02, [clicky, linear, peach, membrane].join());
  const file = wav(kinds[0]);
  assert.deepEqual([file.toString('latin1', 0, 4), file.toString('latin1', 8, 12), file.readUInt32LE(24), file.length], ['RIFF', 'WAVE', 44100, 44 + kinds[0].length * 2]);
  const track = tapTrack([{ at: 1, structure: 'mech_clicky' }], 2);
  assert.equal(track.length, 88200);
  assert.equal(peak(track.slice(0, 44100)), 0);
  assert.ok(peak(track.slice(44100, 48000)) > 0.1);
  assert.match(audioFilter([6, 7]), /\[2:a\].*adelay=6000:all=1.*\[3:a\]volume=[\d.]+\[keys\];\[a0\]\[a1\]\[keys\]amix=inputs=3/);
});

test('시연 음성: 동료 타건음이 1초 뒤 끊기고, 청축만 남았다가 무소음 적축으로 잦아든다', () => {
  const taps = [];
  for (let i = 0; i < 40; i += 1) taps.push({ at: 1 + i / 10, structure: i < 26 ? 'mech_clicky' : 'silent_linear', scene: i < 10 ? 'crowd' : i < 26 ? 'hush' : 'swap' });
  const all = hushTaps(taps);
  const crowd = all.slice(taps.length);
  assert.ok(crowd.length >= 25 && crowd.every((t) => t.at >= 1 && t.at <= 1.9));
  const track = tapTrack(all, 6);
  const power = (from, to) => Math.sqrt(track.slice(from * 44100, to * 44100).reduce((s, x) => s + x * x, 0) / ((to - from) * 44100));
  const [busy, alone, quiet] = [power(1, 2), power(2, 3.6), power(3.6, 5)];
  assert.ok(busy > alone && alone > quiet * 5 && quiet > 0, [busy, alone, quiet].join());
  // 연출이 아닌 타건은 평소 음량 그대로다.
  assert.deepEqual(hushTaps([{ at: 0, structure: 'mech_linear' }]), [{ at: 0, structure: 'mech_linear' }]);
  assert.ok(SCENES.find((s) => s.id === 'k660').seconds >= 7 && SCENES.find((s) => s.id === 'k660').seconds <= 8);
});

test('고정 스냅샷: 시연 대본의 수치가 자료와 같다', fixedOnly, () => {
  assert.ok(SCENES.at(-1).text.includes(`${evidence.answers}편`) && SCENES.at(-1).text.includes(`${evidence.db.withDb}편`));
});

test('비밀값과 개인 경로가 공개 파일에 없다', () => {
  // 이 파일 자체가 걸리지 않도록 패턴을 나눠 적는다.
  const home = new RegExp(['/Us', 'ers/'].join(''));
  const files = ['README.md', 'package.json', 'vercel.json', 'server.mjs', ...['lib', 'data', 'public', 'scripts', 'test', 'docs', 'dist', '.github'].flatMap(walk)].filter((f) => !/\.(png|woff2)$/.test(f));
  for (const f of files) {
    const text = read(f);
    assert.doesNotMatch(text, home, f);
    assert.doesNotMatch(text, /grk_(?!your_key_here)[A-Za-z0-9]{8,}/, f);
  }
});
