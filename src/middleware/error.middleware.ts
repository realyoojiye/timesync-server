import type { ErrorRequestHandler, RequestHandler } from 'express';

import { isHttpError } from '../utils/httpError';

export interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ErrorResponseBody = {
    error: { code: 'NOT_FOUND', message: `Route not found: ${req.method} ${req.path}` },
  };
  res.status(404).json(body);
};

interface BodyParserError {
  type?: string;
  status?: number;
}

function asBodyParserError(err: unknown): BodyParserError | null {
  if (typeof err === 'object' && err !== null && 'type' in err) {
    return err as BodyParserError;
  }
  return null;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (isHttpError(err)) {
    const body: ErrorResponseBody = {
      error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
    };
    res.status(err.status).json(body);
    return;
  }

  const parserError = asBodyParserError(err);
  if (parserError?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } });
    return;
  }
  if (parserError?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });
    return;
  }

  console.error('[error]', err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
