-- 로컬 PGlite 테스트용 Supabase 최소 환경.
-- Supabase 에 기본으로 있는 auth.users 테이블과 anon / authenticated / service_role 역할을 흉내 낸다.
-- 실제 Supabase 프로젝트에서는 실행하지 않는다.

create schema if not exists auth;

create table if not exists auth.users (
  instance_id         uuid,
  id                  uuid primary key,
  aud                 varchar(255),
  role                varchar(255),
  email               varchar(255),
  raw_app_meta_data   jsonb,
  raw_user_meta_data  jsonb,
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end;
$$;

-- Supabase 기본 설정처럼 public 스키마 사용 권한은 열어 두고, 테이블/함수 권한은 schema.sql 이 정리한다.
grant usage on schema public to anon, authenticated, service_role;
