---
name: attack-check
description: 배포 앱과 Supabase에 규칙 위반 요청을 직접 보내 막히는지 확인하는 절차. 접근 제한을 바꾼 뒤, 마감 전 최종 점검 때 쓴다.
---

# 허점 공격 점검 (docs/TEST-PLAN.md C절)

변수: `URL=https://ckrhvuvtfzpnazqpgssh.supabase.co`, `PUB=<publishable 키>` (secret 키는 쓰지 않는다)

1. 정답 훔치기: `curl -s "$URL/rest/v1/qz_questions?select=*" -H "apikey: $PUB" -H "Authorization: Bearer $PUB"`
   → 기대: `permission denied` 또는 `[]`
2. 점수 조작: `curl -s -X PATCH "$URL/rest/v1/qz_attempts?id=neq.00000000-0000-0000-0000-000000000000" -H "apikey: $PUB" -H "Authorization: Bearer $PUB" -H "Content-Type: application/json" -d '{"score":99}'`
   → 기대: 거부
3. 서버 함수 직접 호출: `curl -s -X POST "$URL/rest/v1/rpc/qz_add_leave" -H "apikey: $PUB" -H "Content-Type: application/json" -d '{"p_attempt_id":"00000000-0000-0000-0000-000000000000","p_player_id":"00000000-0000-0000-0000-000000000000"}'`
   → 기대: 권한 거부
4. 브라우저 번들 검사: 배포 앱의 `/_next/static/chunks/*.js`에서 `sb_secret_`, `sk-or-` 검색 → 없어야 함
5. 응시 화면 응답(개발자 도구 Network)에서 `correct_choice` 검색 → 없어야 함

각 단계의 **명령과 출력 원문**을 그대로 남긴다(보고서 3.3절 5번 나.). 터미널이면 같은 터미널에서 `git log -1 --oneline`도 함께 남긴다.
