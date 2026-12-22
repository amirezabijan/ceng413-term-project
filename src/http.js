// Small helpers shared by all routes: errors, roles and input checks.

/** An error the user should see, with the HTTP code that fits it. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const ROLES = { pm: 'Manager', ba: 'Business analyst', qa: 'QA analyst' };

/**
 * Lets a request through only if its role is in the list.
 * The browser sends the role in the X-Role header. This is a role check, not a
 * login: nobody proves who they are. See "Limits" in docs/REPORT.md.
 */
export function allow(...roles) {
  return (req, res, next) => {
    if (roles.includes(req.get('x-role'))) return next();
    const names = roles.map((role) => ROLES[role]).join(' or ');
    throw new HttpError(403, `Only the ${names} can do this.`);
  };
}

/** Reads a whole positive number from the address, for example /api/tests/7. */
export function id(value) {
  const number = Number(value);
  // 2147483647 is the biggest number a PostgreSQL INTEGER can hold.
  if (!Number.isInteger(number) || number < 1 || number > 2147483647) {
    throw new HttpError(400, 'The id must be a positive whole number.');
  }
  return number;
}

/** Reads a text field, removes outer spaces and checks the length. */
export function text(body, field, { required = false, max = 2000 } = {}) {
  const value = body?.[field] ?? '';
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be text.`);
  const clean = value.trim();
  if (required && clean === '') throw new HttpError(400, `${field} is required.`);
  if (clean.length > max) throw new HttpError(400, `${field} can have at most ${max} characters.`);
  return clean;
}

export function oneOf(body, field, choices) {
  const value = body?.[field];
  if (!choices.includes(value)) {
    throw new HttpError(400, `${field} must be one of: ${choices.join(', ')}.`);
  }
  return value;
}

/** A sprint date must fall in these years, so typos like 1999 or 2999 are refused. */
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

/** Accepts only real dates written as YYYY-MM-DD between 2000 and 2100. 2026-02-30 is refused. */
export function date(body, field) {
  const value = text(body, field, { required: true, max: 10 });
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `${field} must be a date like 2026-12-22.`);
  }
  const year = parsed.getUTCFullYear();
  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw new HttpError(400, `${field} must be between ${MIN_YEAR} and ${MAX_YEAR}.`);
  }
  return value;
}

/** An optional web link. Only http and https, so "javascript:" links are refused. */
export function link(body, field) {
  const value = text(body, field, { max: 500 });
  if (value === '') return '';
  if (!URL.canParse(value) || !['http:', 'https:'].includes(new URL(value).protocol)) {
    throw new HttpError(400, `${field} must be a link that starts with http:// or https://.`);
  }
  return value;
}
