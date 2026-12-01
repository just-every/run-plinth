import { ledgerSnapshot } from './cost-ledger'
import { prepareSovApplication, prepareFieldApplication, assertSovCurrent } from './sov'
import { requireJobManager } from './auth'
import { lienPacket } from './lien-waiver-model'
import { active, cents, currencyOf, find, need, recordApproval, stamp, sum, text, type Actor, type Claim, type Input, type Job, type Reconciliation } from './model'
export function reconcile(job:Job,cumulative:number):Reconciliation {
 const quote=job.quotes.find(q=>q.status==='accepted');need(quote,'Accept a quote before preparing a pay app',409,'quote_required')
 const variations=job.variations.filter(v=>v.status==='approved').map(v=>({id:v.id,amount_cents:v.amount_cents})),orders=job.orders.filter(o=>o.status!=='draft').map(o=>({id:o.id,amount_cents:o.amount_cents,received_cents:sum([...o.receipts.map(r=>r.amount_cents),...(o.returns??[]).map(r=>-r.amount_cents)])}))
 const base=quote.total_cents,variation=sum(variations.map(v=>v.amount_cents)),contract=sum([base,variation]),previous=Math.max(0,...job.claims.filter(c=>c.status!=='draft').map(c=>c.cumulative_cents)),committed=sum(orders.map(o=>o.amount_cents)),received=sum(orders.map(o=>o.received_cents))
 need(cumulative>previous&&cumulative<=contract,'Billed to date must exceed earlier approved pay apps and stay within the approved contract',409,'claim_balance')
 const budget=job.budgets?.at(-1);need(!budget||budget.contract_cents===contract,'Budget and approved contract do not reconcile',409,'budget_balance');return {cost_ledger:ledgerSnapshot(job),...(budget?{budget_revision:budget.revision}:{}),currency:currencyOf(job),base_cents:base,variation_cents:variation,contract_cents:contract,previous_cents:previous,cumulative_cents:cumulative,current_cents:cumulative-previous,remaining_cents:contract-cumulative,commitments_cents:committed,received_cents:received,outstanding_cents:committed-received,accepted_quote_id:quote.id,variations,orders}
}
/** Gauge packet approval: approval is pinned to exact approved source economics. */
export function prepareClaim(job:Job,actor:Actor,input:Input){
 requireJobManager(actor,true);active(job)
 const fromField=input.field_progress===true
 need(!fromField||input.lines===undefined,'Field progress drafts use the approved measurements')
 const sov=fromField?prepareFieldApplication(job,actor,input):input.lines===undefined?undefined:prepareSovApplication(job,actor,input)
 need(!job.sov?.length||sov,'Use the schedule-of-values lines for this job',409,'sov_required')
 const cumulative=sov?.total_cents??cents(input.cumulative_cents,'cumulative_cents')
 need(!sov||input.cumulative_cents===undefined||input.cumulative_cents===cumulative,'Cumulative total must equal the SOV lines')
 const row:Claim={id:crypto.randomUUID(),description:text(input.description,'description',2000),cumulative_cents:cumulative,status:'draft',prepared_by:stamp(actor),reconciliation:reconcile(job,cumulative),...(sov?{sov}:{})}
 job.claims.push(row);return row
}
export function approveClaim(job:Job,actor:Actor,id:string){requireJobManager(actor);const row=find(job.claims,id);need(row.status==='draft','Pay app already approved',409,'immutable');if(row.sov)assertSovCurrent(job,row.sov);const current=reconcile(job,row.cumulative_cents);need(JSON.stringify(current)===JSON.stringify(row.reconciliation),'The contract, earlier pay apps or PO receipts changed. Prepare a fresh pay app before approval.',409,'claim_stale');recordApproval(job,actor,'claim',row,{description:row.description,reconciliation:row.reconciliation,...(row.sov?{sov:row.sov}:{})});row.status='approved';row.approved_by=stamp(actor);return row}
/** Approved cumulative positions prevent double billing, including concurrent export attempts. */
/** SUB-004: the exported draw packet carries every unresolved downstream lien waiver as of the company-zone date. */
export function exportClaim(job:Job,actor:Actor,id:string,on:string){requireJobManager(actor);const row=find(job.claims,id);need(row.status==='approved','Approve a pay app before exporting; each pay app exports once',409,'claim_exported');need(!job.claims.some(c=>c.status==='approved'&&c.reconciliation.previous_cents<row.reconciliation.previous_cents),'Export earlier approved pay apps first',409,'claim_order');row.status='exported';row.exported_by=stamp(actor);row.export={format:'plinth-progress-claim-v1',purpose:'Progress billing (pay app) preparation for external books, in USD. Not an invoice.',job_id:job.id,job_name:job.name,claim_id:row.id,description:row.description,reconciliation:structuredClone(row.reconciliation),approved_by:row.approved_by!,lien_waivers:lienPacket(job.subcontracts??[],on),...(row.sov?{sov:structuredClone(row.sov)}:{})};return row}
