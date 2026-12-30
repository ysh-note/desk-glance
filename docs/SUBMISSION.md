# 제출 문구

## 작품 이름

옆자리 눈치 타건기 — AI가 권한 그 키보드, 사무실 옆자리가 고개를 돌릴까?

## 작품 설명

다들 타자를 멈추자 나만 들켰다: 0명 → 2명 → 0명. 사무실용 키보드 결제 직전, AI가 권한 모델·축이 옆자리(1.2m)·팀장님(2.5m)에게 들릴지 모르는 직장인이 엽니다.

[체험] 「확인했습니다」 버튼이나 PC 키보드를 치면 축 구조별 합성음(Web Audio)이 나고, 거리 감쇠식(L(r)=L(0.3m)−20log₁₀(r/0.3))으로 들리는 사람이 고개를 돌립니다.
· K660 버튼(연출용 모의 상황, 옆자리 시점 연출 음량): 동료들이 치는 55dB에서 청축 54.0dB는 묻혀 0명 → 다들 멈춘 45dB에서 +9.0dB로 2명 → 무소음 적축 32.0dB로 0명
· 배경소음은 35·45·55dB나 마이크(미보정 참고값)

[찾은 사실] GenRank API v2 최근 10주(2026-10-25~12-27) AI 답변 288편
· dB를 적은 AI는 Microsoft Copilot 1곳(7/288). 사무실 72편 중 66편(91.7%) 누락
· 11-15 Naver AI Tab은 ‘앱코 K660’을 사무실용 무소음 적축(해커 K660), 입문용 청축(K660 ARC)으로 추천. AULA F87 Pro는 6개 주 9번 양쪽 동시 추천
· 12-27 Gemini(사무실)는 “일반 적축도 사무실에서는 시끄러울 수 있어”, Naver AI 브리핑(입문)은 “적축이나 저소음축을”
· 반대 증거: GPT-6 Luna는 10주 내내 완전 무소음은 아니라고 적음. 12-13 Claude는 ‘무소음’이 “마케팅 표현인 경우가 많으니”
· 제조사가 고정 dB를 공개하지 않아 구조 9종 참고 대역(36~66dBA)으로 비교하며, 판정표와 PNG에 참고 대역 비교값임을 표시

[다음 할 일] 후보를 저장하면 다음 주 추천 AI의 유지·새로 추천·빠짐·측정 제외를 대조. PNG·공유 링크·옵션 쪽지·.ics 알림.

[디자인] Pretendard 400·700·800, #f4f5f0/#17201b, 좌우 16px, 터치 44px, 직접 그린 SVG. 390×844 버튼 하단 732px, 7개 폭 넘침 0px.

[검색] 정적 26쪽, 고유 메타·OG·JSON-LD, GenRank 직링크
https://desk-glance-nine.vercel.app/q/electronics-peripherals-best-general/
https://desk-glance-nine.vercel.app/p/abko-k660/
원문: https://www.genrank.com/ko-kr/q/electronics-peripherals-best-general

[오류·지연·빈 결과] public/load-state.js의 createLoader: 4초 slow(setTimeout), 10초 AbortController 중단
· FALLBACK: 10초 초과·통신 오류·손상 → 내장 자료 유지+다시 시도
· EMPTY_DATA: 빈 응답 → 내장 자료 유지+다시 시도
· LOAD_FAIL: 내장·서버 모두 실패 → #status-retry로 복구
· EMPTY_SEARCH 빈 검색, NO_MIC 마이크 거부, STALE_WEEK 새 측정 미반영 안내

[실행] npm run build → npm start, npm test(81개 통과), npm run refresh(GENRANK_API_KEY), 주간 자동 PR

## 쓴 도구

- Claude (Sonnet 5.6·Opus 5.6), OpenAI Codex (GPT-6.3-Astra), Google Gemini: 설계·코드·검토·문서
- 데이터·집계: GenRank API v2(/runs, /models, /questions/{slug}/results) + 규칙 기반 집계(lib/acoustics.mjs, lib/evidence.mjs) + 20종 공식·다나와 제품 출처(data/official.json)
- Web Audio API 타건음 합성·마이크, 직접 그린 SVG·Canvas, Pretendard(SIL OFL 1.1)
- 시연 영상: Chrome CDP + MeloTTS KR + 합성 타건음 + FFmpeg
- Node.js 22+, 외부 패키지 없음, GitHub Actions, Vercel
