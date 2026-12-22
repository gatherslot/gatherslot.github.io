import { act, download, explain, h, toast } from './dom.js';
import * as db from './db.js';
import * as S from './slots.js';
import { calendar } from './calendar.js';
import { timeline } from './timeline.js';
import { RETENTION_DAYS } from './config.js';

const main = document.getElementById('main'), top = document.getElementById('top'), foot = document.getElementById('foot');
const COLOUR = '#2340a8';
const TYPES = {
  poll: ['Group poll', 'Everyone marks the times that suit them.'],
  signup: ['Sign-up sheet', 'People put their name to one or more sessions. Places can be limited.'],
  booking: ['Booking page', 'Each time can be booked once. Works for one-to-one meetings.'],
};
const linkFor = (id, token) => `${location.origin}${location.pathname}${location.search}#/p/${id}${token ? `/${token}` : ''}`;
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
const show = (title, ...nodes) => { document.title = title ? `${title} – GatherSlot` : 'GatherSlot'; main.replaceChildren(...nodes.flat().filter(Boolean)); };
const field = (label, control, hint) => h('label.field', h('span', label), hint && h('small', hint), control);
const check = (label, checked, name) => h('label.check', h('input', { type: 'checkbox', name, checked }), h('span', label));
const copy = (text, what = 'Link copied.') => act(async () => { await navigator.clipboard.writeText(text); toast(what); });
let leaveCheck = null; // Set by the editor while there are unsaved changes.

function brand(colour = COLOUR) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16));
  document.documentElement.style.setProperty('--brand', colour);
  document.documentElement.style.setProperty('--on-brand', (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1c2430' : '#ffffff');
}
function chrome(poll) {
  const u = db.user();
  brand(poll?.colour);
  top.replaceChildren(
    poll?.logo ? h('img.logo', { src: poll.logo, alt: poll.organiser || 'Logo' }) : h('a.home', { href: '#/' }, 'GatherSlot'),
    poll ? '' : u ? h('nav', h('a', { href: '#/' }, 'My polls'), h('button.link', { onclick: act(async () => { await db.signOut(); go('#/'); }) }, 'Sign out'))
      : h('nav', h('button.link', { onclick: signIn }, 'Sign in')));
  foot.replaceChildren(h('a', { href: '#/privacy' }, 'Privacy'), poll ? h('a', { href: '#/' }, 'Set up your own poll') : '');
}
const signIn = act(async () => { await db.signIn(); route(); });
const googleButton = text => h('button.primary', { onclick: signIn }, text);

// ---------------------------------------------------------------- Home

function landing() {
  const day = n => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + n); return d; };
  const slot = (n, from, to, id) => ({ id, start: day(n).setHours(from, 0, 0, 0), end: day(n).setHours(to, 0, 0, 0) });
  const demo = { type: 'poll', slots: [slot(0, 9, 10, 'a'), slot(0, 14, 16, 'b'), slot(1, 11, 12, 'c'), slot(3, 9, 10, 'd'), slot(3, 13, 14, 'e')] };
  show('', h('div.landing',
    h('div', h('h1', 'Find a time that suits the whole group'),
      h('p', 'Paint the possible times onto a calendar and send one link. People answer with a name, and no account.'),
      googleButton('Sign in with Google to set up a poll'),
      h('p.quiet', 'No limit on respondents, no adverts and no paid tier. Only organisers sign in.')),
    h('div', h('p.quiet', 'Try it: tap a time to change the answer.'), timeline(demo, { a: 'y', b: 'm', d: 'n' }, { tz: S.localZone() }).el)));
}

