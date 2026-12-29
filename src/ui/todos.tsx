import { useCallback, useEffect, useState } from 'react'
import type { Job } from '../plinth/model'
import type { TodoLink, TodoView } from '../plinth/todo-model'
import { api, Action, Field } from './shared'
import { TodoCompose, type TodoPerson } from './todo-compose'
import { TodoRecords } from './todo-records'
import { useTodoQueue } from './todo-queue'
import { TodoPreferences, TodoTemplates } from './todo-settings'
import { useTemplateLibrary } from './todo-template-library'
export function Todos({job,record,changed,jobs=[]}:{job?:Job;record?:TodoLink;changed?:()=>Promise<void>;jobs?:Pick<Job,'id'|'name'>[]}){
 const [todos,setTodos]=useState<TodoView[]>([]),[manager,setManager]=useState(false),[role,setRole]=useState(''),[actor,setActor]=useState(''),[version,setVersion]=useState<number>(),[people,setPeople]=useState<TodoPerson[]>([]),[error,setError]=useState(''),[mine,setMine]=useState(!job),[overdue,setOverdue]=useState(false),[filters,setFilters]=useState<Record<string,string>>({}),base=job?`/jobs/${job.id}/todos`:'/todos'
 const refresh=useCallback(async()=>{const params=new URLSearchParams({...filters,...(mine?{mine:'true'}:{}),...(overdue?{overdue:'true'}:{}),...(record?{record_id:record.id,record_kind:record.kind}:{})}),result=await api(base+'?'+params);setTodos(result.todos);setManager(result.manager);setRole(result.role);setActor(result.actor_id);setVersion(result.version);setError('');if(result.manager){const available=await api(base+'/people');setPeople(available.people)}},[base,mine,overdue,filters,record?.id,record?.kind])
 useEffect(()=>{void refresh().catch(e=>setError(e.message))},[refresh,job?.version])
 const update=useCallback(async()=>{await refresh();await changed?.()},[refresh,changed]),sync=useTodoQueue(actor,update),root=(todo:TodoView)=>todo.job_id?`/jobs/${todo.job_id}/todos/${todo.id}`:`/todos/${todo.id}`
 const allowTemplates=manager&&['owner','admin'].includes(role),library=useTemplateLibrary(allowTemplates,job?.version)
 return <section className="card todo-list">
  <h2>{job?'Job to-dos':'My to-dos'}</h2>
  <p>Assigned checklists, comments and completion history. Offline web completions stay visible until the server confirms them.</p>
  {error&&<p role="alert">{error}</p>}
  {manager&&<div className="todo-tools">{allowTemplates
   ? <TodoTemplates job={job} jobs={jobs} version={version} people={people} changed={update} library={library} filters={filters}/>
   : <TodoCompose job={job} version={version} people={people} changed={update}/>}
  </div>}
  <div className="button-row">
   <button className="secondary" aria-pressed={mine} onClick={()=>setMine(x=>!x)}>My assigned items</button>
   <button className="secondary" aria-pressed={overdue} onClick={()=>setOverdue(x=>!x)}>Overdue to-dos</button>
   <Action className="secondary" action={()=>Promise.all([refresh(),library.read()])}>Refresh to-dos</Action>
  </div>
  <form aria-label="Filter to-dos" className="todo-filters" onSubmit={event=>{
   event.preventDefault()
   const f=new FormData(event.currentTarget)
   setFilters(Object.fromEntries(['q',...(manager?['assignee','tag','priority','job_id']:[])].map(k=>[k,String(f.get(k)??'')]).filter(([,v])=>v)))
   void library.read()
  }}>
   <fieldset>
    <Field label={allowTemplates?'Search to-dos and reusable templates':'Search to-do title or my checklist'} name="q" required={false}/>
    {manager&&<div className="fields">
     <Field label="Assignee email filter" name="assignee" type="email" required={false}/>
     <Field label="Tag filter" name="tag" required={false}/>
     <label>Priority filter<select aria-label="Priority filter" name="priority"><option value="">All priorities</option>{['low','normal','high','urgent'].map(p=><option key={p}>{p}</option>)}</select></label>
     {!job&&<label>Job filter<select aria-label="Job filter" name="job_id"><option value="">All jobs and company to-dos</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></label>}
    </div>}
    <button type="submit">Filter to-dos</button>
   </fieldset>
  </form>
 <TodoPreferences/>{sync.storageError&&<p role="alert">{sync.storageError}</p>}{sync.queue.length>0&&<div role="status"><h3>Checklist sync queue</h3><p>{sync.queue.length} completion(s) stored on this device · {sync.busy?'Syncing':'Awaiting sync'}</p><Action action={sync.sync}>Sync checklist now</Action>{sync.queue.map(q=><div key={q.operation_id}><p>{q.state} · {todos.flatMap(t=>t.items).find(i=>i.id===q.item_id)?.title ?? 'Checklist completion'}{q.message?' · '+q.message:''}</p>{q.state==='conflict'&&<><p>Review the current checklist below before confirming your recorded completion against its new revision.</p><Action action={()=>sync.reviewedRetry(q)}>I reviewed this item; retry completion</Action></>}<button className="secondary" onClick={()=>sync.discard(q.operation_id)}>Discard queued completion</button></div>)}</div>}
 {todos.length===0?<p>No matching to-dos.</p>:<TodoRecords todos={todos} manager={manager} owner={role==='owner'} root={root} queue={sync.queue} complete={sync.complete} changed={update}/>}</section>
}
/** Add beside a record to show its reverse to-do links without carrying internal checklist data through that record's API. */
export function TodoLinks({jobId,record}:{jobId:string;record:TodoLink}){const [rows,setRows]=useState<TodoView[]>([]),[error,setError]=useState('');useEffect(()=>{api(`/jobs/${jobId}/todos?record_kind=${record.kind}&record_id=${encodeURIComponent(record.id)}`).then(r=>{setRows(r.todos);setError('')}).catch(e=>setError(e.message))},[jobId,record.id,record.kind]);return error?<p role="status">Linked to-dos unavailable: {error}</p>:rows.length?<p>Linked to-dos: {rows.map((t,n)=><span key={t.id}>{n?', ':''}<a href={`/app?job=${jobId}&tab=To-dos#todo-${t.id}`}>{t.title}</a></span>)}</p>:null}
