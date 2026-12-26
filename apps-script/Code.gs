// SideAssist for Gmail: Gmail side panel. All AI and HubSpot work happens in n8n.
//
// Nothing in this file needs editing. Set these in Apps Script, Project Settings, Script Properties:
//   N8N_URL         Needed.   Production address of the n8n "Front door" webhook
//   COMPANY_DOMAIN  Advised.  Your email domain, or several with commas. Missing = the domain of the person using the panel
//   APP_NAME        Optional. Name shown in the panel
//   LOGO_URL        Optional. Public https link to a wide logo for the home screen
//   ICON_URL        Optional. Public https link to a small square icon for each header
//   SEND_ONLY_TO    Optional. Domains or addresses that automatic email may reach. Missing = everyone
//   SENDING_ON      Optional. "no" stops all automatic follow-ups and invites

function prop_(name) { return String(PropertiesService.getScriptProperties().getProperty(name) || '').trim(); }
function appName_() { return prop_('APP_NAME') || 'SideAssist'; }

function onHomepage() { return homeCard_(''); }

function checkConnection() {
  return show_(messageCard_(callN8n_({ action: 'ping' })));
}

function onGmailMessage(e) {
  var m = openMessage_(e), colleague = isColleague_(m.email), w = [];
  if (!colleague) {
    w.push(CardService.newTextInput().setFieldName('note').setTitle('Anything to add to the reply? (optional)').setMultiline(true));
    w.push(button_('Prepare reply', 'prepareReply', {}));
    w.push(button_('Client summary', 'clientSummary', {}));
  }
  w.push(button_('Schedule', 'schedule', {}));
  w.push(button_('Follow up', 'followUp', {}));
  w.push(button_('Follow up on last meeting', 'followUp', { meeting: 'yes' }));
  w.push(button_('Notes to actions', 'notesActions', {}));
  w.push(button_('Home', 'openHome', {}));
  return card_((colleague ? '' : 'Client: ') + (m.name || m.email), w);
}

function openHome() { return show_(homeCard_('')); }

function prepareReply(e) {
  var m = openMessage_(e);
  var r = callN8n_({
    action: 'prepare_reply',
    client_email: m.email,
    client_first_name: m.firstName,
    subject: m.subject,
    email_text: m.text,
    note: input_(e, 'note')
  });
  return show_(r.status === 'ready' ? draftCard_(r) : messageCard_(r));
}

function draftCard_(r) {
  var widgets = [text_('<b>' + safe_(r.client_name) + '</b><br>' + safe_(r.message))];
  (r.warnings || []).forEach(function (w) { widgets.push(text_('<font color="#A63A2B">Check: ' + safe_(w) + '</font>')); });
  widgets.push(CardService.newTextInput().setFieldName('draft').setTitle('Draft reply (you can edit it)').setMultiline(true).setValue(String(r.body || '')));
  widgets.push(CardService.newTextButton().setText('Open as Gmail draft')
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setComposeAction(CardService.newAction().setFunctionName('createDraft'), CardService.ComposedEmailType.REPLY_AS_DRAFT));
  widgets.push(button_('Try again', 'prepareReply', {}));
  if ((r.sources || []).length) widgets.push(text_('<b>Sources</b><br>' + r.sources.map(safe_).join('<br>')));
  return card_('Draft ready', widgets);
}

function createDraft(e) {
  var body = input_(e, 'draft');
  if (!body) throw new Error('The draft is empty. Please prepare the reply again.');
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  var draft = GmailApp.getMessageById(e.gmail.messageId).createDraftReply(body);
  return CardService.newComposeActionResponseBuilder().setGmailDraft(draft).build();
}

// ---------- Client summary and Company search ----------

function clientSummary(e) {
  var m = openMessage_(e);
  var emails;
  try { emails = recentEmails_(m.email); }
  catch (err) {
    console.error('Mail search failed: ' + err.message);
    return show_(messageCard_({ status: 'error', message: 'Your recent emails could not be read. Please try again, or tell your admin.' }));
  }
  var r = callN8n_({ action: 'client_summary', client_email: m.email, emails: emails });
  return show_(r.status === 'ready' ? sectionsCard_(r) : messageCard_(r));
}

function searchCompany(e) {
  var q = input_(e, 'company');
  if (q.length < 2) return show_(messageCard_({ status: 'error', message: 'Please type a company name or website first.' }));
  var r = callN8n_({ action: 'company_search', query: q });
  return show_(r.status === 'ready' ? sectionsCard_(r) : messageCard_(r));
}

// The 8 newest emails with this one person: date, direction, subject and Gmail's short preview only
function recentEmails_(email) {
  if (!/^[^\s"(){}<>]+@[^\s"(){}<>]+$/.test(email)) return [];
  var found = Gmail.Users.Messages.list('me', { q: '{from:' + email + ' to:' + email + '}', maxResults: 8 });
  return (found.messages || []).map(function (x) {
    var d = Gmail.Users.Messages.get('me', x.id, { format: 'metadata', metadataHeaders: ['From', 'Subject'] });
    var h = {};
    ((d.payload || {}).headers || []).forEach(function (i) { h[i.name.toLowerCase()] = i.value; });
    return { date: new Date(Number(d.internalDate)).toISOString().slice(0, 10),
      from_client: String(h.from || '').toLowerCase().indexOf(email) > -1, subject: h.subject || '', preview: d.snippet || '' };
  });
}

// Shows sections sent by n8n: [{ title, lines: [] }]
function sectionsCard_(r) {
  var widgets = [text_('<b>' + safe_(r.client_name) + '</b><br>' + safe_(r.message))];
  (r.sections || []).forEach(function (x) {
    if (!(x.lines || []).length) return;
    widgets.push(text_('<b>' + safe_(x.title) + '</b><br>' + x.lines.map(function (l) { return '• ' + safe_(l); }).join('<br>')));
  });
  (r.warnings || []).forEach(function (w) { widgets.push(text_('<font color="#A63A2B">Check: ' + safe_(w) + '</font>')); });
  return card_(r.title || 'Result', widgets);
}

// ---------- Settings ----------

function settings_() {
  var s = get_('settings') || {};
  return { zoom: s.zoom || '', link: s.link || (s.zoom ? 'zoom' : 'meet'), daily: s.daily || 'off', hour: Number(s.hour) || 8,
    name: s.name || nameFromEmail_(me_()), tz: s.tz || '' };
}

function settingsCard() {
  var s = settings_();
  return show_(card_('Settings', [
    CardService.newTextInput().setFieldName('zoom').setTitle('Your Zoom link').setHint('Example: https://zoom.us/j/1234567890').setValue(s.zoom),
    radio_('link', 'Meeting link to use', [['Zoom (my link above)', 'zoom'], ['Google Meet', 'meet']], s.link),
    CardService.newTextInput().setFieldName('name').setTitle('Your name in emails').setValue(s.name),
    radio_('daily', 'Morning summary and task list', [['On', 'on'], ['Off', 'off']], s.daily),
    drop_('hour', 'Summary time', [6, 7, 8, 9, 10, 11].map(function (h) { return [h + ':00 AM', String(h)]; }), String(s.hour)),
    button_('Save settings', 'saveSettings', {})
  ]));
}

function saveSettings(e) {
  var zoom = input_(e, 'zoom');
  var link = input_(e, 'link') === 'zoom' ? 'zoom' : 'meet';
  if (zoom && !isZoom_(zoom)) return note_('That does not look like a Zoom link. It should start with https:// and contain zoom.us or zoom.com.');
  if (link === 'zoom' && !zoom) return note_('Please add your Zoom link, or choose Google Meet.');
  var s = settings_();
  var daily = input_(e, 'daily') === 'on' ? 'on' : 'off';
  put_('settings', { zoom: zoom, link: link, daily: daily, hour: Number(input_(e, 'hour')) || 8, name: input_(e, 'name').slice(0, 60) || s.name, tz: s.tz });
  var timer = daily === 'on' ? ensureTimer_() : '';
  return home_('Settings saved.' + (timer ? ' ' + timer : ''));
}

