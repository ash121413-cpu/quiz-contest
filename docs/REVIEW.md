# 보안 검토 기록

- 검토 시각: 2026-12-14 오후 4:13 무렵 (한국 시각)
- 검토자: security-reviewer 서브에이전트 (클로드 코드)
- 범위: `src/` 전체, `db/schema.sql`, `db/seed_grading_profiles.sql`, `db/migrations/001_init.sql`
- 이 파일은 두 부분으로 되어 있다.
  - 1부: 서브에이전트가 돌려준 보고서 원문(고치지 않음)
  - 2부: 그 지적을 메인 세션이 직접 확인한 결과
- 주의: 서브에이전트는 `db/schema.sql`을 실제 DB 내보내기로 덮어쓰기 **전**의 파일을 읽었다. 그래서 보고서 안의 `db/schema.sql` 줄 번호는 옛 파일 기준이다.

---

## 1부. security-reviewer 서브에이전트 보고서 원문

## 보안 검토 결과 (읽기 전용, 파일은 하나도 고치지 않았음)

**범위:** `src/` 전체, `db/schema.sql`, `db/seed_grading_profiles.sql`, `db/migrations/001_init.sql`

**결론:** 높음 등급 문제는 찾지 못했습니다. 중간 등급이 2건(승인 규칙을 피해 가는 길 1건, `db/` 파일과 실제 DB의 차이 1건)이고, 나머지는 낮음입니다.

**실제로 실행한 것은 세 가지뿐입니다.**
- `node --experimental-strip-types --test tests/unit/*.test.ts` → 8개 통과
- node로 `new Date()`의 날짜 해석 경계값 확인
- grep으로 `process.env`를 읽는 곳 확인

그 밖의 내용은 모두 코드를 읽고 내린 판단입니다. 배포된 앱이나 실제 DB에 요청을 보내 보지는 않았습니다. `node_modules`와 `.next`가 없어 빌드도 돌리지 않았고, RSC 응답도 직접 열어 보지 않았습니다. 이 폴더는 git 저장소가 아닙니다.

---

### 지적 사항

**1. [중간] 승인한 뒤 자료를 바꾸면, 근거 문장이 자료에 없는 문항이 승인된 채로 남음 (공고 2.5-3, 2.4)**
- 위치: `src/app/contests/[id]/actions.ts:49-57`(`saveSource`), `:60-65`(`aiDraft`)
- 문제: 두 함수 모두 `qz_contests.source_text`를 덮어쓰기만 합니다. 이미 승인한 문항을 다시 검사하지도, 승인을 풀지도 않습니다.
  - 승인 조건 검사(`approveQuestion` :148)는 승인하는 순간에만 돕니다.
  - 그래서 자료를 나중에 바꾸면 "근거 문장이 자료에 없는 승인 문항"이 생깁니다.
  - 이 문항은 그대로 응시에 쓰입니다(`startAttempt` :201-205는 `approved=true`만 봄).
- 재현 방법(화면만으로 가능, 확인하지 않음):
  1. 출제자1로 시작 전 대회를 엽니다.
  2. 자료를 "가는 고양이다."로 저장합니다.
  3. 근거 "가는 고양이다."인 문항을 저장하고 승인합니다.
  4. 자료를 "전혀 다른 글"로 바꿔 저장합니다.
  5. 문항 목록에 그 문항이 여전히 "승인됨"으로 남아 있는지 봅니다.
  - DB에서 확인하려면: `select q.id from qz_questions q join qz_contests c on c.id=q.contest_id where q.approved and position(btrim(q.evidence) in c.source_text)=0;`

**2. [중간 → 낮음] 초안 고치기와 승인 사이의 경쟁 상태(TOCTOU)**
- 위치: `src/app/contests/[id]/actions.ts:132-137`
- 코드:
  ```ts
  const q = await loadOwnQuestion(contestId, questionId);
  if (q.approved) back(...);
  ...
  await adminDb().from('qz_questions').update(f).eq('id', questionId);   // approved=false 조건 없음
  ```
