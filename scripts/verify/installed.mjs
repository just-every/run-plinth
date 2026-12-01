import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { resolve, join, extname } from 'node:path'
import { createServer } from 'node:http'
import { chromium } from '@playwright/test'
import { installedWorker } from './installed-worker.mjs'
import { providerEdge } from './provider-edge.mjs'
import { nativeSignIn } from './native-signin.mjs'
import { requireStatus } from './diagnostics.mjs'

const name = process.argv[2]
assert.ok(['client-timeline', 'collection-reviews', 'invoice-corrections', 'cost-billing', 'receipt-expenses', 'actuals-refresh', 'settlements', 'meetings', 'meeting-delegation', 'portfolio', 'report-packets', 'bid-follow-up', 'satisfaction', 'estimate-performance', 'plans', 'drawing-review', 'followup-rules', 'selection-deadlines', 'signed-changes', 'quote-proposals', 'room-boards', 'office', 'background-work', 'import-coverage', 'workbook-import', 'file-extraction', 'recovery-evidence', 'schedule-capacity', 'leads', 'field-time'].includes(name), 'Choose an installed product journey')
assert.equal(process.env.HOME, userInfo().homedir, 'Browser-driving Node uses the real account HOME')
const shots = resolve(process.env.PLINTH_SCREENSHOTS_ROOT ?? 'artifacts/installed', name)
await mkdir(shots, { recursive: true })
const scratch = await mkdtemp(join(tmpdir(), 'synthetic-plinth-'))
let provider, worker, browser, journey, site
const signal = value => { if (journey?.pid) { try { process.kill(-journey.pid, value) } catch (error) { if (error.code !== 'ESRCH') throw error } } }
const stop = () => signal('SIGTERM')
process.once('SIGTERM', stop); process.once('SIGINT', stop)
try {
 provider = await providerEdge()
 worker = await installedWorker(provider.outboundService, ['collection-reviews','actuals-refresh','settlements','portfolio','report-packets','bid-follow-up','estimate-performance','followup-rules', 'selection-deadlines', 'signed-changes', 'room-boards', 'office', 'background-work', 'import-coverage', 'workbook-import', 'file-extraction'].includes(name) ? {now: Date.parse('2026-10-27T15:00:00Z')} : name==='recovery-evidence' ? {now: Date.parse('2026-11-07T12:00:00Z')} : {})
 if (name === 'office') {
  const root = resolve('./dist/site')
  site = createServer(async (request, response) => {
   const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
   const file = join(root, pathname === '/' ? 'index.html' : pathname.replace(/^\//, '') + (extname(pathname) ? '' : '.html'))
   if (!file.startsWith(root + '/')) { response.writeHead(404).end(); return }
   try {
    const body = await readFile(file), types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); response.end(body)
   } catch { response.writeHead(404).end() }
  })
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve))
  process.env.PLINTH_SITE = 'http://127.0.0.1:' + site.address().port
 }
 const ownerState = join(scratch, 'owner.json'), clientState = join(scratch, 'client.json')
 Object.assign(process.env, {
  PLINTH_URL: worker.origin, PLINTH_STATE: ownerState, PLINTH_CLIENT_STATE: clientState,
  PLINTH_PROVIDER_EDGE_URL: provider.url, PLINTH_EMAIL_URL: worker.origin,
  PLINTH_MAIL_OUTCOME: 'Accepted by the mail provider; delivery is not confirmed', PLINTH_SCREENSHOTS: shots,
 })
 browser = await chromium.launch({ headless: true, executablePath:process.env.PLINTH_CHROMIUM_PATH,args: ['--use-mock-keychain', '--password-store=basic',...(process.env.PLINTH_CHROMIUM_PATH?['--no-sandbox']:[])] })
 const owner = await browser.newContext(), page = await owner.newPage()
 const post = (path, data) => owner.request.post(worker.origin + path, { maxRedirects: 0, headers: { origin: worker.origin }, data })
 await requireStatus(await post('/auth/bootstrap', { token: worker.bindings.SETUP_TOKEN, displayName: 'Synthetic Plinth builder', returnTo: '/app' }), 303, 'Native installation bootstrap', worker)
 // Sign out the bootstrap session; prove the ordinary native email confirmation.
 await requireStatus(await post('/auth/signout', {}), 204, 'Native sign-out', worker)
 await requireStatus(await post('/auth/magic-link', { email: worker.bindings.OWNER_EMAIL, returnTo: '/app' }), 202, 'Native sign-in email', worker)
 await nativeSignIn(page, worker.bindings.OWNER_EMAIL)
 await page.goto(worker.origin + '/app')
 assert.equal(new URL(page.url()).pathname, '/setup', 'Fresh installation requires native owner setup')
 await page.getByLabel('Your name', { exact: true }).fill('Synthetic Plinth builder')
 await page.getByRole('checkbox').check()
 await page.getByRole('button', { name: 'Finish setup', exact: true }).click()
 await page.waitForURL('**/app')
 // The workspace carries the name setup saved in src/branding.json (CI builds with a company name that is not the seed's).
 const brand = JSON.parse(await readFile('src/branding.json', 'utf8')).name
 await page.locator('.rail .lockup').waitFor()
 assert.equal((await page.locator('.rail .lockup').innerText()).trim(), brand, 'The signed-in shell names the company')
 assert.ok((await page.title()).startsWith(brand), 'The browser title names the company')
 await owner.storageState({ path: ownerState })
 await requireStatus(await post('/auth/invite', { email: 'client@dev.localhost', displayName: 'Synthetic Plinth client', role: 'member', returnTo: '/app' }), 202, 'Native client invitation', worker)
 const client = await browser.newContext(), clientPage = await client.newPage()
 await nativeSignIn(clientPage, 'client@dev.localhost')
 await client.storageState({ path: clientState })
 if (name === 'schedule-capacity') {
  const email = 'admin@dev.localhost', admin = await browser.newContext()
  await requireStatus(await post('/auth/invite', { email, displayName: 'Dev admin', role: 'admin', returnTo: '/app' }), 202, 'Native administrator invitation', worker)
  await nativeSignIn(await admin.newPage(), email)
  process.env.PLINTH_ADMIN_STATE = join(scratch, 'admin.json')
  await admin.storageState({ path: process.env.PLINTH_ADMIN_STATE })
 }
 await browser.close(); browser = undefined
 console.log(`Installed ${name}: emitted Worker, migrated D1, native email sign-in; provider boundary is synthetic`)
 for(const journeyName of name==='followup-rules'?['followup-rules','collection-reviews','selection-deadlines']:name==='cost-billing'?['cost-billing','actuals-refresh']:name==='meetings'?['meeting-delegation','meeting-raw-grants','meetings']:name==='background-work'?['file-extraction','background-work']:name==='plans'?['plans','submittals','drawing-review','room-boards']:name==='office'?['estimates','invoices']:[name]){
 journey = spawn(process.execPath, [`tests/journeys/${journeyName}.mjs`], { env: process.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
 // Assertion stacks must never disclose a native confirmation URL or token.
 const redact = line => line.replace(/https?:\/\/[^\s"'<>]*\/auth\/confirm[^\s"'<>]*/g, '[native confirmation withheld]').replace(/(?:pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]+/g, '[provider secret withheld]')
 for (const stream of [journey.stdout, journey.stderr]) {
  let pending = ''
  stream.on('data', chunk => { const lines = (pending + chunk.toString()).split('\n'); pending = lines.pop(); for (const line of lines) console.log(redact(line)) })
  stream.on('end', () => { if (pending) console.log(redact(pending)) })
 }
 const timeout = setTimeout(() => { console.error('Installed journey exceeded twenty minutes'); signal('SIGTERM'); setTimeout(() => signal('SIGKILL'), 5000).unref() }, 20 * 60_000)
 try {
  const code = await new Promise((resolve, reject) => { journey.once('error', reject); journey.once('exit', resolve) })
  assert.equal(code, 0, `Installed ${journeyName} journey passed at 1440 and 390`)
 } finally { clearTimeout(timeout); signal('SIGKILL'); journey = undefined }
 }
} finally {
 signal('SIGKILL')
 await browser?.close()
 await worker?.close()
 await provider?.close()
 if (site) await new Promise(resolve => site.close(resolve))
 await rm(scratch, { recursive: true, force: true })
 process.removeListener('SIGTERM', stop); process.removeListener('SIGINT', stop)
}
