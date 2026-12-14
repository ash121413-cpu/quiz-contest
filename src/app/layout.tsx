import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { getMe } from '@/lib/auth';
import { logout } from './actions';

export const metadata: Metadata = { title: '공정한 온라인 퀴즈 대회' };
export const dynamic = 'force-dynamic';

const SUBMITTER = '1954 안서현';

function buildSha(): string {
  const sha =
    process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || 'local';
  return sha.slice(0, 7);
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  return (
    <html lang="ko">
      <body>
        <header className="top">
          <Link href="/" className="brand">
            🏆 공정한 온라인 퀴즈 대회
          </Link>
          <div className="row">
            {me ? (
              <>
                <span className="muted">
                  {me.profile
                    ? `${me.profile.display_name} (${me.profile.role === 'setter' ? '출제자' : '응시자'})`
                    : '역할 미선택'}
                </span>
                <form action={logout}>
                  <button type="submit" className="secondary" data-testid="logout">
                    로그아웃
                  </button>
                </form>
              </>
            ) : (
              <Link href="/login">로그인</Link>
            )}
          </div>
        </header>
        <main>{children}</main>
        <footer className="bottom">
          <span>
            커밋 <span data-testid="build-sha">{buildSha()}</span>
          </span>
          <span data-testid="submitter">{SUBMITTER}</span>
        </footer>
      </body>
    </html>
  );
}