- 문제: `approveQuestion`(:150-154)은 `.eq('approved', false)`로 조건부 갱신을 하는데, `updateQuestion`의 실제 UPDATE에는 그 조건이 없습니다. DB 트리거도 "승인된 문항의 내용 변경"은 막지 않습니다.
- 시나리오: 출제자가 두 요청을 동시에 보냅니다.
  - 요청 A: `updateQuestion`. 근거를 자료에 없는 문장으로 바꿈
  - 요청 B: `approveQuestion`. 현재 내용은 유효함
  - A가 `approved=false`를 읽은 뒤에 B의 승인이 먼저 커밋되면, 승인된 문항 내용이 무효한 값으로 덮어써집니다.
- 공격할 수 있는 사람이 그 대회의 출제자 본인뿐이라 실제 위험은 낮습니다. 다만 공고 3.1.1 허점 점검에서는 지적될 수 있습니다.
- 확인하지 않음(동시 요청을 보내 보지 않았음).

**3. [중간] `db/` 파일이 실제 DB와 다르고, `schema.sql`이 스스로 "임시본"이라고 적혀 있음 (공고 2.7.2)**
- 위치: `db/schema.sql:1-2`
  ```sql
  -- 임시본: db/migrations/001_init.sql과 같음. 마감 전에 Supabase MCP로 실제 DB에서 내보낸 정의로 바꿀 예정.
  ```
- `diff`로 확인한 사실: `schema.sql`은 `001_init.sql`에 머리말 세 줄만 더한 파일입니다.
- 실제 DB와의 차이:
  - 실제 DB에 적용된 `revoke_guard_execute` 마이그레이션(`qz_guard_*` 5개 함수의 EXECUTE 회수)이 `db/migrations/`에도 `schema.sql`에도 없습니다.
  - 그래서 저장소만으로 DB를 다시 만들면 회수하지 않은 상태가 됩니다.
- 공고 2.7.2는 마감 판 `db/schema.sql`을 "현재 테이블, 제약, 정책"을 내보낸 것으로 요구합니다. 보고서 채점에서 문제가 될 수 있습니다.
- 확인 방법: `ls db/migrations` 결과가 `001_init.sql` 하나뿐입니다(실행해서 확인함).

**4. [낮음] 트리거 함수 5개에 `search_path`가 고정되어 있지 않음**
- 위치: `db/schema.sql:89, 102, 118, 138, 158` (`create or replace function public.qz_guard_* ... language plpgsql as $$`, `set search_path` 없음)
- SECURITY INVOKER이고 테이블을 `public.`으로 적어 두어서, 실제로 악용할 길은 찾지 못했습니다.
- 다만 Supabase Security Advisor가 `function_search_path_mutable` 경고를 냅니다.
- 확인 방법: Supabase MCP `get_advisors(type='security')`. 이것은 실행해 보지 않았습니다.

**5. [낮음] SECURITY DEFINER 함수의 `search_path`가 `public`임**
- 위치: `db/schema.sql:182, 223` (`security definer set search_path = public`)
- 고정은 되어 있어 대체로 안전합니다. 테이블도 모두 `public.`으로 적었습니다.
- 다만 Supabase는 `public` 스키마에 `anon`/`authenticated` 권한을 넓게 주는 것이 기본이라, 더 안전하게 하려면 `set search_path = ''` 또는 `pg_catalog, public`을 권합니다.
- 지금은 브라우저 역할이 SQL을 직접 실행할 수 없어서 악용 경로는 없다고 봅니다(추측).

**6. [낮음] DB 쪽에는 응시 시작 규칙을 막는 장치가 없고, 앱 코드에만 의존함 (공고 2.4 "서버나 DB가 막아야 함")**
- 위치: `db/schema.sql:47-59` (`qz_attempts`)
- `qz_attempts`에 INSERT를 거르는 트리거가 없습니다. 다음 규칙은 `startAttempt`(:185-209)만 확인합니다.
  - 출제자 본인은 응시 불가
  - 대회 기간 중에만 응시 시작
  - 승인 문항 5~20개일 때만 응시 시작
- 서버가 검사하고 있으므로 공고 요건은 충족한다고 봅니다. 단, 문항과 대회 변경에는 DB 트리거가 한 번 더 막는데 응시에는 그런 이중 방어가 없어 일관성이 떨어집니다.

