import {useEffect,useState} from 'react'
import type {JobProps} from './job'
import type {Job} from '../plinth/model'
import type {Rfi,RfiModelSource} from '../plinth/rfi-model'
import {api,Action,dateTime,Field,Form,money} from './shared'
import {originalFiles} from './selection-decisions'
import {Page} from './shell'
type Mutate=(path:string,value?:Record<string,unknown>)=>Promise<any>
interface RfiSource {id:string;version:number;name:string;role?:string;sheets:{id:string;name:string;revisions:{id:string;revision:number;page:number}[]}[];tasks:{id:string;description:string}[];cost_codes:string[];designers:string[];rfis:Rfi[]}
const filesInput=<Field label="RFI originals (PDF, PNG or JPEG; up to five)" name="attachments" type="file" multiple accept="application/pdf,image/png,image/jpeg" required={false}/>
function jobRfiSource(job:Job):RfiSource{
 return {
  id:job.id,version:job.version,name:job.name,
  sheets:(job.takeoff??[]).map(s=>({id:s.id,name:s.name,revisions:s.revisions})),
  tasks:job.schedules,
  cost_codes:[...new Set(job.quotes.find(q=>q.status==='accepted')?.lines.map(l=>l.cost_code).filter((s):s is string=>!!s)??[])],
  designers:job.rfi_access?.filter(g=>g.role==='designer'&&!g.revoked_by).map(g=>g.email)??[],
  rfis:job.rfis??[],
 }
}
export function RoomModelRfi({job,mutate,model}:{job:Job;mutate:Mutate;model:RfiModelSource}){
 const source=jobRfiSource(job)
 return <details>
  <summary>Raise an RFI from this IFC model</summary>
  {source.sheets.length&&source.cost_codes.length&&source.designers.length
   ?<RfiQuestion source={source} mutate={mutate} model={model}/>
   :<p>To raise a model RFI, add a takeoff drawing sheet, accept a quote with a cost code and grant a designer access in RFIs.</p>}
 </details>
}
export function RfiWorkspace({job,role,mutate}:JobProps){if(!['owner','admin','project_manager'].includes(role))return null;const office=['owner','admin','project_manager'].includes(role),active=job.rfi_access?.filter(g=>!g.revoked_by)??[];const source=jobRfiSource(job);return <div className="split"><section className="card"><h2>RFIs and design decisions</h2><p>Keep exact drawing references and revised responses. A design answer does not authorize extra work.</p><RfiRecords source={source} mutate={mutate} office={office} filePrefix={`/api/plinth/jobs/${job.id}/rfi-files/`}/></section><aside className="card side"><h2>Raise an RFI</h2><RfiQuestion source={source} mutate={mutate}/>{office&&<><h2>RFI contact access</h2><p>Grant a personally invited field, designer or trade contact access only to this RFI inbox and the selected source sheets.</p><Form submit="Grant RFI contact access" action={async f=>mutate('/rfi-access',{email:f.get('email'),role:f.get('role'),sheet_ids:f.getAll('sheet'),...(f.get('scope')?{subcontract_id:f.get('scope')}:{})})}><Field label="RFI contact email" name="email" type="email"/><label>RFI role<select aria-label="RFI role" name="role"><option value="field">Field staff</option><option value="designer">Designer</option><option value="trade">Affected trade</option></select></label><label>Released company scope (required for trades)<select aria-label="Released company scope (required for trades)" name="scope"><option value="">No subcontract scope</option>{job.subcontracts?.filter(s=>s.status==='released').map(s=><option key={s.id} value={s.id}>{s.vendor_name} · {s.scope}</option>)}</select></label>{source.sheets.map(s=><label key={s.id}><input type="checkbox" name="sheet" value={s.id}/> Allow source sheet {s.name}</label>)}</Form>{active.map(g=><div className="record" key={g.email}><p>{g.email} · {g.role} · granted by {g.by.name}</p><Action action={()=>mutate('/rfi-access',{email:g.email,revoke:true})}>Revoke RFI access</Action></div>)}</>}</aside></div>}
function RfiQuestion({source,mutate,model}:{source:RfiSource;mutate:Mutate;model?:RfiModelSource}){
 return <Form submit="Raise RFI" action={async f=>{
  const revision=String(f.get('sheet')),sheet=source.sheets.find(s=>s.revisions.some(r=>r.id===revision))
  return mutate('/rfis',{
   title:f.get('title'),question:f.get('question'),assignee_email:f.get('assignee'),due_on:f.get('due'),
   ...(model?{model}:{}),
   ...(sheet?{sheet:{sheet_id:sheet.id,revision_id:revision}}:{}),
   ...(f.get('code')?{cost_code:f.get('code')}:{}),
   task_ids:f.getAll('task'),attachments:await originalFiles(f),
  })
 }}>
  <Field label="RFI title" name="title"/>
  <label>Question<textarea aria-label="RFI question" name="question" required/></label>
  <label>Exact source sheet<select aria-label="Exact source sheet" name="sheet" required={!!model}>
   <option value="">{model?'Choose a sheet revision':'No drawing reference'}</option>
   {source.sheets.flatMap(s=>s.revisions.map(r=><option key={r.id} value={r.id}>{s.name} · revision {r.revision} · page {r.page}</option>))}
  </select></label>
  <label>Cost code<select aria-label="Cost code" name="code" required={!!model}>
   <option value="">{model?'Choose an accepted job cost code':'No cost-code reference'}</option>
   {source.cost_codes.map(c=><option key={c}>{c}</option>)}
  </select></label>
  <label>Assigned designer<select aria-label="Assigned designer" name="assignee" required><option value="">Choose a granted designer</option>{source.designers.map(e=><option key={e}>{e}</option>)}</select></label>
  <Field label="RFI due date" name="due" type="date"/>
  {source.tasks.map(t=><label key={t.id}><input type="checkbox" name="task" value={t.id}/> Affected task: {t.description}</label>)}
  {filesInput}
 </Form>
}
function RfiRecords({source,mutate,office,filePrefix}:{source:RfiSource;mutate:Mutate;office:boolean;filePrefix:string}){const design=source.role==='designer';return <>{!source.rfis.length&&<p className="empty">No RFIs yet.</p>}{source.rfis.map(r=><article className="record" key={r.id}><h3>RFI {r.number} · {r.title}</h3><p>{r.question}</p><p>Assigned to {r.assignee_email} · Due {r.due_on} · {r.resolved?'Resolved':'Open'}</p><p>{r.by.name} · {dateTime(r.by.at)}</p>
 {r.model&&<p>IFC source: {r.model.room} · room revision {r.model.revision} · {r.model.name} · <a href={`/app?job=${source.id}&tab=Room+boards&board=${r.model.board_id}&revision=${r.model.revision_id}&file=${r.model.file_id}`}>Open exact IFC model</a></p>}
 {r.sheet&&<p>Source: {r.sheet.name} · revision {r.sheet.revision} · page {r.sheet.page} · <a href={filePrefix+r.sheet.document.id}>Download exact source drawing</a></p>}{r.cost_code&&<p>Cost code {r.cost_code}</p>}{r.attachments.map(a=><p key={a.id}><a href={filePrefix+a.id}>{a.name} · question original</a></p>)}
 {office&&<details><summary>Route RFI and choose affected recipients</summary><Form submit="Route RFI" action={async f=>mutate(`/rfis/${r.id}/route`,{assignee_email:f.get('assignee'),recipient_emails:String(f.get('recipients')).split(',').map(s=>s.trim()).filter(Boolean),reason:f.get('reason')})}><label>Designer assignee<select aria-label="Designer assignee" name="assignee" defaultValue={r.assignee_email}>{source.designers.map(e=><option key={e}>{e}</option>)}</select></label><Field label="Affected RFI contact emails (comma separated)" name="recipients" defaultValue={r.recipient_emails.join(', ')} required={false}/><Field label="Routing reason" name="reason"/></Form></details>}
 {r.responses.map(a=><section className="record" key={a.id}><h4>Response revision {a.revision} · {a.published_by?'Published in RFI inbox':'Draft — distribution pending'}</h4><p>{a.text}</p><p>{a.by.name} · {dateTime(a.by.at)}</p>{a.cost_impact_cents!==undefined&&<p>Proposed total client price impact {money(a.cost_impact_cents)} · Date impact {a.date_impact_days} calendar days</p>}{a.cost_impact_cents===undefined&&<p>Date impact {a.date_impact_days} calendar days</p>}{(a.variation_id||(a as unknown as {change_pending?:boolean}).change_pending)&&<p className="notice">Extra work needs its linked client change decision. This response does not authorize work, orders or published date changes.</p>}{a.attachments.map(f=><p key={f.id}><a href={filePrefix+f.id}>{f.name} · response original</a></p>)}
 {office&&!a.published_by&&r.responses.at(-1)?.id===a.id&&<Form submit="Publish exact RFI response" action={async f=>mutate(`/rfis/${r.id}/publish`,{response_id:a.id,confirm:f.get('confirm')==='on',cost_impact_cents:Math.round(Number(f.get('cost'))*100),date_impact_days:Number(f.get('days'))})}><Field label="Reviewed total client price impact (USD)" name="cost" type="number" step="0.01" defaultValue={(a.cost_impact_cents/100).toFixed(2)}/><Field label="Reviewed date impact (calendar days)" name="days" type="number" defaultValue={a.date_impact_days}/><label><input type="checkbox" name="confirm" required/> I approve this exact response, impacts and listed affected recipients.</label></Form>}
 {!office&&!design&&a.published_by&&!a.acknowledgments.length&&r.recipient_emails.length>0&&<Action action={()=>mutate(`/rfis/${r.id}/acknowledge`,{response_id:a.id})}>Acknowledge response revision {a.revision}</Action>}{a.acknowledgments.map((ack,i)=><p key={i}>Acknowledged by {ack.by.name} · {dateTime(ack.by.at)}</p>)}
 </section>)}
 {(office||design)&&!r.resolved&&<details><summary>Prepare a revised design response</summary><Form submit="Record design response" action={async f=>mutate(`/rfis/${r.id}/respond`,{text:f.get('text'),cost_impact_cents:Math.round(Number(f.get('cost'))*100),date_impact_days:Number(f.get('days')),attachments:await originalFiles(f)})}><label>Design response<textarea aria-label="Design response" name="text" required/></label><Field label="Proposed total client price impact (USD)" name="cost" type="number" step="0.01" defaultValue="0"/><Field label="Date impact (calendar days)" name="days" type="number" min="-3650" max="3650" defaultValue="0"/>{filesInput}</Form></details>}
 {office&&<Form submit={r.resolved?'Reopen RFI':'Resolve RFI'} action={async f=>mutate(`/rfis/${r.id}/${r.resolved?'reopen':'resolve'}`,{reason:f.get('reason')})}><Field label="Resolution reason" name="reason"/></Form>}{r.history.map((h,i)=><p className="muted" key={i}>{h.kind} · {h.reason} · {h.by.name} · {dateTime(h.by.at)}</p>)}
 </article>)}</>}
export function RfiInbox(){const [sources,setSources]=useState<RfiSource[]>([]),[error,setError]=useState('');const refresh=()=>api('/rfi-inbox').then(r=>setSources(r.jobs)).catch(e=>setError(e.message));useEffect(()=>{refresh()},[]);return <Page title="RFI inbox" lead="Questions and exact design responses shared with this account. Reading a response is not acknowledgment or approval.">{error&&<p role="alert">{error}</p>}{!sources.length&&!error&&<p>No RFI access for this account.</p>}{sources.map(source=>{const mutate:Mutate=async(path,value={})=>{const result=await api(`/rfi-inbox/${source.id}${path}`,{expected_version:source.version,...value});await refresh();return result};return <section className="card" key={source.id}><h2>{source.name}</h2>{['field','trade'].includes(source.role??'')&&<details><summary>Raise an RFI from a granted sheet</summary><RfiQuestion source={source} mutate={mutate}/></details>}<RfiRecords source={source} mutate={mutate} office={false} filePrefix={`/api/plinth/rfi-inbox/${source.id}/files/`}/></section>})}</Page>}
