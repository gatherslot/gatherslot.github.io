// Drives the real site in Chromium: organiser and respondents, from first poll to deletion.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, copyFileSync } from 'node:fs';
import { extname } from 'node:path';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim() + '/playwright')); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
let server, browser, base, org, link, errors = [];
const page = async (viewport = { width: 1200, height: 900 }, timezoneId = 'Europe/London') => {
  const c = await browser.newContext({ viewport, timezoneId, locale: 'en-GB', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await c.newPage(); p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('dialog', d => d.accept()); return p;
};
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage: true });
const paint = async (p, col, from, to) => {
  await p.locator('.cal-scroll').evaluate((e, y) => { e.scrollTop = y; }, (from - 1) * 44); await p.locator('.cal-scroll').scrollIntoViewIfNeeded();
  const b = await p.locator('.cal-col').nth(col).boundingBox();
  await p.mouse.move(b.x + 20, b.y + from * 44 + 1); await p.mouse.down(); await p.mouse.move(b.x + 20, b.y + to * 44, { steps: 4 }); await p.mouse.up();
};
const mark = async (p, answer, ...rows) => { for (const i of rows) await p.locator('.slot').nth(i).getByRole('button', { name: answer, exact: true }).click(); };
const send = async (p, name) => { await p.getByLabel('Your name').fill(name); await p.getByRole('button', { name: 'Review response' }).click(); await p.getByRole('button', { name: 'Submit response' }).click(); await p.getByText('has been saved').waitFor(); };

