import { act, download, explain, h, toast } from './dom.js';
import * as db from './db.js';
import * as S from './slots.js';
import { calendar } from './calendar.js';
import { emailTable } from './emails.js';
import { answerCalendar, board, icon } from './board.js';
import { colourField } from './colour.js';
import { display, forDark, inkOn, isDark, setTheme, shade } from './display.js';
import { LAYOUTS, rankBoard, rankCell, rankDemo, rankResults, rankSummary } from './rank.js';
import { OTHERS, dateCalendar, dateExample, dateRange, dateResults, dateSummary, needed, suggested } from './dates.js';
import { allocation, dialog } from './allocation.js';
import { cascadeExample, cascadeManager, cascadePage, freshCascade } from './cascade.js';
import { addToCalendar, calendarList } from './addtocalendar.js';
import { zip } from './zip.js';
import { proposalForm, proposalLine } from './proposals.js';
import { RETENTION_DAYS, SIGN_IN } from './config.js';

const main = document.getElementById('main'), top = document.getElementById('top'), foot = document.getElementById('foot');
const COLOUR = '#2340a8', links = h('div.links');
const TYPES = {
  poll: ['Group poll', 'Everyone marks the times that suit them.'],
  dates: ['Date finder', 'People mark whole days on a calendar as available, maybe or not available. Use it for a trip, a visit or any event of one or more days.'],
  rank: ['Preference ranking', 'People put the times in order, best first, and can say why. Use it when most times are possible and you want to know which one people like best. Once people have responded, you can also give each person one of the times.'],
  signup: ['Sign-up sheet', 'People put their name to one or more sessions. Places can be limited, with a waiting list if you want one.'],
  booking: ['Booking page', 'Each time can be booked once. Works for one-to-one meetings, with a waiting list if you want one.'],
  cascade: ['Cascading bookings', 'People respond in two or more stages, and each stage offers only the times that the earlier ones leave. Use it when a time depends on the availability of others, such as a presentation that needs a judge and a mentor.'],
};
const WAITLIST = { '': 'No waiting list', first: 'Yes, first come, first served', choose: 'Yes, I choose who is next' };
const FIRST_STEP = { poll: 'Availability', rank: 'Preference ranking', signup: 'Session selection', booking: 'Time selection', dates: 'Availability' };
/** Shows a respondent both steps, with the current one marked. */
const stages = (now, type) => h('ol.stages', { 'aria-label': 'Steps' }, [FIRST_STEP[type], 'Review and submission'].map((name, i) => h('li', i === now ? { 'aria-current': 'step' } : {}, h('small', `Step ${i + 1} of 2`), h('b', name))));
const CHOOSE = { signup: 'Choose every session you want to join.', booking: 'Choose the time you want to book.' };
const linkFor = (id, token) => `${location.origin}${location.pathname}${location.search}#/p/${id}${token ? `/${token}` : ''}`;
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
const show = (title, ...nodes) => { document.title = title ? `${title} – GatherSlot` : 'GatherSlot'; main.replaceChildren(...nodes.flat(Infinity).filter(Boolean)); };
const field = (label, control, hint) => h('label.field', h('span', label), hint && h('small', hint), control);
const check = (label, checked, name) => h('label.check', h('input', { type: 'checkbox', name, checked }), h('span', label));
const copy = (text, what = 'Link copied.') => act(async () => { await navigator.clipboard.writeText(text); toast(what); });
let stopLive = () => {}; // Ends the live updates of the page that is open.
/** Follows the taken places of a poll for as long as this page is open. */
function follow(id, changed, waitlist = false) {
  let on = true, end = () => {};
  stopLive(); stopLive = () => { on = false; end(); };
  import('./live.js').then(m => { if (on) end = m.watchClaims(id, (list, waiting) => { if (on) changed(list, waiting); }, waitlist); }).catch(e => console.warn('No live updates:', e));
}
let leaveCheck = null; // Set by the editor while there are unsaved changes.

const poweredBy = (tag = 'a') => h(`${tag}.powered`, tag === 'a' ? { href: '#/' } : {}, 'Powered by', h('img', { src: 'icon.svg?v=4', alt: '', width: 20, height: 20 }), h('b', 'GatherSlot'));
let painted = COLOUR;
function brand(chosen = COLOUR) {
  painted = chosen;
  const colour = !isDark() ? chosen : chosen === COLOUR ? '#9fb0e6' : forDark(chosen);
  document.documentElement.style.setProperty('--brand', colour);
  document.documentElement.style.setProperty('--on-brand', inkOn(colour));
}
addEventListener('themechange', () => brand(painted));
/** The menu of someone who is signed in. */
const account = (() => {
  const open = on => { list.hidden = !on; button.setAttribute('aria-expanded', String(on)); };
  const button = h('button.menu', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'account-menu', onclick: () => open(list.hidden) }, 'My account', h('i.chevron', { 'aria-hidden': 'true' }));
  const list = h('nav.account-menu', { id: 'account-menu', 'aria-label': 'My account', hidden: true, onclick: () => open(false) }, h('a', { href: '#/' }, 'My polls'), h('a', { href: '#/profile' }, 'Profile'),
    h('button', { type: 'button', onclick: act(async () => { await db.signOut(); go('#/'); }) }, 'Sign out'));
  const el = h('div.account', { onfocusout: e => { if (e.relatedTarget && !el.contains(e.relatedTarget)) open(false); } }, button, list);
  document.addEventListener('pointerdown', e => { if (!el.contains(e.target)) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !list.hidden) { open(false); button.focus(); } });
  addEventListener('hashchange', () => open(false));
  return el;
})();
function chrome(poll) {
  const u = db.user();
  brand(poll?.colour);
  top.replaceChildren(
    poll?.logo ? h('img.logo', { src: poll.logo, alt: poll.organiser || 'Logo' }) : h('a.home', { href: '#/' }, h('img', { src: 'icon.svg?v=4', alt: '', width: 30, height: 30 }), 'GatherSlot'), display,
    poll ? '' : u ? account : h('nav', h('a', { href: '#/signin' }, 'Sign in')));
  links.replaceChildren(h('a', { href: '#/privacy' }, 'Privacy and use'), poll ? h('a', { href: '#/' }, 'Set up your own poll') : '');
  // A page with the logo of the organiser still says which site it is on.
  foot.replaceChildren(...(poll?.logo ? [poweredBy()] : []), links);
}

/** Every way to sign in, with the email form folded away until it is wanted. */
function signInBox() {
  // An account that was made stays signed in even if its confirmation email failed, so the page moves on then too.
  const enter = fn => act(async e => { try { await fn(e); } finally { if (db.user()) { if (location.hash === '#/signin') go('#/'); else route(); } } });
  let asked = ''; // The address that already got a link. Asking again sends Firebase's own email.
  const box = h('div.signin'), email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true });
  const choices = () => box.replaceChildren(
    ...[['google', 'Google'], ['microsoft', 'Microsoft'], ['github', 'GitHub'], ['email', 'email']].filter(([kind]) => SIGN_IN[kind]).map(([kind, name]) =>
      h('button', { onclick: kind === 'email' ? () => { form(false); email.focus(); } : enter(() => db.signIn(kind)) }, h('img', { src: `logos/${kind}.svg`, alt: '', width: 20, height: 20 }), `Sign in with ${name}`)));
  function form(isNew) {
    const password = h('input', { type: 'password', name: 'password', autocomplete: isNew ? 'new-password' : 'current-password', required: true, minlength: isNew ? 10 : null });
    const send = h('button.primary', isNew ? 'Set up account' : 'Sign in');
    const submit = enter(() => (isNew ? db.newAccount : db.signInWithPassword)(email.value.trim(), password.value));
    box.replaceChildren(h('form', { onsubmit: async e => { e.preventDefault(); send.disabled = true; await submit(); send.disabled = false; } },
      field('Email address', email), field('Password', password, isNew ? 'At least 10 characters. A few unrelated words work well.' : null), send,
      h('div.acts', h('button.link', { type: 'button', onclick: () => form(!isNew) }, isNew ? 'I already have an account' : 'Set up an account'),
        !isNew && h('button.link', { type: 'button', onclick: act(async () => {
          if (!email.value.trim() || !email.checkValidity()) { email.focus(); return toast('Fill in your email address first.'); }
          const address = email.value.trim(), again = asked === address;
          await db.resetPassword(address, again); asked = address;
          toast(again ? 'Sent again, this time by Google Firebase. It looks plainer.' : 'If there is an account for that address, a link arrives within a minute or two. Look in junk too.');
        }) }, 'Forgot password'),
        h('button.link', { type: 'button', onclick: choices }, 'Other ways to sign in'))));
  }
  choices();
  return box;
}

// ---------------------------------------------------------------- Home

/** A small picture of each type of poll, in shades of the GatherSlot blue: `s` strong, `m` medium, `l` light and `o` open. `n` is the red of a no, in the answer colours that are in use. */
function kindPicture(k) {
  const r = (x, y, w, h, c, rx = 1.5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" class="${c}"/>`;
  const person = (x, c) => `<circle cx="${x + 6}" cy="11" r="4.6" class="${c}"/><path d="M${x} 33v-6.5a6 7.5 0 0 1 12 0V33z" class="${c}"/>`;
  const shapes = {
    poll: () => [...'ssmnssmsn'].map((c, i) => r(1 + i % 3 * 21, 1 + Math.floor(i / 3) * 13.5, 18, 11, c)),
    rank: () => [r(1, 16, 19, 23, 'm'), r(21.5, 3, 19, 36, 's'), r(42, 24, 19, 15, 'l')],
    // Three periods that overlap on one date.
    dates: () => [r(1, 9, 30, 9, 'l'), r(11, 20, 40, 9, 'm'), r(21, 31, 40, 8, 'l'), r(21, 3, 10, 36, 's')],
    // Each stage starts where the one before it leaves off.
    cascade: () => [r(1, 2, 26, 11, 'l'), r(18, 14.5, 26, 11, 'm'), r(35, 27, 26, 11, 's')],
    // Three people have signed up and there is a place left.
    signup: () => [person(1, 's'), person(17, 's'), person(33, 's'), person(49, 'o')],
    // A calendar page with one time taken.
    booking: () => [r(1, 4, 48, 35, 'o', 2.5), '<path d="M1 13V6.5A2.5 2.5 0 0 1 3.5 4h43A2.5 2.5 0 0 1 49 6.5V13z" class="n"/><path d="M13 1v6M37 1v6" class="line"/>', ...[...'oosooo'].map((c, i) => r(7 + i % 3 * 13, 17.5 + Math.floor(i / 3) * 10.5, 10, 7.5, c, 1))],
  };
  const el = h('span.picture', { 'aria-hidden': 'true' }); el.innerHTML = `<svg viewBox="0 0 62 40">${shapes[k]().join('')}</svg>`; return el;
}
function landing() {
  const day = n => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + n); return d; };
  const slot = (n, from, to, id) => ({ id, start: day(n).setHours(from, from % 1 * 60, 0, 0), end: day(n).setHours(to, to % 1 * 60, 0, 0) });
  const session = (n, from, to, label, places) => ({ ...slot(n, from, to, label), label, places }), tz = S.localZone();
  // One example of each type of poll, to try out. Nothing is saved.
  const free = { Beginners: 5, Improvers: 0, 'Open practice': 2, 'Show evening': 11 };
  const examples = {
    poll: ['State whether each proposed meeting time suits you.',
      { slots: [slot(0, 9, 10, 'a'), slot(0, 14, 16, 'b'), slot(1, 11, 12, 'c'), slot(3, 9, 10, 'd'), slot(3, 14, 16, 'e')] }, { a: 'y', b: 'm', d: 'n' }],
    dates: ['Mark on a calendar the days on which you are available.', {}, {}],
    rank: ['Rank the proposed times from most to least preferred.',
      { rankBy: 'sort', slots: [slot(0, 9, 10, 'a'), slot(0, 14, 16, 'b'), slot(1, 11, 12, 'c'), slot(3, 9, 10, 'd')] }, { b: 1, d: 2, a: 3, c: 'n' }],
    signup: ['Register your name for the sessions you wish to attend.',
      { waitlist: 'first', slots: [session(0, 18, 19, 'Beginners', 8), session(0, 19, 20, 'Improvers', 6), session(2, 18, 20, 'Open practice', 10), session(4, 19, 21, 'Show evening', 40)] }, { Beginners: 'y', 'Show evening': 'y' }],
    booking: ['Reserve one free time for an individual appointment.',
      { waitlist: 'first', slots: [0, 1, 3].flatMap(n => [9, 9.5, 10, 10.5].map(t => ({ ...slot(n, t, t + .5, `${n}-${t}`), places: 1 }))) }, { '1-9.5': 'y' }],
    cascade: ['Mark your availability after others have marked theirs.', {}, {}],
  };
  const SHARED = { signup: 'Many people can join the same session.', booking: 'Each time is for one person only.' }, FULL = 'If it is full, you can join its waiting list.';
  // Two people already wait for every full time.
  const wait = { count: () => 2, place: () => 3 };
  const left = { signup: s => free[s.id], booking: s => (['0-9', '0-10', '1-10.5', '3-9'].includes(s.id) ? 0 : 1) }, box = h('div.example');
  const kinds = Object.keys(examples), tabs = kinds.map(k => h('button.kind', { type: 'button', 'data-type': k, onclick: () => { turn(k); swiping = false; settle(); reach(calm.matches ? 'instant' : 'smooth'); } }, kindPicture(k), h('b', TYPES[k][0]), h('span', examples[k][0])));
  // On a phone the cards lie in one row: swipe to the next one or press it.
  const row = h('div.kinds', { role: 'group', 'aria-label': 'Types of poll' }, tabs), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const now = () => tabs.findIndex(t => t.getAttribute('aria-pressed') === 'true'), narrow = () => row.scrollWidth > row.clientWidth + 1;
  const spot = i => Math.min(tabs[i].offsetLeft - tabs[0].offsetLeft, row.scrollWidth - row.clientWidth);
  const reach = behavior => narrow() && row.scrollTo({ left: spot(now()), behavior });
  const nearest = () => { const off = tabs.map((_, i) => Math.abs(spot(i) - row.scrollLeft)); return off.indexOf(Math.min(...off)); };
  // During a swipe a card is chosen as soon as it is the nearest one. If the row moves for any other reason, such as a page that changes size, it goes back to the chosen card.
  let settled, swiping = false, touching = false;
  const settle = () => { clearTimeout(settled); settled = setTimeout(() => {
    if (touching) return;
    if (!swiping && narrow() && nearest() !== now()) reach('instant'); else swiping = false;
  }, 120); };
  const listen = (names, fn) => names.split(' ').forEach(n => row.addEventListener(n, fn, { passive: true }));
  listen('scroll', () => { if (swiping && narrow() && nearest() !== now()) turn(kinds[nearest()]); settle(); });
  listen('touchstart', () => { swiping = touching = true; }); listen('touchend touchcancel', () => { touching = false; settle(); });
  listen('wheel', () => { swiping = true; settle(); }); listen('focusin', e => { if (e.target.matches(':focus-visible')) { swiping = true; settle(); } });
  new ResizeObserver(() => reach('instant')).observe(row);
  // Only those of the chosen type are shown, so that the page stays short.
  const USES = {
    poll: 'team meetings, study groups and committee meetings',
    dates: 'group trips, family visits and conferences',
    rank: 'shift preferences, presentation times and work rosters',
    signup: 'classes, workshops and volunteer shifts',
    booking: 'interviews, consultations and one-to-one meetings',
    cascade: 'project presentations, panel interviews and auditions',
  };
  let ranking = null, given = { answers: examples.rank[2], reasons: {} };
  function turn(k) {
    if (ranking) { given = ranking.read(); ranking = null; }
    tabs.forEach(t => t.setAttribute('aria-pressed', String(t.dataset.type === k)));
    const [, rest, answers] = examples[k], poll = { type: k, ...rest };
    const fill = (...parts) => box.replaceChildren(h('p.uses', h('b', 'Suitable for '), `${USES[k]}.`), ...parts.filter(Boolean));
    if (k === 'dates') return fill(...dateExample());
    if (k === 'cascade') return fill(cascadeExample());
    if (k === 'rank') ranking = rankBoard(poll, given.answers, given.reasons, { tz });
    // On the home page these are two remarks and not steps to follow.
    ranking?.el.querySelector('.how').replaceWith(h('div.how', LAYOUTS[rest.rankBy].how.map(t => h('p', t))));
    fill(CHOOSE[k] && h('p.lead', `${CHOOSE[k]} ${SHARED[k]} ${FULL}`),
      (ranking ?? board(poll, answers, { tz, left: left[k], wait: rest.waitlist ? wait : null, views: k === 'booking' ? 'calendar' : true })).el);
  }
  turn('poll');
  show('', h('div.landing',
    h('div.intro', h('h1', 'Plan a time with any group'), h('p', 'Choose what you need and try the example. No account is needed, neither to set up a poll nor to respond.'), row), box,
    h('div.start', h('div.ways-in',
      h('div', h('a.btn.primary.big', { href: '#/signin' }, 'Sign in to set up a poll'), h('p.quiet', 'Adds email notifications and invitations, and shows your polls on every device.')),
      h('div', h('a.btn.big', { href: '#/new' }, 'Set up a poll without an account'), h('p.quiet', 'No email address or other details needed. You manage the poll with a private link.'))),
      h('p.quiet', 'No set limit on respondents, no adverts and no paid tier.'))));
}

