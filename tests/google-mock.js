// A pretend Gmail, Calendar, Tasks and CardService, so Code.gs can run without Google.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { DateTime } = require('luxon');

// Java date patterns (Apps Script) to luxon patterns
const pattern = (p) => p.split(/('[^']*')/).map((x) => x[0] === "'" ? x : x.replace(/EEEE/g, 'cccc').replace(/EEE/g, 'ccc').replace(/\bu\b/g, 'E').replace(/\bz\b/g, 'ZZZZ')).join('');

// Every CardService call becomes plain data: { kind, props, items }
function builder(kind) {
  const node = { kind, props: {}, items: [] };
  const api = new Proxy({}, { get(_, k) {
    if (k === 'node') return node;
    if (k === 'build') return () => node;
    return (...a) => {
      const v = a.map((x) => (x && x.node ? x.node : x));
      if (k === 'addWidget' || k === 'addSection') node.items.push(v[0]);
      else if (k === 'addItem') node.items.push({ text: v[0], value: v[1], selected: v[2] });
      else if (k === 'popToRoot') node.props.popToRoot = true;
      else node.props[String(k).replace(/^(set|push)/, '').replace(/^./, (c) => c.toLowerCase())] = v.length > 1 ? v : v[0];
      return api;
    };
  } });
  return api;
}
const CardService = new Proxy({}, { get(_, k) {
  if (/^new/.test(String(k))) return () => builder(String(k).slice(3));
  return new Proxy({}, { get: (_t, v) => String(v) }); // enums such as SelectionInputType.DROPDOWN
} });

function start({ me = 'alex@example.com', props = {}, now, answers = {} } = {}) {
  const w = { me, now: DateTime.fromISO(now || '2027-01-04T10:00', { zone: 'America/New_York' }).toMillis(),
    script: { N8N_URL: 'https://n8n.example.com/webhook/gmail-assistant', COMPANY_DOMAIN: 'example.com', ...props },
    user: {}, messages: [], events: [], tasks: [], triggers: [], sent: [], calls: [], drafts: [], answers };
  const tz = 'America/New_York';
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(w.now); } static now() { return w.now; } }
  const store = (o) => ({ getProperty: (k) => (k in o ? o[k] : null), setProperty: (k, v) => { o[k] = String(v); }, deleteProperty: (k) => { delete o[k]; }, getProperties: () => ({ ...o }) });
  const addr = (f) => (f.match(/<([^>]+)>/) || [, f])[1].toLowerCase();
  const raw = (m) => ({ id: m.id, threadId: m.thread, internalDate: String(m.at), labelIds: m.labels || ['INBOX'], snippet: m.body.slice(0, 100),
    payload: { mimeType: 'text/plain', body: { data: Buffer.from(m.body).toString('base64url') }, headers: Object.entries({ From: m.from, To: m.to || me, Subject: m.subject, 'Message-ID': '<' + m.id + '@mail>', ...(m.headers || {}) }).map(([name, value]) => ({ name, value })) } });
  w.receive = (m) => { const x = { id: 'm' + (w.messages.length + 1), thread: 't1', at: w.now, subject: 'Hello', body: '', ...m }; w.messages.push(x); return x; };
  const gm = (id) => { const m = w.messages.find((x) => x.id === id); return { getId: () => m.id, getFrom: () => m.from, getTo: () => m.to || me, getCc: () => m.cc || '', getSubject: () => m.subject, getPlainBody: () => m.body, getDate: () => new FakeDate(m.at), createDraftReply: (body) => { w.drafts.push(body); return { draft: body }; } }; };
  const g = {
    console: { log() {}, error: (t) => { w.lastError = t; } }, Date: FakeDate, JSON, Math, Object, Array, String, Number, RegExp, Error, CardService,
    PropertiesService: { getScriptProperties: () => store(w.script), getUserProperties: () => store(w.user) },
    Session: { getEffectiveUser: () => ({ getEmail: () => me }), getScriptTimeZone: () => 'Etc/UTC' },
    ScriptApp: { getIdentityToken: () => 'signed-token', getProjectTriggers: () => w.triggers.map((h) => ({ getHandlerFunction: () => h })),
      newTrigger: (h) => ({ timeBased: () => ({ everyHours: () => ({ create: () => { if (w.noTimer) throw new Error('not allowed'); w.triggers.push(h); } }) }) }) },
    LockService: { getUserLock: () => ({ tryLock: () => !w.locked, releaseLock() {} }) },
    UrlFetchApp: { fetch: (url, o) => { const b = JSON.parse(o.payload); w.calls.push(b); if (w.down) return { getResponseCode: () => 503, getContentText: () => 'down' };
      const a = w.answers[b.action]; const out = typeof a === 'function' ? a(b) : a || { status: 'coming_soon', message: 'This feature is coming soon.' }; return { getResponseCode: () => 200, getContentText: () => JSON.stringify(out) }; } },
    Utilities: { Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { MD5: 'md5' }, getUuid: () => crypto.randomUUID(),
      formatDate: (d, z, p) => DateTime.fromMillis(d.getTime(), { zone: z, locale: 'en-US' }).toFormat(pattern(p)),
      parseDate: (t, z, p) => new FakeDate(DateTime.fromFormat(t, pattern(p), { zone: z }).toMillis()),
      base64Encode: (t) => Buffer.from(t).toString('base64'), base64EncodeWebSafe: (t) => Buffer.from(t).toString('base64url'), base64DecodeWebSafe: (t) => Buffer.from(t, 'base64url'),
      newBlob: (b) => ({ getDataAsString: () => Buffer.from(b).toString('utf8') }), computeDigest: (_a, t) => [...crypto.createHash('md5').update(t).digest()].map((x) => (x > 127 ? x - 256 : x)) },
    GmailApp: { setCurrentMessageAccessToken() {}, getMessageById: gm },
    Gmail: { Users: {
      Messages: {
        list: (_u, o) => { const from = (o.q.match(/from:([^\s}]+)/) || [])[1], after = Number((o.q.match(/after:(\d+)/) || [])[1] || 0) * 1000, both = o.q[0] === '{';
          const hit = w.messages.filter((m) => m.at >= after && (addr(m.from) === from || (both && addr(m.to || me) === from))).slice(-o.maxResults).reverse(); return hit.length ? { messages: hit.map((m) => ({ id: m.id, threadId: m.thread })) } : {}; },
        get: (_u, id) => raw(w.messages.find((m) => m.id === id)),
        send: (m) => { if (w.sendFails) throw new Error('network'); const text = Buffer.from(m.raw, 'base64url').toString(), [head, body] = text.split('\r\n\r\n');
          const to = head.match(/^To: (.*)$/m)[1].trim(), subject = head.match(/^Subject: (.*)$/m)[1].trim(), x = w.receive({ from: me, to, subject, body: Buffer.from(body, 'base64').toString(), thread: m.threadId || 'new' + w.messages.length, labels: ['SENT'] });
          w.sent.push({ to, subject, body: x.body, thread: m.threadId }); return { id: x.id }; } },
      Threads: { get: (_u, id) => ({ messages: w.messages.filter((m) => m.thread === id).map(raw) }),
        list: () => ({ threads: [...new Set(w.messages.map((m) => m.thread))].map((id) => ({ id })) }) } } },
    Calendar: { Events: {
      list: (_c, o) => ({ timeZone: tz, items: w.events.filter((e) => (!o.timeMin || new Date(e.end.dateTime) > new Date(o.timeMin)) && (!o.timeMax || new Date(e.start.dateTime) < new Date(o.timeMax))).sort((a, b) => new Date(a.start.dateTime) - new Date(b.start.dateTime)) }),
      get: (_c, id) => w.events.find((e) => e.id === id),
      insert: (e, _c, o) => { if (w.events.some((x) => x.id === e.id)) throw new Error('The requested identifier already exists.'); w.events.push(e); w.invite = { e, o }; return e; },
      patch: (p, _c, id) => Object.assign(w.events.find((e) => e.id === id), p) },
      Freebusy: { query: (o) => ({ calendars: Object.fromEntries(o.items.map((i) => [i.id, { busy: i.id === me ? w.events.map((e) => ({ start: e.start.dateTime, end: e.end.dateTime })) : [] }])) }) } },
    Tasks: { Tasks: { insert: (t) => { const x = { id: 'k' + (w.tasks.length + 1), status: 'needsAction', ...t }; w.tasks.push(x); return x; }, patch: (p, _l, id) => Object.assign(w.tasks.find((t) => t.id === id), p) } }
  };
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), g);
  w.run = g;
  w.at = (iso) => { w.now = DateTime.fromISO(iso, { zone: tz }).toMillis(); };
  w.event = (id, inputs = {}, parameters = {}) => ({ gmail: { messageId: id, accessToken: 'x' }, commonEventObject: { parameters, formInputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, { stringInputs: { value: [].concat(v).map(String) } }])) } });
  w.busy = (id, summary, from, minutes, o = {}) => { const s = DateTime.fromISO(from, { zone: tz }); w.events.push({ id, summary, start: { dateTime: s.toISO() }, end: { dateTime: s.plus({ minutes }).toISO() }, organizer: { self: true }, attendees: [], ...o }); };
  return w;
}

// Helpers to read a card
const cardOf = (r) => (r.kind === 'CardBuilder' ? r : r.props.navigation && r.props.navigation.props.card);
const widgets = (r) => { const c = cardOf(r); return c ? c.items.flatMap((s) => s.items) : []; };
const titleOf = (r) => cardOf(r).props.header.props.title;
const textOf = (r) => JSON.stringify(r);
const field = (r, name) => widgets(r).find((x) => x.props.fieldName === name);
const button = (r, label) => widgets(r).find((x) => x.kind === 'TextButton' && x.props.text === label);
module.exports = { start, cardOf, widgets, titleOf, textOf, field, button };
