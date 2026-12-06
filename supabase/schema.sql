-- =============================================================================
-- TimeSync PostgreSQL schema (Supabase)
--
-- 규칙 요약
--   * unavailable_hours: "불가능한 시각"을 0~23 정수 배열(smallint[])로 저장한다.
--   * day_of_week: 0=월, 1=화, ... 6=일 (ISO 요일 - 1).
--   * 주간 템플릿 적용은 is_overridden = false 인 날짜만 갱신한다.
--     (p_force_overwrite = true 일 때만 수동 수정 날짜까지 덮어쓴다.)
--   * anon / authenticated 의 직접 테이블·함수 접근은 REVOKE 로 차단하고,
--     server/ 가 service_role(SUPABASE_SECRET_KEY)로만 접근한다.
--
-- 이 파일은 여러 번 실행해도 안전하도록(idempotent) 작성했다.
-- 전제: auth.users 테이블과 anon / authenticated / service_role 역할이 존재한다.
--       (Supabase에는 기본 제공, 로컬 PGlite 테스트에서는 shim으로 만든다.)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. 공용 헬퍼 함수
-- -----------------------------------------------------------------------------

-- 시간 배열 검증: NULL 불가, 1차원, 원소는 0~23, 중복 없음 (빈 배열은 허용 = 종일 가능)
create or replace function public.timesync_hours_are_valid(p_hours smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_hours is not null
     and coalesce(array_ndims(p_hours), 1) = 1
     and p_hours <@ '{0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23}'::smallint[]
     and cardinality(p_hours) = (select count(distinct h) from unnest(p_hours) as h);
$$;

-- 초대 코드 생성: 헷갈리는 글자(0 O 1 I L)를 뺀 31자 중 8자. gen_random_uuid() 의 무작위 바이트 사용
create or replace function public.timesync_new_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_code text := '';
begin
  for i in 0..7 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 31) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- updated_at 자동 갱신 트리거 함수
create or replace function public.timesync_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. 테이블
-- -----------------------------------------------------------------------------

-- 1-1. profiles: auth.users.id 와 동일한 UUID 사용
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  name        text not null default '',
  avatar      text,
  provider    text not null default 'email',
  user_type   text not null default 'user',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint profiles_user_type_check check (user_type in ('user', 'admin')),
  constraint profiles_name_length_check check (char_length(name) <= 50)
);

