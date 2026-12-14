-- 003_review_fixes.sql — security-reviewer 서브에이전트 지적(docs/REVIEW.md) 반영
-- 지적 1(중간): 승인 뒤 자료를 바꾸면 근거가 자료에 없는 문항이 승인된 채 남음 → 자료가 바뀌면 그런 문항의 승인을 자동 취소
-- 지적 2(낮음): 초안 고치기와 승인의 경쟁 상태 → 승인된 문항은 DB가 승인 조건을 다시 검사(승인된 채로 내용이 무효해질 수 없음)
-- 지적 4·5(낮음): 함수의 search_path 고정
-- 지적 6(낮음): 응시 시작 규칙을 DB에서도 검사(이중 방어)

-- =========================================================
-- 1. 승인 조건을 DB에서도 검사 (공고 2.5절 3번)
-- =========================================================
create or replace function public.qz_check_question_approval() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_source text;
  v_choices text[];
begin
  if not new.approved then
    return new;
  end if;
  select source_text into v_source from public.qz_contests where id = new.contest_id;
  v_choices := array(select btrim(x) from unnest(new.choices) as x);
  if (new.body || ' ' || array_to_string(v_choices, ' ')) ~ '(가장|최초|최고|제일|최대|최소)'
     and btrim(coalesce(new.criterion, '')) = '' then
    raise exception 'APPROVAL_CRITERION_REQUIRED';
  end if;
  if char_length(btrim(coalesce(new.evidence, ''))) < 5
     or strpos(coalesce(v_source, ''), btrim(new.evidence)) = 0 then
    raise exception 'APPROVAL_EVIDENCE_NOT_IN_SOURCE';
  end if;
  if btrim(coalesce(new.evidence_source, '')) = '' then
    raise exception 'APPROVAL_SOURCE_REQUIRED';
  end if;
  if array_length(v_choices, 1) is distinct from 4
     or exists (select 1 from unnest(v_choices) as x where x = '')
     or (select count(distinct x) from unnest(v_choices) as x) <> 4 then
    raise exception 'APPROVAL_CHOICES_INVALID';
  end if;
  return new;
end $$;

drop trigger if exists qz_check_question_approval on public.qz_questions;
create trigger qz_check_question_approval before insert or update on public.qz_questions
  for each row execute function public.qz_check_question_approval();

-- =========================================================
-- 2. 자료가 바뀌면, 근거가 새 자료에 없는 승인 문항의 승인을 취소
-- =========================================================
create or replace function public.qz_unapprove_on_source_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.source_text is distinct from old.source_text then
    update public.qz_questions
       set approved = false
     where contest_id = new.id
       and approved
       and (char_length(btrim(evidence)) < 5 or strpos(new.source_text, btrim(evidence)) = 0);
  end if;
  return new;
end $$;

drop trigger if exists qz_unapprove_on_source_change on public.qz_contests;
create trigger qz_unapprove_on_source_change after update of source_text on public.qz_contests
  for each row execute function public.qz_unapprove_on_source_change();

-- =========================================================
-- 3. 응시 시작 규칙을 DB에서도 검사 (공고 2.1, 2.2절 3번)
-- =========================================================
create or replace function public.qz_guard_attempt_insert() returns trigger
language plpgsql set search_path = '' as $$
declare
  c public.qz_contests;
  v_role text;
  v_approved int;
begin
  select * into c from public.qz_contests where id = new.contest_id;
  select role into v_role from public.qz_profiles where user_id = new.player_id;
  if v_role is distinct from 'player' then raise exception 'ATTEMPT_PLAYER_ONLY'; end if;
  if c.setter_id = new.player_id then raise exception 'ATTEMPT_OWN_CONTEST'; end if;
  if now() < c.starts_at or now() >= c.ends_at then raise exception 'ATTEMPT_OUT_OF_PERIOD'; end if;
  select count(*) into v_approved from public.qz_questions where contest_id = new.contest_id and approved;
  if v_approved < 5 or v_approved > 20 then raise exception 'ATTEMPT_QUESTION_COUNT'; end if;
  new.started_at := now();      -- 시작 시각은 언제나 DB 시각
  new.submitted_at := null;
  new.score := null;
  new.is_late := false;
  new.leave_count := 0;
  return new;
end $$;

drop trigger if exists qz_guard_attempt_insert on public.qz_attempts;
create trigger qz_guard_attempt_insert before insert on public.qz_attempts
  for each row execute function public.qz_guard_attempt_insert();

-- =========================================================
-- 4. search_path 고정 (지적 4·5)
-- =========================================================
alter function public.qz_guard_profile()  set search_path = '';
alter function public.qz_guard_contest()  set search_path = '';
alter function public.qz_guard_question() set search_path = '';
alter function public.qz_guard_attempt()  set search_path = '';
alter function public.qz_guard_response() set search_path = '';
alter function public.qz_submit_attempt(uuid, uuid, jsonb) set search_path = '';
alter function public.qz_add_leave(uuid, uuid) set search_path = '';

-- =========================================================
-- 5. 새 함수의 실행 권한 회수 (public 스키마 기본 권한이 anon·authenticated에 자동으로 줌)
-- =========================================================
revoke execute on function public.qz_check_question_approval()   from public, anon, authenticated;
revoke execute on function public.qz_unapprove_on_source_change() from public, anon, authenticated;
revoke execute on function public.qz_guard_attempt_insert()       from public, anon, authenticated;
