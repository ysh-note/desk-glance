// 직접 그린 SVG. 이미지 파일이나 아이콘 글꼴을 쓰지 않는다.
import { SEATS, atDistance, fmtDb } from './acoustics.mjs';

export const PX_PER_M = 104;
export const DESK = { x: 44, y: 112 };
const xOf = (m) => DESK.x + m * PX_PER_M;

function person(id, x, hair, level) {
  return `<g class="person" id="${id}" data-level="${level}" transform="translate(${x} 86)">
<path class="body" d="M-23 40Q-22 20 0 20T23 40Z"/>
<circle class="skin" r="17"/>
<path class="hair" d="${hair}"/>
<g class="face"><path class="brow" d="M-10-5L-3-5M3-5L10-5"/><ellipse class="eye" cx="-6" cy="0" rx="3.6" ry="4"/><ellipse class="eye" cx="6" cy="0" rx="3.6" ry="4"/>
<g class="pupils"><circle cx="-6" cy="0" r="2"/><circle cx="6" cy="0" r="2"/></g><path class="mouth" d="M-4 9Q0 11 4 9"/></g>
<g class="monitor"><rect x="27" y="4" width="8" height="28" rx="1"/><path d="M31 32V38M24 39H38"/></g>
<g class="bubble"><path d="M-50-64H50V-36H7L0-27L-7-36H-50Z"/><text class="say say-1" y="-45">기계식이에요?</text><text class="say say-2" y="-45">잠깐만요…</text></g></g>`;
}

const HAIR_PEER = 'M-17-1C-20-24 20-24 17-1C12-9 4-12-6-11C-11-10-15-6-17-1Z';
const HAIR_LEAD = 'M-17 2C-22-22 20-26 17 0C15-6 13-9 9-10L-9-10C-13-8-15-4-17 2Z';

// 거리 1m = 104단위로 맞춘 사무실 자리 평면도. 파동 반경도 같은 축척이다.
export function floorPlan(db30cm) {
  const keys = [0, 1, 2].map((r) => Array.from({ length: 8 }, (_, c) => `<rect x="${19 + c * 6.3}" y="${107 + r * 4.2}" width="5" height="3" rx=".6"/>`).join('')).join('');
  const label = (s, x) => `<g class="tag" id="tag-${s.id}"><text x="${x}" y="152">${s.label} ${s.meters}m</text><text class="db" x="${x}" y="171">${fmtDb(atDistance(db30cm, s.meters))}</text></g>`;
  return `<svg id="plan" viewBox="0 0 360 182" role="img" aria-labelledby="plan-title" data-worst="0">
<title id="plan-title">내 책상에서 옆자리 1.2m, 팀장님 자리 2.5m까지 타건음이 퍼지는 사무실 자리 평면도</title>
<defs><clipPath id="room-clip"><rect width="360" height="182"/></clipPath></defs>
<path class="floor" d="M0 126H360"/>
<g clip-path="url(#room-clip)"><circle id="reach" cx="${DESK.x}" cy="${DESK.y}" r="0"/><g id="rings"></g></g>
<g class="desk"><path d="M6 126H86M14 126V138M78 126V138"/><path d="M134 126H216M142 126V138M208 126V138"/><path d="M269 126H351M277 126V138M343 126V138"/></g>
<g id="keyboard"><rect class="case" x="16" y="104" width="56" height="16" rx="2"/><g class="caps">${keys}</g></g>
${person('peer', xOf(1.2) - 0.8, HAIR_PEER, 0)}
${person('lead', xOf(2.5), HAIR_LEAD, 0)}
${label(SEATS[0], DESK.x)}${label(SEATS[1], xOf(1.2))}${label(SEATS[2], xOf(2.5))}
</svg>`;
}

const PARTS = {
  silent_membrane: '<path d="M14 40Q30 20 46 40Z"/><path d="M10 40H50"/><path class="pad" d="M22 44H38"/>',
  standard_membrane: '<path d="M14 40Q30 20 46 40Z"/><path d="M10 40H50"/>',
  scissor: '<path d="M14 26L46 40M46 26L14 40"/><path d="M10 42H50"/>',
  plunger_silent: '<path d="M22 24V34H38V24"/><path d="M18 42Q30 28 42 42Z"/><path class="pad" d="M22 46H38"/>',
  silent_linear: '<path d="M16 26H44V46H16Z"/><path d="M30 28L25 31L35 34L25 37L35 40L30 43"/><path class="pad" d="M18 28H24M36 28H42M18 44H24M36 44H42"/>',
  electro_capacitive: '<path d="M16 42Q30 18 44 42Z"/><path d="M30 28L24 32L36 35L22 39L38 42"/>',
  mech_linear: '<path d="M16 26H44V46H16Z"/><path d="M30 28L25 31L35 34L25 37L35 40L30 43"/>',
  mech_tactile: '<path d="M16 26H44V46H16Z"/><path d="M30 28L25 31L35 34L25 37L35 40L30 43"/><path d="M44 32L48 35L44 38"/>',
  mech_clicky: '<path d="M16 26H44V46H16Z"/><path d="M30 28L25 31L35 34L25 37L35 40L30 43"/><path d="M48 28L54 24M49 35H56M48 42L54 46"/>',
};

export function switchIcon(structure) {
  return `<svg class="sw-icon" viewBox="0 0 60 52" aria-hidden="true"><path d="M12 8H48L52 18H8Z"/><path d="M30 18V26"/>${PARTS[structure]}</svg>`;
}

export function weekBars(weekly, weeks, max = 9) {
  const bars = weekly.map((n, i) => `<rect x="${i * 30 + 4}" y="${60 - (n / max) * 42}" width="20" height="${(n / max) * 42}"/><text x="${i * 30 + 14}" y="${55 - (n / max) * 42}">${n}</text>`).join('');
  return `<svg class="bars" viewBox="0 0 304 82" role="img" aria-label="주별 추천 답변 수: ${weeks.map((w, i) => `${w.slice(5)} ${weekly[i]}편`).join(', ')}"><path d="M0 60.5H304"/>${bars}<text x="2" y="78" class="start">${weeks[0].slice(5)}</text><text x="302" y="78" class="end">${weeks.at(-1).slice(5)}</text></svg>`;
}

export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#17201b"/><circle cx="16" cy="16" r="10" fill="#f4f5f0"/><circle cx="9.6" cy="15" r="2" fill="#17201b"/><circle cx="16" cy="15" r="2" fill="#17201b"/></svg>`;
