/**
 * GatherSlot mail script. It runs in the site owner's Google account. Every minute it
 * sends what is waiting. Every five minutes it also sends reminders and deletes polls that have expired.
 * Once a day it adds a line to a private "GatherSlot usage" spreadsheet in that same account.
 * It has no web address, so nobody can call it from outside. Run setup() once by hand.
 */
var PROJECT = 'gatherslot';
// Links in emails use the address the poll was made on, but only if it is one of these.
var SITES = ['https://gatherslot.github.io/', 'https://kurtmarais.github.io/gatherslot/'];
var BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
var ACCOUNTS = 'https://identitytoolkit.googleapis.com/v1/projects/' + PROJECT + '/accounts';
// Account emails stop below this many emails left today, so new accounts cannot use up the invitations.
var KEEP = 40;
// Emails with the links of a poll, for a day: to one address, about one poll, and in total.
var LINKS = { each: 3, all: 30 };
// What fits in a free day. The owner gets an email once a day reaches WARN of either. Google shares its own database figures
// only with projects that have billing, so answers stand in for them: each costs about 10 reads, and 50 000 a day are free.
var FREE = { answers: 5000, emails: 100 }, WARN = 0.5;

function setup() {
  // Stop here with a readable error if the database cannot be reached.
  if (!call('get', '/polls?pageSize=1')) throw new Error('No Firestore database found in the project ' + PROJECT + '.');
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  // Google allows a personal account 90 minutes of runtime a day, so only the short job runs every minute.
  ScriptApp.newTrigger('sendWaiting').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
  // Shortly after midnight in California, when Firebase starts a new day.
  ScriptApp.newTrigger('daily').timeBased().everyDays(1).atHour(9).create();
  tick();
  daily();
  console.log('Ready. Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function sendWaiting() { runJobs([sendQueue], 1000); }
function tick() { runJobs([sendQueue, sendReminders, sendDeadlineNotices, deleteExpired], 30000); }
function daily() { runJobs([trackUsage], 30000); }

/** One run at a time, so nobody gets the same email twice. */
function runJobs(jobs, wait) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(wait)) return;
  try {
    jobs.forEach(function (job) {
      try { job(); } catch (e) { console.error(job.name + ': ' + e); }
    });
  } finally { lock.releaseLock(); }
}

// ---- Jobs

function sendQueue() {
  var groups = {};
  find('queue', null, null, 300).forEach(function (q) {
    if (q.data.kind === 'verify' || q.data.kind === 'reset') {
      try { accountMail(q); } catch (e) { console.error('Account email: ' + e); }
      return;
    }
    if (q.data.kind === 'links') {
      try { linksMail(q); } catch (e) { console.error('Links: ' + e); }
      return;
    }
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
      if (done && kind === 'response') count('answers', items.length);
    } catch (e) { console.error(key + ': ' + e); }
  });
}

/** Sends the link that confirms an address or sets a new password. */
function accountMail(q) {
  var reset = q.data.kind === 'reset';
  // After an hour the person has long used the button that sends Firebase's own email.
  if (Date.now() - new Date(q.data.at).getTime() > 3600000) return remove(q.path, q.updateTime);
  if (MailApp.getRemainingDailyQuota() <= KEEP) return;
  var who = reset ? { email: [q.data.email] } : { localId: [q.path.split('verify_').pop()] };
  var user = ((call('post', ':lookup', who, ACCOUNTS) || {}).users || [])[0];
  if (user && user.email && (reset ? mayReset(user.localId) : !user.emailVerified)) {
    var link = call('post', ':sendOobCode', { requestType: reset ? 'PASSWORD_RESET' : 'VERIFY_EMAIL', email: user.email, returnOobLink: true }, ACCOUNTS).oobLink;
    var mail = reset ? {
      text: 'Choose a new password for your GatherSlot account, ' + user.email + '.', more: 'The button works once.', button: 'Choose a new password',
      why: 'Someone, most likely you, asked for a new password. If it was not you, ignore this email and your password stays the same.',
    } : {
      text: 'Confirm this address to finish setting up your GatherSlot account.', button: 'Confirm my address',
      why: 'Someone, most likely you, used this address to sign in to GatherSlot. If it was not you, ignore this email and nothing happens.',
    };
    mail.link = SITES[0] + '?mode=' + (reset ? 'resetPassword' : 'verifyEmail') + '&oobCode=' + link.match(/[?&]oobCode=([^&]+)/)[1];
    send(user.email, reset ? 'Choose a new GatherSlot password' : 'Confirm your email address for GatherSlot', mail);
  }
  remove(q.path, q.updateTime);
}