before(async () => {
  server = createServer((q, r) => { try { const f = '.' + (q.url.split('?')[0].replace(/\/$/, '/index.html')); const d = readFileSync(f); r.writeHead(200, { 'content-type': types[extname(f)] ?? 'text/plain' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

/** Takes a waiting invitation request for this poll out of the queue, as the mail script would. */
const takeInvite = async id => {
  const root = 'http://127.0.0.1:8080/v1/', headers = { Authorization: 'Bearer owner' };
  const { documents = [] } = await (await fetch(`${root}projects/gatherslot/databases/(default)/documents/queue?pageSize=300`, { headers })).json();
  const d = documents.find(x => x.name.includes(`/${id}_invite_`)); if (d) await fetch(root + d.name, { method: 'DELETE', headers }); return !!d;
};
test('organiser paints times and gets a link', async () => {
  org = await page(); await org.goto(`${base}?emulator=ann`); await org.locator('.landing').waitFor(); await shot(org, '1-landing');
  await org.getByRole('link', { name: 'Sign in to set up a poll' }).click(); await org.getByRole('button', { name: /Sign in with Google/ }).click(); await org.getByRole('link', { name: 'New poll' }).click();
  await org.getByLabel('Title').fill('Reading group'); await org.getByRole('button', { name: 'Next week' }).click();
  await paint(org, 0, 9, 10); await paint(org, 0, 14, 16); await paint(org, 2, 11, 12);
  assert.equal(await org.locator('.block').count(), 3);
  assert.match(await org.locator('.slots li').first().innerText(), /09:00 to 10:00/);
  assert.match(await org.locator('.slots li').nth(1).innerText(), /14:00 to 16:00/);
  // Each address has its own row, Enter goes to the next one, and a pasted list is spread over the rows.
  const mail = n => org.getByLabel(`Email address ${n}`, { exact: true }); await mail(1).fill('bo@example'); await mail(1).press('Enter');
  await org.keyboard.type('x@example.com'); await org.getByRole('button', { name: 'Save and get link' }).click(); await org.getByText('“bo@example” is not a complete email address.').waitFor();
  await mail(1).fill('bo@example.com'); await org.getByRole('button', { name: 'Remove row 2' }).click(); await mail(2).focus();
  await org.evaluate(() => navigator.clipboard.writeText('Cy <cy@example.com>; di@example.com, ed@example.com\nflo@example.com')); await org.keyboard.press('Control+V');
  assert.deepEqual(await org.locator('.mail-row input').evaluateAll(l => l.map(i => i.value)), ['bo@example.com', 'cy@example.com', 'di@example.com', 'ed@example.com', 'flo@example.com', '']);
  await shot(org, '2-editor'); for (const n of [5, 4, 3]) await org.getByRole('button', { name: `Remove row ${n}` }).click(); await org.getByText('2 addresses').waitFor();
  await org.getByRole('button', { name: 'Save and get link' }).click();
  link = await org.getByLabel('Link to share').inputValue(); assert.match(link, /#\/p\/[A-Za-z0-9]{22}$/);
  // Saving asks for the invitations by itself. Saving again without a new address does not, and a new address does.
  await org.getByText('Invitations go out within a minute or two').waitFor(); const id = link.split('/').pop();
  assert.equal(await takeInvite(id), true); await org.getByRole('link', { name: 'Edit', exact: false }).first().click(); await org.getByRole('button', { name: 'Save changes' }).click(); await org.getByLabel('Link to share').waitFor(); assert.equal(await takeInvite(id), false);
  await org.getByRole('link', { name: 'Edit', exact: false }).first().click(); await mail(3).fill('gus@example.com'); await org.getByRole('button', { name: 'Save changes' }).click(); await org.getByLabel('Link to share').waitFor(); assert.equal(await takeInvite(id), true);
  await org.getByRole('link', { name: 'Edit', exact: false }).first().click(); await org.getByRole('button', { name: 'Remove row 3' }).click(); await org.getByRole('button', { name: 'Save changes' }).click(); await org.getByLabel('Link to share').waitFor(); assert.equal(await takeInvite(id), false);
});
test('respondents answer without signing in, in their own time zone, and answers stay hidden', async () => {
  const bo = await page({ width: 390, height: 844 }, 'Europe/Amsterdam'); await bo.goto(link); await bo.locator('.slot').first().waitFor();
  assert.match(await bo.locator('.slot').first().innerText(), /09:00\s+to 10:00/); await bo.getByRole('button', { name: /Convert to my time/ }).click();
  assert.match(await bo.locator('.slot').first().innerText(), /10:00\s+to 11:00/);
  await mark(bo, 'Yes', 0); await mark(bo, 'If need be', 1); await mark(bo, 'No', 2); await shot(bo, '3-respond-phone');
  await bo.getByRole('button', { name: /Back to Europe\/London/ }).click(); assert.match(await bo.locator('.slot').nth(1).innerText(), /14:00[\s\S]*If need be/);
  const sizes = await bo.locator('.slot').evaluateAll(t => [...new Set(t.map(x => `${x.offsetWidth}x${x.offsetHeight}`))]); assert.equal(sizes.length, 1);
  // Every day has the same structure, so rows line up under each other.
  const rows = await bo.locator('.day').evaluateAll(r => r.map(x => { const t = x.querySelector('.slot').getBoundingClientRect(), b = x.getBoundingClientRect(); return [t.left, Math.round(t.top - b.top)].join(); }));
  assert.equal(new Set(rows).size, 1, rows.join(' | ')); assert.equal(await bo.locator('.day-head button').count(), 2);
  // The calendar shows the same answers, and answering there changes the list too.
  await bo.getByRole('button', { name: 'Grid', exact: true }).click(); await shot(bo, '2-grid-sparse'); await bo.getByRole('button', { name: 'List', exact: true }).click(); // Offered also when no time comes back on another day.
  await bo.getByRole('button', { name: 'Calendar', exact: true }).click(); assert.equal(await bo.locator('.slot').count(), 1);
  await bo.getByRole('button', { name: /^Wed, .* 11:00 to 12:00: No$/ }).click(); await mark(bo, 'No', 0); assert.equal(await bo.locator('.ev[data-a=""]').count(), 1); await shot(bo, '3a-calendar-phone');
  await bo.getByRole('button', { name: 'List', exact: true }).click(); assert.equal(await bo.locator('.slot').nth(2).getAttribute('data-a'), '');
  // The final check counts what is missing, and both ways back keep everything that was filled in.
  await bo.getByLabel('Your name').fill('Bo'); const check = () => bo.getByRole('button', { name: 'Review response' }).click();
  await check(); await bo.getByText('1 time has no answer yet').waitFor(); await shot(bo, '3d-check-phone');
  await bo.getByRole('button', { name: 'Edit response' }).click(); await mark(bo, 'No', 2); await check(); await bo.getByRole('heading', { name: 'Review your response' }).waitFor(); assert.equal(await bo.locator('.missed').count(), 0);
  await bo.goBack(); assert.equal(await bo.getByLabel('Your name').inputValue(), 'Bo'); assert.equal(await bo.locator('.slot[data-a=y]').count(), 1);
  await send(bo, 'Bo'); assert.equal(await bo.locator('.ev[data-a=y]').count(), 1); await shot(bo, '3b-thanks-phone');
  await bo.goto(base); await bo.goto(link); await bo.locator('.slot').first().waitFor();
  assert.equal(await bo.getByLabel('Your name').inputValue(), 'Bo'); assert.match(await bo.locator('.slot').nth(1).innerText(), /If need be/);
  const cy = await page(); await cy.goto(link); await cy.locator('.slot').first().waitFor(); assert.equal(await cy.getByRole('button', { name: /Convert/ }).count(), 0); assert.equal(await cy.getByText('Bo', { exact: true }).count(), 0);
  // The row takes the colour of its answer, pressing the answer again clears it, and the links fill in several rows.
  const answer = i => cy.locator('.slot').nth(i).getAttribute('data-a'), yes = i => mark(cy, 'Yes', i);
  assert.equal(await cy.locator('.rest').innerText(), 'Mark all 3 times as no');
  await yes(0); assert.equal(await cy.locator('.rest').innerText(), 'Mark the 2 unanswered times as no'); assert.equal(await cy.locator('.slot .time').first().evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(169, 220, 177)');
  await yes(0); assert.equal(await answer(0), '');
  await cy.getByRole('button', { name: /^Yes to all of Mon/ }).click(); 
  // The link for the rest says how many times it fills in, and is there only while there are any.
  const rest = cy.locator('.rest'); assert.equal(await rest.innerText(), 'Mark the 1 unanswered time as no'); await rest.click(); assert.equal(await rest.isVisible(), false);
  assert.deepEqual([await answer(0), await answer(1), await answer(2)], ['y', 'y', 'n']); await mark(cy, 'No', 2); assert.equal(await answer(2), ''); assert.equal(await rest.isVisible(), true);
  await shot(cy, '3c-respond-desktop'); await send(cy, '=Cy');
  await org.getByRole('button', { name: 'Refresh' }).click(); await org.getByText('2 responses', { exact: true }).waitFor();
  await org.getByRole('button', { name: 'Show answers to respondents' }).click(); await org.getByRole('button', { name: 'Hide answers from respondents' }).waitFor(); await shot(org, '4-results');
  await cy.goto(base); await cy.goto(link); await cy.getByText('2 responses so far').waitFor();
});
test('downloads', async () => {
  const get = async n => { const [d] = await Promise.all([org.waitForEvent('download'), org.getByRole('button', { name: n }).click()]); return [d.suggestedFilename(), await d.path()]; };
  const [n1, f1] = await get('Download CSV'); assert.equal(n1, 'Reading-group.csv'); const csv = readFileSync(f1, 'utf8'); assert.match(csv, /'=Cy,Yes,Yes,/); assert.match(csv, /Bo,Yes,If need be,No/);
  const [n2, f2] = await get('Download Excel'); assert.equal(n2, 'Reading-group.xlsx');
  const xml = execFileSync('unzip', ['-p', f2], { encoding: 'utf8', maxBuffer: 1e8 }); assert.match(xml, /Bo/); assert.match(xml, /If need be/); assert.doesNotMatch(xml, /<f>/);
  assert.equal((xml.match(/<cfRule /g) ?? []).length, 3); if (process.env.SHOTS) copyFileSync(f2, `${process.env.SHOTS}/results.xlsx`);
});
test('editing times keeps the link and the unaffected answers', async () => {
  await org.getByRole('link', { name: 'Edit times and details' }).click(); await org.locator('.block').first().waitFor();
  await org.locator('.block').nth(2).focus(); await org.keyboard.press('ArrowDown');
  await org.getByRole('button', { name: 'Save changes' }).click(); await org.getByLabel('Link to share').waitFor();
  assert.equal(await org.getByLabel('Link to share').inputValue(), link);
  const row = await org.locator('tbody tr', { hasText: 'Bo' }).innerText(); assert.match(row, /Yes[\s\S]*If need be[\s\S]*–/);
});
test('a poll set in another time zone keeps its clock times', async () => {
  const p = await page(); await p.goto(`${base}?emulator=zed#/signin`); await p.getByRole('button', { name: /Sign in with Google/ }).click(); await p.getByRole('link', { name: 'New poll' }).click();
  await p.getByLabel('Title').fill('Tokyo call'); await p.locator('select[name=timezone]').selectOption('Asia/Tokyo');
  await p.getByLabel('Date', { exact: true }).fill('2027-07-05'); await p.getByRole('button', { name: 'Add time' }).click(); await p.locator('input[name=deadline]').fill('2027-07-01T12:00');
  await p.getByRole('button', { name: 'Save and get link' }).click(); await p.getByText('Closes Thu, 1 Jul 2027, 12:00').waitFor(); await p.getByText(/Times are in Asia\/Tokyo \(GMT\+9\)/).waitFor();
  const url = await p.getByLabel('Link to share').inputValue(); await p.goto(url); await p.locator('.slot').first().waitFor();
  assert.match(await p.locator('.slot').first().innerText(), /09:00/); await p.getByRole('button', { name: /Convert to my time/ }).click(); assert.match(await p.locator('.slot').first().innerText(), /01:00/);
});
test('organiser adds, edits and removes a person, then chooses a time', async () => {
  await org.getByRole('button', { name: 'Add a person' }).click(); await org.locator('dialog .slot').first().getByRole('button', { name: 'Yes', exact: true }).click(); await org.locator('dialog input').fill('Di'); await org.locator('dialog').getByRole('button', { name: 'Save' }).click();
  await org.getByText('3 responses', { exact: true }).waitFor(); await org.getByRole('button', { name: 'Remove Di' }).click(); await org.getByText('2 responses', { exact: true }).waitFor();
  await org.getByText('Announce a time (optional)').click(); await org.locator('.choose input').first().check(); await org.getByRole('button', { name: 'Save choice' }).click(); await org.getByText('Add to calendar', { exact: true }).first().waitFor();
  await org.getByText('Open for answers').waitFor(); // Choosing a time leaves the poll open.
  const p = await page(); await p.goto(link); await p.getByText('Chosen time').waitFor(); await shot(p, '5-chosen');
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByText('Add to calendar', { exact: true }).click().then(() => p.getByText('Apple or other calendar (file)').click())]); assert.match(readFileSync(await d.path(), 'utf8'), /BEGIN:VEVENT/);
  assert.equal(await p.getByLabel('Your name').count(), 1);
});
test('organiser opens and closes the poll from the overview, now or on a date', async () => {
  const p = await page(), visit = async () => { await p.goto(base); await p.goto(link); await p.locator('.slot').first().waitFor(); return p.getByLabel('Your name').count(); };
  const date = org.locator('input[name=closes]'), stored = () => org.evaluate(async () => (await import('/js/db.js')).getOwnPoll(location.hash.split('/')[2]));
  await org.getByRole('button', { name: 'Close now' }).click(); await org.getByRole('button', { name: 'Open again' }).waitFor(); await shot(org, '4b-closed'); assert.equal(await visit(), 0); await p.getByText('no longer takes answers').waitFor();
  await date.fill('2020-01-01T10:00'); await org.getByRole('button', { name: 'Open again' }).click(); await org.getByText('has not passed yet').waitFor();
  const day = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10); await date.fill(`${day}T18:00`); await org.getByRole('button', { name: 'Open again' }).click(); await org.getByText(/^Closes .*18:00$/).waitFor(); await shot(org, '4a-open');
  let s = await stored(); assert.equal(s.closed, false); assert.equal(s.deadlineMailAt, s.deadline); assert.equal(s.deadline - s.remindAt, 48 * 3600e3); assert.equal(await visit(), 1); await p.getByText(/^Answer by .*18:00/).waitFor();
  await org.getByRole('button', { name: 'Remove date' }).click(); await org.getByText('No closing date').waitFor(); s = await stored(); assert.deepEqual([s.deadline, s.remindAt, s.deadlineMailAt, s.closed], [null, 0, 0, false]);
});
test('overlapping times sit side by side in the editor, and all days stay equally wide', async () => {
  await org.getByRole('link', { name: 'Edit times and details' }).click(); await org.locator('.block').first().waitFor(); const day = await org.locator('.block').first().evaluate(b => b.closest('.cal-body') && [...document.querySelectorAll('.cal-col')].indexOf(b.parentElement));
  await org.getByLabel('Date', { exact: true }).fill(await org.evaluate(async () => { const p = await (await import('/js/db.js')).getOwnPoll(location.hash.split('/')[2]); return new Date(Math.min(...p.slots.map(s => s.start))).toISOString().slice(0, 10); }));
  await org.getByLabel('Start', { exact: true }).fill('09:30'); await org.getByLabel('End', { exact: true }).fill('10:30'); await org.getByRole('button', { name: 'Add time' }).click();
  const [a, b] = await org.locator('.cal-col').nth(day).locator('.block').evaluateAll(l => l.map(x => x.getBoundingClientRect().toJSON()).sort((x, y) => x.top - y.top)); assert.ok(a.right <= b.left && b.top < a.bottom);
  assert.equal(new Set(await org.locator('.cal-col').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().width)))).size, 1);
  if (shots) { await org.locator('.cal').screenshot({ path: `${shots}/2b-overlap.png` }); }
  await org.getByRole('link', { name: 'Cancel' }).click(); await org.getByLabel('Link to share').waitFor();
});
test('duplicate opens the editor straight away and shares nothing with the original', async () => {
  await org.getByRole('link', { name: 'Duplicate' }).click(); await org.getByRole('heading', { name: 'Duplicate poll' }).waitFor();
  assert.equal(await org.getByLabel('Title').inputValue(), 'Reading group (copy)'); assert.equal(await org.locator('.slots li').count(), 3);
  await org.getByRole('button', { name: 'Save and get link' }).click(); await org.getByText('No responses yet.', { exact: false }).waitFor();
  assert.notEqual(await org.getByLabel('Link to share').inputValue(), link);
});
test('booking page: two people cannot book the same time', async () => {
  await org.getByRole('link', { name: 'Duplicate' }).click(); await org.getByRole('heading', { name: 'Duplicate poll' }).waitFor(); await org.getByLabel(/Booking page/).check();
  await org.getByLabel('Title').fill('Office hours'); await org.getByRole('button', { name: 'Save and get link' }).click(); await org.getByRole('heading', { name: 'Office hours' }).waitFor();
  const url = await org.getByLabel('Link to share').inputValue(), [a, b] = [await page(), await page()];
  for (const p of [a, b]) { await p.goto(url); await p.locator('.slot .pick').first().click(); await p.getByLabel('Your name').fill('X'); await p.getByRole('button', { name: 'Review response' }).click(); }
  await Promise.all([a, b].map(p => p.getByRole('button', { name: 'Submit response' }).click()));
  const won = await Promise.all([a, b].map(p => Promise.race([p.getByText('has been saved').waitFor().then(() => 1), p.getByText('Someone has just taken').waitFor().then(() => 0)])));
  assert.equal(won[0] + won[1], 1); errors = errors.filter(e => !/40[039]/.test(e)); // The refused write is expected.
  const loser = won[0] ? b : a; assert.match(await loser.locator('.slot').first().innerText(), /Full/); await shot(loser, '6-booking'); await a.close(); await b.close();
});
test('calendar days are equally wide, and a phone shows three at a time', async () => {
  const p = await page({ width: 390, height: 844 }); await p.goto(base); await p.locator('.slot').first().waitFor();
  await p.evaluate(async () => {
    const { board } = await import('/js/board.js'), t = Date.UTC(2027, 0, 4), H = 3600e3, mk = (id, d, a, b) => ({ id, start: t + (d * 24 + a) * H, end: t + (d * 24 + b) * H });
    const slots = [mk('a', 0, 9, 11), mk('b', 0, 10, 12), mk('c', 1, 9, 10), mk('d', 2, 9, 10), mk('e', 3, 9, 10), mk('f', 4, 9, 10)];
    const b = board({ type: 'poll', slots }, { a: 'y', b: 'y', c: 'y', d: 'y', e: 'y' }, { tz: 'UTC', views: true }); document.querySelector('main').replaceChildren(b.el);
  });
  await p.getByRole('button', { name: 'Calendar', exact: true }).click();
  const widths = await p.locator('.wh:not(.hours)').evaluateAll(d => d.map(x => Math.round(x.getBoundingClientRect().width))); assert.equal(new Set(widths).size, 1, widths.join());
  // The first time without an answer is on Friday, so the calendar opens there.
  await p.getByText('Days 3 to 5 of 5').waitFor(); assert.ok(await p.getByRole('button', { name: 'Later days' }).isDisabled());
  await p.getByRole('button', { name: 'Earlier days' }).click(); await p.getByText('Days 1 to 3 of 5').waitFor();
  await p.locator('.week').evaluate(e => e.scrollBy({ left: 110 })); await p.getByText('Days 2 to 4 of 5').waitFor(); // What a swipe does.
  await p.setViewportSize({ width: 1200, height: 900 }); await p.locator('.week-nav').waitFor({ state: 'hidden' });
});
test('email and Microsoft accounts work after the address is confirmed', async () => {
  const auth = 'http://127.0.0.1:9099', headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  // Asks for the confirmation link as the mail script does. "plain" takes the link from the email that Firebase sent.
  const linkCode = async (address, kind, plain) => {
    if (plain) return (await (await fetch(`${auth}/emulator/v1/projects/gatherslot/oobCodes`)).json()).oobCodes.filter(x => x.email === address && x.requestType === kind).at(-1).oobCode;
    const accounts = `${auth}/identitytoolkit.googleapis.com/v1/projects/gatherslot/accounts`, post = async (path, body) => (await fetch(accounts + path, { method: 'POST', headers, body: JSON.stringify(body) })).json();
    const uid = (await post(':lookup', { email: [address] })).users[0].localId, url = `http://127.0.0.1:8080/v1/projects/gatherslot/databases/(default)/documents/queue/verify_${uid}`;
    assert.equal((await fetch(url, { headers })).status, 200); await fetch(url, { method: 'DELETE', headers });
    return new URL((await post(':sendOobCode', { requestType: kind, email: address, returnOobLink: true })).oobLink).searchParams.get('oobCode');
  };
  const openLink = async (address, plain) => {
    const q = await p.context().newPage(); await q.goto(`${base}?emulator=may&mode=verifyEmail&oobCode=${await linkCode(address, 'VERIFY_EMAIL', plain)}&apiKey=x`);
    await q.getByRole('button', { name: 'Confirm my address' }).click(); await q.getByRole('heading', { name: 'My polls' }).waitFor(); assert.doesNotMatch(q.url(), /oobCode/); await q.close();
  };
  const p = await page({ width: 390, height: 844 }); await p.goto(`${base}?emulator=may`); await p.getByRole('link', { name: 'Sign in', exact: true }).click(); await p.getByRole('heading', { name: 'Sign in to manage polls' }).waitFor(); await shot(p, '8-signin');
  await p.getByRole('button', { name: 'Sign in with email' }).click(); await p.getByRole('button', { name: 'Set up an account' }).click();
  await p.getByLabel('Email address').fill('lee@example.com'); await p.getByLabel('Password').fill('some plain words'); await shot(p, '8b-new-account'); await p.getByRole('button', { name: 'Set up account' }).click();
  await p.getByRole('heading', { name: 'Confirm your email address' }).waitFor(); await shot(p, '8c-confirm'); await p.getByRole('button', { name: 'I have opened the link' }).click(); await p.getByText('Not confirmed yet').waitFor();
  await p.getByRole('button', { name: 'Send it again' }).click(); await p.getByText('Sent again, this time by Google Firebase').waitFor(); await openLink('lee@example.com', true); await p.getByRole('button', { name: 'I have opened the link' }).click();
  await p.getByRole('link', { name: 'New poll' }).click(); await p.getByLabel('Title').fill('By email'); await p.getByLabel('Date', { exact: true }).fill('2027-07-05'); await p.getByRole('button', { name: 'Add time' }).click();
  await p.getByRole('button', { name: 'Save and get link' }).click(); await p.getByLabel('Link to share').waitFor();
  // Wrong password, then a new one by email.
  await p.getByRole('button', { name: 'My account', exact: true }).click(); await p.getByRole('button', { name: 'Sign out' }).click(); await p.getByRole('link', { name: 'Sign in to set up a poll' }).click(); await p.getByRole('button', { name: 'Sign in with email' }).click(); await p.getByLabel('Email address').fill('lee@example.com');
  await p.getByLabel('Password').fill('wrong'); await p.getByRole('button', { name: 'Sign in', exact: true }).click(); await p.getByText('do not match an account').waitFor();
  await p.getByRole('button', { name: 'Forgot password' }).click(); await p.getByText('a link arrives within a minute or two').waitFor();
  const { documents: asked = [] } = await (await fetch('http://127.0.0.1:8080/v1/projects/gatherslot/databases/(default)/documents/queue?pageSize=300', { headers })).json(), wanted = asked.find(d => d.name.includes('/reset_'));
  assert.equal(wanted.fields.email.stringValue, 'lee@example.com'); await fetch(`http://127.0.0.1:8080/v1/${wanted.name}`, { method: 'DELETE', headers });
  await p.getByRole('button', { name: 'Forgot password' }).click(); await p.getByText('Sent again, this time by Google Firebase').waitFor(); const reset = `${base}?emulator=may&mode=resetPassword&oobCode=${await linkCode('lee@example.com', 'PASSWORD_RESET', true)}`;
  const q = await p.context().newPage(); await q.setViewportSize({ width: 390, height: 844 }); await q.goto(reset); await q.getByText('lee@example.com').waitFor(); await shot(q, '8d-new-password');
  await q.getByLabel('New password').fill('four other plain words'); await q.getByRole('button', { name: 'Save password' }).click(); await q.getByRole('link', { name: 'By email' }).waitFor(); assert.doesNotMatch(q.url(), /oobCode/);
  await q.goto(reset); await q.getByText('expired or was already used').waitFor(); await q.goto(base + '?emulator=may'); await q.getByRole('button', { name: 'My account', exact: true }).click(); await q.getByRole('button', { name: 'Sign out' }).click(); await q.getByRole('link', { name: 'Sign in to set up a poll' }).waitFor(); await q.close(); await p.reload(); await p.getByRole('button', { name: 'Sign in with email' }).click(); await p.getByLabel('Email address').fill('lee@example.com');
  await p.getByLabel('Password').fill('four other plain words'); await p.getByRole('button', { name: 'Sign in', exact: true }).click(); await p.getByRole('link', { name: 'By email' }).waitFor();
  await p.getByRole('button', { name: 'My account', exact: true }).click(); await p.getByRole('link', { name: 'Profile' }).click(); await p.getByText('Email address and password').waitFor(); await p.getByRole('button', { name: 'Change password' }).click(); await p.getByText('The link arrives within a minute or two').waitFor();
  // A new address counts once its link is opened, and the polls follow it.
  await p.getByRole('button', { name: 'Change', exact: true }).click(); await p.getByLabel('New email address').fill('lee.new@example.com'); await p.getByRole('button', { name: 'Send link' }).click(); await p.getByText('The link was sent to the new address').waitFor();
  { const { oobCodes } = await (await fetch(`${auth}/emulator/v1/projects/gatherslot/oobCodes`)).json(), code = oobCodes.filter(x => x.requestType === 'VERIFY_AND_CHANGE_EMAIL').at(-1).oobCode;
    await p.goto(`${base}?emulator=may&mode=verifyAndChangeEmail&oobCode=${code}`); await p.getByRole('button', { name: 'Use this address' }).click(); await p.getByRole('heading', { name: 'Your email address was changed' }).waitFor(); await shot(p, '8e-new-address'); }
  await p.getByRole('button', { name: 'Sign in with email' }).click(); await p.getByLabel('Email address').fill('lee.new@example.com'); await p.getByLabel('Password').fill('four other plain words'); await p.getByRole('button', { name: 'Sign in', exact: true }).click(); await p.getByRole('link', { name: 'By email' }).click(); await p.getByLabel('Link to share').waitFor();
  { const id = p.url().split('#/m/')[1], s = await (await fetch(`http://127.0.0.1:8080/v1/projects/gatherslot/databases/(default)/documents/polls/${id}/private/settings`, { headers })).json(); assert.equal(s.fields.email.stringValue, 'lee.new@example.com'); }
  await p.getByRole('button', { name: 'My account', exact: true }).click(); await p.getByRole('button', { name: 'Sign out' }).click(); await p.getByRole('link', { name: 'Sign in to set up a poll' }).click(); await p.getByRole('button', { name: 'Sign in with Microsoft' }).click(); await p.getByRole('heading', { name: 'Confirm your email address' }).waitFor();
  await openLink('may@example.com'); await p.getByRole('button', { name: 'I have opened the link' }).click(); await p.getByText('Nothing here yet').waitFor();
  // It stays confirmed the next time.
  await p.getByRole('button', { name: 'My account', exact: true }).click(); await p.getByRole('button', { name: 'Sign out' }).click(); await p.getByRole('link', { name: 'Sign in to set up a poll' }).click(); await p.getByRole('button', { name: 'Sign in with Microsoft' }).click(); await p.getByText('Nothing here yet').waitFor();
  await p.getByRole('button', { name: 'My account', exact: true }).click(); await p.getByRole('button', { name: 'Sign out' }).click(); await p.getByRole('link', { name: 'Sign in to set up a poll' }).waitFor();
  await p.goto(`${base}?emulator=gil#/signin`); await p.getByRole('button', { name: 'Sign in with GitHub' }).click(); await p.getByRole('heading', { name: 'Confirm your email address' }).waitFor();
  await openLink('gil@example.com'); await p.getByRole('button', { name: 'I have opened the link' }).click(); await p.getByText('Nothing here yet').waitFor();
  errors = errors.filter(e => !/400|invalid-credential|wrong-password/.test(e)); await p.close();
});
test('another organiser cannot open the results, and delete removes the poll', async () => {
  const eve = await page(); await eve.goto(`${base}?emulator=eve#/signin`); await eve.getByRole('button', { name: /Sign in with Google/ }).click(); await eve.getByText('Nothing here yet').waitFor();
  await eve.goto(link.replace('emulator=ann', 'emulator=eve').replace('#/p/', '#/m/')); await eve.getByRole('heading', { name: /Poll not found|could not be loaded/ }).waitFor(); await eve.close();
  errors = errors.filter(e => !/permission|403|400|evaluation error/i.test(e));
  await org.getByRole('button', { name: 'My account', exact: true }).click(); await org.getByRole('link', { name: 'My polls' }).first().click(); await org.locator('tbody tr').nth(2).waitFor(); await org.waitForTimeout(500); await shot(org, '7-list');
  await org.getByRole('link', { name: 'Reading group', exact: true }).click(); await org.getByLabel('Link to share').waitFor(); await org.getByRole('button', { name: 'Delete Reading group', exact: true }).click(); await org.getByText('Deleted.').waitFor();
  // The list has the same button, and leaves the other polls alone.
  const rows = org.locator('.list tbody tr'); await rows.first().waitFor(); const before = await rows.count(); await shot(org, '9-list-delete'); await org.setViewportSize({ width: 390, height: 700 }); assert.equal(await org.locator('.polls').evaluate(t => t.getBoundingClientRect().right <= innerWidth && [...t.querySelectorAll('.danger')].every(b => b.getBoundingClientRect().right <= innerWidth)), true); await shot(org, '9b-list-phone'); await org.setViewportSize({ width: 1200, height: 900 }); assert.ok(before > 1);
  await org.waitForFunction(() => [...document.querySelectorAll('.list tbody .num')].every(e => e.textContent !== '…')); // The counts have come in.
  await rows.first().getByRole('button', { name: /^Delete / }).click(); await org.waitForFunction(n => document.querySelectorAll('.list tbody tr').length === n - 1, before);
  const p = await page(); await p.goto(link); await p.getByText('does not lead to a poll').waitFor();
});
test('the home page has an example of each type of poll', async () => {
  const NAMES = ['Group poll', 'Date finder', 'Preference ranking', 'Sign-up sheet', 'Booking page', 'Cascading bookings'];
  for (const [width, height] of [[1200, 900], [390, 800], [320, 700]]) {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: width < 760, timezoneId: 'Europe/London', locale: 'en-GB' }), p = await c.newPage(); p.setDefaultTimeout(10000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.locator('.landing .slot').first().waitFor();
    const phone = width < 760, tab = name => p.locator('.kind', { hasText: name }), at = () => p.getByRole('link', { name: 'Sign in to set up a poll' }).evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY));
    const sizes = () => p.locator('.kind').evaluateAll(l => l.map(b => { const r = b.getBoundingClientRect(); return `${r.width.toFixed(1)} ${r.height.toFixed(1)}`; }));
    const go = async name => { if (phone) await tab(name).tap(); else await tab(name).click(); await check(name); };
    const check = async name => {
      await p.locator('.kind[aria-pressed=true]', { hasText: name }).waitFor(); assert.match(await p.locator('.example .uses').innerText(), /^Suitable for .+ and .+\.$/); assert.equal(await p.locator('.uses').count(), 1); assert.equal(await p.locator('.kind[aria-pressed=true]').count(), 1); assert.equal(await p.getByRole('heading', { level: 1 }).count(), 1);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} at ${width}`);
      // On a phone the whole chosen card comes into view, with a part of another one beside it.
      if (phone) { await p.waitForTimeout(700); assert.ok(await tab(name).evaluate(b => { const r = b.getBoundingClientRect(), all = [...b.parentElement.children].map(x => x.getBoundingClientRect()); return r.left >= 13 && r.right <= innerWidth - 13 && all.some(o => (o.left < 0 && o.right > 0) || (o.left < innerWidth && o.right > innerWidth)); }), `${name} in view at ${width}`);
        assert.ok(await tab(name).evaluate(b => { const r = b.getBoundingClientRect(), o = b.parentElement.getBoundingClientRect(); return r.top - o.top >= 3 && o.bottom - r.bottom >= 3; }), 'room around the card'); }
      assert.ok(await tab(name).evaluate(b => b.scrollWidth <= b.clientWidth && b.querySelector('b').getBoundingClientRect().right <= b.getBoundingClientRect().right - 10), `too wide at ${width}`);
      await shot(p, `h-${width}-${name.replaceAll(' ', '-')}`);
    };
    await check(NAMES[0]); const top = await at(), wide = await sizes(); assert.equal(new Set(wide).size, 1); assert.equal(await p.getByRole('button', { name: 'Sign in with Google' }).count(), 0);
    await p.locator('.example').getByRole('button', { name: 'Grid', exact: true }).click(); assert.equal(await p.locator('.example .cell').count(), 5);
    await go(NAMES[2]); assert.equal(await p.locator('.example .rank-row').count(), 4); assert.deepEqual(await sizes(), wide); if (!phone) assert.equal(await at(), top);
    await go(NAMES[3]); if (!phone) assert.equal(await at(), top);
    assert.deepEqual((await p.locator('.example button.pick').allInnerTexts()).map(t => t.trim().replace(/\s+/g, ' ')), ['Selected 4 of 8 left', 'Join waiting list 2 waiting', '2 of 10 left', 'Selected 10 of 40 left']); await p.locator('.example button.pick').nth(2).click(); assert.match(await p.locator('.example button.pick').nth(2).innerText(), /1 of 10 left/);
    await go(NAMES[4]); assert.equal(await p.locator('.example .ev').count(), 12); assert.equal(await p.locator('.example .ev[data-a=full]').count(), 4); assert.equal(await p.locator('.example .ev[data-a=mine]').count(), 1);
    await p.locator('.example .ev:not([data-a=full]):not([data-a=mine])').nth(1).click(); await p.locator('.example button.pick').click(); assert.match(await p.locator('.example button.pick').innerText(), /Selected/); assert.equal(await p.locator('.example .ev[data-a=mine]').count(), 1);
    if (phone) {
      // Swiping to a card does the same as pressing it.
      const cdp = await c.newCDPSession(p), swipe = async (place, dx, held) => { await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(250); const b = await p.locator(place).boundingBox(), y = b.y + b.height / 2; let x = b.x + b.width / 2 - dx / 2; const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points }); await touch('touchStart', [{ x, y }]); for (let i = 0; i < 8; i++) { x += dx / 8; await touch('touchMove', [{ x, y }]); await p.waitForTimeout(16); } if (held) await held(); await touch('touchEnd', []); };
      await swipe('.kinds', 150); await check(NAMES[3]); await swipe('.kinds', 230, async () => {
        // The card changes while the finger is still on the screen.
        await p.waitForTimeout(50); assert.equal(await p.locator('.kind[aria-pressed=true] b').innerText(), NAMES[2]); assert.equal(await p.locator('.example .rank-row').count(), 4);
      }); await check(NAMES[2]); await swipe('.kinds', -150); await check(NAMES[3]); await swipe('.kinds', -150); await check(NAMES[4]);
      await p.setViewportSize({ width: 1000, height: 800 }); await tab(NAMES[3]).click(); await p.setViewportSize({ width, height }); await check(NAMES[3]);
    } else await go(NAMES[3]);
    assert.match(await p.locator('.example button.pick').nth(2).innerText(), /Selected/);
    await p.getByRole('link', { name: 'Sign in to set up a poll' }).click(); await p.getByRole('button', { name: 'Sign in with Google' }).waitFor(); assert.equal(await p.locator('.landing').count(), 0); await shot(p, `h-${width}-sign-in`);
    // The sign-in options are in the middle of the page at every width.
    const mid = await p.locator('.signin').boundingBox(); assert.ok(Math.abs(mid.x + mid.width / 2 - width / 2) <= 1, `sign-in centred at ${width}`); await p.getByRole('button', { name: 'Sign in with email' }).click(); await p.getByLabel('Email address').waitFor(); await shot(p, `h-${width}-sign-in-email`); await p.getByRole('link', { name: 'GatherSlot' }).click(); await p.locator('.landing').waitFor(); await c.close();
  }
});
test('no unexpected errors in the browser console', () => assert.deepEqual(errors, []));
test('the logo animation shows only when loading takes a moment, and stands still if motion is unwanted', async () => {
  const p = await page({ width: 390, height: 800 }); let release; const held = new Promise(r => { release = r; });
  await p.route('**/vendor/firebase.js', async r => { await held; await r.continue(); });
  await p.goto(base, { waitUntil: 'commit' }); const box = p.locator('.loader'), seen = () => box.evaluate(e => +getComputedStyle(e).opacity);
  await box.waitFor({ state: 'attached' }); assert.ok(await box.evaluate(e => { const a = e.getAnimations()[0]; a.pause(); a.currentTime = 300; const early = getComputedStyle(e).opacity === '0'; a.play(); return early; }));
  await p.waitForTimeout(700); assert.equal(await seen(), 1); const line = () => p.locator('header').evaluate(e => getComputedStyle(e).borderBottomColor); assert.equal(await line(), 'rgba(0, 0, 0, 0)');
  const r = await box.locator('svg').boundingBox(); assert.ok(Math.abs(r.x + r.width / 2 - 195) <= 1);
  await p.emulateMedia({ reducedMotion: 'reduce' }); assert.equal(await box.locator('.swirl').evaluate(e => getComputedStyle(e).animationName), 'none');
  release(); await p.locator('.landing').waitFor(); assert.equal(await box.count(), 0); assert.equal(await line(), 'rgb(28, 36, 48)'); await p.context().close();
});
test('the first visit is light on every device, the choice is remembered, and the header holds every set of answer colours', async () => {
  const p = await page({ width: 390, height: 800 }), look = () => p.evaluate(() => ({ ...document.documentElement.dataset, page: getComputedStyle(document.body).backgroundColor }));
  const yes = () => p.locator('.slot[data-a=y] .on').first().evaluate(e => getComputedStyle(e).backgroundColor), dark = p.getByRole('switch', { name: 'Dark mode' }), button = p.getByRole('button', { name: 'Display settings' }), panel = p.locator('.display-panel'), set = name => panel.getByRole('button', { name, exact: true });
  const NAMES = ['Standard', 'Red-green (deuteranopia)', 'Red-green (protanopia)', 'Blue-yellow (tritanopia)', 'No colour (achromatopsia)'], chosen = () => panel.locator('[aria-pressed=true]').allInnerTexts();
  await p.emulateMedia({ colorScheme: 'dark' }); await p.goto(base); await p.locator('.landing .slot').first().waitFor(); assert.equal(await panel.isVisible(), false); await button.click(); await dark.waitFor(); assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await look(), { theme: 'light', answers: 'standard', page: 'rgb(255, 255, 255)' }); assert.equal(await dark.getAttribute('aria-checked'), 'false');
  await dark.click(); await p.emulateMedia({ colorScheme: 'light' }); await p.reload(); assert.deepEqual(await look(), { theme: 'dark', answers: 'standard', page: 'rgb(24, 25, 27)' });
  await button.click(); await dark.click(); await p.emulateMedia({ colorScheme: 'dark' }); await p.reload(); assert.equal((await look()).theme, 'light'); await p.locator('.landing .slot').first().waitFor(); await button.click();
  // Backgrounds fade, words change once and all together: never a colour in between.
  const seenColours = await p.evaluate(() => { const at = ['h1', '.slot .pick:not(.on)', '.links a', 'body'], seen = at.map(() => new Set());
    document.querySelector('.theme').click(); const t = performance.now();
    return new Promise(done => { const f = () => { at.forEach((s, i) => seen[i].add(getComputedStyle(document.querySelector(s))[s === 'body' ? 'backgroundColor' : 'color'])); performance.now() - t < 500 ? requestAnimationFrame(f) : done(seen.map(x => x.size)); }; f(); }); });
  assert.ok(seenColours.slice(0, 3).every(n => n === 2), String(seenColours)); assert.ok(seenColours[3] > 2, String(seenColours)); await dark.click(); await p.waitForTimeout(500);
  await dark.click(); await p.waitForTimeout(400); assert.equal((await look()).theme, 'dark'); assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand')), 'rgb(159, 176, 230)');
  await dark.click(); await p.waitForTimeout(500); assert.equal((await look()).page, 'rgb(255, 255, 255)');
  // One press chooses a set, and the panel stays open to compare. The answers and the sliders on the button follow at once.
  const fill = (l, what = 'backgroundColor') => l.evaluate((e, w) => getComputedStyle(e)[w], what), seen = [];
  for (const mode of ['light', 'dark']) {
    if (mode === 'dark') await dark.click(); await p.waitForTimeout(400);
    for (const [i, name] of NAMES.entries()) {
      await set(name).click(); assert.deepEqual(await chosen(), [name]); seen.push(await yes());
      for (const [k, a] of ['y', 'm', 'n'].entries()) { const answer = await fill(p.locator(`.slot[data-a=${a}] .time`).first()); assert.equal(await fill(panel.locator('.trio').nth(i).locator('i').nth(k)), answer, `${mode} ${name}`); assert.equal(await fill(button.locator('circle').nth(k), 'fill'), answer); }
      // The other rows keep their own colours, so that the sets can be compared.
      const rows = await panel.locator('.trio').evaluateAll(l => l.map(t => [...t.children].map(e => getComputedStyle(e).backgroundColor).join())); assert.equal(new Set(rows).size, 5); assert.deepEqual(rows, seen[`${mode}Rows`] ??= rows);
    }
    await p.mouse.move(0, 0); await shot(p, `9-display-${mode}`);
  }
  assert.equal(new Set(seen).size, 10);
  // It closes with Escape, with a press elsewhere, when the keyboard moves on and on another page.
  await p.keyboard.press('Escape'); assert.equal(await panel.isVisible(), false); assert.ok(await button.evaluate(e => e === document.activeElement));
  await button.click(); await p.locator('.landing h1').click({ position: { x: 5, y: 5 } }); assert.equal(await panel.isVisible(), false);
  await button.click(); await dark.focus(); assert.ok(await panel.isVisible()); await p.keyboard.press('Tab'); assert.equal(await panel.isVisible(), false);
  await button.click(); await p.evaluate(() => { location.hash = '#/privacy'; }); await panel.waitFor({ state: 'hidden' }); await p.evaluate(() => { location.hash = '#/'; }); await p.locator('.landing .slot').first().waitFor();
  // The button and the panel fit on every width.
  for (const w of [320, 1200, 390]) { await p.setViewportSize({ width: w, height: 800 }); await button.click(); for (const l of [button, panel]) { const b = await l.boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= w, `${w}`); } if (w !== 390) await shot(p, `9-display-${w}`); await button.click(); assert.equal(await panel.isVisible(), false); }
  await button.click(); await set(NAMES[1]).click();
  // Quick presses do not zoom in on a phone.
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('button')].filter(e => getComputedStyle(e).touchAction !== 'manipulation').map(e => e.className)), []);
  // Both are remembered, against the setting of the device.
  await p.reload(); await p.locator('.landing .slot').first().waitFor(); const l = await look(); assert.equal(l.theme, 'dark'); assert.equal(l.answers, 'deutan'); await button.click(); assert.deepEqual(await chosen(), [NAMES[1]]); await button.click();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.mouse.move(0, 0); await shot(p, '9-dark-phone'); await p.context().close();
});

test('grid for times that come back', async () => {
  const o = await page(); await o.goto(`${base}?emulator=gia#/signin`); await o.getByRole('button', { name: /Sign in with Google/ }).click(); await o.getByRole('link', { name: 'New poll' }).click(); await o.getByLabel('Title').fill('Weekly slot');
  const add = async (d, a, b) => { await o.getByLabel('Date', { exact: true }).fill(`2027-07-${d}`); await o.getByLabel('Start', { exact: true }).fill(a); await o.getByLabel('End', { exact: true }).fill(b); await o.getByRole('button', { name: 'Add time' }).click(); };
  for (const d of ['05', '06', '07', '08', '09', '10', '11']) for (const [a, b] of [['09:00', '10:00'], ['14:00', '15:30']]) if (d !== '07' || a === '09:00') await add(d, a, b);
  await o.getByRole('button', { name: 'Save and get link' }).click(); const url = await o.getByLabel('Link to share').inputValue();
  // Seven days have to fit on the smallest phone.
  const p = await page({ width: 320, height: 700 }); await p.goto(url); await p.getByRole('button', { name: 'Grid', exact: true }).click();
  // The three views stay on one line, also on the narrowest phones and with larger text.
  for (const [width, size] of [[280, ''], [320, ''], [320, '20px'], [390, '20px']]) {
    await p.setViewportSize({ width, height: 700 });
    assert.deepEqual(await p.locator('.views button').evaluateAll((l, size) => { l.forEach(b => { b.style.fontSize = size; }); return l.map(b => { const r = document.createRange(); r.selectNodeContents(b); return [r.getClientRects().length, b.offsetTop === l[0].offsetTop, b.scrollWidth <= b.clientWidth].join(); }); }, size), Array(3).fill('1,true,true'), `${width} ${size}`);
  }
  await p.locator('.views button').evaluateAll(l => l.forEach(b => { b.style.fontSize = ''; })); await p.setViewportSize({ width: 320, height: 700 });
  const cell = i => p.locator('.cell').nth(i), given = async () => (await p.locator('.cell').evaluateAll(l => l.map(e => e.dataset.a || '-'))).join('');
  assert.equal(await p.locator('.cell').count(), 13); assert.equal(await p.locator('.gap').count(), 1); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const [i, n] of [[0, 1], [1, 2], [2, 3], [3, 4]]) for (let k = 0; k < n; k++) await cell(i).click(); assert.equal(await given(), 'ymn----------');
  assert.match(await cell(1).getAttribute('aria-label'), /^Tuesday,? 6 July 2027, 09:00 to 10:00: If need be$/); await p.getByRole('button', { name: /^Yes to all of Sun/ }).click(); assert.equal(await given(), 'ymn---y-----y');
  assert.equal(new Set(await p.locator('.cell').evaluateAll(l => l.map(e => `${Math.round(e.offsetWidth)}x${e.offsetHeight}`))).size, 1); await shot(p, '10-grid-phone');
  // The other views have the same answers, and the zone switch keeps the grid.
  await p.getByRole('button', { name: 'List', exact: true }).click(); assert.equal(await p.locator('.slot[data-a=y]').count(), 3); await mark(p, 'No', 1); await p.getByRole('button', { name: 'Grid', exact: true }).click(); assert.equal(await given(), 'ymn---yn----y');
  await p.locator('.rest').click(); assert.equal(await given(), 'ymnnnnynnnnny'); await send(p, 'Gus'); await p.goto(base); await p.goto(url); await p.getByRole('button', { name: 'Grid', exact: true }).click(); assert.equal(await given(), 'ymnnnnynnnnny');
  // A time added later is marked as new, also here.
  await o.getByRole('link', { name: 'Edit times and details' }).click(); await add('07', '14:00', '15:30'); await o.getByRole('button', { name: 'Save changes' }).click(); await o.getByLabel('Link to share').waitFor();
  const w = await page({ width: 1100, height: 900 }, 'Europe/Amsterdam'); await w.goto(url); await w.getByRole('button', { name: 'Grid', exact: true }).click(); await w.getByRole('button', { name: /Convert to my time/ }).click(); assert.match(await w.locator('.row-head').first().innerText(), /10:00\s+to 11:00/); assert.equal(await w.locator('.cell').count(), 14); await w.locator('.cell').nth(1).dblclick(); await shot(w, '10-grid-wide');
  await p.goto(base); await p.goto(url); await p.getByRole('button', { name: 'Grid', exact: true }).click(); assert.equal(await p.locator('.cell .new').count(), 1); await shot(p, '10-grid-new');
});
test('a phone gets a square picture for its home screen', async () => {
  const p = await page(); await p.goto(base);
  for (const [rel, size] of [['apple-touch-icon', 180], ['icon', 192]]) {
    const src = await p.locator(`link[rel="${rel}"][href$=".png"]`).evaluate(e => e.href);
    assert.deepEqual(await p.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, src), [size, size]);
  }
  await p.context().close();
});
