// 정적 생성과 브라우저가 함께 쓰는 화면 조각. 문자열만 돌려준다.
import { LEVELS, MIC_CAVEAT, QUIET_STRUCTURES, STRUCTURES, atDistance, clampRoom, fmtDb, fmtReach, judge, levelOf, quietPicks } from './acoustics.mjs';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const md = (iso) => iso.slice(5);
export const dbOf = (sw) => STRUCTURES[sw.structure].db;
export const sourceLine = (week) => `${week} 주 측정 · 출처: GenRank.com`;
export const ASSUMED = '(분류 추정, 주문 전 확인)';
export const NOT_EXACT = '이 축을 짚어 말한 답변은 없습니다';
export const UNCALIBRATED = '(미보정 참고값)';

// 축마다 실제 상품이 다르면 그 축의 GenRank 페이지로, 아니면 제품 페이지로 잇는다.
export function genrankLink(item, sw) {
  const own = sw?.genrankUrl;
  return `<a href="${esc(own ?? item.genrankUrl)}">GenRank에서 ${esc(own ? `${item.name} ${sw.name}` : item.name)} 보기</a>`;
}
export const genrankLinks = (item) => (item.switches.some((s) => s.genrankUrl)
  ? item.switches.map((s) => genrankLink(item, s)).join(' · ') : genrankLink(item));
export const directLink = (url, name) => `<a class="gr" href="${esc(url)}" aria-label="GenRank에서 ${esc(name)} 보기">GenRank</a>`;