-- 1-2. rooms
create table if not exists public.rooms (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  target_month  text not null,
  owner_id      uuid not null references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint rooms_title_check check (char_length(btrim(title)) between 1 and 100),
  constraint rooms_target_month_check check (target_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

create index if not exists rooms_owner_id_idx on public.rooms (owner_id);

-- 1-3. room_members
create table if not exists public.room_members (
  room_id    uuid not null references public.rooms (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists room_members_user_id_idx on public.room_members (user_id);

-- 1-4. weekly_templates: 사용자별 월~일 반복 불가능 시간
create table if not exists public.weekly_templates (
  id                 uuid primary key default gen_random_uuid(),
  room_id            uuid not null,
  user_id            uuid not null,
  day_of_week        smallint not null,
  unavailable_hours  smallint[] not null default '{}',
  constraint weekly_templates_member_fk
    foreign key (room_id, user_id) references public.room_members (room_id, user_id) on delete cascade,
  constraint weekly_templates_unique_day unique (room_id, user_id, day_of_week),
  constraint weekly_templates_day_of_week_check check (day_of_week between 0 and 6),
  constraint weekly_templates_unavailable_hours_check check (public.timesync_hours_are_valid(unavailable_hours))
);

-- 1-5. daily_schedules: 날짜별 실제 불가능 시간
create table if not exists public.daily_schedules (
  id                 uuid primary key default gen_random_uuid(),
  room_id            uuid not null,
  user_id            uuid not null,
  schedule_date      date not null,
  unavailable_hours  smallint[] not null default '{}',
  is_overridden      boolean not null default false,
  updated_at         timestamptz not null default now(),
  constraint daily_schedules_member_fk
    foreign key (room_id, user_id) references public.room_members (room_id, user_id) on delete cascade,
  constraint daily_schedules_unique_date unique (room_id, user_id, schedule_date),
  constraint daily_schedules_unavailable_hours_check check (public.timesync_hours_are_valid(unavailable_hours))
);

create index if not exists daily_schedules_room_date_idx on public.daily_schedules (room_id, schedule_date);

-- 1-6. comments: 날짜별 팀원 코멘트
create table if not exists public.comments (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid not null,
  user_id        uuid not null,
  schedule_date  date not null,
  content        text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint comments_member_fk
    foreign key (room_id, user_id) references public.room_members (room_id, user_id) on delete cascade,
  constraint comments_content_check check (char_length(btrim(content)) between 1 and 500)
);

create index if not exists comments_room_date_idx on public.comments (room_id, schedule_date);

-- 시안처럼 날짜당 한 사람에 코멘트 1개 (다시 쓰면 덮어쓰기: upsert 대상)
create unique index if not exists comments_one_per_member_date
  on public.comments (room_id, user_id, schedule_date);

-- 1-7. (3단계) 초대 코드 · 최대 인원 · 방별 닉네임 · 일정 확정
--   이미 만든 프로젝트에서도 이 파일을 다시 실행하면 컬럼이 추가된다(멱등).
alter table public.rooms add column if not exists invite_code text;
alter table public.rooms add column if not exists max_members smallint;
update public.rooms set invite_code = public.timesync_new_invite_code() where invite_code is null;
alter table public.rooms alter column invite_code set default public.timesync_new_invite_code();
alter table public.rooms alter column invite_code set not null;
create unique index if not exists rooms_invite_code_key on public.rooms (invite_code);

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'rooms_invite_code_check') then
    alter table public.rooms
      add constraint rooms_invite_code_check check (invite_code ~ '^[A-HJKMNP-Z2-9]{8}$');
  end if;
  -- NULL = 인원 제한 없음
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'rooms_max_members_check') then
    alter table public.rooms
      add constraint rooms_max_members_check check (max_members is null or max_members between 2 and 100);
  end if;
end;
$$;

-- 방마다 다르게 보이는 이름. NULL 이면 profiles.name 을 쓴다.
alter table public.room_members add column if not exists nickname text;
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'room_members_nickname_check') then
    alter table public.room_members
      add constraint room_members_nickname_check
      check (nickname is null or char_length(btrim(nickname)) between 1 and 30);
  end if;
end;
$$;

-- 방장이 확정한 일정: 날짜 + [start_hour, end_hour) 구간. 한 방에 여러 개 가능
create table if not exists public.room_confirmations (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete cascade,
  confirm_date  date not null,
  start_hour    smallint not null,
  end_hour      smallint not null,
  note          text,
  created_by    uuid not null references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  constraint room_confirmations_hours_check
    check (start_hour between 0 and 23 and end_hour between 1 and 24 and end_hour > start_hour),
  constraint room_confirmations_note_check check (note is null or char_length(note) <= 200),
  constraint room_confirmations_unique_slot unique (room_id, confirm_date, start_hour)
);

create index if not exists room_confirmations_room_idx on public.room_confirmations (room_id, confirm_date);

-- -----------------------------------------------------------------------------
-- 2. updated_at 자동 갱신 트리거
-- -----------------------------------------------------------------------------
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.timesync_set_updated_at();

drop trigger if exists rooms_set_updated_at on public.rooms;
create trigger rooms_set_updated_at
  before update on public.rooms
  for each row execute function public.timesync_set_updated_at();

drop trigger if exists daily_schedules_set_updated_at on public.daily_schedules;
create trigger daily_schedules_set_updated_at
  before update on public.daily_schedules
  for each row execute function public.timesync_set_updated_at();

drop trigger if exists comments_set_updated_at on public.comments;
create trigger comments_set_updated_at
  before update on public.comments
  for each row execute function public.timesync_set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. auth.users 가입 시 profiles 자동 생성
--    * 트리거는 auth 스키마 쪽(supabase_auth_admin)에서 실행되므로 security definer.
--    * user_type 은 메타데이터 값과 무관하게 항상 'user' 로 강제한다.
-- -----------------------------------------------------------------------------
create or replace function public.handle_timesync_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_app_meta jsonb := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  v_name text;
begin
  v_name := coalesce(
    nullif(btrim(v_meta ->> 'name'), ''),
    nullif(btrim(v_meta ->> 'full_name'), ''),
    nullif(btrim(v_meta ->> 'nickname'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    ''
  );

  insert into public.profiles (id, email, name, avatar, provider, user_type, is_active)
  values (
    new.id,
    new.email,
    left(v_name, 50),
    coalesce(v_meta ->> 'avatar_url', v_meta ->> 'picture'),
    coalesce(nullif(v_app_meta ->> 'provider', ''), 'email'),
    'user',
    true
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_timesync on auth.users;
create trigger on_auth_user_created_timesync
  after insert on auth.users
  for each row execute function public.handle_timesync_new_user();

-- -----------------------------------------------------------------------------
-- 4. 트랜잭션 RPC
--    plpgsql 함수 본문은 하나의 트랜잭션 안에서 실행되므로, 중간에 오류가 나면
--    템플릿 저장과 날짜 갱신이 함께 롤백된다.
-- -----------------------------------------------------------------------------

-- 4-0. 방 생성 + 방장 자동 참여 (둘 중 하나라도 실패하면 함께 롤백)
--   초대 코드는 rooms.invite_code (8자리, 기본값으로 자동 생성).
--   p_max_members: NULL = 인원 제한 없음
drop function if exists public.create_timesync_room(uuid, text, text);
create or replace function public.create_timesync_room(
  p_owner_id uuid,
  p_title text,
  p_target_month text,
  p_max_members smallint default null
)
returns public.rooms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_room public.rooms;
begin
  if p_owner_id is null or p_title is null or p_target_month is null then
    raise exception 'p_owner_id, p_title and p_target_month are required' using errcode = '22004';
  end if;

  insert into public.rooms (title, target_month, owner_id, max_members)
  values (btrim(p_title), p_target_month, p_owner_id, p_max_members)
  returning * into v_room;

  insert into public.room_members (room_id, user_id)
  values (v_room.id, p_owner_id);

  return v_room;
end;
$$;

-- 4-0b. 초대 코드로 입장 (정원 확인과 입장을 한 트랜잭션에서)
--   방 행을 FOR UPDATE 로 잠가서 두 사람이 동시에 들어와도 max_members 를 넘지 않는다.
--   status: 'joined' | 'already_member' | 'full' | 'not_found'
create or replace function public.join_timesync_room(
  p_invite_code text,
  p_user_id uuid
)
returns table (room_id uuid, status text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_room public.rooms;
  v_count integer;
begin
  select * into v_room
  from public.rooms r
  where r.invite_code = upper(btrim(p_invite_code))
  for update;

  if not found then
    return query select null::uuid, 'not_found'::text;
    return;
  end if;

  if exists (
    select 1 from public.room_members m where m.room_id = v_room.id and m.user_id = p_user_id
  ) then
    return query select v_room.id, 'already_member'::text;
    return;
  end if;

  if v_room.max_members is not null then
    select count(*) into v_count from public.room_members m where m.room_id = v_room.id;
    if v_count >= v_room.max_members then
      return query select v_room.id, 'full'::text;
      return;
    end if;
  end if;

  insert into public.room_members (room_id, user_id) values (v_room.id, p_user_id);
  return query select v_room.id, 'joined'::text;
end;
$$;

-- 4-0c. 초대 코드 다시 만들기 (예전 코드·링크는 더 이상 쓸 수 없다). 충돌 시 몇 번 재시도
create or replace function public.regenerate_timesync_invite_code(p_room_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
begin
  for attempt in 1..5 loop
    begin
      update public.rooms
      set invite_code = public.timesync_new_invite_code()
      where id = p_room_id
      returning invite_code into v_code;
      if not found then
        raise exception 'room % not found', p_room_id using errcode = 'P0002';
      end if;
      return v_code;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;
  return v_code;
end;
$$;

-- 4-1. 주간 템플릿 저장 + 대상 월 daily_schedules 일괄 적용
--   p_templates 예시: [{"day_of_week": 0, "unavailable_hours": [12,13,14]}, ...]
--   p_target_month 를 생략하면 방의 target_month 를 사용한다.
--   반환: {"target_month", "template_count", "applied_count", "protected_count"}
create or replace function public.apply_timesync_weekly_template(
  p_room_id uuid,
  p_user_id uuid,
  p_templates jsonb,
  p_force_overwrite boolean default false,
  p_target_month text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_room_month text;
  v_target_month text;
  v_month_start date;
  v_month_end date;
  v_template_count integer := 0;
  v_applied_count integer := 0;
  v_protected_count integer := 0;
begin
  if p_room_id is null or p_user_id is null then
    raise exception 'p_room_id and p_user_id are required' using errcode = '22004';
  end if;

  if p_templates is null or jsonb_typeof(p_templates) <> 'array' then
    raise exception 'p_templates must be a JSON array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_templates) as e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'day_of_week') is distinct from 'number'
       or jsonb_typeof(e -> 'unavailable_hours') is distinct from 'array'
  ) then
    raise exception 'each template needs numeric day_of_week and array unavailable_hours'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_templates) as e
    group by e ->> 'day_of_week'
    having count(*) > 1
  ) then
    raise exception 'duplicate day_of_week in p_templates' using errcode = '22023';
  end if;

  select r.target_month into v_room_month
  from public.rooms as r
  where r.id = p_room_id;

  if not found then
    raise exception 'room % not found', p_room_id using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.room_members as m
    where m.room_id = p_room_id and m.user_id = p_user_id
  ) then
    raise exception 'user is not a member of this room' using errcode = '42501';
  end if;

  v_target_month := coalesce(p_target_month, v_room_month);
  if v_target_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid target month: %', v_target_month using errcode = '22007';
  end if;

  v_month_start := to_date(v_target_month || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  -- (1) 템플릿 저장. 범위를 벗어난 시간/요일은 CHECK 제약조건(23514)으로 거부된다.
  insert into public.weekly_templates as wt (room_id, user_id, day_of_week, unavailable_hours)
  select
    p_room_id,
    p_user_id,
    (e ->> 'day_of_week')::smallint,
    array(
      select h::smallint
      from jsonb_array_elements_text(e -> 'unavailable_hours') as h
      order by 1
    )
  from jsonb_array_elements(p_templates) as e
  on conflict (room_id, user_id, day_of_week)
  do update set unavailable_hours = excluded.unavailable_hours;

  get diagnostics v_template_count = row_count;

  -- (2) 보호되어 건너뛸 날짜 수 (수동 수정 + 강제 아님)
  if not coalesce(p_force_overwrite, false) then
    select count(*) into v_protected_count
    from public.daily_schedules as s
    join public.weekly_templates as t
      on t.room_id = s.room_id
     and t.user_id = s.user_id
     and t.day_of_week = extract(isodow from s.schedule_date)::integer - 1
    where s.room_id = p_room_id
      and s.user_id = p_user_id
      and s.schedule_date between v_month_start and v_month_end
      and s.is_overridden;
  end if;

  -- (3) 대상 월의 날짜에 템플릿 적용. is_overridden = true 인 날짜는 강제일 때만 덮어쓴다.
  insert into public.daily_schedules as ds (room_id, user_id, schedule_date, unavailable_hours, is_overridden)
  select p_room_id, p_user_id, d::date, t.unavailable_hours, false
  from generate_series(v_month_start::timestamp, v_month_end::timestamp, interval '1 day') as d
  join public.weekly_templates as t
    on t.room_id = p_room_id
   and t.user_id = p_user_id
   and t.day_of_week = extract(isodow from d)::integer - 1
  on conflict (room_id, user_id, schedule_date)
  do update set
    unavailable_hours = excluded.unavailable_hours,
    is_overridden = false
  where coalesce(p_force_overwrite, false) or not ds.is_overridden;

  get diagnostics v_applied_count = row_count;

  return jsonb_build_object(
    'target_month', v_target_month,
    'template_count', v_template_count,
    'applied_count', v_applied_count,
    'protected_count', v_protected_count
  );
end;
$$;

-- 4-2. 특정 날짜 일정 수정 (항상 is_overridden = true 로 기록)
create or replace function public.upsert_timesync_daily_schedule(
  p_room_id uuid,
  p_user_id uuid,
  p_schedule_date date,
  p_unavailable_hours smallint[]
)
returns public.daily_schedules
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.daily_schedules;
begin
  if p_room_id is null or p_user_id is null or p_schedule_date is null or p_unavailable_hours is null then
    raise exception 'p_room_id, p_user_id, p_schedule_date and p_unavailable_hours are required'
      using errcode = '22004';
  end if;

  if not exists (
    select 1 from public.room_members as m
    where m.room_id = p_room_id and m.user_id = p_user_id
  ) then
    raise exception 'user is not a member of this room' using errcode = '42501';
  end if;

  insert into public.daily_schedules as ds (room_id, user_id, schedule_date, unavailable_hours, is_overridden)
  values (
    p_room_id,
    p_user_id,
    p_schedule_date,
    array(select h from unnest(p_unavailable_hours) as h order by h),
    true
  )
  on conflict (room_id, user_id, schedule_date)
  do update set
    unavailable_hours = excluded.unavailable_hours,
    is_overridden = true
  returning ds.* into v_row;

  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Row Level Security + 권한
--    RLS 는 켜되 정책은 만들지 않는다 → anon/authenticated 는 아무것도 볼 수 없다.
--    service_role 은 Supabase 에서 BYPASSRLS 이므로 server/ 만 접근 가능하다.
-- -----------------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.rooms            enable row level security;
alter table public.room_members     enable row level security;
alter table public.weekly_templates enable row level security;
alter table public.daily_schedules  enable row level security;
alter table public.comments         enable row level security;
alter table public.room_confirmations enable row level security;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.timesync_hours_are_valid(smallint[]) to service_role;
grant execute on function public.timesync_new_invite_code() to service_role;
grant execute on function public.create_timesync_room(uuid, text, text, smallint) to service_role;
grant execute on function public.join_timesync_room(text, uuid) to service_role;
grant execute on function public.regenerate_timesync_invite_code(uuid) to service_role;
grant execute on function public.apply_timesync_weekly_template(uuid, uuid, jsonb, boolean, text) to service_role;
grant execute on function public.upsert_timesync_daily_schedule(uuid, uuid, date, smallint[]) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Realtime (Supabase 환경에서만 적용, 로컬 PGlite 에서는 건너뜀)
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array['daily_schedules', 'comments', 'room_members', 'room_confirmations'] loop
      if not exists (
        select 1 from pg_catalog.pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;
