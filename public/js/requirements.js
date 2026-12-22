// Screen 2: epics, and the requirements under each epic.
import { api, can } from './api.js';
import { badge, button, h, openForm } from './dom.js';
import { testForm } from './tests.js';

const PRIORITIES = [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']];

export async function requirementsView({ project, query, refresh, go }) {
  const filters = new URLSearchParams([...query].filter(([name, value]) => ['epic', 'status', 'q'].includes(name) && value));
  const requirements = await api.get(`/projects/${project.id}/requirements?${filters}`);
  const filtered = filters.size > 0;
  const open = !project.archived;

  const setFilter = (name) => (event) => {
    if (event.target.value) filters.set(name, event.target.value);
    else filters.delete(name);
    go(`#/projects/${project.id}/requirements?${filters}`);
  };
  const select = (name, label, options) => h('label', {}, label, h('select', { onchange: setFilter(name) },
    [['', 'All'], ...options].map(([value, text]) => h('option', { value, selected: value === (filters.get(name) ?? '') }, text))));

  // With a filter on, epics without a matching requirement are hidden.
  const epics = project.epics
    .map((epic) => ({ ...epic, requirements: requirements.filter((r) => r.epic_id === epic.id) }))
    .filter((epic) => !filtered || epic.requirements.length > 0);

  return h('div', {},
    h('div', { class: 'row between' },
      h('div', { class: 'row filters' },
        h('label', {}, 'Search', h('input', { type: 'search', value: filters.get('q') ?? '', onchange: setFilter('q') })),
        select('epic', 'Epic', project.epics.map((epic) => [String(epic.id), epic.title])),
        select('status', 'Status', [['verified', 'Verified'], ['failed', 'Failed'], ['waiting', 'Waiting for tests']])),
      can('pm') && open && button('New epic', () => epicForm(refresh, project), 'primary')),
    epics.length === 0 && h('p', { class: 'empty' }, filtered ? 'Nothing matches these filters.' : 'No epics yet. The manager adds the main requirements here.'),
    epics.map((epic) => h('section', { class: 'epic' },
      h('div', { class: 'row between' },
        h('h2', {}, epic.title, ' ', h('span', { class: `priority ${epic.priority}` }, `${epic.priority} priority`)),
        open && h('div', { class: 'row' },
          can('pm') && button('Edit', () => epicForm(refresh, project, epic), 'small'),
          can('pm') && epic.requirement_count === 0 && button('Delete', () => removeEpic(refresh, epic), 'small'),
          can('ba') && button('New requirement', () => requirementForm(refresh, project, { epic_id: epic.id }), 'small primary'))),
      epic.description && h('p', {}, epic.description),
      !filtered && epic.requirements.length === 0 && h('p', { class: 'muted' }, 'No requirements yet. The business analyst writes them.'),
      h('ul', { class: 'list' }, epic.requirements.map((r) => requirementItem(r, { project, refresh, open }))))));
}

function requirementItem(r, { project, refresh, open }) {
  const criteria = r.acceptance_criteria.split('\n').filter((line) => line.trim());
  return h('li', {}, h('details', {},
    h('summary', {},
      h('span', { class: 'code' }, `R-${r.id}`),
      h('span', { class: 'grow' }, r.title),
      r.sprint_name && h('span', { class: 'muted' }, r.sprint_name),
      badge(r.status)),
    r.description && h('p', {}, r.description),
    h('h3', {}, 'Acceptance criteria'),
    criteria.length > 0 ? h('ul', {}, criteria.map((line) => h('li', {}, line))) : h('p', { class: 'muted' }, 'None written yet.'),
    h('h3', {}, 'Linked tests'),
    r.tests.length > 0
      ? h('ul', { class: 'plain' }, r.tests.map((t) => h('li', { class: 'row' }, h('a', { href: `#/projects/${project.id}/tests/${t.id}` }, `T-${t.id} ${t.title}`), badge(t.status))))
      : h('p', { class: 'muted' }, 'No tests yet, so this requirement cannot be verified.'),
    open && h('div', { class: 'row' },
      can('ba') && button('Edit', () => requirementForm(refresh, project, r), 'small'),
      can('ba') && button('Delete', () => removeRequirement(refresh, r), 'small'),
      can('qa') && button('New test', () => testForm(refresh, [r]), 'small primary'))));
}

function epicForm(refresh, project, epic) {
  openForm({
    title: epic ? 'Edit epic' : 'New epic',
    fields: [
      { name: 'title', label: 'Title', required: true, max: 200, value: epic?.title },
      { name: 'description', label: 'Description', type: 'textarea', max: 2000, value: epic?.description },
      { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, value: epic?.priority ?? 'medium' },
    ],
    save: async (values) => {
      if (epic) await api.put(`/epics/${epic.id}`, values);
      else await api.post(`/projects/${project.id}/epics`, values);
      refresh();
    },
  });
}

function requirementForm(refresh, project, r) {
  openForm({
    title: r.id ? `Edit R-${r.id}` : 'New requirement',
    fields: [
      { name: 'epic_id', label: 'Epic', type: 'select', options: project.epics.map((epic) => [epic.id, epic.title]), value: r.epic_id },
      { name: 'title', label: 'Title', required: true, max: 200, value: r.title },
      { name: 'description', label: 'Description', type: 'textarea', max: 2000, value: r.description },
      { name: 'acceptance_criteria', label: 'Acceptance criteria', type: 'textarea', max: 2000, value: r.acceptance_criteria, hint: 'One per line. When is this requirement done?' },
    ],
    save: async (values) => {
      if (r.id) await api.put(`/requirements/${r.id}`, { ...values, epic_id: Number(values.epic_id) });
      else await api.post(`/epics/${values.epic_id}/requirements`, values);
      refresh();
    },
  });
}

function removeEpic(refresh, epic) {
  openForm({
    title: 'Delete this epic?', text: `"${epic.title}" will be deleted.`, action: 'Delete', danger: true,
    save: async () => { await api.delete(`/epics/${epic.id}`); refresh(); },
  });
}

function removeRequirement(refresh, r) {
  openForm({
    title: `Delete R-${r.id}?`,
    text: `"${r.title}" will be deleted, together with ${r.tests.length} linked test(s) and all their results.`,
    action: 'Delete', danger: true,
    save: async () => { await api.delete(`/requirements/${r.id}`); refresh(); },
  });
}
