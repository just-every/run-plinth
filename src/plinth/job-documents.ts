import { decisionFiles } from './decision-files'
import { find, need, stamp, text, type Actor, type Attachment, type Input, type Job, type Stamp } from './model'

export const clientRecipient = 'client'
export const allSubcontractors = 'all_subcontractors'
interface Sharing { id: string; folder_id: string | null; shared_with: string[] }
interface DocumentFolder extends Sharing { name: string }
interface JobDocument extends Sharing { tags: string[]; versions: { original: Attachment; uploaded_by: Stamp }[] }
export interface JobDocuments { folders: DocumentFolder[]; files: JobDocument[] }
export const jobDocuments = (job: Job): JobDocuments => job.job_documents ?? {folders: [], files: []}

export function documentCompanies(job: Job) {
 const companies = new Map<string, {id: string; label: string; active: boolean}>()
 for (const scope of job.subcontracts ?? []) {
  companies.set(scope.vendor_id, {
   id: scope.vendor_id, label: scope.vendor_name,
   active: scope.status !== 'cancelled' || !!companies.get(scope.vendor_id)?.active,
  })
 }
 return [...companies.values()]
}

/** An explicitly shared folder includes its contents. A file grant never discloses private parent names. */
export function documentView(job: Job, actor: Actor, audience: Set<string>, query = '') {
 const office = actor.role !== 'member', {folders, files} = jobDocuments(job)
 const sharedFolders = new Set<string>()
 const children = new Map<string | null, DocumentFolder[]>()
 for (const folder of folders) {
  const siblings = children.get(folder.folder_id) ?? []
  siblings.push(folder)
  children.set(folder.folder_id, siblings)
 }
 const shared = (record: Sharing) => record.shared_with.some(id => audience.has(id))
 function visit(parent: string | null, inherited: boolean) {
  for (const folder of children.get(parent) ?? []) {
   const granted = inherited || shared(folder)
   if (granted) sharedFolders.add(folder.id)
   visit(folder.id, granted)
  }
 }
 if (!office) visit(null, false)
 const visibleParent = (id: string | null) => office || id && sharedFolders.has(id) ? id : null
 const permissions = actor.permissions?.matrix.documents
 return {
  id: job.id, name: job.name,
  folders: folders.filter(folder => office || sharedFolders.has(folder.id)).map(({shared_with, ...folder}) => ({
   ...folder, folder_id: visibleParent(folder.folder_id), ...(office ? {shared_with} : {}),
  })),
  files: files.filter(file => office || shared(file) || file.folder_id && sharedFolders.has(file.folder_id))
   .filter(file => !query || [...file.tags, ...file.versions.map(v => v.original.name)].some(value => value.toLowerCase().includes(query)))
   .map(({shared_with, versions, ...file}) => ({
    ...file, folder_id: visibleParent(file.folder_id), ...(office ? {shared_with} : {}),
    versions: versions.map(({original, uploaded_by}) => ({original, uploaded_by: {name: uploaded_by.name, at: uploaded_by.at}})),
   })),
  ...(office ? {controls: {
   version: job.version, create: permissions?.create ?? true, revise: permissions?.edit ?? true, share: permissions?.approve ?? true,
   recipients: [
    {id: clientRecipient, label: 'Job client', active: true},
    {id: allSubcontractors, label: 'All awarded subcontractors', active: true},
    ...documentCompanies(job),
   ],
  }} : {}),
 }
}
export type DocumentView = ReturnType<typeof documentView>

export async function changeDocuments(db: D1Database, job: Job, actor: Actor, input: Input, tail: string[]) {
 const [collection, id, verb] = tail
 need(tail.length === 1 && ['folders', 'files'].includes(collection) ||
      tail.length === 3 && (verb === 'share' && ['folders', 'files'].includes(collection) || verb === 'versions' && collection === 'files'),
      'Document route not found', 404, 'not_found')
 const state = job.job_documents ??= {folders: [], files: []}
 const writes: D1PreparedStatement[] = []
 if (verb === 'share') {
  const record = collection === 'folders' ? find(state.folders, id) : find(state.files, id)
  const recipient = text(input.recipient, 'Recipient', 100)
  need(typeof input.shared === 'boolean', 'Choose whether to share or revoke access')
  if (input.shared) {
   need(recipient === clientRecipient || recipient === allSubcontractors ||
        documentCompanies(job).some(company => company.id === recipient && company.active), 'Choose an awarded company on this job')
   if (!record.shared_with.includes(recipient)) record.shared_with.push(recipient)
  } else {
   record.shared_with = record.shared_with.filter(value => value !== recipient)
  }
  return {id, writes}
 }
 const folder_id = id || input.folder_id == null ? null : find(state.folders, text(input.folder_id, 'Folder', 100)).id
 const newId = crypto.randomUUID()
 if (collection === 'folders') {
  const name = text(input.name, 'Folder name', 120)
  need(!/[\x00-\x1f/\\]/.test(name) && name !== '.' && name !== '..', 'Invalid folder name')
  need(state.folders.length < 200, 'At most 200 folders per job')
  need(!state.folders.some(folder => folder.folder_id === folder_id && folder.name.toLowerCase() === name.toLowerCase()),
       'A folder with this name already exists here', 409, 'folder_exists')
  state.folders.push({id: newId, folder_id, name, shared_with: []})
  return {id: newId, writes}
 }
 let file: JobDocument
 if (id) {
  file = find(state.files, id)
 } else {
  const tags = input.tags ?? []
  need(Array.isArray(tags) && tags.length <= 20, 'Use up to 20 tags')
  need(state.files.length < 500, 'At most 500 document files per job')
  file = {id: newId, folder_id, shared_with: [], tags: [...new Set(tags.map(tag => text(tag, 'Tag', 80)))], versions: []}
  state.files.push(file)
 }
 need(file.versions.length < 50, 'At most 50 versions per document')
 const original = await decisionFiles(db, job, file.id, [input.original])
 file.versions.push({original: original.attachments[0], uploaded_by: stamp(actor)})
 return {id: file.id, writes: original.writes}
}
