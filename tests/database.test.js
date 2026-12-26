const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite'), { vector } = require('@electric-sql/pglite-pgvector');
const sql = (f) => fs.readFileSync(path.join(__dirname, '../database', f), 'utf8');
// A made-up embedding that points in one direction
const vec = (i, j) => { const v = Array(1536).fill(0); v[i] = 1; if (j !== undefined) v[j] = 1; return JSON.stringify(v); };

test('schema, skill, RAG search, replacing a document, and access rights', async () => {
  const db = new PGlite({ extensions: { vector } });
  // These three roles exist in every Supabase project
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await db.exec(sql('schema.sql')); await db.exec(sql('schema.sql')); await db.exec(sql('sample-data.sql')); await db.exec(sql('sample-data.sql'));
  await db.exec('grant usage on schema extensions to service_role; set role service_role');
  const find = async (q, e = null, c = 'all', n = 6) => (await db.query('select * from public.assistant_search_knowledge($1, $2, $3, $4)', [q, e, c, n])).rows.map((r) => r.section);
  const save = async (t, c, chunks) => (await db.query('select public.assistant_save_document($1, $2, $3) as n', [t, c, JSON.stringify(chunks)])).rows[0].n;

  assert.equal((await db.query("select skill_text from public.assistant_skills where name = 'client-email-writer'")).rows[0].skill_text, fs.readFileSync(path.join(__dirname, '../skills/client-email-writer.md'), 'utf8').trim());

  assert.equal(await save('Guide', 'all', [
    { section: 'File formats', body: 'The import accepts PDF and DOCX files.', embedding: vec(1) },
    { section: 'Opening hours', body: 'Support is open Monday to Friday.', embedding: vec(2) }]), 2);
  await save('Plan B guide', 'plan-b', [{ section: 'Plan B only', body: 'Extra import options.', embedding: vec(3) }]);

  assert.deepEqual(await find('Which import files work?'), ['File formats']);              // words only
  assert.deepEqual(await find('When can I reach somebody?', vec(2)), ['Opening hours']);   // meaning only, no shared words
  assert.equal((await find('import files', vec(1, 2)))[0], 'File formats');                // high in both lists comes first
  assert.deepEqual(await find('zebra', vec(9)), []);                                       // nothing close enough
  assert.ok((await find('import options', null, 'plan-b')).includes('Plan B only'));
  assert.ok(!(await find('import options')).includes('Plan B only'));                      // other categories stay out
  assert.deepEqual(await find(''), []);
  await find("it's a \\ odd 'question' & | ! <-> :* C:\\temp\\x http://a.example/b\\c");

  assert.equal(await save('Guide', 'all', [{ section: 'New', body: 'The import accepts CSV files.', embedding: vec(1) }]), 1);
  assert.deepEqual(await find('import files Monday'), ['New']);
  await assert.rejects(save('Guide', 'all', []), /at least one passage/);

  await db.query("insert into public.assistant_runs (person_email, action, status) values ('a@example.com', 'ping', 'ok')");
  for (const role of ['anon', 'authenticated']) {
    await db.exec('reset role; set role ' + role);
    for (const t of ['users', 'skills', 'knowledge', 'runs']) await assert.rejects(db.query('select * from public.assistant_' + t), /permission denied/);
    await assert.rejects(find('import'), /permission denied/); await assert.rejects(save('x', 'all', [{ body: 'x' }]), /permission denied/);
  }
  await db.exec('reset role');
  await assert.rejects(db.query("insert into public.assistant_users (email, name) values ('Alex@Example.com', 'Alex')"), /check constraint/);
  await db.close();
});
