// Starts the page and decides which screen to show. The address after # is the screen:
//   #/                          projects
//   #/projects/1/requirements   epics and requirements
//   #/projects/1/tests/7        one test
//   #/projects/1/sprints/2      the live board
import { api, can, session, user } from './api.js';
import { button, h, say } from './dom.js';
import { projectForm, projectsView } from './projects.js';
import { requirementsView } from './requirements.js';
import { boardView, sprintsView } from './sprints.js';
import { testView, testsView } from './tests.js';

const view = document.getElementById('view');
let leave = () => {};
let visit = 0;

async function show() {
  const thisVisit = ++visit;
  leave();
  leave = () => {};
  // Each visit owns its clean-up, also when it loses the race below.
  let cleanUp = () => {};
  const onLeave = (fn) => { cleanUp = fn; };

  const [path, search] = location.hash.slice(1).split('?');
  const [, area, projectId, tab, itemId] = path.split('/');
  const context = { query: new URLSearchParams(search), refresh: show, go, onLeave };

  who.hidden = !user.token;
  document.getElementById('who-name').textContent = ROLE_NAMES[user.role] ?? '';
  document.getElementById('who-initial').textContent = (ROLE_NAMES[user.role] ?? '?')[0];
  if (!user.token) {
    loading(false);
    view.replaceChildren(loginView());
    return;
  }

  loading(true);
  let content;
  try {
    content = area === 'projects' && projectId
      ? await projectPage({ ...context, projectId, tab, itemId })
      : await projectsView(context);
  } catch (err) {
    content = h('div', { class: 'empty' }, h('p', {}, err.message), button('Try again', show));
  }
  // The user may have opened another page while this one was loading.
  if (thisVisit !== visit) return cleanUp();
  leave = cleanUp;
  loading(false);
  view.replaceChildren(content);
}

/** The thin bar at the top of the page runs while a page loads; the old page fades a little. */
function loading(on) {
  document.body.classList.toggle('loading', on);
}

async function projectPage({ projectId, tab, itemId, ...context }) {
  const project = await api.get(`/projects/${projectId}`);
  context.project = project;
  let content;
  if (tab === 'tests') content = itemId ? testView({ ...context, testId: itemId }) : testsView(context);
  else if (tab === 'sprints') content = itemId ? boardView({ ...context, sprintId: itemId }) : sprintsView(context);
  else content = requirementsView(context);

  const link = (name, label) => h('a', {
    href: `#/projects/${project.id}/${name}`,
    'aria-current': (tab ?? 'requirements') === name ? 'page' : undefined,
  }, label);
  return h('div', {},
    h('div', { class: 'row between' },
      h('h1', {}, project.name),
      can('pm') && h('div', { class: 'row' },
        !project.archived && button('Edit project', () => projectForm(show, project), 'small'),
        button(project.archived ? 'Restore project' : 'Archive project', async () => {
          await api.put(`/projects/${project.id}/archived`, { archived: !project.archived });
          say(project.archived ? 'Project restored.' : 'Project archived. It is now read-only.');
          show();
        }, 'small'))),
    project.archived && h('p', { class: 'notice' }, 'This project is archived and read-only.'),
    h('nav', { class: 'tabs', 'aria-label': 'Project' }, link('requirements', 'Requirements'), link('tests', 'Tests'), link('sprints', 'Sprints')),
    await content);
}

function go(address) {
  if (location.hash === address) show();
  else location.hash = address;
}

// Sign in: choose a role, type the password. The server answers with a ticket for this tab.
const ROLE_NAMES = { pm: 'Manager', ba: 'Business analyst', qa: 'QA analyst' };

function loginView() {
  const form = h('form', {
    class: 'panel login-card',
    onsubmit: async (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const submit = event.submitter;
      submit.disabled = true;
      try {
        user.signIn(await api.post('/login', { role: data.get('role'), password: data.get('password') }));
        show();
      } catch (err) {
        say(err.message, true);
        submit.disabled = false;
      }
    },
  },
  h('h2', {}, 'Sign in'),
  h('p', { class: 'muted' }, 'Choose your role and type the password.'),
  h('label', {}, 'Role', h('select', { name: 'role' },
    Object.entries(ROLE_NAMES).map(([value, name]) => h('option', { value }, name)))),
  h('label', {}, 'Password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
  h('button', { class: 'primary wide' }, 'Sign in'));
  return h('div', { class: 'login' },
    h('section', { class: 'login-intro' },
      h('p', { class: 'eyebrow' }, 'Requirements & test tracking'),
      h('h1', {}, 'Know what is ', h('span', { class: 'shine' }, 'really done'), '.'),
      h('p', { class: 'lead' }, 'Every requirement is linked to its tests. The status is calculated from real test results, and the sprint board updates by itself.'),
      h('ul', { class: 'perks' },
        h('li', {}, 'Live sprint board'),
        h('li', {}, 'Step-by-step test runs with history'),
        h('li', {}, 'Roles: Manager, Business analyst, QA analyst'))),
    form);
}

// The light in the header: asks the server every 20 seconds if it and its database are healthy.
async function checkHealth() {
  const light = document.getElementById('health');
  const ok = await fetch('/readyz', { cache: 'no-store' }).then((res) => res.ok, () => false);
  const state = ok ? 'health ok' : 'health bad';
  if (light.className === state) return; // only change (and announce) when the state changes
  light.className = state;
  light.title = ok ? 'All systems normal' : 'The database is not reachable';
  light.querySelector('span').textContent = ok ? 'All systems normal' : 'Offline';
}

const who = document.getElementById('who');
document.getElementById('sign-out').addEventListener('click', () => {
  user.signOut();
  show();
});
session.expired = () => {
  say('Please sign in again.', true);
  show();
};
window.addEventListener('hashchange', async () => {
  await show();
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true }); // screen readers start reading the new page
});
// Any button that fails without its own message ends here.
window.addEventListener('unhandledrejection', (event) => say(event.reason?.message ?? 'Something went wrong.', true));
show();
checkHealth();
setInterval(checkHealth, 20_000);
