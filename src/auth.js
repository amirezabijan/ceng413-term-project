// Sign in: the user chooses a role and types the password. The server answers with a signed
// ticket (token). The browser sends the ticket with every request, and the role is read from
// the ticket, not from anything the browser says. The settings come from environment variables:
//   LOGIN_PASSWORD  the password (never written in the code or in Git)
//   SESSION_SECRET  the key that signs the tickets; every copy of the app needs the same one
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError, ROLES } from './http.js';

const TICKET_HOURS = 8;
const MAX_WRONG = 5; // wrong passwords allowed per address per minute
const WRONG_WINDOW_MS = 60_000;

/** Compares two texts in a time that does not show how many letters were right. */
function same(a, b) {
  const hash = (value) => createHash('sha256').update(String(value)).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export function createAuth({ password, secret }) {
  // Without SESSION_SECRET the app makes a random key: tickets then stop working after a
  // restart, and two copies of the app would not accept each other's tickets.
  const key = secret || randomBytes(32).toString('hex');
  const sign = (data) => createHmac('sha256', key).update(data).digest('base64url');
  const wrong = new Map(); // address -> times of recent wrong passwords

  return {
    /** Checks the password and returns a ticket for the role. */
    login(role, given, address) {
      const now = Date.now();
      const recent = (wrong.get(address) ?? []).filter((time) => now - time < WRONG_WINDOW_MS);
      if (recent.length >= MAX_WRONG) throw new HttpError(429, 'Too many wrong passwords. Wait one minute.');
      if (!Object.hasOwn(ROLES, role)) throw new HttpError(400, 'Choose a role.');
      if (!password || typeof given !== 'string' || !same(given, password)) {
        wrong.set(address, [...recent, now]);
        throw new HttpError(401, 'Wrong password.');
      }
      wrong.delete(address);
      const data = Buffer.from(JSON.stringify({ role, exp: now + TICKET_HOURS * 3_600_000 })).toString('base64url');
      return `${data}.${sign(data)}`;
    },

    /** Returns the role inside a ticket, or null if the ticket is changed, broken or too old. */
    roleOf(ticket) {
      const [data, signature] = String(ticket ?? '').split('.');
      if (!data || !signature || !same(signature, sign(data))) return null;
      try {
        const { role, exp } = JSON.parse(Buffer.from(data, 'base64url').toString());
        return Object.hasOwn(ROLES, role) && exp > Date.now() ? role : null;
      } catch {
        return null;
      }
    },
  };
}
