import test from 'node:test'
import assert from 'node:assert/strict'
import {createActiveJob,createFixture} from './helpers.mjs'
import {costFixture,original,costOriginal} from './cost-support.mjs'

test('COST-003 — approved time, burden CSV, equipment and employee originals reconcile once; reimbursement and cross-job assignment correction preserve total actual cost',async()=>{
 const f=await createFixture();try{
  const c=await costFixture(f),date={dated_on:'2026-10-23',period:'2026-10',cost_code:'01-100'}
  let r=await c.ok('/costs/sources',{...date,kind:'time',reference:'synthetic-plinth-time-1',employee_reference:'synthetic-plinth-employee-1',minutes:480,hour_cents:3000,burden_bps:2000});const time=r.record
  assert.equal(time.amount_cents,28800);assert.equal((await c.ledger()).totals.posted_actual_cents,0)
  await c.ok(`/costs/sources/${time.id}/approve`);assert.equal((await c.act(`/costs/sources/${time.id}/approve`)).status,409)
  r=await c.ok('/costs/sources',{...date,kind:'expense',reference:'synthetic-plinth-expense-1',employee_reference:'synthetic-plinth-employee-1',amount_cents:1250,document:original});const expense=r.record
  await c.ok(`/costs/sources/${expense.id}/approve`)
  r=await c.ok('/costs/sources',{...date,cost_code:'06-100',kind:'equipment',reference:'synthetic-plinth-equipment-1',equipment_reference:'synthetic-plinth-lift-1',minutes:90,hour_cents:4000});const equipment=r.record
  assert.equal(equipment.amount_cents,6000);await c.ok(`/costs/sources/${equipment.id}/approve`)
  const csv=`external_id,time_source_id,gross_cents,burden_cents\nsynthetic-plinth-payroll-1,${time.id},25000,5500\n`,payroll={csv,reference:'synthetic-plinth-payroll-register-1',dated_on:'2026-10-24',period:'2026-10'}
  r=await c.ok('/costs/payroll',payroll);const payrollId=r.record.id;assert.equal(r.record.source_totals_cents,30500)
  let ledger=await c.ledger();assert.equal(ledger.totals.posted_actual_cents,37750,'Time provisional is replaced by gross plus burden, not added again')
  assert.equal((await c.act('/costs/payroll',payroll)).status,409)
  const payrollFile=await f.request(`/api/plinth/jobs/${c.job.id}/costs/payroll/${payrollId}/original`,{cookie:f.owner});assert.equal(payrollFile.status,200);assert.equal(await payrollFile.text(),csv,'Original CSV bytes including final newline survive')
  await c.ok(`/costs/sources/${expense.id}/reimburse`,{confirm:true,reference:'synthetic-plinth-reimbursement-check-1'});assert.equal((await c.ledger()).totals.posted_actual_cents,37750);assert.equal((await c.act(`/costs/sources/${expense.id}/reimburse`,{confirm:true,reference:'synthetic-plinth-repeat'})).status,409)
  const expenseFile=await f.request(`/api/plinth/jobs/${c.job.id}/costs/sources/${expense.id}/original`,{cookie:f.owner});assert.deepEqual(Buffer.from(await expenseFile.arrayBuffer()),costOriginal)
  const destination=await createActiveJob(f,'Corrected equipment job','synthetic-plinth-other@example.com');const equipmentEntry=ledger.rows.flatMap(r=>r.sources.actual).find(e=>e.source_id===equipment.id)
  const transfer={entry_id:equipmentEntry.id,target_job_id:destination.id,target_expected_version:destination.version,target_cost_code:'Unassigned',amount_cents:6000,dated_on:'2026-10-25',period:'2026-10',reference:'synthetic-plinth-transfer-1',reason:'Lift used on the other job; explicit reviewed assignment correction'}
  assert.equal((await c.act('/costs/transfers',{...transfer,target_expected_version:1})).status,409,'Stale destination cannot partly remove source actual')
  assert.equal((await c.ledger()).totals.posted_actual_cents,37750)
  r=await c.ok('/costs/transfers',transfer);assert.equal(r.amount_cents,6000)
  const from=await c.ledger(),to=(await c.api(`/jobs/${destination.id}/costs`)).value
  assert.equal(from.totals.posted_actual_cents,31750);assert.equal(to.totals.posted_actual_cents,6000);assert.equal(from.totals.posted_actual_cents+to.totals.posted_actual_cents,37750)
  assert.equal((await c.act('/costs/transfers',{...transfer,target_expected_version:r.target_version,reference:'synthetic-plinth-over-transfer'})).status,409)
  r=await c.ok('/warranties',{kind:'component',name:'Synthetic framing callback',starts_on:'2026-01-01',ends_on:'2028-12-31',terms:'Synthetic recorded component warranty',signed_terms_reference:'synthetic-plinth-warranty-source'});const component=r.record
  r=await c.ok('/warranties',{kind:'case',component_id:component.id,defect_key:'framing',description:'Callback framing repair',reported_on:'2026-10-23',reviewer_email:'builder@example.com'});const callback=r.record
  r=await c.ok(`/warranties/${callback.id}/cost`,{amount_cents:500,cost_code:'01-100',description:'Employee callback receipt',reference:'synthetic-plinth-callback-1'});const callbackCost=r.record
  r=await c.ok('/costs/sources',{...date,kind:'expense',reference:'synthetic-plinth-callback-expense',employee_reference:'synthetic-plinth-employee-1',amount_cents:500,document:original,warranty_cost_id:callbackCost.id});await c.ok(`/costs/sources/${r.record.id}/approve`)
  assert.equal((await c.ledger()).totals.posted_actual_cents,32250,'A linked warranty expense retains its existing callback actual once')
  const timeSources=(await c.api(`/jobs/${c.job.id}/costs/sources`)).value.sources
  assert.equal(timeSources.find(s=>s.id===time.id).payroll_replaced_cents,28800);assert.equal(timeSources.find(s=>s.id===expense.id).reimbursed.reference,'synthetic-plinth-reimbursement-check-1')
 }finally{await f.close()}
})

