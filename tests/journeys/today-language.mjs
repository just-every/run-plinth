import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'

const base = process.env.PLINTH_URL, shots = process.env.PLINTH_SCREENSHOTS
assert.ok(base && shots && process.env.PLINTH_STATE)
const browser = await chromium.launch({
 headless: true, executablePath: process.env.PLINTH_CHROMIUM_PATH,
 args: ['--use-mock-keychain', '--password-store=basic', ...(process.env.PLINTH_CHROMIUM_PATH ? ['--no-sandbox'] : [])],
})
const email = 'synthetic-plinth-crew-lead@dev.localhost'
const title = 'Revisión de la entrada'
const itemTitle = 'Verify the 3½-inch clearance'
const taskTitle = 'Preparar el área de trabajo'
const evidence = 'Se revisó el área junto al portón. El paso quedó libre: 3½ pulgadas.'
const zone = 'America/Los_Angeles'
const instant = new Date('2026-10-27T15:00:00Z')
const start = '2026-10-27T14:00:00.000Z', end = '2026-10-27T19:00:00.000Z'
const due = '2026-10-26T23:00:00.000Z'
const delivery = '2026-10-28'
const viewport = { width: 390, height: 900 }

try {
 const owner = await browser.newContext({ storageState: process.env.PLINTH_STATE, locale: 'en-US' })
 const request = (context, path, method = 'GET', data) =>
  context.request.fetch(base + path, { method, headers: { origin: base }, data })
 const call = async (path, method, data) => {
  const r = await request(owner, '/api/plinth' + path, method, data)
  assert.ok(r.ok(), path + ' ' + await r.text())
  return r.json()
 }
 const invite = await request(owner, '/auth/invite', 'POST', { email, displayName: 'Synthetic crew lead', role: 'admin', returnTo: '/app' })
 assert.equal(invite.status(), 202)
 const field = await browser.newContext({ locale: 'es-MX', viewport, timezoneId: 'UTC', isMobile: true, hasTouch: true })
 const phone = await field.newPage()
 await phone.clock.setFixedTime(instant)
 await nativeSignIn(phone, email)

 let job = (await call('/jobs', 'POST', { name: 'Entrada del taller', client_email: 'synthetic-plinth-client@dev.localhost', address: '20 Elm Road', time_zone: zone })).job
 async function act(path, body = {}) {
  const result = await call(`/jobs/${job.id}${path}`, 'POST', { expected_version: job.version, ...body })
  job = (await call('/jobs/' + job.id)).job
  return result
 }
 await act('/quotes', { lines: [{ description: 'Accepted framing work', quantity: 1, unit_cents: 10000 }] })
 await act(`/quotes/${job.quotes[0].id}/accept`, { method: 'email', evidence: 'Synthetic acceptance', schedule_choice: { kind: 'none', reason: 'Published separately' } })
 await act('/schedules', { trade: 'Framing', description: taskTitle, start, end })
 const order = (await act('/orders', { supplier: 'Synthetic lumber yard', description: 'Lumber for the entry', amount_cents: 250000 })).record
 await act(`/orders/${order.id}/issue`)
 await act(`/orders/${order.id}/promise`, { promised_on: delivery, reason: 'Confirmed by the supplier' })
 const person = (await call('/team')).team.find(p => p.email === email)
 await call('/team/' + person.id, 'PUT', { expected_version: 0, role: 'superintendent', job_ids: [job.id] })
 const preference = '/api/plinth/my-language'
 assert.deepEqual(await (await request(field, preference)).json(), { language: null })
 assert.equal((await request(field, preference, 'POST', { language: 'fr' })).status(), 400)
 const foreignSave = await field.request.post(base + preference, { headers: { origin: 'https://example.test' }, data: { language: 'en' } })
 assert.equal(foreignSave.status(), 403)
 assert.deepEqual(await (await request(field, preference)).json(), { language: null })
 const today = base + `/app?job=${job.id}&tab=Today`
 const heading = phone.getByRole('heading', { name: 'Mi jornada en obra', exact: true })
 const todayPanel = phone.locator('.job-body > .split')
 await phone.goto(today)
 await expect(heading).toBeVisible()
 await expect(todayPanel.getByText('No tienes tareas pendientes asignadas en esta obra.', { exact: true })).toBeVisible()

 const { todo } = await act('/todos', { title, due_at: '2026-10-26T16:00', items: [{ title: itemTitle, assignee: { kind: 'office', email } }] })
 await phone.reload()
 await expect(phone.getByRole('button', { name: 'Hoy', exact: true })).toHaveAttribute('aria-current', 'page')
 await expect(todayPanel).toHaveAttribute('lang', 'es')
 const calendar = new Intl.DateTimeFormat('es-US', { dateStyle: 'long', timeZone: zone })
 await expect(todayPanel.locator('time[datetime="2026-10-27"]')).toHaveText(calendar.format(instant))
 const timestamp = new Intl.DateTimeFormat('es-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone })
 await expect(todayPanel.getByText(`Vence el ${timestamp.format(new Date(due))} · Vencida`, { exact: true })).toBeVisible()
 const deliveryDate = new Date(delivery + 'T00:00:00Z')
 const deliveryIn = locale => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(deliveryDate)
 await expect(todayPanel.getByText(`Entrega prevista para el ${deliveryIn('es-US')}`, { exact: true })).toBeVisible()
 await expect(todayPanel.getByText('Sin iniciar', { exact: true })).toBeVisible()
 await expect(todayPanel.getByRole('link', { name: title, exact: true })).toBeVisible()
 await expect(todayPanel.getByText(itemTitle, { exact: true })).toBeVisible()
 assert.ok(await phone.evaluate(() => innerWidth === 390 && document.documentElement.scrollWidth <= 391), 'Today fits the mobile viewport')
 await phone.screenshot({ path: shots + '/OPS-003-today-390.png', fullPage: true, animations: 'disabled' })

 await phone.getByRole('button', { name: 'Open menu', exact: true }).click()
 const language = phone.getByRole('combobox', { name: 'Language / Idioma' })
 await expect(language).toHaveValue('es')
 await language.selectOption('en')
 await phone.getByRole('button', { name: 'Guardar idioma', exact: true }).click()
 await expect(phone.getByRole('button', { name: 'Save language', exact: true })).toBeEnabled()
 await expect(phone.getByRole('dialog').getByText('Saved.', { exact: true })).toBeVisible()
 await phone.getByRole('button', { name: 'Close menu', exact: true }).click()
 await expect(phone.getByRole('heading', { name: 'My job day', exact: true })).toBeVisible()
 await expect(todayPanel.getByText(`Promised ${deliveryIn('en-US')}`, { exact: true })).toBeVisible()
 await phone.getByRole('button', { name: 'Open menu', exact: true }).click()
 await language.selectOption('es')
 await phone.getByRole('button', { name: 'Save language', exact: true }).click()
 await expect(phone.getByRole('button', { name: 'Guardar idioma', exact: true })).toBeEnabled()
 await expect(phone.getByRole('dialog').getByText('Guardado.', { exact: true })).toBeVisible()
 await phone.getByRole('button', { name: 'Close menu', exact: true }).click()

 await phone.getByRole('button', { name: `Marcar «${itemTitle}» como completada`, exact: true }).click()
 await expect(todayPanel.getByText('No tienes tareas pendientes asignadas en esta obra.', { exact: true })).toBeVisible()
 await phone.getByText(`Registrar avance de ${taskTitle}`, { exact: true }).click()
 const actualStart = phone.getByLabel('Inicio real', { exact: true })
 await expect(actualStart).toHaveValue('2026-10-27T07:00')
 await actualStart.fill('2026-10-27T07:30')
 await phone.getByLabel('Evidencia del trabajo realizado y observado', { exact: true }).fill(evidence)
 await phone.getByRole('button', { name: 'Guardar avance', exact: true }).click()
 await expect(todayPanel.getByText('En curso', { exact: true })).toBeVisible()
 await expect(todayPanel.getByText('Guardado.', { exact: true })).toBeVisible()

 await phone.getByRole('button', { name: 'Open menu', exact: true }).click()
 await phone.getByRole('button', { name: 'Sign out', exact: true }).click()
 await phone.waitForURL('**/signin')
 assert.equal((await request(field, preference)).status(), 401)
 await field.close()

 const fresh = await browser.newContext({ locale: 'en-US', viewport })
 const resumed = await fresh.newPage()
 await resumed.clock.setFixedTime(instant)
 assert.equal((await request(fresh, '/auth/magic-link', 'POST', { email, returnTo: '/app' })).status(), 202)
 await nativeSignIn(resumed, email)
 await resumed.goto(today)
 await expect(resumed.getByRole('heading', { name: 'Mi jornada en obra', exact: true })).toBeVisible()
 await expect(resumed.getByText('No tienes tareas pendientes asignadas en esta obra.', { exact: true })).toBeVisible()
 assert.deepEqual(await (await request(fresh, preference)).json(), { language: 'es' })

 const office = await owner.newPage()
 await office.clock.setFixedTime(instant)
 await office.goto(today)
 await expect(office.getByRole('heading', { name: 'My job day', exact: true })).toBeVisible()
 await expect(office.getByText('Started', { exact: true })).toBeVisible()
 await office.getByRole('button', { name: 'Schedule', exact: true }).click()
 const history = office.locator('details').filter({ has: office.getByText('Actual work evidence history', { exact: true }) })
 await history.getByText('Actual work evidence history', { exact: true }).click()
 await expect(history.getByText(evidence, { exact: true })).toBeVisible()
 const { job: recorded } = await call('/jobs/' + job.id)
 assert.equal(recorded.schedule_actuals[0].actual_start, '2026-10-27T14:30:00.000Z')
 const { todo: retained } = await call(`/jobs/${job.id}/todos/${todo.id}`)
 assert.equal(retained.title, title)
 assert.equal(retained.items[0].title, itemTitle)
 assert.equal(retained.items[0].completed, true)
 assert.deepEqual(await call('/my-language'), { language: null })
 console.log('OPS-003 PASS: Spanish browser default at 390px, saved English and Spanish choices, checklist completion, fresh native sign-in, and original crew evidence in the English office')
} finally {
 await browser.close()
}
