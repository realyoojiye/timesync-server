export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown): HttpError =>
  new HttpError(400, 'BAD_REQUEST', message, details);

export const unauthorized = (message = 'Authentication required'): HttpError =>
  new HttpError(401, 'UNAUTHORIZED', message);

export const forbidden = (message = 'Forbidden'): HttpError => new HttpError(403, 'FORBIDDEN', message);

export const notFound = (message = 'Not found'): HttpError => new HttpError(404, 'NOT_FOUND', message);

export const conflict = (message: string, code = 'CONFLICT', details?: unknown): HttpError =>
  new HttpError(409, code, message, details);

export const internalError = (message = 'Internal server error', details?: unknown): HttpError =>
  new HttpError(500, 'INTERNAL_ERROR', message, details);

export function isHttpError(value: unknown): value is HttpError {
  return value instanceof HttpError;
}
