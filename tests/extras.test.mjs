// Waiting lists and proposed alternatives in Chromium, with the colours of every set checked for contrast.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim() + '/playwright')); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const who = process.env.WHO ?? 'tess'; let server, browser, base, org; const errors = [], poor = new Set();
const page = async context => {
  const c = context ?? await browser.newContext({ timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true, viewport: { width: 390, height: 800 } }), p = await c.newPage(); p.setDefaultTimeout(9000);
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); p.on('dialog', d => d.accept()); return p;
};
const press = (p, name, o = {}) => p.getByRole('button', { name, ...o }).click(), see = (p, text) => p.locator('main, #toast, dialog').getByText(text).first().waitFor();
/** Everything that is too faint against what is behind it, at 4.5 to 1, or 3 to 1 for large text. */
const faint = p => p.evaluate(() => {
  const rgb = c => { const m = c.match(/[\d.]+/g).map(Number), k = c.startsWith('color(') ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] ?? 1]; }, lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const out = [];
  for (const e of document.querySelectorAll('main *, dialog *')) {
    const text = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()), mark = e.matches('.icon'); if (!text && !mark || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest(':disabled, .off, svg, option')) continue;
    let under = [255, 255, 255], found = false; for (let x = e; x && !found; x = x.parentElement) { const b = rgb(getComputedStyle(x).backgroundColor); if (b[3] > .9) { under = b; found = true; } }
    const s = getComputedStyle(e), a = lum(rgb(s.color)), b = lum(under), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05), size = parseFloat(s.fontSize), large = mark || size >= 24 || (size >= 18.66 && +s.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5)) out.push(`${e.tagName}.${e.className} "${e.textContent.trim().slice(0, 24)}" ${ratio.toFixed(2)}`);
  }
  return out;
});
/** Looks at one page on a computer, a phone and a small phone, in light and dark, and in all colour sets. */
async function check(p, name) {
  for (const [w, height] of [[1200, 900], [390, 800], [320, 700]]) {
    await p.setViewportSize({ width: w, height }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is wider than ${w}`);
    if (shots) await p.screenshot({ path: `${shots}/t-${name}-${w}.png`, fullPage: true });
  }
  await p.setViewportSize({ width: 390, height: 800 });
  await p.addStyleTag({ content: '* { transition: none !important; animation: none !important; }' });
  const was = await p.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.answers]);
  for (const theme of ['light', 'dark']) for (const set of ['standard', ...await p.evaluate(() => [...new Set([...document.styleSheets].flatMap(s => [...s.cssRules]).flatMap(r => [...(r.selectorText ?? '').matchAll(/data-answers=["']?([\w-]+)/g)].map(m => m[1])))])]) {
    await p.evaluate(([t, a]) => { document.documentElement.dataset.theme = t; document.documentElement.dataset.answers = a; dispatchEvent(new Event('themechange')); }, [theme, set]);
    for (const x of await faint(p)) poor.add(`${name}, ${theme}, ${set}: ${x}`);
    if (shots && theme === 'dark' && set === 'standard') await p.screenshot({ path: `${shots}/t-${name}-dark.png`, fullPage: true });
  }
  await p.evaluate(([t, a]) => { document.documentElement.dataset.theme = t; document.documentElement.dataset.answers = a; dispatchEvent(new Event('themechange')); }, was);
}
const start = async (title, type) => { await org.goto(`${base}?emulator=${who}#/new`); await org.reload(); await org.getByRole('radio', { name: type }).check(); await org.getByLabel('Title').fill(title); };
const times = async list => { for (const [d, a, b] of list) { await org.getByLabel('Date', { exact: true }).fill(`2027-07-${d}`); await org.getByLabel('Start', { exact: true }).fill(a); await org.getByLabel('End', { exact: true }).fill(b); await press(org, 'Add time'); } };
const save = async () => { await press(org, 'Save and get link'); return org.getByLabel('Link to share').inputValue(); };
const row = (p, i) => p.locator('.slot.two').nth(i).locator('button');

before(async () => {
  server = createServer((q, r) => { try { const d = readFileSync('.' + q.url.split('?')[0].replace(/\/$/, '/index.html')); r.writeHead(200, { 'content-type': types[extname(q.url.split('?')[0]) || '.html'] ?? 'text/plain' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch();
  org = await page(); await org.goto(`${base}?emulator=${who}#/signin`); await org.getByRole('button', { name: /Sign in with Google/ }).click(); await org.getByRole('link', { name: 'New poll' }).waitFor();
});
after(async () => { await browser?.close(); server?.close(); });

const answer = async (p, name) => { await p.getByLabel('Your name').fill(name); await press(p, 'Review response'); await press(p, 'Submit response'); };
const signup = async (title, mode) => { await start(title, /^Sign-up sheet/); await times([['09', '18:00', '19:00'], ['16', '18:00', '19:00']]); await org.getByLabel(/^Places for/).first().fill('1'); await org.locator('[name=waitlist]').selectOption(mode); return save(); };

test('waiting list: the first person in line gets a space, and newcomers do not', async () => {
  const url = await signup('Choir', 'first'), [a, b, c, d] = [await page(), await page(), await page(), await page()], first = p => p.locator('.slot').first(), join = p => p.getByRole('button', { name: /Join the waiting list/ });
  await a.goto(url); await first(a).locator('button').click(); await answer(a, 'Ann'); await see(a, 'Add to calendar');
  await b.goto(url); await see(b, 'Join waiting list'); await check(b, 'wait-full'); await join(b).click(); await see(b, '1st in line'); await answer(b, 'Ben'); await see(b, 'You are on the waiting list'); await check(b, 'wait-sent');
  await c.goto(url); await join(c).click(); await see(c, '2nd in line'); await check(c, 'wait-second'); await answer(c, 'Cleo'); await see(c, 'You are on the waiting list');
  await d.goto(url); assert.match(await join(d).getAttribute('aria-label'), /2 waiting/);
  await org.reload(); await see(org, '1 of 1 taken, 2 waiting'); await see(org, 'Waiting, 2nd'); await check(org, 'wait-manage');
  // Ann gives up the space. It goes to Ben at once, and the page that is still open for a newcomer never offers it.
  await a.goto(url); await a.reload(); await first(a).locator('button').click(); await a.locator('.slot').nth(1).locator('button').click(); await press(a, 'Review response'); await press(a, 'Submit response'); await see(a, 'Response updated');
  await b.goto(url); await b.reload(); await see(b, 'A space opened for you'); await check(b, 'wait-opened'); assert.match(await join(d).getAttribute('aria-label'), /1 waiting/);
  await c.goto(url); await c.reload(); await see(c, '1st in line');
  await org.reload(); await see(org, '1 of 1 taken, 1 waiting');
  // Removing a respondent also frees a space for the next person.
  await press(org, 'Remove Ben'); await org.getByRole('button', { name: 'Remove Ben' }).waitFor({ state: 'detached' }); await org.getByText('1 of 1 taken', { exact: true }).waitFor(); await c.reload(); await see(c, 'A space opened for you');
});
test('waiting list: the organiser chooses', async () => {
  const url = await signup('Workshop', 'choose'), [a, b, c] = [await page(), await page(), await page()], first = p => p.locator('.slot').first();
  await a.goto(url); await first(a).locator('button').click(); await answer(a, 'Ann'); await see(a, 'Add to calendar');
  for (const [p, n] of [[b, 'Ben'], [c, 'Cleo']]) { await p.goto(url); await p.getByRole('button', { name: /Join the waiting list/ }).click(); await answer(p, n); await see(p, 'The organiser chooses who gets a free space.'); }
  await org.reload(); await see(org, 'Waiting, 2nd'); assert.equal(await org.getByRole('button', { name: /^Give / }).count(), 0);
  await press(org, 'Remove Ann'); await org.getByRole('button', { name: /^Give Cleo/ }).waitFor(); await check(org, 'wait-choose'); await press(org, /^Give Cleo/); await see(org, 'Cleo has the space now.');
  await c.reload(); await see(c, 'A space opened for you'); await b.reload(); await see(b, '1st in line');
});
test('an invited person stops the emails about a poll, and the organiser sees it', async () => {
  await start('Choir trip', /^Group poll/); await times([['09', '18:00', '19:00']]); await org.getByLabel('Email address 1', { exact: true }).fill('guest@example.com'); const url = await save(), id = url.split('#/p/')[1], p = await page(); await org.reload(); await see(org, 'guest@example.com');
  await org.context().grantPermissions(['clipboard-read', 'clipboard-write']); await press(org, 'Copy personal link'); const token = (await org.evaluate(() => navigator.clipboard.readText())).split('/').at(-1);
  await p.goto(`${base}?emulator=${who}#/stop/${id}/${token}`); await see(p, 'Choir trip'); await check(p, 'stop'); await press(p, 'Stop emails'); await p.getByRole('heading', { name: 'Emails stopped' }).waitFor(); await check(p, 'stopped');
  await org.reload(); await see(org, 'Stopped emails'); assert.equal(await org.getByRole('button', { name: 'Remind those waiting' }).isDisabled(), true); await check(org, 'stop-manage');
  await press(p, 'Receive emails again'); await p.getByRole('button', { name: 'Stop emails' }).waitFor(); await org.reload(); await see(org, 'guest@example.com'); assert.equal(await org.getByText('Stopped emails').count(), 0);
  await p.goto(`${base}?emulator=${who}#/stop/${id}/!`); await see(p, 'part of the link is missing'); await p.context().close();
});
const takeBack = async p => { await press(p, 'Delete my response'); await press(p, 'Delete response'); await see(p, 'Your response was deleted.'); };
test('respondents delete their own response, and a space goes to the next person waiting', async () => {
  const url = await signup('Rehearsal', 'first'), a = await page(), b = await page();
  await a.goto(url); assert.equal(await a.getByRole('button', { name: 'Delete my response' }).count(), 0); await a.locator('.slot').first().locator('button').click(); await answer(a, 'Ann'); await see(a, 'Add to calendar');
  await b.goto(url); await b.getByRole('button', { name: /Join the waiting list/ }).click(); await answer(b, 'Ben'); await see(b, 'You are on the waiting list');
  await a.goto(url); await a.reload(); await press(a, 'Delete my response'); await check(a, 'withdraw'); await press(a, 'Keep my response'); await takeBack(a); await a.getByLabel('Your name').waitFor(); assert.equal(await a.getByLabel('Your name').inputValue(), '');
  await b.reload(); await see(b, 'A space opened for you'); await org.reload(); await org.getByText('Ben').first().waitFor(); assert.equal(await org.getByText('Ann', { exact: true }).count(), 0);
  await start('Trip', /^Date finder/); await org.getByLabel('First date').fill('2027-07-01'); await org.getByLabel('Last date').fill('2027-07-31'); await org.getByLabel('What respondents see of others').selectOption('count'); const dates = await save(); await a.goto(dates); await a.getByRole('button', { name: /^\w+ 9 July:/ }).click(); await a.getByLabel('Your name').fill('Ann'); await press(a, 'Submit response'); await see(a, 'Response submitted'); await takeBack(a); assert.equal(await a.getByLabel('Your name').inputValue(), '');
  await a.context().close(); await b.context().close();
});
test('a booking page has the same waiting list', async () => {
  await start('Consultation', /^Booking page/); await times([['09', '10:00', '11:00']]); await org.locator('[name=waitlist]').selectOption('first'); const url = await save(), a = await page(), b = await page();
  await a.goto(url); await a.locator('.slot button').first().click(); await answer(a, 'Ann'); await see(a, 'Add to calendar');
  await a.locator('.add-cal summary').first().click(); assert.equal(await a.locator('.cal-menu img').evaluateAll(l => l.filter(i => i.complete && i.naturalWidth).length), 5); await check(a, 'calendar-menu');
  await b.goto(url); await press(b, 'Calendar'); await b.locator('button.ev').first().click(); await see(b, 'Press it again to join the waiting list.'); assert.equal(await b.locator('dialog').count(), 0); await b.locator('button.ev').first().click(); await see(b, 'No people are on the waiting list.'); await press(b, 'Cancel'); assert.equal(await b.locator('.chosen .slot').count(), 0); await b.locator('button.ev').first().click(); await check(b, 'wait-ask'); await press(b, 'Join waiting list'); await check(b, 'wait-calendar'); await answer(b, 'Ben'); await see(b, 'You are on the waiting list');
});
test('home page: sign-up sheet and booking page differ, and both show the waiting list', async () => {
  const p = await page(); await p.goto(base); await p.locator('.kind').first().waitFor(); const card = n => p.getByRole('button', { name: new RegExp(`^${n}`) }).click();
  await card('Sign-up sheet'); await see(p, 'Many people can join the same session.'); assert.equal(await p.locator('.example .slot[data-a=mine]').count(), 2);
  await p.getByRole('button', { name: /Join the waiting list/ }).first().click(); await see(p, '3rd in line'); await check(p, 'home-signup');
  await card('Booking page'); await see(p, 'Each time is for one person only.'); assert.equal(await p.locator('.example .week-grid').count(), 1); assert.equal(await p.locator('.example .slot[data-a=mine]').count(), 1); await p.locator('.example button.ev[data-a=full]').first().click(); await p.locator('.example button.ev[data-a=full]').first().click(); await see(p, 'is cleared.'); await check(p, 'wait-replace'); await press(p, 'Join waiting list');
  await see(p, '3rd in line'); await check(p, 'home-booking');
  await card('Preference ranking'); assert.equal(await p.locator('.example ol').count(), 0); assert.equal(await p.locator('.example .how p').count(), 2); await check(p, 'home-rank');
  await start('No limit', /^Sign-up sheet/); await times([['09', '18:00', '19:00']]); await org.locator('[name=waitlist]').selectOption('first'); await press(org, 'Save and get link'); await see(org, 'A waiting list needs a limit.'); await check(org, 'waitlist-editor');
});
test('proposals: every kind, answered by others, added by the organiser', async () => {
  await start('Team dinner', /^Group poll/); await times([['09', '19:00', '21:00'], ['10', '19:00', '21:00']]); await org.getByLabel('Allow respondents to propose alternatives').selectOption('yes'); await check(org, 'propose-editor');
  const url = await save(), a = await page(), b = await page(); await a.goto(url); await press(a, 'Yes to all').catch(() => {}); for (let i = 0; i < 2; i++) await a.locator('.slot').nth(i).locator('button').first().click();
  const open = () => press(a, 'Propose an alternative'), kind = n => a.getByRole('group', { name: 'Kind of time' }).getByRole('button', { name: n }).click();
  await open(); await a.getByLabel('Date', { exact: true }).fill('2027-07-09'); await a.getByLabel('Start', { exact: true }).fill('19:00'); await a.getByLabel('End', { exact: true }).fill('21:00'); await press(a, 'Add proposal'); await see(a, 'This time is already in the poll.');
  await a.getByLabel('Start', { exact: true }).fill('20:00'); await a.getByLabel('End', { exact: true }).fill('22:00'); await a.getByLabel('Comment on this proposal (optional)').fill('After work'); await check(a, 'propose-form'); await press(a, 'Add proposal'); await see(a, 'Proposed by you, not submitted yet');
  await open(); await kind('Days'); await a.getByLabel('First day').fill('2027-07-16'); await a.getByLabel('Last day').fill('2027-07-18'); await press(a, 'Add proposal'); await see(a, 'Fri 16 Jul to Sun 18 Jul');
  await open(); await kind('Weekly'); await a.locator('.propose-form select').selectOption({ label: 'Tuesday' }); await press(a, 'Add proposal'); await see(a, 'Every Tuesday');
  await open(); await kind('Custom'); await a.getByRole('button', { name: /^\w+ 20 July/ }).click(); await a.getByRole('button', { name: /^\w+ 22 July/ }).click(); await check(a, 'propose-custom'); await press(a, 'Add 2 proposals'); assert.equal(await a.locator('.by').count(), 5);
  await a.getByRole('button', { name: /^Remove the proposal/ }).last().click(); assert.equal(await a.locator('.by').count(), 4); await check(a, 'propose-board'); await answer(a, 'Ann'); await a.getByText(/^Your (response|answer)/).first().waitFor().catch(() => {});
  await b.goto(url); await see(b, 'Proposed by Ann'); await see(b, 'After work'); assert.equal(await b.getByRole('button', { name: /^Remove the proposal/ }).count(), 0);
  for (let i = 0; i < await b.locator('.slot').count(); i++) await b.locator('.slot').nth(i).locator('button').nth(i ? 1 : 0).click(); await answer(b, 'Ben');
  await org.reload(); await see(org, 'Proposed alternatives'); await see(org, 'Proposed by Ann. 1 yes, 1 if need be, 0 no.'); await check(org, 'propose-manage');
  await org.getByRole('button', { name: /^Remove Every Tuesday/ }).click(); await org.getByText('Every Tuesday').first().waitFor({ state: 'detached' });
  await org.getByRole('button', { name: /^Add Fri.*16 Jul/ }).click(); await see(org, 'Added to the poll.'); await org.waitForFunction(() => document.querySelectorAll('.proposed li').length === 2); assert.equal(await org.locator('.proposed li').count(), 2);
  await b.reload(); await b.getByText('Fri 16 Jul to Sun 18 Jul').first().waitFor(); assert.equal(await b.locator('.by').count(), 2);
});
test('the page about privacy and use says who sees what, and links to a place to report problems', async () => {
  const p = await page(); await p.goto(base); await p.locator('footer').getByRole('link', { name: 'Privacy and use' }).click(); await p.getByRole('heading', { name: 'Privacy and use', level: 1 }).waitFor(); await p.getByRole('heading', { name: 'Future changes' }).waitFor(); await check(p, 'privacy');
  assert.deepEqual(await p.locator('main h2').allInnerTexts(), ['Use of AI', 'Who can see what', 'The site owner', 'Respondents', 'Organisers without an account', 'Organisers with an account', 'Who may use the site', 'What to expect', 'Storage and deletion', 'Other services', 'Future changes', 'Questions and problems']);
  assert.equal(await p.getByRole('link', { name: 'gatherslot@gmail.com' }).getAttribute('href'), 'mailto:gatherslot@gmail.com');
  assert.equal(await p.getByRole('link', { name: 'GatherSlot page on GitHub' }).getAttribute('href'), 'https://github.com/gatherslot/gatherslot.github.io/issues'); await p.context().close();
});
test('the editor explains Zapier and links to its instructions without closing the poll', async () => {
  await start('Webhook', 'Group poll'); await org.getByText('Logo, colour and Zapier').click();
  const link = org.getByRole('link', { name: 'How to set up a webhook on the Zapier website' }); await link.waitFor(); await check(org, 'zapier');
  assert.deepEqual([await link.getAttribute('href'), await link.getAttribute('target')], ['https://help.zapier.com/hc/en-us/articles/8496288690317', '_blank']);
});
test('the colour and the logo of the organiser show for respondents, also in dark mode', async () => {
  await start('Autumn doubles', 'Group poll'); await times([['09', '18:00', '19:00']]); await org.getByText('Logo, colour and Zapier').click();
  const png = await org.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 200; c.getContext('2d').fillRect(0, 0, 600, 200); return c.toDataURL('image/png').split(',')[1]; });
  await org.locator('input[type=file][accept*="image/png"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await org.getByAltText('Current logo').waitFor();
  const block = org.getByRole('button', { name: 'Colour', exact: true }), hex = org.getByLabel('Hex code'), rgb = () => Promise.all(['Red', 'Green', 'Blue'].map(n => org.getByLabel(n, { exact: true }).inputValue())); await block.click();
  await hex.fill('ABC'); await hex.blur(); assert.equal(await hex.inputValue(), 'aabbcc'); assert.deepEqual(await rgb(), ['170', '187', '204']);
  await org.getByLabel('Red', { exact: true }).fill('300'); await org.getByLabel('Blue', { exact: true }).focus(); assert.equal(await hex.inputValue(), 'ffbbcc'); assert.equal((await rgb())[0], '255');
  await org.getByLabel('Hue').fill('120'); await org.locator('.shade').click({ position: { x: 243, y: 2 } }); assert.match(await hex.inputValue(), /^0[0-9a-f]f[a-f]0[0-9a-f]$/);
  await hex.fill('1F6B'); await press(org, 'Save and get link'); await see(org, 'does not have a valid hex code'); await see(org, 'Use 3 or 6 characters'); await check(org, 'colour-error');
  await hex.fill(''); await hex.pressSequentially('#1F6'); assert.equal(await hex.inputValue(), '1F6'); await hex.selectText(); await org.evaluate(() => document.execCommand('insertText', false, ' #1F6B4A ')); assert.equal(await hex.inputValue(), '1F6B4A'); assert.deepEqual(await rgb(), ['31', '107', '74']); await hex.blur(); assert.deepEqual(await block.locator('i').evaluate(e => [getComputedStyle(e).backgroundColor, e.offsetWidth > 50]), ['rgb(31, 107, 74)', true]); await check(org, 'colour'); await hex.press('Enter'); assert.equal(await hex.isVisible(), false); const url = await save(), p = await page(); await p.goto(url); await p.locator('header img.logo').waitFor(); await check(p, 'branded');
  const colour = () => p.getByRole('button', { name: 'Yes to all' }).first().evaluate(e => getComputedStyle(e).color); assert.equal(await colour(), 'rgb(31, 107, 74)');
  await press(p, 'Display settings'); await p.getByRole('switch', { name: 'Dark mode' }).click(); await p.waitForTimeout(600); assert.equal(await colour(), 'rgb(109, 159, 139)');
  await check(p, 'powered'); assert.equal(await p.getByRole('link', { name: 'Powered by GatherSlot' }).getAttribute('href'), '#/'); await p.goto(`${base}?emulator=${who}#/`); await p.locator('.kind').first().waitFor(); assert.equal(await p.locator('.powered').count(), 0);
  await p.context().close();
});
test('the organiser previews the page of every type before saving, in light and dark', async () => {
  await start('Autumn doubles', 'Group poll'); await times([['09', '18:00', '19:00'], ['11', '10:00', '11:00']]); await org.getByText('Logo, colour and Zapier').click();
  await org.getByRole('button', { name: 'Colour', exact: true }).click(); await org.getByLabel('Hex code').fill('1f6b4a'); await press(org, 'Preview page');
  const d = org.getByRole('dialog', { name: 'Preview of the page' }), theme = () => org.evaluate(() => document.documentElement.dataset.theme), brand = () => org.evaluate(() => document.documentElement.style.getPropertyValue('--brand'));
  await d.getByRole('heading', { name: 'Autumn doubles' }).waitFor(); assert.equal(await d.getByRole('button', { name: 'Yes', exact: false }).count() > 1, true); assert.equal(await brand(), '#1f6b4a'); await check(org, 'preview');
  await press(d, 'Dark'); assert.deepEqual([await theme(), await brand()], ['dark', '#6d9f8b']); await press(d, 'Review response'); await see(org, 'Nothing is sent'); await press(d, 'Close'); await org.locator('dialog.preview').waitFor({ state: 'detached' });
  assert.deepEqual([await theme(), await brand(), await org.evaluate(() => localStorage.getItem('gatherslot.theme'))], ['light', '#2340a8', null]);
  for (const type of [/^Preference ranking/, /^Sign-up sheet/, /^Booking page/, /^Date finder/, /^Cascading bookings/]) {
    await start('Autumn doubles', type); await org.getByText('Logo, colour and Zapier').click(); await press(org, 'Preview page'); await d.waitFor(); await check(org, `preview-${String(type).slice(2, 6).toLowerCase()}`); await org.keyboard.press('Escape'); await d.waitFor({ state: 'detached' });
  }
});
test('the settings menu and the profile: a name for new polls, and deleting the account with its polls', async () => {
  const p = await page(), settings = p.getByRole('button', { name: 'My account', exact: true }), other = `${who}z`; await p.goto(`${base}?emulator=${other}#/signin`); await p.getByRole('button', { name: /Sign in with Google/ }).click(); await settings.click(); await check(p, 'menu');
  await p.setViewportSize({ width: 320, height: 700 }); assert.ok(await p.evaluate(() => document.querySelector('.menu').getBoundingClientRect().right <= document.querySelector('header').getBoundingClientRect().right + .5)); await p.setViewportSize({ width: 390, height: 800 });
  await p.keyboard.press('Escape'); assert.equal(await p.getByRole('link', { name: 'Profile' }).isVisible(), false); await settings.click(); await p.getByRole('link', { name: 'Profile' }).click();
  await p.getByLabel('Name').fill('Robin Vale'); await press(p, 'Save name'); await see(p, 'Name saved'); await see(p, `${other}@example.com`); await see(p, 'Google'); assert.equal(await p.getByRole('button', { name: 'Change password' }).count(), 0);
  // A second and a third way to sign in open the same account, and all but the last can go.
  assert.equal(await p.getByRole('button', { name: 'Remove Google' }).count(), 0); await press(p, 'Add Microsoft'); await check(p, 'add-way'); await press(p, 'Continue with Microsoft'); await see(p, 'You can now also sign in with Microsoft.');
  await press(p, 'Add Email address and password'); await p.locator('dialog input[type=password]').fill('some plain words'); await press(p, 'Add password'); await see(p, 'your email address and password.'); await p.getByRole('button', { name: 'Change password' }).waitFor(); await check(p, 'profile');
  const again = async way => { await settings.click(); await press(p, 'Sign out'); await p.getByRole('link', { name: 'Sign in to set up a poll' }).waitFor(); await p.goto(`${base}?emulator=${other}#/signin`); await way(); await settings.click(); await p.getByRole('link', { name: 'Profile' }).click(); await p.getByLabel('Name').waitFor(); assert.equal(await p.getByLabel('Name').inputValue(), 'Robin Vale'); };
  await again(() => press(p, 'Sign in with Microsoft')); await press(p, 'Remove Google'); await press(p, 'Remove', { exact: true }); await see(p, 'Google was removed.');
  await again(async () => { await press(p, 'Sign in with email'); await p.getByLabel('Email address').fill(`${other}@example.com`); await p.getByLabel('Password').fill('some plain words'); await press(p, 'Sign in', { exact: true }); });
  // An account of a provider that already belongs to someone else is refused with the reason.
  const q = await page(); await q.goto(`${base}?emulator=${who}y#/signin`); await press(q, 'Sign in with GitHub'); await see(q, 'Confirm your email address'); await q.context().close();
  await p.goto(`${base}?emulator=${who}y#/profile`); await press(p, 'Add GitHub'); await press(p, 'Continue with GitHub'); await see(p, 'This GitHub account already belongs to another GatherSlot account.'); await press(p, 'Cancel'); await p.goto(`${base}?emulator=${other}#/profile`); await press(p, 'Add Google'); await press(p, 'Continue with Google'); await see(p, 'You can now also sign in with Google.');
  await p.goto(`${base}?emulator=${other}#/new`); await p.getByLabel('Title').fill('Goes away'); assert.equal(await p.getByLabel('Organiser name').inputValue(), 'Robin Vale');
  await p.getByLabel('Date', { exact: true }).fill('2027-07-09'); await press(p, 'Add time'); await press(p, 'Save and get link'); const url = await p.getByLabel('Link to share').inputValue();
  // Someone who signed in long ago has to do so again. The answer of the server is changed to look ten minutes later.
  await p.route(/securetoken\.googleapis\.com/, async r => {
    const a = await r.fetch(), body = await a.json(), later = t => { const [x, y, z] = t.split('.'), d = JSON.parse(Buffer.from(y, 'base64url')); d.iat += 600; d.exp += 600; return [x, Buffer.from(JSON.stringify(d)).toString('base64url'), z].join('.'); };
    await r.fulfill({ response: a, json: { ...body, id_token: later(body.id_token), access_token: later(body.access_token ?? body.id_token) } });
  });
  await settings.click(); await p.getByRole('link', { name: 'Profile' }).click(); await see(p, '1 poll'); await press(p, 'Delete account'); await see(p, 'Sign in again first'); await press(p, 'Cancel'); await p.unroute(/securetoken\.googleapis\.com/);
  const [file] = await Promise.all([p.waitForEvent('download'), press(p, 'Download my data')]), data = JSON.parse(execFileSync('unzip', ['-p', await file.path(), 'account-and-settings.json'], { encoding: 'utf8' })); execFileSync('unzip', ['-tq', await file.path()]);
  assert.equal(file.suggestedFilename(), 'gatherslot-my-data.zip');
  assert.deepEqual([data.account.email, data.account.name, data.polls.map(x => x.title), data.polls[0].private[0].email], [`${other}@example.com`, 'Robin Vale', ['Goes away'], `${other}@example.com`]);
  await press(p, 'Delete account'); const d = p.locator('dialog'), on = d.getByRole('button', { name: 'Continue' }), sure = d.getByRole('button', { name: 'Delete account permanently' }); await see(p, 'Step 1 of 3'); await see(p, '1 poll with all responses, invitations and allocations: Goes away'); await check(p, 'delete-1'); await on.click();
  await see(p, 'Step 2 of 3'); assert.equal(await on.isDisabled(), true); await d.getByLabel('Email address of this account').fill('someone@example.com'); assert.equal(await on.isDisabled(), true); await check(p, 'delete-2'); await d.getByLabel('Email address of this account').fill(`${other}@Example.com`); await on.click();
  await see(p, 'Step 3 of 3'); await see(p, 'keeps no information from your account after deletion'); assert.equal(await sure.isDisabled(), true); await check(p, 'delete-3'); await press(p, 'Keep my account'); await p.reload(); await see(p, '1 poll');
  await press(p, 'Delete account'); await on.click(); await d.getByLabel('Email address of this account').fill(`${other}@example.com`); await on.click(); await d.getByRole('checkbox').check(); await sure.click(); await see(p, 'Your account was deleted'); await p.getByRole('link', { name: 'Sign in to set up a poll' }).waitFor();
  await p.goto(url); await see(p, 'does not lead to a poll');
  await p.goto(`${base}?emulator=${other}#/signin`); await p.getByRole('button', { name: /Sign in with Google/ }).click(); await see(p, 'Nothing here yet'); await p.context().close();
});
test('without an account: set up a poll, open its private link elsewhere, and add it to an account later', async () => {
  const p = await page(), at = h => `${base}?emulator=${who}k${h}`; await p.goto(at('')); await p.locator('.landing').waitFor(); await check(p, 'ways-in'); await p.getByRole('link', { name: 'Sign in', exact: true }).click(); await see(p, 'Continue without an account'); await check(p, 'ways-in-sign-in');
  await p.getByRole('link', { name: 'Continue without an account' }).click(); await p.getByRole('radio', { name: /^Group poll/ }).check(); await see(p, 'Notifications, invitations and Zapier need an account.'); assert.equal(await p.getByLabel(/^Email me at/).count(), 0); await p.getByText('Logo and colour').click(); assert.equal(await p.getByLabel('Zapier webhook').isVisible(), false);
  await p.getByLabel('Title').fill('Picnic'); await p.getByLabel('Date', { exact: true }).fill('2027-07-09'); await press(p, 'Add time'); await p.getByLabel('Closing date').fill('2027-07-01T12:00'); await check(p, 'keyed-editor'); await press(p, 'Save and get link');
  const url = await p.getByLabel('Link to share').inputValue(), key = await p.getByLabel('Private link').inputValue(); assert.match(key, /#\/m\/\w{22}\/\w{32}$/); assert.equal(url.includes(key.split('/').pop()), false); await p.locator('.cards canvas').nth(1).waitFor();
  // Both cards download as a PDF with links, the codes open the right pages, and the date is on the page for respondents.
  const file = async name => { const [d] = await Promise.all([p.waitForEvent('download'), press(p, name)]); return [d.suggestedFilename(), readFileSync(await d.path(), 'latin1')]; }, uris = t => [...t.matchAll(/\/URI \((.*?)\)/g)].map(m => m[1]);
  const [n1, own] = await file('Download the card for you as a PDF'), [n2, theirs] = await file('Download the card for respondents as a PDF'), [n3, image] = await file('Download the card for respondents as a picture'); assert.deepEqual([n1, n2, n3], ['Picnic-organiser-card.pdf', 'Picnic-respondents.pdf', 'Picnic-respondents.png']); assert.ok(image.startsWith('\x89PNG')); assert.ok(own.startsWith('%PDF')); assert.deepEqual(uris(own), [key, key]); assert.deepEqual(uris(theirs), [url, url]);
  const text = await p.getByLabel('Links as text').inputValue(); assert.ok(text.includes(key) && text.includes(url) && text.includes('Respond by Thu')); assert.ok(decodeURIComponent(await p.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).endsWith(text));
  await p.getByLabel('Wording').selectOption('RSVP by'); await p.getByLabel('Date to respond by').fill('2027-07-05'); await press(p, 'Add to cards'); await see(p, 'The poll closes before that date'); await p.getByLabel('Date to respond by').fill('2027-06-20'); await press(p, 'Add to cards'); await see(p, 'The cards and the page for respondents show the date'); assert.ok((await p.getByLabel('Links as text').inputValue()).includes('RSVP by 20 June 2027'));
  assert.ok(await p.getByRole('button', { name: 'Remove from cards' }).isVisible()); await press(p, 'Send email'); await see(p, 'Enter a complete email address'); await p.getByLabel('Your email address').fill('me@example.com'); await press(p, 'Send email'); await see(p, 'usually arrives within a few minutes'); await check(p, 'keyed-poll');
  const guest = await page(); await guest.goto(url); await guest.getByRole('button', { name: 'Yes', exact: true }).click(); await see(guest, 'RSVP by 20 June 2027.'); await answer(guest, 'Ann'); await see(guest, 'has been saved');
  // Without the secret the page stays shut, also for the respondent.
  await guest.goto(key.replace(/\/\w+$/, '')); await see(guest, 'only its private link opens this page'); await check(guest, 'keyed-shut'); await guest.goto(`${key.replace(/\/\w+$/, '')}/${'x'.repeat(32)}`); await see(guest, 'only its private link opens this page');
  // In another browser the link opens the poll and leaves the address bar.
  const q = await page(); await q.goto(key); await see(q, '1 response'); assert.equal(new URL(q.url()).hash.split('/').length, 3); assert.equal(await q.getByLabel('Private link').inputValue(), key); await press(q, 'Add a person'); await q.locator('dialog').getByLabel('Name').fill('Bo'); await q.locator('dialog').getByRole('button', { name: 'Yes', exact: true }).click(); await press(q, 'Save', { exact: true }); await see(q, '2 responses');
  await q.getByRole('link', { name: 'Edit times and details' }).click(); await q.getByLabel('Title').fill('Picnic in the park'); await press(q, 'Save changes'); await q.getByRole('heading', { name: 'Picnic in the park' }).waitFor(); await press(q, 'Close now'); await see(q, 'You closed it'); await press(q, 'Open again'); await see(q, 'Open for answers');
  await p.goto(at('#/')); await p.reload(); await see(p, 'You are working without an account'); await see(p, 'Picnic in the park'); await check(p, 'keyed-home');
  // A copy is a poll of its own, and deleting it leaves the other one.
  await p.getByRole('link', { name: 'Duplicate' }).click(); await press(p, 'Save and get link'); assert.notEqual(await p.getByLabel('Private link').inputValue(), key); await press(p, /^Delete/); await see(p, 'Deleted.'); await see(p, 'You are working without an account'); assert.equal(await p.locator('.polls tbody tr').count(), 1);
  // After signing in, the poll is offered to the account, and the link and the other browser no longer open it.
  await p.getByRole('link', { name: 'Sign in', exact: true }).click(); await press(p, /Sign in with Google/); await see(p, '1 poll in this browser is not in your account'); await check(p, 'keyed-offer'); await press(p, 'Add to my account'); await p.locator('.polls').waitFor(); assert.equal(await p.locator('.keyed').count(), 0);
  await p.getByRole('link', { name: 'Picnic in the park' }).click(); await see(p, '2 responses'); assert.equal(await p.getByLabel('Private link').count(), 0); await p.getByText('QR codes and links').click(); await p.locator('.cards canvas').nth(1).waitFor(); assert.equal((await p.getByLabel('Links as text').inputValue()).includes(key), false); await press(p, /^Email to /); await see(p, 'usually arrives within a few minutes'); await check(p, 'cards-account'); await p.getByRole('link', { name: 'Edit times and details' }).click(); assert.equal(await p.getByLabel(/^Email me at/).isChecked(), true);
  await q.reload(); await see(q, 'Sign in to manage polls'); const r = await page(); await r.goto(key); await see(r, 'Sign in to manage polls'); await guest.goto(url); await see(guest, 'Picnic in the park');
  // Cascading bookings and date finders work without an account as well.
  await r.goto(at('#/new')); await r.getByRole('radio', { name: /^Cascading bookings/ }).check(); await r.getByLabel('Title').fill('Stages'); await r.getByLabel('Date', { exact: true }).fill('2027-07-09'); await press(r, 'Add time'); await press(r, 'Save and get link'); await see(r, 'Your private link'); await see(r, 'once a stage is open'); assert.equal(await r.locator('.cards canvas').count(), 1); await check(r, 'keyed-cascade');
  for (const x of [p, q, r, guest]) await x.context().close();
});
test('a link to a poll that does not exist, or that cannot be loaded, still leads to the home page', async () => {
  const p = await page(), bad = h => `${base}?emulator=${who}m${h}`; await p.goto(bad('#/p/ExamplePollExample0000')); await see(p, 'This link does not lead to a poll'); await check(p, 'not-found');
  await p.getByRole('link', { name: 'Sign in', exact: true }).waitFor(); await p.locator('#top').getByRole('link', { name: 'GatherSlot' }).click(); await p.locator('.landing').waitFor();
  await p.goto(bad('#/p/ExamplePollExample0000')); await p.getByRole('link', { name: 'Go to the home page' }).click(); await p.locator('.landing').waitFor();
  const before = errors.length, q = await page(); await q.route('**/documents:batchGet*', r => r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":{"code":403,"status":"PERMISSION_DENIED","message":"no"}}' })); await q.goto(bad('#/p/ExamplePollExample0000')); await see(q, 'Page could not be loaded'); await q.locator('#top').getByRole('link', { name: 'GatherSlot' }).waitFor(); await q.getByRole('link', { name: 'Go to the home page' }).waitFor();
  await q.unrouteAll(); for (const x of [p, q]) await x.context().close();
  errors.length = before; // The refused request above is meant to be logged.
});
test('no errors on any page, and all text stands out from its background', () => { assert.deepEqual(errors.filter(e => !/status of 40[03]/.test(e)), []); assert.deepEqual([...poor], []); });
