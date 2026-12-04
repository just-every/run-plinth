import assert from 'node:assert/strict'
import test from 'node:test'
import { signJws } from '../../src/modules/agent-door/conformance/crypto.mjs'
import { applyFixtureMigrations, createFixture } from './helpers.mjs'

test('A re-paired Business can pull new consented decisions while upgraded history stays local', async t => {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const issuer = 'https://business.example.test', installation = 'plinth-upgrade'
  const beforeCustody = '202612020100_company_first_run.sql'
  const f = await createFixture({ migrationsThrough: beforeCustody, trustBindings: {
    RER_OWNER_CLAIM_ISSUER: issuer, RER_OWNER_CLAIM_INSTALLATION_ID: installation,
    RER_OWNER_CLAIM_PUBLIC_KEYS: JSON.stringify({ fixture: await crypto.subtle.exportKey('jwk', keys.publicKey) }),
  } })
  t.after(() => f.close())
  const pair = business => f.db.prepare('INSERT INTO agent_door_state(id,envelope) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET envelope=excluded.envelope')
    .bind(JSON.stringify({ business })).run()
  const insert = (id, parent = null, replay = null) => {
    const row = { id, at: new Date().toISOString(), tool: 'resources/read', resource: 'plinth://jobs/' + id,
      classes: [], agent: { id: 'agent' }, decision: 'autonomous', outcome: 'done', door: 'mcp', consent: 'fixture-consent', decision_id: parent, replay_of: replay }
    return f.db.prepare('INSERT INTO agent_door_audit(id,at,agent,classes,row) VALUES(?,?,?,?,?)')
      .bind(id, row.at, row.agent.id, '[]', JSON.stringify(row)).run()
  }
  async function feed(business, after = 0) {
    const iat = Math.floor(Date.now() / 1000)
    const pull = await signJws(keys.privateKey, 'fixture', 'rer-agent-decisions+jwt', {
      v: 1, iss: issuer, aud: f.origin, sub: installation, business, after, limit: 50, iat, exp: iat + 60, jti: crypto.randomUUID(),
    })
    return f.request('/api/rer/agent-decisions', { method: 'POST', body: { pull } })
  }
  await f.db.prepare('INSERT OR IGNORE INTO bs_settings(singleton) VALUES(1)').run()
  await pair('former')
  await insert('before-repairing')
  await pair('current')
  const previousRelease = '202612040101_business_retired.sql'
  await applyFixtureMigrations(f.db, { after: beforeCustody, through: previousRelease })
  const previousCursor = await f.db.prepare('SELECT MAX(sequence) AS head FROM agent_door_relay').first('head')
  assert.ok(previousCursor > 0, 'the populated candidate has already assigned a relay cursor')
  await applyFixtureMigrations(f.db, { after: previousRelease })
  const empty = await feed('current')
  assert.equal(empty.status, 200)
  assert.deepEqual((await empty.json()).decisions, [])
  assert.equal((await feed('former')).status, 404)

  await f.db.prepare("UPDATE agent_door_audit SET row=json_set(row,'$.outcome','done') WHERE id='before-repairing'").run()
  await insert('legacy-execution', 'before-repairing')
  await insert('legacy-replay', null, 'before-repairing')
  await insert('new-decision')
  await insert('new-execution', 'new-decision')
  await insert('new-replay', null, 'new-decision')
  const first = await (await feed('current')).json()
  assert.deepEqual(first.decisions.map(d => d.id), ['new-decision', 'new-execution', 'new-replay'])
  assert.ok(first.decisions.every(d => d.seq > previousCursor))
  const local = await f.db.prepare("SELECT json_extract(row,'$.resource') AS uri FROM agent_door_audit WHERE id='before-repairing'").first()
  assert.equal(local.uri, 'plinth://jobs/before-repairing')

  await pair('former')
  await insert('cross-business-replay', null, 'new-decision')
  await f.db.prepare("UPDATE agent_door_audit SET row=json_set(row,'$.tombstone',1) WHERE id='new-decision'").run()
  assert.deepEqual((await (await feed('former')).json()).decisions, [])
  await pair('current')
  const next = await (await feed('current', first.cursor)).json()
  assert.deepEqual(next.decisions.map(d => [d.id, d.erased]), [['new-decision', true]])
})
