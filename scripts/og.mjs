// 페이지별 공유 이미지(1200×630)를 그려 public/og/에 넣는다. 전부 성공했을 때만 교체한다.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ROOM, judge } from '../lib/acoustics.mjs';
import { ogCards } from '../lib/render.mjs';
import { floorPlan } from '../lib/svg.mjs';
import { esc } from '../lib/view.mjs';
import { context } from './build.mjs';
import { launch } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (n) => path.join(ROOT, 'public', n);

const ctx = await context();
const cards = ogCards(ctx);
const font = async (n) => `data:font/woff2;base64,${(await readFile(at(`fonts/Pretendard-${n}.subset.woff2`))).toString('base64')}`;
const fonts = { Regular: await font('Regular'), Bold: await font('Bold'), ExtraBold: await font('ExtraBold') };
const css = (await readFile(at('style.css'), 'utf8')).replace(/\/fonts\/Pretendard-(\w+)\.subset\.woff2/g, (_, n) => fonts[n]);

function html(card) {
  const j = judge(card.db, DEFAULT_ROOM);
  let plan = floorPlan(card.db).replace('data-worst="0"', `data-worst="${j.worst}"`)
    .replace(/(id="reach"[^>]*r=")0"/, `$1${Math.max(8, j.reach * 104).toFixed(1)}"`);
  for (const s of j.seats.slice(1)) plan = plan.replace(`id="${s.id}" data-level="0"`, `id="${s.id}" data-level="${s.level}"`);
  return `<!doctype html><meta charset="utf-8"><style>${css}
body{width:1200px;height:630px;padding:48px 60px;display:grid;grid-template-columns:450px 600px;gap:30px;align-items:center;overflow:hidden}
.k{font-size:26px;font-weight:700;color:var(--muted)}h1{font-size:50px;line-height:1.24;margin:12px 0 18px}.l{font-size:28px;line-height:1.4;font-weight:700}
.plan{grid-area:auto;width:600px}.plan svg{width:598px;height:302px}*{transition:none!important}</style>
<div><p class="k">${esc(card.kicker)}</p><h1>${esc(card.title)}</h1><p class="l">${esc(card.line)}</p></div><div class="plan">${plan}</div>`;
}

await rm(at('.og-tmp'), { recursive: true, force: true });
await mkdir(at('.og-tmp'), { recursive: true });
const browser = await launch();
try {
  const page = await browser.page({ width: 1200, height: 630, mobile: false });
  const { frameTree } = await page.cmd('Page.getFrameTree');
  for (const card of cards) {
    await page.cmd('Page.setDocumentContent', { frameId: frameTree.frame.id, html: html(card) });
    const fit = await page.evaluate(async () => {
      const loaded = await Promise.all([400, 700, 800].map((w) => document.fonts.load(`${w} 20px Pretendard`, '눈치')));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { fonts: loaded.every((f) => f.length), width: document.documentElement.scrollWidth, plan: document.querySelector('.plan svg').getBoundingClientRect().height };
    });
    if (!fit.fonts || fit.width > 1200 || fit.plan < 200) throw new Error(`${card.file}: 글꼴이나 배치가 맞지 않습니다 ${JSON.stringify(fit)}`);
    await writeFile(at(`.og-tmp/${card.file}.png`), await page.screenshot());
  }
} finally {
  await browser.close();
}
await rm(at('.og-old'), { recursive: true, force: true });
if (existsSync(at('og'))) await rename(at('og'), at('.og-old'));
await rename(at('.og-tmp'), at('og'));
await rm(at('.og-old'), { recursive: true, force: true });
console.log(`OG 이미지 ${cards.length}장`);
