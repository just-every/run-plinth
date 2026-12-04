import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { unstable_splitSqlQuery } from 'wrangler'
import { build } from 'esbuild'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
const root=fileURLToPath(new URL('../../',import.meta.url))
let bundle
let migrationStatements

export async function applyFixtureMigrations(db, { after = '', through } = {}) {
 const migrations = await (migrationStatements ??= (async () => {
  const directory = new URL('../../migrations/core/', import.meta.url)
  const files = (await readdir(directory)).filter(file => file.endsWith('.sql')).sort()
  const sources = await Promise.all(files.map(file => readFile(new URL(file, directory), 'utf8')))
  return files.map((file, i) => ({ file, statements: unstable_splitSqlQuery(sources[i]).filter(sql => sql.replace(/--[^\n]*/g, '').trim()) }))
 })())
 const selected = migrations.filter(({ file }) => file > after && (!through || file <= through))
 await db.batch(selected.flatMap(({ statements }) => statements.map(sql => db.prepare(sql))))
}
// SQLite's 'now' otherwise bypasses the fixture's JavaScript clock. Keep the
// real D1 statements and constraints, supplying the same instant to both clocks.
export function fixtureClockEnv(env) {
 if (!env.PLINTH_TEST_NOW) return env;
 const db = env.DB;
 return {...env, DB: new Proxy(db, {get(target, key) {
  if (key === 'prepare') return sql => target.prepare(sql.replaceAll("julianday('now')", "julianday('" + new Date(Date.now()).toISOString() + "')"));
  const value = Reflect.get(target, key);
  return typeof value === 'function' ? value.bind(target) : value;
 }})};
}
async function worker(){return bundle??=build({stdin:{contents:`
${fixtureClockEnv.toString()}
import {plinthAgentDoor} from './src/plinth/agent-door/index.ts'; import {rejectedResponse} from './src/base/rejected-response.ts'; import {authResponse,businessSettings} from './src/auth.server.ts'; import {plinthResponse} from './src/plinth/http.ts'; import {importResponse} from './src/plinth/imports.ts'; import {plinthScheduled} from './src/plinth/scheduled.ts'; import {plinthEmail} from './src/plinth/mail-inbound.ts'; async function routedEmail(request,env){const raw=new Uint8Array(await request.arrayBuffer());let rejected=null;await plinthEmail({from:request.headers.get('x-envelope-from'),to:request.headers.get('x-envelope-to'),headers:new Headers(JSON.parse(request.headers.get('x-mail-headers')??'{}')),raw:new Blob([raw]).stream(),rawSize:raw.length,setReject:reason=>{rejected=reason}},env);return Response.json({rejected})} export default {async scheduled(controller,env){if(env.PLINTH_TEST_NOW)Date.now=()=>controller.scheduledTime;await plinthScheduled(controller,fixtureClockEnv(env))},async fetch(request,env){if(env.PLINTH_TEST_NOW)Date.now=()=>Number(request.headers.get('x-plinth-test-now')??env.PLINTH_TEST_NOW);env=fixtureClockEnv(env);if(new URL(request.url).pathname==='/__test/email')return routedEmail(request,env);return rejectedResponse(request,await plinthAgentDoor(env).handle(request) ?? await businessSettings(env).handle(request) ?? await authResponse(request,env) ?? await importResponse(request,env) ?? await plinthResponse(request,env) ?? new Response('Not found',{status:404}))}}`,resolveDir:root,sourcefile:'plinth-integration.ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',external:['node:*','cloudflare:*'],logLevel:'silent'}).then(r=>r.outputFiles[0].text)}
/** Real Worker, native authentication, provider-edge mail and migrated D1; no application fakes. */
export async function createFixture({persistTo,migrationsThrough,trustBindings,ownerCookie,mailResponse,mailProvider='resend',mailEventKey,mailReplyDomain,stripeEdge,stripeSecret,stripeWebhookSecret,webhookReceiver,webhookOrigins,webhookDns,now=process.env.PLINTH_TEST_NOW?Number(process.env.PLINTH_TEST_NOW):undefined}={}){
 const messages=[]
 const outboundService=async request=>{const url=new URL(request.url);if(url.origin==='https://cloudflare-dns.com'&&webhookReceiver)return webhookDns?webhookDns(request):Response.json({Status:0,Answer:url.searchParams.get('type')==='A'?[{type:1,data:'93.184.216.34'}]:[]});if(new URL(request.url).origin==='https://synthetic-plinth.example'&&webhookReceiver)return webhookReceiver(request);if(stripeEdge&&url.origin==='https://api.stripe.com')return stripeEdge(request);if(request.url==='https://synthetic-plinth-relay.example/send'){const wire=await request.json(),message={...wire,to:[wire.to],wire};messages.push(message);return mailResponse?await mailResponse(message):Response.json({messageId:'<'+['synthetic-plinth-'+crypto.randomUUID(),'example.test'].join('@')+'>'},{status:202})}if(request.url==='https://api.sendgrid.com/v3/mail/send'){const wire=await request.json(),message={to:wire.personalizations.flatMap(p=>p.to.map(t=>t.email)),subject:wire.subject,text:wire.content.find(c=>c.type==='text/plain')?.value,replyTo:wire.reply_to?.email,headers:wire.headers??{},custom_args:wire.custom_args,wire};messages.push(message);return mailResponse?await mailResponse(message):new Response(null,{status:202,headers:{'x-message-id':'synthetic-sg-'+crypto.randomUUID()}})}assert.equal(request.url,'https://api.resend.com/emails');const message=await request.json();messages.push(message);return mailResponse?await mailResponse(message):Response.json({id:crypto.randomUUID()})}
 const savedPort=/^operator_session_local_(\d+)=/.exec(ownerCookie??'')?.[1]
 let port=savedPort?Number(savedPort):undefined
 if(!port){const socket=createServer();await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve)});port=socket.address().port;await new Promise((resolve,reject)=>socket.close(error=>error?reject(error):resolve()))}
 const origin=`http://127.0.0.1:${port}`,mf=new Miniflare({...convertV4MiniflareOptions({outboundService,host:'127.0.0.1',port,modules:true,script:await worker(),compatibilityDate:'2026-09-01',compatibilityFlags:['nodejs_compat'],d1Databases:persistTo?{DB:'local-foundation-only'}:['DB'],...(persistTo?{d1Persist:join(persistTo,'.wrangler/state/v3/d1')}:{}),bindings:{...trustBindings,...(now?{PLINTH_TEST_NOW:String(now)}:{}),...(webhookReceiver?{PLINTH_WEBHOOK_ORIGINS:webhookOrigins??'https://synthetic-plinth.example'}:{}),AUTH_ORIGIN:origin,AUTH_LOCAL:'true',OWNER_EMAIL:'builder@example.com',SESSION_SECRET:'test-session-secret-for-plinth-integration-only-2026',SETUP_TOKEN:'synthetic-fixture-bootstrap-token-for-integration-only',...(mailProvider===null?{}:{MAIL_PROVIDER:mailProvider}),MAIL_API_KEY:'test-provider-edge-only',...(mailProvider==='rer'?{MAIL_RELAY_URL:'https://synthetic-plinth-relay.example/send'}:{}),...(stripeEdge?{STRIPE_SECRET_KEY:stripeSecret??'synthetic-plinth-stripe-secret-1',STRIPE_WEBHOOK_SECRET:stripeWebhookSecret??'synthetic-plinth-webhook-secret-1'}:{}),...(mailEventKey?{MAIL_EVENT_KEY:mailEventKey}:{}),...(mailReplyDomain?{MAIL_REPLY_DOMAIN:mailReplyDomain}:{}),MAIL_FROM:'noreply@example.com'}}),...(persistTo?{resourcePersistencePath:join(persistTo,'.wrangler/state/v3')}:{})})
 try {
 const db=await mf.getD1Database('DB')
 // Every fixture starts with an empty D1. Apply the same ordered statements in one trip.
 if(!persistTo) await applyFixtureMigrations(db, { through: migrationsThrough })
 await mf.ready
 const request=async(path,{method='GET',body,cookie,token,headers={}}={})=>fetch(origin+path,{method,redirect:'manual',headers:{host:new URL(origin).host,'cf-connecting-ip':'127.0.0.1',...(now?{'x-plinth-test-now':String(now)}:{}),...(method!=='GET'?{origin,'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...(token?{authorization:'Bearer '+token}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})})
 let owner=ownerCookie
 if(!owner){const bootstrap=await request('/auth/bootstrap',{method:'POST',body:{token:'synthetic-fixture-bootstrap-token-for-integration-only',displayName:'Builder',returnTo:'/app'}});const diagnostic=bootstrap.status===303?'':(await bootstrap.clone().json()).error;assert.equal(bootstrap.status,303,`Native fixture bootstrap succeeds (${diagnostic})`);owner=bootstrap.headers.get('set-cookie').split(';')[0]}
 async function mailToken(email){const message=[...messages].reverse().find(m=>m.to.includes(email));assert.ok(message,'Provider edge receives the sign-in email');const match=message.text.match(/https?:\/\/[^\s<>]+/g)?.map(x=>{try{return new URL(x)}catch{return null}}).find(u=>u?.pathname==='/auth/confirm');assert.ok(match,'Native email contains confirmation link');return match.searchParams.get('token')}
 async function invite(email,name='Client',role='member'){const response=await request('/auth/invite',{method:'POST',cookie:owner,body:{email,displayName:name,role,returnTo:'/app'}});assert.equal(response.status,202,'Native invitation succeeds');const token=await mailToken(email);const confirmation=await request('/auth/confirm',{method:'POST',body:{token}});assert.equal(confirmation.status,303,'Native invitation confirmation succeeds');return confirmation.headers.get('set-cookie').split(';')[0]}
 async function agent(){let response=await request('/auth/step-up',{method:'POST',cookie:owner,body:{action:'credentials:mint',returnTo:'/app'}});assert.equal(response.status,202,'Native step-up starts');const token=await mailToken('builder@example.com');response=await request('/auth/confirm',{method:'POST',cookie:owner,body:{token}});assert.equal(response.status,303,'Native step-up completes');response=await request('/api/plinth/agent-credentials',{method:'POST',cookie:owner,body:{expires_in_seconds:3600}});assert.equal(response.status,201,'Native credential mint succeeds');return (await response.json()).credential.token}
 async function json(path,options={}){const response=await request(path,options);const value=await response.json();return {status:response.status,value}}
 return {mf,db,origin,request,json,owner,invite,agent,messages,now:()=>now??Date.now(),setNow:time=>{now=time},scheduled:async(time,cron='0 * * * *')=>{const result=await(await mf.getWorker()).scheduled({scheduledTime:new Date(time),cron});assert.equal(result.outcome,'ok');return result},close:()=>mf.dispose()}
 } catch(error) { await mf.dispose();throw error }
}
export async function createActiveJob(f,name='Kitchen renovation',client_email='client@example.com',total=1_000_000){let r=await f.json('/api/plinth/jobs',{method:'POST',cookie:f.owner,body:{name,client_email,address:'22 Example Street'}});assert.equal(r.status,201);let job=r.value.job;r=await f.json(`/api/plinth/jobs/${job.id}/quotes`,{method:'POST',cookie:f.owner,body:{expected_version:job.version,lines:[{description:'Agreed renovation works including GST',quantity:1,unit_cents:total}]}});assert.equal(r.status,200);job=r.value.job;r=await f.json(`/api/plinth/jobs/${job.id}/quotes/${job.quotes[0].id}/accept`,{method:'POST',cookie:f.owner,body:{expected_version:job.version,method:'signed',schedule_choice:{kind:'none',reason:'Schedule will be planned separately'},evidence:'Signed quote returned by the client'}});assert.equal(r.status,200);return r.value.job}
/** Create a qualified company and release its actual contact-bound scope through public business doors. */
export async function createReleasedScope(f,job,email,trade){
 const api=(path,body)=>f.json('/api/plinth'+path,{method:'POST',cookie:f.owner,body})
 let r=await api('/vendors',{kind:'subcontractor',name:'Synthetic '+trade+' company',trades:[trade],contacts:[{id:'scope-contact',name:'Assigned trade contact',email}]});assert.equal(r.status,201);const vendor=r.value.vendor
 r=await api(`/vendors/${vendor.id}/qualifications`,{expected_version:vendor.version,trade,status:'qualified',evidence:'Human reviewed synthetic qualification'});assert.equal(r.status,200)
 r=await api(`/jobs/${job.id}/subcontracts`,{expected_version:job.version,vendor_id:vendor.id,trade,scope:'Assigned '+trade+' work',contact_ids:['scope-contact'],awarded_on:'2026-10-21'});assert.equal(r.status,200);job=r.value.job;const scope=r.value.record
 r=await api(`/jobs/${job.id}/subcontracts/${scope.id}/release`,{expected_version:job.version});assert.equal(r.status,200);return {job:r.value.job,scope:r.value.record,vendor}
}
/** Change only the named job's external preset through the owner public door, retaining the ordinary optimistic fence. */
export async function setPortalFeatures(f,jobId,client=[],subcontractor=[]){
 const current=await f.json('/api/plinth/jobs/'+jobId,{cookie:f.owner});assert.equal(current.status,200)
 const result=await f.json('/api/plinth/jobs/'+jobId+'/portal-policy',{method:'POST',cookie:f.owner,body:{expected_version:current.value.job.version,disabled:{client,subcontractor},reason:'Synthetic owner-reviewed feature restriction'}})
 assert.equal(result.status,200,JSON.stringify(result.value));return result.value.job
}
