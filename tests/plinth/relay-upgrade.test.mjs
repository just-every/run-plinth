import assert from 'node:assert/strict'
import test from 'node:test'
import { businessFixture } from './custody-support.mjs'
import { audit } from '../../src/modules/agent-door/audit.ts'
import { applyFixtureMigrations, createFixture } from './helpers.mjs'

test('A re-paired Business can pull new consented decisions while upgraded history stays local', async t => {
  const business = await businessFixture()
  const beforeCustody = '202612020100_company_first_run.sql'
  const f = await createFixture({ migrationsThrough: beforeCustody, trustBindings: business.trustBindings })
  t.after(() => f.close())
  const pair = business => f.db.prepare('INSERT INTO agent_door_state(id,envelope) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET envelope=excluded.envelope')
    .bind(JSON.stringify({ business })).run()
  const insert = (id, parent = null, replay = null, authenticatedBusiness) => {
    const row = { id, at: new Date().toISOString(), tool: 'resources/read', resource: 'plinth://jobs/' + id,
      classes: [], agent: { id: 'agent' }, decision: 'autonomous', outcome: 'done', door: 'mcp', consent: 'fixture-consent', decision_id: parent, replay_of: replay }
    if (authenticatedBusiness) return audit({ options: { db: f.db } }, { ...row, operation_id: id }, undefined, authenticatedBusiness)
    return f.db.prepare('INSERT INTO agent_door_audit(id,at,agent,classes,row) VALUES(?,?,?,?,?)')
      .bind(id, row.at, row.agent.id, '[]', JSON.stringify(row)).run()
  }
  const feed = (name, after) => business.feed(f, name, after)
  await f.db.prepare('INSERT OR IGNORE INTO bs_settings(singleton) VALUES(1)').run()
  await pair('former')
  await insert('before-repairing')
  await pair('current')
  const previousRelease = '202612040101_business_retired.sql'
  await applyFixtureMigrations(f.db, { after: beforeCustody, through: previousRelease })
  const previousCursor = await f.db.prepare('SELECT MAX(sequence) AS head FROM agent_door_relay').first('head')
  assert.ok(previousCursor > 0, 'the populated candidate has already assigned a relay cursor')
  const waveOne = '202612040102_local_relay_history.sql'
  await applyFixtureMigrations(f.db, { after: previousRelease, through: waveOne })
  await insert('wave-one-membership')
  assert.equal(await f.db.prepare("SELECT business FROM agent_door_relay WHERE decision_id='wave-one-membership'").first('business'), 'current')
  await applyFixtureMigrations(f.db, { after: waveOne })
  const empty = await feed('current')
  assert.equal(empty.status, 200)
  assert.deepEqual((await empty.json()).decisions, [])
  assert.equal((await feed('former')).status, 404)

  await f.db.prepare("UPDATE agent_door_audit SET row=json_set(row,'$.outcome','done') WHERE id='before-repairing'").run()
  await insert('legacy-execution', 'before-repairing', null, 'current')
  await insert('legacy-replay', null, 'before-repairing', 'current')
  await insert('new-decision', null, null, 'current')
  await insert('new-execution', 'new-decision', null, 'current')
  await insert('new-replay', null, 'new-decision', 'current')
  const first = await (await feed('current')).json()
  assert.deepEqual(first.decisions.map(d => d.id), ['new-decision', 'new-execution', 'new-replay'])
  assert.ok(first.decisions.every(d => d.seq > previousCursor))
  const local = await f.db.prepare("SELECT json_extract(row,'$.resource') AS uri FROM agent_door_audit WHERE id='before-repairing'").first()
  assert.equal(local.uri, 'plinth://jobs/before-repairing')

  await pair('former')
  await insert('cross-business-replay', null, 'new-decision', 'former')
  await f.db.prepare("UPDATE agent_door_audit SET row=json_set(row,'$.tombstone',1) WHERE id='new-decision'").run()
  assert.deepEqual((await (await feed('former')).json()).decisions, [])
  await pair('current')
  const next = await (await feed('current', first.cursor)).json()
  assert.deepEqual(next.decisions.map(d => [d.id, d.erased]), [['new-decision', true]])
})

test('A Business change between authentication and audit insertion cannot enroll the call in either feed', async t => {
  const business = await businessFixture()
  const f = await createFixture({ trustBindings: business.trustBindings })
  t.after(() => f.close())
  await business.pair(f, 'first')
  const read = await business.read(f, 'first')
  assert.equal(read.status, 200)
  assert.equal(read.value.result?.isError, false)
  assert.equal((await (await business.feed(f, 'first')).json()).decisions.length, 1)

  // Deterministically change the envelope at the last possible write boundary.
  await f.db.prepare(`CREATE TRIGGER fixture_repair BEFORE INSERT ON agent_door_audit BEGIN
    UPDATE agent_door_state SET envelope=json_set(envelope,'$.business','second') WHERE id=1;
  END`).run()
  await business.read(f, 'first')
  assert.equal((await business.feed(f, 'first')).status, 404)
  assert.deepEqual((await (await business.feed(f, 'second')).json()).decisions, [])
  assert.equal(await f.db.prepare('SELECT COUNT(*) FROM agent_door_audit').first('COUNT(*)'), 2)
  assert.equal(await f.db.prepare('SELECT COUNT(*) FROM agent_door_relay').first('COUNT(*)'), 1)
  assert.equal((await business.read(f, 'first')).status, 401)
  await f.db.prepare('DROP TRIGGER fixture_repair').run()
  assert.equal((await business.read(f, 'second')).value.result?.isError, false)
  assert.equal((await (await business.feed(f, 'second')).json()).decisions.length, 1)

  // A failed membership write rolls the audit insert back as well.
  await f.db.prepare(`CREATE TRIGGER fixture_abort BEFORE INSERT ON agent_door_relay
    BEGIN SELECT RAISE(ABORT,'fixture_rollback'); END`).run()
  const row = { id: 'rollback', operation_id: 'rollback', decision_id: null, replay_of: null, at: new Date().toISOString(),
    agent: { id: 'fixture-agent' }, door: 'mcp', consent: 'fixture-consent', classes: [] }
  await assert.rejects(audit({ options: { db: f.db } }, row, undefined, 'second'), /fixture_rollback/)
  assert.equal(await f.db.prepare("SELECT id FROM agent_door_audit WHERE id='rollback'").first(), null)
})
