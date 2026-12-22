// FR-05 to FR-08: functional requirements under an epic. Business analyst only.
import { Router } from 'express';
import { HttpError, allow, id, oneOf, text } from '../http.js';
import { openProjectOf, projectOf, requirementsOfProject } from '../store.js';

const STATUSES = ['verified', 'failed', 'waiting'];

export function requirementRoutes(db) {
  const router = Router();

  // Filters in the address: ?epic=3&status=failed&q=login
  // Status is calculated in JavaScript, so the filters are applied here too.
  router.get('/projects/:id/requirements', async (req, res) => {
    const { id: projectId } = await projectOf(db, 'project', id(req.params.id));
    const { epic, status, q } = req.query;
    let list = await requirementsOfProject(db, projectId);
    if (epic) {
      const epicId = id(epic);
      list = list.filter((r) => r.epic_id === epicId);
    }
    if (status) {
      oneOf(req.query, 'status', STATUSES);
      list = list.filter((r) => r.status === status);
    }
    if (q) {
      const words = text(req.query, 'q', { max: 200 }).toLowerCase();
      list = list.filter((r) => `r-${r.id} ${r.title} ${r.description}`.toLowerCase().includes(words));
    }
    res.json(list);
  });

  router.post('/epics/:id/requirements', allow('ba'), async (req, res) => {
    const epicId = id(req.params.id);
    await openProjectOf(db, 'epic', epicId);
    const { rows } = await db.query(
      `INSERT INTO requirements (epic_id, title, description, acceptance_criteria)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [epicId, ...requirementFields(req.body)],
    );
    res.status(201).json(rows[0]);
  });

  router.put('/requirements/:id', allow('ba'), async (req, res) => {
    const requirementId = id(req.params.id);
    const projectId = await openProjectOf(db, 'requirement', requirementId);
    const fields = requirementFields(req.body);
    const epicId = id(req.body.epic_id);
    const epic = await projectOf(db, 'epic', epicId);
    if (epic.id !== projectId) throw new HttpError(400, 'The epic belongs to another project.');
    const { rows } = await db.query(
      `UPDATE requirements
       SET epic_id = $2, title = $3, description = $4, acceptance_criteria = $5, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [requirementId, epicId, ...fields],
    );
    res.json(rows[0]);
  });

  // Deleting a requirement also deletes its tests and their runs.
  router.delete('/requirements/:id', allow('ba'), async (req, res) => {
    const requirementId = id(req.params.id);
    await openProjectOf(db, 'requirement', requirementId);
    const { rows } = await db.query(
      'SELECT 1 FROM sprint_requirements WHERE requirement_id = $1 LIMIT 1',
      [requirementId],
    );
    if (rows.length > 0) throw new HttpError(409, 'This requirement is part of a sprint, so it cannot be deleted.');
    await db.query('DELETE FROM requirements WHERE id = $1', [requirementId]);
    res.status(204).end();
  });

  return router;
}

function requirementFields(body) {
  return [
    text(body, 'title', { required: true, max: 200 }),
    text(body, 'description'),
    text(body, 'acceptance_criteria'),
  ];
}
