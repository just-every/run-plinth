import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const base = process.env.PLINTH_URL
const ownerState = process.env.PLINTH_STATE, clientState = process.env.PLINTH_CLIENT_STATE
assert.ok(base && ownerState && clientState)
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname))

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLINTH_CHROMIUM_PATH })
try {
 const owner = await browser.newContext({ storageState: ownerState })
 const client = await browser.newContext({ storageState: clientState })
 const builderPage = await owner.newPage(), clientPage = await client.newPage()
 const create = async (path, data) => {
  const response = await owner.request.post(base + '/api/plinth' + path, { headers: { origin: base }, data })
  const result = await response.json()
  assert.ok(response.ok(), `${path}: ${response.status()} ${JSON.stringify(result)}`)
  return result
 }
 for (const width of [1440, 390]) {
  await builderPage.setViewportSize({ width, height: 900 })
  await clientPage.setViewportSize({ width, height: 900 })
  let job = (await create('/jobs', {
   name: 'Walkthrough remodel ' + width, client_email: 'client@dev.localhost', address: '22 Example Street',
  })).job
  const root = '/jobs/' + job.id
  const change = async (path, data) => {
   const result = await create(root + path, { expected_version: job.version, ...data })
   job = result.job
  }
  await change('/quotes', { lines: [{ description: 'Remodel scope', quantity: 1, unit_cents: 25000 }] })
  await change(`/quotes/${job.quotes[0].id}/accept`, {
   method: 'signed', evidence: 'Signed agreement returned', schedule_choice: { kind: 'none', reason: 'Schedule planned separately' },
  })
  await change('/diary', { date: '2026-10-21', note: 'The framing inspection passed.' })
  await change('/diary', { date: '2026-10-22', note: 'The plumbing rough-in passed.' })
  const jobUrl = base + '/app?job=' + job.id
  const timeline = page => page.getByRole('region', { name: 'Client timeline' })
  const framing = page => timeline(page).getByRole('listitem').filter({ hasText: 'The framing inspection passed.' }).first()
  const refresh = async page => {
   const loaded = page.waitForResponse(r => r.url().endsWith('/api/plinth' + root + '/timeline') && r.request().method() === 'GET')
   await timeline(page).getByRole('button', { name: 'Refresh timeline' }).click()
   assert.equal((await loaded).status(), 200)
   await expect(timeline(page).getByRole('button', { name: 'Refresh timeline' })).toBeEnabled()
  }

  await clientPage.goto(jobUrl)
  await expect(clientPage.getByRole('button', { name: 'Timeline', exact: true })).toHaveAttribute('aria-current', 'page')
  await framing(clientPage).locator('summary').click()
  const draft = 'Can we walk through the framing on Friday?'
  const clientReply = framing(clientPage).getByRole('textbox', { name: 'Reply to Daily log' })
  await clientReply.fill(draft)
  await refresh(clientPage)
  await expect(clientReply).toBeVisible()
  await expect(clientReply).toHaveValue(draft)
  await framing(clientPage).getByRole('button', { name: 'Post reply' }).click()
  await expect(framing(clientPage).getByText(draft, { exact: true })).toBeVisible()

  await builderPage.goto(jobUrl + '&tab=Messages')
  await builderPage.getByRole('button', { name: 'Open client timeline' }).click()
  await framing(builderPage).locator('summary').click()
  await expect(framing(builderPage).getByText(draft, { exact: true })).toBeVisible()
  const answer = 'Friday afternoon is available.'
  await framing(builderPage).getByRole('textbox', { name: 'Reply to Daily log' }).fill(answer)
  await framing(builderPage).getByRole('button', { name: 'Post reply' }).click()
  await expect(framing(builderPage).getByText(answer, { exact: true })).toBeVisible()
  await refresh(clientPage)
  const search = timeline(clientPage).getByRole('searchbox', { name: 'Search timeline' })
  await search.fill('framing afternoon')
  await expect(framing(clientPage).getByText(answer, { exact: true })).toBeVisible()
  await expect(timeline(clientPage).getByText('The plumbing rough-in passed.')).toHaveCount(0)
  assert.ok(await clientPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
 }
 console.log('CLIENT-001 PASS: installed client and builder exchange replies, refresh preserves a draft, and search finds the thread at 1440 and 390')
} finally {
 await browser.close()
}
