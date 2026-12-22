// The core rules of the product, one test per row of the table in the brief.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testStatus, requirementStatus, summarise } from '../src/status.js';

test('a test with no results has not run', () => {
  assert.equal(testStatus([]), 'not_run');
});
test('any failed step fails the test', () => {
  assert.equal(testStatus(['pass', 'fail', 'pass']), 'failed');
});
test('a failed step wins even when later steps were not run', () => {
  assert.equal(testStatus(['pass', 'fail', 'not_run']), 'failed');
});
test('all steps passed means the test passed', () => {
  assert.equal(testStatus(['pass', 'pass']), 'passed');
});
test('a test with an unfinished step has not passed yet', () => {
  assert.equal(testStatus(['pass', 'not_run']), 'not_run');
});

test('a requirement without tests is waiting, never verified', () => {
  assert.equal(requirementStatus([]), 'waiting');
});
test('all tests passed means the requirement is verified', () => {
  assert.equal(requirementStatus(['passed', 'passed']), 'verified');
});
test('any failed test fails the requirement', () => {
  assert.equal(requirementStatus(['passed', 'failed']), 'failed');
});
test('a failed test wins over a test that has not run', () => {
  assert.equal(requirementStatus(['not_run', 'failed']), 'failed');
});
test('some tests not run means the requirement is waiting', () => {
  assert.equal(requirementStatus(['passed', 'not_run']), 'waiting');
});

test('a sprint summary counts each status and the percentage verified', () => {
  assert.deepEqual(summarise(['verified', 'failed', 'waiting', 'verified']), {
    total: 4, verified: 2, failed: 1, waiting: 1, percentVerified: 50, status: 'failed',
  });
});
test('an empty sprint is waiting at 0 percent, not a division by zero', () => {
  assert.deepEqual(summarise([]), {
    total: 0, verified: 0, failed: 0, waiting: 0, percentVerified: 0, status: 'waiting',
  });
});
test('99.5 percent is not rounded up to 100', () => {
  const statuses = [...Array(199).fill('verified'), 'waiting'];
  assert.equal(summarise(statuses).percentVerified, 99);
});
