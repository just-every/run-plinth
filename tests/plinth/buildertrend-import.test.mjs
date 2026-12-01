import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { createFixture } from './helpers.mjs'

const name = 'buildertrend-jobs.xlsx'
const bytes = await readFile(new URL('../fixtures/' + name, import.meta.url))
const upload = { name, base64: bytes.toString('base64') }
const prefix = '/api/plinth/imports'
const jobsPath = '/api/plinth/jobs'

async function workbookWith(before, after) {
  const zip = await JSZip.loadAsync(bytes)
  const part = 'xl/worksheets/sheet1.xml'
  const sheet = await zip.file(part).async('string')
  assert.ok(sheet.includes(before))
  zip.file(part, sheet.replace(before, after))
  return { name, base64: await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' }) }
}

test('Buildertrend Jobs List moves into only the reviewing installation, retains the workbook and never imports twice', async t => {
  const a = await createFixture()
  t.after(() => a.close())
  const b = await createFixture()
  t.after(() => b.close())
  const post = (f, verb, input = upload, cookie = f.owner) => f.json(prefix + '/buildertrend/' + verb, { method: 'POST', cookie, body: input })
  const read = (f, path = '', cookie = f.owner) => f.json(prefix + path, { cookie })
  const jobs = async f => (await f.json(jobsPath, { cookie: f.owner })).value.jobs
  const client = await a.invite('maria@example.test')
  assert.equal((await post(a, 'preview', upload, client)).status, 403)
  assert.equal((await post(a, 'preview', upload, b.owner)).status, 401)

  const badDate = await workbookWith('10/5/2026', '2/30/2026')
  const invalid = await post(a, 'preview', badDate)
  assert.equal(invalid.status, 200)
  assert.equal(invalid.value.canAdopt, false)
  assert.equal(invalid.value.fingerprint, undefined)
  assert.ok(invalid.value.diagnostics.some(d => d.location.row === 2 && d.message.includes('real date')))
  assert.equal((await post(a, 'commit', badDate)).status, 400)

  const differentDuplicate = await workbookWith('r="C2" t="inlineStr"><is><t>14 Sample Lane, Unit 2', 'r="C2" t="inlineStr"><is><t>17 Sample Lane')
  const conflict = await post(a, 'preview', differentDuplicate)
  assert.equal(conflict.value.canAdopt, false)
  assert.ok(conflict.value.diagnostics.some(d => d.code === 'duplicate_job_name' && d.location.row === 15))
  assert.deepEqual(await jobs(a), [])
  assert.deepEqual((await read(a)).value.jobs, [])

  const preview = await post(a, 'preview')
  assert.equal(preview.status, 200, JSON.stringify(preview.value))
  assert.equal(preview.value.canAdopt, true)
  assert.equal(preview.value.coverage.artifact.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(preview.value.coverage.counts.proposed, 13)
  assert.equal(preview.value.diagnostics[0].location.row, 15)
  assert.equal(preview.value.diagnostics[0].code, 'duplicate_row')
  assert.equal(preview.value.rows[1].source_details.projected_start, '2025-03-17')
  assert.equal(preview.value.rows[8].source_details.projected_start, '2024-02-29')
  assert.deepEqual(await jobs(a), [])
  const approve = { ...upload, fingerprint: preview.value.fingerprint }
  const changedName = await post(a, 'commit', { ...approve, name: 'renamed.xlsx' })
  assert.equal(changedName.status, 409)
  const first = await post(a, 'commit', approve)
  assert.equal(first.status, 200, JSON.stringify(first.value))
  const id = first.value.job.id
  assert.equal(first.value.job.checkpoint, 10)
  const resumed = await a.json(prefix + '/' + id + '/resume', { method: 'POST', cookie: a.owner, body: {} })
  assert.equal(resumed.status, 200, JSON.stringify(resumed.value))
  assert.equal(resumed.value.job.state, 'completed')

  const imported = await jobs(a)
  assert.equal(imported.length, 13)
  const cafe = imported.find(job => job.name === 'Café façade, Phase "B"')
  const native = (await a.json(jobsPath + '/' + cafe.id, { cookie: a.owner })).value.job
  assert.equal(native.address, '14 Sample Lane, Unit 2, Boston, MA 02108')
  assert.equal(native.client_email, 'maria@example.test')
  assert.equal(native.status, 'quoting')
  assert.deepEqual(native.quotes, [])
  assert.deepEqual(native.schedules, [])
  assert.deepEqual(native.approvals, [])
  assert.deepEqual(native.import_evidence.source_details, { status: 'Open', projected_start: '2026-10-05' })
  const blank = imported.find(job => job.name === 'Courtyard feasibility')
  assert.equal(blank.address, '')
  assert.equal(blank.client_email, '')
  assert.equal((await a.json(jobsPath + '/' + cafe.id, { cookie: client })).status, 404)
  assert.equal(a.messages.length, 1, 'only the explicit test invitation sent mail')

  const journal = await read(a)
  assert.equal(journal.value.jobs[0].name, 'Buildertrend Jobs List')
  const original = await read(a, '/' + id + '/originals')
  assert.equal(original.value.originals[0].name, name)
  assert.deepEqual(Buffer.from(original.value.originals[0].original.base64, 'base64'), bytes)
  const coverage = await read(a, '/' + id + '/coverage')
  assert.equal(coverage.value.coverage.counts.imported, 13)
  assert.equal(coverage.value.coverage.counts.duplicate, 1)
  assert.equal(coverage.value.coverage.rows[0].columns[0].field, 'Job Name')
  assert.equal((await post(a, 'commit', approve)).value.job.id, id)
  assert.equal((await jobs(a)).length, 13)

  const changed = await workbookWith('20 Sample Terrace', '21 Sample Terrace')
  const reviewChanged = await post(a, 'preview', changed)
  assert.equal(reviewChanged.value.canAdopt, false)
  assert.equal((await post(a, 'commit', { ...changed, fingerprint: reviewChanged.value.fingerprint })).status, 409)
  assert.equal((await jobs(a)).length, 13)

  assert.deepEqual(await jobs(b), [])
  assert.deepEqual((await read(b)).value.jobs, [])
  assert.equal((await read(b, '/' + id + '/originals')).status, 404)
  const secondPreview = await post(b, 'preview')
  assert.equal(secondPreview.value.coverage.counts.proposed, 13)
  assert.equal((await post(b, 'commit', { ...upload, fingerprint: secondPreview.value.fingerprint })).status, 200)
  assert.equal((await jobs(b)).length, 10)
  assert.equal((await jobs(a)).length, 13)

  const erased = await a.json(jobsPath + '/' + blank.id, { method: 'DELETE', cookie: a.owner, body: { expected_version: blank.version } })
  assert.equal(erased.status, 200, JSON.stringify(erased.value))
  assert.equal((await read(a, '/' + id + '/originals')).value.originals[0].original.status, 'unavailable')
  assert.equal((await read(a, '/' + id + '/coverage')).value.coverage.counts.erased, 1)
  assert.equal((await post(a, 'commit', approve)).value.job.id, id)
  assert.equal((await jobs(a)).length, 12)

  const reversed = await a.json(prefix + '/' + id + '/undo', { method: 'POST', cookie: a.owner, body: {} })
  assert.equal(reversed.status, 200, JSON.stringify(reversed.value))
  const reversal = await a.json(prefix + '/' + id + '/undo', { method: 'POST', cookie: a.owner, body: {} })
  assert.equal(reversal.status, 200, JSON.stringify(reversal.value))
  assert.equal((await jobs(a)).length, 0)
  assert.equal((await jobs(b)).length, 10)
})
