import request from 'supertest';

import { createApp, getAllowedOrigins } from '../src/app';
import { setSupabaseAdminForTesting } from '../src/config/supabase';
import { createFakeSupabase, type FakeSupabase, ok, pgError } from './helpers/fakeSupabase';

const USER = '11111111-1111-4111-8111-000000000001';
const OTHER = '11111111-1111-4111-8111-000000000002';
const ROOM = '22222222-2222-4222-8222-000000000001';
const COMMENT = '33333333-3333-4333-8333-000000000001';
const AUTH = { Authorization: 'Bearer test-token' };

const CONFIRMATION = '44444444-4444-4444-8444-000000000001';
const THIRD = '11111111-1111-4111-8111-000000000003';
const CODE = 'K7Q2M9XD';

const roomRow = {
  id: ROOM,
  invite_code: CODE,
  title: '팀플일정',
  target_month: '2026-10',
  owner_id: USER,
  max_members: null,
  created_at: '2026-10-01T00:00:00+00:00',
};

const memberRows = [
  { user_id: USER, joined_at: '2026-10-01T00:00:00+00:00', nickname: null, profile: { name: '유지예', avatar: null } },
  { user_id: OTHER, joined_at: '2026-10-02T00:00:00+00:00', nickname: '효서(발표)', profile: { name: '권효서', avatar: null } },
];

/** getRoomDetail 이 차례로 읽는 rooms → room_members → room_confirmations 응답 */
function queueRoomDetail(room: Record<string, unknown> = roomRow) {
  fake.queue('rooms', ok(room));
  fake.queue('room_members', ok(memberRows));
  fake.queue('room_confirmations', ok([]));
}

/** isAuthenticated + requireRoomMember + requireRoomOwner(방장 = ownerId) 통과 준비 */
function signInAsOwnerCheck(ownerId = USER) {
  signInAsMember();
  fake.queue('rooms', ok({ owner_id: ownerId }));
}

let fake: FakeSupabase;
const app = createApp();

/** isAuthenticated 통과 준비: 토큰 검증 + 활성 프로필 */
function signIn(profile: Record<string, unknown> = {}) {
  fake.setUser({ id: USER });
  fake.queue(
    'profiles',
    ok({ id: USER, email: 'jiye@example.com', name: '유지예', user_type: 'user', is_active: true, ...profile }),
  );
}

/** isAuthenticated + requireRoomMember 통과 준비 */
function signInAsMember() {
  signIn();
  fake.queue('room_members', ok({ room_id: ROOM }));
}

function rpcArgs(fn: string): Record<string, unknown> {
  const call = fake.callsTo(`rpc:${fn}`)[0];
  if (!call) throw new Error(`rpc ${fn} was not called`);
  return call.steps[0]?.args[0] as Record<string, unknown>;
}

beforeEach(() => {
  fake = createFakeSupabase();
  setSupabaseAdminForTesting(fake.client);
});

afterEach(() => {
  setSupabaseAdminForTesting(null);
});

describe('인증 (isAuthenticated)', () => {
  it('토큰이 없으면 401', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('유효하지 않은 토큰이면 401', async () => {
    fake.setUser(null);
    const res = await request(app).get('/api/me').set(AUTH);
    expect(res.status).toBe(401);
  });

  it('비활성 계정이면 403', async () => {
    signIn({ is_active: false });
    const res = await request(app).get('/api/me').set(AUTH);
    expect(res.status).toBe(403);
  });

  it('GET /api/me 는 내 프로필을 camelCase 로 돌려준다', async () => {
    signIn();
    fake.queue(
      'profiles',
      ok({ id: USER, email: 'jiye@example.com', name: '유지예', avatar: null, provider: 'email', user_type: 'user' }),
    );
    const res = await request(app).get('/api/me').set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: USER,
      email: 'jiye@example.com',
      name: '유지예',
      avatar: null,
      provider: 'email',
      userType: 'user',
    });
  });
});

