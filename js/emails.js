import { h } from './dom.js';
import { findEmails, isEmail } from './slots.js';

/**
 * Email addresses in a numbered table, one per row. There is always an empty row at the end, and a
 * pasted list is spread over the rows. `read()` gives the filled rows and the first one with a mistake.
 */
export function emailTable(addresses, onchange = () => {}) {
  const body = h('div.mail-rows'), count = h('small', { role: 'status' });
  const inputs = () => [...body.querySelectorAll('input')], filled = () => inputs().filter(i => i.value.trim());

  function check(input) {
    const bad = input.value.trim() !== '' && !isEmail(input.value.trim());
    input.setAttribute('aria-invalid', String(bad));
    input.title = bad ? 'This is not a complete email address.' : '';
    return !bad;
  }
  function tidy() {
    const all = inputs();
    if (!all.length || all.at(-1).value.trim()) body.append(row(''));
    inputs().forEach((input, i) => {
      input.setAttribute('aria-label', `Email address ${i + 1}`);
      input.previousElementSibling.textContent = i + 1;
      input.nextElementSibling.setAttribute('aria-label', `Remove row ${i + 1}`);
    });
    const n = filled().length;
    count.textContent = n === 1 ? '1 address' : `${n} addresses`;
  }
  function remove(el) {
    const i = [...body.children].indexOf(el);
    el.remove(); while (body.children.length < 3) body.append(row(''));
    tidy(); inputs()[Math.min(Math.max(0, i - 1), body.children.length - 1)].focus(); onchange();
  }
  function row(value) {
    const input = h('input', {
      value, inputmode: 'email', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: 254,
      oninput: () => { if (input.getAttribute('aria-invalid') === 'true') check(input); tidy(); }, onblur: () => check(input),
      onkeydown: e => {
        const all = inputs(), i = all.indexOf(input);
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && all[i + 1])) { e.preventDefault(); (all[i + 1] ?? input).focus(); }
        else if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); all[i - 1].focus(); }
        else if (e.key === 'Backspace' && !input.value && i > 0) { e.preventDefault(); remove(el); }
      },
      onpaste: e => {
        const list = findEmails(e.clipboardData.getData('text'));
        if (!list.length || (list.length === 1 && input.value)) return;
        e.preventDefault();
        const added = (input.value.trim() ? list : list.slice(1)).map(row);
        if (!input.value.trim()) { input.value = list[0]; check(input); }
        el.after(...added); tidy(); (added.at(-1) ?? el).querySelector('input').focus(); onchange();
      },
    });
    const el = h('div.mail-row', h('span'), input, h('button', { type: 'button', onclick: () => remove(el) }, '×'));
    return el;
  }

  body.append(...addresses.map(row)); while (body.children.length < 3) body.append(row(''));
  tidy();
  return {
    el: h('div.mail-table', { role: 'group', 'aria-label': 'People to invite' }, h('div.mail-head', h('span', 'No.'), h('span', 'Email address'), h('span')), body, h('div.mail-foot', count)),
    read: () => ({ list: filled().map(i => i.value.trim()), wrong: filled().find(i => !check(i)) }),
  };
}
