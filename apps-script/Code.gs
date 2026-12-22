/**
 * GatherSlot mail script. It runs in the site owner's Google account every five minutes and
 * sends notifications, invitations and reminders, then deletes polls that have expired.
 * It has no web address, so nobody can call it from outside. Run setup() once by hand.
 */
var PROJECT = 'gatherslot';
// Links in emails use the address the poll was made on, but only if it is one of these.
var SITES = ['https://gatherslot.github.io/', 'https://kurtmarais.github.io/gatherslot/'];
var BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';

function setup() {
  // Stop here with a readable error if the database cannot be reached.
  if (!call('get', '/polls?pageSize=1')) throw new Error('No Firestore database found in the project ' + PROJECT + '.');
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
  tick();
  console.log('Ready. Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function tick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    [sendQueue, sendReminders, sendDeadlineNotices, deleteExpired].forEach(function (job) {
      try { job(); } catch (e) { console.error(job.name + ': ' + e); }
    });
  } finally { lock.releaseLock(); }
}

// ---- Jobs

function sendQueue() {
  var groups = {};
  find('queue', null, null, 300).forEach(function (q) {
    var key = q.data.pollId + ' ' + q.data.kind;
    (groups[key] = groups[key] || []).push(q);
  });
  // Notifications first. Invitations then use whatever Google's daily allowance has left.
  Object.keys(groups).sort(function (a, b) { return / response$/.test(b) - / response$/.test(a); }).forEach(function (key) {
    var items = groups[key], pollId = items[0].data.pollId, kind = items[0].data.kind;
    try {
      var poll = read('polls/' + pollId), settings = poll && read('polls/' + pollId + '/private/settings');
      var done = !poll || !settings || (kind === 'response' ? tellOrganiser(pollId, poll.data, settings.data, items) : mailInvitees(pollId, poll.data, settings.data, kind, new Date(items[0].data.at).getTime()));
      // Unsent work stays in the queue for the next run or the next day.
      if (done) items.forEach(function (q) { remove(q.path, q.updateTime); });
    } catch (e) { console.error(key + ': ' + e); }
  });
}

function tellOrganiser(pollId, poll, settings, items) {
  if (settings.webhook && /^https:\/\/hooks\.zapier\.com\//.test(settings.webhook)) {
    try {
      UrlFetchApp.fetch(settings.webhook, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({ event: 'responses', pollId: pollId, title: poll.title, count: items.length, link: site(poll) + '#/m/' + pollId }) });
    } catch (e) { console.error('Zapier: ' + e); }
  }
  if (!settings.notify) return true;
  if (MailApp.getRemainingDailyQuota() < 1) return false;
  var names = items.slice(0, 50).map(function (q) {
    var r = read('polls/' + pollId + '/responses/' + q.path.split('_').pop());
    return r ? '- ' + line(r.data.name) : null;
  }).filter(Boolean);
  var n = items.length;
  send(settings.email, (n === 1 ? 'New response: ' : n + ' new responses: ') + line(poll.title),
    'New or changed ' + (n === 1 ? 'response' : 'responses') + ' to "' + line(poll.title) + '":\n\n' + names.join('\n') +
    (n > 50 ? '\n- and ' + (n - 50) + ' more' : '') + '\n\nSee the results: ' + site(poll) + '#/m/' + pollId);
  return true;
}

/** Emails everyone still due since the given request. Returns false if Google's daily allowance ran out first. */
function mailInvitees(pollId, poll, settings, kind, since) {
  var log = read('polls/' + pollId + '/private/mail');
  var sent = (log && log.data.sent) || {}, extra = (log && log.data[kind]) || {};
  var answered = {};
  if (kind === 'reminder') list('polls/' + pollId + '/responses').forEach(function (r) { if (r.data.invite) answered[r.data.invite] = true; });
  var to = settings.invitees.filter(function (i) {
    if (kind === 'invite') return !sent[i.token];
    // People already emailed for this request are skipped when a large list continues the next day.
    return !answered[i.token] && !(extra[i.token] >= since);
  });
  var who = line(poll.organiser || 'The organiser'), title = line(poll.title), complete = true;
  for (var k = 0; k < to.length; k++) {
    if (MailApp.getRemainingDailyQuota() < 1) { complete = false; break; }
    var link = site(poll) + '#/p/' + pollId + '/' + to[k].token;
    var deadline = poll.deadline ? '\nPlease answer by ' + when(poll.deadline, poll.timezone) + '.' : '';
    var final = poll.slots.filter(function (s) { return poll.finalIds.indexOf(s.id) >= 0; }).map(function (s) { return '- ' + slotText(s, poll.timezone); }).join('\n');
    var text = {
      invite: ['Invitation: ' + title, who + ' (' + settings.email + ') would like to know which times suit you for "' + title + '".' + deadline + '\n\nAnswer here, no account needed: ' + link],
      reminder: ['Reminder: ' + title, who + ' (' + settings.email + ') is still waiting for your answer to "' + title + '".' + deadline + '\n\nAnswer here, no account needed: ' + link],
      final: ['Time chosen: ' + title, who + ' (' + settings.email + ') has chosen a time for "' + title + '":\n\n' + final + '\n\nDetails and calendar file: ' + link],
    }[kind];
    try { send(to[k].email, text[0], text[1], settings.email); } catch (e) { console.error('Address skipped: ' + e); }
    if (kind === 'invite') sent[to[k].token] = Date.now(); else extra[to[k].token] = Date.now();
    var record = { sent: sent }; if (kind !== 'invite') record[kind] = extra;
    write('polls/' + pollId + '/private/mail', record);
  }
  return complete;
}