/** Anyone can ask for a new password for any address, so each account gets at most three of these emails a day. */
function mayReset(uid) {
  var log = read('resets/' + uid), day = Date.now() - 86400000;
  var times = ((log && log.data.times) || []).filter(function (t) { return t > day; });
  if (times.length >= 3) return false;
  write('resets/' + uid, { times: times.concat(Date.now()) });
  return true;
}

/**
 * Sends organisers the links of their own poll. Without an account anyone can enter any address, so the email
 * holds nothing that they wrote, and there are limits. The request, with the address, is deleted afterwards.
 */
function linksMail(q) {
  if (Date.now() - new Date(q.data.at).getTime() > 86400000) return remove(q.path, q.updateTime);
  if (MailApp.getRemainingDailyQuota() <= KEEP) return;
  var id = q.data.pollId, poll = /^\w+$/.test(id) && read('polls/' + id), key = poll && poll.data.keyed && read('polls/' + id + '/private/key');
  if (poll && (!poll.data.keyed || key) && mayLinks(q.data.email, id)) {
    var p = poll.data, stage = /^\w+$/.test(p.stage || '') ? '/' + p.stage : '', guests = p.type !== 'cascade' || stage;
    try {
      send(q.data.email, 'The links of your GatherSlot poll', {
        text: p.keyed ? 'These are the links of a poll that was set up on GatherSlot without an account.' : 'These are the links of your poll "' + line(p.title) + '".',
        more: p.keyed ? 'The button holds the private link. Do not forward this email, because anyone with that link can see all answers and can edit or delete the poll.' : 'The button opens the poll after you sign in.',
        button: 'Manage the poll', link: site(p) + '#/m/' + id + (p.keyed ? '/' + key.data.key : ''),
        also: guests && { text: 'Link for respondents:', link: site(p) + '#/p/' + id + stage },
        why: 'Someone, most likely you, entered this address on GatherSlot to receive these links. If it was not you, ignore this email. No more follow unless someone asks for them again.',
      });
    } catch (e) { console.error('Links not sent: ' + e); }
  }
  remove(q.path, q.updateTime);
}

/** Counts the emails of a day per address and per poll. Addresses are kept only in scrambled form. */
function mayLinks(email, id) {
  var props = PropertiesService.getScriptProperties(), key = 'links ' + quotaDay(Date.now()), log = JSON.parse(props.getProperty(key) || '{}');
  var who = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email.trim().toLowerCase())).slice(0, 16);
  if ((log.all || 0) >= LINKS.all || (log[who] || 0) >= LINKS.each || (log[id] || 0) >= LINKS.each) return false;
  [who, id, 'all'].forEach(function (k) { log[k] = (log[k] || 0) + 1; });
  props.setProperty(key, JSON.stringify(log));
  return true;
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
    var r = read('polls/' + pollId + '/responses/' + (q.data.rid || q.path.split('_').pop()));
    return r ? '- ' + line(r.data.name) : null;
  }).filter(Boolean);
  var n = items.length;
  if (n > 50) names.push('- and ' + (n - 50) + ' more');
  send(settings.email, (n === 1 ? 'New response: ' : n + ' new responses: ') + line(poll.title), {
    text: 'New or changed ' + (n === 1 ? 'response' : 'responses') + ' to "' + line(poll.title) + '":', list: names,
    button: 'See the results', link: site(poll) + '#/m/' + pollId, why: OWN, stop: { text: 'Change the notifications', link: site(poll) + '#/edit/' + pollId },
  });
  return true;
}

