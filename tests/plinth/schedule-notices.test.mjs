import test from 'node:test'
import assert from 'node:assert/strict'
import ICAL from 'ical.js'
import { createActiveJob, createFixture, createReleasedScope } from './helpers.mjs'

test('SCH-004 — published moves and cancellations require one acknowledgment per affected trade contact and revision', async () => {
 const f = await createFixture()
 try {
  const firstEmail = 'first-trade@example.com', secondEmail = 'second-trade@example.com', otherEmail = 'other-trade@example.com'
  const first = await f.invite(firstEmail, 'First trade contact'), second = await f.invite(secondEmail), other = await f.invite(otherEmail)
  const client = await f.invite('client@example.com')
  let job = await createActiveJob(f, 'Scheduled roof work')
  const root = '/api/plinth/jobs/' + job.id, inbox = '/api/plinth/trade-confirmations'
  const read = async (path, cookie) => {
   const response = await f.json(path, {cookie})
   assert.equal(response.status, 200)
   return response.value
  }
  const notices = async cookie => (await read(inbox, cookie)).notices
  const builder = async () => (await read(root + '/capacity', f.owner)).schedule_notices
  const post = (path, body = {}) => f.json(root + path, {method:'POST', cookie:f.owner, body:{expected_version:job.version, ...body}})
  const write = async (path, body) => {
   const response = await post(path, body)
   assert.equal(response.status, 200, response.value.message)
   job = response.value.job
   return response.value.record
  }
  const ack = (cookie, notice, values = {}) => f.json(`${inbox}/notices/${notice.id}/acknowledge`, {
   method:'POST', cookie, body:{revision:notice.revision, acknowledge:true, ...values},
  })

  const trade = 'Roofing', date = (day, hour) => `2026-11-${String(day).padStart(2, '0')}T${hour}:00:00.000Z`
  const calendar = {weekdays:[1,2,3,4,5], start_hour:8, end_hour:17, holidays:[]}
  const task = await write('/schedules', {trade, description:'Replace roof', start:date(9,'08'), end:date(9,'09')})
  const unchanged = await write('/schedules', {trade, description:'Inspect flashing', start:date(9,'10'), end:date(9,'11')})
  const scopes = new Map()
  for (const email of [firstEmail, secondEmail, otherEmail]) {
   const award = await createReleasedScope(f, job, email, trade)
   job = award.job
   scopes.set(email, award.scope.id)
   await write(`/schedules/${email === otherEmail ? unchanged.id : task.id}/invite`, {email, subcontract_id:award.scope.id})
  }
  await write(`/schedules/${task.id}/resources`, {resources:[], travel_minutes:5})
  await write(`/schedules/${task.id}/invite`, {email:firstEmail, subcontract_id:scopes.get(firstEmail)})

  const subscription = await post('/calendar', {action:'rotate'})
  assert.equal(subscription.status, 200)
  const event = async () => {
   const response = await f.request(subscription.value.urlPath)
   assert.equal(response.status, 200)
   const entries = new ICAL.Component(ICAL.parse(await response.text())).getAllSubcomponents('vevent')
   const row = entries.find(entry => entry.getFirstPropertyValue('uid') === task.id + '@plinth')
   return Object.fromEntries(['uid', 'sequence', 'status', 'dtstart', 'dtend'].map(key => [key, row.getFirstPropertyValue(key).toString()]))
  }
  const initial = await event()

  await write(`/schedules/${task.id}/move`, {start:date(10,'08'), end:date(10,'09')})
  const [firstMove] = await notices(first)
  assert.ok(firstMove.current)
  assert.equal((await notices(first)).length, 1, 'Two invitations for a task still create one notice')
  assert.equal((await notices(second)).length, 1)
  assert.deepEqual(await notices(other), [], 'An invited contact for the unchanged task receives no notice')
  assert.deepEqual(await notices(client), [])
  assert.equal((await read(root, client)).job.schedule_notices, undefined)
  assert.equal((await f.json(root + '/capacity', {cookie:client})).status, 403)
  assert.equal(firstMove.recipients, undefined)
  assert.deepEqual(firstMove.before, {start:date(9,'08'), end:date(9,'09')})
  assert.deepEqual(firstMove.after, {start:date(10,'08'), end:date(10,'09')})
  const moved = await event()
  assert.deepEqual(moved, {...initial, sequence:String(Number(initial.sequence) + 1), dtstart:'2026-11-10T08:00:00Z', dtend:'2026-11-10T09:00:00Z'})

  assert.equal((await ack(other, firstMove)).status, 404)
  assert.equal((await ack(first, firstMove, {revision:firstMove.revision - 1})).value.error, 'schedule_notice_stale')
  assert.equal((await ack(first, firstMove, {acknowledge:false})).status, 400)
  assert.equal((await ack(first, firstMove)).status, 200)
  assert.equal((await ack(first, firstMove)).value.error, 'immutable')
  assert.equal((await notices(second))[0].acknowledged_at, undefined)
  assert.ok((await read(inbox, first)).invitations.every(invitation => !invitation.current), 'Acknowledging a move does not confirm attendance')
  assert.deepEqual((await builder())[0].recipients.map(r => [r.email, !!r.acknowledged_by]), [[firstEmail,true],[secondEmail,false]])
  job = (await read(root, f.owner)).job

  const tasks = job.schedules.map(row => row.id === task.id ? {...row, status:'cancelled', start:date(11,'08')} : row)
  const proposal = {calendar, tasks}
  const preview = await post('/schedule/preview', proposal)
  assert.equal(preview.status, 200)
  assert.equal((await notices(first)).length, 1, 'Preview does not publish notices')
  const publication = {calendar, tasks:preview.value.preview.tasks, digest:preview.value.preview.digest}
  const acceptedVersion = job.version
  await write('/schedule/publish', publication)
  assert.equal((await post('/schedule/publish', {...publication, expected_version:acceptedVersion})).status, 409)
  const [cancellation, superseded] = await notices(second)
  assert.equal((await notices(second)).length, 2)
  assert.equal((await notices(first)).length, 2)
  assert.deepEqual(await notices(other), [])
  assert.equal(cancellation.current, true)
  assert.deepEqual(cancellation.before, firstMove.after)
  assert.equal(cancellation.after, null)
  assert.equal(superseded.current, false)
  assert.equal((await ack(second, superseded)).value.error, 'schedule_notice_stale')
  const cancelled = {...moved, sequence:String(Number(moved.sequence) + 1), status:'CANCELLED'}
  assert.deepEqual(await event(), cancelled)
  assert.deepEqual((await builder())[0].recipients.map(r => [r.email, !!r.acknowledged_by]), [[firstEmail,false],[secondEmail,false]])

  const unchangedPreview = await post('/schedule/preview', {calendar, tasks:job.schedules})
  assert.equal(unchangedPreview.status, 200)
  await write('/schedule/publish', {calendar, tasks:unchangedPreview.value.preview.tasks, digest:unchangedPreview.value.preview.digest})
  assert.deepEqual(await notices(second), [cancellation, superseded], 'Publishing identical dates again creates no new obligation')
  assert.deepEqual(await event(), cancelled)

  await write(`/subcontracts/${scopes.get(secondEmail)}/access`, {contact_ids:[], reason:'Remove trade contact assignment'})
  assert.deepEqual(await notices(second), [])
  assert.equal((await ack(second, cancellation)).status, 404)
  assert.equal((await builder())[0].recipients.find(r => r.email === secondEmail).active, false)
  assert.equal((await ack(first, cancellation)).status, 200)
  assert.equal((await builder())[0].recipients.find(r => r.email === firstEmail).acknowledged_by.name, 'First trade contact')
 } finally {
  await f.close()
 }
})