// 원문에 큰따옴표가 있으면 바깥은 낫표로 감싸 겹치지 않게 한다.
export const quoted = (t) => (/[“”"]/.test(t) ? `「${t}」` : `“${t}”`);

export function pick(catalog, kb, swId) {
  const item = catalog.items.find((i) => i.id === kb) ?? catalog.items[0];
  return { item, sw: item.switches.find((s) => s.id === swId) ?? item.switches[0] };
}

export function switchButtons(item, sw) {
  return item.switches.map((s) =>
    `<button type="button" class="opt" data-sw="${esc(s.id)}" aria-pressed="${s.id === sw.id}">${esc(s.name)}</button>`).join('');
}

export function verdictHtml(catalog, item, sw, room, { uncalibrated = false } = {}) {
  const j = judge(dbOf(sw), room);
  const q = item.quotes[sw.id];
  const rows = j.seats.map((s) => `<tr data-seat="${s.id}" data-level="${s.level}">
<th scope="row">${s.label} <small>${s.meters}m</small></th><td class="num">${fmtDb(s.db)}</td>
<td>${s.id === 'me' ? '치는 사람' : `<b class="lv">${LEVELS[s.level].label}</b> <small>${s.over >= 0 ? '+' : '−'}${Math.abs(s.over).toFixed(1)}dB</small>`}</td></tr>`).join('');
  return `<p class="to">수신: 옆자리 동료 · 팀장님</p>
<p class="big" data-level="${j.worst}">${esc(j.headline)}</p>
<dl class="spec"><div><dt>모델</dt><dd>${esc(item.name)}</dd></div>
<div><dt>선택 축</dt><dd>${esc(sw.name)}${sw.basis === 'assumed' ? ` <small>${ASSUMED}</small>` : ''}</dd></div>
<div><dt>배경소음</dt><dd>${room}dB${uncalibrated ? ` <small>${MIC_CAVEAT}</small>` : ''}</dd></div><div><dt>들리는 거리</dt><dd>${fmtReach(j.reach)}</dd></div></dl>
<table class="seats"><caption>자리별 도달 음압</caption><thead><tr><th scope="col">자리</th><th scope="col">도달</th><th scope="col">배경소음 대비</th></tr></thead><tbody>${rows}</tbody></table>
<p class="basis">30cm ${dbOf(sw)}dBA(${esc(STRUCTURES[sw.structure].label)} 참고 대역)에서 거리 감쇠로 계산한 비교값입니다. 제조사 공표값이나 실측값이 아닙니다.</p>
${item.note ? `<p class="note">${esc(item.note)}</p>` : ''}
${q ? quoteHtml(catalog, q) : ''}
<p class="src">${genrankLink(item, sw)} · <a href="${esc(item.url)}">${esc(item.urlLabel)}</a><br>${sourceLine(catalog.week)} · 다음 측정 ${catalog.nextWeek}</p>`;
}

export function quoteHtml(catalog, q) {
  const question = catalog.questions[q.q];
  return `<figure class="quote"><blockquote>${esc(quoted(q.text))}</blockquote><figcaption>${esc(q.model)} · ${q.week} 주 · <a href="${esc(question.url)}">${esc(question.short)} 질문 답변</a>${q.exact === false ? ` · ${NOT_EXACT}` : ''}</figcaption></figure>`;
}

// 고르라고 한 축이 저소음 구조일 때만 저소음 표기를 확인하라고 한다.
// 시끄러운 사무실에서는 청축도 '안 들리는 축'이 될 수 있어 이름으로 가리면 앞뒤가 어긋난다.
function labelCheck(sw) {
  if (!sw || !QUIET_STRUCTURES.has(sw.structure)) return '모델명 끝 글자까지 같은지 본다';
  if (sw.structure === 'scissor') return '상품 설명에 팬터그래프 방식이라고 적혀 있는지 본다';
  if (sw.structure === 'silent_membrane') return `상품 설명에 '저소음' 또는 '무소음' 글자가 있는지 본다`;
  return `옵션에 '저소음' 또는 '무소음' 글자가 있는지 본다`;
}

// 주문 전 옵션 확인 쪽지
export function memoLines(item, sw, room, { uncalibrated = false } = {}) {
  const near = (s) => levelOf(atDistance(dbOf(s), 1.2), room);
  const quiet = item.switches.filter((s) => near(s) === 0).sort((a, b) => dbOf(a) - dbOf(b));
  const loud = item.switches.filter((s) => near(s) > 0);
  const good = quiet.find((s) => s.id === sw.id) ?? quiet[0];
  let head;
  if (loud.length && good) head = `${item.name} 주문 시 ${loud[0].name} X → ${good.name} 확인`;
  else if (good) head = `${item.name} 주문 시 ${good.name} 확인`;
  else head = `${item.name}: ${room}dB 사무실에서 조용한 옵션 없음 → 다른 모델 확인`;
  return [
    head,
    ...(item.switches.length > 1 ? [`상품명과 옵션 칸에 적힌 축 이름이 같은지 본다`] : []),
    labelCheck(good),
    `개봉 후 타건하면 반품이 되는지 판매자에게 묻는다`,
    ...(uncalibrated ? [`사무실 ${room}dB 기준 ${UNCALIBRATED}`] : []),
  ];
}

export function memoHtml(catalog, item, sw, room, { uncalibrated = false } = {}) {
  // 기준 줄은 확인할 항목이 아니므로 화면에서는 체크 목록이 아닌 아래 출처 줄에 붙인다.
  const [head, ...rest] = memoLines(item, sw, room);
  return `<p class="memo-head">${esc(head)}</p><ul class="checks">${rest.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
<p class="src">사무실 ${room}dB 기준${uncalibrated ? ` ${UNCALIBRATED}` : ''} · ${sourceLine(catalog.week)}</p>`;
}

export function quietHtml(catalog, item, room) {
  const picks = quietPicks(catalog.items, room, { exclude: item.id });
  if (!picks.length) return '<p>이 배경소음에서는 옆자리에 안 들리는 추천 제품이 없습니다. 배경소음 값을 다시 확인하세요.</p>';
  return `<ul class="picks">${picks.map((p) => `<li><button type="button" class="pick" data-kb="${esc(p.id)}" data-sw="${esc(p.sw)}"><b>${esc(p.name)}</b><span>${esc(p.swName)} · 옆자리 ${fmtDb(atDistance(p.db, 1.2))}</span><span>사무실 질문 답변 ${p.office}편에서 추천</span></button>${directLink(p.genrankUrl, `${p.name} ${p.swName}`)}</li>`).join('')}</ul>
<p class="src">${sourceLine(catalog.week)}</p>`;
}

export function modelListHtml(items) {
  return items.map((p) => `<li><button type="button" class="pick" data-kb="${esc(p.id)}" data-sw="${esc(p.switches[0].id)}"><b>${esc(p.name)}</b><span>${p.switches.map((s) => esc(s.name)).join(' / ')}</span></button><a href="/p/${esc(p.id)}/">자세히</a>${directLink(p.switches[0].genrankUrl ?? p.genrankUrl, p.switches[0].genrankUrl ? `${p.name} ${p.switches[0].name}` : p.name)}</li>`).join('');
}

// 사무실 질문에서 이 제품을 추천한 AI가 최신 주에 어떻게 달라졌는지 센다.
// 저장한 주가 지났으면 저장할 때 적어 둔 목록과, 아직 같은 주면 바로 앞 주와 견준다.
// 비교할 앞선 자료가 없으면 null. 모델은 id로 견주고 이름은 화면에 쓸 때만 꺼낸다.
export function officeDiff(catalog, item, saved = {}) {
  const now = item.weeklyOffice.at(-1);
  const prev = item.weeklyOffice.at(-2);
  const own = Array.isArray(saved.savedModels) && typeof saved.savedWeek === 'string' && saved.savedWeek < now.week;
  if (!own && !prev) return null;
  const known = catalog.officeWeeks.flatMap((w) => w.models);
  // 이름만 적어 저장한 예전 후보는 같은 이름의 id를 찾아 쓴다.
  const asModel = (m) => (typeof m === 'string' ? known.find((k) => k.name === m) ?? { id: m, name: m } : m);
  const base = own ? { week: saved.savedWeek, models: saved.savedModels.map(asModel).filter((m) => typeof m?.id === 'string' && typeof m.name === 'string') } : prev;
  // 그때 측정한 모델 목록을 모르면 null로 두고, 들어온 모델은 모두 새 추천으로 센다.
  const measuredThen = (own && Array.isArray(saved.savedMeasured) ? saved.savedMeasured : null)
    ?? catalog.officeWeeks.find((w) => w.week === base.week)?.models.map((m) => m.id) ?? null;
  const ids = (list) => new Set(list.map((m) => m.id));
  const [before, after, measured] = [ids(base.models), ids(now.models), ids(catalog.officeWeeks.at(-1).models)];
  const names = (list) => list.map((m) => m.name);
  const added = now.models.filter((m) => !before.has(m.id));
  const joined = (m) => Boolean(measuredThen) && !measuredThen.includes(m.id);
  const left = base.models.filter((m) => !after.has(m.id));
  return {
    from: base.week, to: now.week, lastWeek: base.week === prev?.week,
    kept: names(now.models.filter((m) => before.has(m.id))),
    added: names(added.filter((m) => !joined(m))),
    joined: names(added.filter(joined)),
    dropped: names(left.filter((m) => measured.has(m.id))),
    unmeasured: names(left.filter((m) => !measured.has(m.id))),
  };
}

export function officeDiffText(d) {
  if (!d) return '사무실 추천: 비교할 지난주 자료가 없습니다';
  const span = `${md(d.from)} → ${md(d.to)} 사무실 추천`;
  if (!d.added.length && !d.joined.length && !d.dropped.length && !d.unmeasured.length) {
    if (!d.kept.length) return `${span}: 두 주 모두 추천한 AI 없음`;
    return `${span}: ${d.lastWeek ? '지난주와' : `${md(d.from)} 주와`} 같은 AI가 추천 유지 (${d.kept.join(', ')})`;
  }
  const parts = [['유지', d.kept], ['새로 추천', d.added], ['새로 측정', d.joined],['이번 주 빠짐', d.dropped], ['측정 제외', d.unmeasured]];
  return `${span}: ${parts.filter(([, list]) => list.length).map(([label, list]) => `${label} ${list.join(', ')}`).join(' · ')}`;
}

const officeSource = (catalog) => `<p class="src"><a href="${esc(catalog.questions.office.url)}">GenRank ‘${esc(catalog.questions.office.text)}’</a> · ${sourceLine(catalog.week)}</p>`;

// 저장 후보가 없을 때는 들어온 AI와 빠진 AI가 함께 있는 제품 하나로 대조 방법을 보여 준다.
export function savedEmptyHtml(catalog) {
  const all = catalog.items.map((item) => ({ item, d: officeDiff(catalog, item) })).filter((x) => x.d);
  const example = all.find((x) => x.d.added.length && x.d.dropped.length) ?? all.find((x) => x.d.added.length || x.d.dropped.length) ?? all[0];
  return `<p>저장한 후보가 없습니다. 판정표 아래 ‘내 후보에 저장’을 누르면 여기에 모입니다.</p>
<p class="week">${example ? `예: ${esc(example.item.name)}, ${esc(officeDiffText(example.d))}` : esc(officeDiffText(null))}</p>${officeSource(catalog)}`;
}

export function savedHtml(catalog, list) {
  if (!list.length) return savedEmptyHtml(catalog);
  return `<ul class="models">${list.map((x, i) => {
    const drop = (name) => `<button type="button" class="drop" data-drop="${i}" aria-label="${esc(name)} 후보 지우기">지우기</button>`;
    // 목록에서 빠진 제품을 다른 제품으로 바꿔 견주지 않는다.
    if (!catalog.items.some((p) => p.id === x.id)) return `<li><p class="gone">현재 목록에 없는 제품입니다 (${esc(x.id)})</p>${drop(x.id)}</li>`;
    const { item, sw } = pick(catalog, x.id, x.sw);
    const room = clampRoom(x.room);
    const rough = x.mic || !catalog.rooms.some((r) => r.db === room);
    return`<li><button type="button" class="pick" data-kb="${esc(item.id)}" data-sw="${esc(sw.id)}" data-at="${room}"${x.mic ? ' data-mic' : ''}><b>${esc(item.name)}</b><span>${esc(sw.name)} · ${room}dB${rough ? ` ${UNCALIBRATED}` : ''} · 옆자리 ${fmtDb(atDistance(dbOf(sw), 1.2))}</span></button>${drop(item.name)}<p class="week">${esc(officeDiffText(officeDiff(catalog, item, x)))}</p></li>`;
  }).join('')}</ul>${officeSource(catalog)}`;
}

export function searchItems(items, term) {
  const t = term.toLowerCase().replace(/\s+/g, '');
  if (!t) return items;
  return items.filter((p) => [p.name, p.brand, ...p.switches.map((s) => s.name)].join('').toLowerCase().replace(/\s+/g, '').includes(t));
}