function isZoom_(u) { return /^https:\/\/([a-z0-9-]+\.)*zoom\.(us|com)\/\S+$/i.test(u); }

// ---------- Scheduling ----------

function schedule(e) {
  var m = fullMessage_(e), tz = tz_(), s = settings_();
  var r = callN8n_({ action: 'read_times', client_email: m.email, client_first_name: m.firstName, subject: m.subject, email_text: m.text,
    data: { tz: tz, email_date: Utilities.formatDate(m.date, tz, "yyyy-MM-dd'T'HH:mm (EEEE)") } });
  if (r.status !== 'ready') return show_(messageCard_(r));
  var d = r.data || {};
  var opts = (d.times || []).map(function (t) {
    var start = new Date(t.start), clash = busy_(start, addMin_(start, t.minutes));
    return [label_(start, tz) + (clash.length ? ' - BUSY: ' + (clash[0].summary || 'another meeting') : ' - free') + (t.tz_known ? '' : ' (check the time zone)'), t.start + '|' + t.minutes];
  });
  var w = [text_(opts.length ? 'Times found in the email, shown in your time zone:' : 'No clear times were found in this email. Type one below, or suggest free times.')];
  if (opts.length) w.push(radio_('s_when', 'Pick a time', opts, opts[0][1]));
  w.push(CardService.newTextInput().setFieldName('s_other').setTitle('Or type a time').setHint('Year-month-day and 24-hour time, like 2027-01-05 15:00'));
  w.push(drop_('s_minutes', 'Length', [['Same as the email, or 30 minutes', '0'], ['15 minutes', '15'], ['30 minutes', '30'], ['45 minutes', '45'], ['60 minutes', '60']], '0'));
  w.push(CardService.newTextInput().setFieldName('s_title').setTitle('Title').setValue(d.title || m.subject));
  w.push(CardService.newTextInput().setFieldName('s_agenda').setTitle('Agenda').setMultiline(true).setValue(d.agenda || ''));
  w.push(CardService.newTextInput().setFieldName('s_people').setTitle('Invite (emails, separated by commas)').setMultiline(true).setValue(m.people.join(', ')));
  w.push(radio_('s_link', 'Meeting link', [[s.zoom ? 'Zoom (my saved link)' : 'Zoom (add your link in Settings first)', 'zoom'], ['Google Meet', 'meet']], s.zoom ? s.link : 'meet'));
  w.push(button_('Create invite', 'createInvite', {}));
  w.push(CardService.newTextButton().setText('Suggest free times in a reply')
    .setComposeAction(CardService.newAction().setFunctionName('createTimesDraft'), CardService.ComposedEmailType.REPLY_AS_DRAFT));
  return show_(card_('Schedule', w));
}

function readPlan_(e) {
  var given = param_(e, 'plan');
  if (given) return JSON.parse(given);
  var tz = tz_(), other = input_(e, 's_other'), pick = input_(e, 's_when').split('|'), start;
  if (other) {
    if (!/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(other)) return { problem: 'Please type the time like 2027-01-05 15:00.' };
    start = Utilities.parseDate(other, tz, 'yyyy-MM-dd HH:mm');
  } else if (pick[0]) start = new Date(pick[0]);
  var minutes = Number(input_(e, 's_minutes')) || (other ? 0 : Number(pick[1])) || 30;
  var people = emails_(input_(e, 's_people'));
  var link = input_(e, 's_link') === 'zoom' ? 'zoom' : 'meet';
  if (link === 'zoom' && !settings_().zoom) return { problem: 'Please add your Zoom link in Settings first, or choose Google Meet.' };
  return { start: start ? start.toISOString() : '', minutes: minutes, title: input_(e, 's_title').slice(0, 200) || 'Meeting', agenda: input_(e, 's_agenda').slice(0, 1500), people: people, link: link, thread: threadId_(e) };
}

function createInvite(e) {
  var p = readPlan_(e);
  if (p.problem) return note_(p.problem);
  if (!p.start) return note_('Please pick or type a time first.');
  if (!p.people.length) return note_('Please add at least one valid email address.');
  var start = new Date(p.start);
  if (start.getTime() < Date.now()) return note_('That time has already passed. Please pick another one.');
  var clash = busy_(start, addMin_(start, p.minutes));
  if (clash.length && param_(e, 'force') !== 'yes') return show_(clashCard_(p, clash));
  return show_(inviteResult_(p));
}

function inviteResult_(p) {
  try { insertEvent_(p); }
  catch (err) {
    if (/already exists|duplicate|409/i.test(err.message)) return card_('Already created', [text_('An invite for this email and time was created before. If you deleted it, pick a slightly different time.')]);
    console.error('Invite failed: ' + err.message);
    return card_('Please try again', [text_('The invite could not be created. Please try again, or tell your admin.')]);
  }
  if (p.thread) del_('pr_' + p.thread);
  return card_('Invite sent', [text_('<b>' + safe_(p.title) + '</b><br>' + safe_(label_(new Date(p.start), tz_())) + '<br>' + safe_(p.people.join(', '))), text_('Location: ' + (p.link === 'zoom' ? 'your Zoom link' : 'Google Meet'))]);
}

function insertEvent_(p) {
  var start = new Date(p.start), s = settings_();
  var ev = { id: 'ra' + hash_(me_() + '|' + p.thread + '|' + p.start), summary: p.title, description: p.agenda,
    start: { dateTime: start.toISOString(), timeZone: tz_() }, end: { dateTime: addMin_(start, p.minutes).toISOString(), timeZone: tz_() },
    attendees: p.people.map(function (x) { return { email: x }; }) };
  var opt = { sendUpdates: 'all' };
  if (p.link === 'zoom') {
    if (!s.zoom) throw new Error('Zoom link missing');
    ev.location = s.zoom;
    ev.description = (p.agenda ? p.agenda + '\n\n' : '') + 'Join Zoom: ' + s.zoom;
  } else {
    ev.conferenceData = { createRequest: { requestId: ev.id, conferenceSolutionKey: { type: 'hangoutsMeet' } } };
    opt.conferenceDataVersion = 1;
  }
  return Calendar.Events.insert(ev, 'primary', opt);
}

// ---------- Calendar conflicts ----------

function clashCard_(p, clash) {
  var tz = tz_(), w = [text_('You already have something at <b>' + safe_(label_(new Date(p.start), tz)) + '</b>.')];
  var newIsClient = p.people.some(function (x) { return !isColleague_(x); });
  clash.slice(0, 3).forEach(function (ev) {
    var client = isClientCall_(ev), mine = !ev.organizer || ev.organizer.self;
    w.push(text_('<b>' + safe_(ev.summary || 'Busy') + '</b><br>' + (client ? 'Client call' : 'Internal meeting')));
    if (client) w.push(text_('Client calls are not moved. Go back and pick another time, or suggest free times.'));
    else if (mine) w.push(button_('Find a new time for this meeting', 'findNewTime', { plan: JSON.stringify(p), event: ev.id }));
    else if (isColleague_(ev.organizer.email || '')) w.push(button_('Ask ' + nameFromEmail_(ev.organizer.email) + ' to move it', 'askToMove', { plan: JSON.stringify(p), event: ev.id }));
  });
  w.push(text_(newIsClient && !clash.some(isClientCall_) ? 'Suggested: keep the client call and move the internal meeting.' : 'Suggested: pick another time.'));
  w.push(button_('Create the invite anyway', 'createInvite', { plan: JSON.stringify(p), force: 'yes' }));
  return card_('Time clash', w);
}

