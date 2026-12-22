// Unit tests of the sign-in tickets (src/auth.js). No database, no web server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from '../src/auth.js';

test('a ticket keeps its role, and another key does not accept it', () => {
  const auth = createAuth({ password: '1234', secret: 'one' });
  const ticket = auth.login('ba', '1234', 'a');
  assert.equal(auth.roleOf(ticket), 'ba');
  assert.equal(createAuth({ password: '1234', secret: 'two' }).roleOf(ticket), null);
  assert.equal(auth.roleOf('not a ticket'), null);
  assert.equal(auth.roleOf(undefined), null);
});

test('without a password set, nobody can sign in', () => {
  assert.throws(() => createAuth({ password: '', secret: 's' }).login('pm', '', 'a'), { status: 401 });
});

test('after 5 wrong passwords in a minute, the address must wait', () => {
  const auth = createAuth({ password: '1234', secret: 's' });
  for (let i = 0; i < 5; i++) assert.throws(() => auth.login('pm', 'guess', 'attacker'), { status: 401 });
  assert.throws(() => auth.login('pm', '1234', 'attacker'), { status: 429 });
  assert.ok(auth.login('pm', '1234', 'someone else')); // other people are not blocked
});

test('an old ticket stops working', (t) => {
  const auth = createAuth({ password: '1234', secret: 's' });
  const ticket = auth.login('qa', '1234', 'a');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 9 * 3_600_000 });
  assert.equal(auth.roleOf(ticket), null);
});
