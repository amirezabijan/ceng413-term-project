// Screen 1: the list of projects.
import { api, can } from './api.js';
import { button, h, openForm } from './dom.js';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function projectsView({ query, refresh }) {
  const archived = query.get('archived') === 'true';
  const projects = await api.get(`/projects?archived=${archived}`);

  return h('div', {},
    h('div', { class: 'row between' },
      h('h1', {}, archived ? 'Archived projects' : 'Projects'),
      can('pm') && !archived && button('New project', () => projectForm(refresh), 'primary')),
    projects.length === 0 && h('p', { class: 'empty' }, archived
      ? 'No archived projects.'
      : 'No projects yet. The manager creates the first one.'),
    h('ul', { class: 'cards' }, projects.map((project) => h('li', { class: 'card' },
      h('h2', {}, h('a', { href: `#/projects/${project.id}/requirements` }, project.name)),
      project.description && h('p', {}, project.description),
      h('p', { class: 'muted' }, `${count(project.requirement_count, 'requirement')}, ${count(project.sprint_count, 'sprint')}`)))),
    h('p', {}, h('a', { href: archived ? '#/' : '#/?archived=true' }, archived ? 'Back to projects' : 'Show archived projects')));
}

export function projectForm(refresh, project) {
  openForm({
    title: project ? 'Edit project' : 'New project',
    fields: [
      { name: 'name', label: 'Name', required: true, max: 120, value: project?.name },
      { name: 'description', label: 'Description', type: 'textarea', max: 2000, value: project?.description },
    ],
    save: async (values) => {
      if (project) await api.put(`/projects/${project.id}`, values);
      else await api.post('/projects', values);
      refresh();
    },
  });
}
