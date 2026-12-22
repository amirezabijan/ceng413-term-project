// Questions that more than one route asks the database.
import { HttpError } from './http.js';
import { requirementStatus, testStatus } from './status.js';

// For each kind of record: how to find the project it belongs to.
const PROJECT_OF = {
  project: 'SELECT p.id, p.archived FROM projects p WHERE p.id = $1',
  epic: `SELECT p.id, p.archived FROM projects p
         JOIN epics e ON e.project_id = p.id WHERE e.id = $1`,
  requirement: `SELECT p.id, p.archived FROM projects p
                JOIN epics e ON e.project_id = p.id
                JOIN requirements r ON r.epic_id = e.id WHERE r.id = $1`,
  test: `SELECT p.id, p.archived FROM projects p
         JOIN epics e ON e.project_id = p.id
         JOIN requirements r ON r.epic_id = e.id
         JOIN test_cases t ON t.requirement_id = r.id WHERE t.id = $1`,
  sprint: `SELECT p.id, p.archived FROM projects p
           JOIN sprints s ON s.project_id = p.id WHERE s.id = $1`,
};

/** Returns the project id of a record, or answers 404 if the record does not exist. */
export async function projectOf(db, kind, recordId) {
  const { rows } = await db.query(PROJECT_OF[kind], [recordId]);
  if (rows.length === 0) throw new HttpError(404, `This ${kind} does not exist.`);
  return rows[0];
}

/** The same, but for changes: an archived project is read-only. */
export async function openProjectOf(db, kind, recordId) {
  const project = await projectOf(db, kind, recordId);
  if (project.archived) throw new HttpError(409, 'This project is archived. Restore it to make changes.');
  return project.id;
}

/**
 * All tests of a project, each with its calculated status.
 * The inner query finds the latest run that was made with the current steps.
 */
export async function testsOfProject(db, projectId, requirementIds = null) {
  const { rows } = await db.query(
    `SELECT t.id, t.title, t.requirement_id, r.title AS requirement_title,
            (SELECT count(*)::int FROM test_steps s WHERE s.test_case_id = t.id) AS step_count,
            last.tester AS last_tester, last.created_at AS last_run_at,
            COALESCE(last.results, '{}') AS results
     FROM test_cases t
     JOIN requirements r ON r.id = t.requirement_id
     JOIN epics e ON e.id = r.epic_id
     LEFT JOIN LATERAL (
       SELECT run.tester, run.created_at,
              (SELECT array_agg(sr.result ORDER BY sr.position)
               FROM step_results sr WHERE sr.run_id = run.id) AS results
       FROM test_runs run
       WHERE run.test_case_id = t.id AND run.steps_version = t.steps_version
       ORDER BY run.id DESC LIMIT 1
     ) last ON true
     WHERE e.project_id = $1 AND ($2::int[] IS NULL OR t.requirement_id = ANY($2::int[]))
     ORDER BY t.id`,
    [projectId, requirementIds],
  );
  return rows.map(({ results, ...test }) => ({ ...test, status: testStatus(results) }));
}

/**
 * All requirements of a project, each with its tests and its calculated status.
 * requirementIds (optional): only these. The board needs 30 requirements, not all 5,000.
 */
export async function requirementsOfProject(db, projectId, requirementIds = null) {
  const { rows } = await db.query(
    `SELECT r.id, r.title, r.description, r.acceptance_criteria, r.updated_at,
            r.epic_id, e.title AS epic_title, e.priority,
            s.id AS sprint_id, s.name AS sprint_name
     FROM requirements r
     JOIN epics e ON e.id = r.epic_id
     LEFT JOIN (sprint_requirements sr
                JOIN sprints s ON s.id = sr.sprint_id AND s.state <> 'completed')
            ON sr.requirement_id = r.id
     WHERE e.project_id = $1 AND ($2::int[] IS NULL OR r.id = ANY($2::int[]))
     ORDER BY r.id`,
    [projectId, requirementIds],
  );
  const tests = await testsOfProject(db, projectId, requirementIds);
  // Sort the tests into groups once. Searching the whole list for every requirement
  // was 5,000 x 10,000 = 50 million checks in the load test (scripts/load-test).
  const testsByRequirement = Map.groupBy(tests, (test) => test.requirement_id);
  return rows.map((requirement) => {
    const own = testsByRequirement.get(requirement.id) ?? [];
    return { ...requirement, tests: own, status: requirementStatus(own.map((test) => test.status)) };
  });
}
