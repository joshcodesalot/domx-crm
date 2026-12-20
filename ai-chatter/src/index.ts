import './env.js';
import { pool } from './db/pool.js';
import { buildServer } from './server.js';
import { startBoss } from './worker.js';

const boss = await startBoss();
const app = await buildServer(boss);
const port = Number(process.env.PORT || 4100);

async function shutdown() {
  await app.close();
  await boss.stop();
  await pool.end();
}

process.on('SIGINT', () => {
  shutdown().finally(() => process.exit(0));
});
process.on('SIGTERM', () => {
  shutdown().finally(() => process.exit(0));
});

await app.listen({ port, host: '127.0.0.1' });
console.log(`AI chatter listening on http://127.0.0.1:${port}`);
console.log(`Operator HQ at http://127.0.0.1:${port}/hq`);