function findNewTime(e) {
  var ev = Calendar.Events.get('primary', param_(e, 'event')), p = JSON.parse(param_(e, 'plan'));
  var from = new Date(ev.start.dateTime), minutes = Math.round((new Date(ev.end.dateTime) - from) / 60000);
  var people = (ev.attendees || []).map(function (a) { return a.email; });
  var slots = freeSlots_(people, minutes, 3, [[new Date(p.start), addMin_(new Date(p.start), p.minutes)]]);
  if (!slots.length) return note_('No time was found when everyone is free in the next week.');
  return show_(card_('Move meeting', [text_('<b>' + safe_(ev.summary || 'Meeting') + '</b><br>Everyone is free at these times. Pick one to move the meeting, tell everyone and send the new invite.')].concat(
    slots.map(function (t) { return button_(label_(t, tz_()), 'moveMeeting', { plan: param_(e, 'plan'), event: ev.id, to: t.toISOString() }); }))));
}

function moveMeeting(e) {
  var ev = Calendar.Events.get('primary', param_(e, 'event')), to = new Date(param_(e, 'to')), p = JSON.parse(param_(e, 'plan'));
  if (isClientCall_(ev) || (ev.organizer && !ev.organizer.self)) return note_('This meeting cannot be moved from here.');
  var length = new Date(ev.end.dateTime) - new Date(ev.start.dateTime);
  Calendar.Events.patch({ start: { dateTime: to.toISOString(), timeZone: tz_() }, end: { dateTime: new Date(to.getTime() + length).toISOString(), timeZone: tz_() } }, 'primary', ev.id, { sendUpdates: 'all' });
  var start = new Date(p.start), left = busy_(start, addMin_(start, p.minutes));
  return show_(left.length ? clashCard_(p, left) : inviteResult_(p));
}

function askToMove(e) {
  var ev = Calendar.Events.get('primary', param_(e, 'event')), to = (ev.organizer || {}).email || '';
  if (!isColleague_(to)) return note_('Only colleagues can be asked from here.');
  sendMail_({ to: to, subject: 'Could we move "' + (ev.summary || 'our meeting') + '"?', body: 'Hi ' + nameFromEmail_(to) + ',\n\nA client meeting has come up at the same time as "' + (ev.summary || 'our meeting') + '" on ' + label_(new Date(ev.start.dateTime), tz_()) + '. Could you move it to another time that suits everyone?\n\nThank you,\n' + settings_().name });
  return note_('Your request was sent to ' + nameFromEmail_(to) + '.');
}

function isClientCall_(ev) { return (ev.attendees || []).some(function (a) { return !a.resource && !isColleague_(a.email || ''); }); }

function busy_(start, end) {
  var r = Calendar.Events.list('primary', { timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: true, maxResults: 20 });
  return (r.items || []).filter(function (ev) {
    var no = (ev.attendees || []).some(function (a) { return a.self && a.responseStatus === 'declined'; });
    return ev.start && ev.start.dateTime && ev.status !== 'cancelled' && ev.transparency !== 'transparent' && !no;
  });
}

// Working days, 9:00 to 17:00 in the person's time zone, at most two a day
function freeSlots_(people, minutes, want, keepFree) {
  var tz = tz_(), now = new Date(), end = new Date(now.getTime() + 10 * 86400000);
  var who = [me_()].concat(people.filter(isColleague_)).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 20);
  var fb = Calendar.Freebusy.query({ timeMin: now.toISOString(), timeMax: end.toISOString(), items: who.map(function (x) { return { id: x }; }) });
  var taken = (keepFree || []).slice();
  who.forEach(function (x) { (((fb.calendars || {})[x] || {}).busy || []).forEach(function (b) { taken.push([new Date(b.start), new Date(b.end)]); }); });
  var out = [];
  for (var d = 1; d <= 9 && out.length < want; d++) {
    var day = new Date(now.getTime() + d * 86400000), n = 0;
    if (!isWorkday_(day, tz)) continue;
    for (var h = 9; h < 17 && n < 2 && out.length < want; h++) {
      var a = at_(day, h, tz), b = addMin_(a, minutes);
      if (b > at_(day, 17, tz)) continue;
      if (taken.some(function (t) { return a < t[1] && b > t[0]; })) continue;
      out.push(a); n++; h += 2;
    }
  }
  return out;
}

function createTimesDraft(e) {
  var m = fullMessage_(e), p = readPlan_(e);
  if (p.problem) throw new Error(p.problem);
  var slots = freeSlots_(p.people, p.minutes, 3);
  if (!slots.length) throw new Error('No free time was found in the next week.');
  var tz = tz_(), labels = slots.map(function (t) { return label_(t, tz); });
  p.slots = slots.map(function (t) { return t.toISOString(); }); p.to = m.email; p.name = m.name || m.email; p.subject = m.subject; p.created = Date.now(); p.status = 'open'; p.start = '';
  put_('pr_' + p.thread, p);
  ensureTimer_();
  var body = 'Hi ' + (m.firstName || 'there') + ',\n\nThank you for your email. These times work for us:\n\n' + labels.map(function (l) { return '- ' + l; }).join('\n') + '\n\nPlease let me know which one suits you, and I will send the invite.\n\nKind regards,\n' + settings_().name;
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  return CardService.newComposeActionResponseBuilder().setGmailDraft(GmailApp.getMessageById(e.gmail.messageId).createDraftReply(body)).build();
}

// ---------- Follow-up ----------

var PURPOSES = [['Meeting', 'meeting'], ['Update', 'update'], ['Payment', 'payment'], ['Agreement', 'agreement'], ['Proposal', 'proposal'], ['Documents', 'documents'], ['Other', 'other']];

// Always sent with the person's own note
var FOLLOW_STYLE = 'Refer to things the way the client\'s email does. Use [brackets] only when an email cannot be written without the missing fact. Do not say that a conversation is being closed.';

