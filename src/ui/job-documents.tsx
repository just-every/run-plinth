import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { DocumentView } from '../plinth/job-documents'
import { originalFiles } from './selection-decisions'
import { Action, api, dateTime, Field, Form, ReadState } from './shared'
import { Page } from './shell'

type Update = (path: string, input: Record<string, unknown>) => Promise<void>
type SharingTarget = {id: string; shared_with?: string[]}
type Recipients = NonNullable<DocumentView['controls']>['recipients']

function Sharing({record, path, recipients, inherited, editable, update}: {
 record: SharingTarget; path: string; recipients: Recipients; inherited: string[]; editable: boolean; update: Update
}) {
 const direct = record.shared_with ?? []
 const label = (id: string) => recipients.find(recipient => recipient.id === id)?.label ?? 'Former subcontractor'
 const available = recipients.filter(recipient => recipient.active && !direct.includes(recipient.id))
 return <details>
  <summary>{direct.length || inherited.length ? 'Shared' : 'Private'} · Sharing</summary>
  {inherited.length > 0 && <p>Shared through a parent folder with {inherited.map(label).join(', ')}. Change that folder’s sharing to revoke inherited access.</p>}
  {direct.length > 0 && <ul>{direct.map(id => <li key={id}>
   {label(id)} {editable && <Action action={() => update(path, {recipient: id, shared: false})}>Revoke {label(id)}</Action>}
  </li>)}</ul>}
  {editable && available.length > 0 && <Form submit="Share" action={form => update(path, {recipient: form.get('recipient'), shared: true})}>
   <label>Share with<select name="recipient" required defaultValue=""><option value="">Choose a recipient</option>
    {available.map(recipient => <option key={recipient.id} value={recipient.id}>{recipient.label}</option>)}
   </select></label>
  </Form>}
 </details>
}

const uploadField = <Field label="Original (PDF, PNG or JPEG, up to 2 MB)" name="attachments" type="file" accept="application/pdf,image/png,image/jpeg"/>

async function readOriginal(form: FormData) {
 const [original] = await originalFiles(form)
 if (!original) throw new Error('Choose a nonempty original file.')
 return {...original, mime: original.mime || undefined}
}

