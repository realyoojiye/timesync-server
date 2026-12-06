export type UserType = 'user' | 'admin';

/** isAuthenticated 미들웨어가 Bearer 토큰을 검증한 뒤 req.auth 에 넣는 사용자 정보 */
export interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  userType: UserType;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** 검증된 사용자. 요청 본문의 userId 대신 반드시 이 값을 사용한다. */
      auth?: AuthUser;
      /** requireRoomMember 가 확인한 방 ID */
      roomId?: string;
    }
  }
}
