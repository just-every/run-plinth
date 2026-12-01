import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createFixture } from './helpers.mjs'

const fixture = await readFile(new URL('../fixtures/procore-portfolio.csv', import.meta.url), 'utf8')
const csv = '\uFEFF' + fixture.slice(0, fixture.indexOf('Conflicting Juniper remodel')).replaceAll('\n', '\r\n')
const imports = '/api/plinth/imports'
const projectJobs = '/api/plinth/jobs'

function importRequests(installation) {
  const post = (path, body = {}) => installation.json(imports + path, { method: 'POST', cookie: installation.owner, body })
  const read = (path = '') => installation.json(imports + path, { cookie: installation.owner })
  return {
    post, read,
    preview: source => post('/procore/preview', { csv: source }),
    commit: (source, fingerprint) => post('/procore/commit', { csv: source, fingerprint }),
    jobs: async () => (await installation.json(projectJobs, { cookie: installation.owner })).value.jobs,
  }
}

test('Procore Portfolio move-in reviews exact bytes, imports private drafts and isolates installations', async t => {
  const company = await createFixture()
  t.after(() => company.close())
  const intake = importRequests(company)

  const duplicate = await intake.preview(fixture)
  assert.equal(duplicate.status, 400)
  assert.equal(duplicate.value.coverage.counts.total, 14)
  assert.equal(duplicate.value.coverage.counts.duplicate, 1)
  assert.deepEqual(duplicate.value.coverage.diagnostics[0].location, {
    artifact: 'procore-portfolio.csv', row: 15, column: 2, line: 16, character: 29, pointer: '/columns/1',
  })
  const missing = await intake.preview(csv.replace(',0007,', ',,'))
  assert.equal(missing.status, 400)
  assert.match(missing.value.message, /Row 2.*Project Number/)
  assert.equal((await intake.preview(csv.replace('Project Name,', 'Unrelated name,'))).status, 400)
  assert.deepEqual(await intake.jobs(), [])
  assert.deepEqual((await intake.read()).value.jobs, [])

  const preview = await intake.preview(csv)
  assert.equal(preview.status, 200, JSON.stringify(preview.value))
  assert.equal(preview.value.adoption, 'draft')
  assert.equal(preview.value.coverage.counts.proposed, 13)
  assert.equal(preview.value.coverage.declaration.sourceSystem, 'Procore')
  assert.match(preview.value.coverage.fields.find(field => field.field === 'Description').treatment, /original CSV/)
  assert.equal(preview.value.rows[0].external_id, '0007')
  assert.equal(preview.value.rows[0].title, 'Café Sol, phase "B"')
  assert.equal(preview.value.rows.find(row => row.external_id === 'PL-106').site_address, '')
  assert.equal((await intake.commit(csv.replace('PL-113', 'PL-114'), preview.value.fingerprint)).status, 409)
  assert.deepEqual(await intake.jobs(), [], 'Dry run and stale approval leave no jobs')
  assert.deepEqual((await intake.read()).value.jobs, [], 'Dry run and stale approval leave no journal')

  const member = await company.invite('unrelated@example.test')
  const aborted = await company.json(imports + '/procore/preview', { method: 'POST', cookie: member, body: { csv } })
  assert.equal(aborted.status, 403)
  const sentBeforeCommit = company.messages.length
  const created = await intake.commit(csv, preview.value.fingerprint)
  assert.equal(created.status, 200, JSON.stringify(created.value))
  const { id, checkpoint, total } = created.value.job
  assert.equal(checkpoint, 10)
  assert.equal(total, 13)
  const resumed = await intake.post('/' + id + '/resume')
  assert.equal(resumed.value.job.state, 'completed', JSON.stringify(resumed.value))
  assert.equal((await intake.read()).value.jobs[0].name, 'Procore Portfolio CSV')
  assert.equal(company.messages.length, sentBeforeCommit)

  const native = await intake.jobs()
  assert.equal(native.length, 13)
  const first = native.find(job => job.import_evidence.external_id === '0007')
  assert.equal(first.name, 'Café Sol, phase "B"')
  assert.equal(first.address, '24 Cedar Way, Suite 3, Portland, OR 97205, United States')
  assert.equal(first.import_evidence.stage, 'Construction')
  assert.deepEqual(first.import_evidence.dates, {
    'Start Date': '01/06/2026', 'Completion Date': '09/23/2026',
    'Actual Start Date': '01/08/2026', 'Projected Finish Date': '10/02/2026',
  })
  assert.equal(native.filter(job => job.name === 'Maple Lane kitchen').length, 2)
  assert.ok(native.every(job => job.status === 'quoting' && job.client_email === '' && !job.quotes.length && !job.approvals.length))
  assert.equal((await company.request(projectJobs + '/' + first.id, { cookie: member })).status, 404)
  assert.equal((await company.request(imports + '/' + id + '/originals', { cookie: member })).status, 403)

  const original = await intake.read('/' + id + '/originals')
  assert.equal(original.status, 200)
  assert.equal(original.value.originals[0].name, 'procore-portfolio.csv')
  assert.deepEqual(Buffer.from(original.value.originals[0].original.base64, 'base64'), Buffer.from(csv))
  const coverage = (await intake.read('/' + id + '/coverage')).value.coverage
  assert.equal(coverage.diagnostics.length, 0)
  assert.equal(coverage.counts.imported, 13)
  const repeated = await intake.commit(csv, preview.value.fingerprint)
  assert.equal(repeated.value.job.id, id)
  assert.equal((await intake.read()).value.jobs.length, 1)
  assert.deepEqual(await intake.jobs(), native)

  const changed = csv.replace('Juniper addition', 'Updated Juniper addition').replace('PL-113', 'PL-114')
  const changedReview = await intake.preview(changed)
  assert.equal(changedReview.value.coverage.counts.conflict, 12)
  assert.equal((await intake.commit(changed, changedReview.value.fingerprint)).status, 409)
  assert.deepEqual(await intake.jobs(), native)

  const otherCompany = await createFixture()
  t.after(() => otherCompany.close())
  const other = importRequests(otherCompany)
  assert.deepEqual(await other.jobs(), [])
  assert.equal((await other.read('/' + id + '/originals')).status, 404)
  assert.equal((await otherCompany.request(imports, { cookie: company.owner })).status, 401)
  const [headers, firstRow] = csv.split('\r\n')
  const otherCsv = headers + '\r\n' + firstRow.replace('"Café Sol, phase ""B"""', 'Other company project') + '\r\n'
  const otherPreview = await other.preview(otherCsv)
  assert.equal((await other.commit(otherCsv, otherPreview.value.fingerprint)).status, 200)
  assert.deepEqual((await other.jobs()).map(job => job.name), ['Other company project'])
  assert.deepEqual(await intake.jobs(), native)

  const erased = await company.json(projectJobs + '/' + first.id, { method: 'DELETE', cookie: company.owner, body: { expected_version: first.version } })
  assert.equal(erased.status, 200, JSON.stringify(erased.value))
  const afterErasure = (await intake.read('/' + id + '/coverage')).value.coverage
  assert.equal(afterErasure.counts.erased, 1)
  assert.equal(afterErasure.counts.imported, 12)
  assert.equal(afterErasure.originalStatus, 'unavailable')
  assert.equal((await intake.commit(csv, preview.value.fingerprint)).value.job.id, id)
  assert.equal((await intake.jobs()).length, 12)
  assert.equal((await other.jobs()).length, 1)
})