test('FIELD-002 — corrected crew time split by job and code posts exact approved labor and burden once, with private pay and payroll exports',async()=>{
 const f=await createFixture();try{
  const first=await costFixture(f),second=await costFixture(f)
  const worker=await f.invite('synthetic-plinth-worker-1@example.com','Synthetic carpenter','admin'),other=await f.invite('synthetic-plinth-worker-2@example.com','Synthetic second worker','admin'),admin=await f.invite('synthetic-plinth-supervisor@example.com','Synthetic supervisor','admin')
  const team=(await f.json('/api/plinth/team',{cookie:f.owner})).value.team,person=team.find(p=>p.email==='synthetic-plinth-worker-1@example.com'),otherPerson=team.find(p=>p.email==='synthetic-plinth-worker-2@example.com')
  for(const p of [person,otherPerson]){const r=await f.json('/api/plinth/team/'+p.id,{method:'PUT',cookie:f.owner,body:{expected_version:0,role:'crew',job_ids:[first.job.id,second.job.id],po_limit_cents:0}});assert.equal(r.status,200,JSON.stringify(r.value))}
  const api=async(c,path='',body,cookie=f.owner)=>{const current=(await f.json(`/api/plinth/jobs/${c.job.id}`,{cookie:f.owner})).value.job;return f.json(`/api/plinth/jobs/${c.job.id}/time`+path,{cookie,...(body===undefined?{}:{method:'POST',body:{expected_version:current.version,...body}})})}
  const rate={employee_id:person.id,hour_cents:3000,burden_bps:2000,overtime_bps:15000,human_reviewed:true,reference:'synthetic-plinth-reviewed-rate-1'}
  for(const c of [first,second])assert.equal((await api(c,'/rates',rate)).status,200)
  const entry={dated_on:'2026-10-23',cost_code:'01-100',activity:'Frame the kitchen',minutes:300,break_minutes:30,classification:'regular',reason:'Worker recorded the morning'}
  let r=await api(first,'',entry,worker);assert.equal(r.status,200,JSON.stringify(r.value));const morning=r.value.record.id
  r=await api(first,`/${morning}/correct`,{...entry,minutes:270,reason:'Corrected end time after reviewing the day'},worker);assert.equal(r.status,200);assert.equal(r.value.record.revisions.length,2)
  r=await api(second,'',{...entry,cost_code:'06-100',minutes:120,break_minutes:0,classification:'overtime',reason:'Reviewed overtime allocation at the second job'},worker);assert.equal(r.status,200);const afternoon=r.value.record.id
  assert.equal((await first.ledger()).totals.posted_actual_cents,0)
  assert.equal((await api(first,`/${morning}/approve`,{},worker)).status,403)
  assert.equal((await api(first,'/rates',rate,other)).status,403)
  assert.equal((await api(first,'/payroll.csv',undefined,other)).status,403)
  assert.deepEqual((await api(first,'',undefined,other)).value.entries,[])
  assert.equal((await api(first,`/${morning}/correct`,entry,other)).status,404)
  for(const [c,id,base,burden] of [[first,morning,12000,2400],[second,afternoon,9000,1800]]){
   r=await api(c,`/${id}/approve`,{},admin);assert.equal(r.status,200,JSON.stringify(r.value));assert.equal(r.value.record.approval.base_cents,base);assert.equal(r.value.record.approval.burden_cents,burden)
   assert.equal((await c.ledger()).totals.posted_actual_cents,base+burden)
   assert.equal((await api(c,`/${id}/approve`,{},admin)).status,409)
   assert.equal((await api(c,`/${id}/correct`,entry,worker)).status,409)
   const csv=await f.request(`/api/plinth/jobs/${c.job.id}/time/payroll.csv`,{cookie:f.owner});assert.equal(csv.status,200);const bytes=await csv.text();assert.ok(bytes.includes(`"${base}","${burden}"`));assert.ok(bytes.includes(id));assert.ok(bytes.includes(c.job.id))
   const own=(await api(c,'',undefined,worker)).value;assert.equal(own.entries.length,1);assert.ok(own.entries[0].approval.by);assert.ok(!JSON.stringify(own).includes('hour_cents'));assert.ok(!JSON.stringify(own).includes('burden_cents'));for(const key of ['rates','hour_cents','burden_bps','overtime_bps','amount_cents','base_cents','gross_cents','burden_cents','rate_reference'])assert.ok(!JSON.stringify(own).includes(JSON.stringify(key)),'Worker read excludes '+key)
   const generic=await f.json('/api/plinth/jobs/'+c.job.id,{cookie:f.owner});assert.ok(!('field_time' in generic.value.job))
  }
  r=await api(first,'',{...entry,employee_id:person.id});assert.equal(r.status,200);const prepared=r.value.record.id
  const beforeRefusal=(await api(first)).value.version
  r=await api(first,`/${prepared}/approve`,{});assert.equal(r.status,403);assert.equal(r.value.error,'time_separation','An office preparer cannot approve their own preparation')
  assert.equal((await api(first)).value.version,beforeRefusal)
  r=await api(first,`/${prepared}/correct`,{...entry,minutes:260,reason:'Supervisor corrected the elapsed minutes'},admin);assert.equal(r.status,200)
  const correctedVersion=r.value.version
  r=await api(first,`/${prepared}/approve`,{},admin);assert.equal(r.status,403);assert.equal(r.value.error,'time_separation','An office corrector cannot approve the corrected entry')
  assert.equal((await api(first)).value.version,correctedVersion);assert.equal((await first.ledger()).totals.posted_actual_cents,14400,'Refused approvals post no cost')
  const audit=(await f.json('/api/plinth/audit?action=time.export',{cookie:f.owner})).value.events;assert.equal(audit.length,2,'Payroll downloads are audited without pay values')
  const held=(await api(first)).value.version
  assert.equal((await api(first,'',{...entry,expected_version:held-1},worker)).status,409)
  assert.equal((await api(first)).value.version,held)
  let role=await f.json('/api/plinth/roles',{method:'POST',cookie:f.owner,body:{copy_of:'crew',name:'Synthetic time role',permissions:{time:{view:true,create:true,edit:true}}}});assert.equal(role.status,201);const roleId=role.value.role.id
  let grantNow=(await f.json('/api/plinth/team',{cookie:f.owner})).value.team.find(p=>p.id===person.id)
  assert.equal((await f.json('/api/plinth/team/'+person.id,{method:'PUT',cookie:f.owner,body:{expected_version:grantNow.version,role:'custom',role_id:roleId,job_ids:[first.job.id,second.job.id]}})).status,200)
  assert.equal((await api(first,'',undefined,worker)).status,200)
  let currentRole=role.value.role
  role=await f.json('/api/plinth/roles/'+roleId,{method:'PUT',cookie:f.owner,body:{expected_version:currentRole.version,permissions:{time:{view:false}}}});assert.equal(role.status,200)
  assert.equal((await api(first,'',undefined,worker)).status,403,'Time visibility revocation applies on the next request')
  const agent=await f.agent();assert.equal((await f.request(`/api/plinth/jobs/${first.job.id}/time`,{token:agent})).status,403)
  const grant=(await f.json('/api/plinth/team',{cookie:f.owner})).value.team.find(p=>p.id===person.id)
  assert.equal((await f.json('/api/plinth/team/'+person.id,{method:'PUT',cookie:f.owner,body:{expected_version:grant.version,role:'crew',job_ids:[second.job.id],po_limit_cents:0}})).status,200)
  assert.equal((await api(first,'',undefined,worker)).status,404,'Assignment revocation applies to the next time read')
 }finally{await f.close()}
})

