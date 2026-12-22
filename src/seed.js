// Example data for the demo. It runs only when SEED_DEMO=true and the database is empty.
import { requirementsOfProject } from './store.js';

const SEED_LOCK = 414;

// p = pass, f = fail, - = not run. No "run" means the test was never run.
const EPICS = [
  {
    title: 'Members can use their account', priority: 'high',
    requirements: [
      {
        title: 'A member can sign in with a student number', sprint: 1,
        criteria: 'A correct number and password opens the home page\nA wrong password shows a clear message',
        tests: [
          { title: 'Sign in with correct details', run: 'pp', steps: [['Enter a valid number and password', 'The button becomes active'], ['Press Sign in', 'The home page opens']] },
          { title: 'Sign in with a wrong password', run: 'pp', steps: [['Enter a valid number and a wrong password', 'The button becomes active'], ['Press Sign in', 'A clear message appears and the page stays open']] },
        ],
      },
      {
        title: 'A member can reset a forgotten password', sprint: 2,
        criteria: 'An email with a link arrives within one minute\nThe link works only once',
        tests: [{ title: 'Reset link works once', run: 'pf', steps: [['Open the link and choose a new password', 'The new password is saved'], ['Open the same link again', 'The link is refused']] }],
      },
    ],
  },
  {
    title: 'Members can find and borrow books', priority: 'high',
    requirements: [
      {
        title: 'Search books by title or author', sprint: 2,
        criteria: 'Results appear in under two seconds\nCapital letters make no difference',
        tests: [{ title: 'Search by author', run: 'pp', steps: [['Type "orhan pamuk" in the search box', 'Books by Orhan Pamuk are listed'], ['Type "ORHAN PAMUK"', 'The same list appears']] }],
      },
      {
        title: 'Borrow a book that is available', sprint: 2,
        criteria: 'The return date is 14 days later\nThe book is no longer shown as available',
        tests: [
          { title: 'Borrow an available book', run: 'ppp', steps: [['Open an available book', 'The Borrow button is shown'], ['Press Borrow', 'A return date 14 days later is shown'], ['Open the book again', 'It is marked as borrowed']] },
          { title: 'Two members borrow the last copy', steps: [['Two members press Borrow together', 'Only one of them gets the book']] },
        ],
      },
    ],
  },
  {
    title: 'Librarians can see reports', priority: 'low',
    requirements: [{ title: 'List of late books', criteria: 'The list can be sorted by number of days', tests: [] }],
  },
];

const SPRINTS = [
  { name: 'Sprint 1', goal: 'Members can sign in', start: '2026-11-30', end: '2026-12-11', state: 'completed' },
  { name: 'Sprint 2', goal: 'Find a book and borrow it', start: '2026-12-14', end: '2026-12-25', state: 'active' },
];

const RESULT = { p: 'pass', f: 'fail', '-': 'not_run' };

export async function seedDemo(db) {
  return db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [SEED_LOCK]);
    const existing = await tx.query('SELECT 1 FROM projects LIMIT 1');
    if (existing.rows.length > 0) return false;

    const insert = async (sql, values) => (await tx.query(`${sql} RETURNING id`, values)).rows[0].id;

    const projectId = await insert('INSERT INTO projects (name, description) VALUES ($1, $2)', [
      'Campus Library App', 'Example project: students search and borrow books from their phone.',
    ]);
    const sprintIds = [];
    for (const s of SPRINTS) {
      sprintIds.push(await insert(
        'INSERT INTO sprints (project_id, name, goal, start_date, end_date, state) VALUES ($1, $2, $3, $4, $5, $6)',
        [projectId, s.name, s.goal, s.start, s.end, s.state],
      ));
    }
    for (const epic of EPICS) {
      const epicId = await insert(
        'INSERT INTO epics (project_id, title, priority) VALUES ($1, $2, $3)',
        [projectId, epic.title, epic.priority],
      );
      for (const r of epic.requirements) {
        const requirementId = await insert(
          'INSERT INTO requirements (epic_id, title, acceptance_criteria) VALUES ($1, $2, $3)',
          [epicId, r.title, r.criteria],
        );
        if (r.sprint) {
          await tx.query(
            'INSERT INTO sprint_requirements (sprint_id, requirement_id) VALUES ($1, $2)',
            [sprintIds[r.sprint - 1], requirementId],
          );
        }
        for (const t of r.tests) await insertTest(tx, insert, requirementId, t);
      }
    }
    // Sprint 1 is already completed, so save its final statuses like the app does.
    for (const r of await requirementsOfProject(tx, projectId)) {
      await tx.query(
        'UPDATE sprint_requirements SET final_status = $3 WHERE sprint_id = $1 AND requirement_id = $2',
        [sprintIds[0], r.id, r.status],
      );
    }
    return true;
  });
}

async function insertTest(tx, insert, requirementId, test) {
  const testId = await insert(
    'INSERT INTO test_cases (requirement_id, title) VALUES ($1, $2)',
    [requirementId, test.title],
  );
  const runId = test.run
    ? await insert('INSERT INTO test_runs (test_case_id, steps_version, tester) VALUES ($1, 1, $2)', [testId, 'Example tester'])
    : null;
  for (const [index, [action, expected]] of test.steps.entries()) {
    await tx.query(
      'INSERT INTO test_steps (test_case_id, position, action, expected) VALUES ($1, $2, $3, $4)',
      [testId, index + 1, action, expected],
    );
    if (runId) {
      await tx.query(
        'INSERT INTO step_results (run_id, position, action, result) VALUES ($1, $2, $3, $4)',
        [runId, index + 1, action, RESULT[test.run.charAt(index)]],
      );
    }
  }
}