async function home() {
  if (!db.user()) return landing();
  const polls = await db.listPolls();
  const row = p => {
    const count = h('span', '…');
    db.countResponses(p.id).then(n => { count.textContent = n; }, () => { count.textContent = '–'; });
    const s = S.sortSlots(p.slots), tz = S.localZone();
    return h('tr',
      h('td', h('a', { href: `#/m/${p.id}` }, p.title), h('small', TYPES[p.type][0])),
      h('td', `${S.fmtDay(s[0], tz)}${s.length > 1 ? ` to ${S.fmtDay(s.at(-1), tz)}` : ''}`),
      h('td.num', count), h('td', p.finalIds.length ? 'Time chosen' : S.isOpen(p) ? 'Open' : 'Closed'),
      h('td.acts', h('button', { onclick: copy(linkFor(p.id)) }, 'Copy link'), h('a.btn', { href: `#/edit/${p.id}` }, 'Edit'), h('a.btn', { href: `#/copy/${p.id}` }, 'Duplicate')));
  };
  show('My polls', h('div.head', h('h1', 'My polls'), h('a.btn.primary', { href: '#/new' }, 'New poll')),
    polls.length ? h('div.scroll', h('table.list', h('thead', h('tr', ['Title', 'Dates', 'Responses', 'Status', ''].map(t => h('th', t)))), h('tbody', polls.map(row))))
      : h('p', 'Nothing here yet. A new poll takes a title and at least one time.'));
}

// ---------------------------------------------------------------- Editor

