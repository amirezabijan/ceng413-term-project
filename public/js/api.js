// The only file that talks to the server. It also remembers who is using the page.

export const user = {
  // sessionStorage belongs to one tab, so two tabs can have two different roles.
  get role() { return sessionStorage.getItem('role') ?? 'pm'; },
  set role(value) { sessionStorage.setItem('role', value); },
  get tester() { return localStorage.getItem('tester') ?? ''; },
  set tester(value) { localStorage.setItem('tester', value); },
};

/** The page hides buttons you may not use. The server checks the role again. */
export const can = (role) => user.role === role;

async function send(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'X-Role': user.role, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('No connection to the server.');
  }
  if (res.status === 204) return null;
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return answer;
}

export const api = {
  get: (path) => send('GET', path),
  post: (path, body) => send('POST', path, body),
  put: (path, body) => send('PUT', path, body),
  delete: (path) => send('DELETE', path),
};
