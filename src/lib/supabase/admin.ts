// 데이터 접근 전용 클라이언트 (secret 키). 서버에서만 쓴다. 브라우저 번들에 들어가면 빌드가 실패한다.
import 'server-only';
import { createClient } from '@supabase/supabase-js';

export function adminDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('서버 환경 변수(SUPABASE_SECRET_KEY)가 없습니다');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