function followUp(e) {
  var m = fullMessage_(e), thread = threadId_(e), tz = tz_();
  var live = followUps_().filter(function (f) { return f.thread === thread && ['running', 'paused', 'needs_you'].indexOf(f.status) > -1; })[0];
  if (live) return show_(followCard_(live));
  if (!allowed_(m.email)) return show_(card_('Address not allowed', [text_(NOT_ALLOWED + ' Your admin can change this with the SEND_ONLY_TO setting.')]));
  var again = param_(e, 'again') === 'yes';
  var count = clamp_(input_(e, 'f_count'), 1, 5, 4), days = clamp_(input_(e, 'f_days'), 1, 14, 3);
  var hour = again ? clamp_(input_(e, 'f_hour'), 7, 18, 10) : usualHour_(m.email, tz);
  var meeting = param_(e, 'meeting') === 'yes' ? lastMeeting_(m.email, tz) : '';
  if (param_(e, 'meeting') === 'yes' && !meeting) return note_('No meeting with this person was found in the last 60 days.');
  var r = callN8n_({ action: 'followup_prepare', client_email: m.email, client_first_name: m.firstName, subject: m.subject, email_text: m.text,
    data: { tz: tz, count: count, purpose: input_(e, 'f_purpose'), goal: input_(e, 'f_goal'), note: (input_(e, 'f_note') + ' ' + FOLLOW_STYLE).trim(), last_meeting: meeting } });
  if (r.status !== 'ready') return show_(messageCard_(r));
  var d = r.data, at = new Date(), w = [text_('To: <b>' + safe_(m.name || m.email) + '</b><br>Read each email, change what you want, then click Start. They stop when the client replies.')];
  w.push(drop_('f_purpose', 'Purpose', PURPOSES, d.purpose));
  w.push(CardService.newTextInput().setFieldName('f_goal').setTitle('What do you need?').setMultiline(true).setValue(d.goal || ''));
  w.push(drop_('f_count', 'Number of emails', [1, 2, 3, 4, 5].map(function (n) { return [String(n), String(n)]; }), String(count)));
  w.push(drop_('f_days', 'Working days between emails', [1, 2, 3, 4, 5, 7, 10, 14].map(function (n) { return [String(n), String(n)]; }), String(days)));
  w.push(drop_('f_hour', 'Send at about (your time)', [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(function (h) { return [h + ':00', String(h)]; }), String(hour)));
  (d.warnings || []).forEach(function (x) { w.push(text_('<font color="#A63A2B">Check: ' + safe_(x) + '</font>')); });
  d.emails.forEach(function (b, i) {
    at = later_(at, days, hour, tz);
    w.push(CardService.newTextInput().setFieldName('f_body' + i).setTitle('Email ' + (i + 1) + ': ' + Utilities.formatDate(at, tz, 'EEE, MMM d')).setMultiline(true).setValue(b));
  });
  w.push(CardService.newTextButton().setText('Start').setTextButtonStyle(CardService.TextButtonStyle.FILLED).setOnClickAction(action_('startFollowUp', { count: String(d.emails.length) })));
  w.push(CardService.newTextInput().setFieldName('f_note').setTitle('Anything to change? (optional)').setMultiline(true));
  w.push(button_('Write again with these changes', 'followUp', { again: 'yes', meeting: param_(e, 'meeting') }));
  return show_(card_('Follow up', w));
}

function startFollowUp(e) {
  var m = fullMessage_(e), tz = tz_(), n = clamp_(param_(e, 'count'), 1, 5, 4), thread = threadId_(e);
  if (!allowed_(m.email)) return note_(NOT_ALLOWED);
  if (followUps_().some(function (f) { return f.thread === thread && ['running', 'paused', 'needs_you'].indexOf(f.status) > -1; })) return note_('A follow-up is already set up for this email.');
  if (followUps_().filter(function (f) { return ['running', 'paused', 'needs_you'].indexOf(f.status) > -1; }).length >= 40) return note_('You already have 40 follow-ups. Please finish some first.');
  var days = clamp_(input_(e, 'f_days'), 1, 14, 3), hour = clamp_(input_(e, 'f_hour'), 7, 18, 10), at = new Date(), bodies = [];
  for (var i = 0; i < n; i++) {
    var b = input_(e, 'f_body' + i);
    if (!b) continue;
    if (/\[[^\]]+\]/.test(b)) return note_('Please fill in the part in [brackets] in email ' + (i + 1) + '.');
    if (b.length > 2500) return note_('Email ' + (i + 1) + ' is too long.');
    bodies.push(b);
  }
  if (!bodies.length) return note_('Please keep at least one email.');
  var f = { id: Utilities.getUuid().slice(0, 8), thread: thread, to: m.email, name: m.name || m.email, subject: m.subject.slice(0, 200), purpose: input_(e, 'f_purpose') || 'other', goal: input_(e, 'f_goal').slice(0, 500),
    status: 'running', reason: '', since: Date.now(), created: Date.now(), days: days, hour: hour, emails: [] };
  bodies.forEach(function (b, k) { at = later_(at, days, hour, tz); put_('fb_' + f.id + '_' + k, b); f.emails.push({ at: at.getTime(), status: 'waiting' }); });
  saveF_(f);
  var timer = ensureTimer_();
  return home_('Follow-up started. The first email goes out on ' + label_(new Date(f.emails[0].at), tz) + ' or within the hour after.' + (timer ? ' ' + timer : ''));
}

function followCard_(f) {
  var tz = tz_(), live = ['running', 'paused', 'needs_you'].indexOf(f.status) > -1, id = { id: f.id };
  var w = [text_('<b>' + safe_(f.name) + '</b><br>' + safe_(f.subject) + '<br>' + safe_(STATUS[f.status] || f.status) + (f.reason ? ': ' + safe_(f.reason) : ''))];
  if (f.goal) w.push(text_('Needed: ' + safe_(f.goal)));
  f.emails.forEach(function (x, i) {
    if (x.status === 'waiting' && live) w.push(CardService.newTextInput().setFieldName('f_body' + i).setTitle('Email ' + (i + 1) + ': ' + label_(new Date(x.at), tz)).setMultiline(true).setValue(get_('fb_' + f.id + '_' + i) || ''));
    else w.push(text_('Email ' + (i + 1) + ': ' + ({ sent: 'sent', waiting: 'not sent', sending: 'check your Sent folder', check: 'check your Sent folder' }[x.status] || x.status)));
  });
  if (!live) return card_('Follow-up', w);
  if (f.emails.some(function (x) { return x.status === 'waiting'; })) {
    w.push(button_('Save changes', 'saveFollowUp', id));
    w.push(button_(f.status === 'running' ? 'Pause' : 'Resume', 'changeFollowUp', { id: f.id, to: f.status === 'running' ? 'paused' : 'running' }));
  }
  w.push(button_('Mark as done', 'changeFollowUp', { id: f.id, to: 'done' }));
  w.push(button_('Stop', 'changeFollowUp', { id: f.id, to: 'stopped' }));
  w.push(CardService.newTextInput().setFieldName('f_colleague').setTitle('Hand over to (colleague email)'));
  w.push(button_('Hand over', 'handOver', id));
  return card_('Follow-up', w);
}

var STATUS = { running: 'Running', paused: 'Paused', needs_you: 'Needs you', done: 'Done', stopped: 'Stopped' };

function openFollowUp(e) { var f = get_('fu_' + param_(e, 'id')); return f ? show_(followCard_(f)) : home_('That follow-up is no longer there.'); }

function saveFollowUp(e) {
  return locked_(function () {
    var f = get_('fu_' + param_(e, 'id')), bad = '';
    if (!f) return home_('That follow-up is no longer there.');
    f.emails.forEach(function (x, i) {
      var b = input_(e, 'f_body' + i);
      if (x.status !== 'waiting' || !b) return;
      if (/\[[^\]]+\]/.test(b) || b.length > 2500) bad = bad || 'Email ' + (i + 1) + ' has [brackets] or is too long, so it was not saved.';
      else put_('fb_' + f.id + '_' + i, b);
    });
    return note_(bad || 'Changes saved.');
  });
}

function changeFollowUp(e) {
  return locked_(function () {
    var f = get_('fu_' + param_(e, 'id')), to = param_(e, 'to');
    if (!f || !STATUS[to]) return home_('That follow-up is no longer there.');
    if (to === 'running') {
      var at = new Date();
      f.since = Date.now();
      f.emails.forEach(function (x) { if (x.status === 'waiting') { at = later_(at, f.days, f.hour, tz_()); x.at = at.getTime(); } });
      ensureTimer_();
    }
    setF_(f, to, to === 'done' ? 'Marked by you' : to === 'stopped' ? 'Stopped by you' : '');
    return home_(STATUS[to] + '.');
  });
}

function pauseAll() {
  return locked_(function () {
    var n = 0;
    followUps_().forEach(function (f) { if (f.status === 'running') { setF_(f, 'paused', 'Everything was paused'); n++; } });
    return home_(n ? n + ' follow-ups paused.' : 'Nothing was running.');
  });
}

function handOver(e) {
  return locked_(function () {
    var f = get_('fu_' + param_(e, 'id')), to = emails_(input_(e, 'f_colleague'))[0] || '';
    if (!f) return home_('That follow-up is no longer there.');
    if (!isColleague_(to) || to === me_()) return note_('Please type a colleague\'s work email address.');
    var left = f.emails.map(function (x, i) { return x.status === 'waiting' ? 'Email ' + (i + 1) + ':\n' + get_('fb_' + f.id + '_' + i) : ''; }).filter(String);
    sendMail_({ to: to, subject: 'Handing over a follow-up: ' + f.name, body: 'Hi ' + nameFromEmail_(to) + ',\n\nCould you take over this follow-up?\n\nContact: ' + f.name + ' (' + f.to + ')\nEmail subject: ' + f.subject + '\nWhat we need: ' + f.goal + '\n\nDrafts not sent yet:\n\n' + left.join('\n\n---\n\n') + '\n\nMy follow-up is stopped. To start yours, open the client\'s email and click Follow up.\n\nThank you,\n' + settings_().name });
    setF_(f, 'stopped', 'Handed over to ' + nameFromEmail_(to));
    return home_('Handed over to ' + nameFromEmail_(to) + '.');
  });
}

