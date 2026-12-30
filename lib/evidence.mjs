// GenRank API v2 응답에서 집계와 원문 발췌를 뽑는 순수 함수.

export const GENRANK = 'https://www.genrank.com';
export const questionUrl = (slug) => `${GENRANK}/ko-kr/q/${encodeURIComponent(slug)}`;
export const entityUrl = (slug) => `${GENRANK}/ko-kr/e/${encodeURIComponent(slug)}`;

// 링크 주소(추적 토큰에 'dB' 글자가 섞여 있다)와 마크다운 기호를 걷어 낸 본문.
export function plain(text = '') {
  return text
    .replace(/\\([()~\[\]])/g, '$1')
    .replace(/\]\((?:https?:)[^\s)]*\)/g, ']')
    .replace(/https?:\/\/[^\s)]+/g, '')
    .replace(/\*\*/g, '')
    .replace(/\[(\d+(?:, ?\d+)*)\]/g, '')
    .replace(/\s*\(\[[^\]]*\](?:, ?\[[^\]]*\])*\)/g, '')
    .replace(/이 제품의 상세 페이지로 이동합니다\.?/g, '')
    .replace(/[ \t]+/g, ' ');
}

const DB_RE = /\d(?:\.\d+)?\s*(?:dB\b|데시벨)|\ddB/;
export const hasDb = (text) => DB_RE.test(plain(text));

