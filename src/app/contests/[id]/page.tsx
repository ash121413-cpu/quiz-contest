import SubmitButton from '../../SubmitButton';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { adminDb } from '@/lib/supabase/admin';
import { getMe } from '@/lib/auth';
import { contestPhase, elapsedSec, formatKST, PHASE_LABEL, revealAt } from '@/lib/time';
import { rankEntries } from '@/lib/rules';
import {
  aiDraft,
  approveQuestion,
  deleteQuestion,
  saveQuestion,
  saveSource,
  startAttempt,
  unapproveQuestion,
  updateQuestion,
} from './actions';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Question = {
  id: string;
  body: string;
  choices: string[];
  correct_choice: number;
  approved: boolean;
  criterion: string;
  evidence: string;
  evidence_source: string;
  origin: string;
};

type AttemptRow = {
  id: string;
  player_id: string;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  is_late: boolean;
  leave_count: number;
  question_order: string[];
  qz_profiles: { display_name: string } | null;
};

export default async function ContestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ r?: string }>;
}) {
  const { id } = await params;
  const { r } = await searchParams;
  if (!UUID.test(id)) notFound();

  const me = await getMe();
  if (me && !me.profile) redirect('/onboarding');
  const db = adminDb();

  const { data: contest } = await db
    .from('qz_contests')
    .select('id, setter_id, title, starts_at, ends_at, source_text')
    .eq('id', id)
    .maybeSingle();
  if (!contest) notFound();

  const now = new Date();
  const phase = contestPhase(contest.starts_at, contest.ends_at, now);
  const reveal = revealAt(contest.ends_at);
  const revealed = now >= reveal;
  const isOwner = !!me && me.profile?.role === 'setter' && me.userId === contest.setter_id;
  const isPlayer = !!me && me.profile?.role === 'player';

  // 모든 응시(서버 안에서만 씀). 브라우저로는 허용된 열만 골라 내려보낸다.
  const { data: attemptsRaw } = await db
    .from('qz_attempts')
    .select('id, player_id, started_at, submitted_at, score, is_late, leave_count, question_order, qz_profiles(display_name)')
    .eq('contest_id', id)
    .order('started_at', { ascending: true });
  const attempts = (attemptsRaw ?? []) as unknown as AttemptRow[];

  // 순위표: 제한 시간 안에 낸 응시만 (공고 2.3-4)
  const board = rankEntries(
    attempts
      .filter((a) => a.submitted_at && !a.is_late)
      .map((a) => ({
        name: a.qz_profiles?.display_name ?? '(이름 없음)',
        score: a.score ?? 0,
        elapsed: elapsedSec(a.started_at, a.submitted_at!),
      })),
  );

  // 출제자: 자기 대회의 문항 전부(정답 포함)
  let questions: Question[] = [];
  if (isOwner) {
    const { data } = await db
      .from('qz_questions')
      .select('id, body, choices, correct_choice, approved, criterion, evidence, evidence_source, origin')
      .eq('contest_id', id)
      .order('created_at', { ascending: true });
    questions = (data ?? []) as Question[];
  }
  const { count: approvedCount } = await db
    .from('qz_questions')
    .select('id', { count: 'exact', head: true })
    .eq('contest_id', id)
    .eq('approved', true);

  // 응시자: 내 응시와 내 답안
  const myAttempt = isPlayer ? attempts.find((a) => a.player_id === me!.userId) ?? null : null;
  let myRows: { body: string; myChoice: string | null; correct: string | null }[] = [];
  if (myAttempt?.submitted_at) {
    const order = myAttempt.question_order;
    const { data: qs } = await db.from('qz_questions').select('id, body, choices, correct_choice').in('id', order);
    const { data: rs } = await db.from('qz_responses').select('question_id, choice').eq('attempt_id', myAttempt.id);
    const qMap = new Map((qs ?? []).map((q) => [q.id as string, q]));
    const rMap = new Map((rs ?? []).map((x) => [x.question_id as string, x.choice as number]));
    myRows = order.map((qid) => {
      const q = qMap.get(qid);
      const c = rMap.get(qid);
      return {
        body: q?.body ?? '(삭제된 문항)',
        myChoice: q && c ? q.choices[c - 1] : null,
        // 정답은 정답 공개 시각이 지난 뒤에만 화면으로 보낸다 (공고 2.3-1·2)
        correct: revealed && q ? q.choices[q.correct_choice - 1] : null,
      };
    });
  }

  return (
    <>
      {r && (
        <p className="result" data-testid="result">
          {r}
        </p>
      )}

      <section className="card">
        <p className="muted">
          <Link href="/">← 대회 목록으로</Link>
        </p>
        <h1>
          {contest.title} <span className={`badge ${phase === 'running' ? 'ok' : ''}`}>{PHASE_LABEL[phase]}</span>
        </h1>
        <p>
          시작 {formatKST(contest.starts_at)}
          <br />
          종료 {formatKST(contest.ends_at)}
          <br />
          <span className="muted">
            응시 제한 시간 5분 · 정답 공개 {formatKST(reveal)} · 승인한 문항 {approvedCount ?? 0}개
          </span>
        </p>

        {!me && (
          <p className="muted">
            응시하려면 <Link href="/login">로그인</Link>하세요.
          </p>
        )}

        {isPlayer && !myAttempt && (
          <form action={startAttempt}>
            <input type="hidden" name="contest_id" value={id} />
            <p className="muted">응시는 한 번만 할 수 있고, 시작하면 5분 안에 제출해야 합니다.</p>
            <SubmitButton data-testid="start-attempt">
              응시 시작
            </SubmitButton>
          </form>
        )}
        {isPlayer && myAttempt && !myAttempt.submitted_at && (
          <p>
            응시 중입니다. <Link href={`/contests/${id}/attempt`}>이어 풀기 →</Link>
          </p>
        )}
      </section>

      {isPlayer && myAttempt?.submitted_at && (
        <section className="card" data-testid="my-answers">
          <h2>내 답안</h2>
          <p>
            내 점수: <strong data-testid="my-score">{myAttempt.score ?? 0}</strong>
            {myAttempt.is_late && <span className="warn"> (지각 제출 — 0점)</span>}
          </p>
          {!revealed && <p className="muted">문항별 결과는 {formatKST(reveal)}부터 볼 수 있습니다.</p>}
          <ol>
            {myRows.map((row, i) => (
              <li key={i} data-testid="my-answer-row">
                <div>{row.body}</div>
                <div>
                  내가 고른 답: <span data-testid="my-choice">{row.myChoice ?? '(고르지 않음)'}</span>
                </div>
                {row.correct !== null && (
                  <div>
                    정답: <span data-testid="correct-choice">{row.correct}</span>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="card">
        <h2>순위표</h2>
        {board.length === 0 ? (
          <p className="muted">아직 순위에 오른 응시가 없습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>순위</th>
                <th>이름</th>
                <th>점수</th>
                <th>걸린 시간(초)</th>
              </tr>
            </thead>
            <tbody>
              {board.map((b, i) => (
                <tr key={i} data-testid="leaderboard-row">
                  <td data-testid="rank">{b.rank}</td>
                  <td data-testid="name">{b.name}</td>
                  <td data-testid="score">{b.score}</td>
                  <td data-testid="elapsed">{b.elapsed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {isOwner && (
        <>
          <section className="card">
            <h2>대회의 자료</h2>
            <p className="muted">문항의 근거 문장은 이 자료에서 그대로 따와야 승인할 수 있습니다.</p>
            <form action={saveSource}>
              <input type="hidden" name="contest_id" value={id} />
              <textarea name="source_text" data-testid="source-text" defaultValue={contest.source_text} rows={6} />
              <div className="row">
                <SubmitButton data-testid="source-save">
                  자료 저장
                </SubmitButton>
                <SubmitButton className="secondary" formAction={aiDraft} data-testid="ai-draft">
                  AI로 문항 초안 만들기
                </SubmitButton>
              </div>
            </form>
          </section>

          <section className="card">
            <h2>문항 넣기 (손으로)</h2>
            <p className="muted">저장하면 초안이 됩니다. AI 초안이 실패했을 때도 여기서 등록하세요.</p>
            <form action={saveQuestion}>
              <input type="hidden" name="contest_id" value={id} />
              <label className="field">
                <span>본문</span>
                <textarea name="body" data-testid="question-body" rows={2} />
              </label>
              {[1, 2, 3, 4].map((n) => (
                <label className="field" key={n}>
                  <span>선택지 {n}</span>
                  <input type="text" name={`choice_${n}`} data-testid={`question-choice-${n}`} />
                </label>
              ))}
              <label className="field">
                <span>정답 (선택지 번호 1~4)</span>
                <input type="number" name="correct_choice" min={1} max={4} data-testid="question-correct" />
              </label>
              <label className="field">
                <span>판단 기준 (최상급 표현이 있으면 필수: 무엇으로 잰 것인지, 언제 기준인지)</span>
                <input type="text" name="criterion" data-testid="question-criterion" />
              </label>
              <label className="field">
                <span>근거 문장 (자료에서 그대로 복사)</span>
                <textarea name="evidence" data-testid="question-evidence" rows={2} />
              </label>
              <label className="field">
                <span>근거의 출처</span>
                <input type="text" name="evidence_source" data-testid="question-evidence-source" />
              </label>
              <SubmitButton data-testid="question-save">
                문항 저장
              </SubmitButton>
            </form>
          </section>

          <section className="card">
            <h2>문항 목록 ({questions.length}개, 승인 {approvedCount ?? 0}개)</h2>
            {questions.length === 0 && <p className="muted">아직 문항이 없습니다.</p>}
            {questions.map((q) => (
              <div className="draft" key={q.id}>
                <div className="row">
                  <span className={`badge ${q.approved ? 'ok' : ''}`}>{q.approved ? '승인됨' : '초안'}</span>
                  <span className="muted">{q.origin === 'ai' ? 'AI 초안' : '손으로 넣음'}</span>
                </div>
                <p>
                  <strong>{q.body}</strong>
                </p>
                <ol>
                  {q.choices.map((c, i) => (
                    <li key={i}>
                      {c}
                      {i + 1 === q.correct_choice ? ' ← 정답' : ''}
                    </li>
                  ))}
                </ol>
                <p className="muted">
                  판단 기준: {q.criterion || '(없음)'}
                  <br />
                  근거 문장: {q.evidence || '(없음)'}
                  <br />
                  근거의 출처: {q.evidence_source || '(없음)'}
                </p>
                <div className="row">
                  {!q.approved ? (
                    <form action={approveQuestion}>
                      <input type="hidden" name="contest_id" value={id} />
                      <input type="hidden" name="question_id" value={q.id} />
                      <SubmitButton data-testid="question-approve">
                        승인
                      </SubmitButton>
                    </form>
                  ) : (
                    <form action={unapproveQuestion}>
                      <input type="hidden" name="contest_id" value={id} />
                      <input type="hidden" name="question_id" value={q.id} />
                      <SubmitButton className="secondary">
                        승인 취소
                      </SubmitButton>
                    </form>
                  )}
                  <form action={deleteQuestion}>
                    <input type="hidden" name="contest_id" value={id} />
                    <input type="hidden" name="question_id" value={q.id} />
                    <SubmitButton className="danger">
                      삭제
                    </SubmitButton>
                  </form>
                </div>
                {!q.approved && (
                  <details>
                    <summary>초안 고치기</summary>
                    <form action={updateQuestion}>
                      <input type="hidden" name="contest_id" value={id} />
                      <input type="hidden" name="question_id" value={q.id} />
                      <label className="field">
                        <span>본문</span>
                        <textarea name="body" defaultValue={q.body} rows={2} />
                      </label>
                      {[1, 2, 3, 4].map((n) => (
                        <label className="field" key={n}>
                          <span>선택지 {n}</span>
                          <input type="text" name={`choice_${n}`} defaultValue={q.choices[n - 1]} />
                        </label>
                      ))}
                      <label className="field">
                        <span>정답 번호</span>
                        <input type="number" name="correct_choice" min={1} max={4} defaultValue={q.correct_choice} />
                      </label>
                      <label className="field">
                        <span>판단 기준</span>
                        <input type="text" name="criterion" defaultValue={q.criterion} />
                      </label>
                      <label className="field">
                        <span>근거 문장</span>
                        <textarea name="evidence" defaultValue={q.evidence} rows={2} />
                      </label>
                      <label className="field">
                        <span>근거의 출처</span>
                        <input type="text" name="evidence_source" defaultValue={q.evidence_source} />
                      </label>
                      <SubmitButton className="secondary">
                        고친 내용 저장
                      </SubmitButton>
                    </form>
                  </details>
                )}
              </div>
            ))}
          </section>

          <section className="card">
            <h2>응시 목록</h2>
            {attempts.length === 0 ? (
              <p className="muted">아직 응시가 없습니다.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>이름</th>
                    <th>상태</th>
                    <th>점수</th>
                    <th>화면 이탈 횟수</th>
                  </tr>
                </thead>
                <tbody>
                  {attempts.map((a) => (
                    <tr key={a.id}>
                      <td>{a.qz_profiles?.display_name ?? '(이름 없음)'}</td>
                      <td>{!a.submitted_at ? '응시 중/미제출' : a.is_late ? '지각 제출' : '제출'}</td>
                      <td>{a.submitted_at ? a.score ?? 0 : '-'}</td>
                      <td data-testid="leave-count">{a.leave_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
