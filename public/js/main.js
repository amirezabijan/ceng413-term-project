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
  if (!user.token) {
    view.replaceChildren(loginView());
    return;
  }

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
  view.replaceChildren(content);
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
    class: 'panel login',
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
  h('h1', {}, 'Sign in'),
  h('label', {}, 'Role', h('select', { name: 'role' },
    Object.entries(ROLE_NAMES).map(([value, name]) => h('option', { value }, name)))),
  h('label', {}, 'Password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
  h('button', { class: 'primary' }, 'Sign in'));
  return form;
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
