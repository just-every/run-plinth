import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium,expect} from '@playwright/test'
const base=process.env.PLINTH_URL,shots=process.env.PLINTH_SCREENSHOTS
const personas=[
 {state:process.env.PLINTH_STATE,open:process.env.PLINTH_OWNER_OPEN},
 {state:process.env.PLINTH_CLIENT_STATE,open:process.env.PLINTH_CLIENT_OPEN},
 {state:process.env.PLINTH_ADMIN_STATE,open:process.env.PLINTH_ADMIN_OPEN},
]
assert.ok(base&&shots&&personas.every(person=>person.state||person.open));await mkdir(shots,{recursive:true})
const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic']})
try{
 const signIn=async({state,open})=>{
  const context=await browser.newContext({storageState:state}),page=await context.newPage()
  await page.goto(open??base+'/app');await page.waitForURL(u=>!u.pathname.startsWith('/auth/')&&!u.pathname.startsWith('/__dev/'))
  return {context,page}
 }
 const {context:owner,page}=await signIn(personas[0]),{context:trade,page:tp}=await signIn(personas[1])
 const capture=async(p,name)=>{for(const width of [1440,390]){await p.setViewportSize({width,height:1000});await p.waitForTimeout(100);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' fits '+width);await p.screenshot({path:`${shots}/SCH-003-${name}-${width}.png`,fullPage:true,animations:'disabled'})}}
 const post=async(path,body)=>{const r=await owner.request.post(base+'/api/plinth'+path,{headers:{origin:base},data:body});assert.ok(r.ok(),path+' '+await r.text());return r.json()}
 const create=async name=>{let {job}=await post('/jobs',{name,client_email:'capacity-client@example.com',address:'22 Sample Avenue'});job=(await post(`/jobs/${job.id}/quotes`,{expected_version:job.version,lines:[{description:'Agreed remodel',quantity:1,unit_cents:1000000}]})).job;return (await post(`/jobs/${job.id}/quotes/${job.quotes[0].id}/accept`,{expected_version:job.version,method:'email',evidence:'Recorded acceptance',schedule_choice:{kind:'none',reason:'Dates to be reviewed'}})).job}
 let north=await create('North site capacity '+Date.now()),south=await create('South site capacity '+Date.now())
 await page.goto(base+`/app?job=${north.id}&tab=Schedule`);const panel=page.getByRole('heading',{name:'Capacity and trade confirmations',exact:true}).locator('..');await panel.locator('summary').filter({hasText:/^Crew and equipment calendars$/}).click()
 let form=panel.locator('form').filter({has:page.getByRole('button',{name:'Create resource',exact:true})});const crewName='Finish crew '+Date.now();await form.getByLabel('Resource name',{exact:true}).fill(crewName);await form.getByLabel('Capacity units',{exact:true}).fill('1');await form.getByLabel('Calendar revision reason',{exact:true}).fill('Staff roster, one crew');await form.getByRole('button',{name:'Create resource',exact:true}).click();await expect(panel.getByRole('heading',{name:crewName+' · crew · capacity 1',exact:true})).toBeVisible()
 const inbox=tp.locator('section.card').filter({hasText:south.name})
 const resource=(await (await owner.request.get(base+'/api/plinth/resources')).json()).resources.find(r=>r.name===crewName)
 const book=async(job,start,end,description)=>post(`/jobs/${job.id}/schedules`,{expected_version:job.version,trade:crewName,description,start,end,travel_minutes:60,resources:[{resource_id:resource.id,units:1}]})
 north=(await book(north,'2026-11-06T08:00:00Z','2026-11-06T10:00:00Z','Frame north kitchen')).job
 let result=await book(south,'2026-11-06T11:00:00Z','2026-11-06T12:00:00Z','Install south cabinets');south=result.job;const task=result.record.id
 const vendor=(await post('/vendors',{kind:'subcontractor',name:crewName+' company',trades:[crewName],contacts:[{id:'crew-contact',name:'Assigned crew contact',email:'client@dev.localhost'}]})).vendor
 await post(`/vendors/${vendor.id}/qualifications`,{expected_version:vendor.version,trade:crewName,status:'qualified',evidence:'Reviewed local crew qualification'})
 result=await post(`/jobs/${south.id}/subcontracts`,{expected_version:south.version,vendor_id:vendor.id,trade:crewName,scope:'Assigned south cabinet work',contact_ids:['crew-contact'],awarded_on:'2026-10-21'});south=result.job;const scopeId=result.record.id;south=(await post(`/jobs/${south.id}/subcontracts/${scopeId}/release`,{expected_version:south.version})).job
 await page.goto(base+`/app?job=${south.id}&tab=Schedule`);await panel.locator('summary').filter({hasText:/^Crew and equipment calendars$/}).click();await expect(panel.getByText('Allocated: '+north.name,{exact:false})).toBeVisible();await capture(page,'cross-job-capacity')
 const resourceCard=panel.locator('article').filter({has:page.getByRole('heading',{name:crewName+' · crew · capacity 1',exact:true})});form=resourceCard.locator('form');await form.getByLabel('Window starts (your local time)',{exact:true}).fill('2026-11-06T12:00');await form.getByLabel('Window ends (your local time)',{exact:true}).fill('2026-11-06T13:00');await form.getByLabel('Calendar reason',{exact:true}).fill('Lunch and planned leave');await form.getByRole('button',{name:'Add calendar window',exact:true}).click();await expect(resourceCard.getByText('Lunch and planned leave',{exact:false})).toBeVisible();await capture(page,'absence-calendar')
 const invite=async()=>{const f=panel.locator('form').filter({has:page.getByRole('button',{name:'Request explicit trade confirmation',exact:true})});await f.getByLabel('Released trade scope',{exact:true}).selectOption(scopeId);await f.getByLabel('Invited contact email',{exact:true}).fill('client@dev.localhost');await f.getByRole('button',{name:'Request explicit trade confirmation',exact:true}).click();await expect(panel.getByText('Requested from client@dev.localhost',{exact:false}).last()).toBeVisible()}
 await invite();await tp.goto(base+'/app');await tp.locator('button.signout').waitFor({state:'attached'});if(await tp.getByRole('button',{name:'Open menu',exact:true}).isVisible())await tp.getByRole('button',{name:'Open menu',exact:true}).click();await tp.getByRole('button',{name:'Trade inbox',exact:true}).click();await expect(inbox.getByRole('heading',{name:'Install south cabinets',exact:true})).toBeVisible();await expect(inbox.getByText('Travel buffer 60 elapsed minutes',{exact:false})).toBeVisible();await capture(tp,'trade-invitation')
 form=inbox.locator('form').filter({has:tp.getByRole('button',{name:'Propose alternative dates',exact:true})});await form.getByLabel('Alternative starts (your local time)',{exact:true}).fill('2026-11-06T13:00');await form.getByLabel('Alternative ends (your local time)',{exact:true}).fill('2026-11-06T14:00');await form.getByLabel('Alternative reason',{exact:true}).fill('Available after lunch and leave');await form.getByRole('button',{name:'Propose alternative dates',exact:true}).click();await expect(inbox.getByText('Alternative proposed, not booked',{exact:false})).toBeVisible();await capture(tp,'alternative-risk')
 south=(await (await owner.request.get(base+`/api/plinth/jobs/${south.id}`)).json()).job;assert.equal(south.schedules[0].start,'2026-11-06T11:00:00.000Z')
 const refusal=await owner.request.post(base+`/api/plinth/jobs/${south.id}/schedules/${task}/move`,{headers:{origin:base},data:{expected_version:south.version,start:'2026-11-06T12:00:00Z',end:'2026-11-06T13:00:00Z'}});assert.equal(refusal.status(),409)
 south=(await post(`/jobs/${south.id}/schedules/${task}/move`,{expected_version:south.version,start:'2026-11-06T13:00:00Z',end:'2026-11-06T14:00:00Z'})).job;await page.reload();await invite();await tp.reload();await tp.locator('button.signout').waitFor({state:'attached'});if(await tp.getByRole('button',{name:'Open menu',exact:true}).isVisible())await tp.getByRole('button',{name:'Open menu',exact:true}).click();await tp.getByRole('button',{name:'Trade inbox',exact:true}).click()
 await expect(panel.getByText('Requested from client@dev.localhost',{exact:false})).toHaveCount(2)
 const changed=inbox.filter({has:tp.getByRole('heading',{name:'Schedule moved · Install south cabinets',exact:true})})
 await expect(changed.getByText('Previous dates',{exact:true})).toBeVisible();await expect(changed.getByText('New dates',{exact:true})).toBeVisible()
 await expect(panel.getByText('client@dev.localhost · Awaiting acknowledgment',{exact:true})).toBeVisible()
 await capture(tp,'schedule-change-notice');await capture(page,'schedule-acknowledgment-pending')
 await changed.getByRole('checkbox',{name:'I have reviewed this schedule change.'}).check()
 await changed.getByRole('button',{name:'Acknowledge schedule change'}).click()
 await expect(changed.getByText(/^Acknowledged /)).toBeVisible();await page.reload();await expect(panel.getByText(/^client@dev.localhost · Acknowledged /)).toBeVisible();await capture(page,'schedule-acknowledgment-recorded')
 form=inbox.locator('form').filter({has:tp.getByRole('button',{name:'Confirm these exact dates',exact:true})});await form.getByLabel('Confirmation statement',{exact:true}).fill('I confirm the revised feasible slot');await form.getByRole('checkbox').check();await form.getByRole('button',{name:'Confirm these exact dates',exact:true}).click();await expect(inbox.getByText('Exact dates explicitly confirmed',{exact:true})).toBeVisible();await capture(tp,'explicit-confirmation');await page.reload();await expect(panel.getByText('Explicitly confirmed',{exact:true})).toBeVisible();await capture(page,'office-confirmed')
 const {context:pm,page:pp}=await signIn(personas[2])
 const team=(await (await owner.request.get(base+'/api/plinth/team')).json()).team.find(p=>p.email==='admin@dev.localhost');assert.ok(team)
 const grant=await owner.request.put(base+'/api/plinth/team/'+team.id,{headers:{origin:base},data:{expected_version:team.version??0,role:'project_manager',job_ids:[south.id],po_limit_cents:0}});assert.ok(grant.ok(),await grant.text())
 await pp.goto(base+`/app?job=${south.id}&tab=Schedule`);const pmPanel=pp.getByRole('heading',{name:'Capacity and trade confirmations',exact:true}).locator('..')
 await expect(pmPanel.getByRole('button',{name:'Request explicit trade confirmation',exact:true})).toBeVisible();await expect(pmPanel.locator('summary').filter({hasText:/^Crew and equipment calendars$/})).toHaveCount(0)
 assert.ok(!(await pp.locator('body').innerText()).includes(north.name),'Other-job names stay private to the assigned PM')
 form=pmPanel.locator('form').filter({has:pp.getByRole('button',{name:'Save resource allocation',exact:true})});await form.getByLabel('Travel buffer (elapsed minutes)',{exact:true}).fill('61');await form.getByRole('button',{name:'Save resource allocation',exact:true}).click();await expect(pmPanel.getByText('Travel 61 elapsed minutes',{exact:false})).toBeVisible()
 form=pmPanel.locator('form').filter({has:pp.getByRole('button',{name:'Request explicit trade confirmation',exact:true})});await form.getByLabel('Released trade scope',{exact:true}).selectOption(scopeId);await form.getByLabel('Invited contact email',{exact:true}).fill('client@dev.localhost');await form.getByRole('button',{name:'Request explicit trade confirmation',exact:true}).click();await expect(pmPanel.getByText('Requested from client@dev.localhost · Dev admin',{exact:false})).toBeVisible();await capture(pp,'assigned-pm-invitation');await pm.close()
 console.log('SCH-003 PASS: cross-job allocations, absence, risk, alternative without reservation, feasible explicit confirmation at 1440/390')
 console.log('SCH-004 PASS: trade notices show before/after dates and update the builder acknowledgment status')
 await owner.close();await trade.close()
}catch(error){let n=0;for(const context of browser.contexts())for(const p of context.pages()){await p.screenshot({path:`${shots}/SCH-003-failure-${n++}.png`,fullPage:true});console.log('Browser failure state: '+new URL(p.url()).pathname+' '+(await p.locator('body').innerText()).slice(0,300))}throw error}finally{await browser.close()}
