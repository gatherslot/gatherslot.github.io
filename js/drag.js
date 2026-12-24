// Moving cards by hand. Everything on screen is placed once per frame, from measurements taken when the card was
// picked up. Nothing is measured or rebuilt while it moves, which is what makes a drag jump on a phone.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let active = false;
/** On an iPhone the page would scroll along under the finger without this. */
export const holdPage = el => el.addEventListener('touchmove', e => { if (active) e.preventDefault(); }, { passive: false });

/** Whatever changes place in `change` glides there from where it was. The card `landing` comes from the hand, at `from`, and lands with a small knock. */
export function glide(root, change, landing = null, from = null) {
  const cards = () => [...root.querySelectorAll('[data-card]')], old = new Map(cards().map(e => [e.dataset.card, e.getBoundingClientRect()]));
  change();
  if (calm.matches) return;
  const moves = cards().map(e => ({ e, a: e.dataset.card === landing && from ? from : old.get(e.dataset.card), b: e.getBoundingClientRect() }));
  for (const { e, a, b } of moves) {
    if (!a) continue;
    const x = a.left - b.left, y = a.top - b.top, lands = e.dataset.card === landing;
    if (Math.abs(x) + Math.abs(y) < 2 && !lands) continue;
    if (lands) e.classList.add('landing-card');
    e.animate(lands ? [{ transform: `translate(${x}px, ${y}px) scale(${from ? 1.03 : 1})`, easing: 'cubic-bezier(.5, 0, .9, .6)' }, { transform: 'scale(.97)', offset: 0.62 }, { transform: 'scale(1.012)', offset: 0.82 }, { transform: 'none' }]
      : [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: lands ? 300 : 200, easing: 'cubic-bezier(.2, .7, .3, 1)' }).onfinish = () => e.classList.remove('landing-card');
  }
}

/**
 * Lets the card under the pointer follow it. `start(scroll)` measures, `move(at)` hears where the card is, and
 * `drop(box)` gets its last place, or nothing if the drag was broken off. Heights are counted from the top of the
 * page, so that they stay right while it scrolls. With `lock` the card keeps to its column.
 */
export function lift(e, { lock = false, start, move, drop }) {
  if (active || e.button || !e.isPrimary) return;
  const card = e.target.closest('[data-card]'), dialog = card.closest('dialog'), scroller = dialog ?? document.scrollingElement;
  const box = card.getBoundingClientRect(), id = e.pointerId, x0 = e.clientX, y0 = e.clientY, most = Math.min(3, 700 / box.width);
  let x = x0, y = y0, ghost = null, frame = 0, last = 0, seen = x0, tilt = 0, grown = 0, armed = false, rest = 0, view;
  const at = () => { const left = box.left + (x - x0) * (lock ? 0.12 : 1), top = box.top + y - y0, down = scroller.scrollTop; return { left, top: top + down, bottom: top + down + box.height, middle: left + box.width / 2, x, y: y + down, screenTop: top }; };

  function tick(now) {
    const dt = Math.min(34, now - last || 16); last = now;
    // Near the top or bottom the page scrolls, slowly at first. Not before the card has been moved that way, or it would run off at once.
    const edge = Math.min(64, (view.bottom - view.top) * 0.12), depth = y < view.top + edge ? (y - view.top - edge) / edge : y > view.bottom - edge ? (y - view.bottom + edge) / edge : 0;
    if (!depth || (y - y0) * depth > 24) armed = true;
    if (armed && depth) { rest += Math.max(-1, Math.min(1, depth)) * Math.abs(Math.max(-1, Math.min(1, depth))) * 0.8 * dt; const whole = Math.trunc(rest); if (whole) { scroller.scrollTop += whole; rest -= whole; } }
    grown += (1 - grown) * Math.min(1, dt / 60);
    tilt += ((lock ? 0.8 : 1.2 + Math.max(-most, Math.min(most, ((x - seen) / dt) * 5))) - tilt) * Math.min(1, dt / 130); seen = x;
    const p = at();
    ghost.style.transform = `translate3d(${p.left - box.left}px, ${p.screenTop - box.top}px, 0) scale(${1 + 0.03 * grown}) rotate(${calm.matches ? 0 : tilt * grown}deg)`;
    move(p, ghost);
    frame = requestAnimationFrame(tick);
  }
  function follow(m) {
    if (m.pointerId !== id) return;
    x = m.clientX; y = m.clientY;
    if (ghost || Math.hypot(x - x0, y - y0) < 5) return;
    active = true; start(scroller.scrollTop);
    const r = dialog?.getBoundingClientRect(); view = { top: Math.max(0, r?.top ?? 0), bottom: Math.min(innerHeight, r?.bottom ?? innerHeight) };
    ghost = card.cloneNode(true); delete ghost.dataset.card; ghost.classList.add('ghost'); ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    (dialog ?? document.body).append(ghost); document.body.classList.add('dragging'); card.classList.add('lifted');
    frame = requestAnimationFrame(tick);
  }
  function end(m) {
    if (m.pointerId !== id) return;
    for (const [k, f] of Object.entries(on)) removeEventListener(k, f);
    if (!ghost) return;
    cancelAnimationFrame(frame); const p = at(), done = m.type === 'pointerup'; if (done) move(p, ghost);
    ghost.remove(); card.classList.remove('lifted'); document.body.classList.remove('dragging'); active = false;
    // The press that ends a drag is not a press on the button underneath.
    const eat = c => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true), 30);
    drop(done ? { left: p.left, top: p.screenTop } : null);
  }
  const on = { pointermove: follow, pointerup: end, pointercancel: end };
  for (const [k, f] of Object.entries(on)) addEventListener(k, f);
}
