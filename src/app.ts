import cors, { type CorsOptions } from 'cors';
import express, { type Express } from 'express';

import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import { apiRouter } from './routes';

const DEFAULT_CLIENT_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];

export function getAllowedOrigins(raw = process.env.CLIENT_ORIGIN): string[] {
  const origins = (raw ?? '')
    .split(',')
    // 'https://x.vercel.app/' 처럼 끝에 / 를 붙여도 브라우저 Origin 과 맞도록 제거
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);
  return origins.length > 0 ? origins : DEFAULT_CLIENT_ORIGINS;
}

export function createApp(): Express {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  const corsOptions: CorsOptions = {
    origin(origin, callback) {
      // origin 이 없는 요청(curl, 서버 간 호출)은 허용, 브라우저는 허용 목록만 통과
      callback(null, !origin || allowedOrigins.includes(origin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  };

  app.disable('x-powered-by');
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
