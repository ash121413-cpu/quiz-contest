---
name: testid-check
description: 화면의 data-testid가 공고 2.6절 목록과 맞는지 점검한다. 화면을 새로 만들거나 고친 뒤에 쓴다.
---

# 표지 점검

1. `grep -rhoE 'data-testid="[^"]+"|data-testid=\{`[^`]+`\}' src | sort | uniq -c`로 코드의 표지를 모은다.
2. 공고 2.6.11항 점검 코드의 `ALL` 목록과 비교한다.
   - 목록에 없는 이름(오타 의심)을 보고한다.
   - 화면 위치 규칙(2.6.1항)을 확인한다: `contest-link`는 첫 화면, `leave-count`는 출제자 응시 목록, `answer-choice`는 `attempt-question` 안, `my-*`는 `my-answers` 안, `rank/name/score/elapsed`는 `leaderboard-row` 안, `build-sha`·`submitter`는 모든 화면 아래.
   - `question-approve`는 승인한 문항에는 없어야 하고, 본문 글자와 같은 카드 안에 있어야 한다.
   - `start-attempt`는 새 응시를 시작하는 단추에만 있어야 한다.
3. 배포 앱에서 화면마다 공고 2.6.11항 코드를 실행하라고 사람에게 안내한다(코드 점검만으로 통과라고 하지 않는다).
