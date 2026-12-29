// Limited places in Chromium: pages that are open follow each other, and edits by the organiser never free a place that is taken.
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
let server, browser, base, org, link, errors = [];
const page = async context => {
  const c = context ?? await browser.newContext({ timezoneId: 'Europe/London', locale: 'en-GB' }), p = await c.newPage(); p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept()); return p;
};
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage: true });
const open = async (url, context) => { const p = await page(context); await p.goto(url); await p.locator('.slot').first().waitFor(); return p; };
const pick = (p, i) => p.locator('.slot .pick').nth(i), says = (p, i, text) => pick(p, i).filter({ hasText: text }).waitFor();
const review = async (p, name) => { await p.getByLabel('Your name').fill(name); await p.getByRole('button', { name: 'Review response' }).click(); await p.getByRole('heading', { name: 'Review your response' }).waitFor(); };
const send = async (p, name) => { await review(p, name); await p.getByRole('button', { name: 'Submit response' }).click(); await p.getByText('has been saved').waitFor(); };
const poll = async (title, type, prepare = () => {}) => {
  await org.goto(`${base}?emulator=dee#/new`); await org.reload(); await org.getByLabel('Title').fill(title); await org.getByRole('radio', { name: type }).check();
  for (const t of ['09:00', '11:00', '14:00']) { await org.getByLabel('Date', { exact: true }).fill('2027-07-05'); await org.getByLabel('Start', { exact: true }).fill(t); await org.getByLabel('End', { exact: true }).fill(`${+t.slice(0, 2) + 1}:00`); await org.getByRole('button', { name: 'Add time' }).click(); }
  await prepare(); await org.getByRole('button', { name: 'Save and get link' }).click(); return org.getByLabel('Link to share').inputValue();
};
const edit = async change => { await org.getByRole('link', { name: 'Edit times and details' }).click(); await org.getByRole('button', { name: 'Save changes' }).waitFor(); await change(); await org.getByRole('button', { name: 'Save changes' }).click(); await org.getByLabel('Link to share').waitFor(); };
const limit = (i, n) => org.locator('.places').nth(i).fill(String(n));

