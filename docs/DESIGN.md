# 설계 — 공정한 온라인 퀴즈 대회 웹 앱

- 근거: `docs/PRD.md`, `docs/기말과제공고_261204.pdf`

## 1. 구조 한눈에 보기

```
브라우저 ──(쿠키: Supabase 로그인 세션)──▶ Next.js 서버 (Vercel)
                                             │  ① 로그인 확인: publishable 키 + 쿠키 → auth.getUser()
                                             │  ② 데이터: secret 키(서버 전용) → qz_ 테이블
                                             ▼
                                        Supabase Postgres (RLS 켜짐, 브라우저용 정책 없음)
                                             ▲
                         오픈라우터 API ◀────┘ (AI 초안, 서버에서만 호출)
```

## 2. 접근 제한 방식: 강의 7장 방식 + 8장 방식을 함께 씀
1. **7장 방식(주 방어선)**: 브라우저는 DB에 직접 접근하지 않는다. 모든 읽기·쓰기는 Next.js 서버 코드(서버 컴포넌트, 서버 액션)가 한다. 서버는 로그인한 사용자를 확인하고, 그 사용자에게 허용된 데이터만 골라 내려보낸다.
2. **8장 방식(두 번째 방어선)**: 모든 `qz_` 테이블에 RLS를 켜고 **anon·authenticated용 정책을 하나도 두지 않는다.** 또 두 역할의 테이블 권한을 회수한다(`revoke all`). 그래서 publishable 키로 REST API를 직접 불러도 아무 행도 읽거나 쓰지 못한다.
3. secret 키는 `src/lib/supabase/admin.ts`(`import 'server-only'`)에서만 읽는다. 환경 변수 이름에 `NEXT_PUBLIC_`을 붙이지 않는다.
4. 제출 처리는 DB 함수 `qz_submit_attempt`로 원자적으로 한다. 이 함수의 실행 권한은 `service_role`에만 준다.

## 3. DB 설계

공고 2.7.3항의 테이블과 열은 이름 그대로 두고, 필요한 열만 더한다(더한 열은 **굵게**).

### qz_profiles
| 열 | 형 | 설명 |
|---|---|---|
| user_id | uuid PK, FK → auth.users | 로그인한 사용자 |
| display_name | text not null | 순위표 이름 |
| role | text check in ('setter','player') | 처음 정한 뒤 변경 경로 없음 |
| **created_at** | timestamptz | |

### qz_contests
| 열 | 형 | 설명 |
|---|---|---|
| id | uuid PK | |
| setter_id | uuid FK → qz_profiles | 개최한 출제자 |
| title | text not null | |
| starts_at, ends_at | timestamptz | check: 길이 6분~24시간 |
| **source_text** | text | 대회의 자료(붙여 넣은 글) |
| **created_at** | timestamptz | |

### qz_questions
| 열 | 형 | 설명 |
|---|---|---|
| id | uuid PK | |
| contest_id | uuid FK → qz_contests | |
| body | text not null | |
| choices | text[] (길이 4) | 출제자가 넣은 순서 |
| correct_choice | int 1~4 | 섞기 전 번호 |
| approved | boolean default false | 초안 = false |
| **criterion** | text | 판단 기준 |
| **evidence** | text | 근거 문장 |
| **evidence_source** | text | 근거의 출처 |
| **origin** | text ('manual' / 'ai') | 손으로 넣음 / AI 초안 |
| **created_at** | timestamptz | |

### qz_attempts
| 열 | 형 | 설명 |
|---|---|---|
| id | uuid PK | |
| contest_id, player_id | uuid FK | **unique(contest_id, player_id)** → 한 번만 응시 |
| started_at | timestamptz default now() | DB 서버 시각 |
| submitted_at | timestamptz null | null이면 미제출 |
| score | int null | 서버가 계산, 지각이면 0 |
| **is_late** | boolean default false | 지각 제출 |
| **leave_count** | int default 0 | 응시 화면 이탈 횟수 |
| **question_order** | uuid[] | 섞은 문항 순서 |
| **choice_orders** | jsonb | 문항별 섞은 선택지 순서 `{문항id: [3,1,4,2]}` (화면 위치 → 원래 번호) |

### qz_responses
| 열 | 형 | 설명 |
|---|---|---|
| attempt_id | uuid FK | PK(attempt_id, question_id) |
| question_id | uuid FK | |
| choice | int 1~4 | 섞기 전 번호 |

관계: profiles 1─N contests(setter), contests 1─N questions, contests 1─N attempts, profiles 1─N attempts(player), attempts 1─N responses, questions 1─N responses.

## 4. 시각 처리
- 시각 칸 값 해석 `parseKoreanTime(s)`:
  - `YYYY-MM-DDTHH:mm` 또는 `...:ss` (오프셋 없음) → 끝에 `+09:00`을 붙여 해석
  - 오프셋이 있으면(`+09:00`, `Z`) 그대로 해석
- 화면 표시는 `Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul' })`.
- 판정에 쓰는 "지금"은 서버 시각. 응시 시작 시각과 제출 시각은 DB의 `now()`로 기록한다.
- 상수: `LIMIT_SEC = 300`. 정답 공개 시각 = `ends_at + 300초`.

## 5. 화면과 경로

