// Measures how long the app takes to answer, with the big project from seed.sql.
// Usage: node scripts/load-test/measure.mjs http://127.0.0.1:8081
// Runs in Node.js, outside src/, so tell the linter which built-in names exist here.
/* global process, console, fetch, performance */
const base = process.argv[2] ?? 'http://127.0.0.1:8081';
const ROUNDS = 10; // each page is asked this many times, one after another
const PARALLEL = 20; // then this many at the same time, like 20 people with the board open

/** Signs in as a role and returns the ticket. */
async function ticket(role) {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, password: process.env.LOGIN_PASSWORD }),
  });
  if (!res.ok) throw new Error(`Sign-in failed: ${res.status}. Set LOGIN_PASSWORD.`);
  return (await res.json()).token;
}
const tickets = { pm: await ticket('pm'), qa: await ticket('qa') };

const pages = [
  ['Projects list', '/api/projects'],
  ['Requirements page (5,000)', '/api/projects/1/requirements'],
  ['Tests page (10,000)', '/api/projects/1/tests'],
  ['Sprints list', '/api/projects/1/sprints'],
  ['Board, sprint with 1,000', '/api/sprints/1/board'],
  ['Board, sprint with 30', '/api/sprints/2/board'],
  ['One test', '/api/tests/1'],
  ['History of one test', '/api/tests/1/runs'],
];

async function timed(path, options = {}) {
  const start = performance.now();
  const res = await fetch(base + path, { ...options, headers: { Authorization: `Bearer ${tickets.pm}`, ...options.headers } });
  const body = await res.text();
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${body.slice(0, 200)}`);
  return { ms: performance.now() - start, kb: body.length / 1024 };
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const ms = (n) => `${Math.round(n)} ms`.padStart(8);

console.log(`App: ${base}\n`);
console.log(`${'Page'.padEnd(28)}  median     slowest     size`);
for (const [name, path] of pages) {
  await timed(path); // the first answer warms up the database cache
  const times = [];
  let kb = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const answer = await timed(path);
    times.push(answer.ms);
    kb = answer.kb;
  }
  console.log(`${name.padEnd(28)}${ms(median(times))}  ${ms(Math.max(...times))}  ${Math.round(kb).toString().padStart(6)} KB`);
}

// Saving a test result while the project is big.
const save = await timed('/api/tests/1/runs', {
  method: 'POST',
  headers: { Authorization: `Bearer ${tickets.qa}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ steps_version: 1, results: ['pass', 'pass', 'pass'], tester: 'Load test' }),
});
console.log(`${'Save a test result'.padEnd(28)}${ms(save.ms)}`);

// 20 boards refreshing at the same moment (the board asks every 3 seconds).
for (const [name, path] of [['Board, sprint with 30', '/api/sprints/2/board'], ['Board, sprint with 1,000', '/api/sprints/1/board']]) {
  const start = performance.now();
  const answers = await Promise.all(Array.from({ length: PARALLEL }, () => timed(path)));
  const total = performance.now() - start;
  console.log(`\n${PARALLEL} people open "${name}" at once: all answered in ${ms(total).trim()},`
    + ` slowest single answer ${ms(Math.max(...answers.map((a) => a.ms))).trim()}`);
}
