-- db/schema.sql — 퀴즈 대회 앱 DB 정의(qz_ 테이블·제약·인덱스·RLS·정책·권한·함수·트리거)
-- Supabase MCP로 2026-12-14 실제 DB에서 내보냄 (프로젝트 ckrhvuvtfzpnazqpgssh)
-- 내보낸 방법: pg_attribute, pg_get_constraintdef, pg_indexes, pg_class.relrowsecurity,
--   pg_policies, pg_class.relacl / pg_proc.proacl, pg_get_functiondef, pg_get_triggerdef 조회 결과를 옮김.
-- 쓰는 법: 빈 Supabase 프로젝트의 SQL Editor에 통째로 붙여 넣고 Run(한 트랜잭션). 이 파일 자체를 빈 DB에서 실행해 본 적은 아직 없음.
-- 주의: public 스키마의 기본 권한(pg_default_acl)이 새 테이블·함수에 anon·authenticated 권한을 자동으로 주므로,
--       5절(테이블)과 7절(함수)에서 만든 뒤 바로 회수함. 이 회수를 빼지 말 것.

begin;

-- =========================================================
-- 1. 테이블 (공고 2.7.3항 이름 + 더한 열, README.md 참고)
-- =========================================================
create table public.qz_profiles (
  user_id      uuid not null,
  display_name text not null,
  role         text not null,
  created_at   timestamp with time zone not null default now()
);

create table public.qz_contests (
  id          uuid not null default gen_random_uuid(),
  setter_id   uuid not null,
  title       text not null,
  starts_at   timestamp with time zone not null,
  ends_at     timestamp with time zone not null,
  source_text text not null default ''::text,
  created_at  timestamp with time zone not null default now()
);

create table public.qz_questions (
  id              uuid not null default gen_random_uuid(),
  contest_id      uuid not null,
  body            text not null,
  choices         text[] not null,
  correct_choice  integer not null,
  approved        boolean not null default false,
  criterion       text not null default ''::text,
  evidence        text not null default ''::text,
  evidence_source text not null default ''::text,
  origin          text not null default 'manual'::text,
  created_at      timestamp with time zone not null default now()
);

create table public.qz_attempts (
  id             uuid not null default gen_random_uuid(),
  contest_id     uuid not null,
  player_id      uuid not null,
  started_at     timestamp with time zone not null default now(),
  submitted_at   timestamp with time zone,
  score          integer,
  is_late        boolean not null default false,
  leave_count    integer not null default 0,
  question_order uuid[] not null,
  choice_orders  jsonb not null
);

create table public.qz_responses (
  attempt_id  uuid not null,
  question_id uuid not null,
  choice      integer not null
);

-- =========================================================
-- 2. 제약 (기본 키 → 유일 → 검사 → 외래 키)
-- =========================================================
alter table public.qz_profiles  add constraint qz_profiles_pkey  primary key (user_id);
alter table public.qz_contests  add constraint qz_contests_pkey  primary key (id);
alter table public.qz_questions add constraint qz_questions_pkey primary key (id);
alter table public.qz_attempts  add constraint qz_attempts_pkey  primary key (id);
alter table public.qz_responses add constraint qz_responses_pkey primary key (attempt_id, question_id);

alter table public.qz_attempts add constraint qz_attempts_one_per_player unique (contest_id, player_id);

alter table public.qz_profiles  add constraint qz_profiles_display_name_check check ((length(btrim(display_name)) > 0));
alter table public.qz_profiles  add constraint qz_profiles_role_check check ((role = ANY (ARRAY['setter'::text, 'player'::text])));
alter table public.qz_contests  add constraint qz_contests_title_check check ((length(btrim(title)) > 0));
alter table public.qz_contests  add constraint qz_contests_duration check ((((ends_at - starts_at) >= '00:06:00'::interval) AND ((ends_at - starts_at) <= '24:00:00'::interval)));
alter table public.qz_questions add constraint qz_questions_body_check check ((length(btrim(body)) > 0));
alter table public.qz_questions add constraint qz_questions_choices_check check ((array_length(choices, 1) = 4));
alter table public.qz_questions add constraint qz_questions_correct_choice_check check (((correct_choice >= 1) AND (correct_choice <= 4)));
alter table public.qz_questions add constraint qz_questions_origin_check check ((origin = ANY (ARRAY['manual'::text, 'ai'::text])));
alter table public.qz_attempts  add constraint qz_attempts_leave_count_check check ((leave_count >= 0));
alter table public.qz_responses add constraint qz_responses_choice_check check (((choice >= 1) AND (choice <= 4)));

