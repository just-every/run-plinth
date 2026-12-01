import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'

const { PLINTH_URL: base, PLINTH_STATE: ownerState, PLINTH_CLIENT_STATE: clientState } = process.env
assert.ok(base && ownerState && clientState, 'Use the installed Worker and native sign-in')
const executablePath = process.env.PLINTH_CHROMIUM_PATH
const browser = await chromium.launch({ headless: true, executablePath, args: ['--use-mock-keychain', '--password-store=basic', ...(executablePath ? ['--no-sandbox'] : [])] })
try {
 const owner = await browser.newContext({ storageState: ownerState })
 const first = await browser.newContext({ storageState: clientState })
 const second = await browser.newContext()
 const builderPage = await owner.newPage()
 const firstPage = await first.newPage()
 const secondPage = await second.newPage()
 const primary = ['client', 'dev.localhost'].join(String.fromCharCode(64))
 const additional = ['proposal-partner', 'dev.localhost'].join(String.fromCharCode(64))
 const post = async (path, data, status) => {
  const response = await owner.request.post(base + path, { data, headers: { origin: base } })
  assert.equal(response.status(), status, path)
  return response.json()
 }
 await post('/auth/invite', { email: additional, displayName: 'Synthetic proposal partner', role: 'member', returnTo: '/app' }, 202)
 await nativeSignIn(secondPage, additional)

 const { customer } = await post('/api/plinth/customers', {
  name: 'Oak household', kind: 'household',
  contacts: [
   { id: 'primary', name: 'Synthetic Plinth client', email: primary },
   { id: 'partner', name: 'Synthetic proposal partner', email: additional },
  ],
  properties: [{ id: 'oak', label: 'Site', address: '12 Example Lane' }],
 }, 201)
 const { job } = await post('/api/plinth/jobs', {
  name: 'Oak kitchen', client_email: primary, customer_id: customer.id, property_id: 'oak',
  client_contact_ids: ['primary', 'partner'], time_zone: 'UTC',
 }, 201)
 const openQuote = async (page, width) => {
  await page.setViewportSize({ width, height: 1000 })
  await page.goto(base + '/app?job=' + job.id + '&tab=Quote')
  await expect(page.getByRole('heading', { name: 'Quote revisions', exact: true })).toBeVisible()
 }
 await openQuote(builderPage, 1440)
 await builderPage.getByLabel('Scope of work', { exact: true }).fill('Install oak cabinetry')
 await builderPage.getByLabel('Quote total (including sales tax if applicable)', { exact: true }).fill('4800.00')
 await builderPage.getByLabel('Terms and inclusions', { exact: true }).fill('Cabinetry and installation included.')
 await builderPage.getByRole('button', { name: 'Prepare quote revision', exact: true }).click()
 await builderPage.getByLabel('Acceptance route').selectOption('online')
 await builderPage.getByRole('checkbox', { name: /Synthetic Plinth client/ }).check()
 await builderPage.getByRole('checkbox', { name: /Synthetic proposal partner/ }).check()
 await builderPage.getByLabel('Proposal expiry (UTC)', { exact: true }).fill(new Date(Date.now() + 86_400_000).toISOString().slice(0, 16))
 await builderPage.getByLabel('Reason for scheduling work separately', { exact: true }).fill('Schedule after the site meeting')
 await builderPage.getByRole('button', { name: 'Present fixed-price proposal', exact: true }).click()
 await expect(builderPage.getByRole('region', { name: 'Fixed-price proposals' })).toContainText('Awaiting signature')

 const sign = async (page, name, width) => {
  await openQuote(page, width)
  const offer = page.getByRole('region', { name: 'Fixed-price proposals' })
  await expect(offer).toContainText('Install oak cabinetry')
  await expect(offer).toContainText('$4,800.00')
  await expect(offer).toContainText('Cabinetry and installation included.')
  await offer.getByLabel('Type your account name to sign (' + name + ')', { exact: true }).fill(name)
  await offer.getByRole('checkbox', { name: /I agree to the fixed-price scope/ }).check()
  await offer.getByRole('button', { name: 'Sign fixed-price proposal', exact: true }).click()
  await expect(offer.getByText(name + ' · Signed', { exact: false })).toBeVisible()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  return offer
 }
 const firstOffer = await sign(firstPage, 'Synthetic Plinth client', 1440)
 await expect(firstOffer.getByRole('link', { name: 'Download signed proposal' })).toHaveCount(0)
 const signed = await sign(secondPage, 'Synthetic proposal partner', 390)
 const [download] = await Promise.all([
  secondPage.waitForEvent('download'), signed.getByRole('link', { name: 'Download signed proposal' }).click(),
 ])
 assert.equal(download.suggestedFilename(), 'plinth-signed-proposal.html')
 const copy = await readFile(await download.path(), 'utf8')
 for (const term of ['Install oak cabinetry', 'Synthetic Plinth client', 'Synthetic proposal partner', '4,800.00', 'Document SHA-256']) {
  assert.ok(copy.includes(term), term)
 }
 await openQuote(builderPage, 1440)
 await expect(builderPage.getByRole('heading', { name: 'Original and revised budget', exact: true })).toBeVisible()
 await expect(builderPage.getByText('Revision 1 · original contract $4,800.00', { exact: false })).toBeVisible()
 console.log('EST-006 PASS: builder presentation, two native client signatures, signed download and original budget at 1440 and 390')
} finally {
 await browser.close()
}
