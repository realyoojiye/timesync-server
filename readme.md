# TimeSync — Server

> 팀플·모임 일정을 맞추는 웹 서비스 **TimeSync** 의 백엔드 API 서버입니다.

| | 주소 |
|---|---|
| 🌐 서비스 | https://timesync-client.vercel.app |
| 🔌 API 서버 | https://timesync-api.onrender.com (상태 확인: `/health`) |
| 💻 클라이언트 저장소 | `timesync-client` (React + Vite) |
| 📄 API 명세 | [`docs/api.md`](docs/api.md) |

---

## 무엇을 하나요

TimeSync 는 웬투밋(When2meet)처럼 여러 사람의 **안 되는 시간**을 모아 **모두 되는 시간**을 찾아 주는 서비스입니다.
이 서버는 화면(클라이언트)과 데이터베이스(Supabase) 사이에서 다음을 담당합니다.

- **로그인 확인** — 모든 요청의 Supabase 로그인 토큰을 검증하고, 요청 본문의 사용자 ID 는 믿지 않습니다
- **방** — 방 만들기, 8자리 초대 코드로 입장, 최대 인원 제한, 방별 닉네임
- **일정** — 요일별 반복 일정(주간 템플릿)을 한 달에 일괄 적용, 날짜별 개별 수정
- **덮어쓰기 보호** — 날짜를 직접 고쳤다면 주간 템플릿을 다시 적용해도 그 날짜는 바뀌지 않음
- **코멘트** — 날짜마다 멤버별 한 줄 메모
- **방장 기능** — 일정 확정·취소, 방 설정 변경, 초대 코드 재발급, 멤버 내보내기, 방 삭제

## 기술 스택

| 분류 | 사용 |
|---|---|
| 런타임 | Node.js 24, TypeScript 5.9 (strict) |
| 웹 프레임워크 | Express 5 |
| DB · 인증 | Supabase (PostgreSQL + Auth) |
| 테스트 | Jest + Supertest (API), PGlite (SQL 스키마·RPC) |
| 배포 | Render (Free) |

## 구조

```
브라우저 ──▶ Vercel (timesync-client)  ──REST API──▶  Render (이 저장소)  ──▶  Supabase
                         └────────────── 로그인 (Supabase Auth) ─────────────┘
```

```
src/
├─ server.ts            # 서버 시작 (PORT)
├─ app.ts               # Express 앱, CORS, 라우터 연결
├─ config/supabase.ts   # service_role 클라이언트 (서버 전용)
├─ middleware/          # 로그인 확인, 방 멤버/방장 확인, 에러 처리
├─ routes/              # URL ↔ 컨트롤러 연결
├─ controllers/         # 요청 값 검사 → 서비스 호출
├─ services/            # Supabase 조회·저장, RPC 호출
├─ types/api.ts         # API 응답 타입 (클라이언트와 같은 내용 유지)
└─ utils/               # 입력 검사, 에러 변환, 시간 계산
supabase/
├─ schema.sql           # 테이블·RPC·권한 (여러 번 실행해도 안전)
└─ seed.sql             # 예시 데이터 (선택)
tests/                  # API 테스트, SQL 테스트
docs/api.md             # 엔드포인트 명세
```

## 로컬에서 실행하기

**필요한 것:** Node.js 24 이상, Supabase 프로젝트

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
```

`.env` 를 채웁니다.

| 변수 | 설명 |
|---|---|
| `PORT` | 서버 포트 (기본 `3000`) |
| `SUPABASE_URL` | `https://<프로젝트>.supabase.co` |
| `SUPABASE_SECRET_KEY` | Supabase **secret key** (`sb_secret_...`) — 이 서버에서만 사용 |
| `CLIENT_ORIGIN` | 접속을 허용할 클라이언트 주소, 쉼표로 여러 개 |

```bash
npm run dev                 # http://localhost:3000/health → {"status":"ok"}
```

### DB 준비

Supabase → **SQL Editor** 에서 [`supabase/schema.sql`](supabase/schema.sql) 전체를 실행합니다.
여러 번 실행해도 안전하며, 스키마를 바꾼 뒤에는 다시 실행하면 됩니다.

## 명령어

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (파일 저장 시 자동 재시작) |
| `npm run build` | `dist/` 로 빌드 |
| `npm start` | 빌드된 서버 실행 (배포용) |
| `npm run typecheck` | 타입 검사 |
| `npm test` | SQL 테스트 + API 테스트 |

