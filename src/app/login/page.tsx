import SubmitButton from '../SubmitButton';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { loginWithGithub, loginWithPassword } from '../actions';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  if (await getMe()) redirect('/');
  return (
    <>
      {r && (
        <p className="result" data-testid="result">
          {r}
        </p>
      )}
      <section className="card">
        <h1>로그인</h1>
        <form action={loginWithGithub}>
          <SubmitButton data-testid="login-github">
            깃허브로 로그인
          </SubmitButton>
        </form>
      </section>
      <section className="card">
        <h2>이메일 로그인 (채점용 계정)</h2>
        <form action={loginWithPassword}>
          <label className="field">
            <span>이메일</span>
            <input type="email" name="email" required data-testid="login-email" autoComplete="username" />
          </label>
          <label className="field">
            <span>비밀번호</span>
            <input type="password" name="password" required data-testid="login-password" autoComplete="current-password" />
          </label>
          <SubmitButton data-testid="login-submit">
            로그인
          </SubmitButton>
        </form>
      </section>
    </>
  );
}
