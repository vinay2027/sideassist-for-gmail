const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { DateTime } = require('luxon');
const dirs = ['../n8n/workflows', '../n8n/run-by-hand'].map((d) => path.join(__dirname, d));
const flows = dirs.flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))));
const flow = (n) => flows.find((w) => w.name === 'Assistant - ' + n);
// Runs one Code node with made-up input
const run = (w, node, input, others = {}) => {
  const wrap = (v) => { const l = [].concat(v).map((json) => ({ json })); return { first: () => l[0], all: () => l }; };
  return new Function('$input', '$', 'DateTime', flow(w).nodes.find((n) => n.name === node).parameters.jsCode)(wrap(input), (n) => { if (!(n in others)) throw new Error('No input for ' + n); return wrap(others[n]); }, DateTime)[0].json;
};

test('every link, node name and called workflow exists, and no credential is stored', () => {
  const ids = flows.map((w) => w.id); assert.equal(new Set(ids).size, flows.length);
  for (const w of flows) {
    const names = w.nodes.map((n) => n.name), text = JSON.stringify(w);
    assert.equal(new Set(names).size, names.length);
    for (const [from, c] of Object.entries(w.connections)) { assert.ok(names.includes(from)); c.main.flat().forEach((x) => assert.ok(names.includes(x.node))); }
    for (const m of text.matchAll(/\$\('([^']+)'\)/g)) assert.ok(names.includes(m[1]), w.name + ' uses ' + m[1]);
    for (const n of w.nodes) {
      assert.equal(n.credentials, undefined);
      if (n.type.endsWith('.executeWorkflow')) {
        const t = flows.find((x) => x.id === n.parameters.workflowId.value); assert.ok(t);
        const wants = t.nodes.find((x) => x.type.endsWith('Trigger')).parameters.workflowInputs.values.map((v) => v.name).sort();
        assert.deepEqual(Object.keys(n.parameters.workflowInputs.value).sort(), wants, w.name + ' > ' + n.name);
      }
    }
    assert.equal(w.active, false);
  }
});
test('HubSpot is only read: no request changes a record', () => {
  for (const w of flows) for (const n of w.nodes) if (String(n.parameters.url || '').includes('hubapi.com')) assert.ok(n.parameters.method === 'GET' || n.parameters.url.endsWith('/search'), n.name);
});

const SET = { supabase_url: 'x', company_domains: ['example.com'], google_client_ids: ['good'], teams: { prepare_reply: ['success', 'all'], company_search: ['success'], read_times: ['success'] } };
const token = { email: 'alex@example.com', email_verified: 'true', exp: Date.now() / 1000 + 600, aud: 'good' };
const read = (t, body = { action: 'ping' }) => run('Front door', 'Read the request', { ...token, ...t }, { Settings: SET, Webhook: { body } });
test('front door refuses a bad sign-in', () => {
  assert.equal(read({}).ok, true);
  assert.match(read({ email: 'a@other.example' }).message, /only for company accounts/);
  assert.match(read({ email: 'a@evil-example.com' }).message, /only for company accounts/);
  assert.match(read({ email_verified: 'false' }).message, /could not confirm/);
  assert.match(read({ exp: 1 }).message, /expired/);
  assert.match(read({ aud: 'other' }).message, /Client ID to add in n8n: other/);
});
test('front door checks person, team and request', () => {
  const decide = (r, p) => run('Front door', 'Decide', { body: p ? [p] : [] }, { Settings: SET, 'Read the request': { ...read({}), ...r } });
  const alex = { name: 'Alex', team: 'success', access: 'all' }, reply = { action: 'prepare_reply', client_email: 's@client.example', email_text: 'Hi' };
  assert.equal(decide({}, null).status, 'no_access');
  assert.equal(decide(reply, alex).go, true);
  assert.equal(decide(reply, { ...alex, team: 'sales' }).status, 'coming_soon');
  assert.equal(decide({ action: 'constructor' }, alex).status, 'coming_soon');
  assert.equal(decide({ ...reply, client_email: 'b@example.com' }, alex).status, 'error');
  assert.equal(decide({ action: 'read_times' }, alex).helper, true);
});
test('client access: all, owner, account manager, and nobody else', () => {
  const co = { id: '7', properties: { name: 'Client Co', hubspot_owner_id: '5', account_manager: 'Priya Example' } };
  const go = (r, owner) => run('Find client and access', 'Decide access', { results: owner ? [{ id: owner }] : [] }, { 'Called by front door': { access: 'own', crm_name: '', ...r }, 'Build company search': { company_id: '7' }, 'Find company': { results: [co] } });
  assert.equal(go({ access: 'all' }).go, true); assert.equal(go({}, '5').go, true); assert.equal(go({ crm_name: 'Priya Example' }).go, true);
  for (const r of [go({}), go({}, '6'), go({ crm_name: 'Priya' })]) assert.equal(r.status, 'no_company_access');
});
test('prepare reply: skill and RAG passages reach the AI, and the draft is filled in', () => {
  const door = { client_name: 'Client Co', person_name: 'Alex', client_first_name: 'Sam', subject: 'Q', email_text: 'Which files?', note: '', hubspot_company_id: '7' };
  const build = (skill, rag) => run('Prepare reply', 'Build AI request', rag, { 'Called by front door': door, 'Get skill': skill, Settings: { model: 'm' } });
  const q = build({ status: 'ok', skill_text: 'WRITE WARMLY' }, { status: 'found', passages: [{ text: 'PDF works', source: 'Guide > Files' }] });
  assert.match(q.request.messages[0].content, /^WRITE WARMLY/); assert.match(q.request.messages[1].content, /PDF works.*Guide > Files/); assert.equal(q.passages, 1);
  assert.equal(build({ status: 'not_found' }, {}).go, false);
  assert.equal(build({ status: 'ok', skill_text: 'x' }, { error: 'down' }).passages, 0);
  const check = (ai, passages = 1) => run('Prepare reply', 'Check draft', { choices: [{ message: { content: JSON.stringify(ai) } }] }, { 'Called by front door': door, 'Build AI request': { passages, request: { model: 'm' } } });
  const ok = check({ status: 'ok', body: 'Hi {{first_name}},\n\nThe plan is $500 a month.\n\nKind regards,\n{{sender_name}}' });
  assert.equal(ok.status, 'ready'); assert.match(ok.body, /Hi Sam,[\s\S]*\$500[\s\S]*Alex$/); assert.deepEqual(ok.warnings, []);
  assert.match(check({ status: 'ok', body: 'Hi' }, 0).warnings[0], /Nothing was found in the knowledge base/);
  assert.equal(check({ status: 'missing_facts', body: '', missing_facts: ['launch date'] }).status, 'needs_person');
  assert.equal(check({ status: 'ok', body: 'password: abc' }).status, 'needs_person');
  assert.equal(run('Prepare reply', 'Check draft', { error: 'x' }, { 'Called by front door': door, 'Build AI request': { request: { model: 'm' } } }).status, 'error');
});
test('get skill puts the general text first, then the category text', () => {
  const s = run('Get skill', 'Put skill together', { body: [{ category: 'plan-b', skill_text: 'B' }, { category: 'all', skill_text: 'A' }] });
  assert.equal(s.skill_text, 'A\n\nB'); assert.equal(run('Get skill', 'Put skill together', { error: 'x' }).status, 'not_found');
});
test('RAG: documents are split at headings and long parts, with no text lost', () => {
  const split = (text, o = {}) => run('RAG add knowledge', 'Split into passages', { title: 'Guide', category: '', text, ...o });
  const a = split('Intro\n## One\nFirst\nline\n\nSecond\n### Two\nThird');
  assert.deepEqual(a.chunks, [{ section: '', body: 'Intro' }, { section: 'One', body: 'First\nline\n\nSecond' }, { section: 'Two', body: 'Third' }]); assert.equal(a.category, 'all');
  const words = Array.from({ length: 900 }, (_, i) => 'word' + i).join(' '), long = split(words);
  assert.ok(long.chunks.length > 4 && long.chunks.every((c) => c.body.length <= 1200)); assert.equal(long.chunks.map((c) => c.body).join(' '), words);
  assert.throws(() => split(''), /no text/); assert.throws(() => split('x', { title: '' }), /title/);
  assert.throws(() => run('RAG add knowledge', 'Match numbers to passages', { data: [] }, { 'Split into passages': a }), /Expected 3 embeddings/);
});
test('both RAG workflows use the same embedding model', () => {
  const m = (n) => flow(n).nodes.find((x) => x.name === 'Settings').parameters.jsCode.match(/embedding_model: '([^']+)'/)[1];
  assert.equal(m('RAG search'), m('RAG add knowledge'));
});
test('the run log holds no email text', () => {
  const r = run('Front door', 'Build answer', { status: 'ready', body: 'SECRET TEXT', ai_calls: [{ cost_usd: 0.01 }, { cost_usd: 0.02 }] }, { 'Read the request': { action: 'prepare_reply', person_email: 'alex@example.com', email_text: 'SECRET TEXT' } });
  assert.doesNotMatch(JSON.stringify(r.log), /SECRET/); assert.ok(Math.abs(r.log.cost_usd - 0.03) < 1e-9); assert.equal(r.answer.body, 'SECRET TEXT');
});
