// 깃허브 인증 뒤 돌아오는 곳: 코드 → 로그인 세션
import { NextResponse, type NextRequest } from 'next/server';
import { createAuthClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const forwardedHost = request.headers.get('x-forwarded-host');
  const origin = forwardedHost ? `https://${forwardedHost}` : url.origin;
  if (code) {
    const supabase = await createAuthClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/`);
  }
  const res = NextResponse.redirect(`${origin}/login`);
  res.cookies.set('qz_flash', encodeURIComponent(JSON.stringify({ path: '/login', message: '실패: 깃허브 로그인에 실패했습니다' })), {
    httpOnly: true, sameSite: 'lax', secure: true, path: '/', maxAge: 15,
  });
  return res;
}
