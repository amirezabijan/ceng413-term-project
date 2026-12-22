// FR-09 to FR-13 (test cases), FR-18 to FR-20 (running them) and FR-24 (history). QA analyst only.
import { Router } from 'express';
import { HttpError, allow, id, link, oneOf, text } from '../http.js';
import { openProjectOf, projectOf, testsOfProject } from '../store.js';
import { testStatus } from '../status.js';

const RESULTS = ['pass', 'fail', 'not_run'];
const MAX_STEPS = 50;

export function testRoutes(db) {
  const router = Router();

  router.get('/projects/:id/tests', async (req, res) => {
    const { id: projectId } = await projectOf(db, 'project', id(req.params.id));
    res.json(await testsOfProject(db, projectId));
  });

  router.get('/tests/:id', async (req, res) => {
    const testId = id(req.params.id);
    await projectOf(db, 'test', testId);
    res.json(await readTest(db, testId));
  });

  router.post('/requirements/:id/tests', allow('qa'), async (req, res) => {
    const requirementId = id(req.params.id);
    await openProjectOf(db, 'requirement', requirementId);
    const title = text(req.body, 'title', { required: true, max: 200 });
    const steps = readSteps(req.body);
    const test = await db.transaction((tx) => insertTest(tx, requirementId, title, steps));
    res.status(201).json(test);
  });

  router.put('/tests/:id', allow('qa'), async (req, res) => {
    const testId = id(req.params.id);
    await openProjectOf(db, 'test', testId);
    const title = text(req.body, 'title', { required: true, max: 200 });
    const steps = readSteps(req.body);
    const test = await db.transaction(async (tx) => {
      // FOR UPDATE: nobody can record a run while the steps are being changed.
      await tx.query('SELECT 1 FROM test_cases WHERE id = $1 FOR UPDATE', [testId]);
      const old = await readTest(tx, testId);
      await tx.query('UPDATE test_cases SET title = $2 WHERE id = $1', [testId, title]);
      if (!sameSteps(old.steps, steps)) {
        // New steps were never run, so the old result must stop counting.
        await tx.query('UPDATE test_cases SET steps_version = steps_version + 1 WHERE id = $1', [testId]);
        await tx.query('DELETE FROM test_steps WHERE test_case_id = $1', [testId]);
        await insertSteps(tx, testId, steps);
      }
      return readTest(tx, testId);
    });
    res.json(test);
  });

  router.delete('/tests/:id', allow('qa'), async (req, res) => {
    const testId = id(req.params.id);
    await openProjectOf(db, 'test', testId);
    await db.query('DELETE FROM test_cases WHERE id = $1', [testId]);
    res.status(204).end();
  });

  // The copy has the same steps but no runs: it must be tested on its own.
  router.post('/tests/:id/copy', allow('qa'), async (req, res) => {
    const testId = id(req.params.id);
    await openProjectOf(db, 'test', testId);
    const copy = await db.transaction(async (tx) => {
      const original = await readTest(tx, testId);
      const title = `${original.title.slice(0, 193)} (copy)`;
      return insertTest(tx, original.requirement_id, title, original.steps);
    });
    res.status(201).json(copy);
  });

  router.get('/tests/:id/runs', async (req, res) => {
    const testId = id(req.params.id);
    await projectOf(db, 'test', testId);
    const { rows } = await db.query(
      `SELECT run.*, run.steps_version = t.steps_version AS current,
              json_agg(json_build_object('position', sr.position, 'action', sr.action, 'result', sr.result)
                       ORDER BY sr.position) AS steps
       FROM test_runs run
       JOIN test_cases t ON t.id = run.test_case_id
       JOIN step_results sr ON sr.run_id = run.id
       WHERE run.test_case_id = $1
       GROUP BY run.id, t.steps_version ORDER BY run.id DESC`,
      [testId],
    );
    res.json(rows.map((run) => ({ ...run, status: testStatus(run.steps.map((step) => step.result)) })));
  });

  router.post('/tests/:id/runs', allow('qa'), async (req, res) => {
    const testId = id(req.params.id);
    await openProjectOf(db, 'test', testId);
    const tester = text(req.body, 'tester', { required: true, max: 80 });
    const note = text(req.body, 'note');
    const evidence = link(req.body, 'evidence_url');
    const results = req.body.results;
    if (!Array.isArray(results)) throw new HttpError(400, 'results must be a list.');
    results.forEach((result) => oneOf({ result }, 'result', RESULTS));
    if (results.every((result) => result === 'not_run')) {
      throw new HttpError(400, 'Set a result for at least one step.');
    }

    const run = await db.transaction(async (tx) => {
      await tx.query('SELECT 1 FROM test_cases WHERE id = $1 FOR UPDATE', [testId]);
      const test = await readTest(tx, testId);
      // The tester may have opened the page before somebody changed the steps.
      if (req.body.steps_version !== test.steps_version) {
        throw new HttpError(409, 'The steps changed while you were testing. Open the test again.');
      }
      if (results.length !== test.steps.length) throw new HttpError(400, 'Send one result for each step.');
      const inserted = await tx.query(
        `INSERT INTO test_runs (test_case_id, steps_version, tester, note, evidence_url)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [testId, test.steps_version, tester, note, evidence],
      );
      for (const [index, step] of test.steps.entries()) {
        await tx.query(
          'INSERT INTO step_results (run_id, position, action, result) VALUES ($1, $2, $3, $4)',
          [inserted.rows[0].id, step.position, step.action, results.at(index)],
        );
      }
      return inserted.rows[0];
    });
    res.status(201).json({ ...run, status: testStatus(results) });
  });

  return router;
}

async function readTest(db, testId) {
  const test = await db.query('SELECT * FROM test_cases WHERE id = $1', [testId]);
  if (test.rows.length === 0) throw new HttpError(404, 'This test does not exist.');
  const steps = await db.query(
    'SELECT position, action, expected FROM test_steps WHERE test_case_id = $1 ORDER BY position',
    [testId],
  );
  return { ...test.rows[0], steps: steps.rows };
}

async function insertTest(tx, requirementId, title, steps) {
  const { rows } = await tx.query(
    'INSERT INTO test_cases (requirement_id, title) VALUES ($1, $2) RETURNING id',
    [requirementId, title],
  );
  await insertSteps(tx, rows[0].id, steps);
  return readTest(tx, rows[0].id);
}

// The order of the list is the order of the steps: 1, 2, 3...
async function insertSteps(tx, testId, steps) {
  for (const [index, step] of steps.entries()) {
    await tx.query(
      'INSERT INTO test_steps (test_case_id, position, action, expected) VALUES ($1, $2, $3, $4)',
      [testId, index + 1, step.action, step.expected],
    );
  }
}

function readSteps(body) {
  const steps = body?.steps;
  if (!Array.isArray(steps) || steps.length === 0) throw new HttpError(400, 'A test needs at least one step.');
  if (steps.length > MAX_STEPS) throw new HttpError(400, `A test can have at most ${MAX_STEPS} steps.`);
  return steps.map((step) => ({
    action: text(step, 'action', { required: true, max: 500 }),
    expected: text(step, 'expected', { required: true, max: 500 }),
  }));
}

function sameSteps(before, after) {
  const plain = (steps) => JSON.stringify(steps.map((step) => [step.action, step.expected]));
  return plain(before) === plain(after);
}