alter table public.qz_profiles  add constraint qz_profiles_user_id_fkey      foreign key (user_id)     references auth.users(id)            on delete cascade;
alter table public.qz_contests  add constraint qz_contests_setter_id_fkey    foreign key (setter_id)   references public.qz_profiles(user_id) on delete cascade;
alter table public.qz_questions add constraint qz_questions_contest_id_fkey  foreign key (contest_id)  references public.qz_contests(id)     on delete cascade;
alter table public.qz_attempts  add constraint qz_attempts_contest_id_fkey   foreign key (contest_id)  references public.qz_contests(id)     on delete cascade;
alter table public.qz_attempts  add constraint qz_attempts_player_id_fkey    foreign key (player_id)   references public.qz_profiles(user_id) on delete cascade;
alter table public.qz_responses add constraint qz_responses_attempt_id_fkey  foreign key (attempt_id)  references public.qz_attempts(id)     on delete cascade;
alter table public.qz_responses add constraint qz_responses_question_id_fkey foreign key (question_id) references public.qz_questions(id)    on delete cascade;

-- =========================================================
-- 3. 인덱스 (제약이 만드는 인덱스 말고 따로 만든 것)
-- =========================================================
CREATE INDEX qz_questions_contest_idx ON public.qz_questions USING btree (contest_id);

-- =========================================================
-- 4. RLS: 모두 켬. 정책은 0개(pg_policies 조회 결과 없음) → anon·authenticated는 행을 볼 수 없음.
--    데이터는 서버 코드가 secret 키(service_role)로만 읽고 씀. (CLAUDE.md 절대 규칙 3)
-- =========================================================
alter table public.qz_profiles  enable row level security;
alter table public.qz_contests  enable row level security;
alter table public.qz_questions enable row level security;
alter table public.qz_attempts  enable row level security;
alter table public.qz_responses enable row level security;

-- =========================================================
-- 5. 테이블 권한: 실제 relacl = {postgres=arwdDxtm/postgres, service_role=arwdDxtm/postgres}
-- =========================================================
revoke all on table public.qz_profiles, public.qz_contests, public.qz_questions,
                    public.qz_attempts, public.qz_responses
  from public, anon, authenticated;
grant all on table public.qz_profiles, public.qz_contests, public.qz_questions,
                   public.qz_attempts, public.qz_responses
  to service_role;

-- =========================================================
-- 6. 함수 (pg_get_functiondef 원문)
-- =========================================================
CREATE OR REPLACE FUNCTION public.qz_guard_profile()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.role is distinct from old.role or new.user_id is distinct from old.user_id then
    raise exception 'ROLE_IMMUTABLE';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.qz_guard_contest()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.setter_id is distinct from old.setter_id then
    raise exception 'SETTER_IMMUTABLE';
  end if;
  if old.starts_at <= now() then
    raise exception 'CONTEST_STARTED';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.qz_guard_question()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare v_starts timestamptz;
begin
  select starts_at into v_starts from public.qz_contests
   where id = coalesce(new.contest_id, old.contest_id);
  if v_starts is not null and v_starts <= now() then
    raise exception 'CONTEST_STARTED';
  end if;
  if tg_op = 'UPDATE' and new.contest_id is distinct from old.contest_id then
    raise exception 'CONTEST_IMMUTABLE';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.qz_guard_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if old.submitted_at is not null then
    raise exception 'ALREADY_SUBMITTED';
  end if;
  if new.started_at is distinct from old.started_at
     or new.player_id is distinct from old.player_id
     or new.contest_id is distinct from old.contest_id
     or new.question_order is distinct from old.question_order
     or new.choice_orders is distinct from old.choice_orders then
    raise exception 'ATTEMPT_IMMUTABLE';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.qz_guard_response()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare v_submitted timestamptz;
