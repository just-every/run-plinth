import assert from 'node:assert/strict'
import test from 'node:test'
import { createActiveJob, createFixture, createReleasedScope, setPortalFeatures } from './helpers.mjs'

test('DOC-007 — private nested folders, searchable versions and revocable client and awarded-company downloads', async t => {
 const f = await createFixture()
 t.after(() => f.close())
 const clientEmail = 'synthetic-plinth-client@example.com'
 const client = await f.invite(clientEmail, 'Homeowner')
 const plumberEmail = 'synthetic-plinth-plumber@example.com'
 const plumber = await f.invite(plumberEmail, 'Plumber')
 const electricianEmail = 'synthetic-plinth-electrician@example.com'
 const electrician = await f.invite(electricianEmail, 'Electrician')
 const rooferEmail = 'synthetic-plinth-roofer@example.com'
 const roofer = await f.invite(rooferEmail, 'Roofer')
 const managerEmail = 'synthetic-plinth-pm@example.com'
 const manager = await f.invite(managerEmail, 'Assigned manager', 'admin')
 const agent = await f.agent()
 const awardedPlumber = await createReleasedScope(f, await createActiveJob(f, 'Kitchen remodel', clientEmail), plumberEmail, 'Plumbing')
 const awardedElectrician = await createReleasedScope(f, awardedPlumber.job, electricianEmail, 'Electrical')
 const awardedRoofer = await createReleasedScope(f, await createActiveJob(f, 'Detached garage'), rooferEmail, 'Roofing')
 let job = awardedElectrician.job
 const path = `/api/plinth/jobs/${job.id}/documents`
 const foreignPath = `/api/plinth/jobs/${awardedRoofer.job.id}/documents`
 const team = (await f.json('/api/plinth/team', {cookie: f.owner})).value.team
 const person = team.find(person => person.email === managerEmail)
 const grant = await f.json(`/api/plinth/team/${person.id}`, {method: 'PUT', cookie: f.owner, body: {
  expected_version: 0, role: 'project_manager', job_ids: [job.id], po_limit_cents: 0,
 }})
 assert.equal(grant.status, 200)

 const list = async (cookie, search = '') => {
  const response = await f.json(path + search, {cookie})
  assert.equal(response.status, 200, JSON.stringify(response.value))
  return response.value.documents
 }
 const post = (tail, body, auth = {cookie: manager}) =>
  f.json(path + tail, {method: 'POST', ...auth, body: {expected_version: job.version, ...body}})
 const act = async (tail, body) => {
  const response = await post(tail, body)
  assert.equal(response.status, 200, JSON.stringify(response.value))
  job = {...job, version: response.value.documents.controls.version}
  return response.value.record.id
 }
 const addFolder = (name, folder_id) => act('/folders', {name, folder_id})
 const original = (name, content) => {
  const bytes = Buffer.from(`%PDF-1.7\n${content}\n%%EOF\n`)
  return {bytes, upload: {name, mime: 'application/pdf', base64: bytes.toString('base64')}}
 }
 const signed = original('Signed contract.pdf', 'Original signed contract')
 const permit1 = original('Permit issued.pdf', 'Original plumbing permit')
 const permit2 = original('Permit amended.pdf', 'Amended plumbing permit')
 const warranty = original('Warranty.pdf', 'Original warranty')

 assert.deepEqual((await list(manager)).folders, [], 'An existing job opens an empty Documents tab')
 assert.equal((await f.request(path)).status, 401)
 assert.equal((await f.request(foreignPath, {cookie: manager})).status, 404)
 assert.equal((await post('/folders', {name: 'Agent folder'}, {token: agent})).status, 403)
 assert.equal((await post('/folders', {name: 'Client folder'}, {cookie: client})).status, 403)
 const contracts = await addFolder('Contracts')
 const permits = await addFolder('Permits')
 const plumbing = await addFolder('Plumbing permits', permits)
 const warranties = await addFolder('Office warranty records')
 const contract = await act('/files', {folder_id: contracts, tags: ['confidential'], original: signed.upload})
 const permit = await act('/files', {folder_id: plumbing, tags: ['Inspection'], original: permit1.upload})
 const warrantyId = await act('/files', {folder_id: warranties, original: warranty.upload})
 const staleVersion = job.version
 await act(`/files/${permit}/versions`, {original: permit2.upload})
 assert.equal((await post(`/files/${permit}/versions`, {expected_version: staleVersion, original: permit1.upload})).status, 409)
 assert.equal((await post('/files', {original: {...signed.upload, mime: 'image/png'}})).status, 400)
 assert.equal((await post(`/folders/${permits}/share`, {recipient: awardedRoofer.vendor.id, shared: true})).status, 400)

 const managerView = await list(manager)
 const permitVersions = managerView.files.find(file => file.id === permit).versions
 assert.deepEqual(permitVersions.map(version => version.uploaded_by.name), ['Assigned manager', 'Assigned manager'])
 assert.ok(permitVersions.every(version => Number.isFinite(Date.parse(version.uploaded_by.at))))
 const url = (id, index = 0) => `${path}/files/${id}/versions/${managerView.files.find(file => file.id === id).versions[index].original.id}`
 const refused = async (address, cookie) => assert.equal((await f.request(address, {cookie})).status, 404, address)
 const exact = async (address, cookie, bytes) => {
  const response = await f.request(address, {cookie})
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.match(response.headers.get('content-disposition'), /^attachment;/)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
 }
 await exact(url(contract), manager, signed.bytes)
 assert.deepEqual((await list(client)).folders, [])
 assert.deepEqual((await list(plumber)).files, [])
 await refused(url(permit), plumber)
 await refused(url(warrantyId), client)

 await act(`/folders/${permits}/share`, {recipient: awardedPlumber.vendor.id, shared: true})
 await act(`/files/${warrantyId}/share`, {recipient: 'client', shared: true})
 const clientView = await list(client)
 assert.deepEqual(clientView.folders, [], 'A separately shared file reveals no private parent folder')
 assert.deepEqual(clientView.files.map(file => [file.id, file.folder_id]), [[warrantyId, null]])
 assert.equal(clientView.files[0].shared_with, undefined)
 assert.equal(clientView.controls, undefined)
 assert.equal((await f.json(`/api/plinth/jobs/${job.id}`, {cookie: client})).value.job.job_documents, undefined)
 assert.deepEqual((await list(plumber)).folders.map(folder => [folder.id, folder.folder_id]), [[permits, null], [plumbing, permits]])
 assert.deepEqual((await list(electrician)).files, [])
 for (const search of ['?q=INSPECTION', '?q=permit%20issued', '?q=amended']) {
  assert.deepEqual((await list(plumber, search)).files.map(file => file.id), [permit])
  assert.deepEqual((await list(client, search)).files, [])
 }
 assert.deepEqual((await list(plumber, '?q=confidential')).files, [])
 const inbox = async cookie => (await f.json('/api/plinth/document-inbox', {cookie})).value.jobs.map(job => job.id)
 assert.deepEqual(await inbox(plumber), [job.id])
 assert.deepEqual(await inbox(roofer), [])
 await exact(url(permit), plumber, permit1.bytes)
 await exact(url(permit, 1), plumber, permit2.bytes)
 await exact(url(warrantyId), client, warranty.bytes)
 await refused(url(permit, 1), client)
 await refused(url(warrantyId), plumber)
 await refused(url(contract), client)
 await refused(url(contract), plumber)
 await refused(url(permit), electrician)
 await refused(url(permit), roofer)
 await refused(url(permit).replace(path, foreignPath), roofer)

 job = await setPortalFeatures(f, job.id, ['documents'], ['documents'])
 await refused(path, client)
 await refused(url(permit), plumber)
 assert.deepEqual(await inbox(plumber), [])
 job = await setPortalFeatures(f, job.id)
 await act(`/folders/${permits}/share`, {recipient: awardedPlumber.vendor.id, shared: false})
 await refused(url(permit), plumber)
 await refused(url(permit, 1), plumber)
 assert.deepEqual(await inbox(plumber), [])
 await exact(url(warrantyId), client, warranty.bytes)

 await act(`/files/${permit}/share`, {recipient: 'all_subcontractors', shared: true})
 await exact(url(permit, 1), electrician, permit2.bytes)
 await refused(url(permit, 1), roofer)
 const access = await f.json(`/api/plinth/jobs/${job.id}/subcontracts/${awardedElectrician.scope.id}/access`, {
  method: 'POST', cookie: f.owner, body: {expected_version: job.version, reason: 'Assigned contact changed', contact_ids: []},
 })
 assert.equal(access.status, 200)
 await refused(url(permit, 1), electrician)
 await exact(url(permit, 1), plumber, permit2.bytes)
})
