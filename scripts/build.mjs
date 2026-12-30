// data/와 public/에서 정적 사이트 dist/를 만든다. 네트워크와 Chrome이 필요 없다.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogOf, home, howPage, notFound, ogCards, productPage, questionPage, sitemap } from '../lib/render.mjs';
import { favicon } from '../lib/svg.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

export function siteUrl(env = process.env) {
  if (env.SITE_URL) return env.SITE_URL.replace(/\/$/, '');
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return 'https://desk-glance-nine.vercel.app';
}

export async function context() {
  const read = async (n) => JSON.parse(await readFile(path.join(ROOT, 'data', `${n}.json`), 'utf8'));
  const [questions, official, snapshot, status, evidence] = await Promise.all(['questions', 'official', 'snapshot', 'status', 'evidence'].map(read));
  const catalog = catalogOf({ official, snapshot, status, questions });
  const mk295First = snapshot.products.find((p) => p.id === 'logitech-mk295').latest.filter((l) => l.q === 'office' && l.rank === 1).map((l) => l.model);
  return { site: siteUrl(), questions, official, snapshot, status, evidence, catalog, mk295First };
}

async function put(file, text) {
  const target = path.join(DIST, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
}

export async function build() {
  const ctx = await context();
  await rm(DIST, { recursive: true, force: true });
  await cp(path.join(ROOT, 'public'), DIST, { recursive: true, filter: (src) => !/\.og-(tmp|old)|\.DS_Store/.test(src) });
  for (const f of ['acoustics.mjs', 'view.mjs']) await cp(path.join(ROOT, 'lib', f), path.join(DIST, 'lib', f));
  const missing = ogCards(ctx).filter((c) => !existsSync(path.join(DIST, 'og', `${c.file}.png`)));
  if (missing.length) throw new Error(`OG 이미지 ${missing.length}장이 없습니다. npm run og를 먼저 실행하세요.`);

  const pages = [
    ['/', home(ctx)],
    ...ctx.questions.map((q) => [`/q/${q.slug}/`, questionPage(ctx, q)]),
    ...ctx.catalog.items.map((i) => [`/p/${i.id}/`, productPage(ctx, i)]),
    ['/how/', howPage(ctx)],
  ];
  for (const [route, html] of pages) await put(`${route}index.html`, html);
  await put('404.html', notFound(ctx));
  await put('data/catalog.json', JSON.stringify(ctx.catalog));
  await put('favicon.svg', favicon);
  await put('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${ctx.site}/sitemap.xml\n`);
  await put('sitemap.xml', sitemap(ctx.site, pages.map(([r]) => r), ctx.status.checkedAt.slice(0, 10)));
  return pages.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build().then((n) => console.log(`dist/에 ${n}쪽과 404를 만들었습니다`), (e) => { console.error(e.message); process.exit(1); });
}