test('FIELD-002 — explicit worker consent gates geofence reminders; arrival and departure never create time or retain worker coordinates',async()=>{
 // The opt-in timestamp contains "44.1", just like the departure latitude.
 const consentAt = '2026-10-27T15:00:44.123Z'
 const f = await createFixture({now: Date.parse(consentAt) - 1000})
 try {
  const c = await costFixture(f)
  const worker = await f.invite('synthetic-plinth-location-1@example.com','Synthetic field worker','admin')
  const other = await f.invite('synthetic-plinth-location-2@example.com','Synthetic nonconsenting worker','admin')
  const team = (await f.json('/api/plinth/team',{cookie:f.owner})).value.team
  const crew = team.filter(p => p.email.startsWith('synthetic-plinth-location-'))
  assert.equal(crew.length, 2)
  for (const p of crew) {
   const grant = await f.json('/api/plinth/team/'+p.id,{method:'PUT',cookie:f.owner,body:{expected_version:0,role:'crew',job_ids:[c.job.id],po_limit_cents:0}})
   assert.equal(grant.status, 200)
  }
  const {id, name} = crew.find(p => p.email === 'synthetic-plinth-location-1@example.com')
  const messageCount = f.messages.length
  const site = {latitude:44, longitude:-73, radius_meters:100, label:'Synthetic job site'}
  const arrival = {latitude:44.0001, longitude:-73.0001}
  const departure = {latitude:44.1, longitude:-73.1}
  const refused = {latitude:44.987654, longitude:-73.987654}
  const workerCoordinates = new Set([arrival, departure, refused].flatMap(Object.values))

  function assertNoWorkerPosition(value, path) {
   if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
     if (path !== 'pl_jobs.data.field_time.site') {
      assert.doesNotMatch(key, /latitude|longitude|^(lat|lng|lon)$/i, `Unexpected coordinate field at ${path}.${key}`)
     }
     assertNoWorkerPosition(child, `${path}.${key}`)
    }
   } else if (typeof value === 'number' || typeof value === 'string') {
    // Check complete numbers, including in text such as a serialized coordinate pair.
    if (typeof value === 'string') assert.doesNotMatch(value, /latitude|longitude/i, `Coordinate text at ${path}`)
    const numbers = typeof value === 'number' ? [value] : value.match(/[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/gi) ?? []
    for (const number of numbers) assert.ok(!workerCoordinates.has(Number(number)), `Worker coordinate at ${path}`)
   }
  }

  const jobPath = '/api/plinth/jobs/' + c.job.id
  const storedJob = async () => JSON.parse(await f.db.prepare('SELECT data FROM pl_jobs WHERE id=?').bind(c.job.id).first('data'))
  const initial = await storedJob()
  assert.deepEqual(initial.cost_records.sources, [])
  let version = initial.version
  async function get(path, cookie = f.owner) {
   const {status, value} = await f.json(path, {cookie})
   assert.equal(status, 200, path)
   assertNoWorkerPosition(value, path)
   return value
  }
  async function post(action, body, {cookie = worker, status = 200, headers} = {}) {
   const path = jobPath + '/time/' + action
   const response = await f.json(path, {method:'POST', cookie, headers, body:{expected_version:version, ...body}})
   assert.equal(response.status, status, path)
   assertNoWorkerPosition(response.value, path)
   if (status === 200) {
    version++
    assert.equal(response.value.version, version)
   }
   return response.value
  }
  async function checkState(choice = null) {
   const stored = await storedJob()
   assertNoWorkerPosition(stored, 'pl_jobs.data')
   // Only the site, the current choice and the job version may change. No shift or cost source.
   const field_time = {site:{...site, by:initial.created_by}, entries:[], rates:[], location_choices:choice ? [choice] : []}
   assert.deepEqual(stored, {...initial, version, field_time})
   for (const cookie of [worker, other, f.owner]) {
    const sheet = await get(jobPath + '/time', cookie)
    assert.equal(sheet.version, version)
    assert.deepEqual(sheet.entries, [])
    assert.deepEqual(sheet.site, {label:site.label, radius_meters:site.radius_meters})
    assert.deepEqual(sheet.location_choice, cookie === worker ? choice : null, 'Only the worker sees their consent and latest reminder')
    const {job} = await get(jobPath, cookie)
    assert.ok(!('field_time' in job))
   }
   assert.equal(f.messages.length, messageCount, 'Site reminders never send messages')
  }
  async function setConsent(consent, at) {
   f.setNow(Date.parse(at))
   const {record} = await post('consent', {consent})
   const {label, ...acknowledged} = record
   const choice = {employee_id:id, consent, by:{id, name, role:'crew', at}}
   assert.ok(label.trim())
   assert.deepEqual(acknowledged, choice)
   await checkState(choice)
   return choice
  }

  await post('site', site, {cookie:f.owner})
  await checkState()
  await post('consent', {consent:'true'}, {status:400})
  assert.equal((await post('location', arrival, {status:403})).error, 'location_consent')
  assert.equal((await post('location', arrival, {cookie:other, status:403})).error, 'location_consent')
  await checkState()

  const consent = await setConsent(true, consentAt)
  f.setNow(f.now() + 1000)
  assert.equal((await post('location', refused, {cookie:other, status:403})).error, 'location_consent')
  await checkState(consent)

  const events = [
   [arrival, true, 'clock_in'],
   [arrival, true, null],
   [departure, false, 'clock_out'],
   [departure, false, null],
  ]
  let latest
  for (const [point, inside, kind] of events) {
   const {record} = await post('location', point)
   assert.equal(record.inside, inside)
   if (kind) {
    assert.ok(record.reminder, `Expected a ${kind} reminder`)
    const {message, at} = record.reminder
    assert.ok(message.trim())
    assert.equal(new Date(at).toISOString(), at)
    latest = {kind, message, at}
    assert.deepEqual(record.reminder, latest)
   } else {
    assert.equal(record.reminder, null, 'No reminder without a crossing')
   }
   await checkState({...consent, inside, reminder:latest})
  }

  // A leak under an unrelated key must fail even if only one axis was retained.
  const copy = await storedJob()
  for (const coordinate of workerCoordinates) {
   for (const sample of [coordinate, String(coordinate), `position=${coordinate}`]) {
    copy.field_time.location_choices[0].history = [{sample}]
    assert.throws(() => assertNoWorkerPosition(copy, 'pl_jobs.data'), /Worker coordinate at .*\.history\.0\.sample/)
   }
  }

  const withdrawn = await setConsent(false, '2026-10-27T15:01:44.100Z')
  const denied = await post('location', refused, {status:403, headers:{'content-type':'text/plain'}})
  assert.equal(denied.error, 'location_consent', 'Revocation must be checked before parsing the body')
  await checkState(withdrawn)
  const audit = await get('/api/plinth/audit?action=time.location_consent')
  assert.deepEqual(audit.events.map(e => e.detail), [{consent:false}, {consent:true}])
  assert.ok(audit.events.every(e => e.actor_id === id && e.subject_id === id && e.job_id === c.job.id))
  const locations = await get('/api/plinth/audit?action=time.location')
  assert.equal(locations.events.length, events.length, 'Only consented events were committed')
  assert.ok(locations.events.every(e => e.actor_id === id && e.job_id === c.job.id && e.detail === null))
 } finally { await f.close() }
})
