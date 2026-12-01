import { cents, find, need, object, recordApproval, stamp, sum, text, type Actor, type Input, type Job } from './model'
import { costLedger, actualEntries, supplierCostHolds, billingSources, procurement } from './cost-ledger'
import { allocate, costs, period } from './cost-model'
import { localDate } from './remittances'
import { invoiceBalance } from './invoices'
export interface CostCashDate { id:string;kind:'bill'|'invoice'|'source'|'order'|'retention'|'forecast';source_id:string;expected_on:string;reference:string;by:import('./model').Stamp }
export interface CostPeriod { id:string;period:string;closed_by:import('./model').Stamp;accountant_name:string;approval_reference:string;label:string;snapshot:unknown }
export function requireOpenCostPeriod(job:Job,value:string){need(!(costs(job).periods??[]).some(p=>p.period===value),'Accounting period is closed; record the explicit adjustment in an open period',409,'cost_period_closed')}
const netBill=(job:Job,id:string)=>{const bill=find(costs(job).bills,id);return sum([bill.amount_cents,-sum(costs(job).bills.filter(b=>b.status==='posted'&&b.credit_of===id).map(b=>b.amount_cents))])}
/** Projections are expected cash only; no bill payment or bank balance is invented. */
export function cashReport(job:Job,input:Input){
 const start=period(input.start_period),months=input.months===undefined?3:Number(input.months);need(typeof months==='number'&&Number.isInteger(months)&&months>=1&&months<=24,'Cash horizon is one to 24 months');const opening=cents(typeof input.opening_cash_cents==='string'?Number(input.opening_cash_cents):input.opening_cash_cents,'opening_cash_cents',true),state=costs(job),ledger=costLedger(job)
 const planned=(kind:CostCashDate['kind'],id:string,date:string)=>[...(state.cash_dates??[])].reverse().find(r=>r.kind===kind&&r.source_id===id)?.expected_on??date
 const events:{id:string;kind:string;expected_on:string;in_cents:number;out_cents:number;reference:string}[]=[]
 for(const row of state.opening?.rows??[]){
  const payable=sum([row.actual_cents,-row.paid_cents,-row.retainage_cents]),receivable=sum([row.completed_cents,row.stored_cents,-row.collected_cents,-row.client_retainage_cents])
  if(payable)events.push({id:state.opening!.id+':supplier:'+row.native_line_id,kind:'opening_supplier',expected_on:'unphased',in_cents:0,out_cents:payable,reference:'Supplied opening payable; no due date or payment instruction was supplied'})
  if(receivable)events.push({id:state.opening!.id+':client:'+row.native_line_id,kind:'opening_client',expected_on:'unphased',in_cents:receivable,out_cents:0,reference:'Supplied opening receivable; no due date or collection instruction was supplied'})
 }
 const bills=state.bills.filter(b=>b.status==='posted'&&b.kind==='bill'),holdByBill=new Map<string,number>(),holds=supplierCostHolds(job)
 for(const drawId of new Set(holds.map(h=>h.draw_id))){const total=sum(holds.filter(h=>h.draw_id===drawId).map(h=>h.amount_cents)),weight=(id:string)=>sum(state.bills.filter(b=>b.id===id||b.credit_of===id&&b.status==='posted').flatMap(b=>b.lines.flatMap(l=>l.matches.filter(m=>m.draw_id===drawId).map(m=>(b.kind==='credit'?-1:1)*m.amount_cents)))),shares=allocate(total,bills.map(b=>weight(b.id)));bills.forEach((b,i)=>holdByBill.set(b.id,sum([holdByBill.get(b.id)??0,shares[i]!])));events.push({id:drawId,kind:'supplier_retainage',expected_on:planned('retention',drawId,'unphased'),in_cents:0,out_cents:total,reference:'Expected supplier retainage; release remains separately approved'})}
 for(const order of job.orders.filter(o=>o.status==='issued')){const consumed=sum(state.entries.flatMap(e=>e.matches.filter(m=>m.order_id===order.id).map(m=>m.amount_cents))),open=Math.max(0,order.amount_cents-consumed);if(open)events.push({id:order.id,kind:'expected_delivery',expected_on:planned('order',order.id,order.promised_on??'unphased'),in_cents:0,out_cents:open,reference:order.description})}
 const settledByBill=new Map<string,number>()
 for(const {instruction,settlement} of state.supplier_payments??[])if(settlement)for(const allocation of instruction.allocations)
  settledByBill.set(allocation.bill_id,sum([settledByBill.get(allocation.bill_id)??0,allocation.amount_cents]))
 const legacyPaidDrawIds=new Set((job.subcontracts??[]).flatMap(s=>(s.draws??[]).filter(d=>d.payment).map(d=>d.id)))
 for(const bill of bills){
  const legacyPaid=sum(state.bills.filter(source=>source.id===bill.id||source.credit_of===bill.id&&source.status==='posted')
   .flatMap(source=>source.lines.flatMap(line=>line.matches
    .filter(m=>m.draw_id&&legacyPaidDrawIds.has(m.draw_id))
    .map(m=>(source.kind==='credit'?-1:1)*m.amount_cents))))
  const out_cents=sum([netBill(job,bill.id),-(holdByBill.get(bill.id)??0),-(settledByBill.get(bill.id)??0),-legacyPaid])
  events.push({id:bill.id,kind:'supplier_bill',expected_on:planned('bill',bill.id,bill.due_on),in_cents:0,out_cents,reference:bill.reference})
 }
 // Retainage is a separate expected liability; owner date review is needed before treating it as released cash.
 for(const i of (job.invoices??[]).filter(i=>i.issued)){const b=invoiceBalance(job,i);events.push({id:i.id,kind:i.kind==='deposit'?'customer_deposit':'customer_draw',expected_on:planned('invoice',i.id,i.due_on),in_cents:b.due_cents,out_cents:0,reference:i.number!});if(b.withheld_cents>b.released_retainage_cents)events.push({id:i.id+':retainage',kind:'customer_retainage_unphased',expected_on:planned('retention',i.id,'unphased'),in_cents:b.withheld_cents-b.released_retainage_cents,out_cents:0,reference:i.number!})}
 for(const s of state.sources.filter(s=>s.approved_by&&(s.kind==='expense'&&!s.reimbursed||s.kind==='payroll'||s.kind==='time'&&!s.payroll_replaced_cents)))events.push({id:s.id,kind:s.kind,expected_on:planned('source',s.id,s.dated_on),in_cents:0,out_cents:s.amount_cents,reference:s.reference})
 const forecastSources=state.forecasts.at(-1)
 if(forecastSources){const assumptions=object(forecastSources.assumptions),codes=assumptions.codes;if(Array.isArray(codes))for(const raw of codes){const a=object(raw),amount=sum([Number(a.labor_cents??0),Number(a.unbought_cents??0),Number(a.risk_cents??0)]),source=forecastSources.id+':'+String(a.cost_code);if(amount)events.push({id:source,kind:'forecast_unbought_labor_material_risk',expected_on:planned('forecast',source,'unphased'),in_cents:0,out_cents:amount,reference:String(a.reference)})}}
 const rows:{period:string;opening_cents:number;in_cents:number;out_cents:number;closing_cents:number;sources:typeof events}[]=[];let balance=opening
 for(let n=0;n<months;n++){const d=new Date(start+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);const key=d.toISOString().slice(0,7),items=events.filter(e=>e.expected_on.startsWith(key)),inflow=sum(items.map(e=>e.in_cents)),outflow=sum(items.map(e=>e.out_cents)),before=balance;balance=sum([balance,inflow,-outflow]);rows.push({period:key,opening_cents:before,in_cents:inflow,out_cents:outflow,closing_cents:balance,sources:items})}
 const actual=ledger.totals.posted_actual_cents as number,billed=ledger.totals.client_billed_cents as number,revenue=job.budgets?.at(-1)?.contract_cents??0,forecast=state.forecasts.at(-1),known=ledger.rows.every(r=>r.approved_budget_cents!==null),final=forecast?.final_cents??(known?sum(ledger.rows.map(r=>sum([r.posted_actual_cents,r.open_commitment_cents,r.uncommitted_forecast_cents??0]))):null)
 const earned=final!==null&&final>0?Number((BigInt(Math.max(0,Math.min(actual,final)))*BigInt(revenue)*2n+BigInt(final))/(2n*BigInt(final))):null
 return {format:'plinth-cost-cash-v1',job_id:job.id,currency:'USD',source_version:job.version,label:'Expected cash from recorded unpaid liabilities and invoice balances, not a bank statement or funds movement. Review dates and payment handoff in PAY-003.',rows,trough_cents:Math.min(opening,...rows.map(r=>r.closing_cents)),events,outside_horizon:events.filter(e=>!rows.some(r=>e.expected_on.startsWith(r.period))),wip:{basis:forecast?'Latest retained forecast cost; its job-version freshness is shown separately':'Known approved cost budget residual; unknown cost remains unavailable',forecast_stale:forecast?forecast.source_version!==job.version:null,actual_cents:actual,forecast_final_cents:final,contract_cents:revenue,earned_cents:earned,billed_cents:billed,under_billed_cents:earned===null?null:Math.max(0,earned-billed),over_billed_cents:earned===null?null:Math.max(0,billed-earned)},supplier_retained_cents:ledger.totals.supplier_retained_cents,coverage:forecast?'Latest forecast assumptions retained; undated cash remains explicitly outside the horizon':'Remaining labor/material forecast not supplied; dated source cash is incomplete',unphased_retention_label:'Unreleased retainage is separate and unphased until a person records an expected date; a projection never releases retainage or promises available cash'}
}
export function periodAction(job:Job,actor:Actor,input:Input,category:string){
 const state=costs(job)
 if(category==='cash-dates'){
  need(input.kind==='bill'||input.kind==='invoice'||input.kind==='source'||input.kind==='order'||input.kind==='retention'||input.kind==='forecast','Choose bill, invoice, source, order, retention or forecast');const kind=input.kind,source_id=text(input.source_id,'source_id',200)
  if(kind==='bill')need(find(state.bills,source_id).status==='posted','Post the bill first',409,'cost_source');else if(kind==='invoice')need(find(job.invoices??[],source_id).issued,'Issue the invoice first',409,'cost_source');else if(kind==='order')need(find(job.orders,source_id).status==='issued','Issue the order first',409,'cost_source');else if(kind==='forecast')need(state.forecasts.some(f=>f.codes.some(c=>f.id+':'+c.cost_code===source_id)),'Choose an existing forecast code source',409,'cost_source');else if(kind==='retention')need((job.subcontracts??[]).some(s=>s.draws?.some(d=>d.id===source_id))||(job.invoices??[]).some(i=>i.id===source_id&&i.issued),'Choose a supplier draw or issued client invoice',409,'cost_source');else need(find(state.sources,source_id).approved_by,'Approve the cash source first',409,'cost_source')
  const row:CostCashDate={id:crypto.randomUUID(),kind,source_id,expected_on:localDate(input.expected_on,'expected_on'),reference:text(input.reference,'Reviewed date evidence',2000),by:stamp(actor)};(state.cash_dates??=[]).push(row);recordApproval(job,actor,'cost.cash.date',{id:row.id,prepared_by:row.by},row);return row
 }
 need(category==='periods','Unknown period action',404,'not_found');need(actor.role==='owner','Only the owner records this period-close fact until native accountant authority is available',403,'forbidden');const key=period(input.period);requireOpenCostPeriod(job,key);need(input.accountant_approved===true,'Explicitly confirm the owner-recorded close and its exact accountant evidence')
 const snapshot=periodSnapshot(job,key,input)
 const row:CostPeriod={id:crypto.randomUUID(),period:key,closed_by:stamp(actor),accountant_name:text(input.accountant_name,'Accountant name',200),approval_reference:text(input.approval_reference,'Exact accountant evidence reference',2000),label:'Period close recorded by owner; named accountant and exact evidence supplied by owner, with no accountant authentication or certification',snapshot}
 ;(state.periods??=[]).push(row);recordApproval(job,actor,'cost.period.close',{id:row.id,prepared_by:row.closed_by},row);return row
}

