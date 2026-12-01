import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const { PLINTH_URL: base, PLINTH_STATE: state, PLINTH_CLIENT_STATE: clientState, PLINTH_SCREENSHOTS: shots } = process.env
assert.ok(base && state && clientState && shots, 'Use the disposable installed application')
await mkdir(shots, { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
 const owner = await browser.newContext({ storageState: state }), client = await browser.newContext({ storageState: clientState })
 const page = await owner.newPage(), clientPage = await client.newPage()
 const post = async (path, data) => {
  const response = await owner.request.post(`${base}/api/plinth${path}`, { headers: { origin: base }, data })
  assert.ok(response.ok(), `${path} ${await response.text()}`)
  return response.json()
 }
 let { job } = await post('/jobs', { name: 'Primary bath tile deadline', client_email: 'client@dev.localhost' })
 const root = `/jobs/${job.id}`
 const refresh = async () => {
  const response = await owner.request.get(`${base}/api/plinth${root}`)
  assert.ok(response.ok())
  const result = await response.json()
  job = result.job
 }
 const act = async (path, data = {}) => {
  const response = await post(root + path, { expected_version: job.version, ...data })
  job = response.job
  return response.record
 }
 await act('/quotes', { lines: [{ description: 'Bath renovation', phase: 'Finishes', category: 'material', cost_code: '09-300', quantity: '1', unit: 'job', unit_cents: 1_000_000, cost_unit_cents: 450_000 }] })
 await act(`/quotes/${job.quotes[0].id}/accept`, { method: 'signed', evidence: 'Signed bath renovation', schedule_choice: { kind: 'none', reason: 'Book the installation separately' } })
 const task = await act('/schedules', { trade: 'Tile installer', description: 'Install primary bath wall tile', start: '2026-11-20T09:00:00Z', end: '2026-11-20T17:00:00Z' })
 const selection = await act('/selections', { room: 'Primary bath', category: 'Wall tile', allowance_cents: 380_000, cost_code: '09-300', decision_on: '2026-11-10', lead_days: 21, options: [
  { name: 'Sea-glass zellige', specifications: 'Handmade 4 × 4 in', supplier: 'Lakeland Tile Supply', price_cents: 426_000 },
  { name: 'White subway', specifications: 'Glazed 3 × 6 in', supplier: 'Lakeland Tile Supply', price_cents: 352_000 },
 ] })
 const selectionPath = `/selections/${selection.id}`, revisionId = selection.revisions[0].id
 await act(`${selectionPath}/present`, { revision_id: revisionId })

 const url = `${base}/app?job=${job.id}&tab=Selections`
 const tracked = page.getByRole('region', { name: 'Schedule-linked selection' })
 await page.goto(url)
 await page.getByLabel('Installation task', { exact: true }).selectOption({ label: task.description })
 await page.getByRole('button', { name: 'Save installation link', exact: true }).click()
 await expect(tracked.getByText('Latest safe decision: 2026-10-30', { exact: false })).toBeVisible()
 await refresh()
 await act(`/schedules/${task.id}/move`, { start: '2026-11-24T09:00:00Z', end: '2026-11-24T17:00:00Z' })
 await page.reload()
 await expect(tracked.getByText('Latest safe decision: 2026-11-03', { exact: false })).toBeVisible()
 await expect(tracked.getByText('Install primary bath wall tile · 2026-11-24', { exact: false })).toBeVisible()
 await expect(tracked.getByRole('heading', { name: 'Draft reminder', exact: true })).toBeVisible()
 await expect(tracked.getByText('White subway · $3,520.00 · -$740.00 price difference', { exact: true })).toBeVisible()
 await page.getByText('Propose a material substitute', { exact: true }).click()
 const substitute = page.locator('form').filter({ has: page.getByRole('button', { name: 'Prepare substitute revision', exact: true }) })
 await expect(substitute.getByLabel('Option name', { exact: true })).toHaveValue('White subway')
 await expect(substitute.getByLabel('Client price (USD)', { exact: true })).toHaveValue('3520.00')
 await page.getByText('Propose a material substitute', { exact: true }).click()

 const capture = async name => {
  for (const width of [1440, 390]) {
   await page.setViewportSize({ width, height: 1000 })
   await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
   await page.screenshot({ path: `${shots}/AGENT-004-${name}-${width}.png`, fullPage: true, animations: 'disabled' })
  }
 }
 await capture('decision')
 await clientPage.goto(url)
 const choice = clientPage.locator('form').filter({ has: clientPage.getByRole('button', { name: 'Record choice: White subway', exact: true }) })
 await choice.getByLabel('Your acceptance statement', { exact: true }).fill('I approve the exact white subway tile and price')
 await choice.getByRole('checkbox').check()
 await choice.getByRole('button', { name: 'Record choice: White subway', exact: true }).click()
 await expect(clientPage.getByText('Recorded client choice: White subway', { exact: false })).toBeVisible()
 await page.reload()
 await page.getByLabel('Vendor email (office only)').fill('tile-dispatch@example.com')
 await page.getByRole('button', { name: 'Prepare PO from recorded choice', exact: true }).click()
 await expect(page.getByText('PO status: draft', { exact: false })).toBeVisible()
 await page.getByRole('button', { name: 'Open Purchasing', exact: true }).click()
 const tiles = page.getByRole('listitem').filter({ hasText: 'Lakeland Tile Supply' })
 await tiles.getByRole('button', { name: 'Approve and issue PO', exact: true }).click()
 await tiles.getByText('Send approved PO to supplier', { exact: true }).click()
 await tiles.getByLabel(/I approve sending this PO to/).check()
 await tiles.getByRole('button', { name: 'Send approved PO', exact: true }).click()
 await expect(tiles.getByText(/Accepted by the mail provider/)).toBeVisible()
 await tiles.getByText('Record supplier acknowledgment', { exact: true }).click()
 await tiles.getByLabel('Acknowledgment date').fill('2026-10-27')
 await tiles.getByLabel('Supplier contact').fill('Supplier dispatch')
 await tiles.getByLabel('Acknowledgment reference').fill('Tile confirmation')
 await tiles.getByLabel('Promised delivery date').fill('2026-11-23')
 await tiles.getByRole('button', { name: 'Save supplier acknowledgment' }).click()
 await expect(tiles.getByText(/Supplier acknowledged 2026-10-27/)).toBeVisible()
 const tab = name => page.getByRole('navigation', { name: 'Job sections' }).getByRole('button', { name, exact: true })
 await tab('Selections').click()
 await expect(page.getByText('PO status: acknowledged · Acknowledged 2026-10-27', { exact: false })).toBeVisible()
 await expect(tracked.getByText('Selection case open', { exact: true })).toBeVisible()
 const receiveHalf = async (order, label, reference) => {
  await order.getByLabel(label, { exact: true }).fill('0.5')
  await order.getByLabel('Delivery ticket or receipt reference').fill(reference)
  await order.getByRole('button', { name: 'Record line receipt' }).click()
  await expect(order.getByText(reference, { exact: false })).toBeVisible()
 }
 await tab('Purchasing').click()
 await receiveHalf(tiles, 'White subway (selection)', 'Tile ticket 1')
 await tab('Selections').click()
 await expect(page.getByText('PO status: partially received · Acknowledged 2026-10-27', { exact: false })).toBeVisible()
 await expect(page.getByText('0.5 of 1 received', { exact: false })).toBeVisible()
 await expect(tracked.getByText('Selection case open', { exact: true })).toBeVisible()
 await capture('partial')
 await tab('Purchasing').click()
 await receiveHalf(tiles, 'White subway (selection)', 'Tile ticket 2')
 await tab('Selections').click()
 await expect(page.getByText('PO status: received · Acknowledged 2026-10-27', { exact: false })).toBeVisible()
 await expect(tracked.getByText('Selection case closed · full delivery recorded', { exact: true })).toBeVisible()
 await capture('closed')

 await refresh()
 const sample = await act('/orders', { supplier: 'Sample supplier', description: 'One-cent tile sample', source: { kind: 'budget', cost_code: '09-300' }, lines: [{ description: 'Tile sample', cost_code: '09-300', quantity: '1', unit: 'lot', unit_cents: 1 }] })
 await act(`/orders/${sample.id}/issue`)
 await page.reload()
 await tab('Purchasing').click()
 const sampleOrder = page.getByRole('listitem').filter({ hasText: 'One-cent tile sample' })
 await receiveHalf(sampleOrder, 'Tile sample (lot)', 'Sample ticket 1')
 await expect(sampleOrder.getByText('Delivery: partially received', { exact: false })).toBeVisible()
 await receiveHalf(sampleOrder, 'Tile sample (lot)', 'Sample ticket 2')
 await expect(sampleOrder.getByText('Delivery: received', { exact: false })).toBeVisible()
 console.log('AGENT-004 PASS: connected task, moving cutoff, draft reminder, priced substitute, acknowledgment and receipt closure at 1440/390')
} finally { await browser.close() }