export function JobDocuments({jobId, onChange}: {jobId: string; onChange?: () => Promise<void>}) {
 const path = `/jobs/${jobId}/documents`
 const [result, setResult] = useState<{query: string; documents: DocumentView}>(), [error, setError] = useState(''), [loading, setLoading] = useState(true)
 const [folder, setFolder] = useState<string | null>(null), [search, setSearch] = useState(''), [query, setQuery] = useState('')
 const request = useRef(0)
 const refresh = useCallback(async () => {
  const current = ++request.current
  setLoading(true); setError('')
  try {
   const result = await api(path + (query ? '?q=' + encodeURIComponent(query) : ''))
   if (current === request.current) setResult({query, documents: result.documents})
  } catch (cause) {
   if (current === request.current) {
    setResult(undefined)
    setError(cause instanceof Error ? cause.message : 'Could not read documents.')
   }
  } finally {
   if (current === request.current) setLoading(false)
  }
 }, [path, query])
 const latestRefresh = useRef(refresh)
 latestRefresh.current = refresh
 useEffect(() => {
  void refresh()
  return () => { request.current++ }
 }, [refresh])
 const source = result?.query === query ? result.documents : undefined
 const controls = source?.controls
 const update: Update = async (action, input) => {
  try {
   await api(path + action, {...input, expected_version: controls?.version})
  } finally {
   await latestRefresh.current()
   await onChange?.().catch(() => {})
  }
 }
 const byId = new Map(source?.folders.map(row => [row.id, row]))
 const parents = (id: string | null) => {
  const list: DocumentView['folders'] = []
  for (let row = id ? byId.get(id) : undefined; row; row = row.folder_id ? byId.get(row.folder_id) : undefined) list.unshift(row)
  return list
 }
 const inherited = (id: string | null) => [...new Set(parents(id).flatMap(row => row.shared_with ?? []))]
 const here = folder && byId.has(folder) ? folder : null
 const childFolders = source?.folders.filter(row => row.folder_id === here) ?? []
 const files = source?.files.filter(row => query || row.folder_id === here) ?? []
 return <section className="card">
  <h2>Documents</h2>
  <form role="search" aria-label="Job documents" onSubmit={event => { event.preventDefault(); setQuery(search.trim()) }}>
   <Field label="Search file names and tags" name="document-search" type="search" maxLength={200} required={false}
    value={search} onChange={(event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value)}/>
   <button type="submit">Search</button>
   {query && <button type="button" className="secondary" onClick={() => { setSearch(''); setQuery('') }}>Clear search</button>}
  </form>
  <ReadState label="Reading job documents" error={error} loading={loading} retry={refresh}/>
  {source && <div aria-busy={loading}>
   {query ? <h3>Results for “{query}”</h3> : <nav aria-label="Document folder">
    <button type="button" className="secondary" aria-current={here === null ? 'location' : undefined} onClick={() => setFolder(null)}>Document root</button>
    {parents(here).map(row => <button className="secondary" type="button" key={row.id} aria-current={row.id === here ? 'location' : undefined} onClick={() => setFolder(row.id)}>{row.name}</button>)}
   </nav>}
   {!query && controls?.create && <>
    <p>Documents are private unless shared. Sharing a folder includes its subfolders, files and future versions.</p>
    <details><summary>Create folder</summary>
     <Form submit="Create folder" action={form => update('/folders', {name: form.get('name'), folder_id: here})}>
      <Field label="Folder name" name="name" maxLength={120}/>
     </Form>
    </details>
    <details><summary>Upload document</summary>
     <Form submit="Upload document" action={async form => update('/files', {
      folder_id: here, tags: String(form.get('tags') ?? '').split(',').map(tag => tag.trim()).filter(Boolean), original: await readOriginal(form),
     })}>{uploadField}<Field label="Tags, separated by commas" name="tags" required={false}/></Form>
    </details>
   </>}
   {!loading && !files.length && (query || !childFolders.length) && <p className="empty">{query ? 'No matching documents.' : 'This folder is empty.'}</p>}
   {!query && childFolders.map(row => <article className="record" key={row.id}>
    <h3><button type="button" className="secondary" onClick={() => setFolder(row.id)}>{row.name}</button></h3>
    {controls && <Sharing record={row} path={`/folders/${row.id}/share`} inherited={inherited(row.folder_id)} recipients={controls.recipients} editable={controls.share} update={update}/>}
   </article>)}
   {files.map(file => <article className="record" key={file.id}>
    <h3>{file.versions.at(-1)?.original.name}</h3>
    {query && file.folder_id && <p>{parents(file.folder_id).map(row => row.name).join(' / ')}</p>}
    {file.tags.length > 0 && <p>Tags · {file.tags.join(', ')}</p>}
    <ol reversed>{file.versions.map(({original, uploaded_by}, index) => <li key={original.id}>
     <a href={`/api/plinth${path}/files/${file.id}/versions/${original.id}`}>Download version {index + 1} · {original.name}</a>
     <div className="muted">{uploaded_by.name} · {dateTime(uploaded_by.at)}</div>
    </li>).reverse()}</ol>
    {controls && <Sharing record={file} path={`/files/${file.id}/share`} inherited={inherited(file.folder_id)} recipients={controls.recipients} editable={controls.share} update={update}/>}
    {controls?.revise && <details><summary>Upload new version</summary>
     <Form submit="Upload new version" action={async form => update(`/files/${file.id}/versions`, {original: await readOriginal(form)})}>{uploadField}</Form>
    </details>}
   </article>)}
  </div>}
 </section>
}

export function DocumentInbox() {
 const [jobs, setJobs] = useState<{id: string; name: string}[]>(), [error, setError] = useState(''), [loading, setLoading] = useState(true)
 const [open, setOpen] = useState<string>()
 const refresh = async () => {
  setLoading(true); setError('')
  try { setJobs((await api('/document-inbox')).jobs) }
  catch (cause) { setJobs(undefined); setError(cause instanceof Error ? cause.message : 'Could not read shared jobs.') }
  finally { setLoading(false) }
 }
 useEffect(() => { void refresh() }, [])
 return <Page title="Shared documents">
  <ReadState label="Reading shared jobs" error={error} loading={loading} retry={refresh}/>
  {jobs?.length === 0 && <p className="empty">No documents have been shared with you.</p>}
  {jobs?.map(job => <section className="card" key={job.id}>
   <h2><button type="button" className="secondary" aria-expanded={open === job.id} onClick={() => setOpen(open === job.id ? undefined : job.id)}>{job.name}</button></h2>
   {open === job.id && <JobDocuments jobId={job.id}/>}
  </section>)}
 </Page>
}
