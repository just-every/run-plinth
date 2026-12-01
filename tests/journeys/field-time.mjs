import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'
import { costFixture } from '../plinth/cost-support.mjs'

const base = process.env.PLINTH_URL, shots = process.env.PLINTH_SCREENSHOTS
assert.ok(base && shots && process.env.PLINTH_STATE && process.env.PLINTH_PROVIDER_EDGE_URL)
await mkdir(shots, { recursive: true })
const browser = await chromium.launch({
 headless: true, executablePath: process.env.PLINTH_CHROMIUM_PATH,
 args: ['--use-mock-keychain', '--password-store=basic', ...(process.env.PLINTH_CHROMIUM_PATH ? ['--no-sandbox'] : [])],
})
try {
 const phone = { width: 390, height: 1000 }
 const owner = await browser.newContext({ storageState: process.env.PLINTH_STATE, viewport: phone })
 const ownerPage = await owner.newPage()
 const request = (context, path, { method = 'GET', body } = {}) => context.request.fetch(base + path, {
  method, headers: { origin: base }, ...(body === undefined ? {} : { data: body }),
 })
 const json = async (path, options) => {
  const response = await request(owner, path, options)
  return { status: response.status(), value: await response.json() }
 }
 const fixture = await costFixture({ owner: 'owner', json }), jobId = fixture.job.id
 const timePath = `/api/plinth/jobs/${jobId}/time`, today = `${base}/app?job=${jobId}&tab=Today`
 const payrollPath = timePath + '/payroll.csv'
 const invite = async (email, displayName) => {
  const response = await request(owner, '/auth/invite', { method: 'POST', body: { email, displayName, role: 'admin', returnTo: '/app' } })
  assert.equal(response.status(), 202)
  const context = await browser.newContext({ viewport: phone }), page = await context.newPage()
  await nativeSignIn(page, email)
  return { context, page }
 }
 const crewEmail = 'synthetic-plinth-time-crew@example.com'
 const crew = await invite(crewEmail, 'Synthetic carpenter')
 const supervisor = await invite('synthetic-plinth-time-supervisor@example.com', 'Synthetic supervisor')
 const worker = (await json('/api/plinth/team')).value.team.find(person => person.email === crewEmail)
 assert.equal((await json('/api/plinth/team/' + worker.id, {
  method: 'PUT', body: { expected_version: 0, role: 'crew', job_ids: [jobId], po_limit_cents: 0 },
 })).status, 200)
 const jobPath = `/api/plinth/jobs/${jobId}`
 const { job } = (await json(jobPath)).value
 const checklist = await json(jobPath + '/todos', { method: 'POST', body: {
  expected_version: job.version, title: 'Framing checklist', due_at: '2026-10-23T17:00',
  items: [{ title: 'Check stud layout', assignee: { kind: 'office', email: crewEmail } }],
 } })
 assert.equal(checklist.status, 201, checklist.value.message)

 await ownerPage.goto(today)
 await ownerPage.getByText('Set a reviewed pay rate', { exact: true }).click()
 await ownerPage.getByLabel('Employee', { exact: true }).selectOption(worker.id)
 await ownerPage.getByLabel('Hourly pay (USD)', { exact: true }).fill('30')
 await ownerPage.getByLabel('Labor burden (%)', { exact: true }).fill('20')
 await ownerPage.getByLabel('Rate evidence', { exact: true }).fill('Synthetic reviewed payroll evidence')
 await ownerPage.getByRole('checkbox', { name: 'I reviewed this rate and overtime classification.' }).check()
 await ownerPage.getByRole('button', { name: 'Save reviewed rate', exact: true }).click()
 await expect(ownerPage.getByText('Saved.', { exact: true })).toBeVisible()

 await crew.page.goto(today)
 const own = crew.page.getByRole('region', { name: 'Time on this job', exact: true })
 await own.getByText('Enter a shift', { exact: true }).click()
 const entry = own.getByRole('form', { name: 'Save shift', exact: true })
 await entry.getByLabel('Work date', { exact: true }).fill('2026-10-23')
 await entry.getByLabel('Cost code', { exact: true }).selectOption('01-100')
 await entry.getByLabel('Shift length (minutes)', { exact: true }).fill('300')
 await entry.getByLabel('Unpaid break (minutes)', { exact: true }).fill('30')
 await entry.getByLabel('Activity', { exact: true }).fill('Frame the kitchen')
 await entry.getByLabel('Entry reason', { exact: true }).fill('Recorded at the end of the shift')
 const abortJobRefresh = route => route.request().method() === 'GET' ? route.abort() : route.continue()
 await crew.page.route(`${base}/api/plinth/jobs/${jobId}`, abortJobRefresh)
 await entry.getByRole('button', { name: 'Save shift', exact: true }).click()
 await expect(entry.getByText('Saved.', { exact: true })).toBeVisible()
 await expect(crew.page.getByRole('region', { name: 'Refreshing job' }).getByRole('alert')).toBeVisible()
 await crew.page.unroute(`${base}/api/plinth/jobs/${jobId}`, abortJobRefresh)
 await crew.page.getByRole('button', { name: 'Retry refreshing job', exact: true }).click()

 const shift = own.getByRole('article').filter({ has: crew.page.getByRole('heading', { name: 'Frame the kitchen', exact: true }) })
 await expect(shift.getByText('270 min paid', { exact: false })).toBeVisible()
 await supervisor.page.goto(today)
 const review = supervisor.page.getByRole('region', { name: 'Crew time', exact: true })
 await expect(review.getByText('270 min paid', { exact: false })).toBeVisible()
 await shift.getByRole('button', { name: 'Correct shift', exact: true }).click()
 const correction = shift.getByRole('form', { name: 'Save correction', exact: true })
 await expect(correction.getByLabel('Shift length (minutes)', { exact: true })).toHaveValue('300')
 await expect(correction.getByLabel('Unpaid break (minutes)', { exact: true })).toHaveValue('30')
 await correction.getByLabel('Shift length (minutes)', { exact: true }).fill('275')
 await correction.getByLabel('Unpaid break (minutes)', { exact: true }).fill('35')
 await correction.getByLabel('Cost code', { exact: true }).selectOption('06-100')
 await correction.getByLabel('Correction reason', { exact: true }).fill('Checked the time and job coding with the foreman')
 await correction.getByRole('button', { name: 'Save correction', exact: true }).click()
 await expect(shift.getByText('240 min paid', { exact: false })).toBeVisible()
 await shift.getByText('Entry history', { exact: true }).click()
 await expect(shift.getByText('Recorded at the end of the shift', { exact: false })).toBeVisible()
 await expect(shift.getByText('Checked the time and job coding with the foreman', { exact: false })).toBeVisible()
 assert.equal((await fixture.ledger()).totals.posted_actual_cents, 0)
 const pending = await (await request(crew.context, timePath)).json()
 assert.equal(pending.entries.length, 1)
 const shiftId = pending.entries[0].id, approvePath = timePath + '/' + shiftId + '/approve'
 assert.equal((await request(crew.context, approvePath, { method: 'POST', body: { expected_version: pending.version } })).status(), 403)

 await review.getByRole('button', { name: 'Approve shift', exact: true }).click()
 await expect(review.getByRole('alert')).toContainText('Job changed; reload before writing time')
 assert.equal((await fixture.ledger()).totals.posted_actual_cents, 0, 'A stale supervisor review posts nothing')
 await expect(review.getByText('Synthetic carpenter', { exact: true })).toBeVisible()
 await expect(review.getByText('06-100 · regular', { exact: false })).toBeVisible()
 await expect(review.getByText('240 min paid', { exact: false })).toBeVisible()
 await review.getByRole('button', { name: 'Approve shift', exact: true }).click()
 await expect(review.getByText('Labor $120.00 · Burden $24.00 · Total $144.00', { exact: true })).toBeVisible()
 await expect(review.getByRole('button', { name: 'Approve shift', exact: true })).toHaveCount(0)
 const approved = await (await request(supervisor.context, timePath)).json()
 assert.equal((await request(supervisor.context, approvePath, { method: 'POST', body: { expected_version: approved.version } })).status(), 409)

 const ledger = await fixture.ledger(), sourceId = approved.entries[0].approval.source_id
 assert.equal(ledger.totals.posted_actual_cents, 14400)
 const timeActuals = ledger.rows.flatMap(row => row.sources.actual).filter(row => row.source_kind === 'time')
 assert.deepEqual(timeActuals.map(row => [row.source_id, row.cost_code, row.amount_cents]), [[sourceId, '06-100', 14400]])
 const downloadReady = supervisor.page.waitForEvent('download')
 await review.getByRole('link', { name: 'Download payroll allocations (CSV)', exact: true }).click()
 const csv = (await readFile(await (await downloadReady).path(), 'utf8')).trim().split('\n')
 assert.equal(csv.length, 2, 'Exactly one payroll allocation')
 assert.equal(csv[1], [shiftId, worker.id, jobId, '06-100', '2026-10-23', 'regular', 240, 12000, 2400, sourceId].map(value => `"${value}"`).join(','))

 await crew.page.reload()
 await expect(shift.getByText('Approved by Synthetic supervisor', { exact: true })).toBeVisible()
 await expect(shift.getByRole('button', { name: 'Correct shift', exact: true })).toHaveCount(0)
 await expect(own.getByRole('link', { name: 'Download payroll allocations (CSV)', exact: true })).toHaveCount(0)
 await expect(own.getByText(/hourly pay|labor burden|reviewed pay rate|\$120\.00|\$24\.00/)).toHaveCount(0)
 const ownData = await (await request(crew.context, timePath)).json()
 for (const field of ['office', 'rates', 'hour_cents', 'burden_bps', 'base_cents', 'burden_cents', 'amount_cents']) {
  assert.ok(!JSON.stringify(ownData).includes(JSON.stringify(field)), `Crew response omits ${field}`)
 }
 assert.equal((await request(crew.context, payrollPath)).status(), 403)

 const location = async (context, suffix, body) => {
  const current = await (await request(context, timePath)).json()
  const response = await request(context, timePath + suffix, { method: 'POST', body: { expected_version: current.version, ...body } })
  assert.equal(response.status(), 200, suffix)
  return (await response.json()).record
 }
 await location(owner, '/site', { label: 'Synthetic site', latitude: 44, longitude: -73, radius_meters: 100 })
 await location(crew.context, '/consent', { consent: true })
 assert.equal((await location(crew.context, '/location', { latitude: 44.0001, longitude: -73.0001 })).reminder.kind, 'clock_in')
 assert.equal((await location(crew.context, '/location', { latitude: 44.1, longitude: -73.1 })).reminder.kind, 'clock_out')
 assert.deepEqual((await (await request(crew.context, timePath)).json()).entries, ownData.entries, 'Site reminders leave shift history intact')

 await ownerPage.goto(`${base}/app?job=${jobId}&tab=History`)
 await expect(ownerPage.getByRole('heading', { name: 'Approval history', exact: true })).toBeVisible()
 await expect(ownerPage.getByText('time.approve', { exact: false }).first()).toBeVisible()
 await crew.page.reload()
 await expect(crew.page.getByRole('heading', { name: 'My job day', exact: true })).toBeVisible()
 await crew.page.getByRole('button', { name: 'Mark “Check stud layout” done', exact: true }).click()
 await expect(crew.page.getByText('No open checklist items assigned to you on this job.', { exact: true })).toBeVisible()
 for (const [name, page] of [['crew', crew.page], ['supervisor', supervisor.page], ['history', ownerPage]]) {
  for (const width of [390, 1440]) {
   await page.setViewportSize({ width, height: 1000 })
   assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} fits at ${width}px`)
   await page.screenshot({ path: `${shots}/FIELD-002-${name}-${width}.png`, fullPage: true, animations: 'disabled' })
  }
 }
 await ownerPage.setViewportSize(phone)
 await ownerPage.evaluate(() => scrollTo(0, 0))
 await ownerPage.bringToFront()
 const menu = ownerPage.getByRole('button', { name: 'Open menu', exact: true })
 await menu.hover()
 const opacity = () => menu.evaluate(el => getComputedStyle(el, '::after').opacity)
 assert.equal(await opacity(), '0')
 await expect.poll(opacity).toBe('1')
 await ownerPage.mouse.move(250, 500)
 await menu.focus()
 await ownerPage.keyboard.press('Shift+Tab')
 await ownerPage.keyboard.press('Tab')
 assert.equal(await opacity(), '1')
 await ownerPage.screenshot({ path: `${shots}/FIELD-002-history-tooltip-390.png`, animations: 'disabled' })
 console.log('FIELD-002 PASS: phone entry and save recovery, append-only correction, stale-review refusal, exact once-only cost, payroll privacy, geofence reminders and History tooltips')
} finally {
 await browser.close()
}
