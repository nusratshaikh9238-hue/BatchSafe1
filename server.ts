import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { startServer } from './backend/app.ts';

export { createApp, startServer } from './backend/app.ts';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startServer().catch((error: unknown) => {
    console.error('BatchSafe startup failed.', error instanceof Error ? error.name : 'UnknownError');
    process.exit(1);
  });
}