describe('내 프로필 수정 (PATCH /api/me)', () => {
  it('이름을 공백 제거 후 저장하고 프로필을 돌려준다', async () => {
    signIn();
    fake.queue(
      'profiles',
      ok({ id: USER, email: 'jiye@example.com', name: '지예', avatar: null, provider: 'email', user_type: 'user' }),
    );
    const res = await request(app).patch('/api/me').set(AUTH).send({ name: '  지예  ', userId: OTHER });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('지예');

    // 두 번째 profiles 호출이 update — 토큰 사용자 ID 로만, 본문 userId 는 무시
    const update = fake.callsTo('profiles')[1];
    expect(update?.steps).toEqual(
      expect.arrayContaining([
        { method: 'update', args: [{ name: '지예' }] },
        { method: 'eq', args: ['id', USER] },
      ]),
    );
  });

  it.each([[''], ['   '], ['가'.repeat(51)], [123], [undefined]])('잘못된 이름(%p)이면 400', async (name) => {
    signIn();
    const res = await request(app).patch('/api/me').set(AUTH).send({ name });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual({ field: 'name' });
    expect(fake.callsTo('profiles')).toHaveLength(1); // 인증 조회만, update 없음
  });
});

describe('방', () => {
  it('POST /api/rooms 는 본문의 userId 를 무시하고 토큰 사용자로 방을 만든다', async () => {
    signIn();
    fake.queue('rpc:create_timesync_room', ok(roomRow));

    const res = await request(app)
      .post('/api/rooms')
      .set(AUTH)
      .send({ title: ' 팀플일정 ', targetMonth: '2026-10', userId: OTHER });

    expect(res.status).toBe(201);
    expect(rpcArgs('create_timesync_room')).toEqual({
      p_owner_id: USER,
      p_title: '팀플일정',
      p_target_month: '2026-10',
      p_max_members: null,
    });
    expect(res.body).toMatchObject({ id: ROOM, inviteCode: CODE, title: '팀플일정', maxMembers: null, memberCount: 1 });
  });

  it('POST /api/rooms 는 잘못된 월이면 DB 호출 없이 400', async () => {
    signIn();
    const res = await request(app).post('/api/rooms').set(AUTH).send({ title: '팀플', targetMonth: '2026-13' });
    expect(res.status).toBe(400);
    expect(fake.callsTo('rpc:create_timesync_room')).toHaveLength(0);
  });

  it('GET /api/rooms 는 참여 인원 수를 포함한 목록을 돌려준다', async () => {
    signIn();
    fake.queue(
      'room_members',
      ok([{ joined_at: '2026-10-01T00:00:00+00:00', room: roomRow }]),
      ok([{ room_id: ROOM }, { room_id: ROOM }, { room_id: ROOM }]),
    );
    const res = await request(app).get('/api/rooms').set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      expect.objectContaining({ id: ROOM, targetMonth: '2026-10', memberCount: 3, joinedAt: '2026-10-01T00:00:00+00:00' }),
    ]);
  });

  it('POST /api/rooms 는 maxMembers 를 2~100 으로 검사한다', async () => {
    signIn();
    const bad = await request(app).post('/api/rooms').set(AUTH).send({ title: '팀플', targetMonth: '2026-10', maxMembers: 1 });
    expect(bad.status).toBe(400);

    signIn();
    fake.queue('rpc:create_timesync_room', ok({ ...roomRow, max_members: 5 }));
    const res = await request(app).post('/api/rooms').set(AUTH).send({ title: '팀플', targetMonth: '2026-10', maxMembers: 5 });
    expect(res.status).toBe(201);
    expect(rpcArgs('create_timesync_room')).toMatchObject({ p_max_members: 5 });
    expect(res.body.maxMembers).toBe(5);
  });

  it('POST /api/rooms/join 은 형식이 틀린 초대 코드를 DB 호출 없이 400', async () => {
    signIn();
    const res = await request(app).post('/api/rooms/join').set(AUTH).send({ inviteCode: 'abc' });
    expect(res.status).toBe(400);
    expect(fake.callsTo('rpc:join_timesync_room')).toHaveLength(0);
  });

  it('POST /api/rooms/join 은 없는 코드면 404', async () => {
    signIn();
    fake.queue('rpc:join_timesync_room', ok([{ room_id: null, status: 'not_found' }]));
    const res = await request(app).post('/api/rooms/join').set(AUTH).send({ inviteCode: CODE });
    expect(res.status).toBe(404);
  });

  it('POST /api/rooms/join 은 정원이 차면 409 ROOM_FULL', async () => {
    signIn();
    fake.queue('rpc:join_timesync_room', ok([{ room_id: ROOM, status: 'full' }]));
    const res = await request(app).post('/api/rooms/join').set(AUTH).send({ inviteCode: CODE });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ROOM_FULL');
  });

  it('POST /api/rooms/join 은 소문자·하이픈 코드를 정규화해 토큰 사용자로 입장시킨다', async () => {
    signIn();
    fake.queue('rpc:join_timesync_room', ok([{ room_id: ROOM, status: 'joined' }]));
    queueRoomDetail();
    const res = await request(app).post('/api/rooms/join').set(AUTH).send({ inviteCode: ' k7q2-m9xd ', userId: OTHER });

    expect(res.status).toBe(200);
    expect(rpcArgs('join_timesync_room')).toEqual({ p_invite_code: CODE, p_user_id: USER });
    expect(res.body).toMatchObject({ id: ROOM, inviteCode: CODE, confirmations: [] });
    expect(res.body.members).toHaveLength(2);
  });

  it('멤버가 아닌 방은 403', async () => {
    signIn();
    fake.queue('room_members', ok(null));
    const res = await request(app).get(`/api/rooms/${ROOM}`).set(AUTH);
    expect(res.status).toBe(403);
  });

  it('GET /api/rooms/:roomId 는 방 정보, 방별 이름이 적용된 참여인원, 확정 일정을 돌려준다', async () => {
    signInAsMember();
    queueRoomDetail();
    const res = await request(app).get(`/api/rooms/${ROOM}`).set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body.members).toEqual([
      { id: USER, name: '유지예', nickname: null, profileName: '유지예', avatar: null, joinedAt: '2026-10-01T00:00:00+00:00' },
      { id: OTHER, name: '효서(발표)', nickname: '효서(발표)', profileName: '권효서', avatar: null, joinedAt: '2026-10-02T00:00:00+00:00' },
    ]);
    expect(res.body.confirmations).toEqual([]);
  });
});

