/**
 * PGlite(임베디드 PostgreSQL)로 supabase/schema.sql 을 실제 실행해 검증한다.
 * 실행: node --import tsx --test tests/schema.postgres.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

// PGlite는 ESM/CJS 타입을 따로 제공한다. `import type`(CJS 쪽)과 `await import()`(ESM 쪽)를
// 섞으면 #private 필드 때문에 서로 다른 타입이 되므로, 타입도 dynamic import 결과에서 꺼낸다.
async function loadPGlite() {
  const { PGlite } = await import('@electric-sql/pglite');
  return PGlite;
}
type PGlite = InstanceType<Awaited<ReturnType<typeof loadPGlite>>>;

const ROOT = path.resolve(__dirname, '..');
const SHIM_SQL = path.join(ROOT, 'tests', 'fixtures', 'supabase-shim.sql');
const SCHEMA_SQL = path.join(ROOT, 'supabase', 'schema.sql');
const SEED_SQL = path.join(ROOT, 'supabase', 'seed.sql');

const CHECK_VIOLATION = '23514';

interface DailyRow {
  schedule_date: string;
  unavailable_hours: number[];
  is_overridden: boolean;
}

interface ApplyResult {
  target_month: string;
  template_count: number;
  applied_count: number;
  protected_count: number;
}

async function createDatabase(): Promise<PGlite> {
  const PGliteCtor = await loadPGlite();
  const db = new PGliteCtor();
  await db.exec(await readFile(SHIM_SQL, 'utf8'));
  await db.exec(await readFile(SCHEMA_SQL, 'utf8'));
  return db;
}

function hasPgCode(code: string) {
  return (error: unknown): boolean => {
    assert.equal((error as { code?: string }).code, code, `expected SQLSTATE ${code}, got ${String(error)}`);
    return true;
  };
}

function everyDayTemplate(hours: number[]): string {
  return JSON.stringify(
    Array.from({ length: 7 }, (_, dayOfWeek) => ({ day_of_week: dayOfWeek, unavailable_hours: hours })),
  );
}

async function createUser(db: PGlite, meta: Record<string, unknown> = {}, appMeta: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3::jsonb, $4::jsonb)`,
    [id, `${id.slice(0, 8)}@example.com`, JSON.stringify(meta), JSON.stringify(appMeta)],
  );
  return id;
}

async function createRoomWithMember(db: PGlite, targetMonth = '2026-10') {
  const userId = await createUser(db, { name: '테스터' });
  const {
    rows: [room],
  } = await db.query<{ id: string }>(
    `insert into public.rooms (title, target_month, owner_id) values ('팀플일정', $1, $2) returning id`,
    [targetMonth, userId],
  );
  assert.ok(room);
  await db.query(`insert into public.room_members (room_id, user_id) values ($1, $2)`, [room.id, userId]);
  return { roomId: room.id, userId };
}

async function applyTemplate(db: PGlite, roomId: string, userId: string, templates: string, force = false) {
  const { rows } = await db.query<{ result: ApplyResult }>(
    `select public.apply_timesync_weekly_template($1, $2, $3::jsonb, $4) as result`,
    [roomId, userId, templates, force],
  );
  assert.ok(rows[0]);
  return rows[0].result;
}

async function getDay(db: PGlite, roomId: string, userId: string, date: string): Promise<DailyRow> {
  const { rows } = await db.query<DailyRow>(
    `select schedule_date::text as schedule_date, unavailable_hours, is_overridden
       from public.daily_schedules
      where room_id = $1 and user_id = $2 and schedule_date = $3`,
    [roomId, userId, date],
  );
  assert.ok(rows[0], `daily schedule for ${date} should exist`);
  return rows[0];
}

describe('supabase/schema.sql (PGlite)', () => {
  let db: PGlite;

  before(async () => {
    db = await createDatabase();
  });

  after(async () => {
    await db.close();
  });

  test('schema.sql 은 재실행해도 오류가 없다 (idempotent)', async () => {
    await db.exec(await readFile(SCHEMA_SQL, 'utf8'));
  });

  test('① auth.users 가입 시 profiles 가 자동 생성되고 user_type 은 항상 user 로 강제된다', async () => {
    const id = await createUser(
      db,
      { name: '유지예', user_type: 'admin', avatar_url: 'https://example.com/a.png' },
      { provider: 'google', user_type: 'admin' },
    );

    const { rows } = await db.query<{
      name: string;
      provider: string;
      user_type: string;
      is_active: boolean;
      avatar: string | null;
    }>(`select name, provider, user_type, is_active, avatar from public.profiles where id = $1`, [id]);

    assert.deepEqual(rows[0], {
      name: '유지예',
      provider: 'google',
      user_type: 'user',
      is_active: true,
      avatar: 'https://example.com/a.png',
    });

    // 메타데이터가 비어 있으면 이메일 앞부분을 이름으로, provider 는 email 로 채운다.
    const plainId = await createUser(db);
    const { rows: plain } = await db.query<{ name: string; provider: string }>(
      `select name, provider from public.profiles where id = $1`,
      [plainId],
    );
    assert.deepEqual(plain[0], { name: plainId.slice(0, 8), provider: 'email' });
  });

  test('② 주간 템플릿 재적용 시 is_overridden = true 인 날짜는 보호된다', async () => {
    const { roomId, userId } = await createRoomWithMember(db);

    const first = await applyTemplate(db, roomId, userId, everyDayTemplate([12, 13, 14, 15, 16, 17, 18, 19]));
    assert.equal(first.target_month, '2026-10');
    assert.equal(first.template_count, 7);
    assert.equal(first.applied_count, 31);
    assert.equal(first.protected_count, 0);

    // 우측 상세 패널에서 10월 23일만 수정 → is_overridden = true, 시간은 정렬되어 저장
    await db.query(`select public.upsert_timesync_daily_schedule($1, $2, '2026-10-23', $3::smallint[])`, [
      roomId,
      userId,
      '{10,9}',
    ]);
    assert.deepEqual(await getDay(db, roomId, userId, '2026-10-23'), {
      schedule_date: '2026-10-23',
      unavailable_hours: [9, 10],
      is_overridden: true,
    });

    const second = await applyTemplate(db, roomId, userId, everyDayTemplate([0, 1]));
    assert.equal(second.applied_count, 30);
    assert.equal(second.protected_count, 1);

    assert.deepEqual(await getDay(db, roomId, userId, '2026-10-23'), {
      schedule_date: '2026-10-23',
      unavailable_hours: [9, 10],
      is_overridden: true,
    });
    assert.deepEqual((await getDay(db, roomId, userId, '2026-10-22')).unavailable_hours, [0, 1]);
  });

  test('③ p_force_overwrite = true 이면 수동 수정 날짜도 템플릿으로 덮어쓴다', async () => {
    const { roomId, userId } = await createRoomWithMember(db);

    await applyTemplate(db, roomId, userId, everyDayTemplate([12]));
    await db.query(`select public.upsert_timesync_daily_schedule($1, $2, '2026-10-23', '{20,21}'::smallint[])`, [
      roomId,
      userId,
    ]);

    const forced = await applyTemplate(db, roomId, userId, everyDayTemplate([3, 4]), true);
    assert.equal(forced.applied_count, 31);
    assert.equal(forced.protected_count, 0);

    assert.deepEqual(await getDay(db, roomId, userId, '2026-10-23'), {
      schedule_date: '2026-10-23',
      unavailable_hours: [3, 4],
      is_overridden: false,
    });
  });

  test('요일 매핑: day_of_week 0=월, 6=일 (2026-10-01은 목요일)', async () => {
    const { roomId, userId } = await createRoomWithMember(db);
    await applyTemplate(
      db,
      roomId,
      userId,
      JSON.stringify([
        { day_of_week: 3, unavailable_hours: [8] }, // 목
        { day_of_week: 6, unavailable_hours: [22] }, // 일
      ]),
    );

    assert.deepEqual((await getDay(db, roomId, userId, '2026-10-01')).unavailable_hours, [8]);
    assert.deepEqual((await getDay(db, roomId, userId, '2026-10-04')).unavailable_hours, [22]);

    const { rows } = await db.query<{ count: number }>(
      `select count(*)::int as count from public.daily_schedules where room_id = $1 and user_id = $2`,
      [roomId, userId],
    );
    assert.equal(rows[0]?.count, 9); // 2026년 10월: 목요일 5번(1·8·15·22·29) + 일요일 4번(4·11·18·25)
  });

  test('④ 범위를 벗어난 시간(24 등)은 CHECK 제약조건 에러(23514)로 거부된다', async () => {
    const { roomId, userId } = await createRoomWithMember(db);

    await assert.rejects(
      db.query(
        `insert into public.daily_schedules (room_id, user_id, schedule_date, unavailable_hours)
         values ($1, $2, '2026-10-05', '{24}')`,
        [roomId, userId],
      ),
      hasPgCode(CHECK_VIOLATION),
    );

    await assert.rejects(
      db.query(`select public.upsert_timesync_daily_schedule($1, $2, '2026-10-05', '{-1}'::smallint[])`, [
        roomId,
        userId,
      ]),
      hasPgCode(CHECK_VIOLATION),
    );

    await assert.rejects(
      db.query(`select public.upsert_timesync_daily_schedule($1, $2, '2026-10-05', '{3,3}'::smallint[])`, [
        roomId,
        userId,
      ]),
      hasPgCode(CHECK_VIOLATION),
    );

    await assert.rejects(
      applyTemplate(db, roomId, userId, JSON.stringify([{ day_of_week: 7, unavailable_hours: [1] }])),
      hasPgCode(CHECK_VIOLATION),
    );

    // 한 요일이라도 잘못되면 RPC 전체가 롤백되어 템플릿도 날짜도 남지 않는다 (원자성)
    await assert.rejects(
      applyTemplate(
        db,
        roomId,
        userId,
        JSON.stringify([
          { day_of_week: 0, unavailable_hours: [1, 2] },
          { day_of_week: 1, unavailable_hours: [24] },
        ]),
      ),
      hasPgCode(CHECK_VIOLATION),
    );

    const { rows } = await db.query<{ templates: number; days: number }>(
      `select (select count(*)::int from public.weekly_templates where room_id = $1) as templates,
              (select count(*)::int from public.daily_schedules  where room_id = $1) as days`,
      [roomId],
    );
    assert.deepEqual(rows[0], { templates: 0, days: 0 });
  });

  test('방 멤버가 아니면 RPC 가 42501 로 거부한다', async () => {
    const { roomId } = await createRoomWithMember(db);
    const outsider = await createUser(db);

    await assert.rejects(
      applyTemplate(db, roomId, outsider, everyDayTemplate([1])),
      hasPgCode('42501'),
    );
    await assert.rejects(
      db.query(`select public.upsert_timesync_daily_schedule($1, $2, '2026-10-05', '{1}'::smallint[])`, [
        roomId,
        outsider,
      ]),
      hasPgCode('42501'),
    );
  });

  test('create_timesync_room 은 방을 만들고 방장을 멤버로 추가한다', async () => {
    const ownerId = await createUser(db, { name: '방장' });
    const { rows } = await db.query<{ room: { id: string; title: string; target_month: string; owner_id: string } }>(
      `select to_jsonb(public.create_timesync_room($1, '  팀플일정  ', '2026-11')) as room`,
      [ownerId],
    );
    const room = rows[0]?.room;
    assert.ok(room);
    assert.equal(room.title, '팀플일정');
    assert.equal(room.target_month, '2026-11');
    assert.equal(room.owner_id, ownerId);

    const { rows: members } = await db.query<{ user_id: string }>(
      `select user_id from public.room_members where room_id = $1`,
      [room.id],
    );
    assert.deepEqual(members, [{ user_id: ownerId }]);
  });

  test('create_timesync_room 은 잘못된 월이면 방도 멤버도 남기지 않는다', async () => {
    const ownerId = await createUser(db);
    await assert.rejects(
      db.query(`select public.create_timesync_room($1, '팀플', '2026-13')`, [ownerId]),
      hasPgCode(CHECK_VIOLATION),
    );
    const { rows } = await db.query<{ count: number }>(
      `select count(*)::int as count from public.rooms where owner_id = $1`,
      [ownerId],
    );
    assert.equal(rows[0]?.count, 0);
  });

  test('코멘트는 날짜당 한 사람에 1개이고 upsert 로 덮어쓴다', async () => {
    const { roomId, userId } = await createRoomWithMember(db);
    const insert = `insert into public.comments (room_id, user_id, schedule_date, content) values ($1, $2, '2026-10-23', $3)`;
    await db.query(insert, [roomId, userId, '첫 코멘트']);
    await assert.rejects(db.query(insert, [roomId, userId, '두 번째']), hasPgCode('23505'));

    const { rows } = await db.query<{ content: string; edited: boolean }>(
      `insert into public.comments (room_id, user_id, schedule_date, content)
       values ($1, $2, '2026-10-23', '수정본')
       on conflict (room_id, user_id, schedule_date) do update set content = excluded.content
       returning content, created_at <> updated_at as edited`,
      [roomId, userId],
    );
    assert.deepEqual(rows, [{ content: '수정본', edited: true }]);
  });

  test('updated_at 은 UPDATE 시 자동 갱신된다', async () => {
    const { roomId } = await createRoomWithMember(db);
    await db.query(`update public.rooms set updated_at = '2000-01-01' where id = $1`, [roomId]);
    const { rows } = await db.query<{ recent: boolean }>(
      `select updated_at > now() - interval '1 minute' as recent from public.rooms where id = $1`,
      [roomId],
    );
    assert.equal(rows[0]?.recent, true);
  });

  test('anon / authenticated 권한은 박탈되고 RPC 는 security invoker + 빈 search_path 이다', async () => {
    const { rows } = await db.query<{ role: string; table_select: boolean; rpc_execute: boolean }>(`
      select r as role,
             has_table_privilege(r, 'public.daily_schedules', 'select') as table_select,
             has_function_privilege(r, 'public.apply_timesync_weekly_template(uuid, uuid, jsonb, boolean, text)', 'execute') as rpc_execute
        from unnest(array['anon', 'authenticated', 'service_role']) as r
       order by r
    `);
    assert.deepEqual(rows, [
      { role: 'anon', table_select: false, rpc_execute: false },
      { role: 'authenticated', table_select: false, rpc_execute: false },
      { role: 'service_role', table_select: true, rpc_execute: true },
    ]);

    const { rows: fns } = await db.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(`
      select proname, prosecdef, proconfig
        from pg_proc
       where pronamespace = 'public'::regnamespace
         and proname in (
           'apply_timesync_weekly_template', 'upsert_timesync_daily_schedule', 'create_timesync_room',
           'join_timesync_room', 'regenerate_timesync_invite_code'
         )
       order by proname
    `);
    assert.equal(fns.length, 5);
    for (const fn of fns) {
      assert.equal(fn.prosecdef, false, `${fn.proname} must be security invoker`);
      assert.deepEqual(fn.proconfig, ['search_path=""'], `${fn.proname} must set search_path = ''`);
    }
  });

  // ── 3단계: 초대 코드 · 정원 · 닉네임 · 확정 ─────────────────────────────
  async function createRoomRpc(ownerId: string, maxMembers: number | null = null) {
    const { rows } = await db.query<{ id: string; invite_code: string; max_members: number | null }>(
      `select id, invite_code, max_members from public.create_timesync_room($1, '정원방', '2026-11', $2::smallint)`,
      [ownerId, maxMembers],
    );
    assert.ok(rows[0]);
    return rows[0];
  }

  async function join(code: string, userId: string) {
    const { rows } = await db.query<{ room_id: string | null; status: string }>(
      `select room_id, status from public.join_timesync_room($1, $2)`,
      [code, userId],
    );
    assert.ok(rows[0]);
    return rows[0];
  }

  test('방을 만들면 헷갈리는 글자 없는 8자리 초대 코드가 생긴다', async () => {
    const ownerId = await createUser(db, { name: '방장' });
    const room = await createRoomRpc(ownerId);
    assert.match(room.invite_code, /^[A-HJKMNP-Z2-9]{8}$/);
    assert.equal(room.max_members, null);
  });

  test('join_timesync_room: 소문자·공백 코드 허용, 재입장은 already_member, 없는 코드는 not_found', async () => {
    const ownerId = await createUser(db, { name: '방장' });
    const memberId = await createUser(db, { name: '팀원' });
    const room = await createRoomRpc(ownerId);

    assert.deepEqual(await join(` ${room.invite_code.toLowerCase()} `, memberId), { room_id: room.id, status: 'joined' });
    assert.deepEqual(await join(room.invite_code, memberId), { room_id: room.id, status: 'already_member' });
    assert.deepEqual(await join('ZZZZZZZZ', memberId), { room_id: null, status: 'not_found' });
  });

  test('join_timesync_room: 최대 인원이 차면 full 로 거절하고 멤버를 추가하지 않는다', async () => {
    const ownerId = await createUser(db, { name: '방장' });
    const a = await createUser(db, { name: 'A' });
    const b = await createUser(db, { name: 'B' });
    const room = await createRoomRpc(ownerId, 2);

    assert.equal((await join(room.invite_code, a)).status, 'joined');
    assert.equal((await join(room.invite_code, b)).status, 'full');
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.room_members where room_id = $1`,
      [room.id],
    );
    assert.equal(rows[0]?.n, 2);
  });

  test('regenerate_timesync_invite_code 후 예전 코드로는 입장할 수 없다', async () => {
    const ownerId = await createUser(db, { name: '방장' });
    const memberId = await createUser(db, { name: '팀원' });
    const room = await createRoomRpc(ownerId);
    const { rows } = await db.query<{ code: string }>(`select public.regenerate_timesync_invite_code($1) as code`, [room.id]);
    assert.ok(rows[0]);
    assert.notEqual(rows[0].code, room.invite_code);
    assert.equal((await join(room.invite_code, memberId)).status, 'not_found');
    assert.equal((await join(rows[0].code, memberId)).status, 'joined');
  });

  test('제약: 닉네임 공백 금지, 최대 인원 2~100, 확정 구간은 end > start', async () => {
    const { roomId, userId } = await createRoomWithMember(db);
    await assert.rejects(
      db.query(`update public.room_members set nickname = '   ' where room_id = $1`, [roomId]),
      hasPgCode(CHECK_VIOLATION),
    );
    await assert.rejects(db.query(`update public.rooms set max_members = 1 where id = $1`, [roomId]), hasPgCode(CHECK_VIOLATION));
    await assert.rejects(
      db.query(
        `insert into public.room_confirmations (room_id, confirm_date, start_hour, end_hour, created_by)
         values ($1, '2026-10-23', 18, 18, $2)`,
        [roomId, userId],
      ),
      hasPgCode(CHECK_VIOLATION),
    );
  });

  test('멤버를 내보내면 그 방의 일정도 함께 지워지고, 방을 지우면 확정도 지워진다', async () => {
    const { roomId, userId } = await createRoomWithMember(db);
    const otherId = await createUser(db, { name: '팀원' });
    await db.query(`insert into public.room_members (room_id, user_id) values ($1, $2)`, [roomId, otherId]);
    await db.query(`select public.upsert_timesync_daily_schedule($1, $2, '2026-10-23', '{1,2}')`, [roomId, otherId]);
    await db.query(
      `insert into public.room_confirmations (room_id, confirm_date, start_hour, end_hour, created_by)
       values ($1, '2026-10-23', 16, 18, $2)`,
      [roomId, userId],
    );

    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, otherId]);
    const after1 = await db.query<{ n: number }>(
      `select count(*)::int as n from public.daily_schedules where room_id = $1 and user_id = $2`,
      [roomId, otherId],
    );
    assert.equal(after1.rows[0]?.n, 0);

    await db.query(`delete from public.rooms where id = $1`, [roomId]);
    const after2 = await db.query<{ n: number }>(
      `select count(*)::int as n from public.room_confirmations where room_id = $1`,
      [roomId],
    );
    assert.equal(after2.rows[0]?.n, 0);
  });

  test('seed.sql 은 새 DB에서 두 번 실행해도 성공하고 수동 수정을 보존한다', async () => {
    const seedDb = await createDatabase();
    try {
      const seed = await readFile(SEED_SQL, 'utf8');
      await seedDb.exec(seed);
      await seedDb.exec(seed);

      const { rows } = await seedDb.query<{ profiles: number; hours: number[]; is_overridden: boolean }>(`
        select (select count(*)::int from public.profiles) as profiles, unavailable_hours as hours, is_overridden
          from public.daily_schedules
         where user_id = '11111111-1111-4111-8111-000000000001' and schedule_date = '2026-10-23'
      `);
      assert.deepEqual(rows[0], { profiles: 5, hours: [12, 13, 14, 15, 16, 17], is_overridden: true });
    } finally {
      await seedDb.close();
    }
  });
});