/** Emails everyone still due since the given request. Returns false if Google's daily allowance ran out first. */
function mailInvitees(pollId, poll, settings, kind, since) {
  var log = read('polls/' + pollId + '/private/mail');
  var sent = (log && log.data.sent) || {}, extra = (log && log.data[kind]) || {};
  var answered = {};
  if (kind === 'reminder') list('polls/' + pollId + '/responses').forEach(function (r) { if (r.data.invite) answered[r.data.invite] = true; });
  var stopped = {};
  list('polls/' + pollId + '/private').forEach(function (d) { var m = d.path.match(/\/stop_(\w+)$/); if (m) stopped[m[1]] = true; });
  var to = settings.invitees.filter(function (i) {
    if (stopped[i.token]) return false;
    if (kind === 'invite') return !sent[i.token];
    // People already emailed for this request are skipped when a large list continues the next day.
    return !answered[i.token] && !(extra[i.token] >= since);
  });
  var who = line(poll.organiser || 'The organiser'), title = line(poll.title), complete = true;
  for (var k = 0; k < to.length; k++) {
    if (MailApp.getRemainingDailyQuota() < 1) { complete = false; break; }
    var link = site(poll) + '#/p/' + pollId + '/' + to[k].token;
    var deadline = poll.deadline ? 'Please answer by ' + when(poll.deadline, poll.timezone) + '. ' : '';
    var final = poll.slots.filter(function (s) { return poll.finalIds.indexOf(s.id) >= 0; }).map(function (s) { return '- ' + slotText(s, poll.timezone); });
    var from = who + ' (' + settings.email + ')';
    var text = {
      invite: { subject: who + ' asks when you are free: ' + title, text: from + ' would like to know which times suit you for "' + title + '".', more: deadline + 'You only need to give your name. There is no account to set up.', button: 'Choose your times' },
      reminder: { subject: 'Reminder: ' + who + ' asks when you are free: ' + title, text: from + ' is still waiting for your answer to "' + title + '".', more: deadline + 'You only need to give your name. There is no account to set up.', button: 'Choose your times' },
      final: { subject: 'Time chosen: ' + title, text: from + ' has chosen a time for "' + title + '":', list: final, button: 'See details and calendar file' },
    }[kind];
    text.link = link;
    text.why = from + ' entered your address on GatherSlot for this poll. Replies to this email go to them. If you were not expecting it, you can ignore it.';
    text.stop = { text: 'Stop emails about this poll', link: site(poll) + '#/stop/' + pollId + '/' + to[k].token };
    try { send(to[k].email, text.subject, text, settings.email); } catch (e) { console.error('Address skipped: ' + e); }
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
      send(settings.data.email, 'Poll closed: ' + line(p.data.title), {
        text: '"' + line(p.data.title) + '" has reached its closing date and no longer takes answers.', button: 'See the results', link: site(p.data) + '#/m/' + id, why: OWN, stop: { text: 'Change the notifications', link: site(p.data) + '#/edit/' + id },
      });
    }
    write(p.path, { deadlineMailAt: 0 });
  });
}

function deleteExpired() {
  find('polls', 'expireAt', Date.now(), 20).forEach(function (p) {
    ['responses', 'claims', 'private', 'tickets', 'people', 'tally', 'allocated', 'waiting', 'proposals'].forEach(function (c) { list(p.path + '/' + c).forEach(function (d) { remove(d.path); }); });
    remove(p.path);
  });
}

// ---- Usage tracker

/** Firebase counts its free allowance per day in California. */
function quotaDay(ms) { return Utilities.formatDate(new Date(ms), 'America/Los_Angeles', 'yyyy-MM-dd'); }

/** Adds yesterday to the spreadsheet: totals only, no names or addresses. */
function trackUsage() {
  var props = PropertiesService.getScriptProperties(), now = Date.now(), offset = Utilities.formatDate(new Date(now), 'America/Los_Angeles', 'Z');
  var end = Date.parse(quotaDay(now) + 'T00:00:00' + offset.slice(0, 3) + ':' + offset.slice(3)), start = end - 86400000, day = quotaDay(end - 43200000);
  var people = countPeople(start, end);
  var used = { answers: Number(props.getProperty('answers ' + day) || 0), emails: Number(props.getProperty('sent ' + day) || 0) };
  var top = used.answers / FREE.answers > used.emails / FREE.emails ? 'answers' : 'emails', share = used[top] / FREE[top];
  var sheet = usageSheet(props), page = sheet.getSheets()[0];
  // Running setup() again on the same day replaces the line instead of adding a second one.
  var row = props.getProperty('lastDay') === day && page.getLastRow() > 1 ? page.getLastRow() : page.getLastRow() + 1;
  var values = [day, people.organisers, people.respondents, people.fresh, people.active, used.answers, used.emails, share];
  page.getRange(row, 1, 1, values.length).setValues([values]);
  page.getRange(row, values.length).setNumberFormat('0%').setBackground(share >= 0.8 ? '#f4b6ae' : share >= WARN ? '#f9dc8c' : '#ffffff');
  props.setProperty('lastDay', day);
  ['sent ', 'answers ', 'links '].forEach(function (k) { props.deleteProperty(k + quotaDay(start - 43200000)); });
  console.log('Usage tracker: ' + sheet.getUrl());
  // At most one warning a week, so a busy period does not fill the inbox.
  if (share < WARN || now - Number(props.getProperty('warned') || 0) < 6.5 * 86400000 || MailApp.getRemainingDailyQuota() < 1) return;
  send(Session.getEffectiveUser().getEmail(), 'GatherSlot used ' + Math.round(share * 100) + '% of a free limit', {
    text: 'On ' + day + ', GatherSlot handled ' + used[top] + ' ' + top + '. About ' + FREE[top] + ' a day fit in the free limits.',
    more: 'This is the time to decide how to handle more use. ' + (people.organisers + people.respondents) + ' people have used the site so far.',
    button: 'See the usage tracker', link: sheet.getUrl(), why: 'You get this email because you run GatherSlot. It comes at most once a week.',
  });
  props.setProperty('warned', String(now));
}