describe('일정', () => {
  it('GET schedules 는 month 가 없으면 400', async () => {
    signInAsMember();
    const res = await request(app).get(`/api/rooms/${ROOM}/schedules`).set(AUTH);
    expect(res.status).toBe(400);
  });

  it('GET schedules 는 날짜별 공통 가능 시간을 계산해 준다', async () => {
    signInAsMember();
    fake.queue('room_members', ok(memberRows));
    fake.queue(
      'daily_schedules',
      ok([
        { user_id: USER, schedule_date: '2026-10-23', unavailable_hours: [12, 13], is_overridden: true, updated_at: 'x' },
        { user_id: OTHER, schedule_date: '2026-10-23', unavailable_hours: [13, 14], is_overridden: false, updated_at: 'x' },
      ]),
    );

    const res = await request(app).get(`/api/rooms/${ROOM}/schedules?month=2026-10`).set(AUTH);

    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(31);
    const oct23 = res.body.days.find((d: { date: string }) => d.date === '2026-10-23');
    expect(oct23.availableHours).not.toEqual(expect.arrayContaining([12, 13, 14]));
    expect(oct23.availableHours).toHaveLength(21);
    expect(oct23.filledMemberCount).toBe(2);
    const range = fake.callsTo('daily_schedules')[0]?.steps;
    expect(range).toEqual(
      expect.arrayContaining([
        { method: 'gte', args: ['schedule_date', '2026-10-01'] },
        { method: 'lte', args: ['schedule_date', '2026-10-31'] },
      ]),
    );
  });

  it('PUT schedules/:date 는 24 같은 잘못된 시간을 DB 호출 없이 400 으로 거부한다', async () => {
    signInAsMember();
    const res = await request(app)
      .put(`/api/rooms/${ROOM}/schedules/2026-10-23`)
      .set(AUTH)
      .send({ unavailableHours: [12, 24] });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual({ field: 'unavailableHours', invalid: [24] });
    expect(fake.callsTo('rpc:upsert_timesync_daily_schedule')).toHaveLength(0);
  });

  it('PUT schedules/:date 는 시간을 정렬·중복 제거해 내 일정으로 저장한다', async () => {
    signInAsMember();
    fake.queue(
      'rpc:upsert_timesync_daily_schedule',
      ok({ user_id: USER, schedule_date: '2026-10-23', unavailable_hours: [9, 10], is_overridden: true, updated_at: 'x' }),
    );
    const res = await request(app)
      .put(`/api/rooms/${ROOM}/schedules/2026-10-23`)
      .set(AUTH)
      .send({ unavailableHours: [10, 9, 10], userId: OTHER });

    expect(res.status).toBe(200);
    expect(rpcArgs('upsert_timesync_daily_schedule')).toEqual({
      p_room_id: ROOM,
      p_user_id: USER,
      p_schedule_date: '2026-10-23',
      p_unavailable_hours: [9, 10],
    });
    expect(res.body).toEqual({
      userId: USER,
      date: '2026-10-23',
      unavailableHours: [9, 10],
      isOverridden: true,
      updatedAt: 'x',
    });
  });

  it('PUT schedules/:date 는 존재하지 않는 날짜를 400 으로 거부한다', async () => {
    signInAsMember();
    const res = await request(app)
      .put(`/api/rooms/${ROOM}/schedules/2026-02-30`)
      .set(AUTH)
      .send({ unavailableHours: [] });
    expect(res.status).toBe(400);
  });

  it('DB 제약조건 오류(23514)는 400 으로 바뀐다', async () => {
    signInAsMember();
    fake.queue('rpc:upsert_timesync_daily_schedule', pgError('23514'));
    const res = await request(app)
      .put(`/api/rooms/${ROOM}/schedules/2026-10-23`)
      .set(AUTH)
      .send({ unavailableHours: [1] });
    expect(res.status).toBe(400);
  });

  it('GET weekly-template 은 저장 안 된 요일을 빈 배열로 채워 7개를 돌려준다', async () => {
    signInAsMember();
    fake.queue('weekly_templates', ok([{ day_of_week: 2, unavailable_hours: [13, 12] }]));
    const res = await request(app).get(`/api/rooms/${ROOM}/weekly-template`).set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body.templates).toHaveLength(7);
    expect(res.body.templates[2]).toEqual({ dayOfWeek: 2, unavailableHours: [12, 13] });
    expect(res.body.templates[0]).toEqual({ dayOfWeek: 0, unavailableHours: [] });
  });

  it('PUT weekly-template 은 month·forceOverwrite 를 RPC 로 넘기고 결과를 돌려준다', async () => {
    signInAsMember();
    fake.queue(
      'rpc:apply_timesync_weekly_template',
      ok({ target_month: '2026-11', template_count: 1, applied_count: 4, protected_count: 1 }),
    );
    const res = await request(app)
      .put(`/api/rooms/${ROOM}/weekly-template`)
      .set(AUTH)
      .send({ templates: [{ dayOfWeek: 0, unavailableHours: [19, 12] }], month: '2026-11' });

    expect(res.status).toBe(200);
    expect(rpcArgs('apply_timesync_weekly_template')).toEqual({
      p_room_id: ROOM,
      p_user_id: USER,
      p_templates: [{ day_of_week: 0, unavailable_hours: [12, 19] }],
      p_force_overwrite: false,
      p_target_month: '2026-11',
    });
    expect(res.body).toEqual({ targetMonth: '2026-11', templateCount: 1, appliedCount: 4, protectedCount: 1 });
  });

  it('PUT weekly-template 은 요일 중복을 400 으로 거부한다', async () => {
    signInAsMember();
    const res = await request(app)
      .put(`/api/rooms/${ROOM}/weekly-template`)
      .set(AUTH)
      .send({
        templates: [
          { dayOfWeek: 1, unavailableHours: [] },
          { dayOfWeek: 1, unavailableHours: [2] },
        ],
      });
    expect(res.status).toBe(400);
  });
});

