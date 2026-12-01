import assert from 'node:assert/strict'
import { costFixture } from './cost-support.mjs'
import { createReleasedScope } from './helpers.mjs'
export async function recoveryEvidenceFixture(f,{openCase=true,tradeAddress=['synthetic-plinth-52','example.invalid'].join('@')}={}){
 const c=await costFixture(f),trade=await f.invite(tradeAddress,'Recovery trade contact')
 let released=await createReleasedScope(f,c.job,tradeAddress,'Framing');await c.read()
 const calendar={weekdays:[1,2,3,4,5],start_hour:0,end_hour:24,holidays:[]},tasks=[{id:'synthetic-plinth-recovery-task',trade:'Framing',description:'Recovery framing',owner:'Site owner',start:'2026-11-06T08:00:00Z',duration_minutes:60}]
 const preview=await c.ok('/schedule/preview',{calendar,tasks});await c.ok('/schedule/publish',{calendar,tasks:preview.preview.tasks,digest:preview.preview.digest,revision_name:'Recovery dates',reason:'Human reviews native recovery dates'})
 let r=await c.ok(`/schedules/${tasks[0].id}/invite`,{email:tradeAddress,subcontract_id:released.scope.id});const invitation=r.record
 r=await c.api(`/trade-confirmations/${invitation.id}/confirm`,{expected_version:c.job.version,confirm:true,reason:'I personally confirm the exact booked dates'},trade);assert.equal(r.status,200,JSON.stringify(r.value));await c.read()
 r=await c.ok('/orders',{supplier:'Synthetic recovery supplier',description:'Recovery delivery',source:{kind:'budget',cost_code:'06-100'},lines:[{id:'recovery-lot',description:'Recovery package',cost_code:'06-100',quantity:'2',unit:'pack',unit_cents:10000}],promised_on:'2026-11-06'});const order=r.record;await c.ok(`/orders/${order.id}/issue`)
 const forecast=async()=>{const ledger=await c.ledger();return c.ok('/costs/forecasts',{as_of:'2026-11-07',source_as_of:'Exact reviewed native sources; external actuals remain unknown',codes:ledger.rows.map(row=>({cost_code:row.cost_code,remaining_quantity:'0',minutes_per_unit:'0',labor_hour_cents:0,outstanding_commitment_cents:row.open_commitment_cents,unbought_cents:0,risk_cents:0,reference:'Native remaining commitment only'}))})}
 await forecast();await c.read()
 const criteria={schedule_approval_id:c.job.approvals.findLast(a=>a.kind==='schedule.publish').id,budget_id:c.job.budgets.at(-1).id,promised_finish:'2026-11-06T09:00:00Z',minimum_margin_cents:150000,tasks:[{task_id:tasks[0].id,quantity:'2',unit:'pack',cost_code:'06-100'}],order_ids:[order.id]}
 if(!openCase)return {c,order,criteria,forecast,trade}
 const review=await c.ok('/recovery-evidence/preview',{criteria})
 r=await c.ok('/recovery-evidence',{title:'Private recovery comparison',criteria,digest:review.digest,confirm:true});let recovery=r.record
 const refresh=async()=>{const p=await c.ok('/recovery-evidence/preview',{case_id:recovery.id});await c.ok(`/recovery-evidence/${recovery.id}/review`,{digest:p.digest,confirm:true});recovery=(await c.api(`/jobs/${c.job.id}/recovery-evidence/${recovery.id}`)).value.case;return recovery}
 const observation=()=>({observation_id:'synthetic-plinth-observation-'+recovery.packets.at(-1).id,packet_id:recovery.packets.at(-1).id,observed_on:'2026-11-07',observation:'Native evidence compared; no final recovery decision',risks:[{description:'Obtain independently reconciled actuals and final human review',owner_id:c.job.created_by.id,due_on:'2026-11-30'}]})
 const assess=async()=>{const result=await c.ok(`/recovery-evidence/${recovery.id}/assess`,observation());recovery=(await c.api(`/jobs/${c.job.id}/recovery-evidence/${recovery.id}`)).value.case;return result.record}
 return {c,order,criteria,forecast,refresh,assess,observation,trade,invitation,vendor:released.vendor,get recovery(){return recovery}}
}

export async function postRecoveryBill(c, { reference, vendor, datedOn, period, amount, matches = [] }) {
 const bill = (await c.ok('/costs/bills', {
  ...c.bill(reference), vendor, dated_on: datedOn, period, due_on: '2026-12-01',
  tax: { percent: '0', reference: 'Synthetic exemption source', exemption_reference: 'Synthetic exempt costs', human_reviewed: true },
  lines: [{ cost_code: '06-100', description: reference, subtotal_cents: amount, taxable: false, matches }],
 })).record
 await c.ok('/costs/bills/' + bill.id + '/review', { reason: 'Owner reviewed the exact supplier bill and coding' })
 await c.ok('/costs/bills/' + bill.id + '/post')
}

export async function recordRecoveryActuals({ c, order, criteria }) {
 await c.ok('/orders/' + order.id + '/receive', { lines: [{ line_id: 'recovery-lot', quantity: '2' }], reference: 'Synthetic installed recovery receipt', received_on: '2026-11-06' })
 await c.ok('/schedule-actuals', {
  task_id: criteria.tasks[0].task_id, actual_start: '2026-11-06T08:00:00Z', actual_finish: '2026-11-06T09:00:00Z',
  installed: { quantity: '2', unit: 'pack', cost_code: '06-100' }, evidence: 'Owner verified the installed packs on site',
 })
 await postRecoveryBill(c, {
  reference: 'Synthetic October framing bill', vendor: c.order.supplier, datedOn: '2026-10-23', period: '2026-10', amount: 50000,
  matches: c.receipts.map((receipt, index) => ({ order_id: c.order.id, receipt_id: receipt.id, cost_code: '06-100', amount_cents: index === 0 ? 30000 : 20000 })),
 })
 const received = (await c.read()).orders.find(row => row.id === order.id).receipts[0]
 await postRecoveryBill(c, {
  reference: 'Synthetic November recovery bill', vendor: order.supplier, datedOn: '2026-11-06', period: '2026-11', amount: 20000,
  matches: [{ order_id: order.id, receipt_id: received.id, cost_code: '06-100', amount_cents: 20000 }],
 })
}