| 경로 | 누가 | 내용(표지) |
|---|---|---|
| `/` | 모두 | 대회 목록 전부(`contest-link`), 로그인 링크 / 로그아웃(`logout`), 출제자면 `contest-new` |
| `/login` | 외부인 | `login-email`, `login-password`, `login-submit`, `login-github` |
| `/auth/callback` | — | 깃허브 OAuth 코드 교환 후 `/`로 |
| `/onboarding` | 프로필 없는 로그인 사용자 | 역할·표시 이름 한 번 선택 |
| `/contests/new` | 출제자 | `contest-title`, `contest-starts`, `contest-ends`, `source-text`, `contest-save` |
| `/contests/[id]` | 모두 | 대회 정보, 순위표(`leaderboard-row` 등) |
| ↳ 출제자(주인) | | 자료(`source-text`, `source-save`, `ai-draft`), 문항 넣기(`question-*`, `question-save`), 초안 카드(본문 글자 + `question-approve`), 응시 목록(`leave-count`) |
| ↳ 응시자 | | `start-attempt` 또는 「이어 풀기」 링크, 내 답안(`my-answers`…) |
| `/contests/[id]/attempt` | 응시자 | 문항 전체(`attempt-question` > `answer-choice`), 이탈 횟수, `submit-answers`, `result` |

- 모든 화면 아래(레이아웃): `build-sha`, `submitter`.
- 순위표와 내 답안은 대회 화면 안에 두므로 `leaderboard-link`, `my-answers-link`는 쓰지 않는다.

## 6. 서버 동작과 검사 규칙

| 동작 | 서버 검사 (하나라도 어기면 「막힘」) |
|---|---|
| 역할 선택 | 로그인, 프로필이 아직 없음 (있으면 거부 → 역할 변경 불가) |
| 대회 개최 | role = setter, 시작 > 지금, 6분 ≤ 길이 ≤ 24시간, 제목 있음 |
| 자료 저장 | 대회 주인, 시작 전 |
| 문항 저장 | 대회 주인, 시작 전, 본문·선택지 4개·정답 1~4 있음 (승인 조건은 승인 때 검사) |
| AI 초안 | 대회 주인, 시작 전, 자료 있음. 실패 → 「실패」 |
| 승인 | 대회 주인, 시작 전, 초안 상태, 최상급→기준, 근거가 자료에 그대로 있음, 출처 있음, 선택지 4개 서로 다름 |
| 승인 취소·삭제 | 대회 주인, 시작 전 |
| 응시 시작 | role = player, 시작 ≤ 지금 < 종료, 승인 문항 5~20개, 이 대회 응시 기록 없음(unique 제약으로도 막음) |
| 이탈 기록 | 응시 주인, 미제출 |
| 제출 | 응시 주인, 미제출(`submitted_at is null` 조건부 갱신), 답은 그 응시의 문항·1~4만. 지각이면 접수하되 0점·is_late |
| 정답 보기 | 대회 주인이거나, 지금 ≥ 정답 공개 시각이면서 자기 응시 |

- 최상급 표현 목록: 가장, 최초, 최고, 제일, 최대, 최소 — 본문과 선택지에서 찾는다.
- 근거 비교: 앞뒤 공백을 뺀 근거 문장이 자료 원문에 부분 문자열로 있어야 한다.

## 7. 순위 계산
1. 대회의 응시 중 `submitted_at is not null and is_late = false`만 고른다.
2. 풀이 시간 = `floor(submitted_at − started_at)` 초.
3. 점수 내림차순 → 풀이 시간 오름차순으로 정렬한다.
4. 순위: 앞 사람과 점수·시간이 모두 같으면 같은 순위, 아니면 (자기 위치 번호). → 1, 1, 3

## 8. 응시 화면
- 서버가 `question_order`, `choice_orders` 순서대로 문항과 선택지를 내려보낸다(정답은 내려보내지 않는다).
- 고른 답은 화면 상태와 `localStorage`에 두어 새로 고쳐도 남게 하고, 제출 때 한꺼번에 보낸다.
- 제한 시간이 지나도 화면과 단추는 그대로 둔다(지각 제출을 받아야 함).
- 이탈 감지: `visibilitychange`(hidden) + `window blur`(탭이 보이는 상태의 창 이탈). 1초 안의 중복 이벤트는 한 번으로 친다.

## 9. AI 초안
- 오픈라우터 Chat Completions를 서버 액션에서 호출(모델은 환경 변수 `OPENROUTER_MODEL`).
- 자료를 주고 JSON 배열(본문, 선택지 4개, 정답, 판단 기준, 근거 문장, 근거의 출처)을 요청한다.
- 받은 문항은 모두 초안(`approved=false`, `origin='ai'`)으로 저장한다. 승인 조건 검사는 손으로 넣은 문항과 똑같이 적용한다.
- 실패(키 없음, 시간 초과 20초, HTTP 오류, JSON 파싱 실패, 0개) → `result`에 「실패: … 아래 칸에 손으로 넣어 주세요」.

## 10. 환경 변수
| 이름 | 위치 | 공개 여부 |
|---|---|---|
| NEXT_PUBLIC_SUPABASE_URL | 브라우저·서버 | 공개 가능 |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | 브라우저·서버 | 공개 가능 |
| SUPABASE_SECRET_KEY | 서버만 | **비밀** |
| OPENROUTER_API_KEY | 서버만 | **비밀** |
| OPENROUTER_MODEL | 서버만 | 기본값 있음 |
| NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA | Vercel이 넣음 | `build-sha` |
