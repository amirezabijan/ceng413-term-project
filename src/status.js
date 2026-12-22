// The core rules of the product. Pure functions: no database, no web server.
// Status is never saved anywhere. It is worked out from the results every time,
// so it can never disagree with them.

/** Results of the steps in the latest run -> status of the test case. */
export function testStatus(stepResults) {
  if (stepResults.includes('fail')) return 'failed';
  if (stepResults.length > 0 && stepResults.every((r) => r === 'pass')) return 'passed';
  return 'not_run';
}

/** Statuses of all tests of a requirement -> status of the requirement. */
export function requirementStatus(testStatuses) {
  if (testStatuses.includes('failed')) return 'failed';
  // The length check matters: every() is true for an empty list, and a
  // requirement that nobody tested must not be shown as verified.
  if (testStatuses.length > 0 && testStatuses.every((s) => s === 'passed')) return 'verified';
  return 'waiting';
}

/** Statuses of the requirements in a sprint -> numbers for the board. */
export function summarise(requirementStatuses) {
  const count = (status) => requirementStatuses.filter((s) => s === status).length;
  const total = requirementStatuses.length;
  const verified = count('verified');
  const failed = count('failed');
  let status = 'waiting';
  if (failed > 0) status = 'failed';
  else if (total > 0 && verified === total) status = 'verified';
  return {
    total,
    verified,
    failed,
    waiting: count('waiting'),
    // floor, not round: 100% must mean that everything is verified.
    percentVerified: total === 0 ? 0 : Math.floor((verified / total) * 100),
    status,
  };
}
