import 'server-only';
import { cookies } from 'next/headers';

// 결과 안내(「막힘」·「저장」 등)를 주소(?r=)가 아니라 서버가 정한 짧은 쿠키로 전달한다.
// 주소로 넘기면 누구나 링크만으로 가짜 「제출」 문구를 띄울 수 있었다(docs/REVIEW.md 지적 7).
const NAME = 'qz_flash';

/** 서버 액션에서만 호출: 다음에 열릴 경로와 안내 문구를 15초 동안 기억 */
export async function setFlash(path: string, message: string) {
  const store = await cookies();
  store.set(NAME, encodeURIComponent(JSON.stringify({ path, message })), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 15,
  });
}

/** 페이지에서 호출: 이 경로에 맞는 안내만 돌려준다 */
export async function readFlash(path: string): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(NAME)?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as { path?: string; message?: string };
    return v.path === path && typeof v.message === 'string' ? v.message : null;
  } catch {
    return null;
  }
}