/** Late native financial/callback sources retain their date but name an explicit open posting period. */
export function enforceCostPeriods(before:Job,next:Job,actor:Actor,input:Input){
 const closed=costs(before).periods??[];if(!closed.length)return
 const changes:{id:string;period:string|null;kind:'callback'|'financial'}[]=[]
 const oldActual=new Set(actualEntries(before).map(e=>e.id));for(const e of actualEntries(next))if(!oldActual.has(e.id))changes.push({id:e.id,period:e.period,kind:e.source_kind==='warranty'?'callback':'financial'})
 const oldFinance=new Set(billingSources(before).map(e=>e.id));for(const e of billingSources(next))if(!oldFinance.has(e.id))changes.push({id:e.id,period:e.period,kind:'financial'})
 const oldReceipts=new Set(procurement(before).map(e=>e.receipt_id??e.order_id));for(const e of procurement(next))if(!oldReceipts.has(e.receipt_id??e.order_id))changes.push({id:e.receipt_id??e.order_id,period:e.period,kind:'financial'})
 for(const e of new Map(changes.filter(e=>closed.some(c=>c.period===e.period)).map(e=>[e.kind+':'+e.id,e])).values()){need(input.posting_period!==undefined,'Accounting period is closed; choose an open posting_period and adjustment_reference',409,'cost_period_closed');const posting=period(input.posting_period);requireOpenCostPeriod(next,posting);if(e.kind==='callback')(costs(next).callback_periods??={})[e.id]=posting;else (costs(next).finance_periods??={})[e.id]=posting;recordApproval(next,actor,'cost.period.adjustment',{id:e.id,prepared_by:stamp(actor)},{source_id:e.id,source_period:e.period,posting_period:posting,reason:text(input.adjustment_reference,'Late adjustment evidence',2000)})}
}

/** Shared exact as-of snapshot for a signed-in accountant review and the owner's close. */
export function periodSnapshot(job:Job,key:string,input:Input){const state=costs(job);return {ledger:costLedger(job),period_entries:actualEntries(job).filter(e=>e.period===key),cash:cashReport(job,{start_period:key,months:input.months??3,opening_cash_cents:input.opening_cash_cents}),forecasts:structuredClone(state.forecasts),reconciliations:structuredClone(state.reconciliations)}}