begin
  select submitted_at into v_submitted from public.qz_attempts
   where id = coalesce(new.attempt_id, old.attempt_id);
  if v_submitted is not null then
    raise exception 'ALREADY_SUBMITTED';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.qz_add_leave(p_attempt_id uuid, p_player_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_count int;
begin
  update public.qz_attempts
     set leave_count = leave_count + 1
   where id = p_attempt_id and player_id = p_player_id and submitted_at is null
  returning leave_count into v_count;
  return v_count;  -- null이면 막힘(남의 응시이거나 이미 제출)
end $function$
;

CREATE OR REPLACE FUNCTION public.qz_submit_attempt(p_attempt_id uuid, p_player_id uuid, p_answers jsonb)
 RETURNS TABLE(score integer, is_late boolean, elapsed integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.qz_attempts;
  v_now timestamptz := now();
  v_late boolean;
  v_score int := 0;
begin
  select * into a from public.qz_attempts
   where id = p_attempt_id and player_id = p_player_id
   for update;
  if not found then raise exception 'ATTEMPT_NOT_FOUND'; end if;
  if a.submitted_at is not null then raise exception 'ALREADY_SUBMITTED'; end if;

  v_late := v_now > a.started_at + interval '300 seconds';

  -- 그 응시의 문항이고, 값이 1~4인 답만 저장
  insert into public.qz_responses (attempt_id, question_id, choice)
  select a.id, e.key::uuid, e.value::int
    from jsonb_each_text(coalesce(p_answers, '{}'::jsonb)) as e
   where e.key = any (a.question_order::text[])
     and e.value ~ '^[1-4]$';

  if not v_late then
    select count(*) into v_score
      from public.qz_responses r
      join public.qz_questions q on q.id = r.question_id
     where r.attempt_id = a.id and r.choice = q.correct_choice;
  end if;

  update public.qz_attempts
     set submitted_at = v_now, score = v_score, is_late = v_late
   where id = a.id;

  return query select v_score, v_late,
    floor(extract(epoch from (v_now - a.started_at)))::int;
end $function$
;

-- =========================================================
-- 7. 함수 실행 권한: 실제 proacl = {postgres=X/postgres, service_role=X/postgres} (7개 모두)
--    qz_guard_* 5개는 2026-12-14 마이그레이션 revoke_guard_execute로 회수한 상태를 반영함.
-- =========================================================
revoke execute on function public.qz_guard_profile()  from public, anon, authenticated;
revoke execute on function public.qz_guard_contest()  from public, anon, authenticated;
revoke execute on function public.qz_guard_question() from public, anon, authenticated;
revoke execute on function public.qz_guard_attempt()  from public, anon, authenticated;
revoke execute on function public.qz_guard_response() from public, anon, authenticated;
revoke execute on function public.qz_add_leave(uuid, uuid)                 from public, anon, authenticated;
revoke execute on function public.qz_submit_attempt(uuid, uuid, jsonb)     from public, anon, authenticated;

grant execute on function public.qz_guard_profile()  to service_role;
grant execute on function public.qz_guard_contest()  to service_role;
grant execute on function public.qz_guard_question() to service_role;
grant execute on function public.qz_guard_attempt()  to service_role;
grant execute on function public.qz_guard_response() to service_role;
grant execute on function public.qz_add_leave(uuid, uuid)             to service_role;
grant execute on function public.qz_submit_attempt(uuid, uuid, jsonb) to service_role;

-- =========================================================
-- 8. 트리거 (pg_get_triggerdef 원문, 5개 모두 enabled = 'O')
-- =========================================================
CREATE TRIGGER qz_guard_profile BEFORE UPDATE ON public.qz_profiles FOR EACH ROW EXECUTE FUNCTION qz_guard_profile();
CREATE TRIGGER qz_guard_contest BEFORE UPDATE ON public.qz_contests FOR EACH ROW EXECUTE FUNCTION qz_guard_contest();
CREATE TRIGGER qz_guard_question BEFORE INSERT OR DELETE OR UPDATE ON public.qz_questions FOR EACH ROW EXECUTE FUNCTION qz_guard_question();
CREATE TRIGGER qz_guard_attempt BEFORE UPDATE ON public.qz_attempts FOR EACH ROW EXECUTE FUNCTION qz_guard_attempt();
CREATE TRIGGER qz_guard_response BEFORE INSERT OR DELETE OR UPDATE ON public.qz_responses FOR EACH ROW EXECUTE FUNCTION qz_guard_response();

commit;
