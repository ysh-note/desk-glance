// data/*.json을 정적 HTML로 바꾼다.
import { DEFAULT_ROOM, HUSH_KB, LEVELS, ROOMS, STRUCTURES, atDistance, fmtDb, judge } from './acoustics.mjs';
import { entityUrl, questionUrl } from './evidence.mjs';
import { floorPlan, switchIcon, weekBars } from './svg.mjs';
import { dbOf, directLink, esc, genrankLink, genrankLinks, md, memoHtml, modelListHtml, pick, quietHtml, quoteHtml, savedEmptyHtml, sourceLine, switchButtons, verdictHtml } from './view.mjs';

export const NAME = '옆자리 눈치 타건기';
const H1 = 'AI가 권한 그 키보드, 옆자리가 고개를 돌릴까?';

export function catalogOf({ official, snapshot, status, questions }) {
  const items = official.items.map((o) => {
    const s = snapshot.products.find((p) => p.id === o.id);
    return {
      id: o.id, name: o.name, brand: o.brand, matchType: o.matchType, note: o.note, url: o.url, urlLabel: official.urlKinds[o.urlKind],
      genrankUrl: entityUrl(s.genrankSlug), answers: s.answers, counts: s.counts, weeklyOffice: s.weeklyOffice,
      switches: o.switches.map(({ id, name, structure, basis, entitySlug }) => ({ id, name, structure, basis, ...(entitySlug && { genrankUrl: entityUrl(entitySlug) }) })),
      quotes: s.quotes,
    };
  });
  return {
    week: status.latestWeek, nextWeek: status.nextWeek, checkedAt: status.checkedAt,
    questions: Object.fromEntries(questions.map((q) => [q.key, { short: q.short, text: q.text, url: questionUrl(q.slug) }])),
    rooms: ROOMS,
    officeWeeks: snapshot.officeWeeks,
    items,
  };
}

// 매주 바뀌는 수치로 만드는 문장. 0건이거나 일부 주에만 해당해도 말이 되게 갈라 쓴다.
export function mk295Copy(first, week) {
  return first.length
    ? { button: `${md(week)} 1위 로지텍 MK295로 바꿔 치기`, note: `1위는 ${md(week)} 사무실 질문에서 AI ${first.length}곳(${first.join(', ')})이 첫 번째로 꼽았다는 뜻입니다.` }
    : { button: '저소음 멤브레인 로지텍 MK295로 바꿔 치기', note: `${md(week)} 사무실 질문에서 MK295를 첫 번째로 꼽은 AI는 없습니다.` };
}

export function dbCopy({ answers, db, quotes }) {
  const missing = `사무실 무소음 답변 ${db.officeTotal}편 중 ${db.officeMissing}편(${db.officeMissingPct}%), 전체 ${answers}편 중 ${db.missing}편(${db.missingPct}%)에 dB가 없습니다.`;
  const week = md(quotes.copilotOffice.week);
  const clash = `${week} 주 같은 AI가 한 질문에서는 멤브레인을, 다른 질문에서는 저소음 적축을 더 조용하다고 했습니다.`;
  if (!db.models.length) return { title: '소리 크기를 숫자로 적은 AI가 없습니다', text: missing, clash: `앞서 숫자를 적은 답변이 있었지만 서로 엇갈렸습니다. ${clash}` };
  const gone = db.models.length === 1 ? db.retired?.[0] : null;
  const since = gone ? `GenRank가 ${gone.date}에 이 AI를 측정에서 뺀 뒤` : `${db.lastDbWeek} 주 뒤`;
  const after = db.after.office ? ` ${since} ${db.after.weeks}주 동안 사무실 답변 ${db.after.office}편에는 한 편도 없습니다.` : '';
  return { title: `소리 크기를 숫자로 적은 AI는 ${db.models.length}곳뿐`, text: `${missing} 적은 곳은 ${db.models.join(', ')}입니다.${after}`, clash: `그 숫자도 엇갈립니다. ${clash}` };
}

