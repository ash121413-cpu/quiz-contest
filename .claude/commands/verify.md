---
description: 마감 전 점검 — 빌드, 단위 시험, 비밀 값 검사, 표지 점검을 차례로 실행하고 결과 원문을 보여 준다
---

아래를 순서대로 **실제로 실행**하고, 각 명령의 출력 원문을 그대로 보여 줘. 실행하지 않은 단계는 "실행하지 않음"이라고 써.

1. `git log -1 --oneline` 와 `git status --short`
2. `npm test`
3. `npm run build`
4. `git log -p --all | grep -n -E "sb_secret_[A-Za-z0-9]|sk-or-v1-[A-Za-z0-9]|service_role\"?\s*[:=]\s*\"ey" || echo "비밀 값 없음"`
5. testid-check 스킬로 표지 점검
6. 결과 요약: 통과/실패 목록. 실패가 있으면 고치기 전에 지금 상태를 커밋하라고 알려 줘.
