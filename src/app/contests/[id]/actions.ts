'use server';

import { redirect } from 'next/navigation';
import { adminDb } from '@/lib/supabase/admin';
import { getMe } from '@/lib/auth';
import { approvalProblems, shuffle, MIN_APPROVED, MAX_APPROVED } from '@/lib/rules';
import { generateDrafts } from '@/lib/ai';
import { setFlash } from '@/lib/flash';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function back(contestId: string, msg?: string): Promise<never> {
  const path = UUID.test(contestId) ? `/contests/${contestId}` : '/';
  if (msg) await setFlash(path, msg);
  redirect(path);
}

type Contest = { id: string; setter_id: string; starts_at: string; ends_at: string; source_text: string };

async function loadContest(contestId: string): Promise<Contest | null> {
  if (!UUID.test(contestId)) return null;
  const { data } = await adminDb()
    .from('qz_contests')
    .select('id, setter_id, starts_at, ends_at, source_text')
    .eq('id', contestId)
    .maybeSingle();
  return (data as Contest) ?? null;
}

/** 출제자 본인 대회이고 아직 시작 전인지 확인. 아니면 「막힘」으로 돌려보냄. */
async function requireOwnerBeforeStart(contestId: string) {
  const me = await getMe();
  if (!me) redirect('/login');
  const contest = await loadContest(contestId);
  if (!contest) return back(contestId, '막힘: 대회가 없습니다');
  if (me.profile?.role !== 'setter' || contest.setter_id !== me.userId) {
    return back(contestId, '막힘: 이 대회의 출제자만 할 수 있습니다');
  }
  if (Date.now() >= new Date(contest.starts_at).getTime()) {
    return back(contestId, '막힘: 대회가 시작되어 바꿀 수 없습니다');
  }
  return { me, contest };
}

function str(fd: FormData, k: string, max = 2000) {
  return String(fd.get(k) ?? '').slice(0, max);
}

/** 대회의 자료 저장 */
export async function saveSource(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  await requireOwnerBeforeStart(contestId);
  const source = str(formData, 'source_text', 50000);
  const { error } = await adminDb().from('qz_contests').update({ source_text: source }).eq('id', contestId);
  if (error) return back(contestId, '막힘: 자료를 저장하지 못했습니다');
  const n = await unapproveStale(contestId, source);
  return back(contestId, n ? `저장: 자료를 저장했습니다. 근거 문장이 새 자료에 없는 문항 ${n}개의 승인을 취소했습니다` : '저장: 자료를 저장했습니다');
}

/** 자료가 바뀐 뒤, 근거 문장이 새 자료에 없는 승인 문항의 승인을 취소한다(docs/REVIEW.md 지적 1, 공고 2.5절 3번). 취소한 개수를 돌려준다. */
async function unapproveStale(contestId: string, source: string): Promise<number> {
  const db = adminDb();
  const { data } = await db
    .from('qz_questions')
    .select('id, body, choices, criterion, evidence, evidence_source')
    .eq('contest_id', contestId)
    .eq('approved', true);
  const stale = (data ?? []).filter((q) => approvalProblems(q, source).length > 0).map((q) => q.id as string);
  if (stale.length === 0) return 0;
  await db.from('qz_questions').update({ approved: false }).in('id', stale);
  return stale.length;
}

/** AI 초안: 자료 칸의 글을 먼저 저장하고, 그 자료로 초안을 만든다 (공고 2.5-1, 2.6.4) */
export async function aiDraft(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  await requireOwnerBeforeStart(contestId);
  const source = str(formData, 'source_text', 50000);
  const db = adminDb();
  await db.from('qz_contests').update({ source_text: source }).eq('id', contestId);
  await unapproveStale(contestId, source);
  if (!source.trim()) return back(contestId, '실패: 자료가 비어 있습니다. 아래 문항 넣기 칸으로 직접 등록해 주세요');

  let drafts;
  try {
    drafts = await generateDrafts(source);
  } catch (e) {
    const why = e instanceof Error ? e.message : '알 수 없는 오류';
    return back(contestId, `실패: ${why}. 아래 문항 넣기 칸으로 직접 등록해 주세요`);
  }
  const rows = drafts.map((d) => ({ ...d, contest_id: contestId, approved: false, origin: 'ai' }));
  const { error } = await db.from('qz_questions').insert(rows);
  if (error) return back(contestId, '실패: 초안을 저장하지 못했습니다. 아래 문항 넣기 칸으로 직접 등록해 주세요');
  return back(contestId, `저장: AI 초안 ${rows.length}개를 만들었습니다. 확인하고 승인해 주세요`);
}

