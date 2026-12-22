// Screens 3 and 4: the list of tests, and one test with its run form and history.
import { api, can, user } from './api.js';
import { badge, button, h, openForm, say, time } from './dom.js';

export async function testsView({ project, refresh }) {
  const [tests, requirements] = await Promise.all([
    api.get(`/projects/${project.id}/tests`),
    api.get(`/projects/${project.id}/requirements`),
  ]);
  return h('div', {},
    h('div', { class: 'row between' },
      h('p', { class: 'muted' }, 'Each test checks one requirement, step by step.'),
      can('qa') && !project.archived && requirements.length > 0 && button('New test', () => testForm(refresh, requirements), 'primary')),
    tests.length === 0 && h('p', { class: 'empty' }, requirements.length === 0
      ? 'Write a requirement first. A test always belongs to a requirement.'
      : 'No tests yet. The QA analyst writes them.'),
    h('ul', { class: 'list' }, tests.map((t) => h('li', { class: 'row item' },
      h('span', { class: 'code' }, `T-${t.id}`),
      h('div', { class: 'grow' },
        h('a', { href: `#/projects/${project.id}/tests/${t.id}` }, t.title),
        h('div', { class: 'muted' }, `Checks R-${t.requirement_id} ${t.requirement_title}`)),
      h('span', { class: 'muted' }, t.last_run_at ? `${t.last_tester}, ${time(t.last_run_at)}` : `${t.step_count} steps`),
      badge(t.status)))));
}

export async function testView({ project, testId, refresh, go }) {
  const [test, runs] = await Promise.all([api.get(`/tests/${testId}`), api.get(`/tests/${testId}/runs`)]);
  const editable = can('qa') && !project.archived;
  const latest = runs.find((run) => run.current);

  return h('div', {},
    h('p', {}, h('a', { href: `#/projects/${project.id}/tests` }, 'All tests')),
    h('div', { class: 'row between' },
      h('h2', {}, h('span', { class: 'code' }, `T-${test.id}`), ' ', test.title, ' ', badge(latest?.status ?? 'not_run')),
      editable && h('div', { class: 'row' },
        button('Edit', () => testForm(refresh, null, test), 'small'),
        button('Copy', async () => {
          const copy = await api.post(`/tests/${test.id}/copy`);
          say('Copied. The copy has no results yet.');
          go(`#/projects/${project.id}/tests/${copy.id}`);
        }, 'small'),
        button('Delete', () => removeTest(project, test, go), 'small'))),
    editable ? runForm(test, refresh) : stepTable(test),
    h('h2', {}, 'History'),
    runs.length === 0 && h('p', { class: 'muted' }, 'This test has never been run.'),
    h('ul', { class: 'list' }, runs.map(historyItem)));
}

const stepTable = (test) => h('ol', { class: 'run' }, test.steps.map((step) => h('li', {}, stepText(step))));
const stepText = (step) => h('div', { class: 'grow' }, h('strong', {}, step.action), h('div', { class: 'muted' }, `Expected: ${step.expected}`));

/** One line per step with Pass / Fail / Not run, then who tested it and a note. */
function runForm(test, refresh) {
  const choice = (step, value, label) => h('label', { class: `choice ${value}` },
    h('input', { type: 'radio', name: `step-${step.position}`, value, checked: value === 'not_run' }), label);

  return h('form', {
    class: 'panel',
    onsubmit: async (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const submit = event.submitter;
      submit.disabled = true;
      user.tester = data.get('tester');
      try {
        const run = await api.post(`/tests/${test.id}/runs`, {
          steps_version: test.steps_version,
          results: test.steps.map((step) => data.get(`step-${step.position}`)),
          tester: data.get('tester'),
          note: data.get('note'),
          evidence_url: data.get('evidence_url'),
        });
        say(`Saved. Result: ${run.status.replace('_', ' ')}.`);
        refresh();
      } catch (err) {
        say(err.message, true);
        submit.disabled = false;
      }
    },
  },
  h('h3', {}, 'Run this test'),
  h('ol', { class: 'run' }, test.steps.map((step) => h('li', {}, stepText(step),
    h('div', { class: 'choices', role: 'radiogroup', 'aria-label': `Result of step ${step.position}` },
      choice(step, 'pass', 'Pass'), choice(step, 'fail', 'Fail'), choice(step, 'not_run', 'Not run'))))),
  h('div', { class: 'row filters' },
    h('label', {}, 'Tested by', h('input', { name: 'tester', required: true, maxlength: 80, value: user.tester })),
    h('label', { class: 'grow' }, 'Note (optional)', h('input', { name: 'note', maxlength: 2000 })),
    h('label', { class: 'grow' }, 'Link to evidence (optional)', h('input', { name: 'evidence_url', type: 'url', maxlength: 500, placeholder: 'https://…' }))),
  h('button', { class: 'primary' }, 'Save result'));
}

const historyItem = (run) => h('li', {}, h('details', {},
  h('summary', {},
    h('span', { class: 'grow' }, `${run.tester}, ${time(run.created_at)}`),
    !run.current && h('span', { class: 'muted' }, 'Old steps, no longer counts'),
    badge(run.status)),
  h('ol', {}, run.steps.map((step) => h('li', {}, step.action, ' ', badge(step.result)))),
  run.note && h('p', {}, run.note),
  run.evidence_url && h('p', {}, h('a', { href: run.evidence_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open evidence'))));

/** New test: pass the possible requirements. Edit: pass the test. */
export function testForm(refresh, requirements, test) {
  openForm({
    title: test ? `Edit T-${test.id}` : 'New test',
    text: test && 'If you change a step, the old result no longer counts and the test must be run again.',
    fields: [
      !test && { name: 'requirement_id', label: 'Requirement', type: 'select', options: requirements.map((r) => [r.id, `R-${r.id} ${r.title}`]) },
      { name: 'title', label: 'Title', required: true, max: 200, value: test?.title },
      { name: 'steps', label: 'Steps', type: 'steps', value: test?.steps },
    ].filter(Boolean),
    save: async ({ requirement_id: requirementId, ...values }) => {
      if (test) await api.put(`/tests/${test.id}`, values);
      else await api.post(`/requirements/${requirementId}/tests`, values);
      refresh();
    },
  });
}

function removeTest(project, test, go) {
  openForm({
    title: `Delete T-${test.id}?`, text: `"${test.title}" and its whole history will be deleted.`, action: 'Delete', danger: true,
    save: async () => { await api.delete(`/tests/${test.id}`); go(`#/projects/${project.id}/tests`); },
  });
}