async function editor(mode, id) {
  if (!db.user()) return needSignIn();
  let source = null, settings = { invitees: [], notify: true, reminders: true, webhook: '' };
  if (id) {
    [source, settings] = await Promise.all([db.getOwnPoll(id), db.getSettings(id)]);
    if (!source || source.ownerUid !== db.user().uid) return missing();
  }
  const copying = mode === 'copy';
  const original = copying || !source ? [] : source.slots;
  const poll = source ? structuredClone(source) : { type: 'poll', title: '', description: '', location: '', slots: [], deadline: null, showResponses: false, comments: true, colour: COLOUR, logo: '' };
  let moved = 0;
  if (copying) {
    moved = S.weeksToFuture(poll.slots);
    // New ids: the copy starts without answers and shares nothing with the original.
    poll.slots = poll.slots.map(s => ({ ...S.shiftDays(s, moved * 7), id: S.newId() }));
    poll.title = `${poll.title} (copy)`.slice(0, 150);
    if (poll.deadline && poll.deadline < Date.now()) poll.deadline = null;
    settings = { ...settings, invitees: settings.invitees.map(i => ({ email: i.email, token: S.newId(12) })) };
    delete poll.createdAt;
  }

  const slotList = h('div');
  const cal = calendar(poll.slots, () => { drawSlots(); dirty(); });
  const dirty = () => { leaveCheck = () => confirm('Leave without saving? The changes will be lost.'); };
  function drawSlots() {
    const tz = S.localZone(), extra = poll.type === 'signup';
    slotList.replaceChildren(h('div.head', h('h3', poll.slots.length === 1 ? '1 time' : `${poll.slots.length} times`),
      poll.slots.length > 0 && h('div.acts',
        h('button', { type: 'button', onclick: () => shiftAll(-7) }, 'All one week earlier'),
        h('button', { type: 'button', onclick: () => shiftAll(7) }, 'All one week later'),
        h('button', { type: 'button', onclick: () => { if (confirm('Remove every time?')) { poll.slots.length = 0; cal.redraw(); drawSlots(); dirty(); } } }, 'Clear'))),
    h('ul.slots', S.sortSlots(poll.slots).map(s => h('li',
      h('span', S.fmtSlot(s, tz)),
      extra && h('input', { value: s.label ?? '', maxlength: 80, placeholder: 'Session name', 'aria-label': `Session name for ${S.fmtSlot(s, tz)}`, oninput: e => { s.label = e.target.value; } }),
      extra && h('input.places', { type: 'number', min: 1, max: 500, value: s.places ?? '', placeholder: 'No limit', 'aria-label': `Places for ${S.fmtSlot(s, tz)}`, oninput: e => { s.places = Math.min(500, Math.max(0, Math.floor(+e.target.value))) || null; } }),
      h('button.link', { type: 'button', 'aria-label': `Remove ${S.fmtSlot(s, tz)}`, onclick: () => { poll.slots.splice(poll.slots.indexOf(s), 1); cal.redraw(); drawSlots(); dirty(); } }, 'Remove')))));
  }
  function shiftAll(days) {
    poll.slots.forEach(s => Object.assign(s, S.shiftDays(s, days)));
    cal.show(Math.min(...poll.slots.map(s => s.start))); drawSlots(); dirty();
  }

  // Typed entry, for anyone who cannot or would rather not drag.
  const typed = { d: h('input', { type: 'date', 'aria-label': 'Date' }), a: h('input', { type: 'time', value: '09:00', 'aria-label': 'Start' }), b: h('input', { type: 'time', value: '10:00', 'aria-label': 'End' }) };
  const addTyped = () => {
    if (!typed.d.value || !typed.a.value || !typed.b.value) return toast('Fill in the date, start and end.');
    const start = new Date(`${typed.d.value}T${typed.a.value}`).getTime(); let end = new Date(`${typed.d.value}T${typed.b.value}`).getTime();
    if (end <= start) end = S.shiftDays({ start, end }, 1).end;
    const s = { id: S.newId(), start, end };
    if (poll.slots.some(x => S.slotKey(x) === S.slotKey(s))) return toast('That time is already there.');
    poll.slots.push(s); cal.show(start); drawSlots(); dirty();
  };

  let logo = poll.logo;
  const logoBox = h('span');
  const drawLogo = () => logoBox.replaceChildren(...(logo ? [h('img.logo', { src: logo, alt: 'Current logo' }), h('button.link', { type: 'button', onclick: () => { logo = ''; drawLogo(); dirty(); } }, 'Remove logo')] : []));
  const pickLogo = act(async e => { const f = e.target.files[0]; if (f) { logo = await shrink(f); drawLogo(); } });
  const toLocal = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

  const form = h('form', { oninput: dirty, onsubmit: e => e.preventDefault() },
    h('fieldset.types', h('legend', 'Type'), Object.entries(TYPES).map(([k, [name, what]]) => h('label',
      h('input', { type: 'radio', name: 'type', value: k, checked: poll.type === k, disabled: mode === 'edit' && poll.type !== k, onchange: () => { poll.type = k; drawSlots(); } }), h('span', h('b', name), h('small', what))))),
    field('Title', h('input', { name: 'title', value: poll.title, maxlength: 150, required: true })),
    h('h2', 'Times'),
    h('p.quiet', `Drag on the calendar to add a time. Drag a time to move it, or its lower edge to change its length. Times are in ${S.localZone().replaceAll('_', ' ')}; everyone else sees their own local time.`),
    mode === 'edit' && h('p.quiet', 'The link stays the same. Answers are kept for times that do not change, and a moved time counts as a new one.'),
    moved > 0 && h('p.note', `The original dates have passed, so every time was moved ${moved} ${moved === 1 ? 'week' : 'weeks'} later.`),
    cal.el, h('div.typed', typed.d, typed.a, 'to', typed.b, h('button', { type: 'button', onclick: addTyped }, 'Add time')), slotList,
    h('h2', 'Details'),
    field('Description', h('textarea', { name: 'description', rows: 3, maxlength: 3000, value: poll.description })),
    field('Place or meeting link', h('input', { name: 'location', value: poll.location, maxlength: 500 }), 'A room, address, or a Meet, Zoom, Teams or Webex link'),
    field('Organiser name', h('input', { name: 'organiser', value: poll.organiser ?? db.user().displayName ?? '', maxlength: 100 }), 'Shown to everyone with the link'),
    h('h2', 'Responses'),
    field('Deadline', h('input', { type: 'datetime-local', name: 'deadline', value: poll.deadline ? toLocal(poll.deadline) : '' }), 'Leave empty for no deadline'),
    check('Let respondents see each other’s names and answers', poll.showResponses, 'showResponses'),
    check('Allow comments', poll.comments, 'comments'),
    h('h2', 'Email'),
    check(`Email me at ${db.user().email} about new and changed responses, and when the deadline passes`, settings.notify, 'notify'),
    field('Invite by email', h('textarea', { name: 'invitees', rows: 3, value: settings.invitees.map(i => i.email).join('\n') }), 'Optional. One address per line. Invitations are sent from the results page, which also shows who has not answered. Respondents never see this list.'),
    check('Remind invited people who have not answered, one to two days before the deadline', settings.reminders, 'reminders'),
    h('details', h('summary', 'Logo, colour and Zapier'),
      field('Colour', h('input', { type: 'color', name: 'colour', value: poll.colour })),
      field('Logo', h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: pickLogo })), logoBox,
      field('Zapier webhook', h('input', { type: 'url', name: 'webhook', value: settings.webhook, placeholder: 'https://hooks.zapier.com/…' }), 'Called whenever new responses arrive')),
    h('div.save', h('button.primary', { type: 'button', onclick: act(save) }, mode === 'edit' ? 'Save changes' : 'Save and get link'), h('a.btn', { href: mode === 'edit' ? `#/m/${id}` : '#/' }, 'Cancel')));

  async function save() {
    const f = Object.fromEntries(new FormData(form));
    if (!f.title.trim()) { form.elements.title.focus(); return toast('Add a title.'); }
    if (!poll.slots.length) { cal.el.scrollIntoView({ block: 'center' }); return toast('Add at least one time.'); }
    if (poll.slots.length > 1000) return toast('A poll can hold up to 1 000 times.');
    if (f.webhook && !f.webhook.startsWith('https://hooks.zapier.com/')) return toast('The Zapier address must start with https://hooks.zapier.com/');
    const invitees = S.parseInvitees(f.invitees, settings.invitees);
    if (invitees.length > 500) return toast('A poll can hold up to 500 invited addresses.');
    const deadline = f.deadline ? new Date(f.deadline).getTime() : null;
    const slots = S.reconcileIds(original, poll.slots).map(s => ({
      id: s.id, start: s.start, end: s.end, allDay: !!s.allDay,
      label: poll.type === 'signup' ? (s.label ?? '').trim() : '', places: poll.type === 'booking' ? 1 : poll.type === 'signup' ? s.places ?? null : null,
    }));
    const same = mode === 'edit' && source.deadline === deadline;
    const data = {
      type: poll.type, title: f.title.trim(), description: f.description.trim(), location: f.location.trim(), organiser: f.organiser.trim(),
      slots, deadline, showResponses: !!f.showResponses, comments: !!f.comments, colour: f.colour, logo, timezone: S.localZone(),
      closed: mode === 'edit' ? source.closed : false,
      finalIds: mode === 'edit' ? source.finalIds.filter(x => slots.some(s => s.id === x)) : [],
      remindAt: !f.reminders || !invitees.length ? 0 : same && settings.reminders && settings.invitees.length ? source.remindAt : S.reminderTime(deadline),
      deadlineMailAt: same ? source.deadlineMailAt : deadline ?? 0,
    };
    if (mode === 'edit') data.createdAt = source.createdAt;
    const saved = await db.savePoll(mode === 'edit' ? id : null, data, { notify: !!f.notify, reminders: !!f.reminders, webhook: f.webhook, invitees });
    leaveCheck = null; toast('Saved.'); go(`#/m/${saved}`);
  }
  drawLogo(); drawSlots();
  show(mode === 'edit' ? 'Edit' : 'New poll', h('h1', { edit: 'Edit poll', copy: 'Duplicate poll', new: 'New poll' }[mode]), form);
  if (copying) { dirty(); form.elements.title.select(); }
}

