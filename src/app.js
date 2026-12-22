// Puts the pieces together. It does not start listening, so tests can use it directly.
import { fileURLToPath } from 'node:url';
import express from 'express';
import { projectRoutes } from './routes/projects.js';
import { requirementRoutes } from './routes/requirements.js';
import { sprintRoutes } from './routes/sprints.js';
import { testRoutes } from './routes/tests.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');

  // Alive: the program runs. It does not ask the database, because restarting
  // the app cannot repair a database.
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

  // Ready: the program can do its work. If not, it gets no visitors for now.
  app.get('/readyz', async (req, res) => {
    try {
      await db.ready();
      res.json({ status: 'ready' });
    } catch (err) {
      console.error('not ready:', err.message);
      res.status(503).json({ status: 'not ready', reason: 'database not available' });
    }
  });

  app.use((req, res, next) => {
    // The browser may only load our own files. Injected scripts do not run.
    res.set('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.static(PUBLIC));

  app.use('/api', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      await db.ready();
    } catch (err) {
      console.error('database not available:', err.message);
      return res.status(503).json({ error: 'The database is not available. Try again in a moment.' });
    }
    next();
  });
  app.use('/api', express.json({ limit: '100kb' }));
  app.use('/api', projectRoutes(db), requirementRoutes(db), testRoutes(db), sprintRoutes(db));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown address.' }));

  // All errors end here. Express knows it is an error handler because it has 4 parameters.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // 23503 is PostgreSQL's code for "another record still needs this one".
    if (err.code === '23503') return res.status(409).json({ error: 'Something else still uses this record.' });
    const status = err.status ?? 500;
    if (status < 500) return res.status(status).json({ error: err.message });
    // The user gets a short message. The details stay in our log.
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
