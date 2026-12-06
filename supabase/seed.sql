-- =============================================================================
-- TimeSync 개발용 시드 데이터 (UI 시안의 "팀플일정" 방, 2026년 10월)
-- schema.sql 실행 후에 실행한다. 여러 번 실행해도 안전하다.
-- auth.users 에 넣으면 가입 트리거가 profiles 를 자동으로 만든다.
-- =============================================================================

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-000000000001', 'authenticated', 'authenticated',
   'jiye@example.com',    '{"provider":"email"}',  '{"name":"유지예"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-000000000002', 'authenticated', 'authenticated',
   'hyoseo@example.com',  '{"provider":"google"}', '{"full_name":"권효서"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-000000000003', 'authenticated', 'authenticated',
   'dayeon@example.com',  '{"provider":"email"}',  '{"name":"이다연"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-000000000004', 'authenticated', 'authenticated',
   'haeun@example.com',   '{"provider":"email"}',  '{"name":"김하은"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-000000000005', 'authenticated', 'authenticated',
   'seonmyung@example.com', '{"provider":"email"}', '{"name":"이선명"}', now(), now())
on conflict (id) do nothing;

insert into public.rooms (id, title, target_month, owner_id)
values ('22222222-2222-4222-8222-000000000001', '팀플일정', '2026-10', '11111111-1111-4111-8111-000000000001')
on conflict (id) do nothing;

insert into public.room_members (room_id, user_id)
select '22222222-2222-4222-8222-000000000001'::uuid, u.id
from (values
  ('11111111-1111-4111-8111-000000000001'::uuid),
  ('11111111-1111-4111-8111-000000000002'::uuid),
  ('11111111-1111-4111-8111-000000000003'::uuid),
  ('11111111-1111-4111-8111-000000000004'::uuid),
  ('11111111-1111-4111-8111-000000000005'::uuid)
) as u(id)
on conflict do nothing;

-- 유지예: 매일 12~19시 불가 (시안의 주간일정)
select public.apply_timesync_weekly_template(
  '22222222-2222-4222-8222-000000000001',
  '11111111-1111-4111-8111-000000000001',
  (select jsonb_agg(jsonb_build_object('day_of_week', d, 'unavailable_hours', '[12,13,14,15,16,17,18,19]'::jsonb))
   from generate_series(0, 6) as d)
);

-- 김하은: 평일 10~18시 알바
select public.apply_timesync_weekly_template(
  '22222222-2222-4222-8222-000000000001',
  '11111111-1111-4111-8111-000000000004',
  (select jsonb_agg(jsonb_build_object('day_of_week', d, 'unavailable_hours', '[10,11,12,13,14,15,16,17,18]'::jsonb))
   from generate_series(0, 4) as d)
);

-- 유지예: 10월 23일만 개별 수정 (12~17시 불가) → is_overridden = true
select public.upsert_timesync_daily_schedule(
  '22222222-2222-4222-8222-000000000001',
  '11111111-1111-4111-8111-000000000001',
  '2026-10-23',
  '{12,13,14,15,16,17}'::smallint[]
);

insert into public.comments (id, room_id, user_id, schedule_date, content)
values
  ('33333333-3333-4333-8333-000000000001', '22222222-2222-4222-8222-000000000001',
   '11111111-1111-4111-8111-000000000004', '2026-10-23', '10시부터 19시 알바인데 조정될 수 있어요..'),
  ('33333333-3333-4333-8333-000000000002', '22222222-2222-4222-8222-000000000001',
   '11111111-1111-4111-8111-000000000001', '2026-10-23', '중간고사 시험이 10시에 끝나요!')
on conflict (id) do nothing;
