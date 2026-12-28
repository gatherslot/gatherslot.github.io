import { download, h } from './dom.js';
import * as S from './slots.js';

const LOGOS = ['google-calendar', 'outlook', 'outlook', 'yahoo'], logo = name => h('img', { src: `logos/${name}.svg`, alt: '', width: 22, height: 22 });

/**
 * A button that opens a list of calendars. Each link opens that calendar with the event filled in, and the file is for
 * Apple and every other calendar. Nothing goes through an email or through GatherSlot. `slots` are the times of one person.
 */
export function addToCalendar(poll, slots, url, { guests = [], tz = poll.timezone, label = 'Add to calendar' } = {}) {
  const events = S.periods(slots), few = events.slice(0, 5), many = guests.join().length > 1500; if (many) guests = []; // Calendars refuse links that are too long.
  const box = h('details.add-cal', { onkeydown: e => { if (e.key === 'Escape') { box.open = false; box.firstChild.focus(); } } }, h('summary', label), h('div.cal-menu',
    few.map(s => [events.length > 1 && h('b', S.fmtPeriod(s, tz)), S.calendarLinks(poll, s, url, guests).map(([name, href], i) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, logo(LOGOS[i]), name))]),
    h('button.link', { type: 'button', onclick: () => download('gatherslot.ics', S.toIcs(poll, events, url), 'text/calendar') }, logo('apple'), events.length > 1 ? 'Apple or other calendar (one file with all)' : 'Apple or other calendar (file)'),
    events.some(s => s.weekly) && h('small', 'Outlook and Yahoo add the first date only. Set the event to repeat every week there.'),
    guests.length > 0 && h('small', `${guests.length === 1 ? guests[0] : 'The people you invited'} will be added as ${guests.length === 1 ? 'a guest' : 'guests'}. Your calendar sends the ${guests.length === 1 ? 'invitation' : 'invitations, and guests may see each other’s addresses'}. Nothing is sent until you save the event there. The file has no guests.`),
    many && h('small', 'The list of invited people is too long for a calendar link, so no guests are added.')));
  return box;
}

/** For the organiser: everyone with a time, each with their own button. Someone invited by email is filled in as the guest. */
export function calendarList(poll, people, url, { file, tz = poll.timezone }) {
  const all = () => download(`${file}.ics`, S.toIcs(poll, people.flatMap(p => p.slots.map((s, i) => ({ ...s, id: `${s.id}-${p.id ?? people.indexOf(p)}-${i}`, label: [s.label, p.name].filter(Boolean).join(', ') }))), url), 'text/calendar');
  return h('details.cal-people', h('summary', 'Calendar invitations (optional)'), h('p.quiet', 'Open a time in your own calendar and save it there. Someone whom you invited by email is filled in as a guest, and your calendar then sends the invitation. GatherSlot sends nothing.'),
    h('div.acts', h('button', { onclick: all }, 'Calendar file with all times')), h('ul.slots', people.map(p => h('li', h('span', h('b', p.name), h('small', p.slots.map(s => S.fmtSlot(s, tz)).join('; '))), addToCalendar(poll, p.slots.map(s => ({ ...s, label: [s.label, p.name].filter(Boolean).join(', ') })), url, { guests: p.email ? [p.email] : [], tz })))));
}