작업을 마치기 전에: `npm run typecheck && npm test && npm run build`

## API 한눈에 보기

모든 `/api/*` 요청에는 `Authorization: Bearer <Supabase access token>` 이 필요합니다. 🔑 = 방장만 가능.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/health` | 서버 상태 (로그인 불필요) |
| GET · PATCH | `/api/me` | 내 프로필 조회 · 기본 이름 변경 |
| GET · POST | `/api/rooms` | 내 방 목록 · 방 만들기 |
| POST | `/api/rooms/join` | 초대 코드로 입장 (정원이 차면 `409 ROOM_FULL`) |
| GET · PATCH🔑 · DELETE🔑 | `/api/rooms/:roomId` | 방 정보 · 설정 변경 · 삭제 |
| POST🔑 | `/api/rooms/:roomId/invite-code` | 초대 코드 재발급 |
| PATCH | `/api/rooms/:roomId/members/me` | 이 방에서 쓸 내 이름 |
| DELETE | `/api/rooms/:roomId/members/:userId` | 나가기 / 내보내기(방장) |
| GET | `/api/rooms/:roomId/schedules?month=` | 한 달 일정 + 날짜별 공통 가능 시간 |
| PUT | `/api/rooms/:roomId/schedules/:date` | 그날 내 일정 수정 (덮어쓰기 보호 대상이 됨) |
| GET · PUT | `/api/rooms/:roomId/weekly-template` | 주간 템플릿 조회 · 저장 후 한 달에 적용 |
| GET · POST · DELETE | `/api/rooms/:roomId/comments` | 날짜별 코멘트 |
| GET · POST🔑 · DELETE🔑 | `/api/rooms/:roomId/confirmations` | 확정된 일정 |

요청·응답 형식과 예시는 [`docs/api.md`](docs/api.md) 에 있습니다.

## 보안 원칙

- `SUPABASE_SECRET_KEY` 는 **이 서버의 환경변수에만** 둡니다. 클라이언트·저장소에는 절대 넣지 않습니다 (`.env` 는 `.gitignore` 로 제외).
- DB 에서 `anon` / `authenticated` 역할의 테이블·RPC 직접 접근을 막아 두었습니다. 데이터는 반드시 이 서버를 거칩니다.
- 사용자는 미들웨어가 검증한 토큰으로만 판단하고, 방 데이터는 멤버만, 관리 기능은 방장만 사용할 수 있습니다.
- 들어오는 값은 컨트롤러에서 검사한 뒤 서비스로 넘깁니다.
- 정원 확인과 입장, 템플릿 적용처럼 여러 단계가 필요한 작업은 PostgreSQL RPC 하나의 트랜잭션으로 처리합니다.

## 배포 (Render)

| 설정 | 값 |
|---|---|
| 종류 | Web Service, Node, Free, Singapore |
| Build Command | `npm install --include=dev && npm run build` |
| Start Command | `npm start` |
| 환경변수 | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `CLIENT_ORIGIN`, `NODE_VERSION=24` |
| Health Check | `/health` |

- `main` 에 push 하면 자동으로 다시 배포됩니다.
- 무료 플랜은 15분 동안 요청이 없으면 잠들고, 다음 첫 요청에 30초~1분이 걸립니다.
- `CLIENT_ORIGIN` 에는 Vercel **고정 주소**를 넣습니다 (예: `https://timesync-client.vercel.app,http://localhost:5173`).

자세한 순서는 [`DEPLOY.md`](DEPLOY.md) 를 보세요.

## 클라이언트와 맞춰야 하는 것

저장소가 나뉘어 있어서 아래는 **직접** 같이 고쳐야 합니다.

- API 응답 모양을 바꾸면 → 이 저장소 `src/types/api.ts` 와 클라이언트 `src/types/api.ts` 를 똑같이
- 엔드포인트를 추가·변경하면 → 두 저장소의 `docs/api.md` 를 함께 수정

## 문제 해결

| 증상 | 확인할 곳 |
|---|---|
| 클라이언트에 CORS 에러 | `CLIENT_ORIGIN` 이 사이트 주소와 정확히 같은지 |
| `Failed to ...` (500) | 서버 로그의 `[supabase]` 줄 → 대부분 `schema.sql` 재실행으로 해결 |
| `401` 로그인 만료 | `SUPABASE_URL` / `SUPABASE_SECRET_KEY` 확인 후 서버 재시작 |
| Render 주소가 `Not Found` | 서비스가 Live 인지, 서비스 화면에 있는 실제 주소인지 |
