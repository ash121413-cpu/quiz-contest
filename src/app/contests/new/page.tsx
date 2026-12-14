import SubmitButton from '../../SubmitButton';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { createContest } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function NewContest({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  const me = await getMe();
  if (!me) redirect('/login');
  return (
    <>
      {r && (
        <p className="result" data-testid="result">
          {r}
        </p>
      )}
      <section className="card">
        <h1>대회 개최</h1>
        {me.profile?.role !== 'setter' ? (
          <p>출제자만 대회를 개최할 수 있습니다. <Link href="/">첫 화면으로</Link></p>
        ) : (
          <form action={createContest}>
            <label className="field">
              <span>대회 이름</span>
              <input type="text" name="title" required maxLength={100} data-testid="contest-title" />
            </label>
            <label className="field">
              <span>시작 시각 (한국 시각, 지금 이후)</span>
              <input type="datetime-local" name="starts_at" required data-testid="contest-starts" />
            </label>
            <label className="field">
              <span>종료 시각 (한국 시각, 대회 길이 6분 이상 24시간 이하)</span>
              <input type="datetime-local" name="ends_at" required data-testid="contest-ends" />
            </label>
            <div className="row">
              <SubmitButton data-testid="contest-save">
                저장
              </SubmitButton>
              <Link href="/">취소하고 돌아가기</Link>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