function followUps_() { return all_('fu_'); }
function saveF_(f) { put_('fu_' + f.id, f); }
function setF_(f, status, reason) {
  f.status = status; f.reason = reason || '';
  if (status === 'done' || status === 'stopped') { f.ended = Date.now(); f.emails.forEach(function (x, i) { del_('fb_' + f.id + '_' + i); }); }
  saveF_(f);
}

// ---------- Hourly check ----------

function hourlyCheck() { runChecks_(300); }

function checkNow() { var r = runChecks_(10); return home_(r === false ? 'A check is already running. Please try again in a minute.' : 'Checked just now.'); }

function runChecks_(seconds) {
  var lock = LockService.getUserLock(), stopAt = Date.now() + seconds * 1000;
  if (!lock.tryLock(1000)) return false;
  try {
    followUps_().forEach(function (f) {
      if (f.status !== 'running' && f.ended && Date.now() - f.ended > 90 * 86400000) return del_('fu_' + f.id);
      if (f.status === 'running' && Date.now() < stopAt) guard_('follow-up', function () { checkFollowUp_(f); });
    });
    all_('pr_').forEach(function (p) { if (p.status === 'open' && Date.now() < stopAt) guard_('times', function () { checkTimes_(p); }); });
    if (Date.now() < stopAt) guard_('tasks', closeTasks_);
    if (Date.now() < stopAt) guard_('daily', function () { daily_(false); });
    put_('checked', Date.now());
  } finally { lock.releaseLock(); }
  return true;
}

function guard_(what, fn) { try { fn(); } catch (err) { console.error(what + ' check failed: ' + err.message); } }

function checkFollowUp_(f) {
  var i, tz = tz_();
  if (f.emails.some(function (x) { return x.status === 'sending'; })) {
    f.emails.forEach(function (x) { if (x.status === 'sending') x.status = 'check'; });
    return setF_(f, 'needs_you', 'An email may or may not have been sent. Please check your Sent folder.');
  }
  var th = Gmail.Users.Threads.get('me', f.thread, { format: 'metadata', metadataHeaders: ['From', 'Message-ID', 'Subject'] });
  var msgs = (th.messages || []).filter(function (x) { return (x.labelIds || []).indexOf('DRAFT') < 0; });
  var ours = f.emails.map(function (x) { return x.id; });
  for (i = 0; i < msgs.length; i++) {
    var x = msgs[i], from = address_(header_(x, 'From')), t = Number(x.internalDate);
    if (t <= f.since || ours.indexOf(x.id) > -1) continue;
    if (/^(mailer-daemon|postmaster)@/.test(from)) return setF_(f, 'stopped', 'The email address did not work');
    if (from === me_()) return setF_(f, 'paused', 'You wrote in this conversation yourself');
    if (from !== f.to && isColleague_(from)) continue;
    return clientReplied_(f, x.id, t, tz);
  }
  var other = Gmail.Users.Messages.list('me', { q: 'from:' + f.to + ' after:' + Math.floor(f.since / 1000), maxResults: 5 });
  if ((other.messages || []).some(function (y) { return y.threadId !== f.thread; })) { f.since = Date.now(); return setF_(f, 'needs_you', 'The client wrote to you in another conversation'); }
  for (i = 0; i < f.emails.length && f.emails[i].status !== 'waiting'; i++) { /* find the next one */ }
  if (i === f.emails.length) return setF_(f, 'done', 'The last follow-up was sent');
  var now = new Date(), h = Number(Utilities.formatDate(now, tz, 'H'));
  if (f.emails[i].at > now.getTime() || !isWorkday_(now, tz) || h < 7 || h >= 19 || !sendingOn_()) return;
  if (!allowed_(f.to)) return setF_(f, 'needs_you', NOT_ALLOWED);
  var body = get_('fb_' + f.id + '_' + i);
  if (!body) return setF_(f, 'needs_you', 'The next email is empty');
  var last = msgs[msgs.length - 1];
  f.emails[i].status = 'sending'; saveF_(f);
  try { f.emails[i].id = sendMail_({ to: f.to, subject: f.subject, body: body, thread: f.thread, replyTo: header_(last, 'Message-ID') }).id; }
  catch (err) { console.error('Send failed: ' + err.message); f.emails[i].status = 'check'; return setF_(f, 'needs_you', 'An email may or may not have been sent. Please check your Sent folder.'); }
  f.emails[i].status = 'sent'; f.emails[i].at = now.getTime();
  if (i + 1 === f.emails.length) return setF_(f, 'done', 'The last follow-up was sent');
  var min = now;
  for (var k = i + 1; k < f.emails.length; k++) { min = later_(min, f.days, f.hour, tz); if (f.emails[k].at < min.getTime()) f.emails[k].at = min.getTime(); }
  saveF_(f);
}

function clientReplied_(f, id, t, tz) {
  var r = callN8n_({ action: 'reply_read', client_email: f.to, subject: f.subject, email_text: latestText_(body_(id)) || '(empty email)', data: { tz: tz, goal: f.goal } });
  var d = r.status === 'ready' ? r.data : { outcome: 'other', summary: '' };
  f.since = t;
  if (d.outcome === 'out_of_office') {
    var at = d.return_date ? Utilities.parseDate(d.return_date + ' 12:00', tz, 'yyyy-MM-dd HH:mm') : later_(new Date(), 4, f.hour, tz);
    if (at < new Date()) at = new Date();
    f.emails.forEach(function (x, i) { if (x.status === 'waiting') { at = later_(at, i && f.emails[i - 1].status === 'waiting' ? f.days : 1, f.hour, tz); x.at = at.getTime(); } });
    return setF_(f, 'running', 'The client is away. Emails wait until they are back');
  }
  if (d.outcome === 'done') return setF_(f, 'done', d.summary || 'The client finished this');
  if (d.outcome === 'refused') return setF_(f, 'stopped', d.summary || 'The client said no');
  if (d.outcome === 'passed_on') return setF_(f, 'needs_you', 'Passed to someone else. ' + (d.summary || ''));
  return setF_(f, 'needs_you', 'The client replied. ' + (d.summary || ''));
}

// The client answered the times we offered
function checkTimes_(p) {
  if (Date.now() - p.created > 14 * 86400000) return del_('pr_' + p.thread);
  var tz = tz_(), th = Gmail.Users.Threads.get('me', p.thread, { format: 'metadata', metadataHeaders: ['From'] });
  var msgs = (th.messages || []).filter(function (x) { return (x.labelIds || []).indexOf('DRAFT') < 0 && Number(x.internalDate) > p.created; });
  var sent = msgs.filter(function (x) { return address_(header_(x, 'From')) === me_(); })[0];
  if (!sent) return;
  var reply = msgs.filter(function (x) { var a = address_(header_(x, 'From')); return Number(x.internalDate) > Number(sent.internalDate) && a !== me_() && (a === p.to || !isColleague_(a)); })[0];
  if (!reply) return;
  // Only times that were really in the email the person sent count as offered
  var text = squash_(body_(sent.id)), offered = p.slots.filter(function (s) { return text.indexOf(squash_(label_(new Date(s), tz))) > -1; });
  var need = function (why, start) { p.status = 'needs_you'; p.reason = why; p.start = start || ''; put_('pr_' + p.thread, p); };
  if (!offered.length) return need('The client replied about a meeting time');
  var r = callN8n_({ action: 'read_times', client_email: p.to, subject: p.subject, email_text: latestText_(body_(reply.id)) || '(empty email)',
    data: { tz: tz, email_date: Utilities.formatDate(new Date(Number(reply.internalDate)), tz, "yyyy-MM-dd'T'HH:mm (EEEE)"), proposed: offered.map(function (s) { return label_(new Date(s), tz); }) } });
  if (r.status !== 'ready') return;
  if (!r.data.clear) return need('The client replied, but no single time is clearly confirmed');
  var start = new Date(offered[r.data.confirmed[0] - 1]), when = label_(start, tz);
  if (start.getTime() < Date.now()) return need('The client confirmed ' + when + ', which has passed');
  if (busy_(start, addMin_(start, p.minutes)).length) return need('The client confirmed ' + when + ', but you are now busy', start.toISOString());
  if (!sendingOn_() || !p.people.every(allowed_)) return need('The client confirmed ' + when + '. Click to send the invite', start.toISOString());
  p.start = start.toISOString();
  p.status = 'needs_you'; p.reason = 'The invite for ' + when + ' may not have been created. Please check your calendar'; put_('pr_' + p.thread, p);
  insertEvent_(p);
  del_('pr_' + p.thread);
}