describe('코멘트', () => {
  const commentRow = {
    id: COMMENT,
    room_id: ROOM,
    user_id: USER,
    schedule_date: '2026-10-23',
    content: '중간고사 시험이 10시에 끝나요!',
    created_at: '2026-10-20T00:00:00+00:00',
    updated_at: '2026-10-20T00:00:00+00:00',
  };

  it('POST comments 는 처음 쓰면 201 과 작성자 이름을 돌려준다', async () => {
    signInAsMember();
    fake.queue('comments', ok(commentRow));
    fake.queue('room_members', ok([{ ...memberRows[0], nickname: '지예(조장)' }]));
    const res = await request(app)
      .post(`/api/rooms/${ROOM}/comments`)
      .set(AUTH)
      .send({ date: '2026-10-23', content: '  중간고사 시험이 10시에 끝나요!  ' });

    expect(res.status).toBe(201);
    // 작성자 이름은 이 방에서의 이름(닉네임)
    expect(res.body).toMatchObject({ id: COMMENT, authorName: '지예(조장)', content: '중간고사 시험이 10시에 끝나요!' });
    const upsert = fake.callsTo('comments')[0]?.steps.find((s) => s.method === 'upsert');
    expect(upsert?.args[0]).toEqual({
      room_id: ROOM,
      user_id: USER,
      schedule_date: '2026-10-23',
      content: '중간고사 시험이 10시에 끝나요!',
    });
  });

  it('POST comments 는 이미 쓴 날짜면 덮어쓰고 200', async () => {
    signInAsMember();
    fake.queue('comments', ok({ ...commentRow, updated_at: '2026-10-21T00:00:00+00:00' }));
    fake.queue('room_members', ok([memberRows[0]]));
    const res = await request(app)
      .post(`/api/rooms/${ROOM}/comments`)
      .set(AUTH)
      .send({ date: '2026-10-23', content: '수정' });
    expect(res.status).toBe(200);
  });

  it('POST comments 는 빈 내용을 400 으로 거부한다', async () => {
    signInAsMember();
    const res = await request(app).post(`/api/rooms/${ROOM}/comments`).set(AUTH).send({ date: '2026-10-23', content: '   ' });
    expect(res.status).toBe(400);
  });

  it('PATCH 다른 사람 코멘트는 403 이고 수정하지 않는다', async () => {
    signInAsMember();
    fake.queue('comments', ok({ ...commentRow, user_id: OTHER }));
    const res = await request(app).patch(`/api/rooms/${ROOM}/comments/${COMMENT}`).set(AUTH).send({ content: '해킹' });
    expect(res.status).toBe(403);
    expect(fake.callsTo('comments')).toHaveLength(1);
  });

  it('DELETE 내 코멘트는 204', async () => {
    signInAsMember();
    fake.queue('comments', ok(commentRow), ok(null));
    const res = await request(app).delete(`/api/rooms/${ROOM}/comments/${COMMENT}`).set(AUTH);
    expect(res.status).toBe(204);
    const del = fake.callsTo('comments')[1]?.steps;
    expect(del).toEqual(
      expect.arrayContaining([
        { method: 'delete', args: [] },
        { method: 'eq', args: ['user_id', USER] },
      ]),
    );
  });

  it('GET comments 는 date 가 없으면 400', async () => {
    signInAsMember();
    const res = await request(app).get(`/api/rooms/${ROOM}/comments`).set(AUTH);
    expect(res.status).toBe(400);
  });
});

