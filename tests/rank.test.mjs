// Preference rankings in Chromium: the demo, each of the five layouts, dragging by touch, results and downloads.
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
const phone = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true };
const page = async (o = { viewport: { width: 1200, height: 900 } }) => {
  const c = await browser.newContext({ timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true, ...o }), p = await c.newPage(); p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); p.on('dialog', d => d.accept()); return p;
};
const shot = (p, n, fullPage = true) => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage });
const settled = p => p.waitForFunction(() => !document.getAnimations().some(a => a.effect.target?.dataset?.card));
const fits = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the screen');
const send = async (p, name) => { await p.getByLabel('Your name').fill(name); await p.getByRole('button', { name: 'Review response' }).click(); await p.getByRole('heading', { name: 'Review your response' }).waitFor(); };
const confirm = async p => { await p.getByRole('button', { name: 'Submit response' }).click(); await p.getByText('has been saved').waitFor(); };
const layout = async name => { await org.getByRole('link', { name: 'Edit times and details' }).click(); await org.getByRole('radio', { name: new RegExp(`^${name}`) }).check(); await org.getByRole('button', { name: 'Save changes' }).click(); await org.getByText(`People rank with “${name}”`).waitFor(); };
const row = name => org.locator('.grid tbody tr', { hasText: name }).locator('td').evaluateAll(l => l.slice(0, 5).map(e => e.querySelector('b').textContent));
const middle = async l => { const b = await l.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
async function touch(p, from, to, { steps = 40, wobble = 0, hold } = {}) {
  const c = await p.context().newCDPSession(p), go = (type, ...touchPoints) => c.send('Input.dispatchTouchEvent', { type, touchPoints }), a = await middle(from), z = to.x === undefined ? await middle(to) : to;
  await go('touchStart', a);
  for (let i = 1; i <= steps; i++) { await go('touchMove', { x: a.x + (z.x - a.x) * i / steps + (i % 2 ? wobble : -wobble), y: a.y + (z.y - a.y) * i / steps + (i % 3 - 1) * wobble }); await p.waitForTimeout(8); }
  await hold?.(y => go('touchMove', { x: z.x, y })); await go('touchEnd'); await settled(p);
}

before(async () => {
  server = createServer((q, r) => { try { const d = readFileSync('.' + q.url.split('?')[0].replace(/\/$/, '/index.html')); r.writeHead(200, { 'content-type': types[extname(q.url.split('?')[0]) || '.html'] ?? 'text/plain' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

test('organiser tries the demo and sets up a ranking', async () => {
  org = await page(); await org.goto(`${base}?emulator=rae#/signin`); await org.getByRole('button', { name: /Sign in with Google/ }).click(); await org.getByRole('link', { name: 'New poll' }).click();
  assert.equal(await org.locator('.rankings').isVisible(), false); await org.getByRole('radio', { name: /^Preference ranking/ }).check(); assert.equal(await org.locator('.ranking-choice').count(), 5); await shot(org, 'r0-editor');
  for (const name of ['Numbered list', 'Sortable list', 'Ranking board', 'Numbered calendar', 'Top three']) {
    await org.getByRole('button', { name: `Try ${name}` }).click(); const d = org.locator('dialog'); await d.getByRole('heading', { name: `Demo: ${name}` }).waitFor(); await shot(org, `r1-demo-${name}`, false);
    if (name === 'Ranking board') { await d.locator('.card.open .card-time').nth(3).click(); await settled(org); await shot(org, 'r1-demo-used', false); }
    // A card in the hand has to show above the dialog, and pressing or dropping it works there too.
    if (name === 'Sortable list') { const a = await middle(d.locator('.sort-item .dots6').nth(2)), z = await middle(d.locator('.sort-item .dots6').nth(0)); await org.mouse.move(a.x, a.y); await org.mouse.down(); await org.mouse.move(z.x, z.y - 12, { steps: 12 }); await org.waitForTimeout(150); assert.equal(await d.locator('.ghost').count(), 1); await org.mouse.up(); await settled(org); assert.equal(await d.locator('.sort-item').first().getAttribute('data-id'), 'c'); }
    await d.getByRole('button', { name: 'Organiser view' }).click(); assert.equal(await d.locator('.score li').count(), 5); assert.equal(await d.locator('tbody tr').count(), name === 'Ranking board' || name === 'Sortable list' ? 4 : 3); if (name === 'Ranking board') await shot(org, 'r1-demo-results', false);
    if (name === 'Top three') await d.getByRole('button', { name: 'Close' }).click(); else await d.getByRole('button', { name: /^Use / }).click(); await d.waitFor({ state: 'detached' });
  }
  assert.ok(await org.getByRole('radio', { name: /^Numbered calendar/ }).isChecked()); await org.getByRole('radio', { name: /^Numbered list/ }).check();
  await org.getByLabel('Title').fill('Reading group');
  for (const [d, a, b] of [['05', '09:00', '10:00'], ['05', '14:00', '16:00'], ['06', '11:00', '12:00'], ['07', '09:00', '11:00'], ['07', '13:00', '14:00']]) { await org.getByLabel('Date', { exact: true }).fill(`2027-07-${d}`); await org.getByLabel('Start', { exact: true }).fill(a); await org.getByLabel('End', { exact: true }).fill(b); await org.getByRole('button', { name: 'Add time' }).click(); }
  await org.getByRole('button', { name: 'Save and get link' }).click(); link = await org.getByLabel('Link to share').inputValue(); await org.getByText('People rank with “Numbered list”').waitFor();
});
test('numbered list, and changing an answer later', async () => {
  const p = await page(phone), time = i => p.locator('.choose-rank').nth(i), nums = async () => (await p.locator('.rank-row .place').allInnerTexts()).join(); await p.goto(link); await time(0).waitFor(); await shot(p, 'r2-list-empty'); await fits(p);
  await p.getByRole('button', { name: 'Review response' }).click(); await p.getByText('Rank at least one time first.').waitFor();
  for (const i of [3, 1, 0]) await time(i).tap(); assert.equal(await nums(), '3,2,,1,'); await time(1).tap(); assert.equal(await nums(), '2,,,1,'); await time(1).tap(); assert.equal(await nums(), '2,3,,1,');
  await p.locator('.cant').nth(2).tap(); await p.getByRole('button', { name: /^Add a reason for Tuesday/ }).tap(); await p.keyboard.type('Dentist'); await p.getByRole('button', { name: /^Add a reason for Wednesday/ }).tap(); await p.keyboard.type('In the building already');
  // Colours: the first choice is the strongest, and it follows the answer colours at once.
  const fill = i => p.locator('.rank-row .place').nth(i).evaluate(e => getComputedStyle(e).backgroundColor); assert.equal(await fill(3), 'rgb(23, 128, 61)'); assert.notEqual(await fill(0), await fill(3));
  await p.locator('.sets').tap(); assert.equal(await fill(3), 'rgb(26, 102, 184)'); for (let i = 0; i < 4; i++) await p.locator('.sets').tap(); await p.waitForFunction(() => !document.querySelector('.sets .flip'));
  await p.evaluate(() => { window.turns = 0; addEventListener('animationstart', e => { if (e.target.closest('.sets')) turns++; }, true); }); await time(4).tap(); await time(4).tap(); assert.equal(await p.evaluate(() => turns), 0);
  await shot(p, 'r2-list'); await send(p, 'Lu'); await p.getByText('1 time has no number and counts as no preference.').waitFor(); await shot(p, 'r2-check'); await confirm(p);
  await p.goto(base); await p.goto(link); await time(0).waitFor(); assert.equal(await nums(), '2,3,,1,'); assert.equal(await p.locator('input.why').count(), 2);
});
test('sortable list by touch does not jump', async () => {
  await layout('Sortable list'); const p = await page(phone); await p.goto(link); const grip = i => p.locator('.sort-item .grip').nth(i), ids = () => p.locator('.sort-item .time').allInnerTexts(); await grip(0).waitFor(); await fits(p); await shot(p, 'r3-sort');
  const before = await ids(); await p.evaluate(() => scrollTo(0, 420)); await p.waitForTimeout(100);
  // Look at every frame while an unsteady finger carries the last time to the top of the screen, where the page has to scroll along.
  await p.evaluate(() => { window.seen = []; let finger = null; addEventListener('pointermove', e => { finger = e.clientY; }, true); (function look() { const g = document.querySelector('.ghost'); if (g) { const b = g.getBoundingClientRect(); seen.push({ n: +g.querySelector('.place').textContent, scroll: scrollY, off: (b.top + b.bottom) / 2 - finger, tall: document.documentElement.scrollHeight }); } requestAnimationFrame(look); })(); });
  await touch(p, grip(4), { x: 60, y: 14 }, { wobble: 2, steps: 60, hold: async () => { await p.waitForFunction(() => document.querySelector('.ghost .place').textContent === '1'); await shot(p, 'r3-sort-drag', false); } });
  const seen = await p.evaluate(() => window.seen), numbers = seen.map(s => s.n).filter((n, i, l) => n !== l[i - 1]); assert.ok(seen.length > 20);
  assert.deepEqual(numbers, [5, 4, 3, 2, 1], 'each place once, never back'); assert.equal(new Set(seen.map(s => s.tall)).size, 1, 'the page keeps its height');
  const offs = seen.slice(3).map(s => s.off); assert.ok(Math.max(...offs) - Math.min(...offs) < 22, `the card stays under the finger: ${Math.min(...offs)} to ${Math.max(...offs)}`);
  const jumps = seen.slice(1).map((s, i) => seen[i].scroll - s.scroll); assert.ok(jumps.every(j => j >= 0 && j <= 34), `scrolls one way in small steps: ${Math.max(...jumps)}`);
  assert.deepEqual(await ids(), [before[4], ...before.slice(0, 4)]); assert.equal(await p.locator('.ghost').count(), 0);
  // A drag that is broken off changes nothing, and the arrows and Can't attend work.
  await grip(0).scrollIntoViewIfNeeded(); const c = await p.context().newCDPSession(p), a = await middle(grip(0)); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] }); for (const d of [10, 60, 120]) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x, y: a.y + d }] }); await p.waitForTimeout(80); await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); await settled(p); assert.deepEqual(await ids(), [before[4], ...before.slice(0, 4)]);
  await p.getByRole('button', { name: /up$/ }).nth(3).tap(); await settled(p); await p.locator('.sort-item .cant').last().tap(); await settled(p); assert.equal(await p.locator('.sort-item').count(), 4); assert.equal(await p.locator('.rank-row.out').count(), 1); await shot(p, 'r3-sort-done');
  await send(p, 'Sol'); assert.equal(await p.locator('.missed').count(), 0); await confirm(p);
  const lazy = await page(); await lazy.goto(link); await lazy.locator('.sort-item').first().waitFor(); await shot(lazy, 'r3-sort-wide'); await send(lazy, 'Lazy'); await lazy.getByText('You have not moved anything').waitFor();
});
test('ranking board by touch, mouse and press', async () => {
  await layout('Ranking board'); const p = await page(phone); await p.goto(link); const pool = i => p.locator('.card.open').nth(i), order = async q => (await q.locator('.spot').evaluateAll(l => l.map(e => e.querySelector('.when, .card-time')?.innerText.replace(/\s+/g, ' ').slice(0, 15).trim() ?? '-'))).filter(x => x !== '-'); await pool(0).waitFor(); await fits(p); await shot(p, 'r4-board');
  await pool(3).locator('.card-time').tap(); await settled(p); await p.locator('.pool').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top - 90));
  await touch(p, pool(0).locator('.handle'), p.locator('.spot').nth(0), { hold: async () => { await p.locator('.spot.target').waitFor(); await shot(p, 'r4-board-drag', false); } }); assert.deepEqual(await order(p), ['Mon 5 Jul 09:00', 'Wed 7 Jul 09:00']);
  // Over a later empty place, the first empty one lights up.
  await touch(p, pool(0).locator('.handle'), p.locator('.spot').nth(4), { hold: async () => assert.equal(await p.locator('.spot.target').getAttribute('data-k'), '2') }); assert.equal((await order(p)).length, 3);
  await pool(0).locator('.no').tap(); await settled(p); assert.equal(await p.locator('.card.out').count(), 1); await shot(p, 'r4-board-done'); await send(p, 'Kim'); await confirm(p);
  const w = await page(); await w.goto(link); await w.locator('.card.open').first().waitFor(); await w.locator('.cannot').scrollIntoViewIfNeeded(); const a = await middle(w.locator('.card.open').nth(1)), z = await middle(w.locator('.cannot')); await w.mouse.move(a.x, a.y); await w.mouse.down(); await w.mouse.move(z.x, z.y, { steps: 10 }); await w.waitForTimeout(60); await w.mouse.up(); await settled(w); assert.equal(await w.locator('.card.out').count(), 1);
  await w.locator('.card.out .card-time').click(); await settled(w); assert.equal(await w.locator('.card.open').count(), 5); await w.locator('.card.open .card-time').first().focus(); await w.keyboard.press('Enter'); await settled(w); assert.equal((await order(w)).length, 1); await shot(w, 'r4-board-wide');
});
test('numbered calendar stays where it is', async () => {
  await layout('Numbered calendar'); const p = await page({ ...phone, viewport: { width: 320, height: 640 } }); await p.goto(link); const block = i => p.locator('.ev-main').nth(i); await block(0).waitFor(); await fits(p);
  for (const i of [3, 0, 1]) await block(i).tap(); await p.locator('.ev .no').nth(2).tap(); assert.deepEqual((await p.locator('.ev .num').allInnerTexts()).map(t => t.trim()), ['2', '3', '', '1', '']); assert.equal(await p.locator('.line').count(), 4);
  await block(1).tap(); assert.equal(await p.locator('.ev[data-a=r]').count(), 2); await p.getByRole('button', { name: /^Add a reason for Tuesday/ }).tap(); await p.keyboard.type('School run'); await shot(p, 'r5-calendar'); await send(p, 'Cal'); await confirm(p);
  const w = await page(); await w.goto(link); await w.locator('.ev-main').nth(3).click(); await w.locator('.ev-main').nth(0).click(); await shot(w, 'r5-calendar-wide');
});
test('top three, and someone who answered with more', async () => {
  await layout('Top three'); const p = await page(phone); await p.goto(link); const pool = i => p.locator('.card.open').nth(i); await pool(0).waitFor(); await fits(p); await shot(p, 'r6-podium');
  for (const i of [3, 1]) { await pool(i).locator('.card-time').tap(); await settled(p); } await p.locator('.steps').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top - 90)); await touch(p, pool(0).locator('.handle'), p.locator('.s1'));
  const steps = async () => Promise.all([1, 2, 3].map(async n => (await p.locator(`.s${n} .card-time`).innerText()).replace(/\s+/g, ' ').slice(0, 15))); assert.deepEqual(await steps(), ['Mon 5 Jul 09:00', 'Wed 7 Jul 09:00', 'Mon 5 Jul 14:00']);
  await pool(0).locator('.card-time').tap(); await p.getByText('Your top three is full.').waitFor(); await touch(p, pool(0).locator('.handle'), p.locator('.s1')); assert.deepEqual(await steps(), ['Tue 6 Jul 11:00', 'Mon 5 Jul 09:00', 'Wed 7 Jul 09:00']);
  await shot(p, 'r6-podium-done'); await send(p, 'Top'); assert.equal(await p.locator('.missed').count(), 0); await confirm(p);
});
test('results, downloads and a person added by the organiser', async () => {
  await layout('Numbered list'); assert.deepEqual(await row('Lu'), ['2nd', '3rd', 'Can’t attend', '1st', '–']); assert.deepEqual(await row('Top'), ['2nd', '–', '1st', '3rd', '–']); assert.deepEqual(await row('Cal'), ['2nd', '–', 'Can’t attend', '1st', '–']);
  await org.getByText('In the building already').waitFor(); assert.match(await org.locator('.score li').first().innerText(), /Mon 5 Jul\s+09:00[\s\S]*21 points\. 1 first choice, everyone can attend/);
  await org.getByRole('button', { name: 'Add a person' }).click(); const d = org.locator('dialog'); await d.locator('.choose-rank').nth(4).click(); await d.locator('input').first().fill('Added'); await d.getByRole('button', { name: 'Save' }).click(); await org.getByText('6 responses', { exact: true }).waitFor(); assert.deepEqual(await row('Added'), ['–', '–', '–', '–', '1st']);
  const get = async n => { const [f] = await Promise.all([org.waitForEvent('download'), org.getByRole('button', { name: n }).click()]); return f.path(); };
  const csv = readFileSync(await get('Download CSV'), 'utf8'); assert.match(csv, /Lu,2,3,Can’t attend,1,,Dentist,In the building already,/); assert.match(csv, /Reason: Tue, 6 Jul 2027/); assert.match(csv, /\r\nPoints,/);
  const xml = execFileSync('unzip', ['-p', await get('Download Excel')], { encoding: 'utf8', maxBuffer: 1e8 }); assert.equal((xml.match(/<cfRule /g) ?? []).length, 6); assert.match(xml, /<formula>1<\/formula>/);
  await shot(org, 'r7-results'); await org.getByText('Announce a time (optional)').click(); await org.locator('.choose input').first().check(); await org.getByRole('button', { name: 'Save choice' }).click(); await org.getByText('Add to calendar', { exact: true }).first().waitFor();
  await org.getByRole('button', { name: 'Show answers to respondents' }).click(); await org.getByRole('button', { name: 'Hide answers' }).waitFor(); await org.getByRole('button', { name: 'Close now' }).click(); await org.getByText('Closed', { exact: true }).waitFor();
  const p = await page(phone); await p.goto(link); await p.getByText('This poll is closed').waitFor(); await p.getByText('Dentist').waitFor(); assert.equal(await p.locator('.choose-rank').count(), 0); await fits(p);
});
test('text on every shade can be read, in light and dark and in all sets', async () => {
  const p = await page(); await p.goto(base); const worst = await p.evaluate(async () => {
    const { shade } = await import('./js/display.js'), light = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0), all = [];
    for (const t of ['light', 'dark']) for (const s of ['standard', 'deutan', 'protan', 'tritan', 'grey']) for (const n of [3, 5, 8, 20]) for (let r = 1; r <= n; r++) { const [a, b] = shade(r, n, t, s).map(light); all.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); }
    return Math.min(...all);
  }); assert.ok(worst >= 4.5, String(worst)); assert.deepEqual(errors, []);
});