function readQuestionFields(formData: FormData) {
  const choices = [1, 2, 3, 4].map((n) => str(formData, `choice_${n}`, 500).trim());
  const correct = Number(str(formData, 'correct_choice', 4));
  return {
    body: str(formData, 'body', 2000).trim(),
    choices,
    correct_choice: correct,
    criterion: str(formData, 'criterion', 1000).trim(),
    evidence: str(formData, 'evidence', 2000).trim(),
    evidence_source: str(formData, 'evidence_source', 500).trim(),
  };
}

function basicProblem(f: ReturnType<typeof readQuestionFields>): string {
  if (!f.body) return '본문을 넣어 주세요';
  if (f.choices.some((c) => !c)) return '선택지 4개를 모두 넣어 주세요';
  if (!Number.isInteger(f.correct_choice) || f.correct_choice < 1 || f.correct_choice > 4)
    return '정답은 1~4 가운데 하나여야 합니다';
  return '';
}

/** 문항 저장(초안) */
export async function saveQuestion(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  await requireOwnerBeforeStart(contestId);
  const f = readQuestionFields(formData);
  const p = basicProblem(f);
  if (p) return back(contestId, `막힘: ${p}`);
  const { error } = await adminDb()
    .from('qz_questions')
    .insert({ ...f, contest_id: contestId, approved: false, origin: 'manual' });
  return back(contestId, error ? '막힘: 문항을 저장하지 못했습니다' : '저장: 초안으로 저장했습니다');
}

async function loadOwnQuestion(contestId: string, questionId: string) {
  if (!UUID.test(questionId)) return back(contestId, '막힘: 문항이 없습니다');
  const { data } = await adminDb()
    .from('qz_questions')
    .select('id, contest_id, body, choices, correct_choice, approved, criterion, evidence, evidence_source')
    .eq('id', questionId)
    .eq('contest_id', contestId)
    .maybeSingle();
  if (!data) return back(contestId, '막힘: 이 대회의 문항이 아닙니다');
  return data;
}

/** 초안 고치기 */
export async function updateQuestion(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  const questionId = str(formData, 'question_id', 64);
  await requireOwnerBeforeStart(contestId);
  const q = await loadOwnQuestion(contestId, questionId);
  if (q.approved) return back(contestId, '막힘: 승인한 문항은 승인을 취소한 뒤 고칠 수 있습니다');
  const f = readQuestionFields(formData);
  const p = basicProblem(f);
  if (p) return back(contestId, `막힘: ${p}`);
  // 승인되지 않은 초안만 고친다. 그 사이에 승인되었으면 아무 행도 바뀌지 않는다(docs/REVIEW.md 지적 2).
  const { data: changed, error } = await adminDb()
    .from('qz_questions')
    .update(f)
    .eq('id', questionId)
    .eq('approved', false)
    .select('id');
  if (error || !changed?.length) return back(contestId, '막힘: 고치지 못했습니다(승인한 문항은 승인을 취소한 뒤 고칠 수 있습니다)');
  return back(contestId, '저장: 초안을 고쳤습니다');
}

/** 초안 승인 — 네 가지 조건 검사 (공고 2.5-3) */
export async function approveQuestion(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  const questionId = str(formData, 'question_id', 64);
  const { contest } = await requireOwnerBeforeStart(contestId);
  const q = await loadOwnQuestion(contestId, questionId);
  if (q.approved) return back(contestId, '막힘: 이미 승인한 문항입니다');
  const problems = approvalProblems(q, contest.source_text);
  if (problems.length) return back(contestId, `막힘: ${problems.join(', ')}`);
  const { error } = await adminDb()
    .from('qz_questions')
    .update({ approved: true })
    .eq('id', questionId)
    .eq('approved', false);
  return back(contestId, error ? '막힘: 승인하지 못했습니다' : '저장: 승인했습니다');
}

/** 승인 취소 */
export async function unapproveQuestion(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  const questionId = str(formData, 'question_id', 64);
  await requireOwnerBeforeStart(contestId);
  await loadOwnQuestion(contestId, questionId);
  const { error } = await adminDb().from('qz_questions').update({ approved: false }).eq('id', questionId);
  return back(contestId, error ? '막힘: 승인을 취소하지 못했습니다' : '저장: 승인을 취소했습니다');
}

/** 문항 삭제 */
export async function deleteQuestion(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  const questionId = str(formData, 'question_id', 64);
  await requireOwnerBeforeStart(contestId);
  await loadOwnQuestion(contestId, questionId);
  const { error } = await adminDb().from('qz_questions').delete().eq('id', questionId);
  return back(contestId, error ? '막힘: 삭제하지 못했습니다' : '저장: 삭제했습니다');
}