export const cleanLine = (line) =>
  line.replace(/^[\s>#*•\-–|]+|[\s|]+$/g, '').replace(/^\d+\.\s+/, '').replace(/^\[([^\[\]]*)\]$/, '$1')
    .replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').replace(/ \d ?\.$/, '.').replace(/( ·)? -$/, '').trim();

export const linesOf = (text) => plain(text).split('\n').map(cleanLine).filter(Boolean);

// 원문의 한 줄에서 pattern이 들어 있는 문장만 돌려준다.
export function sentenceWith(text, pattern) {
  const re = new RegExp(pattern);
  for (const line of linesOf(text)) {
    if (!re.test(line)) continue;
    const parts = line.split(/(?<=[.!?])\s+(?=\S)/).filter(Boolean);
    return (parts.find((s) => re.test(s)) ?? line).trim();
  }
  return null;
}

// 저장한 결과 파일이 요청한 주·질문의 것인지 확인하고, 쓸 수 있는 답변만 남긴다.
// 실패·빈 응답은 빼고, 같은 AI가 두 번 들어 있으면 나중에 잰 것 하나만 둔다.
export function checkResult(file, { week, slug }) {
  const at = `${week}/${slug}`;
  if (file?.week_start !== week) throw new Error(`${at}: ${file?.week_start} 주 자료가 들어 있습니다`);
  if (file.question?.slug !== slug) throw new Error(`${at}: 다른 질문(${file.question?.slug}) 자료가 들어 있습니다`);
  const kept = new Map();
  for (const r of Array.isArray(file.responses) ? file.responses : []) {
    if (r?.status !== 'ok' || !r.model_id || !r.response_text?.trim()) continue;
    if (r.week_start && r.week_start !== week) continue;
    const seen = kept.get(r.model_id);
    if (!seen || String(r.measured_at) > String(seen.measured_at)) kept.set(r.model_id, r);
  }
  if (!kept.size) throw new Error(`${at}: 쓸 수 있는 답변이 없습니다`);
  return { ...file, models: file.models ?? [], responses: [...kept.values()] };
}

// checkResult를 거친 파일 묶음을 답변 단위로 편다.
export function flatten(files, questions) {
  const keyOf = new Map(questions.map((q) => [q.slug, q.key]));
  return files.flatMap((f) => {
    const nameOf = new Map(f.models.map((m) => [m.model_id, m.name]));
    return checkResult(f, { week: f.week_start, slug: f.question.slug }).responses
      .map((r) => ({
        week: f.week_start,
        q: keyOf.get(f.question.slug),
        slug: f.question.slug,
        modelId: r.model_id,
        model: nameOf.get(r.model_id) ?? r.model_id,
        measuredAt: r.measured_at,
        text: r.response_text,
        entities: r.entities ?? [],
      }));
  });
}

const pct = (n, total) => Math.round((n / total) * 1000) / 10;
const quoteOf = (a, text) => ({ week: a.week, model: a.model, q: a.q, slug: a.slug, text });

// 특정 주·질문·AI에 고정된 발췌. 규칙이 원문과 맞지 않으면 집계를 멈춘다.
const PINNED = {
  copilotOffice: { week: '2026-11-29', q: 'office', modelId: 'serpapi/bing-copilot', pattern: '팬터그래프 / 멤브레인\\(30' },
  copilotOfficeRed: { week: '2026-11-29', q: 'office', modelId: 'serpapi/bing-copilot', pattern: '저소음 적축\\(45' },
  copilotStarter: { week: '2026-11-29', q: 'starter', modelId: 'serpapi/bing-copilot', pattern: '저소음 적축\\(35' },
  k660Office: { week: '2026-11-15', q: 'office', modelId: 'serpapi/naver-ai-mode', pattern: '해커 K660' },
  k660Starter: { week: '2026-11-15', q: 'starter', modelId: 'serpapi/naver-ai-mode', pattern: 'K660 · 104키' },
  redGemini: { week: '2026-12-27', q: 'office', modelId: 'google/gemini-3.5-flash-lite', pattern: '일반 적축도' },
  redNaver: { week: '2026-12-27', q: 'starter', modelId: 'serpapi/naver-ai-overview', pattern: '적축이나 저소음축' },
  redClaude: { week: '2026-11-15', q: 'office', modelId: 'anthropic/claude-haiku-5.5', pattern: '적축이나 갈축 계열' },
  marketing: { week: '2026-12-13', q: 'office', modelId: 'anthropic/claude-haiku-5.5', pattern: '마케팅 표현' },
};

export function pinnedQuotes(answers, previous = {}) {
  const weeks = new Set(answers.map((a) => a.week));
  const out = {};
  for (const [key, rule] of Object.entries(PINNED)) {
    if (!weeks.has(rule.week)) {
      // 10주 창에서 밀려난 주는 앞서 확인해 저장한 발췌를 유지한다.
      if (!previous[key]) throw new Error(`발췌 ${key}: ${rule.week} 주 원문이 없습니다`);
      out[key] = previous[key];
      continue;
    }
    const hit = answers.find((a) => a.week === rule.week && a.q === rule.q && a.modelId === rule.modelId);
    const text = hit && sentenceWith(hit.text, rule.pattern);
    if (!text) throw new Error(`발췌 ${key}: 원문에서 "${rule.pattern}"을 찾지 못했습니다`);
    out[key] = quoteOf(hit, text);
  }
  return out;
}

const NOT_SILENT = '완전히? ?(?:한 )?(?:무소음|무음|소리)|무소음은 아니|무소음[’”"\'] ?제품도|무소음[’”"\']도';

export function buildEvidence(answers, items, previous) {
  const weeks = [...new Set(answers.map((a) => a.week))].sort();
  const withDb = answers.filter((a) => hasDb(a.text));
  const office = answers.filter((a) => a.q === 'office');
  const officeDb = office.filter((a) => hasDb(a.text));

  const names = new Map();
  for (const a of answers) names.set(a.modelId, a.model);
  const series = [...names].map(([modelId, model]) => ({
    model,
    cells: weeks.map((week) => {
      const cell = answers.filter((a) => a.week === week && a.modelId === modelId);
      return cell.length ? { total: cell.length, db: cell.filter((a) => hasDb(a.text)).length } : null;
    }),
  })).map((r) => ({ ...r, total: r.cells.reduce((s, c) => s + (c?.total ?? 0), 0), db: r.cells.reduce((s, c) => s + (c?.db ?? 0), 0) }))
    .sort((a, b) => b.db - a.db || b.total - a.total || a.model.localeCompare(b.model));

  const lastDbWeek = withDb.map((a) => a.week).sort().at(-1) ?? null;
  const afterDb = answers.filter((a) => !lastDbWeek || a.week > lastDbWeek);

  const f87 = items.find((i) => i.id === 'aula-f87-pro');
  const has = (a, item) => a.entities.some((e) => item.entities.includes(e.slug));
  const pairs = office.filter((a) => has(a, f87))
    .filter((a) => answers.some((b) => b.q === 'starter' && b.week === a.week && b.modelId === a.modelId && has(b, f87)))
    .map((a) => ({ week: a.week, model: a.model }));

  const luna = weeks.map((week) => {
    const a = office.find((x) => x.week === week && x.modelId === 'openai/gpt-6-luna');
    const text = a && sentenceWith(a.text, NOT_SILENT);
    return text ? quoteOf(a, text) : null;
  });

  return {
    weeks,
    answers: answers.length,
    perQuestion: Object.fromEntries([...new Set(answers.map((a) => a.q))].map((q) => [q, answers.filter((a) => a.q === q).length])),
    db: {
      models: [...new Set(withDb.map((a) => a.model))],
      withDb: withDb.length,
      missing: answers.length - withDb.length,
      missingPct: pct(answers.length - withDb.length, answers.length),
      officeTotal: office.length,
      officeMissing: office.length - officeDb.length,
      officeMissingPct: pct(office.length - officeDb.length, office.length),
      lastDbWeek,
      after: { weeks: new Set(afterDb.map((a) => a.week)).size, answers: afterDb.length, office: afterDb.filter((a) => a.q === 'office').length },
      series,
    },
    pairs: { item: 'aula-f87-pro', list: pairs, weeks: new Set(pairs.map((p) => p.week)).size },
    notSilent: { model: 'GPT-6 Luna', weeks: luna.filter(Boolean).length, quotes: luna.filter(Boolean) },
    quotes: pinnedQuotes(answers, previous?.quotes),
  };
}

// 제품·축마다 가장 최근의 원문 한 줄을 고른다.
function bestQuote(answers, item, sw) {
  const model = new RegExp(item.match, 'i');
  const find = sw?.find ? new RegExp(sw.find, 'i') : null;
  const order = { office: 0, starter: 1, value: 2, best: 3 };
  const sorted = [...answers].sort((a, b) => b.week.localeCompare(a.week) || order[a.q] - order[b.q]);
  for (const a of sorted) {
    if (!a.entities.some((e) => item.entities.includes(e.slug))) continue;
    for (const line of linesOf(a.text)) {
      const bare = line.replace(/[^가-힣]/g, '').length;
      if (line.length > 260 || bare < 12 || !model.test(line)) continue;
      if (find && !find.test(line)) continue;
      return quoteOf(a, line);
    }
  }
  return null;
}

export function buildSnapshot(answers, items, questions) {
  const weeks = [...new Set(answers.map((a) => a.week))].sort();
  const latest = weeks.at(-1);
  // 저장 후보의 주간 대조용: 최근 2개 주에 사무실 질문을 받은 AI와 제품별 추천 AI
  // 표시 이름은 바뀔 수 있어 비교에 쓸 modelId를 함께 남긴다.
  const officeIn = (list, week) => ({ week, models: list.filter((a) => a.week === week && a.q === 'office').map((a) => ({ id: a.modelId, name: a.model })).sort((a, b) => a.name.localeCompare(b.name, 'en')) });
  const lastTwo = weeks.slice(-2);
  const products = items.map((item) => {
    const hits = answers.filter((a) => a.entities.some((e) => item.entities.includes(e.slug)));
    const slugs = {};
    for (const a of hits) for (const e of a.entities) if (item.entities.includes(e.slug)) slugs[e.slug] = (slugs[e.slug] ?? 0) + 1;
    const quotes = {};
    for (const sw of item.switches) {
      const exact = sw.find ? bestQuote(answers, item, sw) : null;
      const q = exact ?? bestQuote(answers, item, null);
      // exact가 false면 그 축을 짚은 문장이 아니라 제품만 언급한 문장이다.
      if (q) quotes[sw.id] = { ...q, exact: Boolean(exact) };
    }
    return {
      id: item.id,
      genrankSlug: Object.entries(slugs).sort((a, b) => b[1] - a[1])[0]?.[0] ?? item.entities[0],
      answers: hits.length,
      counts: Object.fromEntries(questions.map((q) => [q.key, hits.filter((a) => a.q === q.key).length])),
      weekly: weeks.map((w) => hits.filter((a) => a.week === w).length),
      weeklyOffice: lastTwo.map((w) => officeIn(hits, w)),
      latest: hits.filter((a) => a.week === latest).map((a) => ({
        q: a.q, model: a.model, rank: Math.min(...a.entities.filter((e) => item.entities.includes(e.slug)).map((e) => e.rank)),
      })),
      quotes,
    };
  });
  const latestAnswers = questions.map((q) => ({
    q: q.key,
    slug: q.slug,
    byModel: answers.filter((a) => a.week === latest && a.q === q.key).map((a) => ({
      model: a.model,
      measuredAt: a.measuredAt,
      picks: [...a.entities].sort((x, y) => x.rank - y.rank).slice(0, 5).map((e) => ({
        name: e.name, slug: e.slug, rank: e.rank, id: items.find((i) => i.entities.includes(e.slug))?.id ?? null,
      })),
    })),
  }));
  return { latestWeek: latest, weeks, officeWeeks: lastTwo.map((w) => officeIn(answers, w)), products, latestAnswers };
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
