const test = require('node:test'), assert = require('node:assert/strict');
const { start, titleOf, textOf, field, button, widgets } = require('./google-mock');

const SAM = 'Sam Rivera <sam@client.example>';
const bodies = ['Hi Sam,\n\nCould you send the files?', 'Hi Sam,\n\nA short reminder about the files.'];
const answers = {
  ping: { status: 'ok', message: 'Connected. Hello Alex.' },
  prepare_reply: { status: 'ready', client_name: 'Client Co', message: 'Draft ready.', body: 'Hi Sam,\n\nYes.', warnings: ['Read <this>'], sources: ['Product guide'] },
  read_times: { status: 'ready', data: { title: 'Demo', agenda: 'Results', times: [{ start: '2027-01-05T15:00:00Z', minutes: 45, tz_known: true }], confirmed: [], clear: false } },
  followup_prepare: { status: 'ready', data: { purpose: 'documents', goal: 'Send the files', emails: bodies, warnings: [] } },
  daily_summary: (b) => ({ status: 'ready', data: { items: b.data.threads.map((t) => ({ i: t.i, task: 'Answer Sam', urgent: true, needs_reply: true })) } }),
  notes_actions: { status: 'ready', data: { actions: [{ what: 'Send guide', who: 'Alex', due: '2027-01-08', type: 'task' }, { what: 'Check import', who: 'Priya', due: '', type: 'task' }] } }
};
const setup = (o = {}) => { const w = start({ answers: { ...answers, ...(o.answers || {}) }, props: o.props, now: o.now }); w.mail = w.receive({ from: SAM, subject: 'Rollout', body: 'Can we talk Tuesday at 10?' }); return w; };
const follow = (w) => { w.now += 60000; return w.run.startFollowUp(w.event(w.mail.id, { f_days: 1, f_hour: 10, f_purpose: 'documents', f_goal: 'Send the files', f_body0: bodies[0], f_body1: bodies[1] }, { count: '2' })); };
const state = (w) => JSON.parse(Object.entries(w.user).find(([k]) => k.startsWith('fu_'))[1]);