function sendReminders() {
  find('polls', 'remindAt', Date.now(), 50).forEach(function (p) {
    var id = p.path.split('/').pop(), settings = read(p.path + '/private/settings');
    var open = !p.data.closed && p.data.deadline > Date.now();
    if (!open || !settings || !settings.data.reminders || mailInvitees(id, p.data, settings.data, 'reminder', p.data.remindAt)) write(p.path, { remindAt: 0 });
  });
}

function sendDeadlineNotices() {
  find('polls', 'deadlineMailAt', Date.now(), 50).forEach(function (p) {
    var id = p.path.split('/').pop(), settings = read(p.path + '/private/settings');
    if (settings && settings.data.notify) {
      if (MailApp.getRemainingDailyQuota() < 1) return;
      send(settings.data.email, 'Deadline passed: ' + line(p.data.title), '"' + line(p.data.title) + '" no longer takes answers.\n\nSee the results and choose a time: ' + site(p.data) + '#/m/' + id);
    }
    write(p.path, { deadlineMailAt: 0 });
  });
}

function deleteExpired() {
  find('polls', 'expireAt', Date.now(), 20).forEach(function (p) {
    ['responses', 'claims', 'private'].forEach(function (c) { list(p.path + '/' + c).forEach(function (d) { remove(d.path); }); });
    remove(p.path);
  });
}

// ---- Email text

function site(poll) { return SITES.indexOf(poll.site) >= 0 ? poll.site : SITES[0]; }

function send(to, subject, body, replyTo) {
  var options = { name: 'GatherSlot' };
  if (replyTo) options.replyTo = replyTo;
  MailApp.sendEmail(to, subject.slice(0, 200), body + '\n\n--\nSent by GatherSlot', options);
}
/** One line of plain text with web addresses taken out, so a title cannot carry a link to another site. */
function line(s) {
  return String(s).replace(/[\r\n\t]+/g, ' ').replace(/(https?:\/\/|www\.)\S+/gi, '[link removed]').replace(/([a-z0-9-])\.([a-z]{2,})(?=\/|\b)/gi, '$1. $2').slice(0, 150);
}
function when(ms, tz) { return Utilities.formatDate(new Date(ms), tz || 'UTC', 'EEE d MMM yyyy, HH:mm') + ' (' + (tz || 'UTC') + ')'; }
function slotText(s, tz) {
  if (s.allDay) return Utilities.formatDate(new Date(s.start), 'UTC', 'EEE d MMM yyyy') + ', whole day';
  return Utilities.formatDate(new Date(s.start), tz || 'UTC', 'EEE d MMM yyyy, HH:mm') + ' to ' + Utilities.formatDate(new Date(s.end), tz || 'UTC', 'HH:mm') + ' (' + (tz || 'UTC') + ')';
}

// ---- Firestore over REST

function call(method, path, body) {
  var res = UrlFetchApp.fetch(BASE + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT },
    payload: body ? JSON.stringify(body) : undefined,
  });
  var code = res.getResponseCode();
  if (code === 404) return null;
  if (code >= 300) throw new Error('Firestore ' + code + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || '{}');
}
function wrap(d) { return { path: d.name.split('/documents/')[1], data: decode({ mapValue: d }), updateTime: d.updateTime }; }
function read(path) { var d = call('get', '/' + path); return d && wrap(d); }
function list(path) {
  var out = [], token = '';
  do {
    var r = call('get', '/' + path + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : '')) || {};
    (r.documents || []).forEach(function (d) { out.push(wrap(d)); });
    token = r.nextPageToken;
  } while (token);
  return out;
}
/** Documents where 0 < field <= max, or simply the first documents if no field is given. */
function find(collection, field, max, limit) {
  var q = { from: [{ collectionId: collection }], limit: limit };
  if (field) q.where = { compositeFilter: { op: 'AND', filters: [['GREATER_THAN', 0], ['LESS_THAN_OR_EQUAL', max]].map(function (f) {
    return { fieldFilter: { field: { fieldPath: field }, op: f[0], value: { integerValue: String(f[1]) } } };
  }) } };
  return (call('post', ':runQuery', { structuredQuery: q }) || []).filter(function (r) { return r.document; }).map(function (r) { return wrap(r.document); });
}
/** Changes only the given top-level fields. */
function write(path, data) {
  var mask = Object.keys(data).map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&');
  return call('patch', '/' + path + '?' + mask, { fields: encode(data).mapValue.fields });
}
/** With a time, deletes only if nothing has changed since, so an answer edited mid-run is reported next time. */
function remove(path, updateTime) {
  var job = { delete: BASE.slice(BASE.indexOf('projects/')) + '/' + path };
  if (updateTime) job.currentDocument = { updateTime: updateTime };
  try { call('post', ':commit', { writes: [job] }); }
  catch (e) { if (!/FAILED_PRECONDITION|NOT_FOUND/.test(e)) throw e; }
}
function decode(v) {
  if ('mapValue' in v) { var o = {}, f = v.mapValue.fields || {}; Object.keys(f).forEach(function (k) { o[k] = decode(f[k]); }); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('nullValue' in v) return null;
  return v[Object.keys(v)[0]];
}
function encode(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(encode) } };
  if (typeof x === 'object') { var f = {}; Object.keys(x).forEach(function (k) { f[k] = encode(x[k]); }); return { mapValue: { fields: f } }; }
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  return { stringValue: String(x) };
}