**7. [낮음] `?r=` 쿼리 값이 그대로 `data-testid="result"`에 표시됨 (결과 문구 위조)**
- 위치: `src/app/page.tsx:22-26`, `src/app/contests/[id]/page.tsx:134-138`, `src/app/login/page.tsx:13-17`, `src/app/onboarding/page.tsx:15-19`, `src/app/contests/new/page.tsx:15-19`
- React가 이스케이프하므로 XSS는 아닙니다.
- 다만 누구나 `/contests/<id>?r=제출: 답안을 냈습니다. 점수 10점` 같은 링크로 가짜 "막힘/제출" 문구를 띄울 수 있습니다.
- 재현 방법: 브라우저에서 `/?r=막힘:%20아무거나`를 열면 결과 칸에 그대로 보입니다(코드상 자명하지만 실행하지 않음).

**8. [낮음] `x-forwarded-host` 헤더를 믿고 돌아올 주소를 만듦**
- 위치:
  - `src/lib/origin.ts:7-9`
  - `src/app/auth/callback/route.ts:8-9`
    ```ts
    const origin = forwardedHost ? `https://${forwardedHost}` : url.origin;
    ```
- Vercel이 이 헤더를 덮어쓰는지, Supabase의 Redirect URL 허용 목록으로 `redirectTo`가 걸러지는지는 확인하지 않았습니다(추측: 실제 위험은 낮음).
- 콜백 경로 자체는 `next` 매개변수가 없어서, 일반적인 오픈 리다이렉트(로그인 뒤 임의 주소로 보내기)는 없습니다.

**9. [낮음] 시각 입력의 경계값 처리**
- 위치: `src/lib/time.ts:7, 17-18`
- 정규식이 월, 일, 시의 범위를 보지 않습니다. JS `Date`가 넘치는 값을 다음 날짜로 넘겨 버립니다.
- 실행해서 확인한 결과:
  - `2026-02-31T10:00:00+09:00` → `2026-03-03T01:00:00Z`
  - `T24:00` → 다음 날 00:00
- 보안 문제는 아닙니다. 다만 잘못된 입력이 "막힘" 대신 다른 날짜로 저장됩니다.
- `+09:00` 해석 자체는 맞게 되어 있습니다.

**10. [낮음] AI 응답 검증이 느슨함**
- 위치: `src/lib/ai.ts:69-71`
- `correct >= 1 && correct <= 4`만 보고 정수인지는 보지 않습니다. `2.5`가 오면 int 열에 INSERT가 실패하고 초안 전체가 "실패"가 됩니다.
- `body`, `choices`의 길이 제한도 없습니다.
- 승인 검사가 뒤에서 막아 주므로 보안 영향은 작습니다. AI 호출 횟수에 제한이 없어서, 출제자가 비용을 많이 쓸 수는 있습니다.

**11. [낮음] 근거 문장 검사가 부분 문자열 포함 여부뿐임**
- 위치: `src/lib/rules.ts:28`
  ```ts
  else if (!(sourceText ?? '').includes(ev))
  ```
- 근거를 `다.`나 한 글자로 넣어도, 자료에 그 글자가 있으면 통과합니다.
- 공고의 "그대로 따온 근거 문장"이라는 취지보다 약합니다.

**12. [낮음] 대회 개최를 두 번 요청하면 대회가 둘 생김**
- 위치: `src/app/actions.ts:78-88`
- `SubmitButton`이 화면에서만 중복 클릭을 막습니다. 같은 POST를 두 번 보내면 대회가 2개 만들어집니다.
- 공고에서 금지한 동작은 아니라서 낮음입니다.

**13. [정보] `src/lib/supabase/server.ts`에 `import 'server-only'`가 없음**
- 이 파일은 publishable 키만 읽고 `next/headers`를 쓰므로 비밀 값이 새지는 않습니다.
- CLAUDE.md 규칙 1의 대상(비밀 값을 읽는 모듈)도 아닙니다. 일관성을 위해 붙이는 것을 권합니다.

---

### 문제 없음으로 판단한 주요 항목 (코드 읽기 기준, 별도 표시가 없으면 실행으로 확인하지 않음)

**비밀 값**
- `SUPABASE_SECRET_KEY`는 `src/lib/supabase/admin.ts`, `OPENROUTER_API_KEY`는 `src/lib/ai.ts`에서만 읽습니다. 두 파일 모두 `import 'server-only'`가 있습니다(grep으로 확인).
- `NEXT_PUBLIC_`이 붙은 값은 URL, publishable 키, 커밋 SHA뿐입니다.
- `.gitignore`가 `.env.*`를 제외하고, `.env.example`에는 값이 비어 있습니다.

**서버 액션의 확인 순서**
- 출제자용 액션 7개(`saveSource`, `aiDraft`, `saveQuestion`, `updateQuestion`, `approveQuestion`, `unapproveQuestion`, `deleteQuestion`)는 모두 `requireOwnerBeforeStart`로 로그인 → 역할 → 소유자 → 시작 전 순서를 확인합니다.
- 문항 ID는 `.eq('contest_id', contestId)`로 대회 소속을 확인하므로, 남의 문항을 ID로 건드리는 IDOR가 막혀 있습니다.
- `startAttempt`: 로그인 → 대회 존재 → player 역할 → 본인 대회 아님 → 서버 시각 기준 기간 → 기존 응시 → 승인 문항 5~20개 순서로 확인합니다.
- `createContest`: setter 확인, 서버 시각으로 "지금 이후"와 6분~24시간을 확인합니다. 길이는 DB CHECK도 같이 막습니다.
- `chooseRole`: 프로필이 이미 있으면 막고, PK와 `qz_guard_profile` 트리거가 역할 변경을 막습니다.
- 도우미 함수(`back`, `requireOwnerBeforeStart` 등)는 export하지 않아서, 서버 액션 엔드포인트로 노출되지 않습니다.

**대회 시작 뒤 변경 금지 (이중 방어)**
- `qz_guard_contest`와 `qz_guard_question`이 DB의 `now()` 기준으로 시작 뒤의 대회 수정, 문항 추가·수정·삭제·승인을 막습니다.

**중복 요청**
- 응시 시작: `unique (contest_id, player_id)` 제약 때문에 동시에 두 번 보내도 응시는 하나만 생깁니다.
- 제출: `qz_submit_attempt`가 `for update`로 잠그고 `submitted_at`를 확인하며, `qz_guard_attempt`와 `qz_guard_response`가 제출 뒤 변경을 막습니다. 동시에 두 번 보내도 한 번만 제출됩니다.

**제출과 지각 판정**
- 지각 여부와 걸린 시간은 DB의 `now()`와 `started_at`으로 계산하고, 클라이언트 시각은 쓰지 않습니다.
- 답안 키는 그 응시의 `question_order`에 있는 것만, 값은 1~4만 저장합니다.
- `p_player_id = me.userId`로 본인 응시인지 확인합니다. `qz_add_leave`도 같습니다.

**브라우저로 가는 데이터**
- 응시 화면(`attempt/page.tsx`)은 `correct_choice`를 읽지도 않습니다. `AttemptClient`로 넘기는 props는 id, body, 섞은 선택지, 마감 시각, 이탈 횟수뿐입니다.
- 대회 화면:
  - 정답은 출제자 본인에게만, 응시자에게는 공개 시각 뒤 본인 답안에만 보입니다.
  - 순위표에는 이름, 점수, 걸린 시간만 있고, 지각 제출과 미제출은 빠집니다.
  - 이메일은 어디서도 조회하지 않습니다.
  - 다른 사람의 답안(`qz_responses`)은 내 `attempt_id`로만 조회합니다.
- 클라이언트 컴포넌트는 `SubmitButton`과 `AttemptClient` 두 개뿐입니다(grep으로 확인).

**인증과 접근 제한**
- `getMe`는 `auth.getUser()`로 서버에서 JWT를 검증합니다.
- `db/schema.sql`에서 `qz_` 테이블 5개 모두 RLS를 켜고, 정책은 0개이며, `anon`/`authenticated` 테이블 권한을 `revoke`합니다.
- SECURITY DEFINER 함수 2개는 실행 권한을 `public`, `anon`, `authenticated`에서 회수하고 `service_role`에만 줍니다.

**기타**
- 시각 표시와 대회 상태 판정은 서버 시각과 `Asia/Seoul` 형식을 씁니다.
- `dangerouslySetInnerHTML`, `eval`, `innerHTML`은 쓰지 않습니다(grep으로 확인).

**관련 파일 (모두 `/Users/anseohyun/Documents/quiz-contest-main/` 아래)**
- `src/app/contests/[id]/actions.ts`
- `src/app/actions.ts`
- `src/app/contests/[id]/page.tsx`
- `src/app/contests/[id]/attempt/page.tsx`
- `src/app/contests/[id]/attempt/AttemptClient.tsx`
- `src/lib/time.ts`
- `src/lib/rules.ts`
- `src/lib/ai.ts`
- `src/lib/origin.ts`
- `src/app/auth/callback/route.ts`
- `src/lib/supabase/server.ts`
- `db/schema.sql`
- `db/migrations/001_init.sql`

---

## 2부. 메인 세션이 직접 확인한 결과

서브에이전트 지적 13건 중 11건은 직접 실행하거나 코드를 읽어 맞다고 확인했다. 나머지 2건(2번 동시 요청, 5번 악용 경로)은 확인하지 않았다. 코드와 DB는 아무것도 고치지 않았다.

| # | 등급 | 지적 | 제 확인 |
|---|---|---|---|
| 1 | 중간 | 승인한 뒤 자료를 바꾸면, 근거 문장이 자료에 없는 문항이 승인된 채로 남음. 위치: `src/app/contests/[id]/actions.ts:49-57`, `:60-65` | **코드상 맞음.** 실제 데이터는 아직 문제없음. 아래 ① 참고 |
| 2 | 중간→낮음 | `updateQuestion`과 `approveQuestion`이 동시에 오면 경쟁 상태가 생김. 위치: `:132-137` | **코드상 맞음.** 동시 요청은 보내지 않음. 아래 ② 참고 |
| 3 | 중간 | `db/schema.sql`이 "임시본"이고, 실제 DB의 `revoke_guard_execute`가 빠져 있음 | **반은 이미 해결.** 아래 ③ 참고 |
| 4 | 낮음 | 트리거 함수 5개에 `search_path`가 고정되어 있지 않음 | **맞음.** 아래 ④ 참고 |
| 5 | 낮음 | SECURITY DEFINER 함수의 `search_path`가 `public` | Advisor 경고에 없음. 악용 경로는 확인하지 않음 |
| 6 | 낮음 | 응시 시작(INSERT)을 막는 DB 트리거가 없음 | **맞음.** 아래 ⑥ 참고 |
| 7 | 낮음 | `?r=` 값이 그대로 결과 칸에 표시됨 | **맞음.** 배포 앱에서 재현함. 아래 ⑦ 참고 |
| 8 | 낮음 | `x-forwarded-host`를 믿고 돌아올 주소를 만듦 | **배포 앱에서는 악용 안 됨.** 아래 ⑧ 참고 |
| 9 | 낮음 | 날짜 범위를 넘는 값이 다른 날짜로 넘어감 | **맞음.** 아래 ⑨ 참고 |
| 10 | 낮음 | AI 응답의 정답 번호가 정수인지 검사하지 않음 | **코드상 맞음.** 아래 ⑩ 참고 |
| 11 | 낮음 | 근거 검사가 부분 문자열 포함 여부뿐임 | **코드상 맞음.** `src/lib/rules.ts:28`의 `!(sourceText ?? '').includes(ev)` |
| 12 | 낮음 | 대회 개최를 두 번 요청하면 대회가 둘 생김 | **코드상 맞음.** `src/app/actions.ts:78-88`의 insert에 중복을 막는 장치가 없음. 실제로 두 번 보내 보지는 않음 |
| 13 | 정보 | `src/lib/supabase/server.ts`에 `import 'server-only'`가 없음 | **맞음.** grep 결과 origin.ts, auth.ts, admin.ts, ai.ts 4곳에만 있음. 이 파일은 publishable 키만 읽음 |

**① 1번 확인.** `saveSource`(:52-55)와 `aiDraft`(:65)는 `source_text`만 갱신하고 문항의 승인 상태는 건드리지 않습니다. 실제 DB에서 지금 그런 문항이 있는지 조회했습니다.
```sql
select q.id, c.title, q.approved, left(q.evidence, 40) from qz_questions q join qz_contests c on c.id = q.contest_id
where q.approved and position(btrim(q.evidence) in c.source_text) = 0;
```
결과는 `[]`(0행)입니다. 허점은 있지만 아직 그런 데이터는 생기지 않았습니다.

**② 2번 확인.** `updateQuestion`의 갱신은 :137 `update(f).eq('id', questionId)`이고, `approveQuestion`의 :154 `.eq('approved', false)` 같은 조건이 없습니다.

**③ 3번 확인.** 서브에이전트는 제가 덮어쓰기 전의 `schema.sql`을 읽었습니다. 그래서 4·5번에 적힌 줄 번호(89, 102, 182 등)도 옛 파일 기준입니다.
- 이제 `schema.sql`에는 회수 상태가 반영되어 있습니다(작업 2).
- 하지만 `db/migrations/`에는 여전히 `001_init.sql` 하나뿐이고 `revoke_guard_execute` 파일이 없습니다.

**④ 4번 확인.** `get_advisors(security)`를 실행한 결과에 `function_search_path_mutable` WARN 5건이 있습니다. 대상은 `qz_guard_attempt`, `qz_guard_contest`, `qz_guard_profile`, `qz_guard_question`, `qz_guard_response`입니다.

**⑥ 6번 확인.** 실제 DB의 트리거는 `qz_guard_attempt BEFORE UPDATE ON qz_attempts` 하나뿐이고 INSERT 트리거는 없습니다. 서버 쪽 검사는 `actions.ts:185-209`에 있습니다.

**⑦ 7번 확인.** 배포 앱에 요청을 보냈습니다.
```
$ curl -s "$U/?r=제출: 점수 99점" | grep -o 'data-testid="result"[^<]*'
data-testid="result">제출: 점수 99점
```
누구나 링크만으로 결과 칸에 가짜 "제출" 문구를 띄울 수 있습니다.

**⑧ 8번 확인.** 배포 앱에 `x-forwarded-host: evil.example` 헤더를 넣어 보냈습니다.
```
$ curl -D - -H "x-forwarded-host: evil.example" $U/auth/callback
HTTP/2 307
location: https://quiz-contest-three.vercel.app/login?r=...
```
헤더 없이 보냈을 때와 같은 주소로 돌아옵니다. Vercel이 이 헤더를 덮어쓰는 것으로 보입니다. 코드 자체(`src/lib/origin.ts:7`, `src/app/auth/callback/route.ts:8-9`)는 헤더를 그대로 믿는 구조입니다. 로컬이나 다른 호스팅에서는 확인하지 않았습니다.

**⑨ 9번 확인.** node로 실행했습니다.
```
2026-02-31T10:00:00+09:00 -> 2026-03-03T01:00:00.000Z
2026-12-15T24:00:00+09:00 -> 2026-12-15T15:00:00.000Z
2026-13-01T10:00:00+09:00 -> Invalid Date
```
13월은 거부되지만, 31일이 없는 달과 24시는 다음 날짜로 넘어갑니다. 정규식은 `src/lib/time.ts:7`에 있습니다.

**⑩ 10번 확인.** `src/lib/ai.ts:71`은 `!(correct >= 1 && correct <= 4)`만 검사합니다. 손으로 넣는 문항은 `actions.ts:97`에서 `Number.isInteger`로 검사하는데, AI 경로에는 그 검사가 없습니다. 실제 AI 호출은 하지 않았습니다.

**서브에이전트가 지적하지 않았는데 Advisor에서 나온 것**
- `auth_leaked_password_protection` WARN: 유출된 비밀번호 차단 기능이 꺼져 있습니다.
- 같은 프로젝트에 `tf_` 테이블 8개가 있습니다. 다른 앱의 테이블로 보이며, 이번 검토 범위 밖입니다.
