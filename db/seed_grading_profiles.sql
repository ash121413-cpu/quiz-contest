-- 채점용 계정 5개의 프로필(역할·표시 이름) 넣기 (공고 4.2절 1번)
-- 먼저 Supabase 대시보드 → Authentication → Users → Add user → Create new user 로
-- 아래 이메일 5개를 만든다. 비밀번호는 e-class 쪽지의 값, "Auto Confirm User" 체크.
-- (비밀번호는 이 파일이나 저장소 어디에도 적지 않는다.)
-- 그다음 이 SQL을 SQL Editor에서 실행한다.

insert into public.qz_profiles (user_id, display_name, role)
select u.id, v.display_name, v.role
  from (values
    ('haewoong150+setter1@gmail.com', '출제자1', 'setter'),
    ('haewoong150+setter2@gmail.com', '출제자2', 'setter'),
    ('haewoong150+player1@gmail.com', '응시자1', 'player'),
    ('haewoong150+player2@gmail.com', '응시자2', 'player'),
    ('haewoong150+player3@gmail.com', '응시자3', 'player')
  ) as v(email, display_name, role)
  join auth.users u on lower(u.email) = v.email
on conflict (user_id) do nothing;

-- 확인: 5행, setter 2 / player 3, email_confirmed_at 이 비어 있지 않아야 함
select u.email, u.email_confirmed_at is not null as confirmed, p.display_name, p.role
  from auth.users u join public.qz_profiles p on p.user_id = u.id
 where u.email like 'haewoong150+%'
 order by u.email;
