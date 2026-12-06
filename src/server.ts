import 'dotenv/config';

import { app } from './app';

const DEFAULT_PORT = 3000;

function resolvePort(raw: string | undefined): number {
  const port = Number(raw ?? DEFAULT_PORT);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
}

const port = resolvePort(process.env.PORT);

const server = app.listen(port, (error?: Error) => {
  if (error) {
    console.error(`[timesync] failed to start on port ${port}`, error);
    process.exit(1);
  }
  console.log(`[timesync] server listening on http://localhost:${port}`);
});

function shutdown(signal: NodeJS.Signals): void {
  console.log(`[timesync] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
