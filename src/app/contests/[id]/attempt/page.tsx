import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { adminDb } from '@/lib/supabase/admin';
import { getMe } from '@/lib/auth';
import { LIMIT_SEC } from '@/lib/time';
import AttemptClient, { type ShownQuestion } from './AttemptClient';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AttemptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.profile) redirect('/onboarding');

  const db = adminDb();
  const { data: contest } = await db.from('qz_contests').select('id, title').eq('id', id).maybeSingle();
  if (!contest) notFound();

  // 내 응시만 찾는다 (남의 응시는 읽지 않음)
  const { data: attempt } = await db
    .from('qz_attempts')
    .select('id, started_at, submitted_at, leave_count, question_order, choice_orders')
    .eq('contest_id', id)
    .eq('player_id', me.userId)
    .maybeSingle();
  if (!attempt) redirect(`/contests/${id}`);
  if (attempt.submitted_at) redirect(`/contests/${id}`);

  const order = attempt.question_order as string[];
  const choiceOrders = attempt.choice_orders as Record<string, number[]>;
  // 정답(correct_choice)은 읽지도 않고, 브라우저로 보내지도 않는다
  const { data: qs } = await db.from('qz_questions').select('id, body, choices').in('id', order);
  const qMap = new Map((qs ?? []).map((q) => [q.id as string, q]));

  const shown: ShownQuestion[] = order
    .filter((qid) => qMap.has(qid))
    .map((qid) => {
      const q = qMap.get(qid)!;
      const co = choiceOrders[qid] ?? [1, 2, 3, 4];
      return {
        id: qid,
        body: q.body as string,
        choices: co.map((n) => ({ value: n, text: (q.choices as string[])[n - 1] })),
      };
    });

  const deadline = new Date(attempt.started_at).getTime() + LIMIT_SEC * 1000;

  return (
    <>
      <p className="muted">
        <Link href={`/contests/${id}`}>← 대회 화면으로 (응시는 그대로 이어집니다)</Link>
      </p>
      <h1>{contest.title} — 응시</h1>
      <AttemptClient
        attemptId={attempt.id}
        contestId={id}
        deadlineMs={deadline}
        serverNowMs={Date.now()}
        initialLeaveCount={attempt.leave_count}
        questions={shown}
      />
    </>
  );
}
