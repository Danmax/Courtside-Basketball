// Passenger discovers the HTTP listener while loading this CommonJS entry.
// Initialize ES modules and the database behind that synchronous listener.
const http = require('node:http');
const { syncBuiltinESMExports } = require('node:module');
const { resolve } = require('node:path');
syncBuiltinESMExports();

let database;
const application = Promise.all([
  import('./server/config.js'), import('./server/database.js'), import('./server/http.js'),
]).then(async ([{ serverConfig }, { createDatabase }, { createAppHandler }]) => {
  const config = serverConfig();
  database = createDatabase(config.database);
  await database.initialize();
  console.log('Courtside application initialized');
  return createAppHandler({ database, config, directory: resolve(__dirname, 'dist') });
});
let failed = false;
application.catch(error => {
  failed = true;
  console.error(error.code ? `Database startup failed (${error.code}). Check server database settings.` : error.message);
});
const server = http.createServer((req, res) => {
  if (failed) return unavailable(res);
  application.then(handler => handler(req, res)).catch(() => unavailable(res));
});
server.once('request', () => console.log('Courtside HTTP request received'));
function unavailable(res) {
  if (res.destroyed || res.headersSent) return;
  res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: 'Courtside could not start. Check server settings.' }));
}
server.listen(Number(process.env.PORT || 3000), () => console.log('Courtside managed HTTP listener ready'));
let stopping = false;
const close = () => {
  if (stopping) return;
  stopping = true;
  server.close(async () => { await database?.close(); process.exit(0); });
};
process.on('SIGTERM', close);
process.on('SIGINT', close);
