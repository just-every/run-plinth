import assert from 'node:assert/strict'
import {chromium, expect} from '@playwright/test'

const base = process.env.PLINTH_URL
const state = process.env.PLINTH_STATE
assert.ok(base && state, 'Use the disposable installed application with native sign-in')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname))

const browser = await chromium.launch({
 headless: true, executablePath: process.env.PLINTH_CHROMIUM_PATH,
 args: ['--use-mock-keychain', '--password-store=basic', ...(process.env.PLINTH_CHROMIUM_PATH ? ['--no-sandbox'] : [])],
})
try {
 const owner = await browser.newContext({storageState:state, viewport:{width:1440, height:1000}})
 const email = 'installed-lead@example.com', project = 'Synthetic Plinth kitchen referral'
 const response = await owner.request.post(base + '/api/plinth/customers', {
  headers:{origin:base},
  data:{
   name:'Synthetic Rivera household', kind:'household',
   contacts:[{id:'returning', name:'Rivera client', email}],
   properties:[{id:'home', label:'Main house', address:'12 Auburn Lane'}],
  },
 })
 assert.equal(response.status(), 201)

 const page = await owner.newPage()
 await page.goto(base + '/app')
 await page.getByRole('button', {name:'Leads', exact:true}).click()
 await expect(page.getByRole('heading', {name:'Leads', exact:true})).toBeVisible()
 const intake = page.getByRole('form', {name:'Add lead', exact:true})
 await intake.getByLabel('Project name').fill(project)
 await intake.getByLabel('Contact name').fill('Rivera client')
 await intake.getByLabel('Contact email').fill(email)
 await intake.getByLabel('Lead source').selectOption('referral')
 await intake.getByLabel('Referring client').fill('Morgan Chen')
 await intake.getByLabel('Estimator').selectOption({label:'Synthetic Plinth builder'})
 await intake.getByLabel('Next action').fill('Book a site visit')
 await intake.getByRole('button', {name:'Add lead', exact:true}).click()
 await expect(page.getByText('Referral from Morgan Chen', {exact:true})).toBeVisible()
 await expect(page.getByText('Book a site visit', {exact:true})).toBeVisible()
 const plan = page.getByRole('form', {name:'Save lead', exact:true})
 await expect(plan.getByLabel('Estimator').locator('option:checked')).toHaveText('Synthetic Plinth builder')
 await plan.getByLabel('Stage').selectOption('won')
 await plan.getByRole('button', {name:'Save lead', exact:true}).click()
 await expect(page.getByLabel('Matching customer contact')).toBeVisible()
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No workspace overflow at 1440')

 await page.setViewportSize({width:390, height:844})
 await page.reload()
 await expect(page.getByRole('heading', {name:'Leads', exact:true})).toBeVisible()
 await page.getByRole('button', {name:project, exact:true}).click()
 await expect(page.getByText('Referral from Morgan Chen', {exact:true})).toBeVisible()
 await page.getByLabel('Matching customer contact').selectOption({label:'Rivera client (Synthetic Rivera household)'})
 await page.getByRole('combobox', {name:'Property', exact:true}).selectOption('home')
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No Leads overflow at 390')
 await page.getByRole('button', {name:'Convert to job', exact:true}).click()
 await expect(page.getByText('Converted', {exact:true})).toBeVisible()
 await page.getByRole('button', {name:'Open job', exact:true}).click()
 await expect(page.getByRole('heading', {name:project, exact:true})).toBeVisible()
 const facts = page.getByRole('list', {name:'Job facts'})
 await expect(facts).toContainText('12 Auburn Lane')
 await expect(facts).toContainText(email)
 await expect(facts).toContainText('Quote preparation')
 console.log('CRM-002 PASS: referral intake, estimator and next action, saved source, customer and property review, then normal job opening at 1440 and 390')
} finally {
 await browser.close()
}
