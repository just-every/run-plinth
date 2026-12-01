import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {chromium,expect} from '@playwright/test'
import {actualsFixture,refreshCodes} from '../plinth/actuals-refresh-support.mjs'
const base=process.env.PLINTH_URL,state=process.env.PLINTH_STATE,shots=process.env.PLINTH_SCREENSHOTS
assert.ok(base&&state&&shots,'Use the installed owner and native D1 journey')
await mkdir(shots,{recursive:true})
const browser=await chromium.launch({headless:true,executablePath:process.env.PLINTH_CHROMIUM_PATH,args:['--use-mock-keychain','--password-store=basic',...(process.env.PLINTH_CHROMIUM_PATH?['--no-sandbox']:[])]})
try{
 const context=await browser.newContext({storageState:state,viewport:{width:1440,height:1100}}),page=await context.newPage()
 const f={owner:'owner',json:async(path,options={})=>{
  const response=await context.request.fetch(base+path,{method:options.method??'GET',headers:{origin:base},...(options.body?{data:options.body}:{})})
  return {status:response.status(),value:await response.json()}
 }}
 const {c,list}=await actualsFixture(f),frozen=structuredClone((await c.read()).claims)
 const observed=async()=>{const r=await fetch(process.env.PLINTH_PROVIDER_EDGE_URL+'/observations');return r.json()},outbound=await observed()
 const open=async()=>{
  await page.goto(base+'/app?job='+c.job.id+'&tab=Billing')
  await page.getByRole('heading',{name:'Actuals refresh',exact:true}).waitFor()
  await page.getByText('Review sources and prepare preview',{exact:true}).click()
 }
 const save=async(reference,codes)=>{
  await page.getByLabel('Refresh as of',{exact:true}).fill('2026-11-09')
  await page.getByLabel('Fresh review reference',{exact:true}).fill(reference)
  for(const row of codes){
   for(const [key,label] of [['remaining_quantity','Remaining quantity'],['minutes_per_unit','Minutes per unit'],['labor_hour_cents','Labor hourly cents'],['unbought_cents','Unbought cents'],['risk_cents','Risk cents'],['reference','Assumption evidence']])await page.getByLabel(label+' '+row.cost_code,{exact:true}).fill(String(row[key]))
  }
  await page.getByLabel('Stored cents quote:framing',{exact:true}).fill('20000')
  await page.getByLabel('Stored evidence quote:framing',{exact:true}).fill('Human reviewed stored packs on exact native receipts')
  await page.getByLabel('Stored evidence quote:labor',{exact:true}).fill('No stored labor')
  await page.getByRole('group',{name:'Stored allocation · Framing materials',exact:true}).getByRole('checkbox',{name:'PO '+c.order.id,exact:true}).check()
  await page.getByRole('checkbox',{name:'I freshly reviewed these exact sources, assumptions and stored allocations.',exact:true}).check()
  await page.getByRole('button',{name:'Save private refresh preview',exact:true}).click()
  await expect(page.getByRole('article',{name:'Refresh result'}).getByRole('heading',{name:reference,exact:true})).toBeVisible()
 }
 await open();await save('Synthetic baseline refresh',refreshCodes())
 let latest=(await list()).previews.at(-1);assert.equal(latest.forecast.final_cents,177000)
 const result=page.getByRole('article',{name:'Refresh result'})
 await expect(result.getByRole('region',{name:'Prospective billing'})).toContainText('Approved completed work $300.00')
 await c.read();await c.ok('/orders/'+c.order.id+'/receive',{lines:[{line_id:'lumber',quantity:'2'}],reference:'synthetic-plinth-browser-new-receipt',received_on:'2026-11-08'})
 await open();await expect(result).toContainText('Sources changed');await save('Synthetic receipt refresh',refreshCodes())
 latest=(await list()).previews.at(-1);assert.equal(latest.codes[0].delta.received_cents,20000);assert.equal(latest.codes[0].delta.actual_cents,0)
 await c.read();const bill=(await c.ok('/costs/bills',c.bill())).record
 await c.ok('/costs/bills/'+bill.id+'/review',{reason:'Human reviews exact original and source codes'});await c.ok('/costs/bills/'+bill.id+'/post')
 await open();await save('Synthetic posted bill refresh',refreshCodes(60000))
 latest=(await list()).previews.at(-1);assert.equal(latest.forecast.final_cents,180000);assert.equal(latest.codes[0].open_commitment_cents,60000)
 await result.getByText('Saved review inputs',{exact:true}).click()
 await expect(result).toContainText('reviewed open commitment $600.00')
 await expect(result).toContainText('remaining quantity 50, minutes per unit 24')
 await result.getByText('Saved review inputs',{exact:true}).click()
 await expect(result.getByRole('region',{name:'Refresh code 06-100'})).toContainText('$330.00')
 await expect(result.getByRole('region',{name:'Refresh code 06-100'})).toContainText('$1,270.00')
 await expect(result.getByRole('region',{name:'Prospective billing'})).toContainText('Current net $190.00')
 await c.read()
 const correctedSource={...c.bill('synthetic-plinth-browser-correction'),kind:'credit',credit_of:bill.id,lines:[{...c.bill().lines[0],subtotal_cents:10000,matches:[{order_id:c.order.id,receipt_id:c.receipts[0].id,cost_code:'06-100',amount_cents:10000}]}]}
 const correction=(await c.ok('/costs/bills',correctedSource)).record
 await c.ok('/costs/bills/'+correction.id+'/review',{reason:'Human reviews the exact supplier correction original'})
 await c.ok('/costs/bills/'+correction.id+'/post')
 await open();await expect(result).toContainText('Sources changed');await save('Synthetic corrected bill refresh',refreshCodes(70000))
 latest=(await list()).previews.at(-1)
 assert.equal(latest.forecast.final_cents,179000);assert.equal(latest.forecast.margin_cents,121000)
 assert.equal(latest.codes[0].delta.actual_cents,-11000);assert.equal(latest.codes[0].delta.open_commitment_cents,10000)
 await expect(result.getByRole('region',{name:'Refresh code 06-100'})).toContainText('$220.00')
 await expect(result.getByRole('region',{name:'Refresh code 06-100'})).toContainText('$700.00')
 await expect(result.getByRole('region',{name:'Refresh code 06-100'})).toContainText('$1,370.00')
 await c.read();const dailyLog=(await c.ok('/diary',{note:'Synthetic unapproved note claims more completed work'})).record
 await open()
 const source=(await list()).source_digest
 assert.equal(source,latest.source_digest,'Unapproved daily notes supply no new earned progress')
 assert.deepEqual((await c.read()).claims,frozen)
 assert.deepEqual(await observed(),outbound,'Native review and UI cause zero external provider calls')
 // The money assertions run once. Both viewport captures show the same owner result.
 await page.getByText('Review sources and prepare preview',{exact:true}).click()
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1100})
  await page.getByRole('heading',{name:'Actuals refresh',exact:true}).scrollIntoViewIfNeeded()
  await page.screenshot({path:shots+'/AUTO-003-sources-'+width+'.png',fullPage:true,animations:'disabled'})
  await result.scrollIntoViewIfNeeded()
  await page.screenshot({path:shots+'/AUTO-003-result-'+width+'.png',animations:'disabled'})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  for(const control of await page.locator('button.icon-button:visible').all()){
   assert.ok((await control.getAttribute('data-tip'))?.split(' ').length>=2)
   await control.hover();await page.waitForTimeout(350);await expect.poll(()=>control.evaluate(el=>getComputedStyle(el,'::after').visibility)).toBe('visible')
   await control.focus();await expect.poll(()=>control.evaluate(el=>getComputedStyle(el,'::after').visibility)).toBe('visible');await control.blur()
  }
 }
 const {schedule_actuals:[actual],sov:[revision],claims:[issued]}=await c.read()
 const field=page.getByRole('region',{name:'Field progress for billing'})
 const sourceChoice=field.getByLabel('Installed quantity source')
 await expect(sourceChoice.locator('option')).toHaveText(['Existing human-recorded completed work · 5 pack'])
 await expect(field.getByRole('button',{name:'Prepare field progress draft'})).toHaveCount(0)
 const reviewInput={line_id:'quote:framing',sov_revision_id:revision.id,total_quantity:'15'}
 const ineligible=await c.act('/sov/'+dailyLog.id+'/approve',reviewInput)
 assert.equal(ineligible.status,409);assert.equal(ineligible.value.error,'field_progress_source')
 const digest=createHash('sha256').update(JSON.stringify(actual)).digest('hex')
 await field.getByLabel('Schedule of values line').selectOption('quote:framing')
 await sourceChoice.selectOption(actual.id)
 await field.getByLabel('Full line quantity (pack)').fill('15')
 await field.getByRole('button',{name:'Approve installed quantity'}).click()
 await expect(field).toContainText('Field source revision '+digest)
 assert.equal((await c.read()).claims.length,1,'Reviewing a quantity creates no pay app')
 await field.getByLabel('Field progress pay app description').fill('Synthetic field progress draw')
 await field.getByRole('button',{name:'Prepare field progress draft'}).click()
 const draft=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Synthetic field progress draw',exact:true})})
 await expect(draft).toContainText('Current net payable$420.00')
 await expect(draft).toContainText('Field source revision '+digest)
 const claim=(await c.read()).claims.at(-1)
 assert.equal(claim.status,'draft');assert.equal(claim.sov.current_cents,46667)
 assert.equal(claim.sov.retainage.current_withheld_cents,4667);assert.equal(claim.sov.retainage.current_net_cents,42000)
 assert.equal(claim.sov.sov_revision.id,revision.id)
 assert.equal(claim.sov.lines[0].field_progress.source_revision,digest)
 assert.deepEqual(claim.sov.lines[0].field_progress.source,actual)
 assert.equal(claim.sov.lines[0].evidence,actual.evidence)
 const repeated=await c.act('/sov/'+actual.id+'/approve',{...reviewInput,total_quantity:'15.0'})
 assert.equal(repeated.status,409);assert.equal(repeated.value.error,'field_progress_reviewed')
 const fieldSources=await list()
 assert.ok(fieldSources.sources.some(s=>s.kind==='field progress'&&s.review_state==='human approved'&&s.facts.source_revision===digest))
 await open()
 await save('Synthetic reviewed field refresh',refreshCodes(70000))
 const refreshed=(await list()).previews.at(-1).sov
 assert.equal(refreshed.completed_cents,76667);assert.equal(refreshed.retainage.current_net_cents,61000)
 await c.read()
 const correctionActual=(await c.ok('/schedule-actuals',{task_id:actual.task_id,actual_start:actual.actual_start,actual_finish:actual.actual_finish,installed:{...actual.installed,quantity:'6'},evidence:'Corrected field measurement'})).record.actual
 const stale=await c.act('/claims/'+claim.id+'/approve')
 assert.equal(stale.status,409);assert.equal(stale.value.error,'field_progress_stale')
 assert.deepEqual((await c.read()).claims,[issued,claim])
 await open();await expect(field).toContainText('Framing materials needs a fresh field review.')
 const stocked=(await c.ok('/claims',{description:'Synthetic draw with stored materials',lines:[
  {line_id:'quote:framing',completed_cents:20000,stored_cents:5000,evidence:'Reviewed stored packs',order_ids:[c.order.id]},
  {line_id:'quote:labor',completed_cents:10000,stored_cents:0,evidence:'Previously approved labor'},
 ]})).record
 await c.ok('/claims/'+stocked.id+'/approve')
 await open()
 await sourceChoice.selectOption(correctionActual.id)
 await field.getByLabel('Full line quantity (pack)').fill('15')
 await field.getByRole('button',{name:'Approve installed quantity'}).click()
 const stillStored=field.getByLabel('Still stored in USD: Framing materials')
 await expect(stillStored).toBeVisible()
 await c.read()
 const missingStored=await c.act('/claims',{description:'Synthetic incomplete draft',field_progress:true})
 assert.equal(missingStored.status,409);assert.equal(missingStored.value.error,'field_progress_stored')
 await stillStored.fill('0.00')
 await field.getByLabel('Field progress pay app description').fill('Synthetic corrected field draw')
 await field.getByRole('button',{name:'Prepare field progress draft'}).click()
 const correctedDraft=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Synthetic corrected field draw',exact:true})})
 await expect(correctedDraft).toContainText('Current net payable$492.50')
 const correctedClaim=(await c.read()).claims.at(-1)
 assert.equal(correctedClaim.sov.stored_cents,0);assert.equal(correctedClaim.sov.current_cents,55000)
 assert.equal(correctedClaim.sov.retainage.current_withheld_cents,5750)
 assert.equal(correctedClaim.sov.lines[0].field_progress.source.id,correctionActual.id)
 const approved=(await c.ok('/claims/'+correctedClaim.id+'/approve')).record
 assert.equal(approved.status,'approved');assert.deepEqual(approved.sov,correctedClaim.sov)
 assert.deepEqual(await observed(),outbound,'Field review and drafting make zero provider calls')
 await context.close()
 console.log('AUTO-003 PASS: native actuals refresh, reviewed measurement and exact draft retainage, daily log ineligibility, stale source refusal and frozen issued billing')
}finally{await browser.close()}
