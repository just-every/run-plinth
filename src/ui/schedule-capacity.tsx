import {useEffect,useState} from 'react'
import type {JobProps} from './job'
import type {ScheduleResource} from '../plinth/schedule-resource-model'
import type {builderScheduleNotices} from '../plinth/schedule-notices'
import {invitationSnapshot} from '../plinth/schedule-resource-model'
import {api,dateTime,Field,Form} from './shared'
export function ScheduleCapacity({job,role,mutate}:JobProps){
 const [data,setData]=useState<{schedule_notices:Awaited<ReturnType<typeof builderScheduleNotices>>;resources:ScheduleResource[];bookings:{job_name:string;description:string;start:string;end:string;resources:{resource_id:string;units:number}[]}[];conflicts:{reason:string;job_name:string;start:string;end:string}[]}>(),[error,setError]=useState('')
 const allowed=['owner','admin','project_manager'].includes(role)
 const refresh=()=>api(`/jobs/${job.id}/capacity`).then(setData).catch(e=>setError(e.message))
 useEffect(()=>{if(allowed)refresh()},[job.id,job.version,allowed])
 if(!allowed)return null
 return <section className="card"><h2>Capacity and trade confirmations</h2><p>Bookings remain at risk until the invited person explicitly confirms these exact dates. Alternatives do not move or reserve work.</p>{error&&<p role="alert">{error}</p>}
 {!!data?.schedule_notices.length && <div className="record">
  <h3>Schedule change acknowledgments</h3>
  {data.schedule_notices.map(notice => <article className="record" key={notice.id}>
   <h4>{notice.description} · Revision {notice.revision}</h4>
   <p>Previous dates {dateTime(notice.before.start)} – {dateTime(notice.before.end)}</p>
   <p>New dates {notice.after ? <>{dateTime(notice.after.start)} – {dateTime(notice.after.end)}</> : 'Cancelled'}</p>
   <ul>{notice.recipients.map(recipient => <li key={recipient.email}>
    {recipient.email} · {recipient.acknowledged_by ? <>Acknowledged {dateTime(recipient.acknowledged_by.at)}</> : recipient.active ? 'Awaiting acknowledgment' : 'Access removed'}
   </li>)}</ul>
  </article>)}
 </div>}
 {data?.conflicts.map((c,i)=><p className="notice" key={i}>{c.reason.replaceAll('_',' ')} · {c.job_name} · {dateTime(c.start)} – {dateTime(c.end)}</p>)}
 {job.schedules.filter(t=>t.status==='booked'&&!t.milestone).map(task=>{const invitations=job.trade_invitations?.filter(i=>i.task_id===task.id)??[],confirmed=invitations.some(i=>i.snapshot===invitationSnapshot(task)&&i.responses.at(-1)?.kind==='confirm')&&!data?.conflicts.length;return <article className="record" key={task.id}><h3>{task.description}</h3><p className="notice">{confirmed?'Explicitly confirmed':'At risk — attendance is not confirmed'}</p><p>{dateTime(task.start)} – {dateTime(task.end)} · Travel {task.travel_minutes??0} elapsed minutes</p>
 <Form submit="Save resource allocation" action={async f=>{await mutate(`/schedules/${task.id}/resources`,{resources:data?.resources.flatMap(r=>Number(f.get(r.id))>0?[{resource_id:r.id,units:Number(f.get(r.id))}]:[]),travel_minutes:Number(f.get('travel'))});await refresh()}}><div className="fields">{data?.resources.map(r=><Field key={r.id} label={`${r.name} units (capacity ${r.capacity})`} name={r.id} type="number" min="0" max={r.capacity} defaultValue={task.resources?.find(a=>a.resource_id===r.id)?.units??0}/>)}<Field label="Travel buffer (elapsed minutes)" name="travel" type="number" min="0" max="1440" defaultValue={task.travel_minutes??0}/></div></Form>
 <Form submit="Request explicit trade confirmation" action={async f=>mutate(`/schedules/${task.id}/invite`,{email:f.get('email'),subcontract_id:f.get('scope')})}><label>Released trade scope<select aria-label="Released trade scope" name="scope" required><option value="">Choose the contact’s awarded company scope</option>{job.subcontracts?.filter(s=>s.status==='released'&&s.trade.toLowerCase()===task.trade.toLowerCase()).map(s=><option key={s.id} value={s.id}>{s.vendor_name} · {s.scope}</option>)}</select></label><Field label="Invited contact email" name="email" type="email"/><p className="muted">Use a person already invited in People & access. Their Trade inbox receives this request; no email delivery is claimed.</p></Form>
 {invitations.map(i=><div className="record" key={i.id}><p>Requested from {i.email} · {i.invited_by.name} · {dateTime(i.invited_by.at)}{i.snapshot!==invitationSnapshot(task)&&' · Earlier dates — new invitation required'}</p>{i.responses.map((r,n)=><p key={n}>{r.kind==='confirm'?'Explicit confirmation':'Alternative proposed, not booked'} · {dateTime(r.start)} – {dateTime(r.end)} · {r.reason}<br/>{r.by.name} · {dateTime(r.by.at)}</p>)}</div>)}
 </article>})}
 {role!=='project_manager'&&<details><summary>Crew and equipment calendars</summary><Form submit="Create resource" action={async f=>{await api('/resources',{name:f.get('name'),kind:f.get('kind'),capacity:Number(f.get('capacity')),reason:f.get('reason'),available:[],leave:[]});await refresh()}}><Field label="Resource name" name="name"/><label>Resource kind<select aria-label="Resource kind" name="kind"><option value="crew">Crew</option><option value="equipment">Equipment</option></select></label><Field label="Capacity units" name="capacity" type="number" min="1" max="10000" defaultValue="1"/><Field label="Calendar revision reason" name="reason"/></Form>
 {data?.resources.map(r=><article className="record" key={r.id}><h3>{r.name} · {r.kind} · capacity {r.capacity}</h3>{data.bookings.filter(t=>t.resources.some(a=>a.resource_id===r.id)).map((t,i)=><p key={i}>Allocated: {t.job_name} · {t.description} · {dateTime(t.start)} – {dateTime(t.end)} · {t.resources.find(a=>a.resource_id===r.id)!.units} units</p>)}<p>{r.available.length?'Restricted to the listed availability windows':'Available unless a listed absence or existing allocation prevents booking'}</p>{[...r.available.map(w=>({...w,kind:'Available'})),...r.leave.map(w=>({...w,kind:'Absent'}))].map((w,i)=><p key={i}>{w.kind}: {dateTime(w.start)} – {dateTime(w.end)} · {w.reason}</p>)}<Form submit="Add calendar window" action={async f=>{const key=String(f.get('kind'));await api(`/resources/${r.id}`,{...r,expected_version:r.version,reason:f.get('reason'),[key]:[...r[key as 'available'|'leave'],{start:new Date(String(f.get('start'))).toISOString(),end:new Date(String(f.get('end'))).toISOString(),reason:f.get('reason')}]});await refresh()}}><label>Window kind<select aria-label="Window kind" name="kind"><option value="leave">Leave / unavailable</option><option value="available">Availability</option></select></label><Field label="Window starts (your local time)" name="start" type="datetime-local"/><Field label="Window ends (your local time)" name="end" type="datetime-local"/><Field label="Calendar reason" name="reason"/></Form></article>)}
 </details>}</section>
}
