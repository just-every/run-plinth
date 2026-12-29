import { useEffect, useRef, useState } from 'react'
import type { Input, Job } from '../plinth/model'
import type { TodoTemplate } from '../plinth/todo-model'
import { api, dateTime, Field, Form, ReadState } from './shared'
import { TodoCompose, type TodoPerson } from './todo-compose'
import { TodoJobTemplate } from './todo-job-template'

export function TodoPreferences(){const [value,setValue]=useState<{revision:number;assignment:string;comment:string;reminder:string}>(),[error,setError]=useState('');useEffect(()=>{api('/todos/preferences').then(r=>setValue(r.preferences)).catch(e=>setError(e.message))},[]);return <details><summary>My to-do email preferences</summary>{error&&<p role="alert">{error}</p>}{value&&<Form submit="Save my to-do preferences" action={async f=>{const result=await api('/todos/preferences',{expected_revision:value.revision,assignment:f.get('assignment'),comment:f.get('comment'),reminder:f.get('reminder'),...(f.get('quiet_start')&&f.get('quiet_end')?{quiet:{start:f.get('quiet_start'),end:f.get('quiet_end'),time_zone:f.get('quiet_zone')}}:{})});setValue(result.preferences)}}><div className="fields">{(['assignment','comment','reminder'] as const).map(k=><label key={k}>To-do {k} notices<select aria-label={'To-do '+k+' notices'} name={k} defaultValue={value[k]}><option value="off">Off</option><option value="email">Email</option></select></label>)}<Field label="Quiet hours start (optional)" name="quiet_start" type="time" required={false}/><Field label="Quiet hours end (optional)" name="quiet_end" type="time" required={false}/><Field label="Quiet hours time zone" name="quiet_zone" defaultValue="UTC"/></div><p>Email requires a separate explicit owner approval. SMS, native mobile push and digest remain unavailable.</p></Form>}</details>}

function checklist(spec: Input) {
 return Array.isArray(spec.items) ? spec.items : []
}

function titles(template: TodoTemplate) {
 return template.specs.map(spec => spec.title).join(', ')
}

function matches(template: TodoTemplate, query: string) {
 const fields = [template.name, ...template.specs.flatMap(spec => [spec.title, ...checklist(spec).map(item => item?.title)])]
 return fields.some(value => typeof value === 'string' && value.toLowerCase().includes(query))
}

function TemplatePreview({template}: {template: TodoTemplate}) {
 return <section className="notice" aria-label="Template preview">
  <h3>{template.name}</h3>
  <p className="muted">Template saved by {template.created_by.name} · {dateTime(template.created_by.at)}</p>
  {template.specs.map((spec, index) => {
   const days = Number(spec.due_offset_days ?? 0)
   const relative = days === 0 ? 'Same day as' : `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ${days < 0 ? 'before' : 'after'}`
   return <div className="preview" key={index}>
    <strong>{String(spec.title ?? '')}</strong>
    <p>{relative} job creation or task start at {String(spec.due_time ?? '17:00')} local time · {String(spec.priority ?? 'normal')} priority</p>
    {typeof spec.notes === 'string' && spec.notes && <p className="pre-wrap">{spec.notes}</p>}
    {Array.isArray(spec.tags) && spec.tags.length > 0 && <p>Tags · {spec.tags.join(', ')}</p>}
    <ol>{checklist(spec).map((item, n) => <li key={n}>{n + 1}. {String(item?.title ?? '')} · {String(item?.assignee?.email ?? '')}</li>)}</ol>
   </div>
  })}
 </section>
}

type JobOption = Pick<Job,'id'|'name'>
function ChooseJob({jobs, template}: {jobs: JobOption[]; template: TodoTemplate}) {
 const [target, setTarget] = useState('')
 if (!jobs.length) return <p><a href="/app">Create a job</a> first. Then open its To-dos section and choose Apply a standalone to-do template.</p>
 const job = jobs.find(j => j.id === target)
 return <div className="fields">
  <label>Job for this template<select aria-label="Job for this template" value={target} onChange={e => setTarget(e.target.value)}>
   <option value="">Choose a job</option>
   {jobs.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}
  </select></label>
  {job && <a href={`/app?job=${encodeURIComponent(job.id)}&tab=To-dos#todo-template-${template.id}`}>Review template on {job.name}</a>}
 </div>
}

type ApplyProps = {job: Job; version?: number; changed: () => Promise<void>; template: TodoTemplate}
function ApplyTemplate({job, version, changed, template}: ApplyProps) {
 const [created, setCreated] = useState<string[]>([])
 const [error, setError] = useState('')
 useEffect(() => setError(''), [version])
 if (created.length) return <>
  <p role="status">Created {created.length === 1 ? 'a to-do' : created.length + ' to-dos'} on {job.name} · {created.join(', ')}</p>
  {error && <p role="alert">Refresh to-dos to see the new work. {error}</p>}
  <button type="button" className="secondary" onClick={() => {setCreated([]); setError('')}}>Use template again</button>
 </>
 return <Form submit="Create to-dos from template" action={async f => {
  const result = await api(`/jobs/${job.id}/todos/from-template`, {
   expected_version: version, template_id: template.id, ...(f.get('task_id') ? {task_id: f.get('task_id')} : {}),
  })
  if (!Array.isArray(result.todos) || result.todos.length !== template.specs.length) {
   throw new Error('Could not confirm creation. Refresh the job’s to-dos before trying again.')
  }
  setCreated(result.todos.map((todo: {title: string}) => todo.title))
  try { await changed() } catch (cause) { setError((cause as Error).message) }
 }}>
  <label>Relative due-date anchor<select aria-label="Relative due-date anchor" name="task_id">
   <option value="">Job creation date</option>
   {job.schedules.map(s => <option key={s.id} value={s.id}>{s.description} · task start</option>)}
  </select></label>
  <p>Creates work on <strong>{job.name}</strong> in {job.time_zone ?? 'UTC'}. Each assignee’s access is checked again.</p>
 </Form>
}

