# 공정한 온라인 퀴즈 대회 웹 앱

데이터과학미니프로젝트 기말 과제 · 제출자 `1954 안서현`

- **앱 주소**: https://quiz-contest-three.vercel.app
- 공고: [`docs/기말과제공고_261204.pdf`](docs/기말과제공고_261204.pdf) (2026-12-04 보완판)

## 쓰는 법

**출제자**
1. 로그인(깃허브 또는 이메일) → 처음이면 역할 「출제자」 선택 → 첫 화면 「+ 대회 개최」에서 이름·시작·종료 시각(한국 시각)을 넣고 저장
2. 대회 화면의 「대회의 자료」에 글을 붙여 넣고 저장 → 「AI로 문항 초안 만들기」 또는 「문항 넣기」로 초안 등록
3. 초안을 확인·고친 뒤 「승인」(5~20개). 대회가 시작되면 문항을 바꿀 수 없음. 대회 화면 아래 「응시 목록」에서 응시자별 화면 이탈 횟수 확인

**응시자**
1. 로그인 → 처음이면 역할 「응시자」 선택 → 첫 화면 대회 목록에서 진행 중인 대회를 고름
2. 「응시 시작」 → 5분 안에 문항 전체를 풀고 「답안 제출」(한 번만, 고칠 수 없음). 새로 고침해도 같은 응시를 이어 품
3. 대회 화면에서 내 점수 확인. 정답 공개 시각(종료 + 5분) 뒤에 내 답과 정답을 함께 봄

**외부인(로그인 안 함)**
1. 첫 화면 대회 목록 → 대회 화면 → 순위표 보기

## 접근 제한 방식: 2가지 방식을 함께 씀
- **강의 7장 방식**: 브라우저는 DB에 직접 접근하지 않는다. 모든 읽기·쓰기는 Next.js 서버 코드(서버 컴포넌트·서버 액션)가 secret 키로 하며, 로그인한 사용자에게 허용된 데이터만 골라 내려보낸다. 모든 규칙 검사(역할, 소유자, 시각, 문항 수, 1회 응시, 승인 조건)는 서버에서 한다.
- **강의 8장 방식**: Supabase Auth로 로그인하고, 모든 `qz_` 테이블에 RLS를 켜되 anon·authenticated용 정책을 두지 않고 두 역할의 테이블 권한을 회수했다. publishable 키로 REST API를 불러도 읽기·쓰기가 거부된다. 추가로 DB 트리거가 대회 시작 뒤 문항 변경, 제출 뒤 답안·점수 변경, 역할 변경을 막는다.

## DB 구조 (공고 2.7.3항 대비 바뀐 점)
테이블과 공고의 열 이름은 그대로 두고, 아래 열만 **더했다**. 전체 정의는 `db/schema.sql`.

| 테이블 | 더한 열 | 용도 |
|---|---|---|
| `qz_profiles` | `created_at` | 만든 시각 |
| `qz_contests` | `source_text`, `created_at` | 대회의 자료(붙여 넣은 글) |
| `qz_questions` | `criterion`, `evidence`, `evidence_source`, `origin`, `created_at` | 판단 기준, 근거 문장, 근거의 출처, 손/AI 구분 |
| `qz_attempts` | `is_late`, `leave_count`, `question_order`, `choice_orders` | 지각 여부, 화면 이탈 횟수, 응시자별로 섞은 문항·선택지 순서 |
| `qz_responses` | (없음) | |

DB 함수: `qz_submit_attempt`(제출·채점·지각 판정을 한 번에), `qz_add_leave`(이탈 횟수 1 증가) — service_role만 실행 가능.

DB 트리거(이중 방어): 역할 변경 금지, 대회 시작 뒤 대회·문항 변경 금지, 제출 뒤 응시·답안 변경 금지, 응시 시작 조건 검사, 승인 조건 4가지 검사, 자료가 바뀌면 근거 없는 승인 문항의 승인 취소. 마이그레이션: `db/migrations/001~003`.

## 문서 위치
| 문서 | 경로 |
|---|---|
| PRD | `docs/PRD.md` |
| 설계 | `docs/DESIGN.md` |
| 구현 계획 | `docs/PLAN.md` |
| 시험 계획 | `docs/TEST-PLAN.md` |
| 커스텀 명령어 | `.claude/commands/verify.md`, `.claude/commands/evidence.md` |
| 서브에이전트 | `.claude/agents/security-reviewer.md`, `.claude/agents/test-runner.md` |
| 스킬 | `.claude/skills/testid-check/`, `.claude/skills/attack-check/` |
| DB 정의 | `db/schema.sql` (마이그레이션 `db/migrations/001~003`) |
| 보안 검토 | `docs/REVIEW.md`(리뷰어 원문), `docs/REVIEW-DECISIONS.md`(처리 결과) |
| 보고서 | `report/` |

## 실행
```bash
cp .env.example .env.local   # 값 채우기 (커밋 금지)
npm install
npm run dev
npm test                     # 규칙 단위 시험
```