describe('방장 관리', () => {
  it('방장이 아니면 방 설정을 바꿀 수 없다 (403)', async () => {
    signInAsOwnerCheck(OTHER);
    const res = await request(app).patch(`/api/rooms/${ROOM}`).set(AUTH).send({ title: '새 이름' });
    expect(res.status).toBe(403);
    expect(fake.callsTo('rooms')).toHaveLength(1); // owner 조회만, update 없음
  });

  it('PATCH room: 최대 인원을 현재 인원보다 작게 하면 400', async () => {
    signInAsOwnerCheck();
    fake.queue('room_members', ok([{ user_id: USER }, { user_id: OTHER }, { user_id: THIRD }]));
    const res = await request(app).patch(`/api/rooms/${ROOM}`).set(AUTH).send({ maxMembers: 2 });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toMatchObject({ field: 'maxMembers', memberCount: 3 });
  });

  it('PATCH room: 이름·최대 인원 변경 후 방 정보를 돌려준다 (maxMembers: null = 제한 해제)', async () => {
    signInAsOwnerCheck();
    fake.queue('rooms', ok(null)); // update
    queueRoomDetail({ ...roomRow, title: '새 이름' });
    const res = await request(app).patch(`/api/rooms/${ROOM}`).set(AUTH).send({ title: ' 새 이름 ', maxMembers: null });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('새 이름');
    const update = fake.callsTo('rooms')[1]?.steps.find((step) => step.method === 'update');
    expect(update?.args[0]).toEqual({ title: '새 이름', max_members: null });
  });

  it('PATCH room: 바꿀 값이 없으면 400', async () => {
    signInAsOwnerCheck();
    const res = await request(app).patch(`/api/rooms/${ROOM}`).set(AUTH).send({});
    expect(res.status).toBe(400);
  });

  it('POST invite-code: 방장은 새 초대 코드를 받는다', async () => {
    signInAsOwnerCheck();
    fake.queue('rpc:regenerate_timesync_invite_code', ok('NEWC0DE2'));
    queueRoomDetail({ ...roomRow, invite_code: 'NEWCDE23' });
    const res = await request(app).post(`/api/rooms/${ROOM}/invite-code`).set(AUTH);
    expect(res.status).toBe(200);
    expect(rpcArgs('regenerate_timesync_invite_code')).toEqual({ p_room_id: ROOM });
    expect(res.body.inviteCode).toBe('NEWCDE23');
  });

  it('DELETE room: 방장은 방을 지울 수 있다 (204)', async () => {
    signInAsOwnerCheck();
    fake.queue('rooms', ok(null));
    const res = await request(app).delete(`/api/rooms/${ROOM}`).set(AUTH);
    expect(res.status).toBe(204);
  });
});

