// The only file that opens database connections.
import { readFile } from 'node:fs/promises';
import pg from 'pg';

// Return DATE columns as plain text ("2026-12-22"). The default turns them into
// a JavaScript Date, which can show the wrong day in another time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

const SCHEMA_LOCK = 413; // any fixed number, the same in every copy of the app

export function createDb(connectionString) {
  const pool = connectionString
    ? new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000 })
    : null;
  // Without this listener, a database restart would crash the whole app.
  pool?.on('error', (err) => console.error('database connection lost:', err.message));

  let schema = null;

  /** Run several queries as one unit: all of them are saved, or none. */
  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async function createSchema() {
    // The path is fixed, it does not come from a visitor.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    await transaction(async (client) => {
      // Several copies may start together. The lock lets them in one at a time.
      await client.query('SELECT pg_advisory_xact_lock($1)', [SCHEMA_LOCK]);
      await client.query(sql);
    });
  }

  return {
    query: (text, values) => pool.query(text, values),
    transaction,

    /** Throws if the database cannot be used. Creates the tables the first time. */
    async ready() {
      if (!pool) throw new Error('DATABASE_URL is not set');
      schema ??= createSchema();
      try {
        await schema;
      } catch (err) {
        schema = null; // try again at the next request
        throw err;
      }
      await pool.query('SELECT 1');
    },

    close: () => pool?.end(),
  };
}
