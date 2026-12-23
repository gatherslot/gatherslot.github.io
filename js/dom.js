/** h('div.card', { onclick }, 'text', node). Text is always inserted as text, never as HTML. */
export function h(spec, ...rest) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  const props = rest[0] && typeof rest[0] === 'object' && !(rest[0] instanceof Node) && !Array.isArray(rest[0]) ? rest.shift() : {};
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : el.style[p] = x;
    else if (['value', 'checked', 'disabled', 'selected'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...rest.flat(Infinity).filter(c => c != null && c !== false));
  return el;
}

let timer;
/** A short message at the bottom, or at the top when it would cover `source`, the button that was pressed. */
export function toast(text, source) {
  const t = document.getElementById('toast');
  t.classList.toggle('high', !!source && source.getBoundingClientRect().bottom > innerHeight - 170);
  t.textContent = text; t.classList.add('on');
  clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4000);
}

export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Runs an async action from a button, blocks double clicks and reports failures in plain words. */
export const act = fn => async e => {
  const b = e?.currentTarget;
  if (b) b.disabled = true;
  try { await fn(e); } catch (err) { console.error(err); toast(explain(err)); } finally { if (b) b.disabled = false; }
};

export function explain(e) {
  const c = String(e.code ?? '');
  if (c.includes('popup-blocked')) return 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.';
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return 'Sign-in was cancelled.';
  if (c.includes('unauthorized-domain')) return 'This web address is not on the Firebase list of authorised domains.';
  if (c.includes('operation-not-allowed') || c.includes('admin-restricted')) return 'This sign-in method is not switched on in Firebase.';
  if (c.includes('account-exists') || c.includes('credential-already')) return 'This address already has an account with another way to sign in. Use that one.';
  if (c.includes('email-already-in-use')) return 'This address already has an account. Sign in, or use “Forgot password”.';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'That email address and password do not match an account.';
  if (c.includes('weak-password') || c.includes('password-does-not-meet')) return 'That password is too easy to guess. Use at least 10 characters.';
  if (c.includes('invalid-email')) return 'That is not a complete email address.';
  if (c.includes('operation-not-allowed')) return 'This way to sign in is not switched on yet. Use another one.';
  if (/(expired|invalid)-action-code/.test(c)) return 'This link has expired or was already used. Ask for a new one on the sign-in page.';
  if (c.includes('user-disabled')) return 'This account has been switched off.';
  if (c.includes('auth/too-many-requests')) return 'Too many attempts. Wait a few minutes and try again.';
  if (c.includes('permission-denied')) return 'That was refused. The poll may have closed, or its settings may have changed. Reload the page.';
  if (c.includes('resource-exhausted') || c.includes('too-many-requests')) return 'The free daily limit has been reached. Try again later.';
  if (c.includes('unavailable') || c.includes('network')) return 'No connection to the database. Check your internet connection.';
  return e.message || 'Something went wrong.';
}
