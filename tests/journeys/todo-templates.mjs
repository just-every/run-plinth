import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

const button = (page, name) => page.getByRole('button', {name, exact: true})
const label = (page, name) => page.getByLabel(name, {exact: true})
const preview = page => page.getByRole('region', {name: 'Template preview'})
const card = (page, title) => page.getByRole('article').filter({has: page.getByRole('heading', {name: title, exact: true})})
async function myTodos(page, base) {
 await page.goto(base + '/app')
 await page.locator('button.signout').waitFor({state: 'attached'})
 const menu = button(page, 'Open menu')
 if (await menu.isVisible()) await menu.click()
 await button(page, 'My to-dos').click()
 await expect(page.getByRole('heading', {name: 'My to-dos'})).toBeVisible()
}
async function fits(page) {
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Templates fit the viewport')
}

// Use the native form throughout. Drop only the response to a real, committed save.
export async function saveTodoTemplate({page, base, name, title, item}) {
 await myTodos(page, base)
 await page.locator('summary').filter({hasText: /Create a to-do/}).click()
 await label(page, 'To-do title').fill(title)
 await label(page, 'Save reusable template instead').check()
 const form = page.getByRole('form', {name: 'Save to-do template'})
 const submit = button(form, 'Save to-do template')
 await expect(label(form, 'To-do title')).toHaveValue(title)
 await label(form, 'Checklist item 1').fill(item)
 await label(form, 'Assignee for item 1').locator('option').first().waitFor({state: 'attached'})
 await label(form, 'Due offset from job or task (days)').fill('2')
 await label(form, 'Template local due time').fill('13:15')
 await label(form, 'Template name').fill('   ')
 const endpoint = base + '/api/plinth/todos/templates'
 const submitted = () => page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST')
 const rejected = submitted()
 await submit.click()
 assert.equal((await rejected).status(), 400)
 await expect(form.getByRole('alert')).toBeVisible()
 await expect(form.getByRole('status')).toHaveCount(0)
 await expect(label(form, 'To-do title')).toHaveValue(title)
 await label(form, 'Template name').fill(name)
 let committed
 const loseReply = async route => {
  if (route.request().method() !== 'POST') return route.continue()
  const response = await route.fetch()
  committed = response.status()
  await route.abort('failed')
 }
 await page.route(endpoint, loseReply)
 try {
  await submit.click()
  await expect(form.getByRole('alert')).toBeVisible()
  assert.equal(committed, 201)
  await expect(form.getByRole('status')).toHaveCount(0)
  await expect(button(page, 'Open saved template')).toHaveCount(0)
  await expect(label(form, 'Checklist item 1')).toHaveValue(item)
 } finally { await page.unroute(endpoint, loseReply) }
 const retried = submitted()
 await submit.click()
 assert.equal((await retried).status(), 200)
 await expect(page.getByRole('status').filter({hasText: name})).toContainText(title)
 await expect(card(page, title)).toHaveCount(0)
 await fits(page)
 await button(page, 'Open saved template').click()
 await expect(preview(page)).toContainText(title)
 await expect(preview(page)).toContainText(item)
 await fits(page)
}

export async function useTodoTemplate({page, base, name, title, item, jobId}) {
 await myTodos(page, base)
 await page.reload()
 await expect(page.getByRole('heading', {name: 'My to-dos'})).toBeVisible()
 const search = label(page, 'Search to-dos and reusable templates')
 const row = page.getByRole('listitem').filter({hasText: name}).filter({hasText: title})
 for (const text of [name, title]) {
  await search.fill(text)
  await button(page, 'Filter to-dos').click()
  await expect(row).toHaveCount(1)
  await expect(row).toBeVisible()
  await expect(card(page, title)).toHaveCount(0)
 }
 await row.getByRole('button').click()
 await expect(preview(page)).toContainText(item)
 await label(page, 'Job for this template').selectOption(jobId)
 await page.getByRole('link', {name: /Review template on/}).click()
 await expect(page.getByRole('heading', {name: 'Job to-dos'})).toBeVisible()
 await expect(preview(page)).toContainText(title)
 await expect(preview(page)).toContainText(item)
 await expect(card(page, title)).toHaveCount(0)
 await fits(page)
 await button(page, 'Create to-dos from template').click()
 await expect(card(page, title)).toHaveCount(1)
 await expect(card(page, title)).toContainText(item)
 await page.reload()
 await expect(card(page, title)).toHaveCount(1)
 await expect(button(card(page, title), 'Complete ' + item)).toBeVisible()
 await fits(page)
}

// Two checklists share a name and a title. This page was already open when another screen saved them.
export async function tellTodoTemplatesApart({page, base, jobId, name, email}) {
 await myTodos(page, base)
 const library = page.locator('details.todo-templates')
 await expect(library.locator('summary').first()).toContainText(/\(\d+\)/)
 await library.locator('summary').first().click()
 const row = words => library.getByRole('listitem').filter({hasText: name}).filter({hasText: words})
 const pairs = [['Align amber peg', 'Fold cobalt tab'], ['Place jade ring', 'Clip violet fin']]
 for (const items of pairs) {
  const saved = await page.request.post(base + '/api/plinth/todos/templates', {headers: {origin: base}, data: {name, specs: [{
   title: 'Check the openings', items: items.map(title => ({title, assignee: {kind: 'office', email}})),
  }]}})
  assert.equal(saved.status(), 201)
 }
 await expect(row('Check the openings')).toHaveCount(0)
 await button(page, 'Refresh to-dos').click()
 for (const items of pairs) await expect(row(items.join('; '))).toHaveCount(1)

 const filter = label(page, 'Search to-dos and reusable templates')
 const search = label(page, 'Search templates by name, title or checklist item')
 await filter.fill('cobalt')
 await button(page, 'Filter to-dos').click()
 await expect(row('Fold cobalt tab')).toBeVisible()
 await search.fill('violet')
 await expect(row('Clip violet fin')).toBeVisible()
 await expect(row('Fold cobalt tab')).toHaveCount(0)
 await button(page, 'Filter to-dos').click()
 await expect(row('Fold cobalt tab')).toBeVisible()
 await expect(row('Clip violet fin')).toHaveCount(0)
 await expect(search).toHaveValue('cobalt')
 await fits(page)

 await page.goto(`${base}/app?job=${jobId}&tab=To-dos`)
 await page.locator('summary').filter({hasText: /^Job-template schedule and to-dos$/}).click()
 for (const items of pairs) {
  await expect(page.getByRole('checkbox', {name: `Include to-do template ${name} · Check the openings`, exact: true, description: `Checklist: ${items.join('; ')}`})).toBeVisible()
 }
 await fits(page)
}