/** Everyone with an account. Respondents have one without a name or address, tied to their browser. */
function countPeople(start, end) {
  var n = { organisers: 0, respondents: 0, fresh: 0, active: 0 }, token = '';
  do {
    var r = call('get', ':batchGet?maxResults=1000' + (token ? '&nextPageToken=' + encodeURIComponent(token) : ''), null, ACCOUNTS) || {};
    (r.users || []).forEach(function (u) {
      var made = Number(u.createdAt), seen = Math.max(made, Number(u.lastLoginAt) || 0, Date.parse(u.lastRefreshAt) || 0);
      if (u.email || (u.providerUserInfo || []).length) n.organisers++; else n.respondents++;
      if (made >= start && made < end) n.fresh++;
      if (seen >= end - 30 * 86400000) n.active++;
    });
    token = (r.users || []).length ? r.nextPageToken : '';
  } while (token);
  return n;
}

/** Adds to today's count. A failure here must never stop or repeat an email. */
function count(what, n) {
  try {
    var props = PropertiesService.getScriptProperties(), key = what + ' ' + quotaDay(Date.now());
    props.setProperty(key, String(Number(props.getProperty(key) || 0) + n));
  } catch (e) { console.error('Count: ' + e); }
}

function usageSheet(props) {
  var id = props.getProperty('sheet'), sheet = null;
  if (id) { try { sheet = SpreadsheetApp.openById(id); } catch (e) { console.error('A new spreadsheet is made, because the old one does not open: ' + e); } }
  if (sheet && props.getProperty('columns') === '2') return sheet;
  sheet = sheet || SpreadsheetApp.create('GatherSlot usage');
  var page = sheet.getSheets()[0], head = ['Day (California)', 'Organisers so far', 'Respondents so far', 'New people that day', 'People active in 30 days', 'Answers that day', 'Emails that day', 'Closest to a free limit'];
  // The first version had other columns, so its test lines go.
  page.clear();
  page.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setWrap(true);
  page.setFrozenRows(1);
  props.setProperty('sheet', sheet.getId()); props.setProperty('columns', '2'); props.deleteProperty('lastDay');
  return sheet;
}

// ---- Email text

function site(poll) { return SITES.indexOf(poll.site) >= 0 ? poll.site : SITES[0]; }

var OWN = 'You get this email because notifications are switched on for this poll.';
// "GatherSlot" in the site's typeface. Mail programs do not load web fonts, so it travels with the email as a small picture.
var LOGO = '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';

/** mail: { text, list, more, button, link, also, why, stop }. `also` is a second link with a text before it, and `stop` is a small link at the end, as { text, link }. Everyone gets a designed version and a plain one with the same words. */
function send(to, subject, mail, replyTo) {
  var options = { name: 'GatherSlot', htmlBody: html(mail), inlineImages: { logo: Utilities.newBlob(Utilities.base64Decode(LOGO), 'image/png', 'GatherSlot.png') } };
  if (replyTo) options.replyTo = replyTo;
  var plain = [mail.text, (mail.list || []).join('\n'), mail.more, mail.button + ': ' + mail.link, mail.also && mail.also.text + ' ' + mail.also.link, '--\nGatherSlot\n' + mail.why, mail.stop && mail.stop.text + ': ' + mail.stop.link];
  MailApp.sendEmail(to, subject.slice(0, 200), plain.filter(Boolean).join('\n\n'), options);
  count('sent', 1);
}
/**
 * One table row per part, spaced with cell padding, and the font on every cell. Outlook for Windows
 * drops margins around tables and pictures, and does not pass the font on to a table inside.
 */
