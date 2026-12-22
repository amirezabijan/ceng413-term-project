// Small tools to build the page: elements, messages and pop-up forms.

/**
 * Creates one HTML element: h('a', { href: '#/' }, 'Home').
 * Text is added as text, never as HTML, so a title like "<script>" is only shown.
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name === 'value') element.value = value;
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

export const button = (label, onclick, kind = '') => h('button', { type: 'button', class: kind, onclick }, label);

const STATUS_TEXT = {
  verified: 'Verified', passed: 'Passed', pass: 'Pass', failed: 'Failed', fail: 'Fail',
  waiting: 'Waiting for tests', not_run: 'Not run', planned: 'Planned', active: 'Active', completed: 'Completed',
};
export const badge = (status) => h('span', { class: `badge ${status}` }, STATUS_TEXT[status]);

export const day = (text) => new Date(`${text}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const time = (text) => new Date(text).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

let hideTimer;
export function say(text, isError = false) {
  const box = document.getElementById('message');
  box.textContent = text;
  box.className = isError ? 'show error' : 'show';
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { box.className = ''; }, isError ? 7000 : 3000);
}

/**
 * Opens a pop-up form. `fields` describes the inputs, `save` receives the values.
 * If saving fails, the form stays open and shows the reason, so no typing is lost.
 */
export function openForm({ title, fields = [], text, action = 'Save', danger = false, save }) {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const inputs = fields.map((field) => ({ field, ...makeInput(field) }));
  const submit = h('button', { class: danger ? 'danger' : 'primary' }, action);
  const form = h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      submit.disabled = true; // a double click must not save twice
      error.textContent = '';
      try {
        await save(Object.fromEntries(inputs.map(({ field, read }) => [field.name, read()])));
        dialog.close();
      } catch (err) {
        error.textContent = err.message;
      } finally {
        submit.disabled = false;
      }
    },
  },
  h('h2', {}, title),
  text && h('p', {}, text),
  inputs.map(({ element }) => element),
  error,
  h('div', { class: 'row end' }, button('Cancel', () => dialog.close()), submit));

  const dialog = h('dialog', { onclose: () => dialog.remove(), 'aria-label': title }, form);
  document.body.append(dialog);
  dialog.showModal();
}

function makeInput(field) {
  if (field.type === 'steps') return makeSteps(field);
  const common = { name: field.name, required: field.required, maxlength: field.max };
  let input;
  if (field.type === 'textarea') input = h('textarea', { ...common, rows: 3 });
  else if (field.type === 'select') {
    input = h('select', common, field.options.map(([value, label]) => h('option', { value }, label)));
  } else if (field.type === 'date') {
    // Same limits as the server (src/http.js), so the date picker stops typos early.
    input = h('input', { ...common, type: 'date', min: '2000-01-01', max: '2100-12-31' });
  } else input = h('input', { ...common, type: field.type ?? 'text' });
  if (field.value !== undefined) input.value = field.value;
  const hint = field.hint && h('small', {}, field.hint);
  return { element: h('label', {}, field.label, input, hint), read: () => input.value };
}

/** A list of steps. Each step can be moved up or removed. */
function makeSteps(field) {
  const list = h('ol', { class: 'steps-edit' });
  const add = (step = { action: '', expected: '' }) => {
    const item = h('li', {},
      h('input', { 'aria-label': 'What to do', placeholder: 'What to do', required: true, maxlength: 500, value: step.action }),
      h('input', { 'aria-label': 'What should happen', placeholder: 'What should happen', required: true, maxlength: 500, value: step.expected }),
      button('↑', () => item.previousElementSibling?.before(item), 'small'),
      button('✕', () => { if (list.children.length > 1) item.remove(); }, 'small'));
    item.children[2].setAttribute('aria-label', 'Move step up');
    item.children[3].setAttribute('aria-label', 'Remove step');
    list.append(item);
    return item;
  };
  (field.value ?? [undefined]).forEach((step) => add(step));
  return {
    element: h('fieldset', {}, h('legend', {}, field.label), list, button('+ Add step', () => add().firstChild.focus(), 'small')),
    read: () => [...list.children].map((item) => ({ action: item.children[0].value, expected: item.children[1].value })),
  };
}