async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('That file could not be read as an image.'); });
  for (const width of [480, 320, 200]) {
    const k = Math.min(1, width / img.width, 160 / img.height);
    const c = h('canvas', { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/png');
    if (url.length < 150000) return url;
  }
  throw new Error('That logo is too detailed. Try a simpler image.');
}

// ---------------------------------------------------------------- Results

async function manage(id) {
  if (!db.user()) return needSignIn();
  const [poll, settings, responses, sent] = await Promise.all([db.getOwnPoll(id), db.getSettings(id), db.getResponses(id), db.getMailLog(id)]);
  if (!poll || poll.ownerUid !== db.user().uid) return missing();
  const tz = S.localZone(), url = linkFor(id), slots = S.sortSlots(poll.slots), isPoll = poll.type === 'poll';
  const totals = S.tally(slots, responses), best = S.ranked(slots, responses), topScore = responses.length ? best[0].y + best[0].m : 0;
  const redo = () => manage(id);
  const patch = (changes, text) => act(async () => { await db.patchPoll(id, changes); toast(text); await redo(); });
  const file = poll.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'poll';
  const answered = new Set(responses.map(r => r.invite).filter(Boolean));
  const waiting = settings.invitees.filter(i => !answered.has(i.token));

  const table = h('div.scroll', h('table.grid', h('thead', h('tr', h('th', 'Name'), slots.map(s => {
    const t = totals.get(s.id), score = t.y + t.m;
    return h(isPoll && topScore && score === topScore ? 'th.best' : 'th', h('span', S.fmtDay(s, tz)), h('b', S.fmtTime(s, tz)), s.label && h('span', s.label),
      h('small', isPoll ? `${t.y} yes, ${t.m} if need be` : s.places ? `${t.y} of ${s.places} taken` : `${t.y} signed up`));
  }), h('th', 'Comment'), h('th'))),
  h('tbody', responses.map(r => h('tr', h('th', r.name), slots.map(s => {
    const a = r.answers[s.id]; return h(a ? `td.${a}` : 'td', { title: a && isPoll ? S.ANSWERS[a] : '' }, a ? (isPoll ? S.ANSWERS[a] : 'Booked') : '–');
  }), h('td.comment', r.comment), h('td.acts',
    h('button.link', { 'aria-label': `Edit ${r.name}`, onclick: () => editPerson(r) }, 'Edit'),
    h('button.link', { 'aria-label': `Remove ${r.name}`, onclick: act(async () => { if (confirm(`Remove ${r.name} and their answers?`)) { await db.deleteResponse(id, r.id); await redo(); } }) }, 'Remove')))))));

  async function editPerson(r) {
    const answers = { ...(r?.answers ?? {}) }, name = h('input', { value: r?.name ?? '', maxlength: 80, required: true }), comment = h('textarea', { rows: 2, maxlength: 1000, value: r?.comment ?? '' });
    const claims = await db.getClaims(id);
    const left = s => (s.places ? s.places - claims.filter(c => c.slot === s.id && c.rid !== r?.id).length : null);
    const box = h('dialog', { onclose: () => box.remove() }, h('h2', r ? `Edit ${r.name}` : 'Add a person'), field('Name', name),
      timeline(poll, answers, { tz, left }).el, field('Comment', comment),
      h('div.acts', h('button.primary', { onclick: act(async () => {
        if (!name.value.trim()) return name.focus();
        await db.saveAsOrganiser(poll, r?.id, { name: name.value.trim(), answers: clean(answers, poll), comment: comment.value.trim(), invite: r?.invite ?? '' });
        box.close(); await redo();
      }) }, 'Save'), h('button', { onclick: () => box.close() }, 'Cancel')));
    document.body.append(box); box.showModal();
  }

  const exportXlsx = act(async () => {
    const { default: write } = await import('../vendor/xlsx.js');
    const cell = (v, head) => ({ value: v, type: typeof v === 'number' ? Number : String, ...(head ? { fontWeight: 'bold', wrap: true } : {}) });
    const rows = S.resultRows(poll, responses, tz).map((r, i) => r.map((v, j) => (v === '' ? null : cell(v, i === 0 || j === 0))));
    const blob = await write(rows, { columns: rows[0].map(() => ({ width: 20 })), stickyRowsCount: 1, stickyColumnsCount: 1 }).toBlob();
    download(`${file}.xlsx`, blob, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  const chosen = new Set(poll.finalIds);
  const mail = (kind, text) => act(async () => { await db.requestMail(id, kind); toast(text); });

  show(poll.title,
    h('p.crumb', h('a', { href: '#/' }, 'My polls')),
    h('div.head', h('h1', poll.title), h('div.acts', h('a.btn', { href: `#/edit/${id}` }, 'Edit times and details'), h('a.btn', { href: `#/copy/${id}` }, 'Duplicate'))),
    h('p', `${TYPES[poll.type][0]}. ${S.isOpen(poll) ? 'Open for responses' : 'Closed'}${poll.deadline ? `, deadline ${S.fmtMoment(poll.deadline, tz)}` : ''}. ${poll.showResponses ? 'Respondents can see each other’s answers.' : 'Only you can see the answers.'}`),
    h('div.share', h('input', { value: url, readonly: true, 'aria-label': 'Link to share', onfocus: e => e.target.select() }), h('button.primary', { onclick: copy(url) }, 'Copy link'), h('a.btn', { href: url, target: '_blank' }, 'Open')),
    h('div.acts',
      h('button', { onclick: patch({ showResponses: !poll.showResponses }, poll.showResponses ? 'Answers are now hidden.' : 'Answers are now visible to respondents.') }, poll.showResponses ? 'Hide answers from respondents' : 'Show answers to respondents'),
      S.isOpen(poll) ? h('button', { onclick: patch({ closed: true }, 'Closed.') }, 'Close poll')
        : h('button', { onclick: patch({ closed: false, ...(poll.deadline && poll.deadline < Date.now() ? { deadline: null, remindAt: 0 } : {}) }, 'Open again.') }, poll.deadline && poll.deadline < Date.now() ? 'Reopen without deadline' : 'Reopen poll')),
    h('div.head', h('h2', responses.length === 1 ? '1 response' : `${responses.length} responses`), h('div.acts',
      h('button', { onclick: () => editPerson(null) }, 'Add a person'),
      h('button', { disabled: !responses.length, onclick: () => download(`${file}.csv`, S.toCsv(S.resultRows(poll, responses, tz)), 'text/csv;charset=utf-8') }, 'Download CSV'),
      h('button', { disabled: !responses.length, onclick: exportXlsx }, 'Download Excel'), h('button', { onclick: act(redo) }, 'Refresh'))),
    responses.length ? table : h('p', 'No responses yet. Share the link to start collecting them.'),
    isPoll && [h('h2', 'Choose the time'), h('p.quiet', 'Ordered from best to worst. The chosen time appears on the shared page with calendar buttons.'),
      h('ul.choose', best.map(({ slot, y, m, n }) => h('li', h('label.check', h('input', { type: 'checkbox', checked: chosen.has(slot.id), onchange: e => (e.target.checked ? chosen.add(slot.id) : chosen.delete(slot.id)) }), h('span', S.fmtSlot(slot, tz))), h('small', `${y} yes, ${m} if need be, ${n} no`)))),
      h('div.acts', h('button.primary', { onclick: act(async () => { await db.patchPoll(id, { finalIds: [...chosen], closed: chosen.size > 0 }); toast(chosen.size ? 'Time chosen and poll closed.' : 'Choice cleared and poll reopened.'); await redo(); }) }, 'Save choice'),
        poll.finalIds.length > 0 && settings.invitees.length > 0 && h('button', { onclick: mail('final', 'The chosen time will be emailed within about five minutes.') }, 'Email the choice to invited people'),
        poll.finalIds.length > 0 && h('button', { onclick: () => download(`${file}.ics`, S.toIcs(poll, slots.filter(s => poll.finalIds.includes(s.id)), url), 'text/calendar') }, 'Calendar file'))],
    settings.invitees.length > 0 && [h('div.head', h('h2', `Invited: ${settings.invitees.length - waiting.length} of ${settings.invitees.length} answered`), h('div.acts',
      h('button', { onclick: mail('invite', 'Invitations will go out within about five minutes.') }, 'Send invitations'),
      h('button', { disabled: !waiting.length, onclick: mail('reminder', 'Reminders will go out within about five minutes.') }, 'Remind those waiting'))),
      h('ul.slots', settings.invitees.map(i => h('li', h('span', i.email), h('small', answered.has(i.token) ? 'Answered' : sent[i.token] ? `Invited ${S.fmtMoment(sent[i.token], tz)}` : 'Not invited yet'), h('button.link', { onclick: copy(linkFor(id, i.token), 'Personal link copied.') }, 'Copy personal link'))))],
    h('p.danger', h('button.link', { onclick: act(async () => { if (confirm(`Delete “${poll.title}” and all its responses? This cannot be undone.`)) { await db.deletePoll(id); toast('Deleted.'); go('#/'); } }) }, 'Delete this poll'),
      ` Otherwise it is deleted ${RETENTION_DAYS} days after its last date.`));
}

// ---------------------------------------------------------------- Respond

const clean = (answers, poll) => Object.fromEntries(poll.slots.filter(s => answers[s.id]).map(s => [s.id, answers[s.id]]));

async function respond(id, token = '') {
  const poll = await db.getPoll(id);
  if (!poll) return missing('This link does not lead to a poll. It may have been deleted, or part of the link may be missing.');
  chrome(poll);
  const limited = Object.keys(poll.caps ?? {}).length > 0;
  let [mine, claims, others] = await Promise.all([db.getMyResponse(id), limited ? db.getClaims(id) : [], poll.showResponses ? db.getVisibleResponses(id) : []]);
  let tz = S.localZone();
  const open = S.isOpen(poll), answers = { ...(mine?.answers ?? {}) };
  const left = s => (s.places ? Math.max(0, s.places - claims.filter(c => c.slot === s.id && c.rid !== mine?.id).length) : null);
  const name = h('input', { value: mine?.name ?? '', maxlength: 80, autocomplete: 'name', required: true });
  const comment = h('textarea', { rows: 2, maxlength: 1000, value: mine?.comment ?? '' });
  const body = h('div'), seen = h('div');

  function draw() {
    const finals = S.sortSlots(poll.slots.filter(s => poll.finalIds.includes(s.id)));
    const t = timeline(poll, answers, { tz, left, readonly: !open, isNew: () => !!mine });
    body.replaceChildren(...[
      finals.length > 0 && h('section.final', h('h2', 'Chosen time'), finals.map(s => h('p', h('b', S.fmtSlot(s, tz)), h('span.acts', calendarButtons([s])))) ),
      open && h('p', { poll: 'Tap a time to move through yes, if need be and no.', signup: 'Tap every session you want to join.', booking: 'Tap the time you want to book.' }[poll.type]),
      poll.slots.length > 0 && t.el].filter(Boolean));
  }
  const calendarButtons = list => [h('button', { type: 'button', onclick: () => download('gatherslot.ics', S.toIcs(poll, list, linkFor(id)), 'text/calendar') }, 'Calendar file'),
    list.length === 1 && h('a.btn', { href: S.googleCalendarUrl(poll, list[0], linkFor(id)), target: '_blank', rel: 'noopener' }, 'Google Calendar')];
  function drawOthers() {
    if (!poll.showResponses) return seen.replaceChildren();
    const slots = S.sortSlots(poll.slots), isPoll = poll.type === 'poll';
    seen.replaceChildren(h('h2', others.length === 1 ? '1 response so far' : `${others.length} responses so far`), others.length ? h('div.scroll', h('table.grid', h('thead', h('tr', h('th', 'Name'), slots.map(s => h('th', h('span', S.fmtDay(s, tz)), h('b', S.fmtTime(s, tz)))), h('th', 'Comment'))),
      h('tbody', others.map(r => h('tr', h('th', r.name), slots.map(s => { const a = r.answers[s.id]; return h(a ? `td.${a}` : 'td', a ? (isPoll ? S.ANSWERS[a] : 'Booked') : '–'); }), h('td.comment', r.comment)))))) : '');
  }
  const zones = [...new Set([tz, 'UTC', ...Intl.supportedValuesOf('timeZone')])];
  const submit = act(async () => {
    if (!name.value.trim()) { name.focus(); return toast('Add your name.'); }
    const a = clean(answers, poll);
    if (!Object.keys(a).length && !(mine && poll.type !== 'poll')) return toast('Mark at least one time first.');
    try {
      await db.submitResponse(poll, { name: name.value.trim(), answers: a, comment: comment.value.trim(), invite: mine?.invite || token });
    } catch (e) {
      if (!(e instanceof db.SlotFull)) throw e;
      claims = await db.getClaims(id); delete answers[e.message]; draw();
      return toast('Someone has just taken that time. Please choose another.');
    }
    const booked = poll.type === 'poll' ? [] : S.sortSlots(poll.slots.filter(s => a[s.id]));
    show(poll.title, h('h1', mine ? 'Your answer has been updated' : 'Thank you, your answer has been saved'),
      booked.length > 0 && [h('ul', booked.map(s => h('li', S.fmtSlot(s, tz) + (s.label ? `, ${s.label}` : '')))), h('p.acts', calendarButtons(booked))],
      h('p', open && 'To change it, open the same link again in this browser.'), h('button', { onclick: act(() => respond(id, token)) }, 'Change my answer'));
    main.focus();
  });

  draw(); drawOthers();
  show(poll.title,
    h('h1', poll.title), poll.organiser && h('p.quiet', `Organised by ${poll.organiser}`),
    poll.description && h('p.desc', poll.description),
    poll.location && h('p', 'Place: ', /^https?:\/\/\S+$/.test(poll.location) ? h('a', { href: poll.location, target: '_blank', rel: 'noopener noreferrer' }, poll.location) : poll.location),
    h('div.meta', h('label.inline', 'Times shown in', h('select', { onchange: e => { tz = e.target.value; draw(); drawOthers(); } }, zones.map(z => h('option', { value: z, selected: z === tz }, z.replaceAll('_', ' '))))),
      poll.deadline && open && h('span', `Answer by ${S.fmtMoment(poll.deadline, tz)}`)),
    !open && !poll.finalIds.length && h('p.note', 'This poll is closed and no longer takes answers.'),
    body,
    open && h('form.answer', { onsubmit: e => { e.preventDefault(); } }, field('Your name', name), poll.comments && field('Comment (optional)', comment),
      h('button.primary', { type: 'button', onclick: submit }, mine ? 'Update my answer' : 'Send my answer'),
      h('p.quiet', poll.showResponses ? 'Everyone with this link can see your name, answers and comment.' : 'Only the organiser can see your name, answers and comment.')),
    seen);
}

// ---------------------------------------------------------------- Other pages and routing

const missing = (text = 'This poll was not found, or it belongs to a different account.') => show('Not found', h('h1', 'Nothing here'), h('p', text));
const needSignIn = () => show('Sign in', h('h1', 'Sign in to manage polls'), h('p', 'Organisers sign in with Google. Answering a poll never needs an account.'), googleButton('Sign in with Google'));
const privacy = () => show('Privacy', h('div.prose', h('h1', 'Privacy'),
  h('p', 'GatherSlot is a personal, non-commercial project. It has no adverts, analytics or tracking.'),
  h('h2', 'If you answer a poll'),
  h('p', 'The site stores your name, answers and optional comment. The organiser can see them. Other respondents can see them only if the organiser allows it, and the page says so before you send. A random identifier in your browser lets you change your answer later.'),
  h('h2', 'If you organise a poll'),
  h('p', 'The site stores your Google account identifier, your email address and the poll. Your email address and your list of invited people are not visible to respondents. Invited people see your address when an invitation is sent.'),
  h('h2', 'Links'), h('p', 'Every poll has a long random link and is not listed anywhere. Anyone who receives the link can open the poll.'),
  h('h2', 'Storage and deletion'), h('p', `Data is stored in Google Firebase. The organiser can delete a poll or a single response at any time. Polls are otherwise deleted about ${RETENTION_DAYS} days after their last date or deadline.`)));

let current = location.hash;
async function route() {
  if (leaveCheck && location.hash !== current && !leaveCheck()) { history.replaceState(null, '', current || '#/'); return; }
  leaveCheck = null; current = location.hash;
  const [, page = '', id, token] = location.hash.split('/');
  main.replaceChildren(h('p.quiet', 'Loading…'));
  try {
    if (page !== 'p') { await db.authReady(); chrome(); }
    await ({ '': home, new: () => editor('new'), edit: () => editor('edit', id), copy: () => editor('copy', id), m: () => manage(id), p: () => respond(id, token), privacy }[page] ?? missing)();
  } catch (e) { console.error(e); show('Problem', h('h1', 'That did not load'), h('p', explain(e)), h('button', { onclick: route }, 'Try again')); }
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (leaveCheck) e.preventDefault(); });
route();
