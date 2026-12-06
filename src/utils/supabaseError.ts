import { HttpError, badRequest, conflict, forbidden, internalError, notFound } from './httpError';

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}

/** PostgreSQL SQLSTATE → HTTP 상태 */
const STATUS_BY_SQLSTATE: Record<string, (message: string) => HttpError> = {
  '22004': (m) => badRequest(m), // null_value_not_allowed (RPC 필수 인자)
  '22007': (m) => badRequest(m), // invalid_datetime_format
  '22008': (m) => badRequest(m), // datetime_field_overflow
  '22003': (m) => badRequest(m), // numeric_value_out_of_range
  '22023': (m) => badRequest(m), // invalid_parameter_value
  '22P02': (m) => badRequest(m), // invalid_text_representation
  '23502': (m) => badRequest(m), // not_null_violation
  '23514': (m) => badRequest(m), // check_violation
  '23505': () => conflict('Already exists'), // unique_violation (같은 확정 구간 중복 등)
  '23503': () => forbidden('You are not a member of this room'), // foreign_key_violation (멤버 FK)
  '42501': () => forbidden('You are not a member of this room'), // insufficient_privilege (RPC 멤버 확인)
  P0002: () => notFound('Room not found'), // no_data_found
};

/**
 * Supabase(PostgREST) 오류를 HttpError 로 바꾼다.
 * 알 수 없는 오류는 내부 메시지를 노출하지 않고 500 으로 처리한다.
 */
export function toHttpError(error: unknown, fallbackMessage: string): HttpError {
  if (error instanceof HttpError) return error;

  const pgError = (typeof error === 'object' && error !== null ? error : {}) as PostgrestLikeError;
  const mapper = pgError.code ? STATUS_BY_SQLSTATE[pgError.code] : undefined;
  if (mapper) {
    return mapper(pgError.message ?? fallbackMessage);
  }

  console.error('[supabase]', fallbackMessage, error);
  return internalError(fallbackMessage);
}

/** { data, error } 결과에서 오류가 있으면 던지고 data 를 돌려준다. */
export function unwrap<T>(result: { data: unknown; error: unknown }, fallbackMessage: string): T {
  if (result.error) {
    throw toHttpError(result.error, fallbackMessage);
  }
  return result.data as T;
}
