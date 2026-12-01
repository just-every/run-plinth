import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { roomFiles, roomIfc } from '../fixtures/room-board.mjs'
import { takeoffPlan } from '../fixtures/takeoff-plan.mjs'
import { nativeSignIn } from '../../scripts/verify/native-signin.mjs'
const base=process.env.PLINTH_URL,shots=process.env.PLINTH_SCREENSHOTS
assert.ok(base&&process.env.PLINTH_STATE&&process.env.PLINTH_CLIENT_STATE&&shots,'Installed owner and client states are required')
await mkdir(shots,{recursive:true})
const browser=await chromium.launch({headless:true,executablePath:process.env.PLINTH_CHROMIUM_PATH,args:['--use-mock-keychain','--password-store=basic',...(process.env.PLINTH_CHROMIUM_PATH?['--no-sandbox']:[])]})
try{
 const owner=await browser.newContext({storageState:process.env.PLINTH_STATE,viewport:{width:1440,height:1000}}),page=await owner.newPage()
 const request=(path,body)=>owner.request.post(base+'/api/plinth'+path,{headers:{origin:base},data:body})
 const post=async(path,body)=>{const r=await request(path,body);assert.ok([200,201].includes(r.status()),path+' '+r.status()+' '+await r.text());return r.json()}
 let job=(await post('/jobs',{name:'Synthetic measured kitchen',client_email:['client','dev.localhost'].join('@'),address:'Synthetic construction site'})).job
 const root='/jobs/'+job.id
 const read=async()=>(await (await owner.request.get(base+'/api/plinth'+root)).json()).job
 const act=async(path,body)=>{job=await read();const r=await post(root+path,{expected_version:job.version,...body});job=await read();return r.record}
 await act('/quotes',{lines:[{description:'Kitchen construction scope',quantity:'1',unit:'job',unit_cents:15000,cost_code:'06-400',phase:'Finishes',category:'material',cost_unit_cents:12000}]})
 await act(`/quotes/${job.quotes[0].id}/accept`,{method:'signed',evidence:'Exact construction specification reviewed',schedule_choice:{kind:'none',reason:'Schedule follows room review'}})
 const designerEmail='room-designer@example.com',drawing=takeoffPlan()
 const invite=await owner.request.post(base+'/auth/invite',{headers:{origin:base},data:{email:designerEmail,displayName:'Synthetic room designer',role:'member',returnTo:'/app'}})
 assert.equal(invite.status(),202)
 const designer=await browser.newContext()
 await nativeSignIn(await designer.newPage(),designerEmail)
 const sheetInput={name:'A1 Kitchen coordination',page:1,width:400,height:400,document:{name:'coordination-sheet.pdf',base64:drawing.toString('base64')}}
 const sheet=await act('/takeoff',sheetInput),sheetRevision=sheet.revisions[0]
 await act('/rfi-access',{email:designerEmail,role:'designer',sheet_ids:[]})
 const product={name:'Oak cabinet finish',sku:'synthetic-plinth-1',supplier:'Synthetic supply',source_url:'https://example.com/synthetic-plinth',dimensions:'24 mm matte oak panel',cost_quote_cents:12000,lead_days:7,captured_on:'2026-10-01',valid_until:'2099-01-01',discontinued:false,evidence:'Reviewed supplier original',image:{name:'synthetic-plinth.png',base64:roomFiles()[1].bytes.toString('base64')}}
 const captured=await act('/products',product),pid=captured.id,pr=captured.revisions[0].id
 await act(`/products/${pid}/review`,{revision_id:pr,confirm:true})
 const selection=await act('/selections',{room:'Kitchen',category:'Cabinet finish',allowance_cents:15000,cost_code:'06-400',decision_on:'2026-11-01',lead_days:7,options:[{name:'Approved oak',specifications:'24 mm matte oak',supplier:'Synthetic supply',price_cents:15000,product_id:pid,product_revision_id:pr}]})
 const sr=selection.revisions[0]
 await act(`/selections/${selection.id}/present`,{revision_id:sr.id})
 const client=await browser.newContext({storageState:process.env.PLINTH_CLIENT_STATE})
 const sign=await client.request.post(base+'/api/plinth'+root+`/selections/${selection.id}/sign`,{headers:{origin:base},data:{expected_version:job.version,revision_id:sr.id,option_id:sr.options[0].id,statement:'I approve the exact oak specification and price',confirm:true}});assert.equal(sign.status(),200)
 job=await read();const signed=structuredClone(job.selections[0].revisions[0].signature),quotes=structuredClone(job.quotes)
 await page.goto(base+`/app?job=${job.id}&tab=Room+boards`)
 const panel=page.getByRole('region',{name:'Room boards',exact:true})
 await panel.getByText('Create a room board',{exact:true}).click()
 const create=panel.locator('form').filter({has:page.getByRole('button',{name:'Create room board',exact:true})})
 await create.getByLabel('Room name',{exact:true}).fill('Kitchen finish board')
 for(const [label,value] of [['Room length','4'],['Room width','3'],['Room height','2.7']])await create.getByLabel(label,{exact:true}).fill(value)
 await create.getByLabel('Measurement unit',{exact:true}).selectOption('m')
 await create.getByLabel('Reviewed product revision',{exact:true}).selectOption(pid+':'+pr)
 await create.getByLabel('Exact selection revision',{exact:true}).selectOption(selection.id+':'+sr.id)
 await create.getByText('Link an authorized walkthrough',{exact:true}).click()
 await create.getByLabel('Walkthrough title',{exact:true}).fill('Authorized kitchen tour')
 await create.getByLabel('Walkthrough URL',{exact:true}).fill('https://example.com/synthetic-plinth-tour')
 await create.getByRole('checkbox',{name:'I am authorized to use this design-tool link',exact:true}).check()
 await create.getByLabel('Room originals',{exact:true}).setInputFiles(roomFiles().map(({name,bytes})=>({name,mimeType:name.endsWith('.pdf')?'application/pdf':name.endsWith('.png')?'image/png':name.endsWith('.jpg')?'image/jpeg':'application/octet-stream',buffer:bytes})))
 await create.getByRole('button',{name:'Create room board',exact:true}).click()
 const board=panel.getByRole('article',{name:'Kitchen finish board',exact:true})
 await expect(board.getByText('Measurements: 4 × 3 × 2.7 m',{exact:true})).toBeVisible()
 await expect(board.getByText('Signed specification: Approved oak · 24 mm matte oak · client price $150.00 · Synthetic Plinth client',{exact:true})).toBeVisible()
 await expect(board.getByText('Cost code 06-400 · signed',{exact:true})).toBeVisible()
 const room=(await read()).room_boards[0],first=room.revisions[0]
 const ifc=first.files.find(f=>f.name==='synthetic-plinth-room.ifc')
 await board.getByRole('button',{name:'Open '+ifc.name,exact:true}).click()
 await board.getByText('Raise an RFI from this IFC model',{exact:true}).click()
 const rfiForm=board.getByRole('form',{name:'Raise RFI',exact:true})
 const rfiTitle='Resolve model clearance at the cabinet wall'
 await rfiForm.getByLabel('RFI title',{exact:true}).fill(rfiTitle)
 await rfiForm.getByLabel('RFI question',{exact:true}).fill('What clearance does the revised detail require?')
 await rfiForm.getByLabel('Exact source sheet',{exact:true}).selectOption(sheetRevision.id)
 await rfiForm.getByLabel('Cost code',{exact:true}).selectOption('06-400')
 await rfiForm.getByLabel('Assigned designer',{exact:true}).selectOption(designerEmail)
 await rfiForm.getByLabel('RFI due date',{exact:true}).fill('2026-11-04')
 await rfiForm.getByRole('button',{name:'Raise RFI',exact:true}).click()
 await expect(rfiForm.getByRole('status')).toHaveText('Saved.')
 const raised=(await read()).rfis[0]
 assert.deepEqual(raised.model,{board_id:room.id,revision_id:first.id,file_id:ifc.id,revision:1,room:first.title,name:ifc.name,checksum:ifc.checksum})
 assert.equal(raised.sheet.revision_id,sheetRevision.id)
 assert.deepEqual(raised.sheet.document,sheetRevision.document)
 assert.equal(raised.cost_code,'06-400')
 const inbox=await designer.request.get(base+'/api/plinth/rfi-inbox')
 assert.equal(inbox.status(),200)
 const shared=(await inbox.json()).jobs.find(j=>j.id===job.id).rfis[0]
 assert.equal(shared.id,raised.id)
 assert.equal(shared.model,undefined,'The RFI inbox does not grant access to private room models')
 assert.equal((await designer.request.get(base+'/api/plinth'+root+'/room-boards/files/'+ifc.id)).status(),404)
 await board.getByText('Annotate a finish',{exact:true}).click()
 const annotate=board.locator('form').filter({has:page.getByRole('button',{name:'Save finish revision',exact:true})})
 await annotate.getByLabel('Finish original',{exact:true}).selectOption(first.files.find(f=>f.format==='pdf').id)
 await annotate.getByLabel('Finish annotation',{exact:true}).fill('Matte oak matches the signed cabinet specification')
 await annotate.getByRole('button',{name:'Save finish revision',exact:true}).click()
 await expect(board.getByText('Matte oak matches the signed cabinet specification',{exact:false})).toBeVisible()
 const capture=async label=>{for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await board.scrollIntoViewIfNeeded();await page.screenshot({path:`${shots}/EST-008-${label}-${width}.png`,fullPage:true,animations:'disabled'})}await page.setViewportSize({width:1440,height:1000})}
 for(const [format,name] of [['pdf','synthetic-plinth-plan.pdf'],['png','synthetic-plinth-finish.png'],['jpeg','synthetic-plinth-finish.jpg'],['glb','synthetic-plinth-room.glb'],['obj','synthetic-plinth-room.obj'],['ifc','synthetic-plinth-room.ifc'],['ifc-extrusion','synthetic-plinth-extrusion.ifc']]){
  await board.getByRole('button',{name:'Open '+name,exact:true}).click()
  if(format==='glb'||format==='obj'||format.startsWith('ifc')){
   const model=board.getByRole('region',{name:'Model viewer '+name,exact:true});await expect(model.getByRole('img',{name:'Geometry of '+name,exact:true})).toBeVisible();await expect(model.getByRole('status')).toHaveText(format==='ifc-extrusion'?'8 vertices · 12 triangles · Static geometry':'4 vertices · 2 triangles · Static geometry');await expect(model.locator('polygon')).toHaveCount(format==='ifc-extrusion'?12:2)
   const old=await model.locator('polygon').first().getAttribute('points');await model.getByLabel('Rotate model',{exact:true}).fill('70');await expect.poll(()=>model.locator('polygon').first().getAttribute('points')).not.toBe(old)
   if(format==='obj')await expect(model.getByText('OBJ materials and external textures are not rendered',{exact:true})).toBeVisible()
  }else{await expect(board.getByRole('status').filter({hasText:'Original opened: '+name})).toBeVisible();if(format==='pdf'){await expect(board.getByLabel('Finish marker 1',{exact:true})).toBeVisible();await board.getByLabel('PDF page',{exact:true}).fill('2');await expect(board.getByRole('status').filter({hasText:'page 2 of 2'})).toBeVisible();await board.getByLabel('PDF page',{exact:true}).fill('1');await expect(board.getByLabel('Finish marker 1',{exact:true})).toBeVisible()}}
  await capture(format)
 }
 await board.getByText('Revise this room board',{exact:true}).click()
 const revision=board.locator('form').filter({has:page.getByRole('button',{name:'Save room revision',exact:true})})
 await revision.getByLabel('Room length',{exact:true}).fill('4.5');await revision.getByLabel('Additional room originals',{exact:true}).setInputFiles([{name:'synthetic-plinth-plan-revised.pdf',mimeType:'application/pdf',buffer:takeoffPlan(true)},{name:'synthetic-plinth-unsupported.ifc',mimeType:'application/x-step',buffer:roomIfc('unsupported')},{name:ifc.name,mimeType:'application/x-step',buffer:roomIfc('extrusion')}])
 await revision.getByRole('button',{name:'Save room revision',exact:true}).click()
 await expect(board.getByText('Measurements: 4.5 × 3 × 2.7 m',{exact:true})).toBeVisible()
 await board.getByRole('button',{name:'Open synthetic-plinth-unsupported.ifc',exact:true}).click()
 await expect(board.getByRole('alert')).toContainText('Unsupported IFC body: IFCBOOLEANRESULT')
 await capture('unsupported-ifc')
 await act(`/products/${pid}/revise`,{...product,cost_quote_cents:18000})
 await act(`/takeoff/${sheet.id}/revise`,{...sheetInput,document:{...sheetInput.document,base64:takeoffPlan(true).toString('base64')}})
 job=await read();const current=job.room_boards[0].revisions.at(-1),rootUrl=base+'/api/plinth'+root
 assert.deepEqual(job.room_boards[0].revisions[0],first);assert.equal(current.products[0].cost_quote_cents,12000);assert.deepEqual(job.selections[0].revisions[0].signature,signed);assert.deepEqual(job.quotes,quotes)
 const stale=await request(root+'/room-boards/'+job.room_boards[0].id+'/revise',{expected_version:job.version-1,base_revision_id:current.id,title:'Lost change'});assert.equal(stale.status(),409);assert.deepEqual(await read(),job)
 const other=(await post('/jobs',{name:'Other private room',client_email:['client','dev.localhost'].join('@')})).job
 const foreign=(await post(`/jobs/${other.id}/room-boards`,{expected_version:other.version,title:'Other job IFC',measurements:first.measurements,files:[{name:ifc.name,base64:roomIfc().toString('base64')}]})).record
 const rfiInput={expected_version:job.version,title:rfiTitle,question:raised.question,assignee_email:designerEmail,due_on:raised.due_on,model:raised.model,sheet:{sheet_id:sheet.id,revision_id:sheetRevision.id},cost_code:'06-400'}
 const foreignModel={board_id:foreign.id,revision_id:foreign.revisions[0].id,file_id:foreign.revisions[0].files[0].id}
 assert.equal((await request(root+'/rfis',{...rfiInput,model:foreignModel})).status(),404,'A different job’s complete model reference is refused')
 const replacement=current.files.findLast(file=>file.name===ifc.name)
 assert.equal((await request(root+'/rfis',{...rfiInput,model:{...raised.model,file_id:replacement.id}})).status(),404,'The IFC must belong to the selected room revision')
 for(const missing of ['sheet','cost_code'])assert.equal((await request(root+'/rfis',{...rfiInput,[missing]:undefined})).status(),400)
 assert.deepEqual((await read()).rfis,[raised],'Refused links do not change the job’s RFIs')
 for(const original of roomFiles()){
  const metadata=first.files.find(f=>f.name===original.name),url=rootUrl+'/room-boards/files/'+metadata.id
  const downloaded=await owner.request.get(url+'?download=1');assert.equal(downloaded.status(),200);assert.deepEqual(await downloaded.body(),original.bytes)
  assert.equal((await client.request.get(url)).status(),403)
  assert.equal((await owner.request.get(base+'/api/plinth/jobs/'+other.id+'/room-boards/files/'+metadata.id)).status(),404)
 }
 assert.equal((await (await client.request.get(rootUrl)).json()).job.room_boards,undefined)
 await board.getByLabel('Board revision',{exact:true}).selectOption(first.id);await expect(board.getByText('Measurements: 4 × 3 × 2.7 m',{exact:true})).toBeVisible()
 await board.getByRole('button',{name:'Open synthetic-plinth-plan.pdf',exact:true}).click();await expect(board.getByRole('status').filter({hasText:'Original opened:'})).toBeVisible()
 await capture('retained-revision')
 // The revision link is an authenticated owner entry, usable in the phone viewport.
 await page.setViewportSize({width:390,height:1000})
 await page.getByRole('button',{name:'RFIs',exact:true}).click()
 const rfiRecord=page.getByRole('heading',{name:`RFI ${raised.number} · ${rfiTitle}`,exact:true}).locator('..')
 await expect(rfiRecord.getByText('Cost code 06-400',{exact:true})).toBeVisible()
 await expect(rfiRecord.getByText('Source: A1 Kitchen coordination · revision 1 · page 1',{exact:false})).toBeVisible()
 const exactDrawing=await owner.request.get(base+await rfiRecord.getByRole('link',{name:'Download exact source drawing'}).getAttribute('href'))
 assert.equal(exactDrawing.status(),200);assert.deepEqual(await exactDrawing.body(),drawing)
 await rfiRecord.getByRole('link',{name:'Open exact IFC model',exact:true}).click()
 await expect(page.getByRole('article',{name:'Kitchen finish board',exact:true}).getByText('Measurements: 4 × 3 × 2.7 m',{exact:true})).toBeVisible()
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Room board fits the phone viewport')
 const revisionBoard=page.getByRole('article',{name:'Kitchen finish board',exact:true})
 await expect(revisionBoard.getByLabel('Board revision',{exact:true})).toHaveValue(first.id)
 const exactModel=revisionBoard.getByRole('region',{name:'Model viewer '+ifc.name,exact:true})
 await expect(exactModel.getByRole('status')).toHaveText('4 vertices · 2 triangles · Static geometry')
 const modelOriginal=await owner.request.get(base+await revisionBoard.getByRole('link',{name:'Download original '+ifc.name,exact:true}).getAttribute('href'))
 assert.equal(modelOriginal.status(),200);assert.deepEqual(await modelOriginal.body(),roomIfc())
 const exportLink=revisionBoard.getByRole('link',{name:'Export this room revision',exact:true})
 const exported=await owner.request.get(base+await exportLink.getAttribute('href'));assert.equal(exported.status(),200)
 const packageOne=await (await import('jszip')).default.loadAsync(await exported.body()),manifest=JSON.parse(await packageOne.file('board.json').async('string'))
 assert.equal(manifest.revision.id,first.id);assert.deepEqual(manifest.revision.selections[0].value.signature,signed)
 for(const original of roomFiles()){const entry=manifest.originals.find(o=>o.name===original.name);assert.deepEqual(await packageOne.file(entry.path).async('nodebuffer'),original.bytes)}
 assert.equal((await client.request.get(base+await exportLink.getAttribute('href'))).status(),403)
 await owner.route('https://example.com/synthetic-plinth-tour',async route=>{assert.equal(route.request().headers().referer,undefined);await route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><title>Synthetic authorized tour</title><h1>Synthetic authorized kitchen walkthrough</h1><p>Design-tool boundary fixture; no provider authorization receipt.</p>'})})
 const opened=page.waitForEvent('popup');await revisionBoard.getByRole('link',{name:'Authorized kitchen tour (external walkthrough)',exact:true}).click();const tour=await opened;await tour.waitForLoadState();await expect(tour.getByRole('heading',{name:'Synthetic authorized kitchen walkthrough'})).toBeVisible();assert.equal(new URL(tour.url()).pathname,'/synthetic-plinth-tour');await tour.close()
 const menu=page.getByRole('button' ,{name:'Open menu',exact:true});await menu.hover();await expect.poll(()=>menu.evaluate(e=>getComputedStyle(e,'::after').visibility)).toBe('visible');await menu.focus();assert.equal(await menu.evaluate(e=>getComputedStyle(e,'::after').visibility),'visible')
 await owner.close();await client.close();await designer.close()
 console.log('DOC-006 PASS: IFC RFI pins the original room revision, drawing sheet and accepted cost code; refuses cross-job model references and keeps model custody private')
 console.log('EST-008 PASS: original PDF, PNG and JPEG opening, real GLB and OBJ geometry, immutable finish and room revisions, pinned signed sources, exact revision export packages, IFC tessellation and extrusions, unsupported-body refusal, explicit external link opening without referrer, stale refusal and private access; screens at 1440 and 390')
}finally{await browser.close()}
