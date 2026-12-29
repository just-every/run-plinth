import { useRef, useState } from 'react'
import type { Job } from '../plinth/model'
import type { TodoAssignee, TodoLink, TodoTemplate } from '../plinth/todo-model'
import { api, ApiError, Field, FieldError, Form } from './shared'
export type TodoPerson={label:string;assignee:TodoAssignee}
export async function todoUploads(value:FormDataEntryValue[]){return Promise.all(value.filter(v=>v instanceof File&&v.size>0).map(async v=>{const f=v as File;if(f.size>2_000_000)throw new Error('Each original may be up to 2 MB');const bytes=new Uint8Array(await f.arrayBuffer());let s='';for(let n=0;n<bytes.length;n+=8192)s+=String.fromCharCode(...bytes.subarray(n,n+8192));return {name:f.name,mime:f.type,base64:btoa(s)}}))}

type ComposeProps = {
 job?: Job; version?: number; people: TodoPerson[]; changed: () => Promise<void>
 templates?: {saved: (template: TodoTemplate) => void; open: (id: string) => void}
}
export function TodoCompose({job, version, people, changed, templates}: ComposeProps) {
 const [count, setCount] = useState(1), [template, setTemplate] = useState(false)
 const [saved, setSaved] = useState<TodoTemplate>()
 const operation = useRef('')
 const base = job ? `/jobs/${job.id}/todos` : '/todos'
 const links:{label:string;value:TodoLink}[]=job?[...job.schedules.map(x=>({label:'Schedule: '+x.description,value:{kind:'schedule' as const,id:x.id}})),...job.diary.map(x=>({label:'Daily log: '+x.date,value:{kind:'daily' as const,id:x.id}})),...(job.rfis??[]).map(x=>({label:'RFI: '+x.title,value:{kind:'rfi' as const,id:x.id}})),...(job.selections??[]).map(x=>({label:'Selection: '+(x.revisions.at(-1)?.category??x.id),value:{kind:'selection' as const,id:x.id}})),...job.variations.map(x=>({label:'Change: '+x.description,value:{kind:'change' as const,id:x.id}}))]:[]
 async function submit(f: FormData) {
  const items = Array.from({length: count}, (_, n) => ({
   title: String(f.get('item-'+n) ?? '').trim(),
   assignee: people[Number(f.get('assignee-'+n))]?.assignee,
  }))
  const link = f.get('link')
  const spec = {
   title: String(f.get('title') ?? '').trim(), notes: String(f.get('notes') ?? '').trim(), priority: f.get('priority'),
   tags: String(f.get('tags') ?? '').split(',').map(s => s.trim()).filter(Boolean),
   items, links: link ? [JSON.parse(String(link))] : [],
  }
  if (template && templates) {
   if (!spec.title) throw new FieldError('Enter the title for the to-do this template will create.', 'title')
   items.forEach((item, n) => { if (!item.title) throw new FieldError('Enter a title for each checklist item.', 'item-'+n) })
   if (spec.tags.length > 30 || spec.tags.some(tag => tag.length > 80)) throw new FieldError('Use up to 30 tags, each at most 80 characters.', 'tags')
   operation.current ||= crypto.randomUUID()
   const unconfirmed = 'Could not confirm the template save. Retry this form to check without creating a second copy.'
   const result = await api('/todos/templates', {
    operation_id: operation.current, name: f.get('template_name'),
    specs: [{...spec, links: [], due_offset_days: Number(f.get('offset')), due_time: f.get('template_time')}],
   }).catch(error => { throw error instanceof ApiError ? error : new Error(unconfirmed) })
   const confirmed: TodoTemplate = result.template
   if (!confirmed?.id || confirmed.operation_id !== operation.current || !confirmed.specs?.length) throw new Error(unconfirmed)
   setSaved(confirmed)
   templates.saved(confirmed)
   return
  }
  await api(base, {...spec, expected_version: version, due_at: f.get('due_at'), time_zone: job?.time_zone ?? 'UTC', attachments: await todoUploads(f.getAll('files'))})
  await changed()
 }
 function startAnother() {
  operation.current = ''
  setSaved(undefined); setCount(1); setTemplate(false)
 }
 return <details className="record">
  <summary>{templates?'Create a to-do or reusable template':'Create a to-do'}</summary>
  {saved&&templates ? <div className="notice">
   <p role="status">Saved reusable template <strong>{saved.name}</strong> for “{String(saved.specs[0].title)}”. No to-do was created. Find it again in My to-dos → Reusable to-do templates.</p>
   <div className="button-row">
    <button type="button" className="secondary" onClick={()=>templates.open(saved.id)}>Open saved template</button>
    <button type="button" className="link-button" onClick={startAnother}>Create another</button>
   </div>
  </div> : <Form submit={template?'Save to-do template':'Create to-do'} action={submit}>
   {templates&&<label className="todo-template-choice"><input type="checkbox" checked={template} onChange={e=>setTemplate(e.target.checked)}/>Save reusable template instead</label>}
   {template&&<div className="fields">
    <p>Save a checklist for later use on a job. The template uses a relative due date and excludes job links and attachments.</p>
    <Field label="Template name" name="template_name" maxLength={240}/>
    <Field label="Due offset from job or task (days)" name="offset" type="number" min={-3650} max={3650} defaultValue="0"/>
    <Field label="Template local due time" name="template_time" type="time" defaultValue="17:00"/>
   </div>}
   <div className="fields">
    <Field label="To-do title" name="title" maxLength={240}/>
    <label>Internal notes<textarea name="notes" maxLength={10000}/></label>
    <Field label={`Due date and time (${job?.time_zone??'UTC'})`} name="due_at" type="datetime-local" disabled={template} required={!template}/>
    <label>Priority<select aria-label="Priority" name="priority"><option value="normal">Normal</option><option value="low">Low</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
    <Field label="Tags (comma separated)" name="tags" required={false}/>
    {!!links.length&&<label>Link to job record<select aria-label="Link to job record" name="link" disabled={template}><option value="">No linked record</option>{links.map(l=><option key={l.value.kind+l.value.id} value={JSON.stringify(l.value)}>{l.label}</option>)}</select></label>}
    <label>Original attachments<input type="file" name="files" accept="image/png,image/jpeg,application/pdf" multiple disabled={template}/></label>
   </div>
   <h3>Individually assigned checklist</h3>
   {Array.from({length:count},(_,n)=><div className="fields" key={n}>
    <Field label={`Checklist item ${n+1}`} name={'item-'+n} maxLength={1000}/>
    <label>Assignee for item {n+1}<select aria-label={'Assignee for item '+(n+1)} name={'assignee-'+n} required>{people.map((p,i)=><option value={i} key={i}>{p.label}</option>)}</select></label>
   </div>)}
   <button type="button" className="secondary" onClick={()=>setCount(c=>Math.min(100,c+1))}>Add checklist item</button>
  </Form>}
 </details>
}
