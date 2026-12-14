-- 002_revoke_guard_execute.sql
-- 001_init.sql에서 보호 트리거 함수(qz_guard_*)의 실행 권한을 회수하지 않아
-- anon·authenticated·PUBLIC이 EXECUTE 권한을 가지고 있었다(최소 권한 수칙 위반).
-- 2026-12-14 15:53 Claude Code 세션에서 Supabase MCP apply_migration("revoke_guard_execute")로 적용함.
revoke execute on function public.qz_guard_attempt()  from public, anon, authenticated;
revoke execute on function public.qz_guard_contest()  from public, anon, authenticated;
revoke execute on function public.qz_guard_profile()  from public, anon, authenticated;
revoke execute on function public.qz_guard_question() from public, anon, authenticated;
revoke execute on function public.qz_guard_response() from public, anon, authenticated;