const deleteButton = poll => h('button.danger', { 'aria-label': `Delete ${poll.title}`, onclick: act(async () => {
  if (!confirm(`Delete “${poll.title}” and all its responses? This cannot be undone.`)) return;
  stopLive(); await db.deletePoll(poll.id); toast('Deleted.'); go('#/');
}) }, 'Delete');

const JOIN = 'In your account, a poll is available on every device and can send emails. Its private link then stops working. You receive an email about new responses, which you can switch off under “Edit”.';
const manageLink = (poll, key) => `${location.origin}${location.pathname}${location.search}#/m/${poll.id}${key ? `/${key}` : ''}`;
/** The private link of a poll without an account, on its page for the organiser. */
const keyBox = (poll, key) => h('section.keyed', h('h2', 'Your private link'), h('p', 'This link opens this page on any device. Save it in a bookmark or in one of the ways under “QR codes and links”. Without it or this browser, nobody can recover the poll, including the site owner.'),
  h('div.share', h('input', { value: manageLink(poll, key), readonly: true, 'aria-label': 'Private link', onfocus: e => e.target.select() }), h('button', { onclick: copy(manageLink(poll, key), 'Private link copied. Keep it to yourself.') }, 'Copy private link')),
  h('p', h('b', 'Do not share it with respondents.'), ' Anyone who has it can see all answers and can edit or delete the poll.'),
  db.user() ? [h('p', JOIN), h('button.primary', { type: 'button', onclick: act(async () => { await db.addToAccount(poll.id); toast('The poll is in your account.'); await manage(poll.id); }) }, 'Add to my account')]
    : h('p', h('a', { href: '#/signin' }, 'Sign in to add this poll to an account'), ' and receive emails about it.'));

