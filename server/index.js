import { fileURLToPath } from 'node:url';
import { serverConfig } from './config.js';
import { createDatabase } from './database.js';
import { createAppServer } from './http.js';

async function start() {
  const config = serverConfig(), database = createDatabase(config.database);
  await database.initialize();
  const directory = fileURLToPath(new URL('../dist', import.meta.url));
  const server = createAppServer({ database, config, directory });
  server.listen(config.port, () => console.log(`Courtside server ready (${typeof server.address() === 'string' ? 'managed socket' : 'TCP listener'})`));
  let stopping = false;
  const close = () => { if (stopping) return; stopping = true; server.close(async () => { await database.close(); process.exit(0); }); };
  process.on('SIGTERM', close); process.on('SIGINT', close);
}
// Hostinger imports the entry module through its launcher rather than running
// this path as process.argv[1]. Start on import as well as direct execution.
start().catch(error => {
  console.error(error.code ? `Database startup failed (${error.code}). Check server database settings.` : error.message);
  process.exit(1);
});
