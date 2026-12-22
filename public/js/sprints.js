// Screens 5 and 6: the list of sprints, and the live board of one sprint.
import { api, can } from './api.js';
import { badge, button, day, h, openForm, say, time } from './dom.js';

const REFRESH_MS = 3000;

export async function sprintsView({ project, refresh }) {
  const sprints = await api.get(`/projects/${project.id}/sprints`);
  const editable = can('pm') && !project.archived;
  return h('div', {},
    h('div', { class: 'row between' },
      h('p', { class: 'muted' }, 'A sprint is a short period with a fixed goal.'),
      editable && button('New sprint', () => sprintForm(refresh, project), 'primary')),
    sprints.length === 0 && h('p', { class: 'empty' }, 'No sprints yet. The manager opens the first one.'),
    h('ul', { class: 'cards' }, sprints.map((s) => h('li', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', {}, h('a', { href: `#/projects/${project.id}/sprints/${s.id}` }, s.name)), badge(s.state)),
      s.goal && h('p', {}, s.goal),
      h('p', { class: 'muted' }, `${day(s.start_date)} to ${day(s.end_date)}`),
      progress(s.summary)))));
}

function progress({ total, verified, failed, waiting, percentVerified }) {
  const part = (kind, n) => {
    const element = h('span', { class: kind });
    element.style.flexGrow = n;
    return n > 0 && element;
  };
  return h('div', {},
    h('div', { class: 'bar', role: 'img', 'aria-label': `${percentVerified}% verified` }, part('verified', verified), part('failed', failed), part('waiting', waiting)),
    h('p', { class: 'muted' }, total === 0 ? 'No requirements in this sprint.' : `${percentVerified}% verified: ${verified} verified, ${failed} failed, ${waiting} waiting`));
}

/**
 * The live board. It asks the server every 3 seconds and draws again only if
 * something changed. `onLeave` stops the timer when the user opens another page.
 */
export async function boardView({ project, sprintId, onLeave }) {
  const root = h('div', {});
  let shown = '';
  let before = new Map();

  const load = async () => {
    const board = await api.get(`/sprints/${sprintId}/board`);
    const text = JSON.stringify(board);
    if (text === shown) return;
    shown = text;
    root.replaceChildren(h('div', {}, boardContent(board, { project, before, reload: load })));
    before = new Map(board.requirements.map((r) => [r.id, r.status]));
  };
  await load();

  let offline = false;
  const timer = setInterval(async () => {
    if (document.hidden) return; // do not ask while nobody looks
    try {
      await load();
      offline = false;
    } catch (err) {
      if (!offline) say(`The board is not up to date. ${err.message}`, true);
      offline = true;
    }
  }, REFRESH_MS);
  onLeave(() => clearInterval(timer));
  return root;
}

function boardContent({ sprint, summary, requirements, recent_runs: runs }, { project, before, reload }) {
  const editable = can('pm') && !project.archived && sprint.state !== 'completed';
  const setState = (state) => async () => {
    await api.put(`/sprints/${sprint.id}/state`, { state });
    await reload();
  };
  const complete = () => openForm({
    title: `Complete ${sprint.name}?`,
    text: 'The board will be saved as it is now. A completed sprint cannot be changed or opened again.',
    action: 'Complete sprint',
    save: setState('completed'),
  });

  const column = (status, title) => {
    const own = requirements.filter((r) => r.status === status);
    return h('section', { class: `column ${status}` },
      h('h3', {}, title, ' ', h('span', { class: 'count' }, own.length)),
      own.map((r) => h('article', { class: `card${before.has(r.id) && before.get(r.id) !== status ? ' changed' : ''}` },
        h('div', { class: 'row between' },
          h('span', { class: 'code' }, `R-${r.id}`),
          editable && button('Remove', () => removeFromSprint(sprint, r, reload), 'small quiet')),
        h('p', {}, r.title),
        h('ul', { class: 'plain' }, r.tests.map((t) => h('li', { class: 'row' },
          h('a', { class: 'grow', href: `#/projects/${project.id}/tests/${t.id}` }, t.title), badge(t.status)))),
        r.tests.length === 0 && h('p', { class: 'muted' }, 'No tests yet'))));
  };

  return [
    h('p', {}, h('a', { href: `#/projects/${project.id}/sprints` }, 'All sprints')),
    h('div', { class: 'row between' },
      h('h2', {}, sprint.name, ' ', badge(sprint.state)),
      editable && h('div', { class: 'row' },
        button('Edit', () => sprintForm(reload, project, sprint), 'small'),
        button('Add requirement', () => addToSprint(project, sprint, reload), 'small primary'),
        sprint.state === 'planned' && button('Start sprint', setState('active'), 'small'),
        sprint.state === 'active' && button('Complete sprint', complete, 'small'))),
    h('p', {}, sprint.goal, ' ', h('span', { class: 'muted' }, `${day(sprint.start_date)} to ${day(sprint.end_date)}`)),
    progress(summary),
    sprint.state === 'completed' && h('p', { class: 'muted' }, 'This sprint is completed. The columns show the final status, saved on the last day.'),
    h('div', { class: 'board' }, column('waiting', 'Waiting for tests'), column('failed', 'Failed'), column('verified', 'Verified')),
    h('h3', {}, 'Latest test results'),
    runs.length === 0 && h('p', { class: 'muted' }, 'No test has been run yet.'),
    h('ul', { class: 'list' }, runs.map((run) => h('li', { class: 'row item' },
      h('a', { class: 'grow', href: `#/projects/${project.id}/tests/${run.test_id}` }, run.test_title),
      h('span', { class: 'muted' }, `${run.tester}, ${time(run.created_at)}`),
      badge(run.status)))),
  ];
}

function sprintForm(refresh, project, sprint) {
  openForm({
    title: sprint ? 'Edit sprint' : 'New sprint',
    fields: [
      { name: 'name', label: 'Name', required: true, max: 120, value: sprint?.name },
      { name: 'goal', label: 'Goal', max: 500, value: sprint?.goal },
      { name: 'start_date', label: 'First day', type: 'date', required: true, value: sprint?.start_date },
      { name: 'end_date', label: 'Last day', type: 'date', required: true, value: sprint?.end_date },
    ],
    save: async (values) => {
      if (sprint) await api.put(`/sprints/${sprint.id}`, values);
      else await api.post(`/projects/${project.id}/sprints`, values);
      await refresh();
    },
  });
}

async function addToSprint(project, sprint, reload) {
  const all = await api.get(`/projects/${project.id}/requirements`);
  const free = all.filter((r) => !r.sprint_id);
  if (free.length === 0) {
    say('Every requirement is already in an open sprint.', true);
    return;
  }
  openForm({
    title: `Add to ${sprint.name}`,
    fields: [{ name: 'id', label: 'Requirement', type: 'select', options: free.map((r) => [r.id, `R-${r.id} ${r.title}`]) }],
    action: 'Add',
    save: async ({ id }) => { await api.put(`/sprints/${sprint.id}/requirements/${id}`); await reload(); },
  });
}

async function removeFromSprint(sprint, r, reload) {
  await api.delete(`/sprints/${sprint.id}/requirements/${r.id}`);
  say(`R-${r.id} is no longer in ${sprint.name}.`);
  await reload();
}
