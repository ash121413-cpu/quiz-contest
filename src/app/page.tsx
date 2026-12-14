import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminDb } from '@/lib/supabase/admin';
import { getMe } from '@/lib/auth';
import { contestPhase, formatKST, PHASE_LABEL } from '@/lib/time';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  const me = await getMe();
  if (me && !me.profile) redirect('/onboarding');

  // 대회 목록: 시작 전·진행 중·끝난 대회 모두, 개수 제한 없음 (공고 2.6.1)
  const { data: contests } = await adminDb()
    .from('qz_contests')
    .select('id, title, starts_at, ends_at')
    .order('starts_at', { ascending: false });

  return (
    <>
      {r && (
        <p className="result" data-testid="result">
          {r}
        </p>
      )}
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h1>대회 목록</h1>
          {me?.profile?.role === 'setter' && (
            <Link href="/contests/new" data-testid="contest-new">
              + 대회 개최
            </Link>
          )}
        </div>
        {!me && (
          <p className="muted">
            누구나 대회와 순위표를 볼 수 있습니다. 응시하거나 대회를 열려면 <Link href="/login">로그인</Link>하세요.
          </p>
        )}
        {(contests ?? []).length === 0 ? (
          <p className="muted">아직 대회가 없습니다.</p>
        ) : (
          <ul className="contests">
            {(contests ?? []).map((c) => {
              const phase = contestPhase(c.starts_at, c.ends_at);
              return (
                <li key={c.id}>
                  <span className={`badge ${phase === 'running' ? 'ok' : ''}`}>{PHASE_LABEL[phase]}</span>{' '}
                  <Link href={`/contests/${c.id}`} data-testid="contest-link">
                    {c.title}
                  </Link>
                  <div className="muted">
                    {formatKST(c.starts_at)} ~ {formatKST(c.ends_at)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
