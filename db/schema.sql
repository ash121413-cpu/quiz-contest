-- db/schema.sql — 마감 판 DB 정의(테이블·제약·정책·함수)
-- 임시본: db/migrations/001_init.sql과 같음. 마감 전에 Supabase MCP로 실제 DB에서 내보낸 정의로 바꿀 예정.

-- 001_init.sql — 퀴즈 대회 앱 테이블, 제약, 접근 제한, 보호 트리거, 서버 전용 함수
-- Supabase 대시보드 → SQL Editor에 통째로 붙여 넣고 Run.
-- 설계: docs/DESIGN.md 2~3절

-- =========================================================
-- 1. 테이블 (공고 2.7.3항의 이름 그대로 + 더한 열)
-- =========================================================
create table if not exists public.qz_profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) > 0),
  role         text not null check (role in ('setter', 'player')),
  created_at   timestamptz not null default now()
);

create table if not exists public.qz_contests (
  id          uuid primary key default gen_random_uuid(),
  setter_id   uuid not null references public.qz_profiles(user_id) on delete cascade,
  title       text not null check (length(btrim(title)) > 0),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  source_text text not null default '',
  created_at  timestamptz not null default now(),
  constraint qz_contests_duration check (
    ends_at - starts_at >= interval '6 minutes'
    and ends_at - starts_at <= interval '24 hours'
  )
);

create table if not exists public.qz_questions (
  id              uuid primary key default gen_random_uuid(),
  contest_id      uuid not null references public.qz_contests(id) on delete cascade,
  body            text not null check (length(btrim(body)) > 0),
  choices         text[] not null check (array_length(choices, 1) = 4),
  correct_choice  int not null check (correct_choice between 1 and 4),
  approved        boolean not null default false,
  criterion       text not null default '',
  evidence        text not null default '',
  evidence_source text not null default '',
  origin          text not null default 'manual' check (origin in ('manual', 'ai')),
  created_at      timestamptz not null default now()
);
create index if not exists qz_questions_contest_idx on public.qz_questions(contest_id);

create table if not exists public.qz_attempts (
  id             uuid primary key default gen_random_uuid(),
  contest_id     uuid not null references public.qz_contests(id) on delete cascade,
  player_id      uuid not null references public.qz_profiles(user_id) on delete cascade,
  started_at     timestamptz not null default now(),
  submitted_at   timestamptz,
  score          int,
  is_late        boolean not null default false,
  leave_count    int not null default 0 check (leave_count >= 0),
  question_order uuid[] not null,
  choice_orders  jsonb not null,
  constraint qz_attempts_one_per_player unique (contest_id, player_id)
);

create table if not exists public.qz_responses (
  attempt_id  uuid not null references public.qz_attempts(id) on delete cascade,
  question_id uuid not null references public.qz_questions(id) on delete cascade,
  choice      int not null check (choice between 1 and 4),
  primary key (attempt_id, question_id)
);

-- =========================================================
-- 2. 접근 제한: RLS 켜기 + 브라우저 역할 권한 회수
--    anon·authenticated용 정책을 일부러 두지 않는다.
--    → publishable 키로는 어떤 행도 읽거나 쓰지 못함.
--    서버는 secret 키(service_role, RLS 우회)로만 접근.
-- =========================================================
alter table public.qz_profiles  enable row level security;
alter table public.qz_contests  enable row level security;
alter table public.qz_questions enable row level security;
alter table public.qz_attempts  enable row level security;
alter table public.qz_responses enable row level security;

revoke all on public.qz_profiles, public.qz_contests, public.qz_questions,
              public.qz_attempts, public.qz_responses
  from anon, authenticated;

-- =========================================================
-- 3. 보호 트리거 (서버 코드에 구멍이 있어도 DB가 한 번 더 막음)
-- =========================================================

-- 3-1. 역할·사용자 변경 금지 (공고 2.1, 2.3-5)
create or replace function public.qz_guard_profile() returns trigger
language plpgsql as $$
begin
  if new.role is distinct from old.role or new.user_id is distinct from old.user_id then
    raise exception 'ROLE_IMMUTABLE';
  end if;
  return new;
end $$;
drop trigger if exists qz_guard_profile on public.qz_profiles;
create trigger qz_guard_profile before update on public.qz_profiles
  for each row execute function public.qz_guard_profile();

-- 3-2. 대회 시작 뒤 대회 정보 변경 금지, 개최자 변경 금지 (공고 2.2-3)
create or replace function public.qz_guard_contest() returns trigger
language plpgsql as $$
begin
  if new.setter_id is distinct from old.setter_id then
    raise exception 'SETTER_IMMUTABLE';
  end if;
  if old.starts_at <= now() then
    raise exception 'CONTEST_STARTED';
  end if;
  return new;
end $$;
drop trigger if exists qz_guard_contest on public.qz_contests;
create trigger qz_guard_contest before update on public.qz_contests
  for each row execute function public.qz_guard_contest();

-- 3-3. 대회 시작 뒤 문항 추가·수정·삭제·승인·승인 취소 금지 (공고 2.2-3)
create or replace function public.qz_guard_question() returns trigger
language plpgsql as $$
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
end $$;
drop trigger if exists qz_guard_question on public.qz_questions;
create trigger qz_guard_question before insert or update or delete on public.qz_questions
  for each row execute function public.qz_guard_question();

-- 3-4. 제출한 응시의 제출 시각·점수·지각 여부·이탈 횟수 변경 금지 (공고 2.2-4, 2.3-5)
create or replace function public.qz_guard_attempt() returns trigger
language plpgsql as $$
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
end $$;
drop trigger if exists qz_guard_attempt on public.qz_attempts;
create trigger qz_guard_attempt before update on public.qz_attempts
  for each row execute function public.qz_guard_attempt();

-- 3-5. 제출한 응시의 답안 추가·수정·삭제 금지 (공고 2.2-4)
create or replace function public.qz_guard_response() returns trigger
language plpgsql as $$
declare v_submitted timestamptz;
begin
  select submitted_at into v_submitted from public.qz_attempts
   where id = coalesce(new.attempt_id, old.attempt_id);
  if v_submitted is not null then
    raise exception 'ALREADY_SUBMITTED';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists qz_guard_response on public.qz_responses;
create trigger qz_guard_response before insert or update or delete on public.qz_responses
  for each row execute function public.qz_guard_response();

-- =========================================================
-- 4. 서버 전용 함수 (service_role만 실행 가능)
-- =========================================================

-- 4-1. 제출: 답 저장 + 채점 + 지각 판정을 한 번에 (공고 2.2-5·6)
create or replace function public.qz_submit_attempt(
  p_attempt_id uuid, p_player_id uuid, p_answers jsonb
) returns table (score int, is_late boolean, elapsed int)
language plpgsql security definer set search_path = public as $$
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
end $$;

-- 4-2. 응시 화면 이탈 횟수 1 증가 (공고 2.2-8)
create or replace function public.qz_add_leave(
  p_attempt_id uuid, p_player_id uuid
) returns int
language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  update public.qz_attempts
     set leave_count = leave_count + 1
   where id = p_attempt_id and player_id = p_player_id and submitted_at is null
  returning leave_count into v_count;
  return v_count;  -- null이면 막힘(남의 응시이거나 이미 제출)
end $$;

revoke all on function public.qz_submit_attempt(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.qz_add_leave(uuid, uuid) from public, anon, authenticated;
grant execute on function public.qz_submit_attempt(uuid, uuid, jsonb) to service_role;
grant execute on function public.qz_add_leave(uuid, uuid) to service_role;
