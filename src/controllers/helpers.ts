import type { Request } from 'express';

import { badRequest, unauthorized } from '../utils/httpError';

/** isAuthenticated 를 거친 요청의 사용자 ID. 요청 본문의 userId 는 절대 쓰지 않는다. */
export function authUserId(req: Request): string {
  if (!req.auth) throw unauthorized();
  return req.auth.id;
}

/** requireRoomMember 를 거친 요청의 방 ID */
export function memberRoomId(req: Request): string {
  if (!req.roomId) throw unauthorized();
  return req.roomId;
}

/** 요청 본문이 JSON 객체인지 확인 */
export function bodyObject(req: Request): Record<string, unknown> {
  const body: unknown = req.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

/** 쿼리스트링 값 하나 (배열로 여러 번 오면 거부) */
export function queryValue(req: Request, key: string): unknown {
  const value: unknown = (req.query as Record<string, unknown>)[key];
  if (Array.isArray(value)) throw badRequest(`${key} must be given once`, { field: key });
  return value;
}
