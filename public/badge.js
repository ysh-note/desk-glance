// 내 키보드 후보 저장소. 모든 페이지의 헤더 숫자를 채운다.
const KEY = 'desk-glance:saved';

export function readSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.kb === 'string' && typeof x.sw === 'string') : [];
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
