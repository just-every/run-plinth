import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { createActiveJob } from '../plinth/helpers.mjs'

const base = process.env.PLINTH_URL
const ownerState = process.env.PLINTH_STATE
const clientState = process.env.PLINTH_CLIENT_STATE
assert.ok(base && ownerState && clientState, 'Use the installed native sign-in journey')
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLINTH_CHROMIUM_PATH })
try {
 const owner = await browser.newContext({ storageState: ownerState, viewport: { width: 1440, height: 1000 } })
 const f = { json: async (path, options = {}) => {
  const response = await owner.request.fetch(base + path, { method: options.method ?? 'GET', headers: { origin: base }, data: options.body })
  return { status: response.status(), value: await response.json() }
 } }
 let job = await createActiveJob(f, 'Late framing delivery', 'client@dev.localhost', 300000)
 const api = '/api/plinth/jobs/' + job.id
 async function post(path, input = {}) {
  const response = await f.json(api + path, { method: 'POST', body: { ...input, expected_version: job.version } })
  assert.equal(response.status, 200, path + ': ' + JSON.stringify(response.value))
  job = response.value.job
  return response.value.record
 }
 const install = await post('/schedules', { description: 'Install the framing package', trade: 'Framing', start: '2026-11-09T08:00:00Z', end: '2026-11-09T12:00:00Z' })
 const finish = await post('/schedules', { description: 'Finish the independent room', trade: 'Finishes', start: '2026-11-10T08:00:00Z', end: '2026-11-10T16:00:00Z' })
 const unchanged = await post('/schedules', { description: 'Survey complete', trade: 'Surveyor', start: '2026-11-06T16:00:00Z', end: '2026-11-06T17:00:00Z' })
 const order = await post('/orders', { description: 'Framing package', supplier: 'Synthetic Lumber', amount_cents: 100000 })
 await post(`/orders/${order.id}/issue`)
 await post(`/orders/${order.id}/promise`, { promised_on: '2026-11-12', reason: 'Supplier expects to deliver on Thursday' })

 const page = await owner.newPage()
 const url = base + '/app?job=' + job.id + '&tab=Schedule'
 await page.goto(url)
 const planner = page.getByRole('region', { name: 'Late-delivery recovery planner' })
 await expect(planner).toBeVisible({ timeout: 10000 })
 await planner.getByRole('combobox', { name: 'Late delivery', exact: true }).selectOption(order.id)
 await planner.getByRole('combobox', { name: 'Task waiting for the delivery', exact: true }).selectOption(install.id)
 await planner.getByRole('combobox', { name: 'Independent trade task', exact: true }).selectOption(finish.id)
 await planner.getByLabel('Added cost to wait (USD)', { exact: true }).fill('125.00')
 await planner.getByLabel('Added cost to pull forward (USD)', { exact: true }).fill('75.00')
 await planner.getByLabel('Added cost estimate reference', { exact: true }).fill('Standby and remobilization quotes')
 await planner.getByLabel('Remaining uncommitted cost estimate (USD)', { exact: true }).fill('500.00')
 await planner.getByRole('button', { name: 'Compare recovery options', exact: true }).click()
 const wait = planner.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Wait for delivery', exact: true }) })
 const pull = planner.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Pull forward an independent trade', exact: true }) })
 for (const width of [1440, 390]) {
  await page.setViewportSize({ width, height: 1000 })
  await expect(wait).toContainText(/Nov 13, 2026.*\$125\.00.*\$1,375\.00/s)
  await expect(pull).toContainText(/Nov 12, 2026.*\$75\.00.*\$1,425\.00/s)
  await expect(pull).toContainText('Client agreement to the revised handover')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Schedule fits ${width}px`)
 }
 await wait.getByRole('button', { name: 'Select wait for delivery', exact: true }).click()
 await planner.getByLabel('Delivery timing and terms from Synthetic Lumber reference', { exact: true }).fill('Thursday delivery call')
 await planner.getByLabel('Availability from Framing for Install the framing package reference', { exact: true }).fill('Framing crew text')
 await planner.getByLabel('Availability from Finishes for Finish the independent room reference', { exact: true }).fill('Finishes crew email')
 await planner.getByLabel('Client agreement to the revised handover reference', { exact: true }).fill('Friday handover email')
 const saved = page.waitForResponse(response => response.url().endsWith('/schedule-recovery/publish') && response.request().method() === 'POST')
 await planner.getByRole('button', { name: 'Publish recovery schedule', exact: true }).click()
 assert.equal((await saved).status(), 200)
 await expect(planner.getByRole('button', { name: 'Compare recovery options', exact: true })).toBeVisible()
 const { value } = await f.json(api)
 assert.deepEqual(value.job.schedules.find(task => task.id === unchanged.id), unchanged, 'Unrelated existing bookings keep their exact record')
 assert.equal(value.job.approvals.find(item => item.kind === 'schedule.recovery').snapshot.option, 'wait')
 const client = await browser.newContext({ storageState: clientState, viewport: { width: 390, height: 1000 } })
 const clientPage = await client.newPage()
 await clientPage.goto(url)
 await clientPage.getByRole('navigation', { name: 'Schedule views' }).getByRole('button', { name: 'List', exact: true }).click()
 await expect(clientPage.getByRole('list', { name: 'Schedule task list' })).toContainText('Nov 13, 2026')
 await expect(clientPage.getByRole('region', { name: 'Late-delivery recovery planner' })).toHaveCount(0)
 console.log('AGENT-002 Schedule recovery passed at 1440 and 390')
} finally {
 await browser.close()
}
