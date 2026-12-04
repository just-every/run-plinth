import assert from 'node:assert/strict'
import test from 'node:test'
import { applyFixtureMigrations, createFixture } from './helpers.mjs'

test('Upgraded review marks keep only the name witnessed for that action', async t => {
  const old = '202612040103_business_audit_custody.sql'
  const f = await createFixture({ migrationsThrough: old })
  t.after(() => f.close())
  const person = await f.db.prepare("SELECT id FROM oa_operators WHERE role='owner'").first('id')
  const marked = '2026-12-01T12:00:00.000Z'
  const emitted = '2026-12-01T12:00:00.017Z'
  await f.db.prepare("UPDATE oa_operators SET display_name='Builder Renamed' WHERE id=?").bind(person).run()
  const ids = ['repeated', 'ambiguous', 'missing', 'reviewed', 'erased']
  for (const id of ids) {
    const review = 'review-' + id
    const saved = { decision_id: id, principal: { person: { id: person, name: 'Builder' }, agent: { name: 'Archive agent' } },
      reviewers: ['sponsor'], classes: [], tool: 'plinth.jobs.list' }
    const row = { id, at: marked, review: { id: review, by: null } }
    if (id === 'erased') row.tombstone = { erasure_id: 'retired' }
    await f.db.batch([
      f.db.prepare('INSERT INTO agent_door_reviews(id,state,saved,marked_at,marked_by) VALUES(?,?,?,?,?)')
        .bind(review, id === 'reviewed' ? 'reviewed' : 'flagged', JSON.stringify(saved), marked, person),
      f.db.prepare("INSERT INTO agent_door_audit(id,at,agent,classes,row) VALUES(?,?,'agent','[]',?)")
        .bind(id, marked, JSON.stringify(row)),
    ])
  }
  async function flag(decision, name, changes = {}) {
    const uri = f.origin + '/agents/reviews/review-' + decision
    const event = { id: crypto.randomUUID(), type: 'review.flagged', at: emitted, uri, decision_id: decision,
      actor: { kind: 'person', person: { id: person, name } }, ...changes }
    await f.db.prepare('INSERT INTO agent_door_events(id,uri,event) VALUES(?,?,?)')
      .bind(event.id, event.uri, JSON.stringify(event)).run()
  }
  // Insertion order does not identify the action, including after a restore.
  await flag('repeated', 'Builder')
  await flag('repeated', 'Prior name', { at: '2026-12-01T11:59:59.999Z' })
  await flag('ambiguous', 'One candidate')
  await flag('ambiguous', 'Another candidate')
  await flag('missing', 'Wrong person', { actor: { kind: 'person', person: { id: 'else', name: 'Another person' } } })
  await flag('missing', 'Wrong decision', { decision_id: 'else' })
  await flag('missing', 'Wrong review', { uri: f.origin + '/agents/reviews/other' })
  await flag('missing', 'Wrong action', { type: 'approval.decided' })
  await flag('missing', 'Erased event', { tombstone: { erasure_id: 'retired' } })
  await flag('reviewed', 'Earlier flag')
  await flag('erased', 'Erased actor')

  const history = async () => {
    const audit = await f.json('/agents/api/audit', { cookie: f.owner })
    assert.equal(audit.status, 200)
    return audit.value.rows
  }
  const before = await history()
  assert.equal(before[0].review.name, 'Builder Renamed')
  await applyFixtureMigrations(f.db, { after: old })
  const after = await history()
  assert.deepEqual(after.map(r => [r.id, r.sequence]), before.map(r => [r.id, r.sequence]))
  assert.deepEqual(after.map(r => r.review.by), [person, person, person, person, null])
  assert.deepEqual(after.map(r => r.review.name), ['Builder', null, null, null, undefined])
  assert.deepEqual(after.at(-1), before.at(-1), 'The erased audit remains intact')

  assert.equal(await f.db.prepare("SELECT saved->>'$.marked_name' AS name FROM agent_door_reviews WHERE id='review-erased'").first('name'), null)

  // A later personal mark has its own snapshot, even if finalization rewrites the audit.
  const mark = await f.json('/agents/api/reviews/review-repeated/reviewed', { method: 'POST', cookie: f.owner, body: {} })
  assert.equal(mark.status, 200)
  await f.db.batch([
    f.db.prepare("UPDATE oa_operators SET display_name='Another rename' WHERE id=?").bind(person),
    f.db.prepare("UPDATE agent_door_audit SET row=json_remove(row,'$.review.name') WHERE id='repeated'"),
  ])
  assert.deepEqual((await history())[0].review, { id: 'review-repeated', by: person, name: 'Builder Renamed' })
})