describe('방별 이름 (닉네임)', () => {
  it('PATCH members/me: 공백 제거 후 내 닉네임만 바꾼다', async () => {
    signInAsMember();
    fake.queue('room_members', ok({ ...memberRows[0], nickname: '조장' }));
    const res = await request(app).patch(`/api/rooms/${ROOM}/members/me`).set(AUTH).send({ nickname: '  조장  ', userId: OTHER });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: USER, name: '조장', nickname: '조장', profileName: '유지예' });
    const steps = fake.callsTo('room_members')[1]?.steps;
    expect(steps).toEqual(
      expect.arrayContaining([
        { method: 'update', args: [{ nickname: '조장' }] },
        { method: 'eq', args: ['user_id', USER] },
      ]),
    );
  });

  it('PATCH members/me: 빈 문자열이면 기본 이름으로 되돌린다 (nickname = null)', async () => {
    signInAsMember();
    fake.queue('room_members', ok(memberRows[0]));
    const res = await request(app).patch(`/api/rooms/${ROOM}/members/me`).set(AUTH).send({ nickname: '' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('유지예');
    const update = fake.callsTo('room_members')[1]?.steps.find((step) => step.method === 'update');
    expect(update?.args[0]).toEqual({ nickname: null });
  });

  it('PATCH members/me: nickname 이 없거나 30자를 넘으면 400', async () => {
    signInAsMember();
    expect((await request(app).patch(`/api/rooms/${ROOM}/members/me`).set(AUTH).send({})).status).toBe(400);
    signInAsMember();
    expect((await request(app).patch(`/api/rooms/${ROOM}/members/me`).set(AUTH).send({ nickname: '가'.repeat(31) })).status).toBe(400);
  });
});

describe('멤버 내보내기 / 나가기', () => {
  it('방장은 다른 멤버를 내보낼 수 있다', async () => {
    signInAsMember();
    fake.queue('rooms', ok({ owner_id: USER }));
    fake.queue('room_members', ok([{ user_id: OTHER }]));
    const res = await request(app).delete(`/api/rooms/${ROOM}/members/${OTHER}`).set(AUTH);
    expect(res.status).toBe(204);
  });

  it('방장이 아니면 다른 사람을 내보낼 수 없다 (403)', async () => {
    signInAsMember();
    fake.queue('rooms', ok({ owner_id: OTHER }));
    const res = await request(app).delete(`/api/rooms/${ROOM}/members/${THIRD}`).set(AUTH);
    expect(res.status).toBe(403);
    expect(fake.callsTo('room_members')).toHaveLength(1);
  });

  it('방장은 나갈 수 없다 (400), 일반 멤버는 스스로 나갈 수 있다 (204)', async () => {
    signInAsMember();
    fake.queue('rooms', ok({ owner_id: USER }));
    expect((await request(app).delete(`/api/rooms/${ROOM}/members/${USER}`).set(AUTH)).status).toBe(400);

    signInAsMember();
    fake.queue('rooms', ok({ owner_id: OTHER }));
    fake.queue('room_members', ok([{ user_id: USER }]));
    expect((await request(app).delete(`/api/rooms/${ROOM}/members/${USER}`).set(AUTH)).status).toBe(204);
  });
});

