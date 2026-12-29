import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFixture } from './helpers.mjs'

test('Reusable to-do templates survive a retried save and create work only on explicit application', async () => {
 const f = await createFixture()
 try {
  const get = async path => {
   const result = await f.json('/api/plinth' + path, {cookie: f.owner})
   assert.equal(result.status, 200)
   return result.value
  }
  const post = (path, body) => f.json('/api/plinth' + path, {method: 'POST', cookie: f.owner, body})
  const {assignee} = (await get('/todos/people')).people[0]
  const name = 'Porch survey'
  const spec = {title: 'Check the west jamb', due_offset_days: 3, due_time: '14:35', items: [{title: 'Measure sill height', assignee}]}
  const save = body => post('/todos/templates', body)
  const library = async () => (await get('/todos/templates')).templates
  const original = await save({name, specs: [spec]})
  assert.equal(original.status, 201)
  const draft = {operation_id: crypto.randomUUID(), name, specs: [{...spec, title: 'Check the east jamb'}]}
  assert.equal((await save({...draft, name: '  '})).status, 400)
  assert.deepEqual(await library(), [original.value.template])

  const results = await Promise.all([save(draft), save(draft)])
  assert.ok(results.every(r => [200, 201, 409].includes(r.status)), 'A competing write can only succeed, replay or meet the clock guard')
  const created = results.filter(r => r.status === 201)
  assert.equal(created.length, 1, 'Only one concurrent submit can write the template')
  const retry = await save(draft)
  assert.equal(retry.status, 200)
  assert.equal(retry.value.deduplicated, true)
  assert.deepEqual(retry.value.template, created[0].value.template)
  assert.equal((await save({...draft, specs: [spec]})).status, 409)
  assert.deepEqual(await library(), [retry.value.template, original.value.template], 'Different saves can have the same display name')
  assert.deepEqual((await get('/todos?mine=true')).todos, [])

  const {job} = (await post('/jobs', {name: 'Fernwick porch', client_email: 'porch@example.test'})).value
  const apply = () => post(`/jobs/${job.id}/todos/from-template`, {template_id: original.value.template.id, expected_version: job.version})
  assert.equal((await apply()).status, 201)
  assert.equal((await apply()).status, 409, 'The original job version cannot create a second copy')
  const {todos} = await get('/todos?mine=true')
  assert.equal(todos.length, 1)
  assert.equal(todos[0].template_id, original.value.template.id)
  assert.equal(todos[0].title, spec.title)
  assert.equal(todos[0].items[0].title, spec.items[0].title)
  assert.equal((await library()).length, 2)
 } finally { await f.close() }
})
