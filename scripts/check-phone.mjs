// 7개 화면 폭에서 넘침·버튼 위치·누르는 크기·글자 크기를 실제 Chrome으로 재고 docs/에 기록한다.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIC_CAVEAT, STRUCTURES, fmtReach, judge } from '../lib/acoustics.mjs';
import { MSG, micDone } from '../public/messages.js';
import { start } from '../server.mjs';
import { launch, sleep } from './cdp.mjs';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');
export const SIZES = [[320, 568], [360, 740], [375, 667], [390, 844], [430, 932], [768, 1024], [1280, 800]];

const { nextWeek } = JSON.parse(await readFile(path.join(DOCS, '../data/status.json'), 'utf8'));
// 미반영 배너가 뜨기 시작하는 때(2026-12-27 주 자료라면 2027-01-05 09:01 KST)
export const STALE_AT = Date.parse(`${nextWeek}T00:01:00Z`) + 2 * 864e5;
// 화면의 시계를 정한 때로 맞춘다. page.goto보다 먼저 부른다.
export const setClock = (page, at) => page.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ const real = Date.now.bind(Date); const shift = ${at} - real(); Date.now = () => real() + shift; }` });

// 판정 문장 자리에 들어올 수 있는 긴 글: 가장 긴 판정, 마이크 측정 결과, 마이크 거부 안내
export const LONG_TEXTS = [
  `${judge(STRUCTURES.mech_clicky.db, 35).headline} (들리는 거리 ${fmtReach(judge(STRUCTURES.mech_clicky.db, 35).reach)})`,
  micDone(52, MIC_CAVEAT),
  MSG.NO_MIC,
];

export const measure = (texts) => {
  const box = (s) => document.querySelector(s).getBoundingClientRect();
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const plan = box('#plan');
  const play = box('#play');
  const taps = [...document.querySelectorAll('button, input, summary, .top a')].filter(visible).map((el) => Math.round(el.getBoundingClientRect().height));
  let minText = 99;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || !visible(el) || el.closest('script, .skip')) continue;
    const scale = el.closest('#plan') ? plan.width / 360 : 1;
    minText = Math.min(minText, parseFloat(getComputedStyle(el).fontSize) * scale);
  }
  const faces = [...document.querySelectorAll('#peer .skin, #lead .skin')].map((e) => e.getBoundingClientRect());
  const cover = document.querySelector('.tester').getBoundingClientRect().top;
  // 세로 한 줄 배치에서는 버튼 영역이, 두 칸 배치에서는 화면 아래끝이 판정 문장의 한계다.
  const twoColumns = getComputedStyle(document.querySelector('.stage')).gridTemplateColumns.includes(' ');
  const headline = document.getElementById('headline');
  const headlineSeen = () => {
    const r = headline.getBoundingClientRect();
    const floor = twoColumns ? innerHeight : Math.min(innerHeight, document.querySelector('.tester').getBoundingClientRect().top);
    return r.height > 0 && r.top >= 0 && r.bottom <= floor + 0.5;
  };
  // 처음 문장뿐 아니라 가장 긴 판정과 마이크 안내가 들어와도 가려지지 않아야 한다.
  const first = headline.textContent;
  const hidden = [first, ...texts].filter((t) => { headline.textContent = t; return !headlineSeen(); });
  headline.textContent = first;
  return {
    hidden,
    overflow: document.documentElement.scrollWidth - innerWidth,
    playBottom: Math.round(play.bottom),
    facesSeen: faces.every((r) => r.bottom <= (getComputedStyle(document.querySelector('.tester')).position === 'sticky' ? cover : innerHeight) && r.top >= 0),
    minTap: Math.min(...taps),
    minText: Math.round(minText * 10) / 10,
  };
};

// 배너가 뜬 첫 화면을 재고 어긴 항목을 돌려준다. 버튼 아래끝 한도는 가장 작은 화면에서 더 엄하게 본다.
export async function bannerProblems(page, { width, height }) {
  const m = await page.evaluate(measure, LONG_TEXTS);
  const shown = await page.evaluate(() => document.getElementById('status-banner').getBoundingClientRect().height > 0);
  const limit = height === 568 ? 560 : height;
  return [
    !shown && '배너가 보이지 않음',
    m.overflow > 0 && `가로로 ${m.overflow}px 넘침`,
    m.playBottom > limit && `핵심 버튼 아래끝 ${m.playBottom}px`,
    !m.facesSeen && '얼굴이 가려짐',
    m.minTap < 44 && `버튼 높이 ${m.minTap}px`,
    ...m.hidden.map((t) => `판정 문장이 가려짐: ${t}`),
  ].filter(Boolean).map((t) => `${width}×${height} 배너: ${t}`);
}

// 새 자료 요청에 끝까지 답하지 않아 실제로 10초를 넘기고, 실패 배너와 다시 시도 버튼이 뜬 화면을 남긴다.
async function captureFailure(browser) {
  const web = await start({ intercept: (req) => req.url.startsWith('/data/catalog.json') });
  const problems = [];
  try {
    for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const page = await browser.page(size);
      await page.goto(web.url);
      await page.waitFor((t) => document.documentElement.dataset.load === 'failed' && document.getElementById('status-text').textContent === t && !document.getElementById('status-retry').hidden, MSG.FALLBACK);
      problems.push(...await bannerProblems(page, size));
      if (size.width === 390) await writeFile(path.join(DOCS, 'error-state.png'), await page.screenshot());
      await page.close();
    }
  } finally {
    await web.close();
  }
  return problems;
}

async function main() {
  await mkdir(DOCS, { recursive: true });
  const web = await start();
  const browser = await launch();
  const rows = [];
  const problems = [];
  try {
    for (const [width, height] of SIZES) {
      const page = await browser.page({ width, height });
      await setClock(page, STALE_AT - 2 * 864e5);
      await page.goto(web.url);
      await page.waitFor(() => document.documentElement.dataset.load === 'ready');
      const m = await page.evaluate(measure, LONG_TEXTS);
      rows.push({ width, height, ...m });
      const fail = (text) => problems.push(`${width}×${height}: ${text}`);
      if (m.overflow > 0) fail(`가로로 ${m.overflow}px 넘침`);
      if (m.playBottom > height) fail(`핵심 버튼 아래끝 ${m.playBottom}px`);
      if (!m.facesSeen) fail('얼굴이 가려짐');
      for (const t of m.hidden) fail(`판정 문장이 가려짐: ${t}`);
      if (m.minTap < 44) fail(`버튼 높이 ${m.minTap}px`);
      if (m.minText < 11) fail(`글자 ${m.minText}px`);
      if ([320, 390, 1280].includes(width)) await writeFile(path.join(DOCS, `w${width}.png`), await page.screenshot());
      if (width === 390) {
        await page.evaluate(() => { history.replaceState(null, '', '/?kb=abko-k660&sw=clicky&room=45'); });
        await page.goto(`${web.url}/?kb=abko-k660&sw=clicky&room=45`);
        await page.click('#play');
        await page.waitFor(() => document.getElementById('typed').textContent === '확인했습니다');
        await sleep(500);
        await writeFile(path.join(DOCS, 'glance.png'), await page.screenshot());
      }
      for (const route of ['/how/', '/p/aula-f87-pro/', '/q/electronics-peripherals-best-general/']) {
        await page.goto(web.url + route);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 0) fail(`${route} 가로로 ${over}px 넘침`);
      }
      if (page.errors.length) fail(page.errors[0]);
      await page.close();
      if (width >= 768) continue;
      const late = await browser.page({ width, height });
      await setClock(late, STALE_AT);
      await late.goto(web.url);
      await late.waitFor((t) => document.getElementById('status-text').textContent === t, MSG.STALE_WEEK);
      problems.push(...await bannerProblems(late, { width, height }));
      await late.close();
    }
    problems.push(...await captureFailure(browser));
  } finally {
    await browser.close();
    await web.close();
  }
  const table = ['| 화면 | 가로 넘침 | 핵심 버튼 아래끝 | 두 사람 얼굴 | 판정 문장 | 가장 낮은 버튼 | 가장 작은 글자 |', '|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.width}×${r.height} | ${Math.max(0, r.overflow)}px | ${r.playBottom}px / ${r.height}px | ${r.facesSeen ? '보임' : '가려짐'} | ${r.hidden.length ? '가려짐' : '보임'} | ${r.minTap}px | ${r.minText}px |`)].join('\n');
  console.log(table);
  if (problems.length) { console.error(`\n${problems.join('\n')}`); process.exitCode = 1; return; }
  await writeFile(path.join(DOCS, 'phone-layout.md'), `# 화면 폭별 첫 화면 실측

\`npm run check-phone\`이 헤드리스 Chrome으로 첫 화면을 열어 잰 값이다. 휴대폰 실물이 아니라 같은 크기의 화면에서 잰 결과다.

${table}

- 가로 넘침: 문서 폭이 화면 폭보다 넓은 만큼. 넓은 표는 표 안에서만 가로로 움직인다.
- 핵심 버튼 아래끝: 스크롤하지 않은 상태에서 「확인했습니다」 버튼이 끝나는 위치. 화면 높이보다 작아야 한다.
- 두 사람 얼굴: 옆자리와 팀장님 얼굴이 버튼 영역에 가려지지 않는지.
- 판정 문장: 평면도 아래 문장이 버튼 영역에 가려지지 않는지. 처음 문장, 가장 긴 판정, 마이크 측정 결과, 마이크 거부 안내를 차례로 넣어 본다.
- 상태 배너: 폭 768px 미만 다섯 화면에서 시계를 미반영 배너가 뜨는 때(다음 측정 주 시작 이틀 뒤 09:01 KST)로 맞추고 같은 항목을 다시 잰다. 320×568에서는 버튼 아래끝이 560px을 넘지 않아야 한다. 배너가 있는 동안 소개 문장은 접는다.
- 10초 초과: 자료 요청에 답하지 않는 서버로 실패 배너와 다시 시도 버튼을 띄워 320×568과 390×844에서 재고, 390×844 화면을 \`docs/error-state.png\`로 남긴다.
- 기준: 버튼 44px 이상, 글자 11px 이상, 넘침 0px. 하나라도 어기면 명령이 실패한다.
- 폭 768px 미만에서는 축 선택과 핵심 버튼이 화면 아래에 붙는다. 높이 621px부터 700px까지는 순서를 그대로 두고 여백과 줄 간격을 줄인다. 높이 620px 이하에서는 판정 문장을 덮지 않도록 붙이지 않고, 마이크 버튼과 조언 줄을 버튼 아래로 내려 버튼까지 첫 화면에 담는다.
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