test('home screen works with no logo, and shows one when set', () => {
  assert.equal(titleOf(setup().run.onHomepage()), 'SideAssist');
  const w = setup({ props: { APP_NAME: 'Helper', LOGO_URL: 'https://example.com/logo.png' } });
  assert.equal(titleOf(w.run.onHomepage()), 'Helper');
  assert.match(textOf(w.run.onHomepage()), /logo\.png/);
});
test('connection: connected, not reachable, not set up', () => {
  const w = setup();
  assert.equal(titleOf(w.run.checkConnection()), 'Connected');
  assert.equal(w.calls[0].id_token, 'signed-token');
  w.down = true; assert.match(textOf(w.run.checkConnection()), /could not be reached/);
  assert.match(textOf(setup({ props: { N8N_URL: '' } }).run.checkConnection()), /N8N_URL is missing/);
});
test('a colleague email has no Prepare reply button, a client email has one', () => {
  const w = setup(), c = w.receive({ from: 'priya@example.com', thread: 't2' });
  assert.ok(button(w.run.onGmailMessage(w.event(w.mail.id)), 'Prepare reply'));
  assert.equal(button(w.run.onGmailMessage(w.event(c.id)), 'Prepare reply'), undefined);
});
test('look-alike domains are not colleagues, and several domains work', () => {
  const w = setup({ props: { COMPANY_DOMAIN: 'example.com, example.org' } });
  assert.equal(w.run.isColleague_('a@example.org'), true);
  assert.equal(w.run.isColleague_('a@notexample.com'), false);
  assert.equal(w.run.isColleague_('a@example.com.evil.test'), false);
  assert.equal(setup({ props: { COMPANY_DOMAIN: '' } }).run.isColleague_('b@example.com'), true);
});
test('prepare reply shows a safe, editable draft and sends nothing', () => {
  const w = setup(), r = w.run.prepareReply(w.event(w.mail.id, { note: 'Say yes' }));
  assert.equal(titleOf(r), 'Draft ready'); assert.match(textOf(r), /Read &lt;this&gt;/);
  assert.equal(w.calls[0].note, 'Say yes');
  w.run.createDraft(w.event(w.mail.id, { draft: 'Edited' }));
  assert.deepEqual(w.drafts, ['Edited']); assert.equal(w.sent.length, 0);
});
test('settings refuse a link that is not Zoom', () => {
  const w = setup();
  assert.match(textOf(w.run.saveSettings(w.event('m1', { zoom: 'https://zoom.us.evil.test/j/1', link: 'zoom' }))), /does not look like/);
  w.run.saveSettings(w.event('m1', { zoom: 'https://zoom.us/j/123', link: 'zoom', name: 'Alex', hour: 8, daily: 'off' }));
  assert.equal(JSON.parse(w.user.settings).zoom, 'https://zoom.us/j/123');
});
test('schedule: finds the time, sends one invite with the Zoom link, never two', () => {
  const w = setup(); w.run.saveSettings(w.event('m1', { zoom: 'https://zoom.us/j/123', link: 'zoom' }));
  const r = w.run.schedule(w.event(w.mail.id)), pick = field(r, 's_when').items[0];
  assert.match(pick.text, /Tuesday, January 5, 10:00 AM EST - free/);
  const e = w.event(w.mail.id, { s_when: pick.value, s_minutes: 0, s_title: 'Demo', s_people: 'sam@client.example', s_link: 'zoom' });
  assert.equal(titleOf(w.run.createInvite(e)), 'Invite sent');
  assert.equal(w.invite.e.location, 'https://zoom.us/j/123'); assert.equal(w.invite.o.sendUpdates, 'all');
  assert.equal(new Date(w.invite.e.end.dateTime) - new Date(w.invite.e.start.dateTime), 45 * 60000);
  w.run.createInvite({ ...e, commonEventObject: { ...e.commonEventObject, parameters: { force: 'yes' } } });
  assert.equal(w.events.length, 1);
});
test('time clash: client calls stay, own internal meetings can move', () => {
  const w = setup();
  w.busy('i1', 'Team sync', '2027-01-05T10:00', 30, { attendees: [{ email: 'priya@example.com' }] });
  const e = (p) => w.event(w.mail.id, { s_when: '2027-01-05T15:00:00Z|30', s_title: 'Demo', s_people: 'sam@client.example', s_link: 'meet' }, p);
  const clash = w.run.createInvite(e()); assert.equal(titleOf(clash), 'Time clash');
  const b = button(clash, 'Find a new time for this meeting'); assert.ok(b);
  const params = b.props.onClickAction.props.parameters, slots = w.run.findNewTime(w.event('m1', {}, params));
  const move = widgets(slots).find((x) => x.kind === 'TextButton').props.onClickAction.props.parameters;
  assert.equal(titleOf(w.run.moveMeeting(w.event('m1', {}, move))), 'Invite sent');
  const v = setup(); v.busy('c1', 'Client call', '2027-01-05T10:00', 30, { attendees: [{ email: 'x@other.example' }] });
  const c = v.run.createInvite(v.event(v.mail.id, { s_when: '2027-01-05T15:00:00Z|30', s_people: 'sam@client.example', s_link: 'meet' }));
  assert.equal(button(c, 'Find a new time for this meeting'), undefined); assert.match(textOf(c), /Client calls are not moved/);
});
test('offered times: a clear yes creates the invite, an unclear one asks', () => {
  for (const clear of [true, false]) {
    const w = setup({ answers: { read_times: { status: 'ready', data: { times: [], confirmed: clear ? [2] : [1, 2], clear } } } });
    w.run.createTimesDraft(w.event(w.mail.id, { s_people: 'sam@client.example', s_title: 'Demo', s_link: 'meet' }));
    w.now += 60000; w.receive({ from: w.me, to: SAM, body: w.drafts[0], labels: ['SENT'] });
    w.now += 3600000; w.receive({ from: SAM, body: 'The second one works.' });
    w.now += 60000; w.run.hourlyCheck();
    assert.equal(w.events.length, clear ? 1 : 0);
    assert.equal(/no single time is clearly confirmed/.test(textOf(w.run.onHomepage())), !clear);
  }
});
test('follow-up goes to a client by default, on the planned day, in the same conversation', () => {
  const w = setup(); assert.match(textOf(follow(w)), /Follow-up started/);
  assert.deepEqual(w.triggers, ['hourlyCheck']);
  w.run.hourlyCheck(); assert.equal(w.sent.length, 0);
  w.at('2027-01-05T10:20'); w.run.hourlyCheck(); w.run.hourlyCheck();
  assert.equal(w.sent.length, 1); assert.equal(w.sent[0].to, 'sam@client.example'); assert.equal(w.sent[0].thread, 't1'); assert.equal(w.sent[0].subject, 'Re: Rollout');
  w.at('2027-01-06T10:20'); w.run.hourlyCheck(); assert.equal(w.sent.length, 2); assert.equal(state(w).status, 'done');
});
test('follow-up reacts to each kind of reply', () => {
  for (const [outcome, status] of [['done', 'done'], ['refused', 'stopped'], ['passed_on', 'needs_you'], ['other', 'needs_you'], ['out_of_office', 'running']]) {
    const w = setup({ answers: { reply_read: { status: 'ready', data: { outcome, summary: 'x', return_date: outcome === 'out_of_office' ? '2027-01-20' : '' } } } });
    follow(w); w.now += 3600000; w.receive({ from: SAM, body: 'Reply' }); w.at('2027-01-05T10:20'); w.run.hourlyCheck();
    assert.equal(w.sent.length, 0, outcome); assert.equal(state(w).status, status, outcome);
    if (outcome === 'out_of_office') assert.ok(state(w).emails[0].at > Date.parse('2027-01-20'));
  }
});
test('follow-up stops for a bounce and pauses when the person writes', () => {
  const a = setup(); follow(a); a.now += 60000; a.receive({ from: 'mailer-daemon@googlemail.com' }); a.run.hourlyCheck(); assert.equal(state(a).status, 'stopped');
  const b = setup(); follow(b); b.now += 60000; b.receive({ from: b.me }); b.run.hourlyCheck(); assert.equal(state(b).status, 'paused');
});
test('a send that may have failed is never tried again', () => {
  const w = setup(); follow(w); w.sendFails = true; w.at('2027-01-05T10:20'); w.run.hourlyCheck(); w.sendFails = false; w.run.hourlyCheck();
  assert.equal(w.sent.length, 0); assert.equal(state(w).status, 'needs_you');
});
test('no automatic email at night or on a weekend', () => {
  const w = setup(); follow(w);
  w.at('2027-01-05T20:00'); w.run.hourlyCheck(); w.at('2027-01-09T11:00'); w.run.hourlyCheck(); assert.equal(w.sent.length, 0);
});
test('SEND_ONLY_TO limits and SENDING_ON stops automatic email', () => {
  const w = setup({ props: { SEND_ONLY_TO: 'example.com' } });
  assert.equal(titleOf(w.run.followUp(w.event(w.mail.id))), 'Address not allowed');
  assert.match(textOf(follow(w)), /not allowed/); assert.match(textOf(w.run.onHomepage()), /go only to: example\.com/);
  const v = setup({ props: { SENDING_ON: 'no' } }); follow(v); v.at('2027-01-05T10:20'); v.run.hourlyCheck(); assert.equal(v.sent.length, 0);
});
test('text with [brackets] cannot be started', () => {
  const w = setup(), r = w.run.startFollowUp(w.event(w.mail.id, { f_body0: 'Hi, see [document name]' }, { count: '1' }));
  assert.match(textOf(r), /brackets/); assert.equal(Object.keys(w.user).some((k) => k.startsWith('fu_')), false);
});
test('pause everything, and hand over to colleagues only', () => {
  const w = setup(); follow(w); w.run.pauseAll(); assert.equal(state(w).status, 'paused');
  const id = { id: state(w).id };
  assert.match(textOf(w.run.handOver(w.event('m1', { f_colleague: 'x@other.example' }, id))), /colleague/); assert.equal(w.sent.length, 0);
  w.run.handOver(w.event('m1', { f_colleague: 'priya@example.com' }, id)); assert.equal(w.sent[0].to, 'priya@example.com'); assert.equal(state(w).status, 'stopped');
});
test('morning summary arrives once and a task closes after the reply', () => {
  const w = setup(); w.run.saveSettings(w.event('m1', { daily: 'on', hour: 8, link: 'meet' }));
  w.run.hourlyCheck(); w.run.hourlyCheck();
  assert.equal(w.sent.filter((x) => x.to === w.me).length, 1); assert.equal(w.tasks.length, 1);
  w.now += 60000; w.receive({ from: w.me, to: SAM, labels: ['SENT'] }); w.run.hourlyCheck(); assert.equal(w.tasks[0].status, 'completed');
});
test('notes to actions adds only the ticked tasks', () => {
  const w = setup(), r = w.run.notesActions(w.event('m1', { notes: 'Notes' }));
  assert.match(textOf(r), /Ask Priya: Check import/);
  w.run.createTasks(w.event('m1', { picked: ['1'] }, button(r, 'Create tasks').props.onClickAction.props.parameters));
  assert.deepEqual(w.tasks.map((t) => t.title), ['Ask Priya: Check import']);
});
test('a timer that cannot start is reported', () => { const w = setup(); w.noTimer = true; assert.match(textOf(follow(w)), /timer could not be switched on/); });