function openTimes(e) {
  var p = get_('pr_' + param_(e, 'id'));
  if (!p) return home_('That is no longer there.');
  var w = [text_('<b>' + safe_(p.name) + '</b><br>' + safe_(p.subject) + '<br>' + safe_(p.reason || 'Waiting for the client to pick a time'))];
  if (p.start) w.push(button_('Create this invite', 'createInvite', { plan: JSON.stringify({ start: p.start, minutes: p.minutes, title: p.title, agenda: p.agenda, people: p.people, link: p.link, thread: p.thread }) }));
  w.push(button_('Remove from list', 'dropTimes', { id: p.thread }));
  return show_(card_('Meeting time', w));
}

function dropTimes(e) { del_('pr_' + param_(e, 'id')); return home_('Removed.'); }

// ---------- Daily summary and tasks ----------

function dailyNow() { return daily_(true) ? show_(dailyCard_()) : show_(messageCard_({ status: 'error', message: 'The summary could not be written. Please try again.' })); }

function daily_(force) {
  var s = settings_(), tz = tz_(), now = new Date(), today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  if (!force && (s.daily !== 'on' || !isWorkday_(now, tz) || Number(Utilities.formatDate(now, tz, 'H')) < s.hour || (get_('daily') || {}).auto === today)) return false;
  var threads = waiting_(), items = [];
  if (threads.length) {
    var r = callN8n_({ action: 'daily_summary', data: { tz: tz, today: today, threads: threads.map(function (x, i) { return { i: i, from: x.from, subject: x.subject, preview: x.preview }; }) } });
    if (r.status !== 'ready') return false;
    items = r.data.items;
  }
  var events = (Calendar.Events.list('primary', { timeMin: at_(now, 0, tz).toISOString(), timeMax: new Date(at_(now, 0, tz).getTime() + 86400000).toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 20 }).items || [])
    .filter(function (ev) { return ev.start && ev.start.dateTime && ev.status !== 'cancelled'; })
    .map(function (ev) { return Utilities.formatDate(new Date(ev.start.dateTime), tz, 'h:mm a') + ' ' + (ev.summary || 'Busy') + (isClientCall_(ev) ? ' (client)' : ''); });
  var line = function (x) { return (x.urgent ? 'URGENT: ' : '') + x.task + ' (' + threads[x.i].name + ')'; };
  var sections = [{ title: 'Meetings today', lines: events.length ? events : ['None'] }, { title: 'To do', lines: items.filter(function (x) { return x.urgent || x.needs_reply; }).map(line) }, { title: 'Also worth a look', lines: items.filter(function (x) { return !x.urgent && !x.needs_reply; }).map(line) }];
  items.forEach(function (x) { if (x.urgent || x.needs_reply) addTask_(x.task, threads[x.i].thread); });
  put_('daily', { auto: force ? (get_('daily') || {}).auto || '' : today, date: today, sections: sections.map(function (x) { return { title: x.title, lines: x.lines.slice(0, 12).map(function (l) { return l.slice(0, 180); }) }; }) });
  if (!force) sendMail_({ to: me_(), subject: 'Your day: ' + Utilities.formatDate(now, tz, 'EEEE, MMMM d'), body: sections.filter(function (x) { return x.lines.length; }).map(function (x) { return x.title + '\n' + x.lines.map(function (l) { return '- ' + l; }).join('\n'); }).join('\n\n') });
  return true;
}

function dailyCard_() { var d = get_('daily') || {}; return sectionsCard_({ title: 'Today', client_name: d.date || '', message: 'Tasks were added to your Google Tasks.', sections: d.sections || [] }); }

