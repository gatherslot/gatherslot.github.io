// The date finder, the allocation of a ranking and cascading bookings in Chromium, with the colours of every set checked for contrast.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
/** Downloads an Excel file from the organiser's page, and checks which words have a colour of their own. Returns its contents. */
const excel = async (button, words) => { const [d] = await Promise.all([org.waitForEvent('download'), press(org, button)]), xml = execFileSync('unzip', ['-p', await d.path()], { encoding: 'utf8', maxBuffer: 1e8 }); if (shots) copyFileSync(await d.path(), `${shots}/${d.suggestedFilename()}`); assert.deepEqual([...xml.matchAll(/<cfRule [^>]*>\s*<formula>(.*?)<\/formula>/g)].map(m => m[1].replace(/&quot;|"/g, '')), words); return xml; };
const row = (p, i) => p.locator('.slot.three').nth(i).locator('button');

before(async () => {
  server = createServer((q, r) => { try { const d = readFileSync('.' + q.url.split('?')[0].replace(/\/$/, '/index.html')); r.writeHead(200, { 'content-type': types[extname(q.url.split('?')[0]) || '.html'] ?? 'text/plain' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch();
  org = await page(); await org.goto(`${base}?emulator=${who}#/signin`); await org.getByRole('button', { name: /Sign in with Google/ }).click(); await org.getByRole('link', { name: 'New poll' }).waitFor();
});
after(async () => { await browser?.close(); server?.close(); });

test('six cards of the same size, each with an example', async () => {
  const p = await page(); await p.goto(base); await p.locator('.kind').first().waitFor();
  for (const w of [1200, 390]) { await p.setViewportSize({ width: w, height: 800 }); const sizes = await p.locator('.kind').evaluateAll(l => l.map(e => { const b = e.getBoundingClientRect(); return `${Math.round(b.width)}x${Math.round(b.height)}`; })); assert.equal(sizes.length, 6); assert.equal(new Set(sizes).size, 1, sizes.join()); }
  // The button for the colours is in the header, and the tools have none of their own. The open panel passes the same checks as a page.
  await p.locator('header').getByRole('button', { name: 'Display settings' }).click(); await p.locator('.display-panel').waitFor(); await check(p, 'home-display'); await p.keyboard.press('Escape'); assert.equal(await p.getByRole('button', { name: /colours/i }).count(), 0);
  await p.setViewportSize({ width: 1200, height: 900 });
  await p.getByRole('button', { name: /^Date finder/ }).click(); await see(p, 'Press a date once for available'); await check(p, 'home-dates'); await p.setViewportSize({ width: 1200, height: 900 });
  await p.getByRole('button', { name: /^Cascading bookings/ }).click(); await see(p, 'The underlined person is selecting now'); await check(p, 'home-cascade');
  // Nothing is selected for the last person, who goes through available, maybe, not available and no answer.
  const block = (who, time) => p.getByRole('button', { name: new RegExp(`^${who}, ${time}:`) }), state = async (who, time) => (await block(who, time).getAttribute('aria-label')).split(': ')[1], next = async (who, time, want) => { await block(who, time).click(); assert.equal(await state(who, time), want); };
  await see(p, 'no time yet'); for (const t of ['Mon 09:00', 'Tue 11:00', 'Thu 14:00']) assert.equal(await state('Presenter', t), 'not answered');
  await next('Presenter', 'Mon 09:00', 'available'); await see(p, 'Suits everyone: Mon 09:00.'); await next('Presenter', 'Mon 09:00', 'maybe'); await see(p, 'Possible, with a maybe: Mon 09:00.'); await next('Presenter', 'Mon 09:00', 'not available'); await see(p, 'no time yet'); await next('Presenter', 'Mon 09:00', 'not answered'); await next('Presenter', 'Mon 09:00', 'available');
  // The mentor is a maybe on Thursday, which still passes the time on. "Not available" shades the rest of the row.
  await next('Presenter', 'Thu 14:00', 'available'); await see(p, 'Possible, with a maybe: Thu 14:00.'); await next('Judge', 'Tue 11:00', 'maybe'); await block('Mentor', 'Tue 11:00').waitFor(); await next('Judge', 'Tue 11:00', 'not available'); assert.equal(await block('Mentor', 'Tue 11:00').count(), 0); await p.getByRole('img', { name: 'Tue 11:00 can no longer be booked' }).waitFor();
  // The answers of the person who is selecting have only an outline in their colour, also under the pointer. The others are filled.
  const fill = (who, time) => block(who, time).evaluate(e => getComputedStyle(e).backgroundColor), rim = (who, time) => block(who, time).evaluate(e => { const r = e.querySelector('.rim'); return r && getComputedStyle(r).backgroundColor; }), [WHITE, GREEN, YELLOW, RED] = ['rgb(255, 255, 255)', 'rgb(169, 220, 177)', 'rgb(251, 220, 133)', 'rgb(246, 191, 182)'];
  await next('Presenter', 'Thu 14:00', 'maybe'); for (const [t, c] of [['Mon 09:00', GREEN], ['Thu 14:00', YELLOW]]) { assert.equal(await fill('Presenter', t), WHITE); assert.equal(await rim('Presenter', t), c); } assert.equal(await fill('Mentor', 'Thu 14:00'), YELLOW); assert.equal(await rim('Mentor', 'Thu 14:00'), null);
  await next('Presenter', 'Thu 14:00', 'not available'); assert.equal(await rim('Presenter', 'Thu 14:00'), RED); await check(p, 'home-cascade-own');
  // A block in each column has the same area, although only the first two end in a point.
  { const w = await p.locator('.fl-row[aria-label="Mon 09:00"] .seg').evaluateAll(l => l.map((e, i) => e.getBoundingClientRect().width - (i < 2 ? 4 : 0) - (i ? 4 : 0))); assert.equal(w.length, 3); assert.ok(Math.max(...w) - Math.min(...w) < .5, w.join()); }
  await next('Judge', 'Tue 11:00', 'available'); assert.ok(await block('Judge', 'Tue 11:00').evaluate(e => e.matches(':hover'))); assert.equal(await fill('Judge', 'Tue 11:00'), WHITE); assert.equal(await rim('Judge', 'Tue 11:00'), GREEN); assert.equal(await fill('Presenter', 'Mon 09:00'), GREEN); await check(p, 'home-cascade-judge');
});
test('date finder: mark, see numbers only, edit, results and chosen dates', async () => {
  await start('Weekend away', /^Date finder/); assert.equal(await org.locator('[name=timezone]').isVisible(), false); await press(org, 'Save and get link'); await see(org, 'Fill in the first and last date.');
  await org.getByLabel('First date').fill('2027-07-01'); await org.getByLabel('Last date').fill('2027-08-15'); await see(org, '46 dates on the calendar.'); await org.getByLabel('What respondents see of others').selectOption('count'); await check(org, 'dates-editor');
  const url = await save(), day = (p, d) => p.getByRole('button', { name: new RegExp(`^\\w+ ${d} July:`) }), a = await page(), b = await page();
  await a.goto(url); await see(a, 'Others with this link see how many people are available on each date, without names or comments.');
  await press(a, 'Submit response'); await see(a, 'Mark at least one date first.');
  for (const d of [9, 10, 11]) await day(a, d).click(); for (const d of [12, 12, 16, 16, 16, 17, 17, 17, 17]) await day(a, d).click();
  assert.match(await day(a, 12).getAttribute('aria-label'), /: maybe/); assert.match(await day(a, 16).getAttribute('aria-label'), /not available/); assert.match(await day(a, 17).getAttribute('aria-label'), /no answer/);
  await a.getByLabel('Your name').fill('Ann'); await a.getByLabel('Comment (optional)').fill('Not before noon'); await check(a, 'dates-form'); await press(a, 'Submit response');
  await see(a, 'Response submitted'); await see(a, 'Fri 9 July to Sun 11 July'); await see(a, 'Maybe: Mon 12 July'); await check(a, 'dates-sent');
  await b.goto(url); assert.match(await day(b, 10).getAttribute('aria-label'), /1 other available/); assert.match(await day(b, 12).getAttribute('aria-label'), /0 others available, 1 maybe/); assert.equal((await b.locator('main').innerText()).includes('Ann'), false);
  for (const d of [10, 11]) await day(b, d).click(); await b.getByLabel('Your name').fill('Bo'); await press(b, 'Submit response'); await see(b, 'Response submitted');
  await press(b, 'Edit response'); await day(b, 12).click(); await press(b, 'Submit response'); await see(b, 'Sat 10 July to Mon 12 July');
  await press(b, 'Edit response'); await day(b, 20).click(); await press(b, 'Cancel'); assert.match(await day(b, 20).getAttribute('aria-label'), /no answer/);
  await org.reload(); await see(org, 'Dates by availability'); assert.match(await org.locator('.date-card').first().innerText(), /Sat 10 July to Sun 11 July[\s\S]*2 of 2/); await see(org, 'Maybe: Ann.'); await check(org, 'dates-results');
  // With a number of days, the results compare periods of that length, and the table shows who can attend which part.
  const table = () => org.locator('.attend tbody tr').evaluateAll(l => l.map(r => `${r.querySelector('th').textContent}: ${[...r.querySelectorAll('td .sr')].map(x => x.textContent[0]).join('')}`));
  assert.deepEqual(await table(), ['Ann: NNNNAAA', 'Bo: NNNNNAA']); await press(org, 'Later dates'); assert.deepEqual(await table(), ['Ann: MNNNNNN', 'Bo: ANNNNNN']);
  await org.getByRole('link', { name: 'Edit dates and details' }).click(); await org.getByLabel('Number of days needed').fill('47'); await press(org, 'Save changes'); await see(org, 'must be a whole number from 1 to 46'); await org.getByLabel('Number of days needed').fill('3'); await check(org, 'dates-days'); await press(org, 'Save changes'); await see(org, '3 days in a row are needed.');
  assert.match(await org.locator('.date-card').first().innerText(), /Sat 10 July to Mon 12 July[\s\S]*Maybe: Ann\.[\s\S]*1 of 2/); assert.match(await org.locator('.date-card').nth(1).innerText(), /Fri 9 July to Sun 11 July[\s\S]*Part of the time: Bo \(Sat 10 July to Sun 11 July\)/); await org.locator('.date-card').nth(1).getByRole('button', { name: 'Show who is available' }).click(); assert.equal(await org.locator('.attend').count(), 1); await check(org, 'dates-runs');
  await a.reload(); await press(a, 'Edit response'); await see(a, '3 days in a row are planned.');
  await excel('Download Excel', ['Available', 'Maybe', 'Not available']);
  const [file] = await Promise.all([org.waitForEvent('download'), press(org, 'Download CSV')]); assert.match(readFileSync(await file.path(), 'utf8'), /Available/);
  await org.getByText('Announce the dates (optional)').click(); assert.equal(await org.getByLabel('First date').inputValue(), '2027-07-10'); await press(org, 'Save choice'); await org.locator('.announce .add-cal summary').waitFor();
  await a.reload(); await see(a, 'Chosen dates'); await a.locator('.add-cal summary').click(); const links = await a.locator('.cal-menu a').evaluateAll(l => l.map(e => e.href));
  assert.equal(links.length, 4); assert.match(links[0], /dates=20270710%2F20270713/); assert.match(links[3], /st=20270710&et=20270712/); await check(a, 'dates-chosen');
});
test('allocation: suggest, move, confirm, and a respondent sees only their own time', async () => {
  await start('Reading group', /^Preference ranking/); await times([['05', '09:00', '10:00'], ['05', '14:00', '16:00'], ['06', '11:00', '12:00']]); const url = await save();
  const rank = async (name, order, no = []) => { const p = await page(); await p.goto(url); for (const i of order) await p.locator('.choose-rank').nth(i).click(); for (const i of no) await p.locator('.cant').nth(i).click(); assert.equal(await p.getByText(/allocat/i).count(), 0); await p.getByLabel('Your name').fill(name); await press(p, 'Review response'); await press(p, 'Submit response'); await see(p, 'has been saved'); return p; };
  const ann = await rank('Ann', [0, 1], [2]), bo = await rank('Bo', [0, 2]); await rank('Cy', [0], [1, 2]);
  await org.reload(); await press(org, 'Allocate times'); assert.equal(await org.locator('.spaces input').count(), 3); for (let i = 0; i < 3; i++) { await org.locator('.spaces input').nth(i).fill('1'); await org.locator('.spaces input').nth(i).blur(); } await check(org, 'allocation-setup');
  await press(org, 'Suggest an allocation'); await see(org, 'Everyone has a time.'); const said = await excel('Download allocation', ['1', '2', '3', 'No preference', 'Can’t attend', 'No time']); assert.match(said, /Cy/); assert.match(await org.locator('.al-time').first().innerText(), /Cy/); await check(org, 'allocation-time');
  await press(org, 'Describe the allocation methods'); await check(org, 'allocation-methods'); await press(org, 'Use First-choice maximisation'); await org.locator('dialog').waitFor({ state: 'detached' });
  await press(org, 'By person'); await check(org, 'allocation-person'); await press(org, 'Table', { exact: true }); await org.getByText('Compare methods').click(); await check(org, 'allocation-table'); await press(org, 'By time');
  await ann.reload(); await ann.locator('.choose-rank').first().waitFor(); assert.equal(await ann.getByText('Your allocated time').count(), 0);
  await press(org, 'Confirm and show times'); await see(org, 'Visible to respondents'); await org.waitForTimeout(400); await ann.reload(); await see(ann, 'Your allocated time'); assert.match(await ann.locator('.final').innerText(), /Mon, 5 Jul 2027, 14:00/); await ann.locator('.add-cal summary').click(); assert.equal(await ann.locator('.cal-menu a').count(), 4); await check(ann, 'allocation-respondent');
  await press(org, 'Move Ann', { exact: true }); await org.locator('dialog').getByRole('button', { name: /09:00/ }).click(); await see(org, 'is full'); await org.locator('dialog').getByRole('button', { name: /^Add a space/ }).click(); await see(org, 'Changed since you confirmed it');
  await org.waitForTimeout(400); await org.reload(); await see(org, 'Changed since you confirmed it'); await see(org, 'Placed by you'); await rank('Di', [2]); await org.reload(); await see(org, 'Di responded after this allocation was made'); await press(org, 'Update the allocation'); await check(org, 'allocation-decision');
  await press(org, 'Hide the times'); await org.waitForTimeout(400); await bo.reload(); await bo.locator('.choose-rank').first().waitFor(); assert.equal(await bo.getByText('Your allocated time').count(), 0);
});
test('cascading bookings with IDs, from the first stage to the schedule', async () => {
  await start('Thesis presentations', /^Cascading bookings/); assert.equal(await org.locator('[name=deadline]').isVisible(), false); await times([['05', '09:00', '10:00'], ['05', '14:00', '15:00'], ['06', '11:00', '12:00']]); await check(org, 'cascade-editor'); await save().catch(() => {});
  await org.getByLabel('Stage 1, category 1', { exact: true }).fill('Judge'); await press(org, 'Add a category to stage 1'); await org.getByLabel('Stage 1, category 2', { exact: true }).fill('Mentor'); await org.getByLabel('Stage 2, category 1', { exact: true }).fill('Presenter'); await check(org, 'cascade-setup');
  await press(org, 'Open stage 1'); await see(org, 'Send this link to the respondents of stage 1'); const one = await org.getByLabel('Link to share').inputValue();
  const mark = async (name, cat, yes, maybe = []) => { const p = await page(); await p.goto(one); await p.getByLabel('Your name').fill(name); await p.getByLabel('Your category').selectOption({ label: cat }); for (let i = 0; i < 3; i++) await row(p, i).nth(yes.includes(i) ? 0 : maybe.includes(i) ? 1 : 2).click(); if (name === 'Jo') await check(p, 'cascade-first'); await press(p, 'Submit response'); await see(p, 'Response submitted'); return p; };
  const jo = await mark('Jo', 'Judge', [0, 1]); await check(jo, 'cascade-first-sent'); assert.equal((await jo.locator('main').innerText()).toLowerCase().includes('stage'), false); await press(jo, 'Delete my response'); await press(jo, 'Delete response'); await see(jo, 'Your response was deleted.'); await jo.getByLabel('Your name').fill('Jo'); await jo.getByLabel('Your category').selectOption({ label: 'Judge' }); for (let i = 0; i < 3; i++) await row(jo, i).nth(i < 2 ? 0 : 2).click(); await press(jo, 'Submit response'); await see(jo, 'Response submitted'); const max = await mark('Max', 'Mentor', [2], [1]); await see(max, 'Maybe: Mon, 5 Jul 2027'); await check(max, 'cascade-maybe-sent'); await mark('Ann', 'Mentor', [2]);
  await press(org, 'Refresh'); await see(org, 'Responses (3)'); await check(org, 'cascade-running'); await press(org, 'Close stage 1 and prepare stage 2'); await see(org, 'Check the responses so far'); await see(org, '1 time available, 1 maybe');
  await jo.reload(); await see(jo, 'Responses can no longer be changed here');
  await org.getByLabel('Name, row 1', { exact: true }).fill('Pia'); await org.getByLabel('Judge, row 1', { exact: true }).selectOption({ label: 'Jo' }); await org.getByLabel('Mentor, row 1', { exact: true }).selectOption({ label: 'Max' });
  await org.locator('.xs input[type=file]').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,ID,Judge,Mentor\nQuin,20451,Jo,\nRae,20452,Jo,Ann\n') }); await see(org, '2 respondents added.'); await check(org, 'cascade-prepare');
  const code = await org.getByLabel('ID, row 1', { exact: true }).inputValue(); assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/); await org.getByLabel('Show respondents who they depend on').check(); await press(org, 'Open stage 2'); await see(org, 'Send this link to the respondents of stage 2'); const two = await org.getByLabel('Link to share').inputValue();
  const p = await page(); await p.goto(two); await p.getByLabel('ID', { exact: true }).fill('WRONG123'); await press(p, 'Continue'); await see(p, 'No one in this poll has the ID “WRONG123”.'); await p.waitForTimeout(4300); assert.ok(await p.getByText('No one in this poll has the ID').isVisible()); await check(p, 'cascade-id');
  await p.getByLabel('ID', { exact: true }).fill(`${code.slice(0, 4).toLowerCase()} - ${code.slice(4)} `); await press(p, 'Continue'); await see(p, '1 time is available to you.'); await p.locator('.loose').waitFor(); assert.equal(await p.locator('.prefs').count(), 0); await see(p, 'Jo (judge) and Max (mentor)'); await see(p, 'Pia');
  // An ID that can be guessed shows no name and nobody else.
  const q = await page(); await q.goto(`${two}/20451`); await see(q, '2 times are available to you.'); assert.equal(await q.locator('.loose').count(), 0); assert.equal(/Quin|Jo\b/.test(await q.locator('main').innerText()), false); await row(q, 0).nth(0).click(); await row(q, 1).nth(0).click(); await press(q, 'Submit response'); await see(q, 'Response submitted');
  await see(p, 'Only the organiser can see your name and answers.'); await row(p, 0).nth(0).click(); await check(p, 'cascade-mark'); await press(p, 'Submit response'); await see(p, 'Response submitted'); await check(p, 'cascade-marked');
  // The same ID in another browser cannot open the response.
  const other = await page(); await other.goto(`${two}/${code}`); await see(other, 'This ID has already been used'); assert.equal((await other.locator('main').innerText()).includes('Pia'), false);
  const none = await page(); await none.goto(`${two}/20452`); await see(none, 'No time is available to you'); await check(none, 'cascade-none'); await press(none, 'Ask the organiser for another time'); await see(none, 'Request sent to the organiser');
  await org.reload(); await see(org, 'Rae asked for another time');
  // The arrows of the home page, for one respondent or for all.
  await see(org, 'Possible, with a maybe: Mon, 5 Jul, 14:00.'); const block = name => org.locator('.chain').getByRole('button', { name: new RegExp(`^${name}, `) }); assert.equal(await block('Pia').count(), 1); assert.equal(await org.locator('.chain .hatch').count(), 2); await check(org, 'cascade-arrows'); const max2 = org.locator('.chain').getByRole('button', { name: /^Max, .*14:00 to 15:00:/ }); await max2.click(); await org.getByRole('button', { name: /^Max, .*14:00 to 15:00: not available$/ }).waitFor(); await see(org, 'Suits everyone: no time yet.'); await max2.click(); await see(org, 'Suits everyone: Mon, 5 Jul, 14:00.'); await max2.click(); await see(org, 'Possible, with a maybe: Mon, 5 Jul, 14:00.');
  await org.getByLabel('Respondent', { exact: true }).selectOption('all'); assert.equal(await org.locator('.chain').count(), 3); await see(org, 'No response yet from Rae.'); await check(org, 'cascade-arrows-all'); await press(org, 'Table'); const cell = org.locator('.avail .pcell button:enabled').first(); await cell.hover(); assert.equal(await cell.evaluate(e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)');
  const jo2 = org.getByRole('button', { name: /^Jo, .*09:00 to 10:00:/ }); for (const want of ['maybe', 'not available', 'available']) { await jo2.click(); await org.getByRole('button', { name: new RegExp(`^Jo, .*09:00 to 10:00: ${want}$`) }).waitFor(); } await check(org, 'cascade-table');
  // Maybes count as the organiser decides, for everyone or for one person, and the response stays as it was.
  const every = org.locator('select[aria-label="Count every maybe as"]'), his = org.locator('select[aria-label="Count the maybes of Max as"]'); await check(org, 'cascade-maybes'); await every.selectOption('n'); await see(org, 'No time suits Pia'); await his.selectOption('y'); await see(org, '1 time suits everyone'); await org.getByRole('button', { name: /^Max, .*14:00 to 15:00: maybe, counted as available$/ }).waitFor(); await check(org, 'cascade-counted'); await org.waitForTimeout(1200);
  await org.reload(); assert.deepEqual([await every.inputValue(), await his.inputValue()], ['n', 'y']); await every.selectOption('m'); await his.selectOption(''); await see(org, '0 times suit everyone, 1 with a maybe'); await org.waitForTimeout(1200);
  // The organiser selects the final times. Jo cannot be in two places, and each respondent sees only their own time.
  const final = name => org.getByLabel(`Final time of ${name}`, { exact: true }).and(org.locator('select')); assert.equal(await final('Quin').locator('option').count(), 3); assert.equal(await final('Pia').locator('option').count(), 2);
  assert.match(await final('Pia').innerText(), /14:00 to 15:00 \(maybe: Max\)/); await see(org, '0 times suit everyone, 1 with a maybe'); await final('Pia').selectOption({ index: 1 }); await org.locator('.bk').getByText('Maybe: Max').waitFor(); assert.match(await final('Quin').innerText(), /14:00 to 15:00 \(Jo already needed\)/); await final('Quin').selectOption({ index: 2 }); await see(org, 'Jo: two final times at once'); await final('Quin').selectOption({ index: 1 }); await check(org, 'cascade-schedule'); await org.waitForTimeout(600);
  await p.goto(`${two}/${code}`); await p.reload(); await see(p, 'Your final time'); assert.match(await p.locator('.final').innerText(), /Mon, 5 Jul 2027, 14:00/); await p.locator('.add-cal summary').click(); assert.equal(await p.locator('.cal-menu a').count(), 4); await check(p, 'cascade-final');
  // A change of the answers keeps the final time, and the organiser sees that it no longer suits.
  await press(p, 'Edit response'); await row(p, 0).nth(2).click(); await press(p, 'Submit response'); await see(p, 'Your final time'); await org.reload(); await see(org, 'Pia is not available at the final time');
  const ids = await excel('Download IDs and links', ['Received', 'Not received']), plan = await excel('Download Excel', ['Available', 'Maybe', 'Not available']); assert.match(ids, /20451/); assert.match(plan, /Presenter/);
  // The download of all data holds the same files, together with those of every other poll.
  { const here = org.url(); await org.goto(`${base}?emulator=${who}#/profile`); const [d] = await Promise.all([org.waitForEvent('download'), press(org, 'Download my data')]), dir = mkdtempSync(`${tmpdir()}/all-`); execFileSync('unzip', ['-q', await d.path(), '-d', dir]);
    const sheet = name => execFileSync('unzip', ['-p', `${dir}/${name}.xlsx`], { encoding: 'utf8', maxBuffer: 1e8 }), same = x => x.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, ''), names = readdirSync(dir), text = JSON.parse(readFileSync(`${dir}/account-and-settings.json`, 'utf8'));
    assert.equal(same(sheet('Thesis-presentations-links-2')), same(ids)); assert.equal(same(sheet('Thesis-presentations-schedule')), same(plan)); assert.ok(names.some(x => x.endsWith('-allocation.xlsx')), names.join()); for (const x of names.filter(x => x.endsWith('.xlsx'))) sheet(x.slice(0, -5));
    assert.ok(names.filter(x => x.endsWith('.xlsx')).length >= text.polls.length && text.polls.length > 2); rmSync(dir, { recursive: true }); await org.goto(here); await see(org, 'Pia is not available at the final time'); }
  // The organiser clears a response, and that ID opens again in any browser.
  await org.getByRole('button', { name: 'Clear the response of Pia' }).click(); await org.waitForTimeout(1200); await other.reload(); await see(other, '1 time is available to you.');
  await org.goto(`${base}?emulator=${who}#/`); await org.getByRole('button', { name: 'Delete Thesis presentations' }).click(); await see(org, 'Deleted.');
});
test('cascading bookings where respondents select who must be present', async () => {
  await start('Clinic', /^Cascading bookings/); await times([['05', '09:00', '10:00'], ['06', '11:00', '12:00']]); await save().catch(() => {}); await org.getByLabel('Stage 1, category 1', { exact: true }).fill('Nurse'); await press(org, 'Open stage 1'); await see(org, 'stage 1'); const one = await org.getByLabel('Link to share').inputValue();
  const a = await page(); await a.goto(one); await a.getByLabel('Your name').fill('Noor'); await see(a, 'may show your name and available times'); await row(a, 0).nth(1).click(); await press(a, 'Submit response'); await see(a, '1 time still needs an answer.'); await row(a, 1).nth(0).click(); await press(a, 'Submit response'); await see(a, 'Response submitted');
  await press(org, 'Close stage 1 and prepare stage 2'); await see(org, 'Check the responses'); await org.getByLabel('Selected by the respondent').check(); await press(org, 'Open stage 2'); await see(org, 'Schedule'); const two = await org.getByLabel('Link to share').inputValue();
  const b = await page(); await b.goto(two); await b.getByLabel('Your name').fill('Bo'); await b.getByLabel('Noor').check(); await check(b, 'cascade-select'); await press(b, 'Continue'); await row(b, 0).nth(0).click(); await row(b, 1).nth(2).click(); await press(b, 'Submit response'); await see(b, 'Response submitted');
  await b.reload(); await see(b, 'Response submitted'); await press(b, 'Edit response'); await press(b, 'Continue'); await row(b, 1).nth(0).click(); await press(b, 'Submit response'); await see(b, 'Tue, 6 Jul 2027');
  await press(b, 'Edit response'); await press(b, 'Continue'); assert.equal(await b.locator('.loose').count(), 1); const like = d => b.locator('.prefs').getByRole('button', { name: new RegExp(`${d} Jul`) }); await like(6).click(); await like(5).click(); await like(6).click(); await like(6).click(); await check(b, 'cascade-preference'); await press(b, 'Submit response'); await see(b, /^Preference: 1\. Mon, 5 Jul/); await check(b, 'cascade-preferred');
  const c = await page(); await c.goto(two); await c.getByLabel('Your name').fill('Cy'); await c.getByLabel('Noor').check(); await press(c, 'Continue'); await see(c, '2 times are available to you.');
  await org.reload(); await see(org, 'Bo'); await press(org, 'Close stage 2'); await see(org, 'Reopen stage 1'); const options = () => org.getByLabel('Final time of Bo').and(org.locator('select')).locator('option').allInnerTexts();
  // Confirmed times come first, then the order of preference.
  { const [, x, y] = await options(); assert.match(x, /6 Jul.*\(preference 2\)$/); assert.match(y, /5 Jul.*\(preference 1\) \(maybe: Noor\)$/); } await org.locator('select[aria-label="Count the maybes of Noor as"]').selectOption('y'); assert.match((await options())[1], /5 Jul.*\(preference 1\)$/); await check(org, 'cascade-by-preference');
  await org.getByLabel('Final time of Bo').and(org.locator('select')).selectOption({ index: 1 }); await org.waitForTimeout(600); await b.reload(); await see(b, 'Your final time'); await c.reload(); await see(c, 'This form is not open');
});
test('no errors on any page, and all text stands out from its background', () => { assert.deepEqual(errors.filter(e => !/status of 40[03]/.test(e)), []); assert.deepEqual([...poor], []); });