describe('일정 확정', () => {
  const confirmationRow = {
    id: CONFIRMATION,
    confirm_date: '2026-10-23',
    start_hour: 16,
    end_hour: 18,
    note: '스터디룸 B',
    created_by: USER,
    created_at: '2026-10-20T00:00:00+00:00',
  };

  it('방장이 확정하면 201 과 camelCase 확정 정보를 돌려준다', async () => {
    signInAsOwnerCheck();
    fake.queue('room_confirmations', ok(confirmationRow));
    const res = await request(app)
      .post(`/api/rooms/${ROOM}/confirmations`)
      .set(AUTH)
      .send({ date: '2026-10-23', startHour: 16, endHour: 18, note: ' 스터디룸 B ' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: CONFIRMATION,
      date: '2026-10-23',
      startHour: 16,
      endHour: 18,
      note: '스터디룸 B',
      createdBy: USER,
      createdAt: '2026-10-20T00:00:00+00:00',
    });
    const insert = fake.callsTo('room_confirmations')[0]?.steps.find((step) => step.method === 'insert');
    expect(insert?.args[0]).toEqual({
      room_id: ROOM,
      confirm_date: '2026-10-23',
      start_hour: 16,
      end_hour: 18,
      note: '스터디룸 B',
      created_by: USER,
    });
  });

  it('확정 구간이 잘못되면 400 (endHour <= startHour, 24 초과)', async () => {
    signInAsOwnerCheck();
    expect(
      (await request(app).post(`/api/rooms/${ROOM}/confirmations`).set(AUTH).send({ date: '2026-10-23', startHour: 18, endHour: 18 })).status,
    ).toBe(400);
    signInAsOwnerCheck();
    expect(
      (await request(app).post(`/api/rooms/${ROOM}/confirmations`).set(AUTH).send({ date: '2026-10-23', startHour: 20, endHour: 25 })).status,
    ).toBe(400);
  });

  it('같은 날짜·시작 시각을 또 확정하면 409', async () => {
    signInAsOwnerCheck();
    fake.queue('room_confirmations', pgError('23505'));
    const res = await request(app)
      .post(`/api/rooms/${ROOM}/confirmations`)
      .set(AUTH)
      .send({ date: '2026-10-23', startHour: 16, endHour: 18 });
    expect(res.status).toBe(409);
  });

  it('방장이 아니면 확정할 수 없다 (403)', async () => {
    signInAsOwnerCheck(OTHER);
    const res = await request(app)
      .post(`/api/rooms/${ROOM}/confirmations`)
      .set(AUTH)
      .send({ date: '2026-10-23', startHour: 16, endHour: 18 });
    expect(res.status).toBe(403);
    expect(fake.callsTo('room_confirmations')).toHaveLength(0);
  });

  it('없는 확정을 취소하면 404, 있으면 204', async () => {
    signInAsOwnerCheck();
    fake.queue('room_confirmations', ok([]));
    expect((await request(app).delete(`/api/rooms/${ROOM}/confirmations/${CONFIRMATION}`).set(AUTH)).status).toBe(404);

    signInAsOwnerCheck();
    fake.queue('room_confirmations', ok([{ id: CONFIRMATION }]));
    expect((await request(app).delete(`/api/rooms/${ROOM}/confirmations/${CONFIRMATION}`).set(AUTH)).status).toBe(204);
  });
});

describe('CORS 허용 주소 (CLIENT_ORIGIN)', () => {
  it('쉼표로 나누고 공백·끝의 / 를 정리한다', () => {
    expect(getAllowedOrigins(' https://timesync.vercel.app/ , http://localhost:5173')).toEqual([
      'https://timesync.vercel.app',
      'http://localhost:5173',
    ]);
  });

  it('비어 있으면 로컬 개발 주소를 쓴다', () => {
    expect(getAllowedOrigins('')).toEqual(['http://127.0.0.1:5173', 'http://localhost:5173']);
  });
});
