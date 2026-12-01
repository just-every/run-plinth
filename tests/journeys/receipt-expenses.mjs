import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { costFixture } from '../plinth/cost-support.mjs'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'

const base = process.env.PLINTH_URL, shots = process.env.PLINTH_SCREENSHOTS
assert.ok(base && shots && process.env.PLINTH_STATE && process.env.PLINTH_CLIENT_STATE)
await mkdir(shots, { recursive: true })
const executablePath = process.env.PLINTH_CHROMIUM_PATH
const browser = await chromium.launch({ headless: true, executablePath, args: ['--use-mock-keychain', '--password-store=basic', ...(executablePath ? ['--no-sandbox'] : [])] })
const vendor = 'NORTH STAR LUMBER'

try {
 const owner = await browser.newContext({ storageState: process.env.PLINTH_STATE, viewport: { width: 1440, height: 1000 } })
 const field = await browser.newContext({ viewport: { width: 390, height: 900 }, isMobile: true, hasTouch: true })
 const client = await browser.newContext({ storageState: process.env.PLINTH_CLIENT_STATE })
 const officePage = await owner.newPage(), page = await field.newPage()
 const f = { owner: 'owner', json: async (path, { method = 'GET', body } = {}) => {
  const response = await owner.request.fetch(base + path, { method, headers: { origin: base }, data: body })
  return { status: response.status(), value: await response.json() }
 } }
 const c = await costFixture(f)
 await c.ok('/costs/policy', {
  budget_limit_cents: 0, commitment_limit_cents: 0, bill_limit_cents: 1000000,
  separate_approval: true, owner_id: c.job.created_by.id, due_on: '2026-11-01',
 })
 const email = 'synthetic-plinth-receipts-crew@dev.localhost'
 assert.equal((await owner.request.post(base + '/auth/invite', {
  headers: { origin: base }, data: { email, displayName: 'Synthetic receipt preparer', role: 'admin', returnTo: '/app' },
 })).status(), 202)
 await nativeSignIn(page, email)
 const person = (await f.json('/api/plinth/team')).value.team.find(row => row.email === email)
 assert.equal((await f.json('/api/plinth/team/' + person.id, {
  method: 'PUT', body: { expected_version: 0, role: 'crew', job_ids: [c.job.id], po_limit_cents: 0 },
 })).status, 200)
 const other = await costFixture(f)
 const officeField = { id: 'posting_period', name: 'Office expense reference', record_scope: 'financial', type: 'text' }
 const saveField = (expected_version, stage) => f.json('/api/plinth/reports/fields', {
  method: 'POST', body: { ...officeField, expected_version, required_at_stages: [stage] },
 })
 assert.equal((await saveField(0, 'approved')).status, 201)
 const costs = base + `/api/plinth/jobs/${c.job.id}/costs`, receipts = costs + '/receipts'
 const app = base + `/app?job=${c.job.id}`
 const capture = async (target, name) => {
  assert.ok(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' fits its viewport')
  await target.screenshot({ path: `${shots}/${name}.png`, fullPage: true, animations: 'disabled' })
 }
 const dataUrl = await page.evaluate(name => {
  const canvas = document.createElement('canvas')
  canvas.width = 1400; canvas.height = 1250
  const context = canvas.getContext('2d'), paper = context.createImageData(canvas.width, canvas.height)
  let seed = 1001
  for (let at = 0; at < paper.data.length; at += 4) {
   seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
   const edge = at >= 780 * canvas.width * 4
   paper.data[at] = edge ? 248 + (seed & 7) : 255
   paper.data[at + 1] = edge ? 248 + ((seed >>> 3) & 7) : 255
   paper.data[at + 2] = edge ? 248 + ((seed >>> 6) & 7) : 255
   paper.data[at + 3] = 255
  }
  context.putImageData(paper, 0, 0)
  context.font = 'bold 64px Arial'; context.fillStyle = '#111'
  for (const [index, line] of [name, 'Date: 2026-10-23', 'Studs: $120.00', 'Sales tax: $9.60', 'Total: $129.60'].entries()) {
   context.fillText(line, 100, 170 + index * 123)
  }
  return canvas.toDataURL('image/png')
 }, vendor)
 const buffer = Buffer.from(dataUrl.split(',')[1], 'base64')
 assert.ok(buffer.length > 512 * 1024, 'Upload exercises chunked custody')
 const file = { name: 'synthetic-lumber-receipt.png', mimeType: 'image/png', buffer }

 await page.goto(app + '&tab=Today')
 await page.getByRole('button', { name: 'Receipts', exact: true }).click()
 const photo = page.getByLabel('Take receipt photo', { exact: true })
 await expect(photo).toHaveAttribute('capture', 'environment')
 await photo.setInputFiles(file)
 await expect(page.getByRole('img', { name: 'Selected receipt' })).toBeVisible()
 await page.getByRole('button', { name: 'Read receipt photo', exact: true }).click()
 await expect(page.getByLabel('Vendor', { exact: true })).toHaveValue(vendor, { timeout: 120_000 })
 await expect(page.getByLabel('Receipt date', { exact: true })).toHaveValue('2026-10-23')
 await expect(page.getByLabel('Total including tax (USD)', { exact: true })).toHaveValue('129.60')
 await expect(page.getByLabel('Tax included in total (USD)', { exact: true })).toHaveValue('9.60')
 await expect(page.getByText(/line confidence/)).toHaveCount(4)
 await expect(page.getByLabel(officeField.name)).toHaveCount(0)
 await capture(page, 'COST-007-ocr-390')
 assert.equal((await c.ledger()).totals.posted_actual_cents, 0)
 assert.deepEqual((await (await field.request.get(receipts)).json()).receipts, [], 'Local OCR creates no expense')
 const confirm = page.getByRole('checkbox', { name: 'I reviewed the receipt, total, tax and cost code.' })
 const submit = page.getByRole('button', { name: 'Submit expense draft', exact: true })
 const fieldUpload = (custom_fields) => field.request.post(receipts, {
  headers: { origin: base }, multipart: { photo: file, review: JSON.stringify({
   expected_version: c.job.version, confirm: true, vendor, dated_on: '2026-10-23',
   amount_cents: 12560, tax_cents: 960, cost_code: '06-100', custom_fields,
  }) },
 })
 assert.equal((await fieldUpload({ [officeField.id]: 'Unauthorized field value' })).status(), 403)
 await page.getByLabel('Cost code', { exact: true }).selectOption('06-100')
 await confirm.check()
 await page.getByLabel('Total including tax (USD)', { exact: true }).fill('125.60')
 await expect(confirm).not.toBeChecked()
 await confirm.check()
 await submit.click()
 await expect(page.getByText('Expense draft submitted for approval.', { exact: true })).toBeVisible()
 const getSources = async () => (await (await owner.request.get(costs + '/sources')).json()).sources
 const [draft] = await getSources()
 assert.equal(draft.prepared_by.id, person.id)
 assert.equal(draft.amount_cents, 12560)
 assert.equal(draft.receipt.tax_cents, 960)
 assert.equal(draft.approved_by, undefined)
 assert.equal((await c.ledger()).totals.posted_actual_cents, 0)
 await expect(page.getByRole('button', { name: 'Approve and post expense' })).toHaveCount(0)
 const original = receipts + '/' + draft.id + '/original'
 const approval = receipts + '/' + draft.id + '/approve'
 assert.equal((await field.request.post(approval, { headers: { origin: base }, data: {} })).status(), 403)
 assert.equal((await client.request.get(original)).status(), 403)
 assert.equal((await field.request.get(base + `/api/plinth/jobs/${other.job.id}/costs/receipts`)).status(), 404)
 assert.equal((await field.request.get(costs + '/sources')).status(), 403)
 const exact = await field.request.get(original)
 assert.equal(exact.status(), 200)
 assert.equal(exact.headers()['x-content-sha256'], createHash('sha256').update(buffer).digest('hex'))
 assert.deepEqual(await exact.body(), buffer)

 await officePage.goto(app + '&tab=Receipts')
 const row = officePage.getByRole('article').filter({ has: officePage.getByRole('heading', { name: vendor, exact: true }) })
 await expect(row).toContainText('$125.60 total · $9.60 tax')
 const downloading = officePage.waitForEvent('download')
 await row.getByRole('link', { name: 'Download original receipt photo' }).click()
 const download = await downloading
 assert.equal(download.suggestedFilename(), file.name)
 assert.deepEqual(await readFile(await download.path()), buffer)
 await capture(officePage, 'COST-007-review-1440')
 const post = row.getByRole('button', { name: 'Approve and post expense', exact: true })
 await post.click()
 await expect(row.getByRole('alert')).toContainText('Complete required fields before approved')
 assert.equal((await c.ledger()).totals.posted_actual_cents, 0)
 await row.getByLabel(officeField.name, { exact: true }).fill('Reviewed expense reference 104')
 await row.getByLabel('Posting month (defaults to 2026-10)', { exact: true }).fill('2026-11')
 await post.click()
 await expect(row).toContainText('Posted in 2026-11')
 const posted = await c.ledger()
 assert.equal(posted.totals.posted_actual_cents, 12560)
 assert.equal(posted.rows.find(row => row.cost_code === '06-100').sources.actual[0].source_id, draft.id)
 const { job: postedJob } = (await f.json('/api/plinth/jobs/' + c.job.id)).value
 const { snapshot } = postedJob.approvals.find(approval => approval.kind === 'cost.source.approve' && approval.subject_id === draft.id)
 assert.equal(snapshot.dated_on, '2026-10-23')
 assert.equal(snapshot.posted_period, '2026-11')
 assert.deepEqual(snapshot.receipt, draft.receipt)
 const officeReceipts = (await (await owner.request.get(receipts)).json()).receipts
 assert.equal(officeReceipts[0].custom_fields[officeField.id], 'Reviewed expense reference 104')
 const fieldInbox = await (await field.request.get(receipts)).json()
 assert.equal(fieldInbox.fields, undefined)
 assert.equal(fieldInbox.receipts[0].custom_fields, undefined)

 // Retry from the phone's file picker with the same bytes under a different name.
 await page.getByLabel('Choose saved receipt photo', { exact: true }).setInputFiles({ ...file, name: 'renamed-receipt.png' })
 await expect(page.getByLabel('Cost code', { exact: true })).toHaveValue('')
 await page.getByLabel('Vendor', { exact: true }).fill(vendor)
 await page.getByLabel('Receipt date', { exact: true }).fill('2026-10-23')
 await page.getByLabel('Total including tax (USD)', { exact: true }).fill('230.00')
 await page.getByLabel('Tax included in total (USD)', { exact: true }).fill('9.60')
 await page.getByLabel('Cost code', { exact: true }).selectOption('06-100')
 await confirm.check()
 await submit.click()
 await expect(page.getByText('This exact photo is already on file. The existing expense is shown below.', { exact: true })).toBeVisible()
 const sources = await getSources()
 assert.equal(sources.length, 1)
 assert.equal(sources[0].id, draft.id)
 assert.equal(sources[0].amount_cents, 12560)
 assert.equal((await c.ledger()).totals.posted_actual_cents, 12560)
 const crossJob = await owner.request.post(base + `/api/plinth/jobs/${other.job.id}/costs/receipts`, {
  headers: { origin: base }, multipart: { photo: file, review: JSON.stringify({ expected_version: other.job.version, confirm: true }) },
 })
 assert.equal(crossJob.status(), 409)
 assert.equal((await other.ledger()).totals.posted_actual_cents, 0)
 await capture(page, 'COST-007-posted-390')

 assert.equal((await saveField(1, 'draft')).status, 201)
 await page.reload()
 await expect(page.getByText('Ask the office to submit this receipt with the required financial fields.')).toBeVisible()
 await expect(page.getByLabel(officeField.name)).toHaveCount(0)
 await officePage.reload()
 await expect(officePage.getByRole('form', { name: 'Submit expense draft' }).getByLabel(officeField.name)).toBeVisible()
 console.log('COST-007 PASS: local photo OCR, exact private original, field submission, office posting, and duplicate retry at 390 and 1440')
} finally {
 await browser.close()
}
