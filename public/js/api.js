// The only file that talks to the server. It also remembers who is signed in.

export const user = {
  // sessionStorage belongs to one tab, so two tabs can be signed in with two different roles.
  // The role here only decides which buttons to show; the server reads it from the signed ticket.
  get role() { return sessionStorage.getItem('role'); },
  get token() { return sessionStorage.getItem('token'); },
  signIn({ role, token }) {
    sessionStorage.setItem('role', role);
    sessionStorage.setItem('token', token);
  },
  signOut() {
    sessionStorage.removeItem('role');
    sessionStorage.removeItem('token');
  },
  get tester() { return localStorage.getItem('tester') ?? ''; },
  set tester(value) { localStorage.setItem('tester', value); },
};

/** The page hides buttons you may not use. The server checks the role again. */
export const can = (role) => user.role === role;

/** main.js sets this: what to do when the server says the ticket is missing or too old. */
export const session = { expired: () => {} };

async function send(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(user.token && { Authorization: `Bearer ${user.token}` }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('No connection to the server.');
  }
  if (res.status === 204) return null;
  const answer = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') {
    user.signOut();
    session.expired();
  }
  if (!res.ok) throw new Error(answer.error ?? `The server answered ${res.status}.`);
  return answer;
}

export const api = {
  get: (path) => send('GET', path),
  post: (path, body) => send('POST', path, body),
  put: (path, body) => send('PUT', path, body),
  delete: (path) => send('DELETE', path),
};