type TemplateProps = {
 job?: Job; jobs: JobOption[]; version?: number; people: TodoPerson[]
 changed: () => Promise<void>; query?: string
}
export function TodoTemplates({job, jobs, version, people, changed, query = ''}: TemplateProps) {
 const [templates, setTemplates] = useState<TodoTemplate[]>()
 const [error, setError] = useState(''), [attempt, setAttempt] = useState(0)
 const [search, setSearch] = useState(''), [selected, setSelected] = useState('')
 const panel = useRef<HTMLDetailsElement>(null)
 useEffect(() => {
  let current = true
  api('/todos/templates').then(result => {
   if (!Array.isArray(result.templates)) throw new Error('Could not read the template list.')
   if (current) { setTemplates(result.templates); setError('') }
  }).catch(e => { if (current) setError(e.message) })
  return () => { current = false }
 }, [attempt])
 function reload() {
  setError(''); setTemplates(undefined); setAttempt(n => n + 1)
 }
 function saveConfirmed(template: TodoTemplate) {
  setSearch(''); setSelected(template.id)
  if (templates && !error) setTemplates([template, ...templates.filter(t => t.id !== template.id)])
  else reload()
 }
 function open(id: string) {
  setSelected(id)
  if (panel.current) {
   panel.current.open = true
   const summary = panel.current.querySelector('summary')
   summary?.focus({preventScroll: true})
   summary?.scrollIntoView({block: 'start'})
  }
 }
 useEffect(() => {
  const prefix = '#todo-template-'
  if (job && location.hash.startsWith(prefix)) {
   open(location.hash.slice(prefix.length))
   // The handoff belongs to this job, never to the next job opened in the workspace.
   history.replaceState(history.state, '', location.pathname + location.search)
  }
 }, [job?.id])
 useEffect(() => {
  setSearch(query)
  if (query) setSelected('')
 }, [query])
 const term = search.trim().toLowerCase()
 const results = templates?.filter(t => matches(t, term)) ?? []
 useEffect(() => {
  if (query && query === search && (results.length || error) && panel.current) {
   panel.current.open = true
   panel.current.querySelector('summary')?.scrollIntoView({block: 'start'})
  }
 }, [query, search, results.length, error])
 const chosen = results.find(t => t.id === selected)
 return <>
  <details ref={panel} className="record todo-templates">
   <summary>{job ? 'Apply a standalone to-do template' : 'Reusable to-do templates'}{error ? ' · unavailable' : templates && ` (${results.length})`}</summary>
   <p className="hint">Templates become to-dos when you apply them to a job. Only the search text filters templates.</p>
   {!templates || error ? <ReadState label="Loading to-do templates" loading={!error} error={error} retry={async () => reload()}/>
    : !templates.length ? <p>No reusable templates yet. Choose “Save reusable template instead” when creating a to-do.</p>
    : <>
     <label>Search templates by name, title or checklist item<input type="search" value={search} onChange={e => {setSearch(e.target.value); setSelected('')}}/></label>
     {selected && !chosen && <p role="alert">The selected template is unavailable. Choose another template.</p>}
     {!results.length ? <p>No matching templates.</p> : job ?
      <label>To-do template<select aria-label="To-do template" value={chosen?.id ?? ''} onChange={e => setSelected(e.target.value)}>
       <option value="">Choose a template</option>
       {results.map(t => <option key={t.id} value={t.id}>{t.name} · {titles(t)}</option>)}
      </select></label> :
      chosen ? <button type="button" className="link-button" onClick={() => setSelected('')}>Back to templates</button> :
      <ul className="rows">{results.map(t => <li className="row" key={t.id}>
       <div className="row-main"><strong>{t.name}</strong><span className="muted">{titles(t)}</span></div>
       <button type="button" className="secondary" onClick={() => open(t.id)}>Open template<span className="visually-hidden"> {t.name} · {titles(t)}</span></button>
      </li>)}</ul>}
     {chosen && <>
      <TemplatePreview template={chosen}/>
      {job ? <ApplyTemplate key={chosen.id} template={chosen} job={job} version={version} changed={changed}/> :
       <ChooseJob key={chosen.id} template={chosen} jobs={jobs}/>}
     </>}
    </>}
  </details>
  <TodoCompose job={job} version={version} people={people} changed={changed}
   templates={{saved: saveConfirmed, open: id => {setSearch(''); open(id)}}}/>
  {job && templates && !error && <TodoJobTemplate job={job} version={version} changed={changed} templates={templates}/>}
 </>
}
