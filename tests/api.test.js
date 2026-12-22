// Tests of the whole server: real HTTP requests and a real PostgreSQL database.
// Set TEST_DATABASE_URL to an EMPTY database. These tests delete everything in it.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { createDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';

const url = process.env.TEST_DATABASE_URL;
assert.ok(url, 'Set TEST_DATABASE_URL first. ./pipeline.sh does it for you.');

const db = createDb(url);
let server;
let base;
const PASSWORD = 'test-password';
const tickets = {}; // role -> sign-in ticket

before(async () => {
  await db.ready();
  server = createApp(db, { auth: createAuth({ password: PASSWORD, secret: 'test-secret' }) }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const role of ['pm', 'ba', 'qa']) tickets[role] = (await login(role, PASSWORD)).body.token;
});
after(async () => {
  server.close();
  await db.close();
});
beforeEach(() => db.query('TRUNCATE projects, epics, requirements, test_cases, test_steps, sprints, sprint_requirements, test_runs, step_results RESTART IDENTITY'));

/** Signs in and returns the code and the answer (with the ticket). */
async function login(role, password) {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, password }),
  });
  return { status: res.status, body: await res.json() };
}

/** Sends a request as one signed-in role (null = not signed in) and returns the code and the answer. */
async function call(role, method, path, body, ticket = tickets[role]) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(ticket && { Authorization: `Bearer ${ticket}` }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

/** Like call, but stops the test if the answer is an error. Returns only the answer. */
async function ok(...args) {
  const res = await call(...args);
  assert.ok(res.status < 300, `${args[1]} ${args[2]} answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
}

const DATES = { start_date: '2026-12-14', end_date: '2026-12-25' };
const twoSteps = [{ action: 'Open', expected: 'Opens' }, { action: 'Save', expected: 'Saved' }];

/** A project with one epic, one requirement in one active sprint, and one test with two steps. */
async function setup() {
  const project = await ok('pm', 'POST', '/api/projects', { name: 'Shop' });
  const epic = await ok('pm', 'POST', `/api/projects/${project.id}/epics`, { title: 'Pay', priority: 'high' });
  const requirement = await ok('ba', 'POST', `/api/epics/${epic.id}/requirements`, { title: 'Pay by card' });
  const testCase = await ok('qa', 'POST', `/api/requirements/${requirement.id}/tests`, { title: 'Card', steps: twoSteps });
  const sprint = await ok('pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'Sprint 1', ...DATES });
  await ok('pm', 'PUT', `/api/sprints/${sprint.id}/requirements/${requirement.id}`);
  await ok('pm', 'PUT', `/api/sprints/${sprint.id}/state`, { state: 'active' });
  return { project, epic, requirement, testCase, sprint };
}
const run = (testCase, results, extra) => call('qa', 'POST', `/api/tests/${testCase.id}/runs`, {
  tester: 'Ada', steps_version: testCase.steps_version, results, ...extra,
});
const board = (sprint) => ok('qa', 'GET', `/api/sprints/${sprint.id}/board`);

test('the demo story: a failed step turns the requirement and the sprint red, a fix turns them green', async () => {
  const { testCase, sprint } = await setup();
  assert.equal((await board(sprint)).summary.status, 'waiting');

  assert.equal((await run(testCase, ['pass', 'fail'])).body.status, 'failed');
  let now = await board(sprint);
  assert.equal(now.requirements[0].status, 'failed');
  assert.equal(now.summary.status, 'failed');

  await run(testCase, ['pass', 'pass']);
  now = await board(sprint);
  assert.equal(now.requirements[0].status, 'verified');
  assert.equal(now.summary.percentVerified, 100);
  assert.deepEqual(now.recent_runs.map((r) => r.status), ['passed', 'failed']);
});

test('changing the steps makes the old result invalid, changing only the title does not', async () => {
  const { testCase, sprint } = await setup();
  await run(testCase, ['pass', 'pass']);
  await ok('qa', 'PUT', `/api/tests/${testCase.id}`, { title: 'New title', steps: twoSteps });
  assert.equal((await board(sprint)).requirements[0].status, 'verified');

  await ok('qa', 'PUT', `/api/tests/${testCase.id}`, { title: 'New title', steps: [...twoSteps, { action: 'Close', expected: 'Closed' }] });
  assert.equal((await board(sprint)).requirements[0].status, 'waiting');

  const runs = await ok('qa', 'GET', `/api/tests/${testCase.id}/runs`);
  assert.equal(runs.length, 1, 'the old run stays in the history');
  assert.equal(runs[0].current, false);
  assert.equal((await run(testCase, ['pass', 'pass'])).status, 409, 'results for old steps are refused');
});

test('each role can only change its own part', async () => {
  const { project, epic, requirement, testCase, sprint } = await setup();
  const denied = [
    ['qa', 'DELETE', `/api/requirements/${requirement.id}`],
    ['pm', 'POST', `/api/epics/${epic.id}/requirements`, { title: 'x' }],
    ['ba', 'POST', '/api/projects', { name: 'x' }],
    ['ba', 'PUT', `/api/sprints/${sprint.id}/state`, { state: 'completed' }],
    ['pm', 'POST', `/api/tests/${testCase.id}/runs`, {}],
    ['qa', 'PUT', `/api/projects/${project.id}/archived`, { archived: true }],
  ];
  for (const args of denied) assert.equal((await call(...args)).status, 403, args.join(' '));
  // Not signed in, or a role that does not exist: no ticket, so "please sign in".
  assert.equal((await call(null, 'DELETE', `/api/tests/${testCase.id}`)).status, 401);
  assert.equal((await call('admin', 'DELETE', `/api/epics/${epic.id}`)).status, 401);
});

test('a completed sprint keeps its final status and cannot be changed', async () => {
  const { requirement, testCase, sprint } = await setup();
  await run(testCase, ['pass', 'pass']);
  await ok('pm', 'PUT', `/api/sprints/${sprint.id}/state`, { state: 'completed' });
  await run(testCase, ['fail', 'not_run']);
  assert.equal((await board(sprint)).requirements[0].status, 'verified', 'history does not change');

  assert.equal((await call('pm', 'DELETE', `/api/sprints/${sprint.id}/requirements/${requirement.id}`)).status, 409);
  assert.equal((await call('pm', 'PUT', `/api/sprints/${sprint.id}`, { name: 'x', ...DATES })).status, 409);
  assert.equal((await call('pm', 'PUT', `/api/sprints/${sprint.id}/state`, { state: 'active' })).status, 409);
});

test('a requirement can be in only one open sprint, and moves on after the sprint is completed', async () => {
  const { project, requirement, sprint } = await setup();
  const next = await ok('pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'Sprint 2', ...DATES });
  const add = () => call('pm', 'PUT', `/api/sprints/${next.id}/requirements/${requirement.id}`);
  assert.equal((await add()).status, 409);
  await ok('pm', 'PUT', `/api/sprints/${sprint.id}/state`, { state: 'completed' });
  assert.equal((await add()).status, 204);
  assert.equal((await add()).status, 204, 'adding twice is harmless');
  await ok('pm', 'DELETE', `/api/sprints/${next.id}/requirements/${requirement.id}`);
  const sprints = await ok('pm', 'GET', `/api/projects/${project.id}/sprints`);
  assert.deepEqual(sprints.map((s) => s.summary.total), [1, 0]);
});

test('two managers adding one requirement to two sprints at the same moment: only one wins', async () => {
  const { project, epic } = await setup();
  const r = await ok('ba', 'POST', `/api/epics/${epic.id}/requirements`, { title: 'Refund' });
  const a = await ok('pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'A', ...DATES });
  const b = await ok('pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'B', ...DATES });
  const codes = await Promise.all([a, b].map(async (s) => (await call('pm', 'PUT', `/api/sprints/${s.id}/requirements/${r.id}`)).status));
  assert.deepEqual(codes.sort(), [204, 409]);
});

test('requirements can be edited, moved, filtered and deleted', async () => {
  const { project, epic, requirement } = await setup();
  const other = await ok('pm', 'POST', `/api/projects/${project.id}/epics`, { title: 'Ship', priority: 'low' });
  const free = await ok('ba', 'POST', `/api/epics/${epic.id}/requirements`, { title: 'Draft' });
  await ok('ba', 'PUT', `/api/requirements/${free.id}`, { title: 'Track parcel', epic_id: other.id, acceptance_criteria: 'Shows a map' });

  const list = (query) => ok('ba', 'GET', `/api/projects/${project.id}/requirements${query}`);
  assert.deepEqual((await list(`?epic=${other.id}`)).map((r) => r.title), ['Track parcel']);
  assert.deepEqual((await list('?q=CARD')).map((r) => r.id), [requirement.id]);
  assert.equal((await list('?status=verified')).length, 0);
  assert.equal((await list('?status=waiting')).length, 2);
  assert.equal((await list(''))[0].tests.length, 1, 'linked tests are included');
  assert.equal((await call('ba', 'GET', `/api/projects/${project.id}/requirements?status=great`)).status, 400);

  assert.equal((await call('ba', 'DELETE', `/api/requirements/${requirement.id}`)).status, 409, 'it is in a sprint');
  assert.equal((await call('ba', 'DELETE', `/api/requirements/${free.id}`)).status, 204);
});

test('tests can be read, copied and deleted, and a copy starts without results', async () => {
  const { project, testCase } = await setup();
  await run(testCase, ['pass', 'pass'], { evidence_url: 'https://example.com/shot.png', note: 'fine' });
  const copy = await ok('qa', 'POST', `/api/tests/${testCase.id}/copy`);
  assert.equal(copy.title, 'Card (copy)');
  assert.deepEqual((await ok('qa', 'GET', `/api/tests/${copy.id}`)).steps.map((s) => s.position), [1, 2]);
  const tests = await ok('qa', 'GET', `/api/projects/${project.id}/tests`);
  assert.deepEqual(tests.map((t) => t.status), ['passed', 'not_run']);
  assert.equal((await call('qa', 'DELETE', `/api/tests/${copy.id}`)).status, 204);
  assert.equal((await call('qa', 'GET', `/api/tests/${copy.id}`)).status, 404);
});

test('projects and epics can be edited, and an archived project is read-only until restored', async () => {
  const { project, epic, testCase } = await setup();
  await ok('pm', 'PUT', `/api/projects/${project.id}`, { name: 'Web shop', description: 'New' });
  await ok('pm', 'PUT', `/api/epics/${epic.id}`, { title: 'Payments', priority: 'medium' });
  const read = await ok('pm', 'GET', `/api/projects/${project.id}`);
  assert.equal(read.name, 'Web shop');
  assert.equal(read.epics[0].priority, 'medium');
  assert.equal((await call('pm', 'DELETE', `/api/epics/${epic.id}`)).status, 409, 'the epic has requirements');

  await ok('pm', 'PUT', `/api/projects/${project.id}/archived`, { archived: true });
  assert.equal((await ok('pm', 'GET', '/api/projects')).length, 0);
  assert.equal((await ok('pm', 'GET', '/api/projects?archived=true')).length, 1);
  assert.equal((await run(testCase, ['pass', 'pass'])).status, 409);
  await ok('pm', 'PUT', `/api/projects/${project.id}/archived`, { archived: false });
  assert.equal((await run(testCase, ['pass', 'pass'])).status, 201);

  const empty = await ok('pm', 'POST', `/api/projects/${project.id}/epics`, { title: 'Empty', priority: 'low' });
  assert.equal((await call('pm', 'DELETE', `/api/epics/${empty.id}`)).status, 204);
});

test('wrong input gets a clear 400, never a 500', async () => {
  const { project, requirement, testCase, sprint } = await setup();
  const bad = [
    ['pm', 'POST', '/api/projects', { name: '   ' }],
    ['pm', 'POST', '/api/projects', { name: 5 }],
    ['pm', 'POST', '/api/projects'],
    ['pm', 'POST', '/api/projects', { name: 'x'.repeat(121) }],
    ['pm', 'POST', `/api/projects/${project.id}/epics`, { title: 'x', priority: 'urgent' }],
    ['pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'x', start_date: '2026-02-30', end_date: '2026-03-01' }],
    ['pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'x', start_date: '2026-03-02', end_date: '2026-03-01' }],
    ['pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'x', start_date: '1999-01-01', end_date: '1999-01-10' }],
    ['pm', 'POST', `/api/projects/${project.id}/sprints`, { name: 'x', start_date: '2101-01-01', end_date: '2101-01-10' }],
    ['pm', 'PUT', `/api/projects/${project.id}/archived`, { archived: 'yes' }],
    ['ba', 'PUT', `/api/requirements/${requirement.id}`, { title: 'x' }],
    ['qa', 'POST', `/api/requirements/${requirement.id}/tests`, { title: 'x', steps: [] }],
    ['qa', 'POST', `/api/requirements/${requirement.id}/tests`, { title: 'x', steps: [null] }],
    ['qa', 'POST', `/api/requirements/${requirement.id}/tests`, { title: 'x', steps: Array(51).fill(twoSteps[0]) }],
    ['pm', 'PUT', `/api/sprints/${sprint.id}/state`, { state: 'paused' }],
    ['qa', 'GET', '/api/tests/abc'],
    ['qa', 'GET', '/api/tests/99999999999'],
  ];
  for (const args of bad) assert.equal((await call(...args)).status, 400, JSON.stringify(args).slice(0, 150));

  for (const [results, extra] of [
    [['pass'], {}], [['not_run', 'not_run'], {}], [['pass', 'maybe'], {}], ['pass', {}], [[], {}],
    [['pass', 'pass'], { evidence_url: 'javascript:alert(1)' }], [['pass', 'pass'], { tester: '' }],
  ]) assert.equal((await run(testCase, results, extra)).status, 400, JSON.stringify([results, extra]));
});

test('records of another project are refused, missing records answer 404', async () => {
  const one = await setup();
  const two = await setup();
  assert.equal((await call('pm', 'PUT', `/api/sprints/${one.sprint.id}/requirements/${two.requirement.id}`)).status, 400);
  assert.equal((await call('ba', 'PUT', `/api/requirements/${one.requirement.id}`, { title: 'x', epic_id: two.epic.id })).status, 400);
  assert.equal((await call('pm', 'GET', '/api/projects/999')).status, 404);
  assert.equal((await call('pm', 'GET', '/api/nothing')).status, 404);
});

test('sign in: the right password gives a ticket, a wrong one does not', async () => {
  const good = await login('qa', PASSWORD);
  assert.equal(good.status, 200);
  assert.equal(good.body.role, 'qa');
  assert.equal((await login('qa', 'wrong')).status, 401);
  assert.equal((await login('boss', PASSWORD)).status, 400);
});

test('without a valid ticket the API answers 401', async () => {
  assert.equal((await call(null, 'GET', '/api/projects')).status, 401);
  assert.equal((await call(null, 'GET', '/api/projects', undefined, 'made.up')).status, 401);
  // A ticket whose role was changed by hand: the signature no longer matches.
  const [, signature] = tickets.qa.split('.');
  const changed = `${Buffer.from(JSON.stringify({ role: 'pm', exp: Date.now() + 60_000 })).toString('base64url')}.${signature}`;
  assert.equal((await call(null, 'POST', '/api/projects', { name: 'x' }, changed)).status, 401);
  // The old X-Role header is ignored: a QA ticket stays QA.
  const res = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tickets.qa}`, 'X-Role': 'pm', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'x' }),
  });
  assert.equal(res.status, 403);
});

test('text that looks like SQL is saved as plain text', async () => {
  const name = "'); DROP TABLE projects; --";
  await ok('pm', 'POST', '/api/projects', { name });
  assert.equal((await ok('pm', 'GET', '/api/projects'))[0].name, name);
});

test('the demo data is added once, and matches the rules', async () => {
  assert.equal(await seedDemo(db), true);
  assert.equal(await seedDemo(db), false);
  const [sprint1, sprint2] = await ok('pm', 'GET', '/api/projects/1/sprints');
  assert.equal(sprint1.summary.status, 'verified');
  assert.deepEqual([sprint2.summary.verified, sprint2.summary.failed, sprint2.summary.waiting], [1, 1, 1]);
});

test('health: alive without a database, but not ready', async () => {
  assert.equal((await call(null, 'GET', '/readyz')).status, 200);
  const alone = createApp(createDb('')).listen(0);
  await new Promise((resolve) => alone.once('listening', resolve));
  const at = `http://127.0.0.1:${alone.address().port}`;
  assert.equal((await fetch(`${at}/healthz`)).status, 200);
  assert.equal((await fetch(`${at}/readyz`)).status, 503);
  assert.equal((await fetch(`${at}/api/projects`)).status, 503);
  alone.close();
});