/** 응시 시작 (공고 2.2-3·4·7) */
export async function startAttempt(formData: FormData) {
  const contestId = str(formData, 'contest_id', 64);
  const me = await getMe();
  if (!me) redirect('/login');
  const contest = await loadContest(contestId);
  if (!contest) return back(contestId, '막힘: 대회가 없습니다');
  if (me.profile?.role !== 'player') return back(contestId, '막힘: 응시자만 응시할 수 있습니다');
  if (contest.setter_id === me.userId) return back(contestId, '막힘: 자기가 만든 대회에는 응시할 수 없습니다');

  const now = Date.now();
  if (now < new Date(contest.starts_at).getTime()) return back(contestId, '막힘: 아직 대회가 시작되지 않았습니다');
  if (now >= new Date(contest.ends_at).getTime()) return back(contestId, '막힘: 대회가 끝났습니다');

  const db = adminDb();
  const { data: existing } = await db
    .from('qz_attempts')
    .select('id')
    .eq('contest_id', contestId)
    .eq('player_id', me.userId)
    .maybeSingle();
  if (existing) return back(contestId, '막힘: 이미 응시했습니다. 한 대회에 한 번만 응시할 수 있습니다');

  const { data: qs } = await db
    .from('qz_questions')
    .select('id')
    .eq('contest_id', contestId)
    .eq('approved', true);
  const ids = (qs ?? []).map((x) => x.id as string);
  if (ids.length < MIN_APPROVED || ids.length > MAX_APPROVED) {
    return back(contestId, `막힘: 승인한 문항이 ${ids.length}개입니다. 5개 이상 20개 이하일 때만 응시할 수 있습니다`);
  }

  const order = shuffle(ids);
  const choiceOrders = Object.fromEntries(order.map((id) => [id, shuffle([1, 2, 3, 4])]));
  const { error } = await db.from('qz_attempts').insert({
    contest_id: contestId,
    player_id: me.userId,
    question_order: order,
    choice_orders: choiceOrders,
  });
  // 동시에 두 번 누르면 unique 제약이 하나만 남기고, DB 트리거가 응시 조건을 한 번 더 검사한다
  if (error) {
    const dup = error.code === '23505';
    return back(contestId, dup ? '막힘: 이미 응시했습니다. 한 대회에 한 번만 응시할 수 있습니다' : '막힘: 응시 조건(기간, 역할, 승인 문항 5~20개)에 맞지 않습니다');
  }
  redirect(`/contests/${contestId}/attempt`);
}

/** 답안 제출 (공고 2.2-4·5·6) — 결과 문구를 돌려준다 */
export async function submitAnswers(attemptId: string, answers: Record<string, number>): Promise<string> {
  const me = await getMe();
  if (!me) return '막힘: 로그인이 필요합니다';
  if (me.profile?.role !== 'player') return '막힘: 응시자만 제출할 수 있습니다';
  if (typeof attemptId !== 'string' || !UUID.test(attemptId)) return '막힘: 응시가 없습니다';

  const clean: Record<string, string> = {};
  if (answers && typeof answers === 'object') {
    for (const [k, v] of Object.entries(answers).slice(0, 50)) {
      if (UUID.test(k) && [1, 2, 3, 4].includes(Number(v))) clean[k] = String(Number(v));
    }
  }
  const { data, error } = await adminDb().rpc('qz_submit_attempt', {
    p_attempt_id: attemptId,
    p_player_id: me.userId,
    p_answers: clean,
  });
  if (error) {
    if (error.message.includes('ALREADY_SUBMITTED')) return '막힘: 이미 제출했습니다. 제출한 답안은 고칠 수 없습니다';
    return '막힘: 내 응시가 아닙니다';
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (row?.is_late) return '지각: 제한 시간(5분)이 지나 제출했습니다. 0점으로 기록되고 순위표에서 빠집니다';
  return `제출: 답안을 냈습니다. 점수 ${row?.score ?? 0}점, 걸린 시간 ${row?.elapsed ?? 0}초`;
}

/** 응시 화면 이탈 1회 기록 (공고 2.2-8) — 새 횟수를 돌려준다. 막히면 null. */
export async function recordLeave(attemptId: string): Promise<number | null> {
  const me = await getMe();
  if (!me || typeof attemptId !== 'string' || !UUID.test(attemptId)) return null;
  const { data, error } = await adminDb().rpc('qz_add_leave', {
    p_attempt_id: attemptId,
    p_player_id: me.userId,
  });
  if (error || data === null) return null;
  return Number(data);
}
