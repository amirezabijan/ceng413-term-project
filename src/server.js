// Starts the program. All settings come from environment variables.
import { createApp } from './app.js';
import { createDb } from './db.js';
import { seedDemo } from './seed.js';

const PORT = Number(process.env.PORT ?? 8080);
const SHUTDOWN_MS = 20_000;
const RETRY_MS = 3_000;

const db = createDb(process.env.DATABASE_URL);
const server = createApp(db).listen(PORT, () => console.log(`listening on port ${PORT}`));

// The web server starts even if the database is not there yet (/readyz reports it).
// The database may need longer to start than we do, so keep trying.
async function prepareDatabase() {
  try {
    await db.ready();
    if (process.env.SEED_DEMO === 'true') await seedDemo(db);
    console.log('database ready');
  } catch (err) {
    console.error('database not available:', err.message);
    if (process.env.DATABASE_URL) setTimeout(prepareDatabase, RETRY_MS);
  }
}
prepareDatabase();

// Docker and Kubernetes send SIGTERM before they stop a container.
// We finish the open requests first, then close the database.
function stop(signal) {
  console.log(`${signal} received, stopping`);
  setTimeout(() => process.exit(1), SHUTDOWN_MS).unref();
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
}
process.once('SIGTERM', () => stop('SIGTERM'));
process.once('SIGINT', () => stop('SIGINT'));
