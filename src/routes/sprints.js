// FR-14 to FR-17 (sprints) and FR-21 to FR-23 (the live board). Manager only for changes.
import { Router } from 'express';
import { HttpError, allow, date, id, oneOf, text } from '../http.js';
import { openProjectOf, projectOf, requirementsOfProject } from '../store.js';
import { summarise, testStatus } from '../status.js';

// A sprint only moves forward.
const NEXT_STATE = { planned: 'active', active: 'completed' };

export function sprintRoutes(db) {
  const router = Router();

  router.get('/projects/:id/sprints', async (req, res) => {
    const { id: projectId } = await projectOf(db, 'project', id(req.params.id));
    const sprints = await db.query('SELECT * FROM sprints WHERE project_id = $1 ORDER BY start_date, id', [projectId]);
    const links = await db.query(
      `SELECT sr.* FROM sprint_requirements sr JOIN sprints s ON s.id = sr.sprint_id WHERE s.project_id = $1`,
      [projectId],
    );
    // Only the requirements that are in a sprint, not the whole project.
    const inAnySprint = [...new Set(links.rows.map((row) => row.requirement_id))];
    const requirements = await requirementsOfProject(db, projectId, inAnySprint);
    res.json(sprints.rows.map((sprint) => {
      const inSprint = links.rows.filter((row) => row.sprint_id === sprint.id);
      return { ...sprint, summary: summarise(withStatus(inSprint, requirements).map((r) => r.status)) };
    }));
  });

  router.post('/projects/:id/sprints', allow('pm'), async (req, res) => {
    const projectId = await openProjectOf(db, 'project', id(req.params.id));
    const { rows } = await db.query(
      `INSERT INTO sprints (project_id, name, goal, start_date, end_date)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [projectId, ...sprintFields(req.body)],
    );
    res.status(201).json(rows[0]);
  });

  router.put('/sprints/:id', allow('pm'), async (req, res) => {
    const sprintId = id(req.params.id);
    await openProjectOf(db, 'sprint', sprintId);
    const fields = sprintFields(req.body);
    const sprint = await db.transaction(async (tx) => {
      await lockOpenSprint(tx, sprintId);
      const { rows } = await tx.query(
        'UPDATE sprints SET name = $2, goal = $3, start_date = $4, end_date = $5 WHERE id = $1 RETURNING *',
        [sprintId, ...fields],
      );
      return rows[0];
    });
    res.json(sprint);
  });

  router.put('/sprints/:id/state', allow('pm'), async (req, res) => {
    const sprintId = id(req.params.id);
    const projectId = await openProjectOf(db, 'sprint', sprintId);
    const state = oneOf(req.body, 'state', ['active', 'completed']);
    const sprint = await db.transaction(async (tx) => {
      const current = await lockOpenSprint(tx, sprintId);
      if (NEXT_STATE[current.state] !== state) {
        throw new HttpError(409, `A ${current.state} sprint cannot become ${state}.`);
      }
      if (state === 'completed') await saveFinalStatuses(tx, sprintId, projectId);
      const { rows } = await tx.query('UPDATE sprints SET state = $2 WHERE id = $1 RETURNING *', [sprintId, state]);
      return rows[0];
    });
    res.json(sprint);
  });

  router.put('/sprints/:id/requirements/:requirementId', allow('pm'), async (req, res) => {
    const sprintId = id(req.params.id);
    const requirementId = id(req.params.requirementId);
    const projectId = await openProjectOf(db, 'sprint', sprintId);
    const requirement = await projectOf(db, 'requirement', requirementId);
    if (requirement.id !== projectId) throw new HttpError(400, 'The requirement belongs to another project.');
    await db.transaction(async (tx) => {
      await lockOpenSprint(tx, sprintId);
      // Lock the requirement too, so two managers cannot put it in two sprints at once.
      await tx.query('SELECT 1 FROM requirements WHERE id = $1 FOR UPDATE', [requirementId]);
      const other = await tx.query(
        `SELECT s.name FROM sprint_requirements sr JOIN sprints s ON s.id = sr.sprint_id
         WHERE sr.requirement_id = $1 AND s.state <> 'completed' AND s.id <> $2`,
        [requirementId, sprintId],
      );
      if (other.rows.length > 0) {
        throw new HttpError(409, `This requirement is already in "${other.rows[0].name}".`);
      }
      await tx.query(
        'INSERT INTO sprint_requirements (sprint_id, requirement_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [sprintId, requirementId],
      );
    });
    res.status(204).end();
  });

  router.delete('/sprints/:id/requirements/:requirementId', allow('pm'), async (req, res) => {
    const sprintId = id(req.params.id);
    const requirementId = id(req.params.requirementId);
    await openProjectOf(db, 'sprint', sprintId);
    await db.transaction(async (tx) => {
      await lockOpenSprint(tx, sprintId);
      await tx.query(
        'DELETE FROM sprint_requirements WHERE sprint_id = $1 AND requirement_id = $2',
        [sprintId, requirementId],
      );
    });
    res.status(204).end();
  });

  // Everything the board needs in one answer. The browser asks every 3 seconds.
  router.get('/sprints/:id/board', async (req, res) => {
    const sprintId = id(req.params.id);
    const { id: projectId } = await projectOf(db, 'sprint', sprintId);
    const sprint = await db.query('SELECT * FROM sprints WHERE id = $1', [sprintId]);
    const links = await db.query('SELECT * FROM sprint_requirements WHERE sprint_id = $1', [sprintId]);
    const ids = links.rows.map((row) => row.requirement_id);
    const requirements = withStatus(links.rows, await requirementsOfProject(db, projectId, ids));
    const runs = await db.query(
      `SELECT run.id, run.tester, run.created_at, t.id AS test_id, t.title AS test_title,
              (SELECT array_agg(sr.result) FROM step_results sr WHERE sr.run_id = run.id) AS results
       FROM test_runs run
       JOIN test_cases t ON t.id = run.test_case_id
       JOIN sprint_requirements link ON link.requirement_id = t.requirement_id AND link.sprint_id = $1
       ORDER BY run.id DESC LIMIT 8`,
      [sprintId],
    );
    res.json({
      sprint: sprint.rows[0],
      summary: summarise(requirements.map((r) => r.status)),
      requirements,
      recent_runs: runs.rows.map(({ results, ...run }) => ({ ...run, status: testStatus(results) })),
    });
  });

  return router;
}

function sprintFields(body) {
  const name = text(body, 'name', { required: true, max: 120 });
  const goal = text(body, 'goal', { max: 500 });
  const start = date(body, 'start_date');
  const end = date(body, 'end_date');
  if (end < start) throw new HttpError(400, 'The end date cannot be before the start date.');
  return [name, goal, start, end];
}

/** Locks the sprint until the transaction ends. A completed sprint cannot be changed. */
async function lockOpenSprint(tx, sprintId) {
  const { rows } = await tx.query('SELECT * FROM sprints WHERE id = $1 FOR UPDATE', [sprintId]);
  if (rows[0].state === 'completed') throw new HttpError(409, 'This sprint is completed and cannot be changed.');
  return rows[0];
}

/** Open sprint: the live status. Completed sprint: the status saved on its last day. */
function withStatus(links, requirements) {
  const byId = new Map(requirements.map((r) => [r.id, r]));
  return links
    .map((row) => {
      const requirement = byId.get(row.requirement_id);
      return { ...requirement, status: row.final_status ?? requirement.status };
    })
    .sort((a, b) => a.id - b.id);
}

async function saveFinalStatuses(tx, sprintId, projectId) {
  const links = await tx.query('SELECT requirement_id FROM sprint_requirements WHERE sprint_id = $1', [sprintId]);
  const requirements = await requirementsOfProject(tx, projectId, links.rows.map((row) => row.requirement_id));
  for (const requirement of requirements) {
    await tx.query(
      'UPDATE sprint_requirements SET final_status = $3 WHERE sprint_id = $1 AND requirement_id = $2',
      [sprintId, requirement.id, requirement.status],
    );
  }
}