var FONT = "font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif;";
var TEXT = FONT + 'font-size:17px;line-height:27px;color:#1c2430;', SMALL = FONT + 'font-size:14px;line-height:22px;color:#55606f;';
function html(mail) {
  var row = function (content, below, style) { return content ? '<tr><td style="' + style + 'padding:0 0 ' + below + 'px">' + content + '</td></tr>' : ''; };
  var table = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"', list = mail.list || [];
  return '<div lang="en">' + table + ' width="560" style="width:100%;max-width:560px">' +
    '<tr><td height="12" style="font-size:0;line-height:12px">&nbsp;</td></tr>' +
    row(esc(mail.text), list.length ? 12 : 20, TEXT) +
    list.map(function (l, i) { return row('&bull;&nbsp; ' + esc(l.replace(/^- /, '')), i < list.length - 1 ? 6 : 20, TEXT); }).join('') +
    row(mail.more && esc(mail.more), 20, TEXT) +
    '<tr><td style="padding:12px 0 16px">' + table + '><tr><td align="center" valign="middle" bgcolor="#2340a8" style="' + FONT + 'font-size:17px;line-height:24px;border-radius:3px;padding:14px 28px">' +
    '<a href="' + esc(mail.link) + '" style="' + FONT + 'color:#ffffff;font-weight:bold;text-decoration:none">' + esc(mail.button) + '</a></td></tr></table></td></tr>' +
    row('The button opens ' + esc(mail.link.split('/')[2]) + '.', mail.also ? 20 : 36, SMALL) +
    (mail.also ? row(esc(mail.also.text), 4, TEXT) + row('<a href="' + esc(mail.also.link) + '" style="' + TEXT + 'color:#2340a8;text-decoration:underline;word-break:break-all">' + esc(mail.also.link) + '</a>', 36, TEXT) : '') +
    '<tr><td style="border-top:1px solid #c9ced6;padding:28px 0 16px"><img src="cid:logo" width="142" height="32" alt="GatherSlot" border="0" style="display:block"></td></tr>' +
    row(esc(mail.why), 12, SMALL) + row(mail.stop && '<a href="' + esc(mail.stop.link) + '" style="' + SMALL + 'text-decoration:underline">' + esc(mail.stop.text) + '</a>', 12, SMALL) + '</table></div>';
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
/** One line of plain text with web addresses taken out, so a title cannot carry a link to another site. */
function line(s) {
  return String(s).replace(/[\r\n\t]+/g, ' ').replace(/(https?:\/\/|www\.)\S+/gi, '[link removed]').replace(/([a-z0-9-])\.([a-z]{2,})(?=\/|\b)/gi, '$1. $2').slice(0, 150);
}
/** "Europe/London, GMT+1", with the offset that holds at that moment. */
function zone(ms, tz) {
  var o = Utilities.formatDate(new Date(ms), tz || 'UTC', 'Z'), minutes = o.slice(3);
  return (tz || 'UTC').replace(/_/g, ' ') + ', GMT' + o.charAt(0) + Number(o.slice(1, 3)) + (minutes === '00' ? '' : ':' + minutes);
}
function when(ms, tz) { return Utilities.formatDate(new Date(ms), tz || 'UTC', 'EEE d MMM yyyy, HH:mm') + ' (' + zone(ms, tz) + ')'; }
function slotText(s, tz) {
  // Times that respondents proposed can cover several days or come back every week.
  if (s.allDay && s.end - s.start > 864e5) return Utilities.formatDate(new Date(s.start), 'UTC', 'EEE d MMM yyyy') + ' to ' + Utilities.formatDate(new Date(s.end - 864e5), 'UTC', 'EEE d MMM yyyy');
  if (s.allDay) return Utilities.formatDate(new Date(s.start), 'UTC', 'EEE d MMM yyyy') + ', whole day';
  if (s.weekly) return 'Every ' + Utilities.formatDate(new Date(s.start), tz || 'UTC', 'EEEE, HH:mm') + ' to ' + Utilities.formatDate(new Date(s.end), tz || 'UTC', 'HH:mm') + ', from ' + Utilities.formatDate(new Date(s.start), tz || 'UTC', 'EEE d MMM yyyy') + ' (' + zone(s.start, tz) + ')';
  return Utilities.formatDate(new Date(s.start), tz || 'UTC', 'EEE d MMM yyyy, HH:mm') + ' to ' + Utilities.formatDate(new Date(s.end), tz || 'UTC', 'HH:mm') + ' (' + zone(s.start, tz) + ')';
}

// ---- Firestore over REST

function call(method, path, body, base) {
  var res = UrlFetchApp.fetch((base || BASE) + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT },
    payload: body ? JSON.stringify(body) : undefined,
  });
  var code = res.getResponseCode();
  if (code === 404) return null;
  if (code >= 300) throw new Error((base ? 'Accounts ' : 'Firestore ') + code + ': ' + res.getContentText().slice(0, 300));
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