before(async () => {
  server = createServer((q, r) => { try { const d = readFileSync('.' + q.url.split('?')[0].replace(/\/$/, '/index.html')); r.writeHead(200, { 'content-type': types[extname(q.url.split('?')[0]) || '.html'] ?? 'text/plain' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch();
  org = await page(); await org.goto(`${base}?emulator=dee#/signin`); await org.getByRole('button', { name: /Sign in with Google/ }).click(); await org.getByRole('link', { name: 'New poll' }).waitFor();
});
after(async () => { await browser?.close(); server?.close(); });

test('open booking pages show at once that a time is taken or free again', async () => {
  link = await poll('Office hours', /^Booking page/); const [a, b, c] = await Promise.all([open(link), open(link), open(link)]);
  await pick(b, 0).click(); await pick(c, 0).click(); await review(c, 'Cy'); // Bo has picked the same time, and Cy is about to send it.
  await pick(a, 0).click(); await send(a, 'Ann');
  await says(b, 0, 'Full'); assert.ok(await pick(b, 0).isDisabled()); assert.equal(await pick(b, 0).locator('svg').count(), 0); await b.getByText(/Someone has just taken Mon, 5 Jul 2027, 09:00/).waitFor(); await shot(b, 'b1-taken');
  const colour = i => b.locator('.slot .time').nth(i).evaluate(e => getComputedStyle(e).backgroundColor); assert.equal(await colour(0), 'rgb(246, 191, 182)'); assert.notEqual(await colour(1), await colour(0));
  await b.getByRole('button', { name: 'Calendar', exact: true }).click(); await b.locator('.ev[data-a=full]').waitFor(); await shot(b, 'b1-calendar'); await b.getByRole('button', { name: 'List', exact: true }).click();
  await says(c, 0, 'Full'); assert.equal(await c.getByLabel('Your name').inputValue(), 'Cy');
  await org.getByText('1 response', { exact: true }).waitFor(); await org.locator('tbody tr', { hasText: 'Ann' }).waitFor();
  // Ann moves to another time, which frees the first one.
  await a.getByRole('button', { name: 'Edit response' }).click(); await a.getByText('This browser already answered as Ann.', { exact: false }).waitFor(); await shot(a, 'b1-again'); await pick(a, 1).click(); await send(a, 'Ann');
  await says(b, 0, 'Free'); await says(b, 1, 'Full'); assert.ok(await pick(b, 0).isEnabled());
  await pick(b, 0).click(); await send(b, 'Bo'); await org.getByText('2 responses', { exact: true }).waitFor();
});
test('a second window of the same browser is the same person', async () => {
  const one = await open(link), two = await open(link, one.context()); await pick(one, 2).click(); await send(one, 'Di');
  await two.getByText('This browser already answered as Di.', { exact: false }).waitFor(); await says(two, 2, 'Selected'); await org.getByText('3 responses', { exact: true }).waitFor();
});
test('the organiser’s page waits with new answers while a dialog is open', async () => {
  await org.getByRole('button', { name: 'Remove Di' }).click(); await org.getByText('2 responses', { exact: true }).waitFor(); await org.getByRole('button', { name: 'Add a person' }).click(); await org.locator('dialog input').fill('Half typed');
  const p = await open(link); await says(p, 2, 'Free'); await pick(p, 2).click(); await send(p, 'Eli'); await org.waitForTimeout(700); assert.equal(await org.locator('dialog input').inputValue(), 'Half typed');
  await org.locator('dialog').getByRole('button', { name: 'Cancel' }).click(); await org.getByText('3 responses', { exact: true }).waitFor();
});
test('people who answered before there was a limit keep their place', async () => {
  const url = await poll('Workshop', /^Sign-up sheet/), a = await open(url), late = await open(url); await pick(a, 0).click(); await send(a, 'Ann'); await pick(late, 0).click(); await review(late, 'Late');
  await edit(() => limit(0, 1)); const b = await open(url); await says(b, 0, 'Full');
  // A page from before the limit cannot get past it either.
  await late.getByRole('button', { name: 'Submit response' }).click(); await late.getByText('Someone has just taken that time').waitFor();
  await org.reload(); await org.getByText('1 of 1 taken').waitFor();
});
test('a sign-up sheet says how many places are left', async () => {
  const url = await poll('Rota', /^Sign-up sheet/, async () => { await limit(0, 3); await limit(1, 1); }), a = await open(url), b = await open(url);
  assert.deepEqual((await a.locator('.slot .pick').allInnerTexts()).map(t => t.trim()), ['3 of 3 left', '1 of 1 left', 'Free']);
  await pick(a, 0).click(); assert.match(await pick(a, 0).innerText(), /Selected\s+2 of 3 left/); await send(a, 'Ann'); await says(b, 0, '2 of 3 left');
  await b.setViewportSize({ width: 320, height: 700 }); await pick(b, 1).click(); await shot(b, 'b2-places'); assert.equal(await b.locator('.slot .time').nth(1).evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(159, 176, 230)'); await b.getByRole('button', { name: 'Calendar', exact: true }).click(); await b.locator('.ev', { hasText: '2 left' }).waitFor(); await shot(b, 'b2-places-calendar');
  // The first press on the calendar only highlights a time. The next ones take the place or give it up, and the chosen times are listed below it.
  { const ev = i => b.locator('button.ev').nth(i), rows = b.locator('.chosen .slot'), n = await rows.count(), free = await b.locator('button.ev[aria-pressed=false]:enabled').first().getAttribute('data-id'), it = b.locator(`button.ev[data-id="${free}"]`); assert.ok(await ev(0).isVisible());
    await it.click(); assert.equal(await it.getAttribute('aria-pressed'), 'false'); assert.equal(await rows.count(), n); await b.getByText('Press it again to select it.').waitFor(); await shot(b, 'b2-highlight'); await it.click(); assert.equal(await it.getAttribute('aria-pressed'), 'true'); assert.equal(await rows.count(), n + 1); await it.click(); assert.equal(await it.getAttribute('aria-pressed'), 'false'); assert.equal(await rows.count(), n);
    await it.click(); await b.locator(`.chosen .slot[data-id="${free}"] button`).click(); assert.equal(await it.getAttribute('aria-pressed'), 'false'); assert.equal(await b.evaluate(() => document.activeElement.dataset.id), free); }
  await b.locator('.ev[data-a=mine]').click(); await shot(b, 'b2-mine-open'); await b.getByRole('button', { name: 'Display settings' }).click(); await b.getByRole('switch', { name: 'Dark mode' }).click(); await b.keyboard.press('Escape'); await b.waitForTimeout(400); await shot(b, 'b2-dark');
  await org.getByText('1 of 3 taken').waitFor();
});
test('a page that is open says when the poll is deleted', async () => {
  const url = await org.getByLabel('Link to share').inputValue(); await org.getByRole('button', { name: 'Show answers to respondents' }).click(); await org.getByRole('button', { name: 'Hide answers' }).waitFor(); const p = await open(url);
  await p.getByText('1 response so far').waitFor(); await p.waitForTimeout(500); await org.getByRole('button', { name: 'Delete Rota' }).click(); await p.getByText('does not lead to a poll').waitFor();
});
test('a lowered limit counts everyone who is still in', async () => {
  const url = await poll('Course', /^Sign-up sheet/, () => limit(0, 2)), a = await open(url), b = await open(url); await pick(a, 0).click(); await send(a, 'Ann'); await pick(b, 0).click(); await send(b, 'Bo');
  await a.getByRole('button', { name: 'Edit response' }).click(); await pick(a, 0).click(); await pick(a, 1).click(); await send(a, 'Ann'); // Bo now holds the second of two places.
  await org.getByText('1 of 2 taken').waitFor(); await edit(() => limit(0, 1)); const c = await open(url); await says(c, 0, 'Full'); await org.getByText('1 of 1 taken').waitFor();
});
test('the organiser’s page notices a place that was given up while it was loading', async () => {
  const url = await poll('Late change', /^Sign-up sheet/, () => limit(0, 2)), a = await open(url); await pick(a, 0).click(); await send(a, 'Ann'); await org.getByText('1 of 2 taken').waitFor();
  // The live part is held back until Ann has left, so that the answers on the page are the old ones.
  let release; const held = new Promise(r => { release = r; }); await org.route('**/js/live.js', async r => { await held; await r.continue(); });
  await org.reload(); await org.getByText('1 of 2 taken').waitFor(); await a.getByRole('button', { name: 'Edit response' }).click(); await pick(a, 0).click(); await pick(a, 1).click(); await send(a, 'Ann');
  assert.equal(await org.getByText('1 of 2 taken').count(), 1); release(); await org.getByText('0 of 2 taken').waitFor(); await org.unroute('**/js/live.js');
});
test('a row changes in one movement from the point pressed, also when it is cleared', async () => {
  const url = await poll('Spread', /^Booking page/), p = await open(url), row = i => p.locator('.slot[data-id]').nth(i);
  // Stops the movement halfway and returns what is on top: the row as it is now, over one copy of how it was, with nothing that shows through.
  const press = async (i, name) => { await pick(p, i).click(); await p.evaluate(() => document.getAnimations().forEach(a => { a.pause(); a.currentTime = 90; })); await shot(p, `b3-${name}`);
    const now = await p.evaluate(() => [...document.querySelectorAll('.spreading')].map(e => { const c = document.querySelector(`[data-of="${e.dataset.id}"]`), a = e.getBoundingClientRect(), b = c.getBoundingClientRect(); return [e.dataset.a, c.dataset.a, e.getAnimations().length, getComputedStyle(e).backgroundColor === getComputedStyle(document.body).backgroundColor, Math.abs(a.left - b.left) + Math.abs(a.top - b.top) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) < 1, c.inert]; }));
    await p.evaluate(() => document.getAnimations().forEach(a => a.finish())); await p.waitForFunction(() => !document.querySelector('.before, .spreading')); return now; };
  assert.deepEqual(await press(0, 'select'), [['mine', '', 1, true, true, true]]); assert.deepEqual(await press(1, 'move'), [['', 'mine', 1, true, true, true], ['mine', '', 1, true, true, true]]); assert.deepEqual(await press(1, 'clear'), [['', 'mine', 1, true, true, true]]);
  // Two quick presses leave no copy behind, and people who prefer less motion see the change at once.
  await pick(p, 2).click(); await pick(p, 2).click(); await p.waitForFunction(() => !document.querySelector('.before, .spreading')); assert.equal(await row(2).getAttribute('data-a'), '');
  await p.emulateMedia({ reducedMotion: 'reduce' }); await pick(p, 2).click(); assert.equal(await p.locator('.before').count(), 0); assert.equal(await row(2).getAttribute('data-a'), 'mine');
});
test('no page errors', () => assert.deepEqual(errors, []));
