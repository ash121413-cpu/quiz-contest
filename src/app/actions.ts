'use server';

import { redirect } from 'next/navigation';
import { createAuthClient } from '@/lib/supabase/server';
import { adminDb } from '@/lib/supabase/admin';
import { getMe } from '@/lib/auth';
import { currentOrigin } from '@/lib/origin';
import { setFlash } from '@/lib/flash';
import { parseKoreanTime, MIN_DURATION_MS, MAX_DURATION_MS } from '@/lib/time';

/** 안내 문구를 쿠키로 남기고 그 경로로 이동 */
async function go(path: string, message: string): Promise<never> {
  await setFlash(path, message);
  redirect(path);
}

/** 채점용 이메일·비밀번호 로그인 */
export async function loginWithPassword(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return go('/login', '막힘: 이메일과 비밀번호를 넣어 주세요');
  const supabase = await createAuthClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return go('/login', '막힘: 로그인 실패 — 이메일 또는 비밀번호를 확인해 주세요');
  redirect('/');
}

/** 깃허브 로그인: 깃허브 인증 화면으로 보냄 → /auth/callback 으로 돌아옴 */
export async function loginWithGithub() {
  const supabase = await createAuthClient();
  const origin = await currentOrigin();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'github',
    options: { redirectTo: `${origin}/auth/callback` },
  });
  if (error || !data.url) return go('/login', '실패: 깃허브 로그인을 시작하지 못했습니다');
  redirect(data.url);
}

export async function logout() {
  const supabase = await createAuthClient();
  await supabase.auth.signOut();
  redirect('/');
}

/** 첫 로그인 뒤 역할·표시 이름 정하기. 이미 프로필이 있으면 막음(역할 변경 불가, 공고 2.1). */
export async function chooseRole(formData: FormData) {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.profile) return go('/', '막힘: 역할은 처음 정한 뒤 바꿀 수 없습니다');

  const role = String(formData.get('role') ?? '');
  const displayName = String(formData.get('display_name') ?? '').trim().slice(0, 30);
  if (role !== 'setter' && role !== 'player') return go('/onboarding', '막힘: 역할을 골라 주세요');
  if (!displayName) return go('/onboarding', '막힘: 표시 이름을 넣어 주세요');

  const { error } = await adminDb()
    .from('qz_profiles')
    .insert({ user_id: me.userId, display_name: displayName, role });
  if (error) return go('/', '막힘: 역할은 처음 정한 뒤 바꿀 수 없습니다');
  redirect('/');
}

/** 대회 개최 (공고 2.2-1·3) */
export async function createContest(formData: FormData) {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.profile?.role !== 'setter') return go('/contests/new', '막힘: 출제자만 대회를 개최할 수 있습니다');

  const title = String(formData.get('title') ?? '').trim().slice(0, 100);
  const starts = parseKoreanTime(String(formData.get('starts_at') ?? ''));
  const ends = parseKoreanTime(String(formData.get('ends_at') ?? ''));
  const now = Date.now();

  let problem = '';
  if (!title) problem = '대회 이름을 넣어 주세요';
  else if (!starts || !ends) problem = '시작 시각과 종료 시각을 넣어 주세요';
  else if (starts.getTime() <= now) problem = '시작 시각은 지금 이후여야 합니다';
  else if (ends.getTime() - starts.getTime() < MIN_DURATION_MS) problem = '대회 길이는 6분 이상이어야 합니다';
  else if (ends.getTime() - starts.getTime() > MAX_DURATION_MS) problem = '대회 길이는 24시간 이하여야 합니다';
  if (problem) return go('/contests/new', '막힘: ' + problem);

  const { data, error } = await adminDb()
    .from('qz_contests')
    .insert({
      setter_id: me.userId,
      title,
      starts_at: starts!.toISOString(),
      ends_at: ends!.toISOString(),
      source_text: String(formData.get('source_text') ?? ''),
    })
    .select('id')
    .single();
  if (error || !data) return go('/contests/new', '막힘: 대회를 저장하지 못했습니다');
  redirect(`/contests/${data.id}`);
}
