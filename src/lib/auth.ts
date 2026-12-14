import 'server-only';
import { createAuthClient } from './supabase/server';
import { adminDb } from './supabase/admin';

export type Role = 'setter' | 'player';
export type Me = {
  userId: string;
  email: string | null;
  profile: { display_name: string; role: Role } | null;
};

/** 로그인한 사용자와 프로필. 로그인하지 않았으면 null. */
export async function getMe(): Promise<Me | null> {
  const supabase = await createAuthClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const { data: profile } = await adminDb()
    .from('qz_profiles')
    .select('display_name, role')
    .eq('user_id', data.user.id)
    .maybeSingle();
  return {
    userId: data.user.id,
    email: data.user.email ?? null,
    profile: (profile as Me['profile']) ?? null,
  };
}
