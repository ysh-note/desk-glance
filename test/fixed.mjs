// 테스트는 두 종류다.
// - 구조 무결성: 어느 주 자료든 지켜야 하는 것. 매주 자동 갱신 때도 검사한다.
// - 고정 스냅샷: README·제출 문구·시연 대본에 적은 수치. 문서를 쓴 아래 주의 자료일 때만 대조한다.
import { readFileSync } from 'node:fs';

export const FIXED_WEEK = '2026-12-27';
const { latestWeek } = JSON.parse(readFileSync(new URL('../data/status.json', import.meta.url), 'utf8'));
export const fixedOnly = { skip: latestWeek !== FIXED_WEEK && `고정 스냅샷(${FIXED_WEEK} 주) 전용, 지금 자료는 ${latestWeek} 주` };