const DUE = ['Respond by', 'RSVP by', 'Complete by'], unfolded = new Map(), ICONS = { download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14', share: 'M12 15V4M7.5 8.5L12 4l4.5 4.5M7 12H5v8h14v-8h-2' };
const iconButton = (name, word, label, onclick) => { const b = h('button.icon-button', { type: 'button', 'aria-label': label, title: label, onclick }); b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`; b.append(h('small', word)); return b; };
/** The date that the organiser asks people to respond by, until it has passed. It does not close the poll. */
const dueText = poll => { const { label, date } = poll.respondBy ?? {}; return !date || date < S.toField(Date.now(), poll.timezone).slice(0, 10) ? '' : `${label} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00Z`))}`; };
/**
 * Cards with QR codes, and ways to send or keep the links of a poll. `sid` is the open stage of a cascading booking, whose link differs from stage to stage.
 * Without a link for respondents yet, only the organiser has a card.
 */
function linkBox(poll, key, fresh) {
  const sid = poll.type === 'cascade' ? poll.stage : null, urls = { manage: manageLink(poll, key), respond: sid === '' ? null : linkFor(poll.id, sid) }, title = poll.title.replace(/\s+/g, ' '), file = fileName(poll);
  const due = () => dueText(poll) || (S.isOpen(poll) && poll.deadline ? `Respond by ${S.fmtMoment(poll.deadline, poll.timezone)}` : '');
  const forGuests = () => [`${title}${due() ? `\n${due()}` : ''}`, urls.respond].join('\n');
  const text = () => [`GatherSlot: ${title}`, `${poll.keyed ? 'Private link to manage the poll. Do not share it with respondents:' : 'Link to manage the poll, after signing in:'}\n${urls.manage}`, ...(urls.respond ? [`Link for respondents:\n${urls.respond}`] : []), ...(due() ? [due()] : [])].join('\n\n');
  /** The share menu of the device. A browser without one copies the text. */
  const share = data => act(async () => {
    const d = data(); if (!navigator.share) { await navigator.clipboard.writeText(d.text); return toast('This browser has no share menu, so the text was copied. Paste it where you want to share it.'); }
    try { await navigator.share(d.files && navigator.canShare?.(d) ? d : { title: d.title, text: d.text }); } catch (e) { if (e.name !== 'AbortError') throw e; }
  });
  const pictures = h('div.cards', { 'aria-live': 'polite' }, h('p.quiet', 'Drawing the cards…')), area = h('textarea', { readonly: true, rows: 9, 'aria-label': 'Links as text', onfocus: e => e.target.select() }), whatsapp = h('a.btn', { target: '_blank', rel: 'noopener noreferrer' }, h('img', { src: 'logos/whatsapp.svg', alt: '', width: 20, height: 20 }), 'WhatsApp');
  async function draw() {
    area.value = text(); requestAnimationFrame(() => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 4}px`; }); whatsapp.href = `https://wa.me/?text=${encodeURIComponent(text())}`;
    const { cards } = await import('./cards.js'), c = await cards({ poll, ...urls, due: due() });
    const figure = (card, name, about, ...buttons) => h('figure', h('div.card-top', h('figcaption', h('b', name), h('small', about)), h('div', buttons)), card.canvas);
    const saves = (card, end, who) => [iconButton('download', 'Picture', `Download the card for ${who} as a picture`, () => download(`${file}-${end}.png`, card.png(), 'image/png')), iconButton('download', 'PDF', `Download the card for ${who} as a PDF`, () => download(`${file}-${end}.pdf`, card.pdf(), 'application/pdf'))];
    pictures.replaceChildren(figure(c.own, 'For you', poll.keyed ? 'Private' : 'Opens after signing in', saves(c.own, 'organiser-card', 'you')),
      c.guests ? figure(c.guests, 'For respondents', 'To share or print', iconButton('share', 'Share', 'Share the card for respondents', share(() => ({ title, text: forGuests(), files: [new File([c.guests.png()], `${file}-respondents.png`, { type: 'image/png' })] }))), saves(c.guests, 'respondents', 'respondents'))
        : h('p.quiet', 'The card for respondents appears here once a stage is open, because each stage has its own link.'));
  }
  const paint = () => draw().catch(e => { console.error(e); pictures.replaceChildren(h('p', 'The cards could not be drawn. Reload the page to try again.')); });
  const label = h('select', { 'aria-label': 'Wording' }, DUE.map(t => h('option', { selected: poll.respondBy?.label === t }, t))), date = h('input', { type: 'date', 'aria-label': 'Date to respond by', value: poll.respondBy?.date ?? '' }), off = h('button.link', { type: 'button', hidden: !poll.respondBy, onclick: act(async () => { await setDue(null); date.value = ''; toast('Date removed.'); }) }, 'Remove from cards');
  const setDue = async respondBy => { await db.patchPoll(poll.id, { respondBy }); poll.respondBy = respondBy; off.hidden = !respondBy; await paint(); };
  const add = act(async () => {
    if (!date.value) { date.focus(); return toast('Fill in the date.'); }
    if (date.value < S.toField(Date.now(), poll.timezone).slice(0, 10)) { date.focus(); return toast('Choose a date that has not passed yet.'); }
    if (poll.deadline && date.value > S.toField(poll.deadline, poll.timezone).slice(0, 10)) { date.focus(); return toast('The poll closes before that date. Choose an earlier one, or change the closing date.'); }
    await setDue({ label: label.value, date: date.value }); toast('Saved. The cards and the page for respondents show the date.');
  });
  const mine = db.user()?.email, email = poll.keyed && h('input', { type: 'email', 'aria-label': 'Your email address', placeholder: 'Your email address', autocomplete: 'email', maxlength: 254, required: true });
  const send = h('form.send-links', { novalidate: true, onsubmit: e => { e.preventDefault(); const to = poll.keyed ? email.value.trim() : mine; if (!S.isEmail(to)) { email.focus(); return toast('Enter a complete email address.'); } act(async () => { await db.mailLinks(poll.id, to); if (email) email.value = ''; toast('The email usually arrives within a few minutes. Check your junk folder as well.'); })({ currentTarget: e.submitter }); } },
    email, h('button.primary', poll.keyed ? 'Send email' : `Email to ${mine}`), whatsapp, h('button', { type: 'button', onclick: share(() => ({ title: `GatherSlot: ${title}`, text: text() })) }, 'Share'));
  const open = unfolded.get(poll.id) ?? fresh; let drawn = false; const first = () => { if (!drawn) { drawn = true; paint(); } };
  if (open) first();
  return h('details.link-box', { open, ontoggle: e => { unfolded.set(poll.id, e.target.open); if (e.target.open) first(); } }, h('summary', 'QR codes and links'),
    h('p.quiet', 'Each card downloads as a picture, for chats and slides, or as a PDF, in which the button opens the poll. Both have the shape of a phone and fit a photo print of 100 by 150 mm.'), pictures,
    h('h3', 'Date to respond by (optional)'), h('p.quiet', `The cards and the page for respondents show this date. It does not close the poll.${poll.type === 'cascade' ? '' : ' Without it, the cards show the closing date, if there is one.'}`), h('div.due', label, date, h('button', { type: 'button', onclick: add }, 'Add to cards'), off),
    h('h3', 'Send the links to yourself'), h('p.quiet', `GatherSlot sends the email, up to three times a day${poll.keyed ? ', and then deletes your address from its database' : ''}. WhatsApp and “Share” open with the details filled in, and you choose where they go.`), send,
    poll.keyed && h('p', h('b', 'These details include your private link.'), ' To share the poll with respondents, use their card or link.'),
    h('h3', 'Keep a copy'), h('p.quiet', 'Copy these details and store them wherever suits you, such as in your notes.'), area, h('button', { type: 'button', onclick: e => copy(area.value, 'Details copied.')(e) }, 'Copy details'));
}
/** Opens a poll for its organiser. Shows another page and gives false if that is not possible. */
async function mayOpen(id, key) {
  if (db.user() && !key && !db.isKept(id)) return true; // The page then checks whose poll it is.
  const way = await db.openKeyed(id, key || undefined);
  if (way === 'open' || (way === 'account' && db.user())) return true;
  if (way === 'account') needSignIn();
  else missing(way === 'gone' ? 'This poll was not found. It may have been deleted.' : 'This poll was set up without an account, and only its private link opens this page. Open the complete link, or use the browser in which the poll was set up.');
  return false;
}
/** A private link was opened. Its secret leaves the address bar, so that it is not shared by accident. */
async function openPrivate(id, key) {
  if (!await mayOpen(id, key)) return;
  history.replaceState(null, '', `${location.pathname}${location.search}#/m/${id}`); current = location.hash;
  await manage(id);
}

async function home() {
  const own = await db.keptPolls(), polls = db.user() ? await db.listPolls() : own;
  if (!db.user() && !polls.length) return landing();
  if (db.user()) db.followEmail(polls).catch(e => console.warn('Address not updated:', e));
  const row = p => {
    const count = h('span', '…');
    db.countResponses(p.id).then(n => { count.textContent = n; }, () => { count.textContent = '–'; });
    const s = S.sortSlots(p.slots), tz = p.timezone;
    return h('tr',
      h('td', h('a', { href: `#/m/${p.id}` }, p.title), h('small', TYPES[p.type][0])),
      h('td', `${S.fmtDay(s[0], tz)}${s.length > 1 ? ` to ${S.fmtDay(s.at(-1), tz)}` : ''}`),
      h('td.num', count), h('td', S.isOpen(p) ? 'Open' : 'Closed', p.finalIds.length > 0 && h('small', 'Time chosen')),
      h('td.acts', h('button', { onclick: copy(linkFor(p.id)) }, 'Copy link'), h('a.btn', { href: `#/edit/${p.id}` }, 'Edit'), h('a.btn', { href: `#/copy/${p.id}` }, 'Duplicate'), deleteButton(p)));
  };
  show('My polls', h('div.head', h('h1', 'My polls'), h('a.btn.primary', { href: '#/new' }, 'New poll')),
    db.user() ? own.length > 0 && h('section.keyed', h('h2', own.length === 1 ? '1 poll in this browser is not in your account' : `${own.length} polls in this browser are not in your account`), own.map(p => h('p', h('a', { href: `#/m/${p.id}` }, p.title))), h('p', JOIN),
      h('button.primary', { type: 'button', onclick: act(async () => { for (const p of own) await db.addToAccount(p.id); toast(own.length === 1 ? 'The poll is in your account.' : 'The polls are in your account.'); await home(); }) }, 'Add to my account'))
      : h('p.quiet', 'You are working without an account, so this list exists only in this browser. Save the private link of each poll, or ', h('a', { href: '#/signin' }, 'sign in to keep them in an account'), '.'),
    polls.length ? h('div.scroll', h('table.list.polls', h('thead', h('tr', ['Title', 'Dates', 'Responses', 'Status', ''].map(t => h('th', t)))), h('tbody', polls.map(row))))
      : h('p', 'Nothing here yet. A new poll takes a title and at least one time.'));
}

// ---------------------------------------------------------------- Profile

const WAYS = { 'google.com': 'Google', 'microsoft.com': 'Microsoft', 'github.com': 'GitHub', password: 'Email address and password' }, KINDS = { 'google.com': 'google', 'microsoft.com': 'microsoft', 'github.com': 'github', password: 'email' };
async function profile() {
  if (!db.user()) return needSignIn();
  const u = db.user(), ways = db.signInWays(), own = ways.includes('password'), polls = await db.listPolls(), count = polls.length === 1 ? '1 poll' : `${polls.length} polls`;
  const name = h('input', { value: u.displayName ?? '', maxlength: 100, autocomplete: 'name' });
  const rename = act(async () => { await db.setName(name.value.trim()); toast('Name saved.'); });
  const save = act(async () => { await downloadAll(); toast('Your data was downloaded.'); });
  const actions = (...buttons) => h('div.acts', buttons), cancel = (d, text = 'Cancel') => h('button', { type: 'button', onclick: () => d().shut() }, text);
  /** Firebase allows some changes only shortly after signing in. */
  if (current !== '#/profile') return; // Another page was opened while the polls were loading.
  const recent = async what => {
    if (await db.signedInJustNow()) return true;
    const d = dialog('Sign in again first', `${what} is possible only shortly after signing in, so that nobody else can do it on a device that was left open. Sign in again, then return to “Profile”.`,
      actions(h('button.primary', { type: 'button', onclick: act(async () => { d.shut(); await db.signOut(); go('#/signin'); }) }, 'Sign in again'), cancel(() => d)));
    return false;
  };
  const move = async () => {
    if (!await recent('Changing your email address')) return;
    const box = h('input', { type: 'email', autocomplete: 'email', required: true });
    const d = dialog('Change email address', 'A link is sent to the new address. Your account keeps the old address until you open that link. You then sign in with the new address and the same password, and your polls stay as they are.',
      h('form', { onsubmit: e => { e.preventDefault(); act(async () => { await db.changeEmail(box.value.trim()); d.shut(); toast('The link was sent to the new address. Look in junk too.'); })(); } }, field('New email address', box), actions(h('button.primary', 'Send link'), cancel(() => d))));
  };
  const addWay = async w => {
    if (!await recent('Adding a sign-in method')) return;
    const mail = w === 'password', password = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
    // The window of the provider opens straight from this button, because browsers block windows that open later.
    const add = act(async () => {
      try { await db.addWay(KINDS[w], password.value); } catch (e) {
        if (/credential-already|email-already|account-exists/.test(e.code)) return toast(`${mail ? 'This address' : `This ${WAYS[w]} account`} already belongs to another GatherSlot account. Use a different one, or delete that account first.`);
        throw e;
      }
      d.shut(); toast(`You can now also sign in with ${mail ? 'your email address and password' : WAYS[w]}.`); await profile();
    });
    const d = dialog(mail ? 'Add an email address and password' : `Add ${WAYS[w]}`, mail ? `You can then also sign in with ${u.email} and this password.` : `Choose the ${WAYS[w]} account that you want to use. It can have another email address. GatherSlot keeps using ${u.email} for your polls and emails.`,
      h('form', { onsubmit: e => { e.preventDefault(); add(); } }, mail && [h('input', { type: 'email', autocomplete: 'username', value: u.email, hidden: true }), field('Password', password, 'At least 10 characters. A few unrelated words work well.')], actions(h('button.primary', mail ? 'Add password' : `Continue with ${WAYS[w]}`), cancel(() => d))));
  };
  const removeWay = async w => {
    if (!await recent('Removing a sign-in method')) return;
    const d = dialog(`Remove ${WAYS[w]}`, `You can then no longer sign in this way. Your account and polls stay as they are, and you sign in with ${ways.filter(x => x !== w).map(x => (x === 'password' ? 'your email address and password' : WAYS[x])).join(' or ')}.`,
      actions(h('button.danger', { type: 'button', onclick: act(async () => { await db.removeWay(w); d.shut(); toast(`${WAYS[w]} was removed.`); await profile(); }) }, 'Remove'), cancel(() => d)));
  };
  // Three separate steps. The button of the last one is not in the place of the one before, so a double click cannot reach it.
  const erase = async () => {
    if (!await recent('Deleting an account')) return;
    const titles = polls.slice(0, 5).map(p => p.title), rest = polls.length - titles.length;
    let d;
    const step = (n, title, ...body) => { d?.shut(); d = dialog(title, `Step ${n} of 3`, ...body); };
    const first = () => step(1, 'What is deleted',
      h('ul', h('li', `Your account, ${u.email}`), polls.length > 0 && h('li', `${count} with all responses, invitations and allocations: ${titles.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`)),
      polls.length > 0 && [h('p', 'The links of these polls stop working for everyone. Download your data first if you want to keep it.'), h('button', { type: 'button', onclick: save }, 'Download my data')],
      actions(h('button.primary', { type: 'button', onclick: second }, 'Continue'), cancel(() => d)));
    const second = () => {
      const box = h('input', { type: 'text', inputmode: 'email', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', oninput: () => { on.disabled = box.value.trim().toLowerCase() !== u.email.toLowerCase(); } });
      const on = h('button.primary', { type: 'button', disabled: true, onclick: third }, 'Continue');
      step(2, 'Confirm your account', field('Email address of this account', box, `Type ${u.email}`), actions(on, cancel(() => d)));
    };
    const third = () => {
      const sure = h('button.danger', { type: 'button', disabled: true, onclick: act(async () => {
        // Checked again, because the polls would otherwise be deleted while the account stays.
        if (!await db.signedInJustNow()) { d.shut(); return void await recent('Deleting an account'); }
        await db.deleteAccount(); d.shut(); toast('Your account was deleted.'); go('#/');
      }) }, 'Delete account permanently');
      const agree = h('input', { type: 'checkbox', onchange: () => { sure.disabled = !agree.checked; } });
      step(3, 'Delete account permanently', h('p', 'GatherSlot keeps no information from your account after deletion, and nothing can be recovered, also not by the site owner. Emails that were already sent are not affected.'), h('label.check', agree, h('span', `I understand that my account${polls.length ? ' and polls' : ''} cannot be recovered.`)), actions(cancel(() => d, 'Keep my account'), sure));
    };
    first();
  };
  show('Profile', h('div.profile', h('h1', 'Profile'),
    h('form', { onsubmit: e => { e.preventDefault(); rename(); } }, field('Name', name, 'Filled in as the organiser of new polls. Existing polls keep the name that they have.'), h('button.primary', 'Save name')),
    h('dl', h('dt', 'Email address'), h('dd', u.email, own && h('button.link', { type: 'button', onclick: act(move) }, 'Change'), !own && h('small', 'To use another address, first add an email address and password as a sign-in method.')), h('dt', 'Polls'), h('dd', h('a', { href: '#/' }, count))),
    h('h2', 'Sign-in methods'), h('p', 'Every method opens the same account and polls. With a second method, you can still sign in if you lose access to the first.'),
    h('ul.ways', Object.keys(WAYS).filter(w => ways.includes(w) || SIGN_IN[KINDS[w]]).map(w => h('li', h('img', { src: `logos/${KINDS[w]}.svg`, alt: '', width: 20, height: 20 }), h('span', WAYS[w], h('small', ways.includes(w) ? 'In use' : 'Not added')),
      ways.includes(w) ? ways.length > 1 && h('button', { type: 'button', 'aria-label': `Remove ${WAYS[w]}`, onclick: act(() => removeWay(w)) }, 'Remove') : h('button', { type: 'button', 'aria-label': `Add ${WAYS[w]}`, onclick: act(() => addWay(w)) }, 'Add')))),
    ways.includes('password') && [h('h2', 'Password'), h('p', 'A link to choose a new password is sent to your email address.'), h('button', { type: 'button', onclick: act(async () => { await db.resetPassword(u.email); toast('The link arrives within a minute or two. Look in junk too.'); }) }, 'Change password')],
    h('h2', 'Your data'), h('p', 'One zip file with the Excel files of all your polls, and a text file with your details, settings and invited people.'), h('button', { type: 'button', onclick: save }, 'Download my data'),
    h('h2', 'Delete account'), h('p', 'This deletes your account and all your polls, with their responses. GatherSlot keeps no information from your account after deletion, and nothing can be recovered. You confirm the deletion in three steps.'), h('button.danger', { type: 'button', onclick: act(erase) }, 'Delete account')));
}

// ---------------------------------------------------------------- Editor

async function editor(mode, id) {
  if (id && !await mayOpen(id)) return;
  let source = null, settings = { invitees: [], notify: true, reminders: true, webhook: '' };
  if (id) {
    [source, settings] = await Promise.all([db.getOwnPoll(id), db.getSettings(id)]);
    if (!source || (!source.keyed && source.ownerUid !== db.user()?.uid)) return missing();
  }
  // Emails need the confirmed address of an account.
  const mails = mode === 'edit' ? !source.keyed : !!db.user();
  if (!mails) settings = { invitees: [], notify: false, reminders: false, webhook: '' };
  const copying = mode === 'copy';
  const original = copying || !source ? [] : source.slots;
  const poll = source ? structuredClone(source) : { type: 'poll', title: '', description: '', location: '', slots: [], deadline: null, showResponses: false, comments: true, colour: COLOUR, logo: '' };
  // The slots being edited are in wall time. Untouched ones keep their exact original moment.
  let tz = poll.timezone ?? S.localZone(), moved = copying ? S.weeksToFuture(poll.slots) : 0;
  const exact = new Map();
  poll.slots = poll.slots.map(s => {
    const w = s.allDay ? s : { ...s, start: S.toWall(s.start, tz), end: S.toWall(s.end, tz) };
    exact.set(s.id, { tz, wall: S.slotKey(w), start: s.start, end: s.end });
    return w;
  });
  const toReal = s => {
    const e = exact.get(s.id);
    if (s.allDay) return s;
    return e && e.tz === tz && e.wall === S.slotKey(s) ? { ...s, start: e.start, end: e.end } : { ...s, start: S.fromWall(s.start, tz), end: S.fromWall(s.end, tz) };
  };
  if (copying) {
    // New ids: the copy starts without answers and shares nothing with the original.
    poll.slots = poll.slots.map(s => ({ ...S.shiftDays(s, moved * 7), id: S.newId() }));
    poll.title = `${poll.title} (copy)`.slice(0, 150);
    if (poll.deadline && poll.deadline < Date.now()) poll.deadline = null;
    settings = { ...settings, invitees: settings.invitees.map(i => ({ email: i.email, token: S.newId(12) })) };
    delete poll.createdAt;
  }

  const slotList = h('div');
  const cal = calendar(poll.slots, () => tz, () => { drawSlots(); dirty(); });
  const dirty = () => { leaveCheck = () => confirm('Leave without saving? The changes will be lost.'); };
  function drawSlots() {
    nameZones();
    const extra = poll.type === 'signup';
    slotList.replaceChildren(h('div.head', h('h3', poll.slots.length === 1 ? '1 time' : `${poll.slots.length} times`),
      poll.slots.length > 0 && h('div.acts',
        h('button', { type: 'button', onclick: () => shiftAll(-7) }, 'All one week earlier'),
        h('button', { type: 'button', onclick: () => shiftAll(7) }, 'All one week later'),
        h('button', { type: 'button', onclick: () => { if (confirm('Remove every time?')) { poll.slots.length = 0; cal.redraw(); drawSlots(); dirty(); } } }, 'Clear'))),
    h('ul.slots', S.sortSlots(poll.slots).map(s => h('li',
      h('span', S.fmtSlot(s, 'UTC')),
      extra && h('input', { value: s.label ?? '', maxlength: 80, placeholder: 'Session name', 'aria-label': `Session name for ${S.fmtSlot(s, 'UTC')}`, oninput: e => { s.label = e.target.value; } }),
      extra && h('input.places', { type: 'number', min: 1, max: 500, value: s.places ?? '', placeholder: 'No limit', 'aria-label': `Places for ${S.fmtSlot(s, 'UTC')}`, oninput: e => { s.places = Math.min(500, Math.max(0, Math.floor(+e.target.value))) || null; } }),
      h('button.link', { type: 'button', 'aria-label': `Remove ${S.fmtSlot(s, 'UTC')}`, onclick: () => { poll.slots.splice(poll.slots.indexOf(s), 1); cal.redraw(); drawSlots(); dirty(); } }, 'Remove')))));
  }
  function shiftAll(days) {
    poll.slots.forEach(s => Object.assign(s, S.shiftDays(s, days)));
    cal.show(Math.min(...poll.slots.map(s => s.start))); drawSlots(); dirty();
  }

  // Typed entry, for anyone who cannot or would rather not drag.
  const typed = { d: h('input', { type: 'date', 'aria-label': 'Date' }), a: h('input', { type: 'time', value: '09:00', 'aria-label': 'Start' }), b: h('input', { type: 'time', value: '10:00', 'aria-label': 'End' }) };
  const addTyped = () => {
    if (!typed.d.value || !typed.a.value || !typed.b.value) return toast('Fill in the date, start and end.');
    const start = Date.parse(`${typed.d.value}T${typed.a.value}Z`); let end = Date.parse(`${typed.d.value}T${typed.b.value}Z`);
    if (end <= start) end += S.DAY;
    const s = { id: S.newId(), start, end };
    if (poll.slots.some(x => S.slotKey(x) === S.slotKey(s))) return toast('That time is already there.');
    poll.slots.push(s); cal.show(start); drawSlots(); dirty();
  };

  const colour = colourField(poll.colour);
  let logo = poll.logo;
  const logoBox = h('span');
  const drawLogo = () => logoBox.replaceChildren(...(logo ? [h('img.logo', { src: logo, alt: 'Current logo' }), h('button.link', { type: 'button', onclick: () => { logo = ''; drawLogo(); dirty(); } }, 'Remove logo')] : []));
  const pickLogo = act(async e => { const f = e.target.files[0]; if (f) { logo = await shrink(f); drawLogo(); } });
  const zoneSelect = h('select', { name: 'timezone', onchange: e => { tz = e.target.value; nameZones(); cal.redraw(); } },
    [...new Set([tz, S.localZone(), 'UTC', ...Intl.supportedValuesOf('timeZone')])].map(z => h('option', { value: z, selected: z === tz })));
  // Offsets change with the seasons, so the list shows those that hold on the day of the first time.
  let zonesFor;
  function nameZones() {
    const first = Math.min(...poll.slots.filter(s => !s.allDay).map(s => s.start)), day = Number.isFinite(first) ? S.fromWall(first, tz) : Date.now();
    if (day !== zonesFor) for (const o of zoneSelect.options) o.textContent = S.zoneName(o.value, [{ start: day }]);
    zonesFor = day;
  }

  const range = dateRange(poll.type === 'dates' ? poll.slots : [], poll.days, dirty);
  const emails = emailTable(settings.invitees.map(i => i.email), dirty);
  const rankings = h('fieldset.rankings', { hidden: poll.type !== 'rank' }, h('legend', 'Ranking layout'),
    h('p.quiet', 'All five lead to the same kind of results. Press “Try it” for a demo with example times, where you can rank them yourself and see what you would get.',
      mode === 'edit' && ' You can still change this. Rankings that people already gave stay, but with “Top three” only the first three of each person count.'),
    Object.entries(LAYOUTS).map(([k, { name, what }]) => {
      const radio = h('input', { type: 'radio', name: 'rankBy', value: k, checked: (poll.rankBy ?? 'list') === k });
      return h('div.ranking-choice', h('label', radio, h('span', h('b', name), h('small', what))), h('button', { type: 'button', 'aria-label': `Try ${name}`, onclick: () => rankDemo(k, () => { radio.checked = true; dirty(); }) }, 'Try it'));
    }));
  // Some fields belong to some types only.
  const parts = [], onlyFor = (when, ...nodes) => { const el = h('div', nodes); parts.push([when, el]); return el; };
  function fit() { rankings.hidden = poll.type !== 'rank'; for (const [when, el] of parts) el.hidden = !when(poll.type); }
  const form = h('form', { oninput: dirty, onsubmit: e => e.preventDefault() },
    h('fieldset.types', h('legend', 'Type'), Object.entries(TYPES).map(([k, [name, what]]) => h('label',
      h('input', { type: 'radio', name: 'type', value: k, checked: poll.type === k, disabled: mode === 'edit' && poll.type !== k, onchange: () => { poll.type = k; fit(); drawSlots(); } }), h('span', h('b', name), h('small', what))))), rankings,
    field('Title', h('input', { name: 'title', value: poll.title, maxlength: 150, required: true })),
    onlyFor(k => k === 'cascade', h('p.note', 'You set up the stages after saving, on the page of the poll. First add all the times that are possible.')),
    onlyFor(k => k === 'dates', h('h2', 'Dates'), range.el),
    onlyFor(k => k !== 'dates', h('h2', 'Times'),
    h('p.quiet', 'Drag on the calendar to add a time. Drag a time to move it, or its lower edge to change its length.'),
    field('Time zone', zoneSelect, mode === 'edit' ? 'Changing this moves every time, so existing answers no longer apply' : 'Everyone sees the poll in this time zone and can convert it to their own'),
    mode === 'edit' && h('p.quiet', 'The link stays the same. Answers are kept for times that do not change, and a moved time counts as a new one.'),
    moved > 0 && h('p.note', `The original dates have passed, so every time was moved ${moved} ${moved === 1 ? 'week' : 'weeks'} later.`),
    cal.el, h('div.typed', typed.d, typed.a, 'to', typed.b, h('button', { type: 'button', onclick: addTyped }, 'Add time')), slotList),
    onlyFor(k => k === 'signup' || k === 'booking', field('Waiting list', h('select', { name: 'waitlist' }, Object.entries(WAITLIST).map(([v, t]) => h('option', { value: v, selected: (poll.waitlist ?? '') === v }, t))),
      'People can join it when a time is full, and the next one gets a space that becomes free. On a sign-up sheet, only sessions with a limited number of spaces can be full. Respondents see how many people are waiting, without names.')),
    h('h2', 'Details'),
    field('Description', h('textarea', { name: 'description', rows: 3, maxlength: 3000, value: poll.description })),
    field('Place or meeting link', h('input', { name: 'location', value: poll.location, maxlength: 500 }), 'A room, address, or a Meet, Zoom, Teams or Webex link'),
    field('Organiser name', h('input', { name: 'organiser', value: poll.organiser ?? db.user()?.displayName ?? '', maxlength: 100 }), 'Optional. Shown to everyone with the link'),
    onlyFor(k => k !== 'cascade', h('h2', 'Responses'),
    field('Closing date', h('input', { type: 'datetime-local', name: 'deadline', value: poll.deadline ? S.toField(poll.deadline, tz) : '' }), 'The poll stops taking answers then. It is in the poll’s time zone and can stay empty.'),
    onlyFor(k => k !== 'dates', check('Let respondents see each other’s names and answers', poll.showResponses, 'showResponses')),
    onlyFor(k => k === 'dates', field('What respondents see of others', h('select', { name: 'others' }, Object.entries(OTHERS).map(([k, t]) => h('option', { value: k, selected: (poll.others ?? 'none') === k }, t))), 'The page tells respondents what others can see before they submit.')),
    onlyFor(k => k === 'poll', field('Allow respondents to propose alternatives', h('select', { name: 'proposals' }, [['', 'No'], ['yes', 'Yes, everyone can answer them']].map(([v, t]) => h('option', { value: v, selected: !!poll.proposals === !!v }, t))), 'Respondents can add other dates and times. Everyone with the link sees each proposal, its comment and who made it.')),
    check('Allow comments', poll.comments, 'comments')),
    h('h2', 'Email'),
    !mails && h('p', 'Notifications, invitations and Zapier need an account. ', mode === 'edit' && db.user() ? 'Add this poll to your account on its page to use them.' : 'You can sign in later and add this poll to your account.'),
    mails && [check(`Email me at ${db.user().email} about new and changed responses, and when the closing date passes`, settings.notify, 'notify'),
    onlyFor(k => k !== 'cascade', h('div.field', h('span', 'Invite by email'), h('small', 'Optional. Press Enter for the next row, or paste a whole list. Invitations go out as soon as you save. People who were already invited do not get a second one. The results page shows who has not answered. Respondents never see this list.'), emails.el),
    check('Remind invited people who have not answered, one to two days before the closing date', settings.reminders, 'reminders'))],
    h('details', h('summary', mails ? 'Logo, colour and Zapier' : 'Logo and colour'),
      h('div.field', h('span', 'Colour'), h('small', 'For the buttons and links that respondents see. Select the block to choose a colour.'), colour.el),
      field('Logo', h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: pickLogo })), logoBox,
      h('button.see-page', { type: 'button', onclick: preview }, 'Preview page'),
      mails && [field('Zapier webhook', h('input', { type: 'url', name: 'webhook', value: settings.webhook, placeholder: 'https://hooks.zapier.com/…', 'aria-describedby': 'about-zapier' }), 'Called whenever new responses arrive'),
      // Outside the label, so that the name of the field stays short.
      h('p', { id: 'about-zapier' }, 'Zapier is a separate service that can pass news of responses on to other apps, such as Slack or Google Sheets. It receives the title, the link and the number of new responses, but no names or answers. Webhooks need a paid Zapier plan. ',
        h('a', { href: 'https://help.zapier.com/hc/en-us/articles/8496288690317', target: '_blank', rel: 'noopener noreferrer' }, 'How to set up a webhook on the Zapier website'))]),
    h('div.save', h('button.primary', { type: 'button', onclick: act(save) }, mode === 'edit' ? 'Save changes' : 'Save and get link'), h('a.btn', { href: mode === 'edit' ? `#/m/${id}` : '#/' }, 'Cancel')));

  /** The page that respondents see, with what is filled in so far. It is made of the same parts as the real page, and nothing is saved or sent. */
  function preview() {
    if (!colour.valid()) return toast('The colour does not have a valid hex code.');
    const f = Object.fromEntries(new FormData(form)), type = poll.type, was = isDark() ? 'dark' : 'light', day = Math.ceil(Date.now() / S.DAY + 7) * S.DAY;
    // Without times yet, two examples stand in for them.
    const slots = poll.slots.length ? S.sortSlots(poll.slots.map(toReal)).slice(0, 12) : [9, 14].map((n, i) => toReal({ id: `example${i}`, start: day + n * 3600000, end: day + (n + 1) * 3600000 }));
    const shown = { type, rankBy: f.rankBy, slots: slots.map(s => ({ ...s, label: type === 'signup' ? s.label ?? '' : '' })) };
    const nothing = () => toast('This is a preview. Nothing is sent.');
    const parts = type === 'dates' ? dateExample() : type === 'cascade' ? [cascadeExample()] : [
      h('div.zone', h('span', 'Times are in ', h('b', S.zoneName(tz, slots)))), stages(0, type), CHOOSE[type] && h('p.lead', CHOOSE[type]),
      (type === 'rank' ? rankBoard(shown, {}, {}, { tz }) : board(shown, {}, { tz, left: s => (type === 'booking' ? 1 : s.places ?? null), views: true })).el,
      h('div.answer', field('Your name or nickname', h('input', { maxlength: 80 })), f.comments && field('Comment (optional)', h('textarea', { rows: 2 })), h('button.primary.big', { type: 'button', onclick: nothing }, 'Review response'))];
    const modes = ['light', 'dark'].map(m => h('button', { type: 'button', onclick: () => turn(m) }, m === 'light' ? 'Light' : 'Dark'));
    const turn = m => { setTheme(m); modes.forEach((b, i) => b.setAttribute('aria-pressed', String(m === ['light', 'dark'][i]))); };
    const shut = () => box.close();
    const box = h('dialog.demo.preview', { 'aria-label': 'Preview of the page', onclose: () => { removeEventListener('hashchange', shut); box.remove(); setTheme(was); brand(); } },
      h('div.head', h('h2', 'Preview'), h('div.views', { role: 'group', 'aria-label': 'Light or dark' }, modes), h('button', { type: 'button', onclick: shut }, 'Close')),
      h('p.quiet', `Respondents see the page like this. ${['dates', 'cascade'].includes(type) || !poll.slots.length ? 'The dates and answers are examples. ' : ''}Nothing here is saved.`),
      h('div.sheet', h('div.sheet-top', logo ? h('img.logo', { src: logo, alt: 'Logo' }) : h('span.home', h('img', { src: 'icon.svg?v=4', alt: '', width: 30, height: 30 }), 'GatherSlot')),
        h('h1', f.title.trim() || 'Title of the poll'), f.organiser.trim() && h('p.quiet', `Organised by ${f.organiser.trim()}`), f.description.trim() && h('p.desc', f.description.trim()), f.location.trim() && h('p', `Place: ${f.location.trim()}`), parts, logo && poweredBy('div')));
    addEventListener('hashchange', shut); document.body.append(box); brand(f.colour); turn(was); box.showModal();
  }
  async function save() {
    const f = Object.fromEntries(new FormData(form));
    if (!f.title.trim()) { form.elements.title.focus(); return toast('Add a title.'); }
    const dates = poll.type === 'dates' ? range.read() : null; if (poll.type === 'dates' && !dates) return;
    if (!dates && !poll.slots.length) { cal.el.scrollIntoView({ block: 'center' }); return toast('Add at least one time.'); }
    if (!dates && poll.slots.length > 1000) return toast('A poll can hold up to 1 000 times.');
    if (poll.type === 'signup' && f.waitlist && !poll.slots.some(s => s.places)) { slotList.querySelector('.places')?.focus(); return toast('A waiting list needs a limit. Set the number of spaces for at least one session, or choose “No waiting list”.'); }
    if (!colour.valid()) return toast('The colour does not have a valid hex code.');
    f.webhook ??= ''; if (f.webhook && !f.webhook.startsWith('https://hooks.zapier.com/')) return toast('The Zapier address must start with https://hooks.zapier.com/');
    const { list, wrong } = poll.type === 'cascade' || !mails ? { list: [] } : emails.read();
    if (wrong) { wrong.focus(); return toast(`“${wrong.value.trim()}” is not a complete email address.`); }
    const invitees = S.parseInvitees(list.join('\n'), settings.invitees);
    const cascade = poll.type === 'cascade', deadline = !f.deadline || cascade ? null : source?.deadline && tz === source.timezone && f.deadline === S.toField(source.deadline, tz) ? source.deadline : S.fromField(f.deadline, tz);
    const slots = (dates ?? S.reconcileIds(original, poll.slots.map(toReal))).map(s => ({
      id: s.id, start: s.start, end: s.end, allDay: !!s.allDay,
      label: poll.type === 'signup' ? (s.label ?? '').trim() : poll.type === 'poll' ? S.labelOf({ ...s, label: '' }, tz) : '', ...(poll.type === 'poll' && s.weekly ? { weekly: true } : {}), places: poll.type === 'booking' ? 1 : poll.type === 'signup' ? s.places ?? null : null,
    }));
    const same = mode === 'edit' && source.deadline === deadline;
    const data = {
      type: poll.type, ...(poll.type === 'rank' ? { rankBy: f.rankBy } : poll.type === 'dates' ? { others: f.others, days: Number(f.days || 0) } : poll.type === 'poll' ? { proposals: !!f.proposals } : ['signup', 'booking'].includes(poll.type) ? { waitlist: f.waitlist } : {}), title: f.title.trim(), description: f.description.trim(), location: f.location.trim(), organiser: f.organiser.trim(),
      slots, deadline, showResponses: dates ? f.others === 'names' : !!f.showResponses && !cascade, comments: !!f.comments, colour: f.colour, logo, timezone: tz, site: location.origin + location.pathname,
      closed: mode === 'edit' ? source.closed : false,
      finalIds: mode === 'edit' ? source.finalIds.filter(x => slots.some(s => s.id === x)) : [],
      remindAt: !f.reminders || !invitees.length ? 0 : same && settings.reminders && settings.invitees.length ? source.remindAt : S.reminderTime(deadline),
      deadlineMailAt: !mails ? 0 : same ? source.deadlineMailAt : deadline ?? 0,
    };
    if (cascade) Object.assign(data, mode === 'edit' ? Object.fromEntries(['stages', 'stage', 'closed', 'byId', 'books', 'people', 'rooms'].map(k => [k, source[k]])) : freshCascade(copying ? source.stages : null));
    if (mode === 'edit') Object.assign(data, { createdAt: source.createdAt, ownerUid: source.ownerUid }, source.keyed ? { keyed: true } : {}, source.respondBy ? { respondBy: source.respondBy } : {});
    const saved = await db.savePoll(mode === 'edit' ? id : null, data, { notify: !!f.notify, reminders: !!f.reminders, webhook: f.webhook, invitees });
    leaveCheck = null;
    // New addresses are invited straight away. People who already had an invitation do not get a second one.
    const added = invitees.some(i => mode !== 'edit' || !settings.invitees.some(o => o.token === i.token));
    let text = 'Saved.';
    if (added && !data.closed && !(deadline && deadline <= Date.now())) {
      try { await db.requestMail(saved, 'invite'); text = 'Saved. Invitations go out within a minute or two.'; }
      catch (e) { console.error(e); text = 'Saved, but the invitations could not be sent. Use “Send invitations” below.'; }
    }
    toast(text); go(`#/m/${saved}`);
  }
  fit(); drawLogo(); drawSlots();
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

/**
 * Rows as an Excel file. The first row and column are bold. `paint`: { from, to, last, words } colours the cells of those columns (from 1) that
 * hold one of the words, each given with its background and text colour. These are real Excel rules, so the colour follows when someone changes an answer in the file.
 */
async function sheetBlob(rows, widths, paint) {
  const { from, to = rows[0].length, last = rows.length, words = [] } = paint ?? {}, conditionalFormatting = last < 2 || !words.length ? undefined : words.map(([value, backgroundColor, textColor]) => ({ cellRange: { from: { row: 2, column: from }, to: { row: last, column: to } }, condition: { operator: '=', value }, style: { backgroundColor, textColor } }));
  const { default: write } = await import('../vendor/xlsx.js');
  const cell = (v, head) => ({ value: v, type: typeof v === 'number' ? Number : String, ...(head ? { fontWeight: 'bold', wrap: true } : {}) });
  return write(rows.map((r, i) => r.map((v, j) => (v === '' ? null : cell(v, i === 0 || j === 0)))), { columns: rows[0].map((_, i) => ({ width: widths?.[i] ?? 20 })), stickyRowsCount: 1, stickyColumnsCount: 1, conditionalFormatting }).toBlob();
}
const sheetFile = async (name, ...sheet) => download(`${name}.xlsx`, await sheetBlob(...sheet), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
/** The results of a poll as rows, widths and colours for an Excel file. */
function resultSheet(poll, responses) {
  const tint = (word, v) => [word, ...S.TINTS[v]], places = S.placesIn(poll), words = poll.type === 'rank' ? [...Array.from({ length: Math.min(8, places) }, (_, i) => [i + 1, ...shade(i + 1, places, 'light', 'standard')]), tint(S.CANT, 'n')]
    : ['poll', 'dates'].includes(poll.type) ? Object.entries(poll.type === 'dates' ? S.DATES : S.ANSWERS).map(([v, word]) => tint(word, v)) : [tint('Booked', 'y'), ...(poll.waitlist ? [tint(S.WAITING, 'm')] : [])];
  return [S.resultRows(poll, responses, poll.timezone), null, { from: 2, to: poll.slots.length + 1, last: responses.length + 1, words }];
}
/** Every Excel file that the page of a poll offers, as [name, rows, widths, colours]. Nothing is saved. */
async function pollSheets({ poll, lists }) {
  let { responses, claims, docs } = db.partsOf(lists); const list = [], file = fileName(poll), tz = poll.timezone, xlsx = (...sheet) => list.push(sheet);
  if (poll.type === 'cascade') { cascadeManager({ poll: structuredClone(poll), responses, priv: lists.private.get('cascade') ?? null, docs, tz, redo: () => {}, linkFor, copy, file, xlsx, idle: true }).sheets(); return list; }
  if (poll.type === 'poll' && poll.proposals) poll = S.withProposals(poll, await db.getProposals(poll.id, true));
  if (poll.waitlist) responses = responses.map(r => S.settled(poll, r, claims));
  xlsx(file, ...resultSheet(poll, responses));
  const saved = lists.private.get('allocation');
  if (poll.type === 'rank' && responses.length && saved?.got) allocation({ poll, responses, tz, saved, file, invitees: lists.private.get('settings')?.invitees ?? [], url: linkFor(poll.id), save: async () => {}, xlsx }).excel?.();
  return list;
}
/** One zip file with the Excel files of all polls, and a text file with everything else. */
async function downloadAll() {
  const all = await db.everything(), used = new Set(), files = [];
  for (const one of all) for (const [name, ...sheet] of await pollSheets(one)) {
    let free = name; for (let i = 2; used.has(free.toLowerCase()); i++) free = `${name}-${i}`; // Two polls can have the same title.
    used.add(free.toLowerCase()); files.push([`${free}.xlsx`, new Uint8Array(await (await sheetBlob(...sheet)).arrayBuffer())]);
  }
  files.push(['account-and-settings.json', new TextEncoder().encode(db.asText(all))]);
  download('gatherslot-my-data.zip', zip(files), 'application/zip');
}
const fileName = poll => poll.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'poll';
const manageHead = poll => [h('p.crumb', h('a', { href: '#/' }, 'My polls')),
  h('div.head', h('h1', poll.title), h('div.acts', h('a.btn', { href: `#/edit/${poll.id}` }, poll.type === 'dates' ? 'Edit dates and details' : 'Edit times and details'), h('a.btn', { href: `#/copy/${poll.id}` }, 'Duplicate'), deleteButton(poll)))];

async function manageCascade(poll, responses, privateLink) {
  const [priv, docs] = await Promise.all([db.getCascade(poll.id), db.getCascadeDocs(poll.id)]);
  const m = cascadeManager({ poll, responses, priv, docs, tz: poll.timezone, redo: () => manage(poll.id), linkFor, copy, file: fileName(poll), xlsx: (...file) => sheetFile(...file).catch(e => toast(explain(e))) });
  show(poll.title, ...manageHead(poll), h('p', `${TYPES.cascade[0]}. Times are in ${S.zoneName(poll.timezone, poll.slots)}.`), m.el, privateLink, h('p.quiet.expiry', `This poll is deleted automatically ${RETENTION_DAYS} days after its last date.`));
  stopLive(); stopLive = () => { stopLive = () => {}; m.done(); };
}

async function manage(id, seen = null) {
  if (!await mayOpen(id)) return;
  let [poll, settings, responses, sent, stopped] = await Promise.all([db.getOwnPoll(id), db.getSettings(id), db.getResponses(id), db.getMailLog(id), db.getStopped(id)]);
  if (!poll || (!poll.keyed && poll.ownerUid !== db.user()?.uid)) return missing();
  const key = poll.keyed && await db.getKey(id), privateLink = [key && keyBox(poll, key), linkBox(poll, key, !responses.length)];
  // Proposed times count like the others, and free places go to the people waiting before anything is shown.
  const stored = poll, proposals = poll.type === 'poll' && poll.proposals ? S.withProposals(poll, await db.getProposals(id, true)).slots.filter(s => s.by) : [];
  if (poll.type === 'poll') poll = S.withProposals(poll, proposals);
  let claims = [], waiting = [];
  if (poll.waitlist) { ({ claims, waiting } = await db.settleWaiting(poll, true)); responses = responses.map(r => S.settled(poll, r, claims)); }
  const tz = poll.timezone, url = linkFor(id), slots = S.sortSlots(poll.slots), isPoll = poll.type === 'poll', isRank = poll.type === 'rank', isDates = poll.type === 'dates', scores = isRank ? S.rankScores(poll, responses) : [];
  const totals = S.tally(slots, responses), best = S.ranked(slots, responses), topScore = responses.length ? best[0].y + best[0].m : 0;
  if (poll.type === 'cascade') return manageCascade(poll, responses, privateLink);
  const redo = () => manage(id);
  /** Loads the page anew when someone books or cancels, but not while the organiser is busy in a field or a dialog. */
  function live() {
    const pairs = l => l.map(c => `${c.slot} ${c.rid}`).sort().join(), held = (l, w = []) => `${pairs(l)}|${pairs(w.filter(x => !l.some(c => c.slot === x.slot && c.rid === x.rid)))}`;
    let known = null, wait = 0;
    // The places that the loaded answers should hold.
    const due = held(responses.flatMap(r => Object.keys(poll.caps).filter(s => r.answers[s] === 'y').map(slot => ({ slot, rid: r.id }))), waiting);
    const renew = () => { clearTimeout(wait); if (location.hash !== `#/m/${id}`) return; if (document.querySelector('dialog') || document.activeElement?.name === 'closes' || document.activeElement?.closest('.link-box')) wait = setTimeout(renew, 1000); else manage(id, known).catch(e => console.warn(e)); };
    follow(id, (list, queue) => {
      // The first list shows whether someone took or left a place while the page was loading. `seen` is the list that made it load, so that it never keeps loading for the same one.
      const first = known === null, last = known; known = held(list, queue);
      if (first ? known !== due && known !== seen : known !== last) renew();
    }, !!poll.waitlist);
  }
  const patch = (changes, text) => act(async () => { await db.patchPoll(id, changes); toast(text); await redo(); });
  const file = fileName(poll);
  const answered = new Set(responses.map(r => r.invite).filter(Boolean));
  const silent = settings.invitees.filter(i => !answered.has(i.token)), reachable = l => l.some(i => !stopped.has(i.token));

  const place = (s, rid) => S.queueOf(s.id, claims, waiting).findIndex(w => w.rid === rid) + 1, t0 = s => s.places - claims.filter(c => c.slot === s.id).length;
  const table = h('div.scroll', h('table.grid', h('thead', h('tr', h('th', 'Name'), slots.map(s => {
    if (isRank) { const t = scores.find(x => x.slot === s); return h(t.points && t === scores[0] ? 'th.best' : 'th', h('span', S.fmtDay(s, tz)), h('b', S.fmtTime(s, tz)), h('small', `${t.points} ${t.points === 1 ? 'point' : 'points'}`)); }
    const t = totals.get(s.id), score = t.y + t.m;
    return h(isPoll && topScore && score === topScore ? 'th.best' : 'th', h('span', S.fmtDay(s, tz)), h('b', S.fmtTime(s, tz)), s.label && h('span', s.label), s.by && h('small', `Proposed by ${s.by}`),
      h('small', isPoll ? `${t.y} yes, ${t.m} if need be` : s.places ? `${t.y} of ${s.places} taken${t.w ? `, ${t.w} waiting` : ''}` : `${t.y} signed up`));
  }), h('th', 'Comment'), h('th'))),
  h('tbody', responses.map(r => h('tr', h('th', r.name), slots.map(s => {
    if (isRank) return rankCell(poll, r, s);
    const a = r.answers[s.id];
    // Only the organiser can hand out a place if the poll is set up that way.
    if (a === 'w') return h('td.m', `Waiting, ${S.nth(place(s, r.id))}`, poll.waitlist === 'choose' && t0(s) > 0 && h('button.link.give', { 'aria-label': `Give ${r.name} the space on ${S.fmtSlot(s, tz)}`, onclick: act(async () => { toast(await db.chooseWaiting(poll, s.id, r.id) ? `${r.name} has the space now.` : 'This space is no longer free.'); await redo(); }) }, 'Give the space'));
    return h(a ? `td.${a}` : 'td', { title: a && isPoll ? S.ANSWERS[a] : '' }, a ? [icon(a), isPoll ? S.ANSWERS[a] : 'Booked'] : '–');
  }), h('td.comment', r.comment), h('td.acts',
    h('button.link', { 'aria-label': `Edit ${r.name}`, onclick: () => editPerson(r) }, 'Edit'),
    h('button.link', { 'aria-label': `Remove ${r.name}`, onclick: act(() => removePerson(r)) }, 'Remove')))))));

  const removePerson = async r => { if (confirm(`Remove ${r.name} and their answers?`)) try { await db.deleteResponse(id, r.id); await redo(); } catch (e) { toast(explain(e)); } };
  async function editPerson(r) {
    const answers = { ...(r?.answers ?? {}) }, name = h('input', { value: r?.name ?? '', maxlength: 80, required: true }), comment = h('textarea', { rows: 2, maxlength: 1000, value: r?.comment ?? '' });
    const [claims, waiting] = await Promise.all([db.getClaims(id), poll.waitlist ? db.getWaiting(id) : []]), left = s => S.spacesLeft(poll, s, claims, waiting, r?.id);
    const b = isDates ? dateCalendar(poll, answers) : isRank ? rankBoard(poll, answers, r?.reasons, { tz }) : board(poll, answers, { tz, left, wait: waitOf(poll, () => [claims, waiting], r?.id) });
    const box = h('dialog', { onclose: () => box.remove() }, h('h2', r ? `Edit ${r.name}` : 'Add a person'), field('Name', name),
      b.el, field('Comment', comment),
      h('div.acts', h('button.primary', { onclick: act(async () => {
        if (!name.value.trim()) return name.focus();
        await db.saveAsOrganiser(poll, r?.id, { name: name.value.trim(), ...(isRank ? b.read() : { answers: clean(answers, poll) }), comment: comment.value.trim(), invite: r?.invite ?? '' });
        box.close(); await redo();
      }) }, 'Save'), h('button', { onclick: () => box.close() }, 'Cancel')));
    document.body.append(box); box.showModal();
  }

  const exportXlsx = act(() => sheetFile(file, ...resultSheet(poll, responses)));
  const allocated = isRank && responses.length > 0 ? allocation({ poll, responses, tz, saved: await db.getAllocation(id), file, invitees: settings.invitees, url,
    save: (data, share) => db.saveAllocation(id, data, share), xlsx: (...file) => sheetFile(...file).catch(e => toast(explain(e))) }) : null;
  // In a date finder the choice is a first and a last date, filled in with the best ones.
  const finalDates = slots.filter(s => poll.finalIds.includes(s.id)), value = t => new Date(t).toISOString().slice(0, 10), top5 = isDates && responses.length ? suggested(poll, responses) : null, start = finalDates.length ? finalDates : top5 ?? slots.slice(0, 1);
  const dateField = (label, s) => h('input', { type: 'date', 'aria-label': label, value: value(s.start), min: value(slots[0].start), max: value(slots.at(-1).start) }), firstDay = isDates && dateField('First date', start[0]), lastDay = isDates && dateField('Last date', start.at(-1));
  const saveChoice = list => act(async () => {
    if (isDates && list !== null) { list = slots.filter(s => value(s.start) >= firstDay.value && value(s.start) <= lastDay.value).map(s => s.id); if (!list.length) return toast('Choose dates from the calendar of this poll, with the first one before the last.'); }
    // A chosen proposal becomes a normal time of the poll.
    const taken = proposals.filter(p => list?.includes(p.id)); if (taken.length) await db.acceptProposals(stored, taken, { finalIds: list }); else await db.patchPoll(id, { finalIds: list ?? [] }); toast(list?.length ? `The chosen ${isDates ? 'dates are' : 'time is'} on the shared page.` : 'Choice cleared.'); await redo();
  });
  const chosenEvents = S.periods(slots.filter(s => poll.finalIds.includes(s.id)));
  const chosen = new Set(poll.finalIds);

  // Opening and closing, now or on a date. Choosing a time never changes this.
  function status() {
    const open = S.isOpen(poll), date = h('input', { type: 'datetime-local', name: 'closes', value: poll.deadline && (open || poll.deadline > Date.now()) ? S.toField(poll.deadline, tz) : '' });
    const until = (done, needed) => act(async () => {
      if (date.validity.badInput || (needed && !date.value)) { date.focus(); return toast('Fill in the date and the time.'); }
      const deadline = date.value ? S.fromField(date.value, tz) : null;
      if (deadline && deadline <= Date.now()) { date.focus(); return toast('Choose a moment that has not passed yet.'); }
      await db.openUntil(poll, settings, deadline); toast(done); await redo();
    });
    const now = open ? (poll.deadline ? `Closes ${S.fmtMoment(poll.deadline, tz)}` : 'No closing date')
      : !poll.closed ? `Closed on ${S.fmtMoment(poll.deadline, tz)}` : 'You closed it. New answers and changes are refused.';
    return h(open ? 'section.status.is-open' : 'section.status', { 'aria-label': 'Open or closed' },
      h('div.status-now', h('div', h('b', open ? 'Open for answers' : 'Closed'), h('small', now)),
        open ? h('button', { onclick: act(async () => { await db.closeNow(id); toast('Closed.'); await redo(); }) }, 'Close now') : h('button.primary', { onclick: until('Open again.') }, 'Open again')),
      h('div.status-date', h('label.inline', open ? 'Close on' : 'Close again on (optional)', date),
        open && h('button', { onclick: until('Closing date saved.', true) }, 'Save date'),
        open && poll.deadline && h('button.link', { onclick: act(async () => { await db.openUntil(poll, settings, null); toast('Closing date removed.'); await redo(); }) }, 'Remove date')));
  }
  const booked = isPoll || isRank || isDates ? [] : responses.map(r => ({ name: r.name, slots: slots.filter(s => r.answers[s.id] === 'y'), email: settings.invitees.find(i => i.token === r.invite)?.email })).filter(x => x.slots.length);
  const mail = (kind, text) => act(async () => { await db.requestMail(id, kind); toast(text); });

  show(poll.title,
    ...manageHead(poll),
    h('p', `${TYPES[poll.type][0]}. ${poll.others === 'count' ? 'Respondents see how many others are available, without names.' : poll.showResponses ? 'Respondents can see each other’s answers.' : 'Only you can see the answers.'}${isRank ? ` People rank with “${LAYOUTS[poll.rankBy].name}”.` : ''}${poll.proposals ? ' Respondents can propose alternatives.' : poll.waitlist ? ` Waiting list: ${poll.waitlist === 'first' ? 'a free space goes to the first person waiting' : 'you choose who gets a free space'}.` : ''}${isDates ? (needed(poll) ? ` ${poll.days} days in a row are needed.` : '') : ` Times are in ${S.zoneName(tz, poll.slots)}.`}`),
    h('div.share', h('input', { value: url, readonly: true, 'aria-label': 'Link to share', onfocus: e => e.target.select() }), h('button.primary', { onclick: copy(url) }, 'Copy link'), h('a.btn', { href: url, target: '_blank' }, 'Open')), privateLink,
    !isDates && h('div.acts',
      h('button', { onclick: patch({ showResponses: !poll.showResponses }, poll.showResponses ? 'Answers are now hidden.' : 'Answers are now visible to respondents.') }, poll.showResponses ? 'Hide answers from respondents' : 'Show answers to respondents')),
    status(),
    h('div.head', h('h2', responses.length === 1 ? '1 response' : `${responses.length} responses`), h('div.acts',
      h('button', { onclick: () => editPerson(null) }, 'Add a person'),
      h('button', { disabled: !responses.length, onclick: () => download(`${file}.csv`, S.toCsv(S.resultRows(poll, responses, tz)), 'text/csv;charset=utf-8') }, 'Download CSV'),
      h('button', { disabled: !responses.length, onclick: exportXlsx }, 'Download Excel'), h('button', { onclick: act(redo) }, 'Refresh'))),
    isRank && responses.length > 0 && [rankResults(poll, responses, tz), allocated, h('h2', 'Individual rankings')],
    responses.length ? (isDates ? dateResults(poll, responses, { edit: editPerson, remove: removePerson }) : table) : h('p', 'No responses yet. Share the link to start collecting them.'),
    proposals.length > 0 && [h('h2', 'Proposed alternatives'), h('p.quiet', 'These count in the results above. “Add to the poll” makes a proposal a normal time and keeps its answers.'), h('ul.slots.proposed', S.sortSlots(proposals).map(p => { const t = totals.get(p.id); return h('li', h('span', S.fmtSlot(p, tz), h('small', `Proposed by ${p.by}. ${t.y} yes, ${t.m} if need be, ${t.n} no.`), p.note && h('small', p.note)),
      h('button.link', { 'aria-label': `Add ${S.fmtSlot(p, tz)} to the poll`, onclick: act(async () => { await db.acceptProposals(stored, [p]); toast('Added to the poll.'); await redo(); }) }, 'Add to the poll'),
      h('button.link', { 'aria-label': `Remove ${S.fmtSlot(p, tz)}`, onclick: act(async () => { if (!confirm(`Remove the proposal by ${p.by}?`)) return; await db.removeProposal(id, p.doc); await redo(); }) }, 'Remove')); }))],
    (isPoll || isRank || isDates) && h('details.announce', { open: poll.finalIds.length > 0 }, h('summary', isDates ? 'Announce the dates (optional)' : 'Announce a time (optional)'),
      h('p.quiet', isDates ? 'The chosen dates appear on the shared page, where people can add them to their calendar. The poll stays open or closed as it is.' : 'Ordered from best to worst. A chosen time appears on the shared page, where people can add it to their calendar. The poll stays open or closed as it is.'),
      isDates ? h('div.two', h('label.field', h('span', 'First date'), h('span.inbox', firstDay)), h('label.field', h('span', 'Last date'), h('span.inbox', lastDay))) : h('ul.choose', (isRank ? scores : best).map(({ slot, y, m, n, points, firsts, no }) => h('li', h('label.check', h('input', { type: 'checkbox', checked: chosen.has(slot.id), onchange: e => (e.target.checked ? chosen.add(slot.id) : chosen.delete(slot.id)) }), h('span', S.fmtSlot(slot, tz))), h('small', isRank ? `${points} points, ${firsts} first, ${no} can’t attend` : `${y} yes, ${m} if need be, ${n} no`)))),
      h('div.acts', h('button.primary', { onclick: e => saveChoice([...chosen])(e) }, 'Save choice'), isDates && poll.finalIds.length > 0 && h('button', { onclick: saveChoice(null) }, 'Remove choice'),
        poll.finalIds.length > 0 && reachable(settings.invitees) && h('button', { onclick: mail('final', 'The chosen time will be emailed within a minute or two.') }, 'Email the choice to invited people'),
        poll.finalIds.length > 0 && addToCalendar(poll, chosenEvents, url, { guests: settings.invitees.map(i => i.email) }))),
    booked.length > 0 && calendarList(poll, booked, url, { file }),
    settings.invitees.length > 0 && [h('div.head', h('h2', `Invited: ${settings.invitees.length - silent.length} of ${settings.invitees.length} answered`), h('div.acts',
      reachable(settings.invitees.filter(i => !sent[i.token])) && h('button', { onclick: mail('invite', 'Invitations will go out within a minute or two.') }, 'Send invitations'),
      h('button', { disabled: !reachable(silent), onclick: mail('reminder', 'Reminders will go out within a minute or two.') }, 'Remind those waiting'))),
      settings.invitees.some(i => stopped.has(i.token)) && h('p.quiet', 'People who stopped the emails about this poll receive no more reminders or messages from GatherSlot. They can still respond.'),
      reachable(settings.invitees.filter(i => !sent[i.token])) && h('p.quiet', 'Invitations go out by themselves after saving. Use the button only if an address still says “Not sent yet” after a few minutes.'),
      h('ul.slots', settings.invitees.map(i => h('li', h('span', i.email), h('small', answered.has(i.token) ? 'Answered' : sent[i.token] ? `Invited ${S.fmtMoment(sent[i.token], tz)}` : 'Not sent yet', stopped.has(i.token) && '. Stopped emails'), h('button.link', { onclick: copy(linkFor(id, i.token), 'Personal link copied.') }, 'Copy personal link'))))],
    h('p.quiet.expiry', `This poll is deleted automatically ${RETENTION_DAYS} days after its last date.`));
  if (Object.keys(poll.caps ?? {}).length) live(); else stopLive();
}

// ---------------------------------------------------------------- Respond

/** What the board needs to show a waiting list. `lists()` gives the held places and everyone waiting, and `rid` is the person who answers. */
const waitOf = (poll, lists, rid) => (!poll.waitlist ? null : { count: s => S.queueOf(s.id, ...lists()).filter(w => w.rid !== rid).length, place: s => { const q = S.queueOf(s.id, ...lists()), i = q.findIndex(w => w.rid === rid); return (i < 0 ? q.length : i) + 1; } });
const clean = (answers, poll) => Object.fromEntries(poll.slots.filter(s => answers[s.id]).map(s => [s.id, answers[s.id]]));

async function respond(id, token = '', code = '') {
  let poll = await db.getPoll(id);
  if (!poll) return missing('This link does not lead to a poll. It may have been deleted, or part of the link may be missing.');
  chrome(poll);
  const intro = [h('h1', poll.title), poll.organiser && h('p.quiet', `Organised by ${poll.organiser}`), poll.description && h('p.desc', poll.description),
    poll.location && h('p', 'Place: ', /^https?:\/\/\S+$/.test(poll.location) ? h('a', { href: poll.location, target: '_blank', rel: 'noopener noreferrer' }, poll.location) : poll.location),
    S.isOpen(poll) && dueText(poll) && h('p', h('b', `${dueText(poll)}.`))];
  if (poll.type === 'cascade') return cascadePage({ poll, sid: token, code, intro, show: (...nodes) => show(poll.title, ...nodes), linkFor, withdrawButton });
  if (poll.type === 'dates') return respondDates(poll, token, intro);
  const limited = Object.keys(poll.caps ?? {}).length > 0;
  let [mine, claims, others, waiting, proposals] = await Promise.all([db.getMyResponse(id), limited ? db.getClaims(id) : [], poll.showResponses ? db.getVisibleResponses(id) : [], poll.waitlist ? db.getWaiting(id) : [], poll.type === 'poll' && poll.proposals ? db.getProposals(id) : []]);
  let tz = poll.timezone;
  // A place that came free belongs to the first person waiting, who takes it by opening the page.
  if (poll.waitlist === 'first' && mine && S.isOpen(poll) && S.dueSpaces(poll, claims, waiting).some(w => w.rid === mine.id)) ({ claims, waiting } = await db.settleWaiting(poll, false));
  const gained = poll.slots.filter(s => mine?.answers[s.id] === 'w' && claims.some(c => c.slot === s.id && c.rid === mine.id));
  const settle = () => { mine = S.settled(poll, mine, claims); others = others.map(o => S.settled(poll, o, claims)); }; settle();
  if (poll.type === 'poll') { const me = db.guestId(); poll = S.withProposals(poll, proposals.map(p => ({ ...p, mine: !!me && p.uid === me }))); }
  const back = []; // Own proposals that are taken back on submitting.
  const open = S.isOpen(poll), answers = { ...(mine?.answers ?? {}) }, own = S.localZone();
  const isMine = c => c.rid === db.guestId(), left = s => S.spacesLeft(poll, s, claims, waiting, db.guestId());
  let reviewing = false, sending = false;
  const name = h('input', { value: mine?.name ?? '', maxlength: 80, autocomplete: 'name', required: true });
  const comment = h('textarea', { rows: 2, maxlength: 1000, value: mine?.comment ?? '' });
  const zone = h('div.zone'), finals = h('div'), seen = h('div');
  const isRank = poll.type === 'rank', booking = !isRank && poll.type !== 'poll';
  let readTz = tz; const closedRanking = h('div'), drawClosed = () => closedRanking.replaceChildren(mine ? rankSummary(poll, mine.answers, mine.reasons, readTz) : h('ul.slots', S.sortSlots(poll.slots).map(s => h('li', S.fmtSlot(s, readTz)))));
  const counts = poll.showResponses ? s => S.tally([s], others).get(s.id) : () => null;
  const proposing = open && poll.type === 'poll' && poll.proposals && proposalForm({ zone: () => tz, listed: () => poll.slots, room: () => db.MAX_PROPOSALS - poll.slots.filter(s => s.mine).length,
    add: list => { list.forEach(s => { poll.slots.push({ ...s, label: S.labelOf(s, tz), by: 'you', mine: true, unsent: true }); answers[s.id] = 'y'; }); b.draw(); toast(`${list.length === 1 ? 'Added' : `${list.length} times added`} with the answer yes. Submit your response to share ${list.length === 1 ? 'it' : 'them'}.`); } });
  const below = s => proposalLine(s, { counts: s.unsent ? null : counts(s), remove: open && s.mine && (() => { poll.slots.splice(poll.slots.indexOf(s), 1); if (!s.unsent) back.push(s.doc); delete answers[s.id]; b.draw(); }) });
  const b = isRank && !open ? { el: closedRanking, setZone: z => { readTz = z; drawClosed(); } } : isRank ? rankBoard(poll, answers, mine?.reasons, { tz }) : board(poll, answers, { tz, left, readonly: !open, isNew: s => !!mine && !s.mine, views: true, wait: waitOf(poll, () => [claims, waiting], db.guestId()), below, after: proposing && proposing.el });
  const calendarButtons = list => addToCalendar(poll, list, linkFor(id), { tz });
  const givenId = isRank && mine ? await db.getAllocated(id) : null, given = poll.slots.find(s => s.id === givenId), allocatedBox = h('div');

  if (isRank && !open) drawClosed();
  const read = () => (isRank ? b.read() : { answers: clean(answers, poll) }), overview = a => (isRank ? rankSummary(poll, a.answers, a.reasons, tz) : answerCalendar(poll, a.answers, tz));

  function draw() {
    const other = tz === own ? poll.timezone : own;
    zone.replaceChildren(h('span', 'Times are in ', h('b', S.zoneName(tz, poll.slots))),
      ...(S.sameClock(poll.slots, own, poll.timezone) ? [] : [h('button', { type: 'button', onclick: () => { tz = other; if (poll.type === 'poll') poll.slots.forEach(s => { s.label = S.labelOf(s, tz); }); b.setZone(tz); if (proposing) proposing.draw(); draw(); } }, tz === own ? `Back to ${S.zoneName(other, poll.slots)}` : `Convert to my time: ${S.zoneName(other, poll.slots)}`)]),
      ...(poll.deadline && open ? [h('span', `Answer by ${S.fmtMoment(poll.deadline, tz)}`)] : []));
    const f = S.periods(poll.slots.filter(s => poll.finalIds.includes(s.id)));
    finals.replaceChildren(...(f.length ? [h('section.final', h('h2', 'Chosen time'), f.map(s => h('p', h('b', S.fmtPeriod(s, tz)), calendarButtons([s]))))] : []));
    // Only after the organiser has confirmed the allocation, and only for the browser that responded.
    allocatedBox.replaceChildren(...(given ? [h('section.final', h('h2', 'Your allocated time'), h('p', h('b', S.fmtSlot(given, tz)), calendarButtons([given])), h('small', 'Only you and the organiser can see this.'))] : []));
    if (!poll.showResponses) return;
    const slots = S.sortSlots(poll.slots), isPoll = poll.type === 'poll';
    seen.replaceChildren(h('h2', others.length === 1 ? '1 response so far' : `${others.length} responses so far`), others.length ? h('div.scroll', h('table.grid', h('thead', h('tr', h('th', 'Name'), slots.map(s => h('th', h('span', S.fmtDay(s, tz)), h('b', S.fmtTime(s, tz)), s.label && h('span', s.label))), h('th', 'Comment'))),
      h('tbody', others.map(r => h('tr', h('th', r.name), slots.map(s => { if (isRank) return rankCell(poll, r, s); const a = r.answers[s.id]; return h(a ? `td.${a === 'w' ? 'm' : a}` : 'td', a === 'w' ? 'Waiting' : a ? [icon(a), isPoll ? S.ANSWERS[a] : 'Booked'] : '–'); }), h('td.comment', r.comment)))))) : '');
  }
  // The final check shows the answers on a calendar. The browser's back button returns to the form too.
  const review = () => {
    const a = read(), n = Object.keys(a.answers).length;
    if (!n && !(mine && booking)) { b.el.scrollIntoView({ block: 'start' }); return toast(isRank ? 'Rank at least one time first.' : 'Mark at least one time first.'); }
    if (!name.value.trim()) { name.focus(); return toast('Add your name or nickname.'); }
    const missed = isRank ? b.missing() : poll.type === 'poll' && poll.slots.length > n ? `${poll.slots.length - n === 1 ? '1 time has' : `${poll.slots.length - n} times have`} no answer yet.` : '';
    history.pushState(null, ''); reviewing = true;
    addEventListener('popstate', form, { once: true });
    show(poll.title, h('h1', 'Review your response'), stages(1, poll.type), h('p.quiet', `${poll.title}. Times are in ${S.zoneName(tz, poll.slots)}.`),
      missed && h('p.missed', `${missed} You can still submit the response as it is.`),
      overview(a),
      comment.value.trim() && h('p.desc', h('b', 'Comment: '), comment.value.trim()),
      h('div.acts.confirm', h('button.primary.big', { type: 'button', onclick: act(() => submit(a)) }, 'Submit response'), h('button.big', { type: 'button', onclick: () => history.back() }, 'Edit response')));
    main.focus({ preventScroll: true }); scrollTo(0, 0);
  };
  const waitNote = list => h('div.al-issue.info', h('b', 'You are on the waiting list'), h('p', list.map(s => S.fmtSlot(s, tz) + (s.label ? ` (${s.label})` : '')).join('; ')),
    h('p', `${poll.waitlist === 'first' ? 'A free space goes to the first person waiting.' : 'The organiser chooses who gets a free space.'} Open the same link again in this browser to see whether you have a space. No message is sent.`));
  const submit = async a => {
    sending = true;
    try {
      const add = poll.slots.filter(s => s.unsent), saved = await db.submitResponse(poll, { name: name.value.trim(), ...a, comment: comment.value.trim(), invite: mine?.invite || token }, add.length || back.length ? { add, remove: back } : null);
      a = { ...a, answers: saved };
    } catch (e) {
      sending = false;
      if (!(e instanceof db.SlotFull)) throw e;
      [claims, waiting] = await Promise.all([db.getClaims(id), poll.waitlist ? db.getWaiting(id) : []]); delete answers[e.message]; b.draw();
      removeEventListener('popstate', form); form();
      return toast(poll.waitlist ? 'Someone has just taken that time. Choose another, or join its waiting list.' : 'Someone has just taken that time. Please choose another.');
    }
    stopLive(); removeEventListener('popstate', form);
    const booked = !booking ? [] : S.sortSlots(poll.slots.filter(s => a.answers[s.id] === 'y')), waits = S.sortSlots(poll.slots.filter(s => a.answers[s.id] === 'w'));
    show(poll.title, h('h1', mine ? 'Response updated' : 'Response submitted'),
      h('p.lead', `Thank you, ${name.value.trim()}. Your response to “${poll.title}” has been saved.`),
      waits.length > 0 && waitNote(waits), booked.length > 0 && calendarButtons(booked),
      overview(a),
      h('p', 'To change it, open the same link again in this browser.'), h('button', { onclick: act(() => respond(id, token)) }, 'Edit response'));
    main.focus({ preventScroll: true }); scrollTo(0, 0);
  };

  draw();
  const nodes = [
    ...intro,
    gained.length > 0 && h('div.al-issue.ok', h('b', 'A space opened for you'), h('p', `You now have a space for ${gained.map(s => S.fmtSlot(s, tz) + (s.label ? ` (${s.label})` : '')).join('; ')}. If you no longer want it, clear it below and submit your response again.`), calendarButtons(gained)),
    mine && poll.waitlist && poll.slots.some(s => mine.answers[s.id] === 'w') && waitNote(S.sortSlots(poll.slots.filter(s => mine.answers[s.id] === 'w'))),
    allocatedBox, finals, !open && h('p.note', 'This poll is closed and no longer takes answers.'),
    zone,
    open && stages(0, poll.type),
    open && booking && h('p.lead', CHOOSE[poll.type]),
    open && booking && mine && h('p.note', `This browser already answered as ${mine.name}. Sending again changes that answer. Someone else needs their own browser or device.`),
    b.el,
    open && h('form.answer', { onsubmit: e => { e.preventDefault(); } }, field('Your name or nickname', name), poll.comments && field('Comment (optional)', comment),
      h('button.primary.big', { type: 'button', onclick: review }, 'Review response'),
      h('p.quiet', `${poll.showResponses ? 'Everyone with this link' : 'Only the organiser'} can see your name, ${isRank ? 'ranking, reasons' : 'answers'} and comment.${poll.waitlist ? ' Others see how many people are waiting for a time, without names.' : ''}${proposing ? ' Everyone with this link can see the alternatives that you propose, with your name.' : ''}`)),
    open && mine && h('p.withdraw', withdrawButton(poll, mine)),
    seen];
  function form() { reviewing = false; show(poll.title, ...nodes); scrollTo(0, 0); }
  form();
  if (!open || !limited) return stopLive();
  const ownSlots = list => list.filter(isMine).map(c => c.slot).sort().join();
  follow(id, async (list, queue) => {
    const before = ownSlots(claims), now = db.guestId(), won = list.filter(c => isMine(c) && !claims.some(x => x.slot === c.slot && isMine(x)) && waiting.some(w => w.slot === c.slot && w.rid === now)); claims = list; waiting = queue;
    if (sending) return;
    if (won.length || S.dueSpaces(poll, list, queue).some(w => poll.waitlist === 'first' && w.rid === now)) { removeEventListener('popstate', form); toast('A space opened for you.'); return respond(id, token).catch(e => console.warn(e)); }
    if (ownSlots(list) !== before) { removeEventListener('popstate', form); toast('Your answer was changed in another window.'); return respond(id, token).catch(e => console.warn(e)); }
    const lost = poll.slots.filter(s => answers[s.id] === 'y' && left(s) === 0 && !list.some(c => c.slot === s.id && isMine(c)));
    lost.forEach(s => delete answers[s.id]); b.refresh();
    if (lost.length) { if (reviewing) { removeEventListener('popstate', form); form(); } toast(`Someone has just taken ${S.fmtSlot(lost[0], tz)}. Please choose another time.`); }
    if (poll.showResponses) try { others = (await db.getVisibleResponses(id)).map(o => S.settled(poll, o, claims)); draw(); } catch { respond(id, token).catch(e => console.warn(e)); } // Hidden again, or the poll is gone.
  }, !!poll.waitlist);
}

/** The date finder shows its calendar from the start and keeps it on the page after a response. */
async function respondDates(poll, token, intro) {
  const id = poll.id, open = S.isOpen(poll), named = poll.others === 'names', what = { none: 'Only the organiser can see your name, dates and comment.', count: 'The organiser can see your name, dates and comment. Others with this link see how many people are available on each date, without names or comments.', names: 'Everyone with this link can see your name, dates and comment.' }[poll.others];
  const load = async mine => { if (poll.others === 'none') return null; const me = db.guestId(); return (await (named ? db.getVisibleResponses(id) : db.getTally(id))).filter(o => !mine || o.id !== me); };
  let mine = await db.getMyResponse(id), others = await load(mine), editing = open && !mine;
  const answers = { ...(mine?.answers ?? {}) }, days = S.sortSlots(poll.slots), chosen = S.periods(poll.slots.filter(s => poll.finalIds.includes(s.id)));
  const name = h('input', { value: mine?.name ?? '', maxlength: 80, autocomplete: 'name', required: true }), comment = h('textarea', { rows: 2, maxlength: 1000, value: mine?.comment ?? '' });
  const submit = act(async () => {
    if (!days.some(s => answers[s.id])) return toast('Mark at least one date first.');
    if (!name.value.trim()) { name.focus(); return toast('Add your name or nickname.'); }
    await db.submitResponse(poll, { name: name.value.trim(), answers: clean(answers, poll), comment: comment.value.trim(), invite: mine?.invite || token });
    mine = await db.getMyResponse(id); others = await load(mine).catch(() => others); editing = false; draw(); scrollTo(0, 0);
  });
  const cancel = () => { for (const k in answers) delete answers[k]; Object.assign(answers, mine.answers); name.value = mine.name; comment.value = mine.comment; editing = false; draw(); };
  function draw() {
    const comments = named ? (others ?? []).filter(o => o.comment) : [];
    show(poll.title, ...intro,
      chosen.length > 0 && h('section.final', h('h2', 'Chosen dates'), chosen.map(p => h('p', h('b', S.fmtPeriod(p, poll.timezone)), addToCalendar(poll, [p], linkFor(id))))),
      !open && h('p.note', 'This poll is closed and no longer takes answers.'),
      open && poll.deadline && h('p', `Answer by ${S.fmtMoment(poll.deadline, S.localZone())}`),
      !editing && mine && h('div.al-issue.ok', h('b', 'Response submitted'), h('p', `${mine.name}, this is your response. ${open ? 'To change it, open the same link again in this browser.' : ''}`), open && h('div.acts', h('button', { type: 'button', onclick: () => { editing = true; draw(); } }, 'Edit response'), withdrawButton(poll, mine))),
      editing && needed(poll) > 0 && h('p', h('b', `${poll.days} days in a row are planned.`), ' Mark every date that suits you, also if you are available for only part of the time.'),
      editing && h('p.lead', 'Press a date once for available, twice for maybe and three times for not available. A fourth press clears it.'),
      dateCalendar(poll, answers, { readonly: !editing, others }).el,
      !editing && mine && [dateSummary(poll, mine.answers), mine.comment && h('p.desc', h('b', 'Comment: '), mine.comment)],
      editing && h('form.answer', { onsubmit: e => e.preventDefault() }, field('Your name or nickname', name), poll.comments && field('Comment (optional)', comment), h('p.quiet', `You can leave a date empty if you do not know yet. ${what}`),
        h('div.acts', h('button.primary.big', { type: 'button', onclick: submit }, 'Submit response'), mine && h('button.big', { type: 'button', onclick: cancel }, 'Cancel'))),
      comments.length > 0 && [h('h2', 'Comments'), comments.map(o => h('p.desc', h('b', `${o.name}: `), o.comment))]);
  }
  stopLive(); draw();
}

// ---------------------------------------------------------------- Other pages and routing

const homeButton = () => h('p', h('a.btn.primary', { href: '#/' }, 'Go to the home page'));
/** The header of a respondent's page normally comes with the poll, so here it is drawn without one. */
async function missing(text = 'This poll was not found, or it belongs to a different account.') { await db.authReady(); chrome(); show('Not found', h('h1', 'Poll not found'), h('p', text), homeButton()); }
/** For respondents: takes back their own response, after a question. */
const withdrawButton = (poll, mine) => h('button.danger', { type: 'button', onclick: () => {
  const d = dialog('Delete my response', 'This deletes your name, answers and comment from this poll, and gives up any space or alternative of yours. The organiser does not receive a message. You can respond again for as long as the poll is open.',
    h('div.acts', h('button', { type: 'button', onclick: () => d.shut() }, 'Keep my response'), h('button.danger', { type: 'button', onclick: act(async () => { stopLive(); await db.withdraw(poll, mine); d.shut(); toast('Your response was deleted.'); route(); }) }, 'Delete response')));
} }, 'Delete my response');
const needSignIn = () => show('Sign in', h('div.sign-in-page', h('h1', 'Sign in to manage polls'), h('p', 'An account adds email notifications and invitations, and shows your polls on every device.'), signInBox(),
  h('div.no-account', h('p.or', h('span', 'or')), h('a.btn', { href: '#/new' }, 'Continue without an account'), h('p.quiet', 'You manage each poll with a private link. You can add it to an account later.'))));
const signInPage = () => (db.user() ? go('#/') : needSignIn());
function confirmPage() {
  const address = db.user().email, out = h('button.link', { onclick: act(async () => { await db.signOut(); route(); }) }, 'Use another account');
  if (!address) return show('Confirm', h('h1', 'No email address'), h('p', 'This account did not share an email address, which GatherSlot needs for organisers.'), out);
  show('Confirm your address', h('h1', 'Confirm your email address'),
    h('p', 'A link was sent to ', h('b', address), '. Open it, then come back here. The email can take a minute or two and may land in junk.'),
    h('p.quiet', 'Invitations carry your address, so GatherSlot checks once that it is yours.'),
    h('div.acts', h('button.primary', { onclick: act(async () => { if (await db.checkConfirmed()) route(); else toast('Not confirmed yet. Open the link in the email first.'); }) }, 'I have opened the link'),
      h('button', { onclick: act(async () => { await db.sendConfirmation(true); toast('Sent again, this time by Google Firebase. It looks plainer.'); }) }, 'Send it again'), out));
}
/** Opened from the link at the end of an email. A click is needed, because mail filters open links by themselves. */
async function stopPage(id, token = '') {
  const poll = /^[A-Za-z0-9]{2,40}$/.test(token) ? await db.getPoll(id) : null;
  if (!poll) return show('Stop emails', h('h1', 'No more emails'), h('p', 'This poll no longer exists, or part of the link is missing. No emails are sent about a deleted poll.'));
  const stopped = await db.hasStopped(id, token), set = on => act(async () => { await db.stopEmails(id, token, on); await stopPage(id, token); });
  show('Stop emails', h('h1', stopped ? 'Emails stopped' : 'Stop emails about this poll'), h('p', h('b', poll.title), poll.organiser && `, organised by ${poll.organiser}`),
    h('p', stopped ? 'You receive no more invitations, reminders or other emails from GatherSlot about this poll. You can still respond.' : 'You then receive no more reminders or other emails from GatherSlot about this poll. The organiser can see that you stopped them. Other polls are not affected.'),
    h('div.acts', stopped ? h('button', { onclick: set(false) }, 'Receive emails again') : h('button.primary', { onclick: set(true) }, 'Stop emails'), h('a.btn', { href: `#/p/${id}/${token}` }, 'Open the poll')));
}
// What each group can see, as [information, respondents, organiser, site owner].
const SEEN = [
  ['Title, times, description, logo and name of the organiser', 'Yes', 'Yes', 'Technical access'], ['Names, answers and comments of respondents', 'If allowed', 'Yes', 'Technical access'], ['Proposed alternatives, with name and comment', 'Yes', 'Yes', 'Technical access'],
  ['Email address of an organiser with an account', 'If invited', 'Yes', 'Technical access'], ['Email addresses of invited people', 'No', 'Yes', 'Technical access'], ['List of names and IDs', 'No', 'Yes', 'Technical access'], ['Passwords', 'No', 'No', 'No'],
];
const CONTACT = 'gatherslot@gmail.com', ISSUES = 'https://github.com/gatherslot/gatherslot.github.io/issues';
const items = (...list) => h('ul', list.map(t => h('li', t)));
const privacy = () => show('Privacy and use', h('div.prose', h('h1', 'Privacy and use'),
  h('p.quiet', 'Last updated on 30 December 2026'),
  h('p', 'GatherSlot is a personal scheduling tool that is available to the public free of charge. One person runs it in their own time. It is not a company, an organisation or a commercial service, and it has no adverts, paid plans or tracking. The site was made with artificial intelligence (AI), as described below.'),
  h('p', 'It is a small project that runs within the free limits of the services it uses. If demand grows, it could be expanded to accommodate more users.'),
  h('p', 'This page explains in plain language how the site handles information and how it is meant to be used. It is a statement of intent, not a contract or legal advice.'),
  h('h2', 'Use of AI'),
  h('p', 'The code, design and text of GatherSlot, including this page, were generated with Claude, an AI assistant made by Anthropic. The site owner decided what the site should do, gave the instructions and chose between the designs. The site is tested automatically, but it has not had an independent professional or security review, and AI can make mistakes.'),
  h('p', 'The site itself does not use AI. Polls, names and answers are not sent to an AI service, and results and allocations are ordinary calculations. If you prefer not to use a site that was made with AI, you can ask the organiser for another way to respond.'),
  h('h2', 'Who can see what'),
  // The roles stay the same when a phone shows each row as a block.
  h('table.seen', { role: 'table' }, h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['Information', 'Respondents', 'Organiser', 'Site owner'].map(t => h('th', { role: 'columnheader', scope: 'col' }, t)))),
    h('tbody', { role: 'rowgroup' }, SEEN.map(([what, ...who]) => h('tr', { role: 'row' }, h('th', { role: 'rowheader', scope: 'row' }, what), who.map(t => h('td', { role: 'cell' }, t)))))),
  h('p', 'The organiser is the person who sets up a poll. Respondents are the people who open its link. The site owner is the person who runs GatherSlot. “Technical access” is explained in the next section.'),
  h('p', 'Every poll has a long random link and is not listed anywhere. Anyone who receives the link can open the poll, so share it only with the people it is meant for.'),
  h('h2', 'The site owner'),
  h('p', h('b', 'GatherSlot does not share your personal information with the site owner.'), ' The site gives the site owner only daily totals, such as the number of organisers, respondents, answers and emails, without names or addresses.'),
  h('p', 'There are two technical exceptions. As the manager of the database, the site owner is able to open the information stored in it, except passwords. The intention is to do so only to repair a fault, answer a request or stop misuse. Emails are also sent from the Google account of the site owner, so copies can remain there. These hold the address of the recipient and, in a notification to an organiser, the names of new respondents.'),
  h('p', 'Information is not sold, used for advertising or passed on for any other purpose.'),
  h('h2', 'Respondents'),
  h('p', 'No account is needed, and a nickname is enough if the organiser knows who you are. The site stores the name you enter, your answers, optional comment and any reasons you add. The organiser can always see them. Other respondents can see them, or only the number of people for each date, if the organiser allows it. The page says so before you submit.'),
  items('If you open a personal invitation, the organiser can see that you have responded to it.', 'Every email to an invited person has a link that stops further emails about that poll. The organiser can see that you used it.', 'If a poll has a waiting list, others see how many people are waiting, without names.', 'If you propose another time in a group poll, everyone with the link sees it with your name and comment. You can remove it for as long as the poll is open.',
    'In cascading bookings, your available times decide which times are offered to people who need you to be present. The organiser can let them see your name and available times. If you mark a time as maybe, they may see that it is not yet confirmed. Your order of preference is visible to the organiser only.', 'An ID opens only the times offered to you. Keep it to yourself. A response can be opened only in the browser that sent it, and not by someone else with the same ID. If the organiser chose the ID, such as a student number, the page shows no name, because the ID can be easier to guess.'),
  h('p', 'You can change or delete your response yourself for as long as the poll is open. Afterwards, or in another browser, ask the organiser.'),
  h('h2', 'Organisers without an account'),
  h('p', 'You can set up a poll without an account or an email address, and the name of the organiser can stay empty. The site stores the poll, a random identifier for each browser that manages it, and the secret in its private link.'),
  items('Anyone who has the private link can see all answers and can edit or delete the poll, so keep it to yourself.', 'If you lose the link and clear your browser, nobody can recover the poll, including the site owner.', 'You receive no emails about responses and cannot send invitations, because these need a confirmed address.', 'You can enter your address to receive the links of the poll by email. The address is deleted from the database once the email is sent. The email itself remains with the site owner’s Google account, as described above. To limit misuse, a scrambled form of the address is kept for a few days.', 'If you sign in later, you can add the poll to your account. The private link then stops working.'),
  h('h2', 'Organisers with an account'),
  h('p', 'The site stores an account identifier, your email address, your name if Google, Microsoft or GitHub shares it, your sign-in methods with the email address of each, the times of recent requests for a new password, and the polls you set up, including any invited addresses, IDs and allocations. With Google, Microsoft or GitHub, your password never reaches this site. If you use a password of your own, Google Firebase keeps it in scrambled form.'),
  items('Respondents do not see your list of invited people. Invited people see your email address in the invitation.', 'A spreadsheet that you upload is read in your browser. Only the names, IDs and categories in the table are stored.', 'A logo that you add is stored with the poll as a smaller copy, and the original file stays on your device. Everyone who opens the link sees the logo. Use only a logo that you are allowed to use. It is deleted when you remove it and save, or when the poll is deleted.', 'An allocation is visible only to you until you confirm it. Each respondent then sees only their own time.', 'If you connect Zapier to a poll, Zapier receives its title, its link and the number of new responses.'),
  h('p', 'Under “Profile”, you can change your name, add or remove sign-in methods, download the results of all your polls and your details in one zip file, and delete the account. If you sign in with a password, you can also change your email address and password there. You decide what a poll asks and who receives it. Enter the details of other people only if you have a good reason to and they would expect it, and delete a poll once it is no longer needed.'),
  h('h2', 'Who may use the site'),
  h('p', 'Anyone may use GatherSlot to find a time, for example with friends, a club, a class or colleagues. It is not intended for children under 16 without the involvement of a parent, guardian or school.'),
  h('p', 'Please do not use it for:'),
  items('sensitive information, such as medical or financial details, passwords or identity document numbers', 'emergencies, or appointments where a mistake or a delay could cause serious harm', 'unwanted messages, pretending to be someone else, or anything unlawful'),
  h('p', 'The site owner may remove polls or accounts that are used in this way.'),
  h('h2', 'What to expect'),
  h('p', 'The site is offered as it is, without a guarantee. It is made with care, but it can contain mistakes, be unavailable, change or stop, and emails can arrive late or in junk. Check important times with the people involved, and download anything you need to keep. You use the site at your own risk, and the site owner does not accept responsibility for missed appointments, lost information or other consequences, as far as the law allows this.'),
  h('p', 'Organisers are responsible for their own polls. GatherSlot does not check what they write, or who they are. It confirms only the email address of an account, and an organiser without an account is not identified.'),
  h('h2', 'Storage and deletion'),
  h('p', `Respondents can delete their own response while the poll is open. The organiser can delete a poll or a single response at any time, which also deletes the IDs and allocations that belong to it. Polls are otherwise deleted about ${RETENTION_DAYS} days after their last date or deadline. A poll without an account can be deleted by anyone who has its private link. The account of an organiser remains until the organiser deletes it under “Profile” or asks for its removal. Deleting an account also deletes its polls and the times of its requests for a new password, and GatherSlot keeps no information from it. A deleted account or poll cannot be recovered. Emails that were already sent remain, and Google can take some time to clear its own backup copies. Random identifiers of respondents, and of organisers without an account, hold no name and can remain.`),
  h('p', 'Your browser keeps your sign-in or a random identifier, which lets you change your answers later, the private links of polls that you manage without an account, and your choice of colours and of light or dark. If you clear this information, you can no longer change earlier answers yourself, and you need the private link to manage a poll.'),
  h('h2', 'Other services'),
  h('p', 'GatherSlot relies on services that have their own privacy policies and can process technical information, such as your IP address. They may store information in other countries.'),
  items('Google Firebase stores the polls and accounts, and Google sends the emails.', 'GitHub hosts the pages of the site.', 'Google, Microsoft or GitHub confirms who you are, if you choose to sign in that way.', 'The WhatsApp button opens WhatsApp with the title and links of the poll filled in, including the private link if there is one. “Share” passes them to the app that you choose. GatherSlot does not see where they go.', '“Add to calendar” opens Google, Outlook or Yahoo with the title, time, place, description and link of the poll filled in, so that company receives them. The calendar file stays on your device. If an organiser adds guests, the calendar sends the invitations, and guests may see the addresses of others.'),
  h('h2', 'Future changes'),
  h('p', 'Features may be added, changed or removed. The site may also start to collect statistics about visits, such as how often a page is opened, the type of device and the country, possibly with a service from another company. The site does not do this at present.'),
  h('p', 'If statistics about visits are introduced:'),
  items('this page will first say what is collected, for what purpose and by which service', 'they will be used only to understand and improve how the site is used, and not for advertising', 'names, email addresses, answers, comments, IDs and poll links will not be included', 'you will be asked for permission first where the law requires it'),
  h('p', 'A new feature that stores other information, or shows it to other people, will also be described here before it is available. The date at the top shows the latest version of this page.'),
  h('h2', 'Questions and problems'),
  items('Ask the organiser about the content of a poll, an invitation, or a response that you want corrected or deleted.', ['Write to the site owner at ', h('a', { href: `mailto:${CONTACT}` }, CONTACT), ' about a fault, misuse, a privacy concern or an account. You can delete your account yourself under “Profile”. If that does not work, write from the email address of that account.'],
    ['Faults can also be reported on the ', h('a', { href: ISSUES }, 'GatherSlot page on GitHub'), '. Reports there are public, so leave out names, email addresses, IDs and poll links.']),
  h('p', 'Never send a password. If you write, the site owner sees your email address and message, and uses them only to deal with your question. Messages are read in the site owner’s own time, and a reply by a certain date cannot be promised.')));

let current = location.hash;
// ---------------------------------------------------------------- Links in account emails

const query = new URLSearchParams(location.search);
let action = query.has('mode') && query.has('oobCode') ? { mode: query.get('mode'), code: query.get('oobCode') } : null;
/** Takes the one-time code out of the address, so it never ends up in a shared link. */
function endAction() {
  action = null;
  for (const k of ['mode', 'oobCode', 'apiKey', 'lang', 'continueUrl']) query.delete(k);
  history.replaceState(null, '', location.pathname + (query.size ? `?${query}` : '') + location.hash);
}
async function actionPage() {
  const { mode, code } = action;
  if (mode === 'resetPassword') {
    const address = await db.resetAddress(code);
    const password = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 10 }), send = h('button.primary', 'Save password');
    const submit = act(async () => { await db.setPassword(code, password.value); await db.signInWithPassword(address, password.value); endAction(); toast('Your password was changed.'); go('#/'); });
    return show('New password', h('h1', 'Choose a new password'), h('p', 'For ', h('b', address)),
      h('div.signin', h('form', { onsubmit: async e => { e.preventDefault(); send.disabled = true; await submit(); send.disabled = false; } },
        h('input', { type: 'email', autocomplete: 'username', value: address, hidden: true }), field('New password', password, 'At least 10 characters. A few unrelated words work well.'), send)));
  }
  // The address of the account changes, or changes back, so everyone signs in again.
  if (mode === 'verifyAndChangeEmail' || mode === 'recoverEmail') {
    const undo = mode === 'recoverEmail';
    return show('Change email address', h('h1', undo ? 'Keep your old email address' : 'Change your email address'), h('p', undo ? 'The email address of your account was changed. One click changes it back to the address that received this link.' : 'One click and your account uses the address that received this link.'),
      h('button.primary', { onclick: act(async () => {
        await db.applyCode(code); endAction(); await db.signOut(); chrome();
        show('Address changed', h('div.sign-in-page', h('h1', 'Your email address was changed'), h('p', undo ? 'Sign in with your old address. If you did not ask for the change, use “Forgot password” to choose a new password.' : 'Sign in with your new address and the same password.'), signInBox()));
      }) }, undo ? 'Change it back' : 'Use this address'));
  }
  // A click is needed, because mail filters open links by themselves and would use up the code.
  show('Confirm your address', h('h1', 'Confirm your email address'), h('p', 'One click and your address is confirmed.'),
    h('button.primary', { onclick: act(async () => {
      await db.applyCode(code); endAction();
      if (db.user() && await db.checkConfirmed()) { toast('Your address is confirmed.'); return go('#/'); }
      show('Address confirmed', h('div.sign-in-page', h('h1', 'Your address is confirmed'), h('p', 'Go back to the page where you set up your account, or sign in here.'), signInBox()));
    }) }, 'Confirm my address'));
}

