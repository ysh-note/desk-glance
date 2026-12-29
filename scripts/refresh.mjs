// GenRank API v2에서 최신 10주를 받아 data/*.json을 다시 만든다.
//   node scripts/refresh.mjs               API 호출(GENRANK_API_KEY 필요)
//   node scripts/refresh.mjs --from-cache  .cache/raw/만 사용(네트워크 없음)
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, buildEvidence, buildSnapshot, checkResult, flatten } from '../lib/evidence.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, '.cache/raw');
const BASE = process.env.GENRANK_API_BASE || 'https://www.genrank.com/api/v2';
const WEEKS = 10;
const fromCache = process.argv.includes('--from-cache');

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, `${JSON.stringify(value, null, 1)}\n`);
  await rename(`${file}.tmp`, file);
}

async function api(route, params = {}) {
  const url = new URL(BASE + route);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${process.env.GENRANK_API_KEY}`, accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    }).catch((error) => ({ ok: false, status: 0, error }));
    if (res.ok) return res.json();
    const retryable = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retryable || attempt === 4) throw new Error(`GenRank ${route} 응답 실패 (HTTP ${res.status})`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

// 전체 질문을 재는 정기 측정만 센다(소량 수동·실패 실행 제외).
export function measuredWeeks(runs) {
  const done = runs.filter((r) => r.status === 'completed' && r.trigger_type === 'scheduled' && r.questions_total >= 1000 && r.language === 'ko');
  return [...new Set(done.map((r) => r.week_start))].sort().slice(-WEEKS);
}

// 앞서 받은 파일이 손상됐거나 다른 주·질문의 것이면 다시 받는다.
const usable = (file, want) => readJson(file).then((json) => Boolean(checkResult(json, want)), () => false);

async function download(questions) {
  if (!process.env.GENRANK_API_KEY) throw new Error('GENRANK_API_KEY가 없습니다. --from-cache를 쓰거나 키를 설정하세요.');
  await writeJson(path.join(RAW, 'runs.json'), await api('/runs', { language: 'ko', scope: 'national', weeks: String(WEEKS + 2) }));
  await writeJson(path.join(RAW, 'models.json'), await api('/models', { language: 'ko' }));
  for (const week of measuredWeeks((await readJson(path.join(RAW, 'runs.json'))).runs)) {
    for (const q of questions) {
      const file = path.join(RAW, week, `${q.slug}.json`);
      if (await usable(file, { week, slug: q.slug })) continue;
      const json = await api(`/questions/${encodeURIComponent(q.slug)}/results`, { language: 'ko', week });
      checkResult(json, { week, slug: q.slug });
      await writeJson(file, json);
    }
  }
}

async function main() {
  const questions = await readJson(path.join(ROOT, 'data/questions.json'));
  const { items } = await readJson(path.join(ROOT, 'data/official.json'));
  if (!fromCache) await download(questions);

  const runs = await readJson(path.join(RAW, 'runs.json'));
  const weeks = measuredWeeks(runs.runs);
  if (weeks.length < WEEKS) throw new Error(`정기 측정 주가 ${weeks.length}개뿐입니다`);
  const files = [];
  for (const week of weeks) {
    const names = new Set(await readdir(path.join(RAW, week)));
    for (const q of questions) {
      if (!names.has(`${q.slug}.json`)) throw new Error(`${week}/${q.slug}.json이 없습니다`);
      files.push(checkResult(await readJson(path.join(RAW, week, `${q.slug}.json`)), { week, slug: q.slug }));
    }
  }

  const answers = flatten(files, questions);
  const evidenceFile = path.join(ROOT, 'data/evidence.json');
  const previous = existsSync(evidenceFile) ? await readJson(evidenceFile) : undefined;
  const evidence = buildEvidence(answers, items, previous);
  // dB를 적은 AI가 측정에서 빠졌다면 그 날짜(KST)를 /models에서 가져온다.
  const { retired } = await readJson(path.join(RAW, 'models.json'));
  evidence.db.retired = retired
    .filter((m) => evidence.db.models.includes(m.name) && m.retired_at)
    .map((m) => ({ model: m.name, date: new Date(Date.parse(m.retired_at) + 9 * 3600e3).toISOString().slice(0, 10) }));
  const snapshot = buildSnapshot(answers, items, questions);
  const missing = snapshot.products.filter((p) => !p.answers);
  if (missing.length) console.warn(`10주 답변에 없어 0편으로 집계한 제품: ${missing.map((p) => p.id).join(', ')}`);

  await writeJson(evidenceFile, evidence);
  await writeJson(path.join(ROOT, 'data/snapshot.json'), snapshot);
  await writeJson(path.join(ROOT, 'data/status.json'), {
    latestWeek: snapshot.latestWeek,
    nextWeek: addDays(snapshot.latestWeek, 7),
    measuredAt: answers.filter((a) => a.week === snapshot.latestWeek).map((a) => a.measuredAt).sort().at(-1),
    checkedAt: runs.meta.generated_at,
    answers: answers.length,
    weeks: weeks.length,
  });
  console.log(`${weeks[0]}~${weeks.at(-1)} · ${answers.length}편 · 제품 ${snapshot.products.length}종`);
  console.log(`dB 표기 ${evidence.db.withDb}편 (${evidence.db.models.join(', ')}) · 사무실 누락 ${evidence.db.officeMissing}/${evidence.db.officeTotal} · 전체 누락 ${evidence.db.missing}/${evidence.answers}`);
  console.log(`F87 Pro 동시 추천 ${evidence.pairs.list.length}쌍/${evidence.pairs.weeks}주 · Luna 무소음 아님 ${evidence.notSilent.weeks}주`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
