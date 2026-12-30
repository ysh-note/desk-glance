# 제출 문구

## 작품 이름

옆자리 눈치 타건기 — AI가 권한 그 키보드, 사무실 옆자리가 고개를 돌릴까?

## 작품 설명

[누가·언제] 조용한 사무실에서 쓸 키보드 결제 직전, AI가 권한 모델·스위치 중 어느 축이 옆자리(1.2m)·팀장님(2.5m)에게 들릴지 모르는 직장인이 엽니다.

[첫 화면·체험] 시작 버튼이 없습니다. 「확인했습니다」 버튼이나 PC 키보드를 치면 스위치 구조별 합성 타건음(Web Audio)이 울리고 역제곱 거리 감쇠식(L(r)=L(0.3m)−20log₁₀(r/0.3))으로 음파가 퍼집니다. 들리는 크기면 옆자리·팀장님 SVG가 고개를 돌리고 말풍선이 뜹니다. 저소음 축·MK295로 바꾸면 둘 다 모니터만 봅니다. 배경소음은 35·45·55dB 프리셋이나 마이크(미보정 상대 참고값)로 정합니다.

[찾은 사실] GenRank API v2 최근 10주(2026-10-25~12-27), 질문 4개 AI 답변 288편(원문: data/evidence.json)
· dB를 적은 AI는 Microsoft Copilot 1곳뿐(전체 7/288, 사무실 72편 중 66편 누락 91.7%, 12-06 이후 24편은 0편)
· 같은 이름 다른 소리: 11-15 Naver AI Tab은 ‘앱코 K660’을 사무실용 무소음 적축(해커 K660), 입문용 청축(K660 ARC)으로 추천. AULA F87 Pro는 6개 주 9번 양쪽 동시 추천
· 12-27 같은 날 Gemini(사무실)는 “일반 적축도 시끄러울 수 있어”, Naver AI 브리핑(입문)은 “조용한 사무실에 적축이나 저소음축”으로 충돌
· 반대 증거: GPT-6 Luna는 10주 내내 완전 무소음이 아님을 경고, 12-13 Claude는 “‘무소음’은 마케팅 표현” 명시
· 제조사는 고정 dB를 공개하지 않아 구조 9종 참고 대역(36~66dBA) 비교값임을 판정표·PNG마다 밝혔습니다.

[다음 할 일] 판정표 1080×1350 PNG·공유 링크, 주문 전 옵션 쪽지 복사·인쇄, 조용한 대체 교체, 후보 저장, 다음 주 .ics 알림.

[디자인·검색·원문] Pretendard 자체 호스팅, 직접 그린 SVG, :root 토큰(public/style.css·phone.css), 320×568~1280×800 7개 폭 실측 통과(README·docs/device.md). 정적 26쪽(/q/ 4, /p/ 20, /, /how) 고유 메타·OG PNG·JSON-LD·sitemap. 모든 제품·질문 옆 GenRank 직링크(축별 상품 구분)와 2026-12-27 주 표기:
https://www.genrank.com/ko-kr/q/electronics-peripherals-best-general

[오류·지연·빈 결과] public/load-state.js(createLoader·readEmbedded)와 public/messages.js가 처리하며 실패해도 내장 #catalog로 타건됩니다.
· 4초 지연: “새 자료를 받는 데 시간이 걸리고 있습니다. 지금 화면의 키보드는 바로 쳐 볼 수 있습니다.”
· 10초 초과·손상: “키보드 자료를 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.” (+ 다시 시도)
· 빈 검색: “맞는 키보드가 없습니다. ‘저소음’이나 모델 번호만 넣어 다시 찾아보세요.”
· 마이크 거부: “마이크를 쓸 수 없습니다. 위의 35·45·55dB 가운데 사무실과 가까운 값을 골라 주세요.”
· 미반영: “새 측정이 아직 반영되지 않았습니다. 앞선 주의 결과로 판정합니다.”

[실행·갱신] npm run build → npm start, npm test(70개 통과), GENRANK_API_KEY=... npm run refresh, 주간 PR(.github/workflows/weekly-refresh.yml)
API v2: /runs, /models, /questions/{slug}/results · https://desk-glance-nine.vercel.app

## 쓴 도구

- Claude (Sonnet 5.6·Opus 5.6), OpenAI Codex (GPT-6.3-Astra), Google Gemini: 설계·코드·검토·문서
- 데이터·집계: GenRank API v2(/runs, /models, /questions/{slug}/results) + 규칙 기반 집계(lib/acoustics.mjs, lib/evidence.mjs) + 20종 공식·다나와 제품 출처(data/official.json)
- Web Audio API 타건음 합성·마이크, 직접 그린 SVG·Canvas, Pretendard(SIL OFL 1.1)
- 시연 영상: Chrome CDP + MeloTTS KR + 합성 타건음 + FFmpeg
- Node.js 22+, 외부 패키지 없음, GitHub Actions, Vercel