const loader = main.querySelector('.loader').cloneNode(true);
async function route() {
  if (leaveCheck && location.hash !== current && !leaveCheck()) { history.replaceState(null, '', current || '#/'); return; }
  stopLive(); leaveCheck = null; current = location.hash;
  const [, page = '', id, token, code] = location.hash.split('/');
  // Left alone if it is already there, so that the animation does not start again.
  if (!main.querySelector('.loader')) main.replaceChildren(loader.cloneNode(true));
  try {
    if (page !== 'p') { await db.authReady(); chrome(); }
    if (action && page) endAction();
    if (action) await actionPage();
    else if (!['p', 'privacy', 'stop'].includes(page) && db.user() && !db.confirmed() && !await db.checkConfirmed()) confirmPage();
    else await ({ '': home, signin: signInPage, profile, new: () => editor('new'), edit: () => editor('edit', id), copy: () => editor('copy', id), m: () => (token ? openPrivate(id, token) : manage(id)), p: () => respond(id, token, code), stop: () => stopPage(id, token), privacy }[page] ?? missing)();
  } catch (e) { console.error(e); if (!top.childElementCount) chrome(); show('Problem', h('h1', 'Page could not be loaded'), h('p', explain(e)), h('div.acts', h('button', { onclick: route }, 'Try again'), h('a.btn', { href: '#/' }, 'Go to the home page'))); }
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (leaveCheck) e.preventDefault(); });
route();
