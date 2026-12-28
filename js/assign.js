// How the times of a preference ranking are shared out. No DOM and no database, so it can be unit tested.
// A person is a list with a rank for each time: 1 for the first choice, and null for a time they cannot attend.
const X = null;
export const METHODS = {
  fit: ['Optimal overall allocation', 'Keeps everyone as close to their first choice as possible. Two second choices are preferred to a first and a third.', 'Gives a balanced result for the group as a whole.'],
  first: ['First-choice maximisation', 'Gives as many people as possible their first choice, then their second, and so on.', 'Gives many first choices. Some people may receive a low choice.'],
  fair: ['Equitable allocation', 'Keeps the lowest choice that anyone receives as high as possible.', 'Avoids very low choices. Fewer people may receive their first choice.'],
  served: ['Order of response', 'In the order of the latest responses, each person receives their highest choice that still has space.', 'Rewards early responses. Late respondents may be left without a time.'],
  draw: ['Random order', 'The same as order of response, but the order is drawn at random.', 'Gives early and late respondents the same chance. Someone may be left without a time.'],
};
export const byTurn = method => ['served', 'draw'].includes(method);

/**
 * Minimum-cost maximum flow by successive shortest paths: first as many people as possible, then the lowest total cost.
 * `cost(person, slot)` is a BigInt, or null if the person cannot have that time. Gives the slot index, or null, for each person.
 */
function flow(people, spaces, cost) {
  const S = 0, P = 1, T0 = 1 + people.length, T = T0 + spaces.length, g = Array.from({ length: T + 1 }, () => []);
  const add = (a, b, cap, c) => { g[a].push({ to: b, cap, c, rev: g[b].length }); g[b].push({ to: a, cap: 0, c: -c, rev: g[a].length - 1 }); };
  people.forEach((p, i) => { add(S, P + i, 1, 0n); spaces.forEach((_, j) => { const c = cost(p, j); if (c !== X) add(P + i, T0 + j, 1, c); }); });
  spaces.forEach((n, j) => add(T0 + j, T, n, 0n));
  for (;;) {
    const d = Array(T + 1).fill(null), via = [], waits = Array(T + 1).fill(false), queue = [S]; d[S] = 0n;
    for (let k = 0; k < queue.length; k++) {
      const a = queue[k]; waits[a] = false;
      g[a].forEach((e, i) => { if (!e.cap) return; const x = d[a] + e.c; if (d[e.to] === null || x < d[e.to]) { d[e.to] = x; via[e.to] = [a, i]; if (!waits[e.to]) { waits[e.to] = true; queue.push(e.to); } } });
    }
    if (d[T] === null) break;
    for (let v = T; v !== S;) { const [a, i] = via[v], e = g[a][i]; e.cap--; g[v][e.rev].cap++; v = a; }
  }
  return people.map((_, i) => { const e = g[P + i].find(e => e.to >= T0 && e.to < T && !e.cap); return e ? e.to - T0 : null; });
}

/** `spaces` holds the number of people that fit at each time, or Infinity. `people` are in the order in which they responded. */
export function assign(people, spaces, method, seed = 1) {
  const top = Math.max(1, ...people.flat()), all = cost => flow(people, spaces, (p, j) => (p[j] === X ? X : cost(BigInt(p[j]))));
  const given = got => got.filter(x => x !== null).length;
  if (byTurn(method)) {
    const turn = people.map((_, i) => i), room = [...spaces], got = people.map(() => null); let q = seed % 2147483646 + 1;
    if (method === 'draw') for (let i = turn.length - 1; i > 0; i--) { q = (q * 48271) % 2147483647; const k = q % (i + 1); [turn[i], turn[k]] = [turn[k], turn[i]]; }
    for (const i of turn) { const j = spaces.map((_, j) => j).filter(j => room[j] > 0 && people[i][j] !== X).sort((a, b) => people[i][a] - people[i][b])[0]; if (j !== undefined) { room[j]--; got[i] = j; } }
    return got;
  }
  // One first choice more always outweighs any number of lower ones, which needs whole numbers of any size.
  if (method === 'first') { const big = BigInt(people.length + 1), t = BigInt(top); return all(k => big ** t - big ** (t - k)); }
  if (method === 'fair') {
    const most = given(all(() => 0n)), upTo = low => flow(people, spaces, (p, j) => (p[j] === X || p[j] > low ? X : BigInt((p[j] - 1) ** 2)));
    let a = 1, b = top; while (a < b) { const mid = (a + b) >> 1; given(upTo(mid)) === most ? b = mid : a = mid + 1; }
    return upTo(a);
  }
  return all(k => (k - 1n) ** 2n);
}
