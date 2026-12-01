import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'
import { handoverDocument } from '../fixtures/handover-document.mjs'
import { closeoutPhoto } from '../plinth/closeout-support.mjs'
import { createActiveJob } from '../plinth/helpers.mjs'

const { PLINTH_URL: base, PLINTH_STATE: ownerState, PLINTH_CLIENT_STATE: clientState, PLINTH_SCREENSHOTS: shots, PLINTH_CHROMIUM_PATH: executablePath } = process.env
assert.ok(base && ownerState && clientState && shots, 'Use the installed Plinth journey runner')
const browser = await chromium.launch({ headless: true, executablePath, args: ['--use-mock-keychain', '--password-store=basic', ...(executablePath ? ['--no-sandbox'] : [])] })
try {
 const owner = await browser.newContext({ storageState: ownerState, viewport: { width: 1440, height: 1000 } })
 const client = await browser.newContext({ storageState: clientState, viewport: { width: 390, height: 1000 } })
 const trade = await browser.newContext()
 const page = await owner.newPage(), clientPage = await client.newPage()
 const contexts = { owner, client, trade }
 const fixture = { owner: 'owner', json: async (path, { method = 'GET', body, cookie = 'owner' } = {}) => {
  const response = await contexts[cookie].request.fetch(base + path, { method, headers: { origin: base }, ...(body === undefined ? {} : { data: body }) })
  return { status: response.status(), value: await response.json() }
 } }
 const post = async (path, body, status = 200) => {
  const response = await fixture.json(path, { method: 'POST', body })
  assert.equal(response.status, status, JSON.stringify(response.value))
  return response.value
 }
 const clientEmail = ['client', 'dev.localhost'].join('@')
 const tradeEmail = ['synthetic-plinth-window-trade', 'example.test'].join('@')
 const invitation = await owner.request.post(base + '/auth/invite', {
  headers: { origin: base }, data: { email: tradeEmail, displayName: 'Synthetic window trade', role: 'member', returnTo: '/app' },
 })
 assert.equal(invitation.status(), 202)
 await nativeSignIn(await trade.newPage(), tradeEmail)

 const { id } = await createActiveJob(fixture, 'Synthetic window closeout', clientEmail)
 const root = '/api/plinth/jobs/' + id
 const version = async () => (await fixture.json(root)).value.job.version
 const action = async (path, body = {}, cookie = 'owner', status = 200) => {
  const response = await fixture.json(root + path, { method: 'POST', body: { expected_version: await version(), ...body }, cookie })
  assert.equal(response.status, status, JSON.stringify(response.value))
  return response.value.record
 }
 const tracking = async () => (await fixture.json(root + '/agent-closeout/tracking')).value.follow_ups[0]
 const vendor = (await post('/api/plinth/vendors', {
  kind: 'subcontractor', name: 'Synthetic Window Company', trades: ['Windows'],
  contacts: [{ id: 'window-contact', name: 'Synthetic window trade', email: tradeEmail }],
 }, 201)).vendor
 await post(`/api/plinth/vendors/${vendor.id}/qualifications`, { expected_version: vendor.version, trade: 'Windows', status: 'qualified', evidence: 'Reviewed installer qualification' })
 const scope = await action('/subcontracts', { vendor_id: vendor.id, trade: 'Windows', scope: 'Window installation and repairs', contact_ids: ['window-contact'], awarded_on: '2026-10-21' })
 await action(`/subcontracts/${scope.id}/release`)
 const issue = await action('/punch/issues', { title: 'Leaking kitchen window', description: 'Repair the window seal', due_on: '2026-11-04', location: 'Kitchen west wall', photo: closeoutPhoto, annotation: { x: .2, y: .4, note: 'Gap in the window seal' } })
 const punch = `/punch/issues/${issue.id}`
 await action(punch + '/assign', { subcontract_id: scope.id, email: tradeEmail })
 await action(punch + '/release', { confirm: true })
 const submitRepair = async note => {
  const response = await fixture.json(`/api/plinth/punch/${id}/issues/${issue.id}/submit`, {
   method: 'POST', cookie: 'trade', body: { expected_version: await version(), note, attachments: [closeoutPhoto] },
  })
  assert.equal(response.status, 200, JSON.stringify(response.value))
  return response.value.record
 }
 const inspectRepair = (attempt, decision) => action(punch + '/review', {
  attempt_id: attempt.attempts.at(-1).id, decision, qualified_review: true, note: 'Builder water test', evidence: 'On-site inspection of the window seal',
 })
 await inspectRepair(await submitRepair('Patched seal on the first visit'), 'rejected')
 const spec = await action('/handover/documents', {
  kind: 'selection', title: 'Window specification', reference: 'Approved window specification, revision 1',
  file: { name: 'synthetic-plinth-spec.pdf', mime: 'application/pdf', base64: handoverDocument('selection', 1).toString('base64') },
 })
 const earlier = await action('/handover/packages', {
  title: 'Handover with exception', documents: [{ document_id: spec.id, revision_id: spec.revisions[0].id }],
 })
 await action(`/handover/packages/${earlier.id}/complete`, { digest: earlier.digest, confirm: true, client_safe: true, statement: 'Builder released the package with the window exception' })
 await action(`/handover/packages/${earlier.id}/accept`, { digest: earlier.digest, confirm: true, exception_ids: [issue.id], statement: 'Client acknowledged the window exception' }, 'client')

 const punchKey = 'punch:' + issue.id
 const packet = await action('/agent-closeout', {
  title: 'Kitchen window closeout', source_keys: [punchKey],
  requirements: [
   { id: 'manual', title: 'Window operating manual', kind: 'manual', source_keys: [], proposed_owner: 'Window trade', reason: 'Required by the window specification' },
   { id: 'repair', title: 'Window repair inspection', kind: 'punch', source_keys: [punchKey], proposed_owner: 'Builder', reason: 'The first repair was rejected' },
  ],
 })
 const packetPath = '/agent-closeout/' + packet.id
 await action(packetPath + '/review', { digest: packet.digest, confirm: true, statement: 'Reviewed closeout evidence and allowed private follow-up drafting' })
 const draft = await action(packetPath + '/drafts', {
  digest: packet.digest, request_id: 'synthetic-window-closeout', kind: 'request', requirement_ids: ['manual', 'repair'],
  proposed_owner: 'Window trade', message: 'Collect the operating manual and arrange a builder inspection of the window repair.',
 })
 const draftPath = packetPath + '/' + draft.id
 assert.equal((await fixture.json(root + '/agent-closeout/tracking', { cookie: 'client' })).status, 403)
 await action(draftPath + '/assign', { digest: packet.digest }, 'client', 403)
 const otherJob = await createActiveJob(fixture, 'Synthetic other job', clientEmail)
 await post(`/api/plinth/jobs/${otherJob.id}${draftPath}/assign`, { expected_version: otherJob.version, digest: packet.digest }, 404)

 const handover = `/app?job=${id}&tab=Handover`
 const followUp = page.locator('article').filter({ has: page.getByRole('heading', { name: packet.title, exact: true }) })
 const open = followUp.getByText('Handover follow-up open', { exact: true })
 const closed = followUp.getByText('Handover follow-up closed', { exact: true })
 const manualDue = followUp.getByText('Window operating manual · Evidence review due', { exact: true })
 const clientDue = followUp.getByText('Client acknowledgment due', { exact: true })
 await page.goto(base + handover)
 await expect(followUp.getByText('Window operating manual · Evidence missing', { exact: true })).toBeVisible()
 await expect(followUp.getByText('Leaking kitchen window · Builder repair acceptance due (rejected)', { exact: true })).toBeVisible()
 const assign = followUp.getByRole('form', { name: 'Create assigned job to-do', exact: true })
 const assignee = await assign.getByLabel('Office assignee').locator('option').nth(1).getAttribute('value')
 assert.ok(assignee)
 await assign.getByLabel('Office assignee').selectOption(assignee)
 await assign.getByLabel('Due date and time', { exact: false }).fill('2026-12-04T15:00')
 const beforeAssignment = await version()
 await assign.getByRole('button').click()
 await expect(open).toBeVisible()
 const assigned = await tracking()
 const replay = await action(draftPath + '/assign', { expected_version: beforeAssignment, digest: packet.digest, assignee_email: assignee, due_at: '2026-12-04T15:00' })
 assert.equal(replay.todo_id, assigned.todo.id)
 assert.equal(await version(), beforeAssignment + 1, 'Replaying a conversion does not write')
 const todos = (await fixture.json(root + '/todos')).value.todos
 assert.equal(todos.length, 1)
 assert.equal(todos[0].id, assigned.todo.id)
 assert.ok(todos[0].items.every(item => item.assignee.email === assignee))
 assert.deepEqual(todos[0].notices.map(notice => notice.status), ['prepared'])
 await followUp.getByRole('link', { name: 'Open assigned job to-do' }).click()
 await expect(page.getByRole('heading', { name: 'Handover follow-up: ' + packet.title, exact: true })).toBeVisible()
 await page.getByRole('button', { name: 'Complete whole to-do', exact: true }).click()
 await expect.poll(async () => (await fixture.json(root + '/todos')).value.todos[0].items.every(item => item.completed)).toBe(true)
 await page.goto(base + handover)
 await expect(open).toBeVisible()
 await expect(clientDue).toBeVisible()

 await page.getByText('Add a handover document', { exact: true }).click()
 const upload = page.getByRole('form', { name: 'Add original document', exact: true })
 await upload.getByLabel('Document title', { exact: true }).fill('Window operating manual')
 await upload.getByLabel('Category', { exact: true }).selectOption('manual')
 await upload.getByLabel('Exact document revision reference', { exact: true }).fill('Manufacturer operating manual, revision 1')
 await upload.getByLabel('Original document (PDF, PNG or JPEG)', { exact: true }).setInputFiles({
  name: 'synthetic-plinth-manual.pdf', mimeType: 'application/pdf', buffer: handoverDocument('manual', 1),
 })
 await upload.getByRole('button', { name: 'Add original document', exact: true }).click()
 const review = followUp.getByRole('form', { name: 'Record evidence review', exact: true })
 await expect(review).toBeVisible()
 await expect(manualDue).toBeVisible()
 await action(draftPath + '/review-evidence', { digest: packet.digest, requirement_id: 'manual', source_key: 'document:' + spec.revisions[0].id, confirm: true }, 'owner', 404)
 const manual = (await fixture.json(root + '/handover')).value.documents.find(document => document.kind === 'manual')
 const original = manual.revisions[0], manualKey = 'document:' + original.id
 await action(draftPath + '/review-evidence', { digest: packet.digest, requirement_id: 'manual', source_key: manualKey, source_revision_id: 'different-revision', confirm: true }, 'owner', 409)
 const laterManual = await action('/handover/documents/' + manual.id, {
  reference: original.reference,
  file: { name: 'synthetic-plinth-manual-2.pdf', mime: 'application/pdf', base64: handoverDocument('manual', 2).toString('base64') },
 })

 const repaired = await submitRepair('Replaced failed window seal')
 await page.reload()
 await expect(followUp.getByText('Leaking kitchen window · Builder repair acceptance due (submitted)', { exact: true })).toBeVisible()
 await expect(open).toBeVisible()
 await inspectRepair(repaired, 'accepted')
 await page.reload()
 await expect(followUp.getByText('Leaking kitchen window · Repair accepted by builder', { exact: true })).toBeVisible()
 await expect(clientDue).toBeVisible()
 await expect(open).toBeVisible()

 const packageBody = (title, revision) => ({ title, documents: [{ document_id: manual.id, revision_id: revision.id }] })
 const completeAndAcknowledge = async (title, revision) => {
  const row = await action('/handover/packages', packageBody(title, revision))
  await action(`/handover/packages/${row.id}/complete`, { digest: row.digest, confirm: true, client_safe: true, statement: 'Builder released the window package' })
  await action(`/handover/packages/${row.id}/accept`, { digest: row.digest, confirm: true, exception_ids: [], statement: 'Client received the window package' }, 'client')
 }
 await completeAndAcknowledge('Package released before evidence review', original)
 await page.reload()
 await expect(manualDue).toBeVisible()
 const evidencePicker = review.getByLabel('Exact evidence for Window operating manual')
 await evidencePicker.selectOption({ label: `Window operating manual · revision 1 · ${original.reference}` })
 const download = await review.getByRole('link', { name: 'Open original evidence' }).getAttribute('href')
 assert.equal(download, root + '/handover/files/' + original.file.id)
 const fileResponse = await owner.request.get(base + download)
 assert.equal(fileResponse.status(), 200)
 assert.deepEqual(await fileResponse.body(), handoverDocument('manual', 1))
 await review.getByRole('checkbox').check()
 await evidencePicker.selectOption('document:' + laterManual.revisions[1].id)
 await expect(review.getByRole('checkbox')).not.toBeChecked()
 await evidencePicker.selectOption(manualKey)
 await review.getByRole('checkbox').check()
 await review.getByRole('button').click()
 await expect(followUp.getByText(/Window operating manual · Evidence reviewed by/)).toBeVisible()
 await expect(open).toBeVisible()
 assert.equal((await tracking()).closed, false, 'A package already released at evidence review cannot close the follow-up')

 await completeAndAcknowledge('Package with a different manual revision', laterManual.revisions[1])
 await page.reload()
 await expect(open).toBeVisible()
 await expect(clientDue).toBeVisible()
 assert.equal((await tracking()).closed, false, 'Client acknowledgment of a mismatched manual revision cannot close the follow-up')

 await page.getByText('Prepare an exact handover package', { exact: true }).click()
 const prepare = page.getByRole('form', { name: 'Prepare handover package', exact: true })
 await prepare.getByLabel('Package title', { exact: true }).fill('Final window handover')
 await prepare.getByLabel('Package revision: Window operating manual', { exact: true }).selectOption(manual.id + ':' + manual.revisions[0].id)
 await prepare.getByRole('button').click()
 const complete = page.getByRole('form', { name: 'Record builder completion and release package', exact: true })
 await complete.getByLabel('Builder completion statement').fill('Reviewed manual and accepted repair included')
 for (const checkbox of await complete.getByRole('checkbox').all()) await checkbox.check()
 await complete.getByRole('button').click()
 await expect(followUp.getByText(/Final window handover · Builder completion recorded/)).toBeVisible()
 await expect(clientDue).toBeVisible()
 await expect(open).toBeVisible()

 await clientPage.goto(base + handover)
 await expect(clientPage.getByRole('heading', { name: 'Handover follow-ups', exact: true })).toHaveCount(0)
 const accept = clientPage.getByRole('form', { name: 'Record client acceptance with listed exceptions', exact: true })
 await accept.getByLabel('Client acceptance statement').fill('I received the manual and acknowledge the completed window repair')
 await accept.getByRole('checkbox').check()
 await accept.getByRole('button').click()
 await expect(clientPage.getByText(/Client acceptance: I received the manual/)).toBeVisible()
 await page.reload()
 await expect(closed).toBeVisible()
 await expect(followUp.getByText(/Final window handover · Client acknowledged handover/)).toBeVisible()
 await expect(clientDue).toHaveCount(0)
 assert.equal((await tracking()).closed, true)

 for (const width of [1440, 390]) {
  await page.setViewportSize({ width, height: 1000 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Handover fits at ' + width)
  await followUp.screenshot({ path: `${shots}/AGENT-006-closed-${width}.png`, animations: 'disabled' })
 }
 console.log('AGENT-006 PASS: one assigned job to-do, exact evidence review, accepted repair and client acknowledgment at 1440/390')
} finally {
 await browser.close()
}