export function notSilentCopy({ weeks, notSilent: n }) {
  if (!n.weeks) return `${n.model}가 사무실 질문에서 완전한 무소음은 아니라고 적은 답변은 최근 ${weeks.length}주에 없습니다.`;
  const span = n.weeks === weeks.length ? `${n.weeks}주 내내` : `${weeks.length}주 가운데 ${n.weeks}주에`;
  return `${n.model}는 사무실 질문에서 ${span} 완전한 무소음은 아니라는 취지로 적었습니다.`;
}

const kst = (iso) => `${new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')} KST`;

function layout({ site, path, title, description, og, ogAlt, ld, body, status, scripts = '', type = 'website', robots = '' }) {
  const url = site + path;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${robots}<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:locale" content="ko_KR">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(`${site}/og/${og}.png`)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(ogAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f4f5f0">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/Pretendard-Regular.subset.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/phone.css">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<a class="skip" href="#main">본문으로</a>
<header class="top"><a class="logo" href="/">${NAME}</a><nav aria-label="주요 메뉴"><a href="/#facts">실측 근거</a><a href="/how/">계산법</a><a href="/#saved">내 후보 <b id="saved-count">0</b></a></nav></header>
<div id="status-banner" role="alert" hidden><span id="status-text"></span> <button type="button" id="status-retry" hidden>다시 시도</button></div>
<noscript><p class="noscript">자바스크립트가 꺼져 있어 소리와 버튼은 쓸 수 없습니다. 아래 판정표와 근거 자료는 그대로 읽을 수 있습니다.</p></noscript>
<main id="main">
${body}
</main>
<footer><p>${sourceLine(status.latestWeek)} · 다음 측정 ${status.nextWeek}</p>
<p>마지막 확인 <time datetime="${status.checkedAt}">${kst(status.checkedAt)}</time> · <a href="https://www.genrank.com/ko-kr">GenRank.com</a>이 공개한 AI 답변을 인용했습니다.</p>
<p>글꼴 Pretendard(<a href="/fonts/OFL.txt">SIL OFL 1.1</a>) · dB는 참고 계산값이며 제조사 공표값이 아닙니다.</p></footer>
${scripts}
</body>
</html>
`;
}

export function home(ctx) {
  const { catalog, evidence, status, site } = ctx;
  const { item, sw } = pick(catalog);
  const e = evidence.quotes;
  const db = dbOf(sw);
  const j = judge(db, DEFAULT_ROOM);
  const mk295 = mk295Copy(ctx.mk295First, status.latestWeek);
  const body = `<section class="stage" id="stage" aria-label="타건 체험">
<div class="intro"><h1>${H1}</h1>
<p class="lead">조용한 사무실에서 쓸 키보드 결제 직전, 쳐 보고 옆자리 눈치를 먼저 확인하세요.</p>
<p class="fact"><b>${md(e.redGemini.week)} 같은 날</b> Gemini(사무실 질문) “일반 적축도 사무실에서는 시끄러울 수 있어”, Naver AI 브리핑(입문 질문) “적축이나 저소음축을”. <a href="#facts">근거 보기</a></p></div>
<div class="room" role="group" aria-label="사무실 배경소음">${catalog.rooms.map((r) => `<button type="button" class="chip" data-room="${r.db}" aria-pressed="${r.db === DEFAULT_ROOM}">${r.label} <b>${r.db}dB</b></button>`).join('')}</div>
<button type="button" id="mic" class="chip mic">내 사무실 배경소음 마이크로 재기</button>
<figure class="plan">${floorPlan(db)}<figcaption id="headline" aria-live="polite">아직 조용합니다. 한 줄 쳐 보세요.</figcaption></figure>
<div class="tester"><p class="model"><b id="model-name">${esc(item.name)}</b> <a href="#models">다른 키보드</a></p>
<div class="switches" id="switches" role="group" aria-label="스위치 옵션">${switchButtons(item, sw)}</div>
<button type="button" id="play" class="primary">「확인했습니다」 한 줄 쳐 보기</button><p id="sound-note" class="tiny" role="status" hidden></p></div>
<div class="after"><p id="typed" class="typed" aria-hidden="true"></p><p class="hint">PC에서는 키보드로 바로 치셔도 소리가 납니다.</p>
<div class="quick"><button type="button" id="to-mk295">${esc(mk295.button)}</button>
<button type="button" id="to-k660">다들 멈추자 나만 들켰다: K660 0→2→0명</button></div>
${k660Notes(catalog, e)}
<p class="tiny">${esc(mk295.note)} K660 버튼은 합성한 동료 타건음을 쓰는 연출용 모의 상황이며, 옆자리 시점 연출 음량으로 들려줍니다.</p></div>
</section>

<section id="verdict" class="block"><h2>사무실 타건 눈치 판정표</h2>
<div class="card" id="verdict-card">${verdictHtml(catalog, item, sw, DEFAULT_ROOM)}</div>
<div class="actions"><button type="button" id="save-png">이미지로 저장</button><button type="button" id="copy-link">공유 링크 복사</button><button type="button" id="save-item">내 후보에 저장</button><button type="button" id="save-ics">다음 측정 주 알림</button></div>
<p id="toast" role="status"></p></section>

<section id="memo" class="block"><h2>주문 전 옵션 확인 쪽지</h2>
<div class="card memo" id="memo-card">${memoHtml(catalog, item, sw, DEFAULT_ROOM)}</div>
<div class="actions"><button type="button" id="copy-memo">쪽지 복사</button><button type="button" id="print-memo">쪽지 인쇄</button></div></section>

<section id="quiet" class="block"><h2>이 사무실에서 안 들리는 AI 추천 키보드</h2><div id="quiet-list">${quietHtml(catalog, item, DEFAULT_ROOM)}</div></section>

<section id="models" class="block"><h2>AI가 추천한 키보드 ${catalog.items.length}종</h2>
<label for="search">모델이나 축 이름</label><input id="search" type="search" autocomplete="off" placeholder="예: 저소음, 독거미 F99">
<p id="search-empty" role="status" hidden></p><ul class="models" id="model-list">${modelListHtml(catalog.items)}</ul>
<p class="src" id="models-src">${sourceLine(status.latestWeek)}</p></section>

<section id="saved" class="block"><h2>내 키보드 후보 · 지난주엔 추천했는데, 이번 주는?</h2><div id="saved-list">${savedEmptyHtml(catalog)}</div></section>

${facts(ctx)}
<script type="application/json" id="catalog">${JSON.stringify(catalog).replace(/</g, '\\u003c')}</script>`;
  return layout({
    site, status, path: '/', og: 'home',
    title: `${NAME} — AI가 권한 그 키보드, 사무실 옆자리가 고개를 돌릴까?`,
    description: `AI가 추천한 키보드 ${catalog.items.length}종을 스위치 옵션별로 쳐 보고, 옆자리 1.2m와 팀장님 2.5m에 들릴지 확인하세요. GenRank ${evidence.weeks.length}주 ${evidence.answers}편 근거.`,
    ogAlt: `${item.name} ${sw.name}: 옆자리 ${fmtDb(j.seats[1].db)}, ${j.headline}`,
    ld: { '@context': 'https://schema.org', '@type': 'WebApplication', name: NAME, url: `${site}/`, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web', inLanguage: 'ko', offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' }, isBasedOn: catalog.questions.office.url },
    body, scripts: '<script type="module" src="/app.js"></script>',
  });
}

// K660 연출이 끝나면 펼치는 안내. 같은 주 같은 AI의 두 원문을 나란히 둔다.
function k660Notes(catalog, q) {
  const item = catalog.items.find((i) => i.id === HUSH_KB);
  const side = (label, id, quote) => {
    const sw = item.switches.find((s) => s.id === id);
    return `<div><h3>${label}: ${esc(sw.name)}</h3>${quoteHtml(catalog, quote)}<p class="src">${genrankLink(item, sw)}</p></div>`;
  };
  return `<div id="k660-notes" class="card k660" hidden><p><b>${md(q.k660Office.week)} ${esc(q.k660Office.model)}은 둘 다 ‘앱코 K660’으로 추천했습니다.</b></p>
<div class="sides">${side('사무실', 'silentred', q.k660Office)}${side('입문', 'clicky', q.k660Starter)}</div>
<button type="button" id="restore-room" class="chip" hidden></button></div>`;
}

// 질문마다 이 사이트의 정리 쪽과 GenRank 원문 쪽을 함께 잇는다.
const questionLinks = ({ catalog, questions }, count) => questions.map((q) => `<li><a href="/q/${esc(q.slug)}/">${esc(q.text)}</a> <span>${count(q.key)}</span> ${directLink(catalog.questions[q.key].url, `‘${q.text}’`)}</li>`).join('');

function facts(ctx) {
  const { catalog, evidence, status } = ctx;
  const { db, quotes: q, pairs, notSilent } = evidence;
  const dbText = dbCopy(evidence);
  const Q = (x) => quoteHtml(catalog, x);
  const head = evidence.weeks.map((w) => `<th scope="col">${md(w)}</th>`).join('');
  const rows = db.series.map((r) => `<tr><th scope="row">${esc(r.model)}</th>${r.cells.map((c) => (c ? `<td${c.db ? ' class="hit"' : ''}>${c.db}</td>` : '<td class="none">–</td>')).join('')}<td class="sum">${r.db}/${r.total}</td></tr>`).join('');
  const src = (key) => `<p class="src"><a href="${esc(catalog.questions[key].url)}">GenRank ‘${esc(catalog.questions[key].text)}’</a><br>${sourceLine(status.latestWeek)}</p>`;
  const f87 = catalog.items.find((i) => i.id === pairs.item);
  return `<section id="facts" class="block facts"><h2>AI 답변 ${evidence.answers}편에서 확인한 것</h2>
<p>${evidence.weeks[0]}부터 ${evidence.weeks.at(-1)}까지 ${evidence.weeks.length}주, 질문 4개에 AI들이 한 답변 전부를 셌습니다. 질문을 누르면 이번 주 순위와 옆자리 판정이 열립니다.</p>
<ul class="counts qs">${questionLinks(ctx, (k) => `답변 ${evidence.perQuestion[k]}편`)}</ul>
<h3 id="db-table">AI별 dB 표기 답변 수</h3>
<div class="scroll" tabindex="0" role="region" aria-labelledby="db-table"><table class="series"><thead><tr><th scope="col">AI</th>${head}<th scope="col">합계</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="tiny">숫자는 그 주 답변 4편 가운데 dB 수치를 적은 편수, –는 GenRank가 그 주에 재지 않은 AI입니다.</p>
<div class="cards">
<article class="card"><h3>${esc(dbText.title)}</h3>
<p>${esc(dbText.text)}</p>
<p>${esc(dbText.clash)}</p>
${Q(q.copilotOffice)}${Q(q.copilotOfficeRed)}${Q(q.copilotStarter)}${src('office')}</article>
<article class="card"><h3>같은 이름, 다른 소리</h3>
<p>${md(q.k660Office.week)} 주 Naver AI Tab은 사무실용으로 무소음 적축을, 입문용으로 청축을 ‘앱코 K660’이라는 이름으로 추천했습니다. 연결된 상품은 해커 K660과 K660 ARC로 서로 다릅니다.</p>
${Q(q.k660Office)}${Q(q.k660Starter)}
<p>${pairs.list.length ? `${esc(f87.name)}는 같은 주에 같은 AI가 사무실과 입문 양쪽에 추천한 경우가 ${pairs.weeks}개 주에 걸쳐 ${pairs.list.length}번입니다.` : `${esc(f87.name)}를 같은 주에 같은 AI가 사무실과 입문 양쪽에 추천한 경우는 최근 ${evidence.weeks.length}주에 없습니다.`}</p>
<ul class="pairs">${pairs.list.map((p) => `<li>${md(p.week)} ${esc(p.model)}</li>`).join('')}</ul>
<p class="src">${genrankLinks(f87)} · ${genrankLinks(catalog.items.find((i) => i.id === 'abko-k660'))}<br>${sourceLine(status.latestWeek)}</p></article>
<article class="card"><h3>같은 날 엇갈린 적축 조언</h3>
<p>${md(q.redGemini.week)} 주에 Gemini는 사무실 질문에서 일반 적축을 말렸고, Naver AI 브리핑은 입문 질문에서 조용한 사무실에 적축을 권했습니다. ${md(q.redClaude.week)} 주 Claude도 적축과 갈축이 안전하다고 했습니다.</p>
${Q(q.redGemini)}${Q(q.redNaver)}${Q(q.redClaude)}${src('starter')}</article>
<article class="card"><h3>반대 증거: 경고한 AI도 있습니다</h3>
<p>${esc(notSilentCopy(evidence))} ${md(q.marketing.week)} 주 Claude는 무소음 표기 자체를 짚었습니다.</p>
${notSilent.quotes.length ? Q(notSilent.quotes.at(-1)) : ''}${Q(q.marketing)}
${notSilent.quotes.length ? `<details><summary>${esc(notSilent.model)} ${notSilent.weeks}주 문장 모두 보기</summary><ul>${notSilent.quotes.map((n) => `<li>${md(n.week)} ${esc(n.text)}</li>`).join('')}</ul></details>` : ''}${src('office')}</article>
</div></section>`;
}

const levelTable = (item) => `<div class="scroll" tabindex="0" role="region" aria-label="축별 판정"><table class="levels"><thead><tr><th scope="col">축</th><th scope="col">30cm</th><th scope="col">옆자리 1.2m</th><th scope="col">팀장님 2.5m</th>${ROOMS.map((r) => `<th scope="col">${r.db}dB 사무실</th>`).join('')}</tr></thead><tbody>${item.switches.map((s) => `<tr><th scope="row">${esc(s.name)}</th><td>${dbOf(s)}dBA</td><td>${fmtDb(atDistance(dbOf(s), 1.2))}</td><td>${fmtDb(atDistance(dbOf(s), 2.5))}</td>${ROOMS.map((r) => { const j = judge(dbOf(s), r.db); return `<td data-level="${j.worst}"><b class="lv">${LEVELS[j.worst].label}</b></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;

export function productPage(ctx, item) {
  const { catalog, snapshot, status, site } = ctx;
  const s = snapshot.products.find((p) => p.id === item.id);
  const j = judge(dbOf(item.switches[0]), DEFAULT_ROOM);
  const title = `${item.name} 사무실 소음, 옆자리에 들릴까? | ${NAME}`;
  const description = `${item.name} ${item.switches.map((x) => x.name).join('·')}의 옆자리 1.2m·팀장님 2.5m 도달 음압 계산과 AI 추천 답변 ${s.answers}편의 원문 근거.`;
  const quotes = [...new Map(Object.values(item.quotes).map((q) => [q.text, q])).values()];
  const body = `<article class="page"><p class="crumb"><a href="/">타건기</a> / 키보드</p><h1>${esc(item.name)}, 옆자리에 들릴까?</h1>
<p class="lead">45dB 사무실에서 ${esc(item.switches[0].name)} 기준 판정은 ‘${esc(j.headline)}’입니다.</p>
<p><a class="primary as-link" href="/?kb=${item.id}&amp;sw=${item.switches[0].id}&amp;room=${DEFAULT_ROOM}">이 키보드로 쳐 보기</a></p>
<h2>축별 도달 음압</h2><div class="icons">${item.switches.map((x) => `<span>${switchIcon(x.structure)}${esc(x.name)}<small>${esc(STRUCTURES[x.structure].label)}${x.basis === 'assumed' ? ', 추정' : ''}</small></span>`).join('')}</div>${levelTable(item)}
<p class="basis">구조별 참고 대역에 거리 감쇠를 적용한 비교값입니다. 제조사는 고정된 dB를 공개하지 않습니다. ${esc(item.note)}</p>
<h2>AI가 실제로 한 말</h2>${quotes.map((q) => quoteHtml(catalog, q)).join('') || '<p>최근 10주 답변에는 이 제품이 나오지 않았습니다.</p>'}
<h2>최근 10주 추천 답변 ${s.answers}편</h2>${weekBars(s.weekly, snapshot.weeks, Math.max(...s.weekly, 1))}
<ul class="counts qs">${questionLinks(ctx, (k) => `${s.counts[k]}편`)}</ul>
<p class="src">${genrankLinks(item)} · <a href="${esc(item.url)}">${esc(item.urlLabel)}</a><br>${sourceLine(status.latestWeek)}</p></article>`;
  return layout({
    site, status, path: `/p/${item.id}/`, og: `p-${item.id}`, title, description, type: 'article', body,
    ogAlt: `${item.name} ${item.switches[0].name} 판정: ${j.headline}`,
    ld: article(site, `/p/${item.id}/`, title, description, status, item.genrankUrl),
    scripts: '<script type="module" src="/badge.js"></script>',
  });
}

export function questionPage(ctx, question) {
  const { catalog, snapshot, status, site } = ctx;
  const latest = snapshot.latestAnswers.find((a) => a.q === question.key);
  const ranked = snapshot.products.filter((p) => p.counts[question.key]).sort((a, b) => b.counts[question.key] - a.counts[question.key]);
  const nameOf = (id) => catalog.items.find((i) => i.id === id).name;
  const title = `‘${question.text}’ AI 답변과 사무실 소음 | ${NAME}`;
  const description = `${status.latestWeek} 주에 AI ${latest.byModel.length}곳이 ‘${question.text}’에 추천한 제품과, 10주 동안 나온 키보드 ${ranked.length}종의 옆자리 소음 판정.`;
  const body = `<article class="page"><p class="crumb"><a href="/">타건기</a> / 질문</p><h1>${esc(question.text)}</h1>
<p class="lead">${status.latestWeek} 주에 AI ${latest.byModel.length}곳이 꼽은 상위 제품입니다. 순위는 GenRank 자료의 번호 그대로이며, 중간 번호가 비어 있을 수 있습니다.</p>
<div class="answers">${latest.byModel.map((m) => `<section class="card"><h2>${esc(m.model)}</h2>${m.picks.length ? `<ol>${m.picks.map((p) => `<li value="${p.rank}"><b class="rank">${p.rank}위</b> ${p.id ? `<a href="/p/${p.id}/">${esc(p.name)}</a>` : esc(p.name)} <a class="gr" href="${esc(entityUrl(p.slug))}" aria-label="GenRank에서 ${esc(p.name)} 보기">GenRank</a></li>`).join('')}</ol>` : '<p>제품을 꼽지 않은 답변입니다.</p>'}</section>`).join('')}</div>
<p class="src">${sourceLine(status.latestWeek)}</p>
<h2>10주 동안 나온 키보드와 옆자리 판정</h2>
<div class="scroll" tabindex="0" role="region" aria-label="키보드별 판정"><table class="levels"><thead><tr><th scope="col">키보드</th><th scope="col">답변</th><th scope="col">가장 큰 소리 축</th><th scope="col">45dB 사무실</th><th scope="col">출처</th></tr></thead><tbody>${ranked.map((p) => { const it = catalog.items.find((i) => i.id === p.id); const loud = [...it.switches].sort((a, b) => dbOf(b) - dbOf(a))[0]; const j = judge(dbOf(loud), DEFAULT_ROOM); return `<tr><th scope="row"><a href="/p/${p.id}/">${esc(nameOf(p.id))}</a></th><td>${p.counts[question.key]}편</td><td>${esc(loud.name)}</td><td data-level="${j.worst}"><b class="lv">${LEVELS[j.worst].label}</b></td><td>${directLink(loud.genrankUrl ?? it.genrankUrl, loud.genrankUrl ? `${it.name} ${loud.name}` : it.name)}</td></tr>`; }).join('')}</tbody></table></div>
<p class="src">답변 수는 ${snapshot.weeks[0]}부터 ${snapshot.weeks.at(-1)}까지 ${snapshot.weeks.length}주 합계입니다. <a href="${esc(catalog.questions[question.key].url)}">GenRank에서 이 질문 보기</a><br>${sourceLine(status.latestWeek)}</p></article>`;
  return layout({
    site, status, path: `/q/${question.slug}/`, og: `q-${question.slug}`, title, description, type: 'article', body,
    ogAlt: `질문 ‘${question.text}’에 대한 ${status.latestWeek} 주 AI 답변 정리`,
    ld: article(site, `/q/${question.slug}/`, title, description, status, catalog.questions[question.key].url),
    scripts: '<script type="module" src="/badge.js"></script>',
  });
}

export function howPage(ctx) {
  const { catalog, evidence, status, site } = ctx;
  const title = `옆자리 소음 계산법과 자료 출처 | ${NAME}`;
  const description = '스위치 구조별 참고 음향 대역, 거리 감쇠식, 판정 기준, 마이크 추정의 한계와 GenRank 자료 집계 방법.';
  const body = `<article class="page"><p class="crumb"><a href="/">타건기</a> / 계산법</p><h1>옆자리 소음은 이렇게 계산합니다</h1>
<p class="lead">제조사가 고정된 타건음 dB를 공개하지 않아, 구조별 참고 대역과 거리 감쇠로 비교합니다.</p>
<h2>1. 스위치 구조별 30cm 참고 대역</h2>
<div class="scroll" tabindex="0" role="region" aria-label="구조별 참고 대역"><table class="levels"><thead><tr><th scope="col">구조</th><th scope="col">30cm</th><th scope="col">옆자리 1.2m</th><th scope="col">팀장님 2.5m</th></tr></thead><tbody>${Object.entries(STRUCTURES).map(([k, s]) => `<tr><th scope="row">${switchIcon(k)}${s.label}</th><td>${s.db}dBA</td><td>${fmtDb(atDistance(s.db, 1.2))}</td><td>${fmtDb(atDistance(s.db, 2.5))}</td></tr>`).join('')}</tbody></table></div>
<p>제품을 녹음해 잰 값이 아닙니다. 치는 세기, 책상, 키캡에 따라 실제 소리는 달라집니다. 같은 조건에서 어느 축이 더 멀리 가는지 견주는 용도로만 쓰세요.</p>
<h2>2. 거리 감쇠</h2><p class="formula">L(r) = L(30cm) − 20 × log₁₀(r ÷ 0.3)</p>
<p>옆자리 1.2m에서는 12.0dB, 팀장님 자리 2.5m에서는 18.4dB 줄어듭니다. 벽 반사와 파티션은 넣지 않았습니다. 사무실 음환경을 거리별 음압으로 보는 방식은 개방형 사무실 음향 측정 표준 ISO 3382-3을, 배경소음 45dB 기준은 ASHRAE의 사무 공간 소음 지침을 참고했습니다.</p>
<h2>3. 판정</h2><ul><li>배경소음보다 작으면 평온</li><li>배경소음 이상이면 눈치(들립니다)</li><li>4dB 이상 크면 주의(고개를 돌립니다)</li><li>8dB 이상 크면 경고(시선이 꽂힙니다)</li></ul>
<h2>4. 소리와 마이크</h2><p>타건음은 녹음이 아니라 구조별로 바닥음, 마찰음, 클릭음을 합성한 소리입니다. 휴대폰 스피커에서도 구분되도록 음량 차이는 실제 dB 차이의 절반으로 줄였습니다.</p>
<p>‘다들 멈추자 나만 들켰다’는 합성한 동료 타건음을 쓰는 연출용 모의 상황입니다. 여기서만 옆자리 시점 연출 음량을 써서, 옆자리에 닿는 청축 ${fmtDb(atDistance(STRUCTURES.mech_clicky.db, 1.2))}와 무소음 적축 ${fmtDb(atDistance(STRUCTURES.silent_linear.db, 1.2))}의 차이를 줄이지 않고 들려줍니다.</p>
<p>마이크 측정은 3초 동안 30번 잰 입력 크기의 중앙값으로 배경소음을 어림하므로 잠깐 난 큰 소리에는 흔들리지 않습니다. 소음계로 보정하지 않은 상대 참고값이며 기기마다 차이가 있습니다. 소리는 기기 안에서만 계산하고 저장하거나 보내지 않습니다.</p>
<h2>5. AI 답변 자료</h2><p>GenRank API v2에서 정기 측정이 끝난 최근 ${evidence.weeks.length}주, 질문 4개, 답변 ${evidence.answers}편을 받아 셌습니다. 링크 주소 안에 우연히 들어간 글자는 빼고 본문에 적힌 dB 수치만 인정했습니다. 인용문은 굵은 글씨 기호와 각주 번호만 지운 원문입니다.</p>
<ul>${Object.values(catalog.questions).map((q) => `<li><a href="${esc(q.url)}">${esc(q.text)}</a></li>`).join('')}</ul>
<p class="src">${sourceLine(status.latestWeek)} · 매주 일요일에 새 측정을 확인합니다.</p></article>`;
  return layout({
    site, status, path: '/how/', og: 'how', title, description, type: 'article', body,
    ogAlt: '거리 감쇠식 L(r) = L(30cm) − 20 log(r ÷ 0.3)과 판정 기준 4단계',
    ld: article(site, '/how/', title, description, status, catalog.questions.office.url),
    scripts: '<script type="module" src="/badge.js"></script>',
  });
}

export function notFound(ctx) {
  return layout({
    site: ctx.site, status: ctx.status, path: '/404.html', og: 'home', robots: '<meta name="robots" content="noindex">\n',
    title: `페이지를 찾을 수 없습니다 | ${NAME}`, description: '주소가 바뀌었거나 없는 페이지입니다. 첫 화면에서 키보드를 다시 골라 보세요.',
    ogAlt: NAME, scripts: '<script type="module" src="/badge.js"></script>',
    body: '<article class="page"><h1>페이지를 찾을 수 없습니다</h1><p>주소가 바뀌었거나 없는 페이지입니다.</p><p><a class="primary as-link" href="/">타건기로 가기</a></p></article>',
  });
}

const article = (site, path, headline, description, status, basedOn) => ({
  '@context': 'https://schema.org', '@type': 'Article', headline, description, inLanguage: 'ko', url: site + path,
  dateModified: status.checkedAt, isBasedOn: basedOn, publisher: { '@type': 'Organization', name: NAME },
});

// OG 이미지(1200×630) 26장의 내용
export function ogCards({ catalog, questions, evidence, snapshot }) {
  const seat = (item, sw, room = DEFAULT_ROOM) => judge(dbOf(sw), room);
  const { item, sw } = pick(catalog);
  return [
    { file: 'home', kicker: NAME, title: H1, line: `${item.name} ${sw.name} · 옆자리 ${fmtDb(seat(item, sw).seats[1].db)}`, db: dbOf(sw) },
    ...questions.map((q) => ({ file: `q-${q.slug}`, kicker: `${snapshot.latestWeek} 주 AI 답변`, title: q.text, line: `10주 답변 ${evidence.perQuestion[q.key]}편에서 뽑은 키보드 소음 판정`, db: 58 })),
    ...catalog.items.map((i) => ({ file: `p-${i.id}`, kicker: `${i.switches[0].name} · 45dB 사무실`, title: i.name, line: seat(i, i.switches[0]).headline, db: dbOf(i.switches[0]) })),
    { file: 'how', kicker: '계산법과 출처', title: '옆자리 소음은 이렇게 계산합니다', line: '1.2m에서 12.0dB, 2.5m에서 18.4dB 감소', db: 50 },
  ];
}

export const sitemap = (site, paths, lastmod) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `<url><loc>${site}${p}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;