// Inbox conversations from the last 3 days where the last message is not from this person
function waiting_() {
  var r = Gmail.Users.Threads.list('me', { q: 'in:inbox newer_than:3d -category:promotions -category:social -category:forums', maxResults: 20 }), out = [];
  (r.threads || []).forEach(function (t) {
    var th = Gmail.Users.Threads.get('me', t.id, { format: 'metadata', metadataHeaders: ['From', 'Subject', 'List-Unsubscribe', 'Auto-Submitted'] });
    var msgs = (th.messages || []).filter(function (x) { return (x.labelIds || []).indexOf('DRAFT') < 0; }), x = msgs[msgs.length - 1];
    if (!x || out.length >= 15) return;
    var from = header_(x, 'From'), a = address_(from), auto = header_(x, 'Auto-Submitted');
    if (a === me_() || header_(x, 'List-Unsubscribe') || (auto && auto !== 'no') || /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon)@/i.test(a)) return;
    out.push({ thread: t.id, from: from, name: (from.split('<')[0].replace(/"/g, '').trim() || a), subject: header_(x, 'Subject'), preview: x.snippet || '' });
  });
  return out;
}

function addTask_(title, thread, due) {
  if (thread && get_('tk_' + thread)) return;
  var t = { title: title.slice(0, 250), notes: thread ? 'https://mail.google.com/mail/u/0/#all/' + thread : 'Added by ' + appName_() };
  if (due) t.due = due + 'T00:00:00.000Z';
  var made = Tasks.Tasks.insert(t, '@default');
  if (thread) put_('tk_' + thread, { id: made.id, thread: thread, created: Date.now() });
}

function closeTasks_() {
  all_('tk_').slice(0, 40).forEach(function (k) {
    if (Date.now() - k.created > 30 * 86400000) return del_('tk_' + k.thread);
    var th = Gmail.Users.Threads.get('me', k.thread, { format: 'metadata', metadataHeaders: ['From'] });
    var replied = (th.messages || []).some(function (x) { return Number(x.internalDate) > k.created && (x.labelIds || []).indexOf('DRAFT') < 0 && address_(header_(x, 'From')) === me_(); });
    if (!replied) return;
    Tasks.Tasks.patch({ status: 'completed' }, '@default', k.id);
    del_('tk_' + k.thread);
  });
}

// ---------- Notes to actions ----------

function notesCard() {
  return show_(card_('Notes to actions', [text_('Paste your meeting notes.'), CardService.newTextInput().setFieldName('notes').setTitle('Notes').setMultiline(true), button_('Find actions', 'notesActions', {})]));
}

function notesActions(e) {
  var typed = input_(e, 'notes'), notes = typed || (e.gmail && e.gmail.messageId ? openMessage_(e).text : ''), tz = tz_();
  if (!notes) return note_('Please paste your notes first.');
  var r = callN8n_({ action: 'notes_actions', data: { tz: tz, today: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd (EEEE)'), notes: notes.slice(0, 6000) } });
  if (r.status !== 'ready') return show_(messageCard_(r));
  var a = r.data.actions;
  if (!a.length) return show_(card_('Notes to actions', [text_('No actions were found in these notes.')]));
  var mine = settings_().name.toLowerCase().split(' ')[0], box = CardService.newSelectionInput().setType(CardService.SelectionInputType.CHECK_BOX).setFieldName('picked').setTitle('Untick what you do not want');
  var titles = a.map(function (x) {
    var other = x.who && x.who.toLowerCase().split(' ')[0] !== mine;
    return { t: (x.type === 'meeting' ? 'Schedule: ' : '') + (other ? 'Ask ' + x.who + ': ' : '') + x.what, d: x.due };
  });
  titles.forEach(function (x, i) { box.addItem(x.t + (x.d ? ' (by ' + x.d + ')' : ''), String(i), true); });
  return show_(card_('Actions found', [box, text_('They will be added to your Google Tasks. Actions for a colleague are added as a reminder for you to ask them.'), button_('Create tasks', 'createTasks', { tasks: JSON.stringify(titles) })]));
}

function createTasks(e) {
  var t = JSON.parse(param_(e, 'tasks')), f = (((e.commonEventObject || {}).formInputs || {}).picked || {}).stringInputs, picked = (f && f.value) || [];
  if (!picked.length) return note_('Please tick at least one action.');
  picked.forEach(function (i) { if (t[i]) addTask_(t[i].t, '', t[i].d); });
  return home_(picked.length + ' tasks added to Google Tasks.');
}

// ---------- Home screen ----------

function homeCard_(msg) {
  var tz = tz_(), fus = followUps_(), prs = all_('pr_'), w = [];
  if (prop_('LOGO_URL')) w.push(CardService.newImage().setImageUrl(prop_('LOGO_URL')).setAltText(appName_()));
  if (msg) w.push(text_('<b>' + safe_(msg) + '</b>'));
  var row = function (top, bottom, fn, id) { return CardService.newDecoratedText().setText(safe_(top)).setBottomLabel(bottom.slice(0, 200)).setWrapText(true).setOnClickAction(action_(fn, { id: id })); };
  var next = function (f) { var x = f.emails.filter(function (y) { return y.status === 'waiting'; })[0]; return x ? 'Next: ' + label_(new Date(x.at), tz) : ''; };
  var by = function (s) { return fus.filter(function (f) { return f.status === s; }); };
  var group = function (title, rows) { if (rows.length) { w.push(text_('<b>' + title + '</b>')); w = w.concat(rows); } };
  group('Needs you', by('needs_you').map(function (f) { return row(f.name, f.reason, 'openFollowUp', f.id); }).concat(prs.filter(function (p) { return p.status === 'needs_you'; }).map(function (p) { return row(p.name, p.reason, 'openTimes', p.thread); })));
  group('Running', by('running').map(function (f) { return row(f.name, (f.reason ? f.reason + '. ' : '') + next(f), 'openFollowUp', f.id); }).concat(prs.filter(function (p) { return p.status === 'open'; }).map(function (p) { return row(p.name, 'Waiting for the client to pick a time', 'openTimes', p.thread); })));
  group('Paused', by('paused').map(function (f) { return row(f.name, f.reason || f.subject, 'openFollowUp', f.id); }));
  group('Finished', by('done').concat(by('stopped')).sort(function (a, b) { return (b.ended || 0) - (a.ended || 0); }).slice(0, 5).map(function (f) { return row(f.name, STATUS[f.status] + (f.reason ? ': ' + f.reason : ''), 'openFollowUp', f.id); }));
  if (!fus.length && !prs.length) w.push(text_('Open a client email to start, or look up a company.'));
  w.push(CardService.newTextInput().setFieldName('company').setTitle('Company name or website'));
  w.push(button_('Search company', 'searchCompany', {}));
  w.push(button_('Today\'s summary', 'dailyNow', {}));
  w.push(button_('Notes to actions', 'notesCard', {}));
  if (by('running').length) w.push(button_('Pause everything', 'pauseAll', {}));
  w.push(button_('Check for replies now', 'checkNow', {}));
  w.push(button_('Settings', 'settingsCard', {}));
  w.push(button_('Check connection', 'checkConnection', {}));
  var seen = get_('checked');
  w.push(text_((limited_() ? 'Automatic emails go only to: ' + safe_(sendList_().join(', ')) + '. ' : '') + (sendingOn_() ? '' : 'Automatic sending is switched off by the admin. ') + (seen ? 'Last check: ' + safe_(label_(new Date(seen), tz)) : '')));
  return card_(appName_(), w);
}

function home_(msg) {
  return CardService.newActionResponseBuilder().setNavigation(CardService.newNavigation().popToRoot().pushCard(homeCard_(msg))).setNotification(CardService.newNotification().setText(msg.slice(0, 200))).build();
}

// ---------- Shared tools ----------

// Script Property SEND_ONLY_TO: domains or addresses that automatic email may reach. Missing or * = everyone.
var NOT_ALLOWED = 'Automatic emails to this address are not allowed.';
function sendList_() { return (prop_('SEND_ONLY_TO') || '*').toLowerCase().split(/[\s,]+/).filter(String); }
function limited_() { return sendList_().indexOf('*') < 0; }
function allowed_(email) { var l = sendList_(), e = String(email).toLowerCase(); return l.some(function (x) { return x === '*' || x === e || x === e.split('@')[1]; }); }
// Script Property SENDING_ON = no stops all automatic email and invites
function sendingOn_() { return String(PropertiesService.getScriptProperties().getProperty('SENDING_ON') || 'yes').toLowerCase() !== 'no'; }

function ensureTimer_() {
  try {
    if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'hourlyCheck'; })) ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();
    return '';
  } catch (err) {
    console.error('Timer failed: ' + err.message);
    return 'The hourly timer could not be switched on, so nothing will be sent by itself. Use "Check for replies now", and tell your admin.';
  }
}

function sendMail_(m) {
  var clean = function (v) { return String(v || '').replace(/[\r\n]+/g, ' ').trim(); };
  var subject = clean(m.subject);
  if (m.thread && !/^re:/i.test(subject)) subject = 'Re: ' + subject;
  if (/[^\x20-\x7e]/.test(subject)) subject = '=?UTF-8?B?' + Utilities.base64Encode(subject, Utilities.Charset.UTF_8) + '?=';
  var h = ['To: ' + clean(m.to), 'Subject: ' + subject, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64'];
  if (m.replyTo) h.push('In-Reply-To: ' + clean(m.replyTo), 'References: ' + clean(m.replyTo));
  var raw = h.join('\r\n') + '\r\n\r\n' + Utilities.base64Encode(m.body, Utilities.Charset.UTF_8).replace(/(.{76})/g, '$1\r\n');
  var msg = { raw: Utilities.base64EncodeWebSafe(raw, Utilities.Charset.UTF_8) };
  if (m.thread) msg.threadId = m.thread;
  return Gmail.Users.Messages.send(msg, 'me');
}

function fullMessage_(e) {
  var m = openMessage_(e), g = GmailApp.getMessageById(e.gmail.messageId), me = me_();
  m.date = g.getDate();
  m.people = emails_([m.email, g.getTo(), g.getCc()].join(',')).filter(function (x) { return x !== me; }).slice(0, 20);
  return m;
}

function threadId_(e) {
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  return Gmail.Users.Messages.get('me', GmailApp.getMessageById(e.gmail.messageId).getId(), { format: 'minimal' }).threadId;
}

function body_(id) {
  var found = '', html = '';
  (function walk(p) {
    if (!p) return;
    var data = (p.body || {}).data;
    if (data && data.length && !p.filename) {
      var t = Utilities.newBlob(typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data).getDataAsString('UTF-8');
      if (p.mimeType === 'text/plain' && !found) found = t;
      if (p.mimeType === 'text/html' && !html) html = t;
    }
    (p.parts || []).forEach(walk);
  })(Gmail.Users.Messages.get('me', id, { format: 'full' }).payload);
  return found || html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function lastMeeting_(email, tz) {
  var now = new Date(), r = Calendar.Events.list('primary', { q: email, timeMin: new Date(now.getTime() - 60 * 86400000).toISOString(), timeMax: now.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 50 });
  var ev = (r.items || []).filter(function (x) { return x.start && x.start.dateTime && x.status !== 'cancelled' && (x.attendees || []).some(function (a) { return String(a.email).toLowerCase() === email; }); }).pop();
  return ev ? 'Title: ' + (ev.summary || '') + '\nDate: ' + Utilities.formatDate(new Date(ev.start.dateTime), tz, 'EEEE, MMMM d') + '\nNotes: ' + String(ev.description || '').replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, '').slice(0, 1000) : '';
}

// The hour this client usually writes, in the person's own time zone
function usualHour_(email, tz) {
  if (!/^[^\s"(){}<>]+@[^\s"(){}<>]+$/.test(email)) return 10;
  var r = Gmail.Users.Messages.list('me', { q: 'from:' + email, maxResults: 5 });
  var h = (r.messages || []).map(function (x) { return Number(Utilities.formatDate(new Date(Number(Gmail.Users.Messages.get('me', x.id, { format: 'minimal' }).internalDate)), tz, 'H')); }).sort(function (a, b) { return a - b; });
  return h.length ? Math.min(17, Math.max(8, h[Math.floor(h.length / 2)])) : 10;
}

function tz_() {
  var s = get_('settings') || {};
  if (s.tz) return s.tz;
  s.tz = Calendar.Events.list('primary', { maxResults: 1 }).timeZone || Session.getScriptTimeZone();
  put_('settings', s);
  return s.tz;
}

function locked_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) return note_('A check is running. Please try again in a minute.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function me_() { return Session.getEffectiveUser().getEmail().toLowerCase(); }
function nameFromEmail_(a) { var n = String(a).split('@')[0].split(/[._]/)[0]; return n.charAt(0).toUpperCase() + n.slice(1); }
function address_(from) { var m = String(from).match(/<([^>]+)>/); return (m ? m[1] : String(from)).trim().toLowerCase(); }
function header_(x, name) { var h = ((x.payload || {}).headers || []).filter(function (i) { return i.name.toLowerCase() === name.toLowerCase(); })[0]; return h ? h.value : ''; }
function emails_(t) { return (String(t || '').toLowerCase().match(/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 30); }
function squash_(t) { return String(t).replace(/\s+/g, ' ').toLowerCase(); }
function label_(d, tz) { return Utilities.formatDate(d, tz, 'EEEE, MMMM d, h:mm a z'); }
function addMin_(d, n) { return new Date(d.getTime() + n * 60000); }
function isWorkday_(d, tz) { return Number(Utilities.formatDate(d, tz, 'u')) < 6; }
function at_(d, hour, tz) { return Utilities.parseDate(Utilities.formatDate(d, tz, 'yyyy-MM-dd') + ' ' + (hour < 10 ? '0' : '') + hour + ':00', tz, 'yyyy-MM-dd HH:mm'); }
function later_(from, days, hour, tz) {
  var d = at_(from, 12, tz), n = 0;
  while (n < days) { d = new Date(d.getTime() + 86400000); if (isWorkday_(d, tz)) n++; }
  return at_(d, hour, tz);
}
function clamp_(v, lo, hi, or) { var n = Math.round(Number(v)); return n ? Math.min(hi, Math.max(lo, n)) : or; }
function hash_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, t, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function props_() { return PropertiesService.getUserProperties(); }
function get_(k) { var v = props_().getProperty(k); return v ? JSON.parse(v) : null; }
function put_(k, v) { props_().setProperty(k, JSON.stringify(v)); }
function del_(k) { props_().deleteProperty(k); }
function all_(prefix) { var p = props_().getProperties(); return Object.keys(p).filter(function (k) { return k.indexOf(prefix) === 0; }).map(function (k) { return JSON.parse(p[k]); }); }
function param_(e, k) { return String((((e || {}).commonEventObject || {}).parameters || {})[k] || ''); }
function note_(t) { return CardService.newActionResponseBuilder().setNotification(CardService.newNotification().setText(t)).build(); }
function action_(fn, params) { return CardService.newAction().setFunctionName(fn).setParameters(params || {}).setLoadIndicator(CardService.LoadIndicator.SPINNER); }
function pick_(type, name, title, items, chosen) {
  var s = CardService.newSelectionInput().setType(type).setFieldName(name).setTitle(title);
  items.forEach(function (i) { s.addItem(i[0], i[1], i[1] === chosen); });
  return s;
}
function radio_(name, title, items, chosen) { return pick_(CardService.SelectionInputType.RADIO_BUTTON, name, title, items, chosen); }
function drop_(name, title, items, chosen) { return pick_(CardService.SelectionInputType.DROPDOWN, name, title, items, chosen); }

// ---------- helpers ----------

function callN8n_(data) {
  var failed = { status: 'error', message: 'The assistant could not be reached. Please try again, or tell your admin.' };
  try {
    var url = PropertiesService.getScriptProperties().getProperty('N8N_URL');
    if (!url) return { status: 'error', message: 'Setup is not finished: N8N_URL is missing.' };
    data.id_token = ScriptApp.getIdentityToken();
    var res = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(data), muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return failed;
    var out = JSON.parse(res.getContentText());
    return out && out.status ? out : failed;
  } catch (err) {
    console.error('n8n call failed: ' + err.message); // never log email text
    return failed;
  }
}

function openMessage_(e) {
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  var m = GmailApp.getMessageById(e.gmail.messageId);
  var from = m.getFrom();
  var match = from.match(/<([^>]+)>/);
  var email = (match ? match[1] : from).trim().toLowerCase();
  var name = match ? from.slice(0, from.indexOf('<')).replace(/"/g, '').trim() : '';
  return { email: email, name: name, firstName: firstName_(name), subject: m.getSubject(), text: latestText_(m.getPlainBody()) };
}

function firstName_(name) {
  var n = name.indexOf(',') > -1 ? name.split(',')[1].trim() : name;
  var first = n.split(/\s+/)[0] || '';
  return first.length > 1 && first.indexOf('@') === -1 ? first : '';
}

// Keeps the newest message and drops the quoted history below it
function latestText_(body) {
  var t = String(body || '').replace(/\r/g, '');
  var cuts = [/\nOn [^\n]{5,200}(\n[^\n]{0,200})?wrote:\s*\n/, /\n-{2,}\s*Original Message\s*-{2,}/i, /\nFrom: [^\n]+\n(Sent|Date): /];
  cuts.forEach(function (re) { var i = t.search(re); if (i > 20) t = t.slice(0, i); });
  return t.trim().slice(0, 6000);
}

// Colleagues share the company domain. COMPANY_DOMAIN may hold several, separated by commas.
function isColleague_(email) {
  var own = (prop_('COMPANY_DOMAIN') || me_().split('@')[1] || '').toLowerCase().split(/[\s,]+/).filter(String);
  return own.indexOf(String(email).toLowerCase().split('@')[1] || '') > -1;
}

function input_(e, name) {
  var f = e && e.commonEventObject && e.commonEventObject.formInputs && e.commonEventObject.formInputs[name];
  return f && f.stringInputs && f.stringInputs.value ? String(f.stringInputs.value[0] || '').trim() : '';
}

function messageCard_(r) {
  var titles = { ok: 'Connected', coming_soon: 'Coming soon', no_access: 'No access', not_found: 'Client not found',
    no_company_access: 'No access to this client', needs_person: 'Needs a person', error: 'Please try again' };
  return card_(titles[r.status] || appName_(), [text_(safe_(r.message))]);
}

function card_(title, widgets) {
  var section = CardService.newCardSection(), header = CardService.newCardHeader().setTitle(title);
  if (prop_('ICON_URL')) header.setImageUrl(prop_('ICON_URL')).setImageAltText(appName_());
  widgets.forEach(function (w) { section.addWidget(w); });
  return CardService.newCardBuilder().setHeader(header).addSection(section).build();
}

function show_(card) {
  return CardService.newActionResponseBuilder().setNavigation(CardService.newNavigation().pushCard(card)).build();
}

function text_(html) { return CardService.newTextParagraph().setText(html); }

function button_(label, fn, params) {
  return CardService.newTextButton().setText(label)
    .setOnClickAction(CardService.newAction().setFunctionName(fn).setParameters(params).setLoadIndicator(CardService.LoadIndicator.SPINNER));
}

function safe_(s) { return String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
