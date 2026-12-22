// FR-01 to FR-04: projects and their main requirements (epics). Manager only.
import { Router } from 'express';
import { HttpError, allow, id, oneOf, text } from '../http.js';
import { openProjectOf, projectOf } from '../store.js';

const PRIORITIES = ['high', 'medium', 'low'];

export function projectRoutes(db) {
  const router = Router();

  router.get('/projects', async (req, res) => {
    const { rows } = await db.query(
      `SELECT p.*,
              (SELECT count(*)::int FROM requirements r JOIN epics e ON e.id = r.epic_id
               WHERE e.project_id = p.id) AS requirement_count,
              (SELECT count(*)::int FROM sprints s WHERE s.project_id = p.id) AS sprint_count
       FROM projects p WHERE p.archived = $1 ORDER BY p.id DESC`,
      [req.query.archived === 'true'],
    );
    res.json(rows);
  });

  router.post('/projects', allow('pm'), async (req, res) => {
    const name = text(req.body, 'name', { required: true, max: 120 });
    const description = text(req.body, 'description');
    const { rows } = await db.query(
      'INSERT INTO projects (name, description) VALUES ($1, $2) RETURNING *',
      [name, description],
    );
    res.status(201).json(rows[0]);
  });

  router.get('/projects/:id', async (req, res) => {
    const projectId = id(req.params.id);
    await projectOf(db, 'project', projectId);
    const project = await db.query('SELECT * FROM projects WHERE id = $1', [projectId]);
    const epics = await db.query(
      `SELECT e.*, (SELECT count(*)::int FROM requirements r WHERE r.epic_id = e.id) AS requirement_count
       FROM epics e WHERE e.project_id = $1
       ORDER BY array_position(ARRAY['high', 'medium', 'low'], e.priority), e.id`,
      [projectId],
    );
    res.json({ ...project.rows[0], epics: epics.rows });
  });

  router.put('/projects/:id', allow('pm'), async (req, res) => {
    const projectId = await openProjectOf(db, 'project', id(req.params.id));
    const name = text(req.body, 'name', { required: true, max: 120 });
    const description = text(req.body, 'description');
    const { rows } = await db.query(
      'UPDATE projects SET name = $2, description = $3 WHERE id = $1 RETURNING *',
      [projectId, name, description],
    );
    res.json(rows[0]);
  });

  // Archive hides a project and makes it read-only. Nothing is deleted.
  router.put('/projects/:id/archived', allow('pm'), async (req, res) => {
    const { id: projectId } = await projectOf(db, 'project', id(req.params.id));
    if (typeof req.body?.archived !== 'boolean') throw new HttpError(400, 'archived must be true or false.');
    const { rows } = await db.query(
      'UPDATE projects SET archived = $2 WHERE id = $1 RETURNING *',
      [projectId, req.body.archived],
    );
    res.json(rows[0]);
  });

  router.post('/projects/:id/epics', allow('pm'), async (req, res) => {
    const projectId = await openProjectOf(db, 'project', id(req.params.id));
    const { rows } = await db.query(
      'INSERT INTO epics (project_id, title, description, priority) VALUES ($1, $2, $3, $4) RETURNING *',
      [projectId, ...epicFields(req.body)],
    );
    res.status(201).json(rows[0]);
  });

  router.put('/epics/:id', allow('pm'), async (req, res) => {
    const epicId = id(req.params.id);
    await openProjectOf(db, 'epic', epicId);
    const { rows } = await db.query(
      'UPDATE epics SET title = $2, description = $3, priority = $4 WHERE id = $1 RETURNING *',
      [epicId, ...epicFields(req.body)],
    );
    res.json(rows[0]);
  });

  router.delete('/epics/:id', allow('pm'), async (req, res) => {
    const epicId = id(req.params.id);
    await openProjectOf(db, 'epic', epicId);
    const { rows } = await db.query('SELECT 1 FROM requirements WHERE epic_id = $1 LIMIT 1', [epicId]);
    if (rows.length > 0) throw new HttpError(409, 'This epic still has requirements. Move or delete them first.');
    await db.query('DELETE FROM epics WHERE id = $1', [epicId]);
    res.status(204).end();
  });

  return router;
}

function epicFields(body) {
  return [
    text(body, 'title', { required: true, max: 200 }),
    text(body, 'description'),
    oneOf(body, 'priority', PRIORITIES),
  ];
}
