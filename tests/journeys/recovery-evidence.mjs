import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'
import { postRecoveryBill, recordRecoveryActuals, recoveryEvidenceFixture } from '../plinth/recovery-evidence-support.mjs'

const base = process.env.PLINTH_URL
const state = process.env.PLINTH_STATE
const shots = process.env.PLINTH_SCREENSHOTS
assert.ok(base && state && shots, 'Use the installed Worker and native sign-in')
const browser = await chromium.launch({
  headless: true, executablePath: process.env.PLINTH_CHROMIUM_PATH,
  args: ['--use-mock-keychain', '--password-store=basic', ...(process.env.PLINTH_CHROMIUM_PATH ? ['--no-sandbox'] : [])],
})
try {
  const owner = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 1000 } })
  const page = await owner.newPage()
  const contexts = new Map([['owner', owner]])
  const json = async (path, { method = 'GET', body, cookie = 'owner' } = {}) => {
    const response = await contexts.get(cookie).request.fetch(base + path, { method, headers: { origin: base }, ...(body === undefined ? {} : { data: body }) })
    return { status: response.status(), value: await response.json() }
  }
  const invite = async (email, name) => {
    const response = await json('/auth/invite', { method: 'POST', body: { email, displayName: name, role: 'member', returnTo: '/app' } })
    assert.equal(response.status, 202)
    const context = await browser.newContext()
    const signIn = await context.newPage()
    await nativeSignIn(signIn, email)
    await signIn.close()
    contexts.set(email, context)
    return email
  }
  const fixture = await recoveryEvidenceFixture({ owner: 'owner', json, invite }, {
    openCase: false, tradeAddress: ['recovery-trade', 'dev.localhost'].join('@'),
  })
  const { c, order, criteria, trade, forecast } = fixture
  const title = 'Framing recovery sign-off'
  await page.goto(base + '/app?job=' + c.job.id + '&tab=Schedule')
  const panel = page.getByRole('region', { name: 'Recovery review' })
  await panel.getByText('Open a recovery case', { exact: true }).click()
  await panel.getByLabel('Case title').fill(title)
  await panel.getByRole('checkbox', { name: 'Require Recovery framing', exact: true }).check()
  await panel.getByLabel('Required quantity for Recovery framing').fill('2')
  await panel.getByLabel('Unit for Recovery framing').fill('pack')
  await panel.getByLabel('Cost code for Recovery framing').selectOption('06-100')
  await panel.getByRole('checkbox', { name: 'Recovery delivery', exact: true }).check()
  await panel.getByRole('button', { name: 'Open recovery case', exact: true }).click()
  const review = panel.getByRole('article', { name: title })
  const signButton = review.getByRole('button', { name: 'Sign off and close case' })
  const status = label => expect(review.getByRole('status').filter({ hasText: new RegExp('^' + label + '$') })).toBeVisible()
  await status('Open')
  await expect(review).toContainText('Trade confirmed')
  await expect(review).toContainText('Delivery pending or incomplete')
  await expect(signButton).toHaveCount(0)
  await c.read()
  const cases = '/api/plinth/jobs/' + c.job.id + '/recovery-evidence'
  const opened = (await json(cases)).value.cases[0]
  const root = cases + '/' + opened.id
  const casePath = '/recovery-evidence/' + opened.id
  const readReview = async () => (await json(root + '/owner-review')).value
  const close = digest => c.act(casePath + '/sign-off', { digest, confirm: true, reason: 'Review exact costs and dates' })
  const initialReview = await readReview()
  assert.equal((await close(initialReview.digest)).value.error, 'recovery_not_ready')
  assert.equal((await json(root + '/owner-review', { cookie: trade })).status, 404)
  assert.equal((await json(root + '/sign-off', { method: 'POST', cookie: trade, body: { expected_version: c.job.version, digest: initialReview.digest, confirm: true, reason: 'Attempt unauthorized sign-off' } })).status, 404)
  const assignedClient = await invite(c.job.client_email, 'Synthetic recovery client')
  assert.equal((await json('/api/plinth/jobs/' + c.job.id, { cookie: assignedClient })).status, 200)
  assert.equal((await json(cases + '/summaries', { cookie: assignedClient })).status, 403)
  assert.equal((await json(root + '/owner-review', { cookie: assignedClient })).status, 403)

  const refresh = () => review.getByRole('button', { name: 'Refresh evidence' }).click()
  await recordRecoveryActuals(fixture)
  const reconcile = (period, amount_cents) => c.ok('/costs/reconcile', {
    period, balances: [{ cost_code: '06-100', amount_cents }], reference: 'Owner reviewed native balance for ' + period,
  })
  await reconcile('2026-09', 10000)
  await reconcile('2026-11', 20000)
  await forecast()
  await refresh()
  await expect(review).toContainText('Delivery verified')
  await expect(review).toContainText('Installed 2 pack')
  await expect(review).toContainText('2026-10 · Unreconciled')
  await expect(signButton).toHaveCount(0)
  await reconcile('2026-10', 50000)
  await refresh()
  await expect(review).toContainText('2026-09 · Unreconciled')
  await expect(review).toContainText('06-100 · Posted $0.00 · Reviewed $100.00')
  await expect(signButton).toHaveCount(0)
  await c.ok('/costs/reconcile', { period: '2026-09', balances: [], reference: 'Owner verified that September had no costs' })
  assert.equal((await close(initialReview.digest)).value.error, 'recovery_stale')
  await refresh()
  await expect(signButton).toBeVisible()
  await review.getByLabel('Sign-off note').fill('Confirmed the booked finish, installed packs and both reviewed cost periods.')
  await review.getByRole('checkbox', { name: 'I reviewed this evidence and confirm the promised finish and margin.' }).check()
  await signButton.click()
  await status('Closed')
  await c.read()
  const signed = (await json(root)).value.case.sign_offs[0]
  assert.equal(signed.by.role, 'owner')
  assert.equal(signed.snapshot.comparison.forecast_margin_cents, 180000)
  assert.deepEqual(signed.snapshot.accounting.map(row => [row.period, row.review.balances.map(balance => balance.amount_cents)]), [['2026-09', []], ['2026-10', [50000]], ['2026-11', [20000]]])
  assert.equal((await close(signed.digest)).value.error, 'recovery_not_ready')
  assert.equal((await json(root + '/sign-offs/' + signed.id, { cookie: assignedClient })).status, 403)

  await postRecoveryBill(c, { reference: 'Synthetic adverse supplier cost correction', vendor: order.supplier, datedOn: '2026-11-07', period: '2026-11', amount: 100000 })
  await refresh()
  await status('Reopened')
  await reconcile('2026-11', 120000)
  await forecast()
  await refresh()
  await expect(review).toContainText('The approved margin is unverified or below the promised amount.')
  const reopened = await readReview()
  assert.equal(reopened.status, 'reopened')
  assert.equal(reopened.snapshot.comparison.observed_margin_cents, 130000)
  assert.equal(reopened.snapshot.comparison.forecast_margin_cents, 80000)
  assert.equal((await close(reopened.digest)).value.error, 'recovery_not_ready')
  assert.deepEqual((await json(root)).value.case.sign_offs, [signed])
  await review.getByText('Sign-off history', { exact: true }).click()
  await expect(review).toContainText(signed.reason)
  await review.getByRole('button', { name: 'View signed evidence' }).click()
  const signedEvidence = review.getByRole('region', { name: 'Signed evidence' })
  await expect(signedEvidence).toContainText('Current forecast margin$1,800.00')
  await expect(signedEvidence).toContainText('06-100 · Reviewed $200.00')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await review.scrollIntoViewIfNeeded()
    await page.screenshot({ path: shots + '/AGENT-003-reopened-' + width + '.png', animations: 'disabled' })
  }

  await c.ok('/orders/' + c.order.id + '/receive', {
    lines: [{ line_id: 'lumber', quantity: '5' }], reference: 'Remaining framing arrived after the promised finish', received_on: '2026-11-07',
  })
  const lateCriteria = { ...criteria, order_ids: [c.order.id] }
  const latePreview = await c.ok('/recovery-evidence/preview', { criteria: lateCriteria })
  const { record: lateCase } = await c.ok('/recovery-evidence', {
    title: 'Late framing delivery', criteria: lateCriteria, digest: latePreview.digest, confirm: true, share_with_agent: false,
  })
  const lateReview = (await json(cases + '/' + lateCase.id + '/owner-review')).value
  assert.equal(lateReview.snapshot.deliveryDates[0].complete, true)
  assert.equal(lateReview.snapshot.deliveryDates[0].on_time, false)
  assert.ok(lateReview.snapshot.blockers.includes('Framing package: required quantities were not delivered by the promised finish date.'))
  console.log('AGENT-003 PASS: installed owner case stays open after trade confirmation, closes on signed reconciled evidence, and reopens on adverse native costs')
} finally {
  await browser.close()
}
