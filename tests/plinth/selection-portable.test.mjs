import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileRecords } from '@runeditrun/rer/modules/portability/files'
import { createActiveJob, createFixture } from './helpers.mjs'

test('AGENT-004 — private archive restore retains the linked installation, signed choice, acknowledgment and partial receipt', async () => {
 const root = resolve('.'), folder = await mkdtemp(join(tmpdir(), 'plinth-selection-archive-'))
 const source = join(folder, 'source'), destination = join(folder, 'restored'), erased = join(folder, 'erased')
 const before = join(folder, 'before.rer'), after = join(folder, 'after.rer'), roundtrip = join(folder, 'roundtrip.rer')
 const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', RER_SERVER_JOURNEY: '1' }
 delete env.RER_LOCAL_OPERATION
 const cli = join(root, 'node_modules/@runeditrun/rer/global/rer.mjs')
 const archive = (target, verb, ...args) => execFileSync(process.execPath, [cli, verb, '--cwd', target, '--json', '--no-queue', ...args], { env, encoding: 'utf8', timeout: 180_000 })
 let fixture
 try {
  const checkoutFiles = ['package.json','pnpm-lock.yaml','.node-version','OPERATIONS.json','rer-setup.json','wrangler.jsonc','vite.config.ts','deploy.json','deploy-site.json','scripts','src','public','migrations','README.md','ACCEPTANCE.md','RUN-LOCALLY.md','OPERATIONS.md','SEED-COMMAND-CONTRACT.md','CONTRACT.md','seed.json']
  for (const target of [source, destination, erased]) {
   for (const file of checkoutFiles) await cp(join(root, file), join(target, file), { recursive: true })
   await symlink(join(root, 'node_modules'), join(target, 'node_modules'), 'dir')
  }
  execFileSync(process.execPath, [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', join(source, '.wrangler/state'), '--config', join(source, 'wrangler.jsonc')], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  fixture = await createFixture({ persistTo: source })
  const email = 'tile-archive@example.com', client = await fixture.invite(email)
  let job = await createActiveJob(fixture, 'Archived tile decision', email)
  const jobPath = '/api/plinth/jobs/' + job.id
  const act = async (route, input, cookie = fixture.owner) => {
   const result = await fixture.json(jobPath + route, { method: 'POST', cookie, body: { expected_version: job.version, ...input } })
   assert.equal(result.status, 200, result.value.message)
   job = (await fixture.json(jobPath, { cookie: fixture.owner })).value.job
   return result.value.record
  }
  const task = await act('/schedules', { trade: 'Tile setter', description: 'Install archive tile', start: '2026-12-08T09:00:00Z', end: '2026-12-08T16:00:00Z' })
  const selection = await act('/selections', { room: 'Bath', category: 'Tile', allowance_cents: 5000, cost_code: '09-300', decision_on: '2026-12-01', lead_days: 7, options: [{ name: 'White tile', supplier: 'Sample supplier', specifications: 'Glazed', price_cents: 5000 }] })
  const selectionPath = '/selections/' + selection.id
  const { id: revision_id, options } = selection.revisions[0]
  await act(selectionPath + '/installation', { revision_id, task_id: task.id })
  await act(selectionPath + '/present', { revision_id })
  await act(selectionPath + '/sign', { revision_id, option_id: options[0].id, confirm: true, statement: 'I select the white tile for $50.00' }, client)
  const order = await act(selectionPath + '/order', { revision_id })
  const orderPath = '/orders/' + order.id
  await act(orderPath + '/issue', {})
  await act(orderPath + '/acknowledge', { acknowledged_on: '2026-11-30', by_name: 'Dispatch', reference: 'Archive acknowledgment' })
  const delivered = await act(orderPath + '/receive', { lines: [{ line_id: order.lines[0].id, quantity: '0.5' }], reference: 'Archive delivery' })
  const owner = fixture.owner
  await fixture.close(); fixture = undefined

  archive(source, 'export', '--output', before)
  archive(destination, 'import', '--input', before, '--yes')
  archive(destination, 'export', '--output', roundtrip)
  const archivedJob = async path => {
   for await (const part of fileRecords(path)) {
    const entry = part.items?.find(item => item.table === 'pl_jobs' && item.row.id === job.id)
    if (entry) return JSON.parse(entry.row.data)
   }
   assert.fail('The archive must include the selected job')
  }
  const originalJob = await archivedJob(before), restoredJob = await archivedJob(roundtrip)
  assert.equal(originalJob.selections[0].installation_task_id, task.id)
  assert.deepEqual(originalJob.orders.find(item => item.id === order.id), delivered)
  assert.deepEqual(restoredJob, originalJob, 'The source job and all selection and delivery fields survive restore')

  fixture = await createFixture({ persistTo: source, ownerCookie: owner })
  const deletion = await fixture.request(jobPath, { method: 'DELETE', cookie: owner, body: { expected_version: job.version } })
  assert.equal(deletion.status, 200)
  await fixture.close(); fixture = undefined
  archive(source, 'export', '--output', after)
  await cp(after, join(erased, 'after.rer'))
  assert.throws(() => archive(erased, 'import', '--input', before, '--journal', 'after.rer', '--yes'), error => {
   assert.equal(error.status, 4, error.stdout + error.stderr)
   assert.match(error.stdout, /erasure_epoch/)
   return true
  })
 } finally {
  if (fixture) await fixture.close()
  await rm(folder, { recursive: true, force: true })
 }
})
