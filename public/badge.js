// 내 키보드 후보 저장소. 모든 페이지의 헤더 숫자를 채운다.
const KEY = 'desk-glance:saved';

export function readSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    // 제품 번호를 kb로 적던 때 저장한 후보도 그대로 읽는다.
    return Array.isArray(list) ? list.map((x) => x && { ...x, id: x.id ?? x.kb }).filter((x) => x && typeof x.id === 'string' && typeof x.sw === 'string') : [];
  } catch {
    return [];
  }
}

export function writeSaved(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
  showBadge();
}

export function showBadge() {
  const el = document.getElementById('saved-count');
  if (el) el.textContent = String(readSaved().length);
}

showBadge();
