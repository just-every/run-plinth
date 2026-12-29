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
