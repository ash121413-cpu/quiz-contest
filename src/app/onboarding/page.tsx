import SubmitButton from '../SubmitButton';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { chooseRole } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.profile) redirect('/');
  return (
    <>
      {r && (
        <p className="result" data-testid="result">
          {r}
        </p>
      )}
      <section className="card">
        <h1>처음 오셨네요 — 역할을 골라 주세요</h1>
        <p className="warn">역할은 한 번 정하면 바꿀 수 없습니다.</p>
        <form action={chooseRole}>
          <label className="field">
            <span>표시 이름 (순위표에 보임, 실명 대신 별명을 권장)</span>
            <input type="text" name="display_name" required maxLength={30} />
          </label>
          <label className="field">
            <input type="radio" name="role" value="setter" required /> 출제자 — 대회를 열고 문항을 냅니다
          </label>
          <label className="field">
            <input type="radio" name="role" value="player" /> 응시자 — 대회에 응시합니다
          </label>
          <SubmitButton>이 역할로 시작</SubmitButton>
        </form>
      </section>
    </>
  );
}
